import { describe, expect, it } from 'vitest';
import type { InferenceResult } from '@hybrid/contracts';
import { HybridDb } from '../memory/db';
import { ingest } from '../memory/ingest';
import { retrieve } from '../memory/retrieval';
import { createAskService } from './askService';
import { createEgressService } from './egressService';

// Real IndexedDB, retrieval and both Ask routes. The embedder gives a question an axis no note shares, as in the live app
// where these requests scored under the floor.
const embed = async (texts: string[]) =>
  texts.map((t) => {
    const v = new Float32Array(384);
    v[t.startsWith('Meeting note') ? 1 : 2] = 1;
    return v;
  });
const noNano = async (): Promise<string> => {
  throw new Error('no model');
};
const reply: InferenceResult = { text: 'ok', requestedMode: 'only_on_device', inferenceSource: 'ON_DEVICE', latencyMs: 1 };

async function wired(count: number) {
  const db = new HybridDb(`test-${crypto.randomUUID()}`);
  for (let n = 1; n <= count; n++) {
    await ingest({ db, nano: noNano, embed }, { type: 'note', text: `Meeting note ${n}`, provenance: { channel: 'app', capturedAt: 0 } });
    await new Promise((r) => setTimeout(r, 2));
  }
  const local: string[] = [];
  const ask = createAskService({
    chats: db.chats,
    status: async () => 'ready',
    initModel: async () => {},
    retrieve: (q, threshold) => retrieve({ db, embed, bm25: false }, q, threshold),
    hasNotes: async () => (await db.memories.filter((m) => !m.injectionFlag).count()) > 0,
    runLocal: async (p) => (local.push(p), reply),
  });
  const egress = createEgressService({ db, nano: noNano, runCloud: async () => reply, rehydrate: async (text) => ({ text, unknownPlaceholders: [] }), chat: ask.chat });
  // As the Ask view does it: pick the notes through ask.retrieve, then prepare the gate with their ids.
  const cloudPayload = async (prompt: string) => {
    const memoryIds = [...new Set((await ask.retrieve(prompt)).map((c) => c.memoryId))];
    const p = await egress.prepare({ purpose: 'cloud_ask', prompt, memoryIds });
    if (p.status !== 'ready') throw new Error('expected ready');
    return { memoryIds, payload: p.preview.payload };
  };
  return { ask, local, cloudPayload };
}

const GENERAL = [
  'Summarize all my recent notes.',
  'Summarize my recent notes',
  'What keys or deadlines did I save this week?',
  'Compare my architecture notes',
  'summarize all my notes',
];

describe('requests about the notes in general', () => {
  it.each(GENERAL)('on device attaches the notes: %s', async (q) => {
    const { ask, local } = await wired(7);
    expect((await ask.askLocal(q)).citations).toHaveLength(7);
    expect(local[0]).toContain('- Meeting note 7');
    expect(local[0]).toContain('- Meeting note 1');
  });

  it.each(GENERAL)('in the cloud attaches the notes: %s', async (q) => {
    const { cloudPayload } = await wired(7);
    const { memoryIds, payload } = await cloudPayload(q);
    expect(memoryIds).toHaveLength(7);
    expect(payload).toContain('Meeting note 7');
    expect(payload).not.toContain('No notes are attached');
  });

  it.each(['my notes about docker', 'What did I save about docker?', 'hello'])('keeps normal retrieval: %s', async (q) => {
    const { ask, cloudPayload } = await wired(7);
    expect((await ask.askLocal(q)).citations).toEqual([]);
    expect((await cloudPayload(q)).memoryIds).toEqual([]);
  });

  it('takes the newest notes for a time-scoped request even when some unrelated note clears the floor', async () => {
    const { ask } = await wired(7);
    // This embedder puts a "Meeting note..." question on the notes' own axis, so similarity alone would return TOP_K of them.
    expect((await ask.askLocal('Meeting note: what did I save this week?')).citations).toHaveLength(7);
    expect((await ask.askLocal('Meeting note: compare my notes')).citations).toHaveLength(4);
  });

  it('does not let the follow-up retry pull every note into an unrelated message', async () => {
    const { ask } = await wired(7);
    await ask.askLocal('Summarize my recent notes');
    expect((await ask.askLocal('hello')).citations).toEqual([]);
  });

  it('tells both models that notes exist but none matched, only when the vault has notes', async () => {
    const full = await wired(2);
    await full.ask.askLocal('my notes about docker');
    expect(full.local[0]).toContain('Never say you cannot access');
    expect((await full.cloudPayload('hello')).payload).toContain('Never say you cannot access');
    const empty = await wired(0);
    await empty.ask.askLocal('hello');
    expect(empty.local[0]).not.toContain('cannot access');
    expect((await empty.cloudPayload('hello')).payload).toMatch(/^Current local time: [^\n]+\n\nhello$/);
  });
});
