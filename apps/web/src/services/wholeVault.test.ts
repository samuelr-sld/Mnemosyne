import { describe, expect, it } from 'vitest';
import type { Citation, InferenceResult } from '@hybrid/contracts';
import { isWholeVaultQuestion } from '../memory/retrieval';
import { buildAskPrompt, CLOUD_VAULT_NOTES, coverageNote, createAskService, PROMPT_BUDGET_CHARS, type AskDeps } from './askService';

const notes = (count: number, size = 20): Citation[] =>
  Array.from({ length: count }, (_, i) => ({ memoryId: `m${i}`, chunkIndex: 0, text: `note ${i} ` + 'x'.repeat(size), score: 0 }));
const reply: InferenceResult = { text: 'Overview.', requestedMode: 'only_on_device', inferenceSource: 'ON_DEVICE', latencyMs: 1 };
const make = (found: Citation[]) => {
  const prompts: string[] = [];
  const ask = createAskService({
    chats: { put: async () => '' } as unknown as AskDeps['chats'],
    status: async () => 'ready',
    initModel: async () => {},
    retrieve: async () => found,
    runLocal: async (p) => (prompts.push(p), reply),
  });
  return { ask, prompts };
};

describe('isWholeVaultQuestion', () => {
  it.each([
    'summarize all my notes',
    'Summarise everything.',
    'Give me an overview of my notes',
    'list all',
    'What do I have?',
    "what's in my vault?",
    'what do I know',
    'Can you recap all of my saved memories?',
    'what are my notes about',
  ])('yes: %s', (q) => expect(isWholeVaultQuestion(q)).toBe(true));

  it.each([
    'hello',
    'summarize it',
    'Summarize everything so far.',
    'summarize my notes about docker',
    'what do I know about the thesis?',
    'list all the API endpoints',
    'what do you know',
    'what did the adviser say',
    'I wrote everything down',
    '',
  ])('no: %s', (q) => expect(isWholeVaultQuestion(q)).toBe(false));
});

describe('whole-vault ask on device', () => {
  it('attaches every note that fits, with the overview instruction and no coverage line', async () => {
    const { ask, prompts } = make(notes(12));
    const res = await ask.askLocal('summarize all my notes');
    expect(res.citations).toHaveLength(12);
    expect(prompts[0]).toContain('one line for each note');
    expect(prompts[0]).not.toContain('do not cover it');
    expect(res.answer).toBe('Overview.');
  });

  it('stays inside the budget and says how many of the most recent notes it covers', async () => {
    const { ask, prompts } = make(notes(60, 800));
    const res = await ask.askLocal('summarize all my notes');
    expect(prompts[0].length).toBeLessThanOrEqual(PROMPT_BUDGET_CHARS);
    expect(res.citations.length).toBeLessThan(60);
    expect(res.citations.map((c) => c.memoryId)).toEqual(notes(res.citations.length).map((c) => c.memoryId));
    expect(res.answer).toBe(`Overview.\n\n${coverageNote(res.citations.length)}`);
  });

  it('adds no coverage line to a normal question, and keeps its instruction', async () => {
    const { ask, prompts } = make(notes(60, 800).map((c) => ({ ...c, score: 0.5 }))); // matched by similarity
    expect((await ask.askLocal('what did the adviser say')).answer).toBe('Overview.');
    expect(prompts[0]).toContain('do not cover it');
    expect(buildAskPrompt('what did the adviser say', notes(2)).prompt).not.toContain('one line for each note');
  });

  it('caps the notes handed to a cloud ask, for a whole-vault question only', async () => {
    const { ask } = make(notes(30));
    expect(await ask.retrieve('summarize all my notes')).toHaveLength(CLOUD_VAULT_NOTES);
    expect(await ask.retrieve('what did the adviser say')).toHaveLength(30); // retrieval itself already holds these to TOP_K
  });
});
