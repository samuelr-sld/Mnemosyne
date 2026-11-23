import { expect, it } from 'vitest';
import { HybridDb } from './db';
import { createEmbedder } from './embedClient';
import { ingest } from './ingest';
import { rank, RETRIEVAL_THRESHOLD, TOP_K } from './retrieval';
import { NOTES, QUESTIONS } from './retrievalCalibration.fixture';

// Threshold calibration (card P1-BE-04, spec 8.1). Real Chrome, the real worker and the real MiniLM weights, so run
// `pnpm fetch:model` first. Prints the score table that docs/calibration/retrieval-threshold.md records.
const db = new HybridDb(`test-${crypto.randomUUID()}`);
const embed = createEmbedder();
const nano = async (): Promise<string> => {
  throw new Error('no model'); // the Nano pass is irrelevant to retrieval
};

// A question is right when the expected note is among what retrieve() would return at threshold t (or, for no answer, nothing is).
function outcome(t: number, scores: { memoryId: string; score: number }[], answer: string | null) {
  const got = scores.filter((s) => s.score >= t).slice(0, TOP_K);
  return answer === null ? got.length === 0 : got.some((s) => s.memoryId === answer);
}

// Files `pnpm fetch:model` puts under apps/web/public (served at the root by vitest.browser.config.ts).
const NEEDED = ['/models/Xenova/all-MiniLM-L6-v2/onnx/model_quantized.onnx', '/ort/ort-wasm-simd-threaded.asyncify.wasm'];

it('prints the score table and the shipped threshold is a best one', async (ctx) => {
  // A forgotten fetch should read as an instruction, not as a red suite. CI runs fetch:model first, which exits non-zero if a download fails.
  const missing = (await Promise.all(NEEDED.map(async (u) => ((await fetch(u, { method: 'HEAD' })).ok ? null : u)))).filter(Boolean);
  if (missing.length) ctx.skip(`MiniLM files missing (${missing.join(', ')}). Run \`pnpm fetch:model\` first.`);

  const ids = new Map<string, string>(); // memory id -> note name
  for (const [name, text] of Object.entries(NOTES)) {
    const { memory } = await ingest({ db, nano, embed }, { type: 'note', text, provenance: { channel: 'app', capturedAt: 0 } });
    ids.set(memory.id, name);
  }
  const chunks = await db.chunks.toArray();
  expect(chunks.length).toBe(Object.keys(NOTES).length); // every note is one chunk

  const rows: { question: string; answer: string | null; scores: { memoryId: string; score: number }[] }[] = [];
  for (const { question, answer } of QUESTIONS) {
    const [q] = await embed([question]);
    const scores = rank(q, chunks, -1, chunks.length).map((c) => ({ memoryId: ids.get(c.memoryId)!, score: c.score }));
    rows.push({ question, answer, scores });
  }

  const acc = (t: number) => rows.filter((r) => outcome(t, r.scores, r.answer)).length;
  const sweep = Array.from({ length: 61 }, (_, i) => +(0.1 + i * 0.01).toFixed(2)).map((t) => ({ t, correct: acc(t) }));
  const best = Math.max(...sweep.map((s) => s.correct));
  const plateau = sweep.filter((s) => s.correct === best).map((s) => s.t);

  const fmt = (n: number) => n.toFixed(3);
  console.log('CALIBRATION TABLE (question | expected | best score | expected-note score)');
  for (const r of rows) {
    const own = r.answer ? r.scores.find((s) => s.memoryId === r.answer)!.score : NaN;
    console.log(`${r.answer ?? 'NONE'} | top ${r.scores[0].memoryId} ${fmt(r.scores[0].score)} | own ${r.answer ? fmt(own) : '-'} | ${r.question}`);
  }
  console.log('CALIBRATION SWEEP', JSON.stringify(sweep.filter((s) => s.t % 0.05 < 0.0001 || plateau.includes(s.t))));
  console.log(`CALIBRATION best correct=${best}/${rows.length} plateau=${plateau[0]}..${plateau.at(-1)} mid=${((plateau[0] + plateau.at(-1)!) / 2).toFixed(3)}`);

  expect(plateau).toContain(RETRIEVAL_THRESHOLD);
}, 120_000);
