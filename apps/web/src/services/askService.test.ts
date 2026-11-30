import { describe, expect, it, vi } from 'vitest';
import type { Citation, InferenceResult, LocalStatus } from '@hybrid/contracts';
import { FOLLOWUP_THRESHOLD } from '../memory/retrieval';
import { buildAskPrompt, clockLine, createAskService, PROMPT_BUDGET_CHARS, type AskDeps } from './askService';

const cite = (n: number, text = `note ${n}`): Citation => ({ memoryId: `m${n}`, chunkIndex: 0, text, score: 0.9 - n / 100 });
const reply = (text: string): InferenceResult => ({ text, requestedMode: 'only_on_device', inferenceSource: 'ON_DEVICE', latencyMs: 5 });

// Just the table calls the service makes. The real table is exercised in chats.browser.test.ts.
const fakeChats = () => {
  const rows = new Map<string, unknown>();
  return { put: async (c: { id: string }) => void rows.set(c.id, structuredClone(c)) } as unknown as AskDeps['chats'];
};

function make(over: Partial<AskDeps> = {}) {
  const runLocal = vi.fn(async (_prompt: string) => reply(' The adviser wants a risk table. '));
  // Stands in for Chrome: downloadable until a download finishes.
  let chrome: LocalStatus = 'needs_download';
  const initModel = over.initModel ?? (async (onProgress?: (fraction: number) => void) => onProgress?.(1));
  const deps: AskDeps = {
    chats: fakeChats(),
    status: async () => chrome,
    retrieve: async () => [cite(1), cite(2)],
    runLocal,
    ...over,
    initModel: async (onProgress) => {
      await initModel(onProgress);
      chrome = 'ready';
    },
  };
  return { ask: createAskService(deps), runLocal };
}
const enabled = async (over: Partial<AskDeps> = {}) => {
  const m = make(over);
  await m.ask.enableLocal();
  return m;
};

describe('the clock line', () => {
  const now = new Date(2026, 10, 30, 14, 5); // local time, so the expected text holds in any zone
  const line = `Current local time: Monday, Nov 30 2026, 2:05 PM (${Intl.DateTimeFormat().resolvedOptions().timeZone}).`;

  it('states weekday, date, 12-hour time and IANA zone', () => {
    expect(clockLine(now)).toBe(line);
    expect(clockLine(new Date(2026, 0, 1, 0, 0))).toContain('Thursday, Jan 1 2026, 12:00 AM (');
  });

  it('starts every on-device prompt: notes, whole vault, no notes, and no notes in a vault that has some', () => {
    for (const [question, notes, has] of [['q', [cite(1)], false], ['summarize all my notes', [cite(1)], false], ['what time is it?', [], false], ['what time is it?', [], true]] as const) {
      expect(buildAskPrompt(question, [...notes], [], has, now).prompt.startsWith(`${line}\n`)).toBe(true);
    }
  });

  it('comes from the injected clock, inside the budget', async () => {
    const { ask, runLocal } = await enabled({ now: () => now, retrieve: async () => [] });
    await ask.askLocal('what time is it?');
    expect(runLocal.mock.calls[0][0].startsWith(line)).toBe(true);
    const { prompt } = buildAskPrompt('q', [cite(1, 'x'.repeat(60_000))], [], false, now);
    expect(prompt.startsWith(line)).toBe(true);
    expect(prompt.length).toBeLessThanOrEqual(PROMPT_BUDGET_CHARS);
  });
});

describe('localStatus and enableLocal', () => {
  it('walks needs_download, downloading, ready, and reports progress', async () => {
    let during: string | undefined;
    const { ask } = make({
      initModel: async (onProgress) => {
        during = await ask.localStatus();
        onProgress?.(0.5);
      },
    });
    const seen: number[] = [];
    expect(await ask.localStatus()).toBe('needs_download');
    expect(await ask.enableLocal((f) => seen.push(f))).toBe('ready');
    expect(during).toBe('downloading');
    expect(seen).toEqual([0.5]);
    expect(await ask.localStatus()).toBe('ready');
  });

  it('is unavailable without the Prompt API, and never calls initModel', async () => {
    const initModel = vi.fn();
    const { ask } = make({ status: async () => 'unavailable', initModel });
    expect(await ask.localStatus()).toBe('unavailable');
    expect(await ask.enableLocal()).toBe('unavailable');
    expect(initModel).not.toHaveBeenCalled();
  });

  it('does not call initModel from localStatus or askLocal (user gesture only)', async () => {
    const initModel = vi.fn();
    const { ask } = make({ initModel });
    await ask.localStatus();
    await expect(ask.askLocal('q')).rejects.toThrow('not ready');
    expect(initModel).not.toHaveBeenCalled();
  });

  it('a failed enable rejects and leaves the status at needs_download', async () => {
    const { ask } = make({ initModel: async () => { throw new Error('needs a user gesture'); } });
    await expect(ask.enableLocal()).rejects.toThrow('needs a user gesture');
    expect(await ask.localStatus()).toBe('needs_download');
  });
});

describe('askLocal', () => {
  it('returns the trimmed answer, the cited chunks and the real inference result with source ON_DEVICE', async () => {
    const { ask, runLocal } = await enabled();
    const res = await ask.askLocal('What does the adviser want?');
    expect(res.answer).toBe('The adviser wants a risk table.');
    expect(res.citations.map((c) => c.memoryId)).toEqual(['m1', 'm2']);
    expect(res.inference).toMatchObject({ requestedMode: 'only_on_device', inferenceSource: 'ON_DEVICE', latencyMs: 5 });
    expect(runLocal).toHaveBeenCalledTimes(1);
    expect(runLocal.mock.calls[0][0]).toContain('- note 1\n- note 2');
    expect(runLocal.mock.calls[0][0]).not.toMatch(/number|\[\d\]/i); // B4: a cue to cite got a bare "Note [1]" back
  });

  it('carries earlier exchanges until newConversation', async () => {
    const { ask, runLocal } = await enabled();
    await ask.askLocal('first question');
    await ask.askLocal('second question');
    expect(runLocal.mock.calls[0][0]).not.toContain('Earlier in this chat');
    expect(runLocal.mock.calls[1][0]).toContain('Earlier in this chat:\nQ: (most recent) first question\nA: The adviser wants a risk table.');
    ask.newConversation();
    await ask.askLocal('third question');
    expect(runLocal.mock.calls[2][0]).not.toContain('Earlier in this chat');
  });

  it('keeps the last 3 exchanges in full, oldest first, with deduplicated citation ids', async () => {
    const { ask, runLocal } = await enabled({ retrieve: async () => [cite(1), cite(1), cite(2)] });
    for (const q of ['q1', 'q2', 'q3', 'q4 ' + 'x'.repeat(500)]) await ask.askLocal(q);
    const kept = ask.history!();
    expect(kept.map((t) => t.question.slice(0, 2))).toEqual(['q2', 'q3', 'q4']);
    expect(kept[2].question).toHaveLength(503);
    expect(kept[0]).toMatchObject({ answer: 'The adviser wants a risk table.', citationIds: ['m1', 'm2'], source: 'ON_DEVICE' });
    await ask.askLocal('q5');
    const prompt = runLocal.mock.calls[4][0];
    expect(prompt).not.toContain('Q: q1');
    expect(prompt.indexOf('Q: q2')).toBeLessThan(prompt.indexOf('Q: (most recent) q4'));
    expect(prompt).not.toContain('x'.repeat(200)); // short in the local prompt
    ask.newConversation();
    expect(ask.history!()).toEqual([]);
  });

  const cloud = (question: string, answer = 'from the cloud') => ({ question, answer, citationIds: ['m9'], source: 'IN_CLOUD' as const });
  const shape = (ask: { history?: () => { question: string; source: string }[] }) => ask.history!().map((t) => `${t.question}:${t.source}`);

  it('replaces the improved turn in place instead of adding a second one', async () => {
    const { ask } = await enabled();
    await ask.askLocal('one');
    await ask.askLocal('two');
    ask.chat().record(cloud('one'));
    expect(shape(ask)).toEqual(['one:IN_CLOUD', 'two:ON_DEVICE']);
    ask.chat().record(cloud('one', 'improved again'));
    expect(ask.history!().map((t) => t.answer)).toEqual(['improved again', 'The adviser wants a risk table.']);
  });

  it('trims a mixed history to 3 and to the prompt budget', async () => {
    const { ask, runLocal } = await enabled();
    await ask.askLocal('q1');
    ask.chat().record(cloud('q2', 'c'.repeat(60_000)));
    await ask.askLocal('q3');
    ask.chat().record(cloud('q4', 'd'.repeat(60_000)));
    expect(shape(ask)).toEqual(['q2:IN_CLOUD', 'q3:ON_DEVICE', 'q4:IN_CLOUD']);
    await ask.askLocal('q5');
    const prompt = runLocal.mock.calls.at(-1)![0];
    expect(prompt.length).toBeLessThan(PROMPT_BUDGET_CHARS / 4); // long cloud answers are cut to the per-turn cap
    expect(prompt).not.toContain('Q: q1');
    expect(prompt.indexOf('Q: q2')).toBeLessThan(prompt.indexOf('Q: q3'));
    expect(prompt.indexOf('Q: q3')).toBeLessThan(prompt.indexOf('Q: (most recent) q4'));
    // a note that leaves room for the newest turn only
    const newestOnly = buildAskPrompt('q', [cite(1, '')], ask.history!().slice(-1)).prompt.length;
    const tight = buildAskPrompt('q', [cite(1, 'x'.repeat(PROMPT_BUDGET_CHARS - newestOnly - 5))], ask.history!());
    expect(tight.prompt.length).toBeLessThanOrEqual(PROMPT_BUDGET_CHARS);
    expect(tight.used).toHaveLength(1);
    expect(tight.prompt).not.toContain('Q: q3'); // oldest dropped
    expect(tight.prompt).toContain('Q: (most recent) q5');
  });

  it('newConversation clears both kinds and drops a cloud answer still in flight', async () => {
    const { ask } = await enabled();
    await ask.askLocal('local');
    ask.chat().record(cloud('cloud'));
    const inFlight = ask.chat();
    ask.newConversation();
    expect(ask.history!()).toEqual([]);
    inFlight.record(cloud('late'));
    expect(ask.history!()).toEqual([]);
  });

  it('retries a follow-up with the latest question, not an older one', async () => {
    const retrieve = vi.fn(async (q: string) => (q === 'and?' ? [] : [cite(1)]));
    const { ask } = await enabled({ retrieve });
    await ask.askLocal('older');
    await ask.askLocal('latest');
    await ask.askLocal('and?');
    expect(retrieve.mock.calls.at(-1)).toEqual(['latest and?', FOLLOWUP_THRESHOLD]);
  });

  it('drops an answer that finishes after New chat', async () => {
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const { ask } = await enabled({ runLocal: async () => { await held; return reply('late'); } });
    const pending = ask.askLocal('old chat');
    ask.newConversation();
    release();
    await pending;
    expect(ask.history!()).toEqual([]);
  });

  it('still calls the model, with the no-notes prompt, when nothing is retrieved', async () => {
    const { ask, runLocal } = await enabled({ retrieve: async () => [] });
    const res = await ask.askLocal('anything');
    expect(res.citations).toEqual([]);
    expect(runLocal.mock.calls[0][0]).toContain('have a normal conversation');
    expect(runLocal.mock.calls[0][0]).not.toContain('Notes:');
    expect(res.inference.inferenceSource).toBe('ON_DEVICE');
  });

  it('answers a question about the chat from the history when no notes match', async () => {
    // The follow-up retry prepends the previous question; make it miss too, as it did live.
    const miss = await enabled({ retrieve: async (q) => (q === 'what is the risk plan?' ? [cite(1)] : []) });
    await miss.ask.askLocal('what is the risk plan?');
    const res = await miss.ask.askLocal('Summarize everything so far.');
    const prompt = miss.runLocal.mock.calls.at(-1)![0];
    expect(prompt).toContain('Earlier in this chat:\nQ: (most recent) what is the risk plan?\nA: The adviser wants a risk table.');
    expect(prompt).toContain('Use the earlier chat below as context');
    expect(prompt).not.toContain('Notes:');
    expect(prompt.endsWith('Question: Summarize everything so far.')).toBe(true);
    expect(res.citations).toEqual([]);
    // saved with empty citations, counted, left out of history(), and carried only while no notes match
    expect(miss.ask.turnsLeft!()).toBe(8);
    expect(miss.ask.history!().map((x) => x.question)).toEqual(['what is the risk plan?']);
    await miss.ask.askLocal('and again?');
    expect(miss.runLocal.mock.calls.at(-1)![0]).toContain('Summarize everything');
  });

  it('chats normally on an empty vault: "hello" gets a conversational prompt with no refusal wording, then remembers it', async () => {
    const { ask, runLocal } = await enabled({ retrieve: async () => [] });
    await ask.askLocal('hello');
    const first = runLocal.mock.calls[0][0];
    expect(first).toContain('have a normal conversation');
    expect(first.endsWith('Question: hello')).toBe(true);
    expect(first).not.toMatch(/could not find|do(es)? not cover|nor this chat|outside knowledge|Earlier in this chat/i);
    await ask.askLocal('how are you?');
    expect(runLocal.mock.calls[1][0]).toContain('Q: (most recent) hello\nA: ');
  });

  it('keeps the 3-turn and budget rules for a chat-only answer', async () => {
    const turns = [1, 2, 3].map((n) => ({ question: `turn${n}`, answer: 'b'.repeat(60_000) }));
    const { prompt } = buildAskPrompt('q'.repeat(50_000), [], turns);
    expect(prompt.length).toBeLessThanOrEqual(PROMPT_BUDGET_CHARS);
    expect(prompt.indexOf('turn1')).toBeLessThan(prompt.indexOf('turn3'));
    const { ask, runLocal } = await enabled({ retrieve: async (q) => (/^q\d$/.test(q) ? [cite(1)] : []) });
    for (const q of ['q1', 'q2', 'q3', 'q4']) await ask.askLocal(q);
    await ask.askLocal('meta');
    expect(runLocal.mock.calls.at(-1)![0]).not.toContain('Q: q1');
    expect(runLocal.mock.calls.at(-1)![0]).toContain('Q: q2');
  });

  it('never tells the model about "the user", in any of the three prompts', () => {
    const turn = [{ question: 'a', answer: 'b' }];
    for (const { prompt } of [buildAskPrompt('q', [cite(1)], turn), buildAskPrompt('q', [], turn), buildAskPrompt('q', [])]) {
      expect(prompt).toContain('your notes');
      expect(prompt).not.toMatch(/the user|their (own )?notes/i);
    }
  });

  it('does not show the model a refusal sentence when notes were found', async () => {
    const { ask, runLocal } = await enabled();
    await ask.askLocal('q');
    expect(runLocal.mock.calls[0][0]).not.toMatch(/could not find anything/);
  });

  it('retries a topicless follow-up with the previous question prepended, at the stricter floor', async () => {
    const retrieve = vi.fn(async (q: string) => (q.startsWith('Have we') ? [cite(1)] : q.includes('Have we') ? [cite(1)] : []));
    const { ask } = await enabled({ retrieve });
    await ask.askLocal('Have we seen CI/CD?'); // grounded, so it becomes the prior exchange
    const res = await ask.askLocal('what is inside that note?'); // plain retrieval is empty
    expect(retrieve.mock.calls.map((c) => c.slice(0, 2))).toEqual([
      ['Have we seen CI/CD?'],
      ['what is inside that note?'],
      ['Have we seen CI/CD? what is inside that note?', FOLLOWUP_THRESHOLD],
    ]);
    expect(res.citations.map((c) => c.memoryId)).toEqual(['m1']);
  });

  it('does not retry when there is no prior grounded exchange, and does not retry when the plain question already matched', async () => {
    const empty = vi.fn(async (_q: string) => []);
    const first = await enabled({ retrieve: empty });
    await first.ask.askLocal('what is inside that note?');
    expect(empty).toHaveBeenCalledTimes(1);

    const hit = vi.fn(async (_q: string) => [cite(1)]);
    const second = await enabled({ retrieve: hit });
    await second.ask.askLocal('one');
    await second.ask.askLocal('two');
    expect(hit).toHaveBeenCalledTimes(2); // never a third, retry-shaped call
  });

  it('does not carry a no-notes exchange, so its refusal cannot prime the next answer', async () => {
    let notes = false;
    const refusing = vi.fn(async (_p: string) => reply('I could not find anything about that in your notes.'));
    const { ask } = await enabled({ retrieve: async () => (notes ? [cite(1)] : []), runLocal: refusing });
    await ask.askLocal('first, nothing indexed yet');
    notes = true;
    await ask.askLocal('second, now there are notes');
    const second = refusing.mock.calls[1][0];
    expect(second).toContain('- note 1');
    expect(second).not.toContain('Earlier in this chat');
    expect(second).not.toContain('could not find anything');
  });

  it('propagates a model failure without a fabricated answer', async () => {
    const { ask } = await enabled({ runLocal: async () => { throw new Error('The request was cancelled'); } });
    await expect(ask.askLocal('q')).rejects.toThrow('cancelled');
  });
});

describe('turn order in the prompt', () => {
  const turn = (n: number) => ({ question: `turn${n} ` + 'q'.repeat(500), answer: 'a'.repeat(500) });

  it('marks only the newest turn, inside its Q line, oldest first, with and without notes', () => {
    for (const notes of [[cite(1)], []]) {
      const { prompt } = buildAskPrompt('q', notes, [turn(1), turn(2), turn(3)]);
      expect(prompt.match(/\(most recent\)/g)).toHaveLength(1);
      expect([...prompt.matchAll(/^Q: (.*?turn\d)/gm)].map((m) => m[1])).toEqual(['turn1', 'turn2', '(most recent) turn3']);
    }
  });

  it('keeps the 120 and 240 caps on the text, not counting the mark', () => {
    const [, q, a] = /Q: \(most recent\) (.*)\nA: (.*)/.exec(buildAskPrompt('q', [], [turn(1)]).prompt)!;
    expect(q).toHaveLength(120);
    expect(a).toHaveLength(240);
  });

  it('cuts a long history line at a word boundary, and mid-word only when one word fills most of it', () => {
    const line = (answer: string) => /\nA: (.*)/.exec(buildAskPrompt('q', [], [{ question: 'q', answer }]).prompt)![1];
    expect(line('deployment '.repeat(30))).toBe('deployment '.repeat(21).trim() + '…');
    const exact = 'x'.repeat(239) + ' tail'; // the word ends exactly at the cap
    expect(line(exact)).toBe('x'.repeat(239) + '…');
    expect(line('see ' + 'u'.repeat(400))).toBe('see ' + 'u'.repeat(235) + '…');
    expect(line('short answer')).toBe('short answer');
  });
});

describe('buildAskPrompt budget', () => {
  it('never exceeds the character budget, dropping the lowest-ranked notes first', () => {
    const big = Array.from({ length: 80 }, (_, i) => cite(i, 'x'.repeat(800)));
    const { prompt, used } = buildAskPrompt('q', big);
    expect(prompt.length).toBeLessThanOrEqual(PROMPT_BUDGET_CHARS);
    expect(used.length).toBeGreaterThan(0);
    expect(used.length).toBeLessThan(big.length);
    expect(used).toEqual(big.slice(0, used.length)); // a prefix: best-ranked kept
  });

  it('caps a very long question and still fits', () => {
    const { prompt } = buildAskPrompt('q'.repeat(50_000), [cite(1)], [{ question: 'a'.repeat(120), answer: 'b'.repeat(240) }]);
    expect(prompt.length).toBeLessThanOrEqual(PROMPT_BUDGET_CHARS);
  });

  const turns = [1, 2, 3].map((n) => ({ question: `turn${n}`, answer: 'b'.repeat(500) }));

  it('drops the oldest turns before dropping any note', () => {
    // find a note size that leaves room beside the two notes for some turns, but not all three
    const room = PROMPT_BUDGET_CHARS - buildAskPrompt('q', [cite(1, ''), cite(2, '')]).prompt.length - 600;
    const notes = [cite(1, 'x'.repeat(room >> 1)), cite(2, 'y'.repeat(room >> 1))];
    const { prompt, used } = buildAskPrompt('q', notes, turns);
    expect(used).toHaveLength(2);
    expect(prompt.length).toBeLessThanOrEqual(PROMPT_BUDGET_CHARS);
    expect(prompt).not.toContain('turn1');
    expect(prompt).toContain('turn3');
  });

  it('always includes the best-ranked note, cut to fit, with no turns left', () => {
    const { prompt, used } = buildAskPrompt('q', [cite(1, 'x'.repeat(60_000)), cite(2)], turns);
    expect(used.map((c) => c.memoryId)).toEqual(['m1']);
    expect(prompt.length).toBeLessThanOrEqual(PROMPT_BUDGET_CHARS);
    expect(prompt).not.toContain('Earlier in this chat');
    expect(prompt.endsWith('Question: q')).toBe(true);
  });

  it('fits the default k = 4 chunks of 800 chars with room to spare, and keeps them in rank order', () => {
    const four = [1, 2, 3, 4].map((n) => cite(n, `n${n}`.repeat(400)));
    const { prompt, used } = buildAskPrompt('q', four);
    expect(used).toHaveLength(4);
    expect(prompt.length).toBeLessThan(PROMPT_BUDGET_CHARS / 4);
    expect(prompt.indexOf('- n1n1')).toBeGreaterThan(-1);
    expect(prompt.indexOf('- n1n1')).toBeLessThan(prompt.indexOf('- n4n4'));
  });
});

describe('chat limits', () => {
  it('reads both limits at each use, and a chat over a lowered limit is full with 0 left', async () => {
    const limits = { maxChatTurns: 4, historyTurns: 2 };
    const { ask, runLocal } = await enabled({ limits: () => limits });
    for (const q of ['q1', 'q2', 'q3', 'q4']) await ask.askLocal(q);
    expect(ask.limits()).toEqual(limits);
    expect(ask.history().map((t) => t.question)).toEqual(['q3', 'q4']);
    expect(runLocal.mock.calls.at(-1)![0]).not.toContain('q1');
    await expect(ask.askLocal('q5')).rejects.toMatchObject({ name: 'ChatFullError' });
    limits.maxChatTurns = 2;
    expect(ask.turnsLeft()).toBe(0);
    limits.maxChatTurns = 5;
    expect(ask.turnsLeft()).toBe(1);
    await ask.askLocal('q5');
    expect(ask.turnsLeft()).toBe(0);
  });

  it('defaults to 10 turns and 3 of history', async () => {
    expect(make().ask.limits()).toEqual({ maxChatTurns: 10, historyTurns: 3 });
  });
});
