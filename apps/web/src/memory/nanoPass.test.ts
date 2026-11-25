import { describe, expect, it } from 'vitest';
import { ENTITY_SCHEMA, NANO_UNAVAILABLE, findOccurrences, nanoPass, parseEntities, plausible, splitForNano } from './nanoPass';

const reply = (...e: [string, string][]) => JSON.stringify({ entities: e.map(([text, category]) => ({ text, category })) });

describe('findOccurrences (R10)', () => {
  it('matches every occurrence ignoring case and whitespace, whole words only', () => {
    const t = 'Juan  Dela Cruz met juan dela\ncruz. Banana, Ana and ana.';
    expect(findOccurrences(t, 'Juan Dela Cruz')).toHaveLength(2);
    expect(findOccurrences(t, 'Ana')).toHaveLength(2); // not inside "Banana"
  });
  it('rejects strings that do not occur and very short ones', () => {
    expect(findOccurrences('hello world', 'Maria Santos')).toEqual([]);
    expect(findOccurrences('a b c', 'a')).toEqual([]);
  });
  it('escapes regex characters', () => {
    expect(findOccurrences('Lives at 12 Mabini St. (Unit 4)', '12 Mabini St. (Unit 4)')).toHaveLength(1);
  });
});

describe('parseEntities', () => {
  it('drops bad shapes and unknown categories, returns null on invalid JSON', () => {
    expect(parseEntities('not json')).toBeNull();
    expect(parseEntities('{"x":1}')).toBeNull();
    expect(parseEntities(JSON.stringify({ entities: [{ text: 'A B', category: 'person_name' }, { text: 'x', category: 'email' }, 5] }))).toEqual([
      { text: 'A B', category: 'person_name' },
    ]);
  });
  it('schema is add-only: no removal field', () => {
    expect(Object.keys(ENTITY_SCHEMA.properties)).toEqual(['entities']);
  });
});

describe('splitForNano', () => {
  it('keeps short text whole and overlaps long text', () => {
    expect(splitForNano('short')).toEqual(['short']);
    const parts = splitForNano('x'.repeat(2000));
    expect(parts.length).toBe(3);
    expect(parts.every((p) => p.length <= 800)).toBe(true);
  });
});

describe('nanoPass', () => {
  const text = 'Juan Dela Cruz from Project Bluebird. Later juan dela cruz again.';
  it('verifies, drops invented entities, replaces all occurrences and records stats', async () => {
    const r = await nanoPass(text, async () => reply(['Juan Dela Cruz', 'person_name'], ['Maria Santos', 'person_name']));
    expect(r.stats).toMatchObject({ chunks: 1, invalid: 0, proposed: 2, verified: 1 });
    expect(r.findings).toHaveLength(2);
    expect(r.complete).toBe(true);
    expect([...r.canonical.values()]).toEqual(['Juan Dela Cruz', 'Juan Dela Cruz']);
    expect(r.findings.every((f) => f.tier === 'soft' && f.source === 'nano')).toBe(true);
  });
  it('invalid JSON keeps the pass available but incomplete', async () => {
    const r = await nanoPass(text, async () => 'oops');
    expect(r).toMatchObject({ available: true, complete: false, findings: [] });
    expect(r.stats.invalid).toBe(1);
  });
  it('a throwing model is unavailable and stops after the first chunk', async () => {
    let calls = 0;
    const r = await nanoPass('y'.repeat(3000), async () => {
      calls++;
      throw new Error('no model');
    });
    expect(calls).toBe(1);
    expect(r).toMatchObject({ available: false, complete: false });
  });

  const unknown = () => Object.assign(new Error('kErrorUnknown'), { name: 'UnknownError' });
  it('retries a chunk that throws UnknownError once and stays complete', async () => {
    let calls = 0;
    const r = await nanoPass(text, async () => {
      if (++calls === 1) throw unknown();
      return reply(['Juan Dela Cruz', 'person_name']);
    });
    expect(calls).toBe(2);
    expect(r).toMatchObject({ available: true, complete: true });
    expect(r.findings).toHaveLength(2);
  });
  it('gives a chunk 3 tries, then continues with the others and is incomplete', async () => {
    const long = `${'x'.repeat(750)}${'y'.repeat(750)} Juan Dela Cruz`; // 3 distinct chunks, the name only in the last
    const seen: string[] = [];
    const r = await nanoPass(long, async (prompt) => {
      seen.push(prompt);
      if (prompt === seen[0]) throw unknown(); // the first chunk always fails
      return reply(['Juan Dela Cruz', 'person_name']);
    });
    expect(splitForNano(long)).toHaveLength(3);
    expect(seen).toHaveLength(5); // 3 tries + 2 other chunks
    expect(r).toMatchObject({ available: true, complete: false });
    expect(r.findings).toHaveLength(1);
    expect(r.error).toBe('UnknownError: kErrorUnknown');
  });
});

describe('nanoPass report (contract change 003)', () => {
  const named = (name: string, message: string) => Object.assign(new Error(message), { name });
  const long = `${'x'.repeat(750)}${'y'.repeat(750)} end`; // 3 distinct chunks
  const empty = reply();

  it('done, even when a chunk needed a retry', async () => {
    let calls = 0;
    const r = await nanoPass('hello', async () => {
      if (++calls === 1) throw named('UnknownError', 'kErrorUnknown');
      return empty;
    });
    expect(r.report).toEqual({ status: 'done' });
  });
  it('skipped when the model is not available and no chunk ran', async () => {
    const r = await nanoPass(long, async () => {
      throw named(NANO_UNAVAILABLE, 'On-device model is not available (downloading).');
    });
    expect(r.report).toEqual({ status: 'skipped', error: 'NanoUnavailableError: On-device model is not available (downloading).' });
  });
  it('failed when the model stops being available after a chunk ran', async () => {
    let calls = 0;
    const r = await nanoPass(long, async () => {
      if (++calls > 1) throw named(NANO_UNAVAILABLE, 'gone');
      return empty;
    });
    expect(r.report).toEqual({ status: 'failed', error: 'NanoUnavailableError: gone' });
  });
  it('failed on a timeout, and on a chunk that still throws after the retries', async () => {
    const timeout = await nanoPass('hello', async () => {
      throw new Error('On-device model timed out.');
    });
    expect(timeout.report).toEqual({ status: 'failed', error: 'Error: On-device model timed out.' });
    const unknown = await nanoPass('hello', async () => {
      throw named('UnknownError', 'kErrorUnknown');
    });
    expect(unknown.report).toEqual({ status: 'failed', error: 'UnknownError: kErrorUnknown' });
  });
  it('failed on unusable JSON, naming the chunk count and not a retried error', async () => {
    let calls = 0;
    const r = await nanoPass(long, async () => {
      if (++calls === 1) throw named('UnknownError', 'kErrorUnknown');
      return calls === 2 ? 'oops' : empty;
    });
    expect(r.report).toEqual({ status: 'failed', error: 'invalid JSON from 1 of 3 chunks' });
  });
  it('caps a long error at 200 characters', async () => {
    const r = await nanoPass('hello', async () => {
      throw new Error('z'.repeat(500));
    });
    expect(r.report.error).toHaveLength(200);
  });
});

describe('plausible (shape checks)', () => {
  const ok = (text: string, category: string, source: string) => plausible({ text, category } as never, source);
  it('person_name: capitalised words only, no code-like tokens', () => {
    expect(ok('Juan Dela Cruz', 'person_name', '')).toBe(true);
    expect(ok("Maria O'Neil", 'person_name', '')).toBe(true);
    expect(ok('Ana', 'person_name', '')).toBe(true);
    for (const bad of ['getUserName', 'user_id', 'config.yaml', 'v2 Server', 'the server']) expect(ok(bad, 'person_name', '')).toBe(false);
  });
  it('person_name: a field, organisation or software noun at the end is not a name', () => {
    for (const bad of ['Human-Computer Interaction', 'Computer Science', 'Information Technology', 'Machine Learning', 'State University']) {
      expect(ok(bad, 'person_name', '')).toBe(false);
    }
    for (const good of ['Mary-Jane Watson', 'John Park', 'Ana Page', 'Jose Banks', 'Maria Law', 'Learned Hand']) expect(ok(good, 'person_name', '')).toBe(true);
  });
  it('account_id needs a digit, address a digit or a street word', () => {
    expect(ok('STU-2024-0042', 'account_id', '')).toBe(true);
    expect(ok('student number', 'account_id', '')).toBe(false);
    expect(ok('12 Mabini St, Quezon City', 'address', '')).toBe(true);
    expect(ok('Barangay San Roque', 'address', '')).toBe(true);
    expect(ok('the cloud', 'address', '')).toBe(false);
  });
  it('project_codename needs "Project ..." or a cue word before it', () => {
    expect(ok('Project Bluebird', 'project_codename', '')).toBe(true);
    expect(ok('Bluebird', 'project_codename', 'Our internal codename is Bluebird today')).toBe(true);
    expect(ok('Postgres', 'project_codename', 'We run Postgres and Redis')).toBe(false);
  });
  it('nanoPass counts rejected proposals and keeps the failure message', async () => {
    const t = 'We call getUserName from Juan Dela Cruz code.';
    const r = await nanoPass(t, async () => reply(['getUserName', 'person_name'], ['Juan Dela Cruz', 'person_name']));
    expect(r.stats).toMatchObject({ proposed: 2, rejected: 1, verified: 1 });
    const f = await nanoPass(t, async () => {
      throw new Error('quota exceeded');
    });
    expect(f.error).toContain('quota exceeded');
  });
});

describe('"Surname, Given M." entries', () => {
  const spans = async (text: string, ...names: string[]) => {
    const r = await nanoPass(text, async () => reply(...names.map((n): [string, string] => [n, 'person_name'])));
    return r.findings.map((f) => {
      expect(r.canonical.get(`${f.start}:${f.end}`)).toBeDefined();
      return text.slice(f.start, f.end);
    });
  };

  it.each([
    ['Dela Cruz, Juan M.', 'Juan'],
    ['Santos, Maria Clara L.', 'Maria Clara'],
    ['de la Rosa, Ana R.', 'Ana R.'],
    ['REYES, Jose P. Jr.', 'Jose'],
    ['Garcia Lopez, Pedro A. B.', 'Pedro'],
  ])('widens a given-name proposal to the whole of "%s"', async (entry, proposed) => {
    expect(await spans(`Members:\n${entry}\nEnd`, proposed)).toEqual([entry]);
  });

  it('handles bullets, numbering, one-line lists and table cells', async () => {
    expect(await spans('1. Dela Cruz, Juan M.\n- Santos, Maria L.', 'Juan', 'Maria')).toEqual(['Dela Cruz, Juan M.', 'Santos, Maria L.']);
    expect(await spans('Authors: Dela Cruz, Juan M.; Santos, Maria L. and Reyes, Jose P.', 'Juan', 'Maria', 'Jose')).toEqual([
      'Dela Cruz, Juan M.',
      'Santos, Maria L.',
      'Reyes, Jose P.',
    ]);
    expect(await spans('Dela Cruz, Juan M., Santos, Maria L.', 'Juan', 'Maria')).toEqual(['Dela Cruz, Juan M.', 'Santos, Maria L.']);
    expect(await spans('Santos, Maria L.   0042', 'Maria')).toEqual(['Santos, Maria L.']);
  });

  it('gives one finding when surname and given name are proposed separately', async () => {
    expect(await spans('Dela Cruz, Juan M.', 'Juan', 'Dela Cruz')).toEqual(['Dela Cruz, Juan M.']);
  });

  it.each([
    ['However, John F. Kennedy disagreed.', 'John F.'],
    ['In the lab, John F. Kennedy said', 'John'],
    ['Hello, Maria S.', 'Maria'],
    ['Thanks, Maria', 'Maria'],
    ['Santos, Maria', 'Maria'], // no initial: not told apart from an ordinary comma
    ['Santos, Maria L. will present the plan.', 'Maria'],
  ])('leaves "%s" as proposed', async (text, proposed) => {
    expect(await spans(text, proposed)).toEqual([proposed]);
  });

  it('only widens person names', async () => {
    const r = await nanoPass('Cruz, Project Bluebird A.', async () => reply(['Project Bluebird', 'project_codename']));
    expect(r.findings.map((f) => [f.start, f.end])).toEqual([[6, 22]]);
  });
});
