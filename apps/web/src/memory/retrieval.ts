import type { Chunk, Citation } from '@hybrid/contracts';
import MiniSearch from 'minisearch';
import type { HybridDb } from './db';
import type { Embed } from './embedClient';
import { splitForNano } from './nanoPass';

// Retrieval (spec 8.1, card P1-BE-04). Brute-force dot product over raw chunks; vectors are L2-normalized, so it is cosine.

export const TOP_K = 4;
// Spec 8.1 started at 0.45; the 20-pair calibration (docs/calibration/retrieval-threshold.md) found 0.21 to 0.25 best and this is its middle.
export const RETRIEVAL_THRESHOLD = 0.23;
// A follow-up with no topic of its own ("what does it say?") is retried with the previous question prepended, at this stricter floor.
// Measured on one note with the real model (docs/calibration/retrieval-threshold.md): follow-ups 0.55 to 0.69, unrelated questions up to 0.40.
export const FOLLOWUP_THRESHOLD = 0.5;
// Set to true if the organizers rule out non-generative local embeddings (spec Section 15): retrieval turns lexical.
export const USE_BM25_FALLBACK = false;

export interface RetrievalDeps {
  db: HybridDb;
  embed: Embed;
  bm25?: boolean; // defaults to USE_BM25_FALLBACK; a parameter so the lexical path can be tested
}

const dot = (a: Float32Array, b: Float32Array) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
};

const cite = (c: Chunk, score: number): Citation => ({ memoryId: c.memoryId, chunkIndex: c.index, text: c.text, score });

// Pure: the best `k` chunks scoring at least `threshold`, best first.
export function rank(query: Float32Array, chunks: Chunk[], threshold = RETRIEVAL_THRESHOLD, k = TOP_K): Citation[] {
  return chunks
    .map((c) => cite(c, dot(query, c.embedding)))
    .filter((c) => c.score >= threshold)
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

// Chunks of a flagged memory are never candidates (D12). Checked at query time, so clearing a flag takes effect at once
// without re-embedding.
async function candidates(db: HybridDb): Promise<Chunk[]> {
  const flagged = new Set(await db.memories.filter((m) => m.injectionFlag).primaryKeys());
  return (await db.chunks.toArray()).filter((c) => !flagged.has(c.memoryId));
}

// A request about the whole vault has no topic, so no chunk reaches the floor. It counts only when every word is a generic
// one: "summarize all my recent notes" is, "summarize the thesis notes" is not, and neither is "summarize everything so
// far" (about the chat).
// shortcut: "this week" and "today" are not date filters; the newest notes are attached. Filter on createdAt if it matters.
const GENERIC = new Set(
  ('a about all an and any are brain brief can could do entire everything full get give have i in is know list me memories memory my note notes of ' +
    'overview please quick recap review save saved short show stored summarise summarize summary tell the vault what whats whole you your ' +
    'added from last latest month new newest past recent recently this today week weeks').split(' '),
);
const ASKS = /\b(summari[sz]e|summary|overview|recap|list|show|review|what|whats)\b/;
const EVERY_NOTE = /\b(all|everything|notes|memories|vault|brain)\b|\bi (have )?(know|saved?|stored)\b|\bdo i have\b/;

export function isWholeVaultQuestion(question: string): boolean {
  const q = question.toLowerCase().replace(/'/g, '').match(/[\p{L}\p{N}]+/gu) ?? [];
  const text = q.join(' ');
  return ASKS.test(text) && EVERY_NOTE.test(text) && q.every((w) => GENERIC.has(w));
}

// Wider: the question points at the notes in general but also has other words ("compare my architecture notes"). It is
// searched normally, and only an empty result falls back to the newest notes. "notes about docker" names a topic, so an
// empty result stays empty.
const THE_NOTES = /\bmy (?:[\p{L}\p{N}-]+ ){0,3}?(?:notes?|memories|brain|vault)\b|\b(?:did|have) i\b.*\bsaved?\b|\bi (?:have )?(?:saved|stored)\b/u;
const NAMES_TOPIC = /\b(?:notes?|memories|brain|vault|save|saved|stored) (?:about|on|regarding|related to|mentioning) (?!this\b|the (?:past|last)\b)/;

// A request about the notes that is scoped by time goes by recency even when similarity finds something: with the real
// model, "what keys or deadlines did I save this week?" matched the grocery, gym and team notes and missed the deadline.
const BY_TIME = /\b(?:recent|recently|latest|newest|today|this week|this month|past week|last week)\b/i;

export function asksAboutNotes(question: string): boolean {
  const text = (question.toLowerCase().replace(/'/g, '').match(/[\p{L}\p{N}]+/gu) ?? []).join(' ');
  return isWholeVaultQuestion(question) || (THE_NOTES.test(text) && !NAMES_TOPIC.test(text));
}

// One chunk (the first) of every candidate memory, newest memory first. The caller takes as many as its budget holds.
// shortcut: only the opening ~800 chars of a long note are shown on device; use stored summaries if that reads too thin.
async function newestFirst(db: HybridDb, chunks: Chunk[]): Promise<Citation[]> {
  const first = new Map<string, Chunk>();
  for (const c of chunks) if (c.index < (first.get(c.memoryId)?.index ?? Infinity)) first.set(c.memoryId, c);
  const memories = await db.memories.orderBy('createdAt').reverse().primaryKeys();
  return memories.flatMap((id) => (first.has(id) ? [cite(first.get(id)!, 0)] : []));
}

const BATCH = 8;// texts per worker message, so capture can report progress
// A stalled model download never rejects, and a capture stores nothing until embedding ends. Per batch, so a large file
// that keeps moving is not cut off. The first batch includes the model load.
// shortcut: the call is abandoned and the worker kept, so while it stays stuck each capture waits this long again.
const EMBED_TIMEOUT_MS = 60_000;

function within<T>(ms: number, work: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('embedding timed out')), ms);
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

// Chunks the raw text into 800/100 windows (the same ~200-token window the Nano pass uses) and embeds them. Runs BEFORE
// the Dexie transaction (G3); ingest inserts the result with the memory. If the model cannot load (weights missing, worker
// crash) or stalls, the chunks are kept with zero vectors: the capture still succeeds and a later query embeds them.
export async function embedChunks(
  embed: Embed,
  rawText: string,
  onProgress?: (done: number, total: number) => void,
  bm25 = USE_BM25_FALLBACK,
): Promise<Omit<Chunk, 'id' | 'memoryId'>[]> {
  const texts = splitForNano(rawText);
  const vectors: Float32Array[] = [];
  onProgress?.(0, texts.length);
  try {
    // Lexical mode needs no vectors, and embeddings may be what was ruled out, so it skips the model.
    for (let i = 0; !bm25 && i < texts.length; i += BATCH) {
      vectors.push(...(await within(EMBED_TIMEOUT_MS, embed(texts.slice(i, i + BATCH)))));
      onProgress?.(vectors.length, texts.length);
    }
  } catch (e) {
    console.warn('embedding failed, memory is stored without vectors', e);
    vectors.length = 0;
  }
  return texts.map((text, index) => ({ index, text, embedding: vectors[index] ?? new Float32Array(384) }));
}

// Chunks stored with zero vectors (the model failed to load at capture, or BM25 mode skipped embedding) are embedded here,
// on the first vector query that can, so a failed capture heals itself. Runs outside any transaction (G3); a failure
// leaves them as they were and the query still answers from the rest.
async function heal(db: HybridDb, embed: Embed, chunks: Chunk[]): Promise<void> {
  const missing = chunks.filter((c) => c.embedding.every((x) => x === 0));
  try {
    for (let i = 0; i < missing.length; i += BATCH) {
      const part = missing.slice(i, i + BATCH);
      const vectors = await embed(part.map((c) => c.text));
      part.forEach((c, j) => (c.embedding = vectors[j]));
      await db.chunks.bulkPut(part);
    }
  } catch (e) {
    console.warn('re-embedding chunks without vectors failed', e);
  }
}

export async function retrieve({ db, embed, bm25 = USE_BM25_FALLBACK }: RetrievalDeps, question: string, threshold = RETRIEVAL_THRESHOLD): Promise<Citation[]> {
  const chunks = await candidates(db);
  // Neither rule applies to the follow-up retry, which passes a stricter floor: its text holds the previous question, so
  // "hello" after "summarize my notes" would pull every note.
  const aboutNotes = threshold === RETRIEVAL_THRESHOLD && asksAboutNotes(question);
  if (isWholeVaultQuestion(question) || (aboutNotes && BY_TIME.test(question))) return newestFirst(db, chunks); // no floor, no TOP_K
  const found = bm25 ? lexical(chunks, question) : await similar({ db, embed }, chunks, question, threshold);
  return found.length || !aboutNotes ? found : newestFirst(db, chunks);
}

async function similar({ db, embed }: RetrievalDeps, chunks: Chunk[], question: string, threshold: number): Promise<Citation[]> {
  const query = (await embed([question]))[0];
  await heal(db, embed, chunks);
  return rank(query, chunks, threshold);
}

function lexical(chunks: Chunk[], question: string): Citation[] {
  // shortcut: the index is rebuilt on every query and BM25 scores have no floor, so any chunk sharing a term can return;
  // upgrade (cache the index, calibrate a score floor) if this fallback ever ships as the default.
  const index = new MiniSearch<Chunk>({ fields: ['text'], idField: 'id' });
  index.addAll(chunks);
  const byId = new Map(chunks.map((c) => [c.id, c]));
  return index
    .search(question)
    .slice(0, TOP_K)
    .map((r) => cite(byId.get(r.id)!, r.score));
}
