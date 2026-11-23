import { describe, expect, it } from 'vitest';
import { ENTITY_SCHEMA, findOccurrences, nanoPass, parseEntities, splitForNano } from './nanoPass';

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
});
