import type { Chunk, Entity, Finding, GraphLink, GraphService } from '@hybrid/contracts';
import { findRules, labelFor, mergeFindings, redact } from '@hybrid/shield';
import type { HybridDb, StoredMemory } from '../memory/db';
import { firstLine } from '../memory/ingest';
import { collapse, findOccurrences } from '../memory/nanoPass';

// Memory Constellation data (card P3-BE-02, spec 8.2): one node per memory, linked to its 3 nearest neighbours by mean chunk
// vector. Read-only over Dexie, no model call. A node id is the memory id, so the UI can highlight the memories cited in
// the last answer (AskAnswer.citations[].memoryId) without anything more from this service.

const NEIGHBOURS = 3;

// The stored title is NOT sanitized: it can be a typed or page title, or the raw first line on an older row. The label is rebuilt here, from the
// rules pass plus every value already in the registry. Like sanitizedText, it keeps soft values the user has not accepted.
function labelOf(m: StoredMemory, entities: Entity[]): string {
  // A first-line title is cut at 60 characters, which can leave half a secret that no rule matches: use the sanitized line.
  const title = collapse(m.title === firstLine(m.rawText) ? firstLine(m.sanitizedText) : m.title);
  const lower = title.toLowerCase();
  const known = new Map<string, string>(); // lowercased value -> placeholder
  const spans: Finding[] = [...findRules(title).findings];
  for (const e of entities) {
    const value = collapse(e.value).toLowerCase();
    if (!lower.includes(value)) continue;
    known.set(value, e.placeholder);
    for (const hit of findOccurrences(title, e.value)) spans.push({ ...hit, category: e.category, tier: 'hard', source: 'rules' });
  }
  const placeholderFor = (f: Finding) => known.get(title.slice(f.start, f.end).toLowerCase()) ?? `[${labelFor(f.category)}]`;
  // No literal escaping: a label is never re-hydrated or sent, and it may already hold real placeholders.
  return redact(title, mergeFindings(spans), placeholderFor).text;
}

// Unit-length mean of a memory's chunk vectors. A zero vector means "not embedded", so it is left out; null if none is left.
function meanVector(chunks: Chunk[]): Float32Array | null {
  const sum = new Float32Array(chunks[0]?.embedding.length ?? 0);
  for (const c of chunks) c.embedding.forEach((x, i) => (sum[i] += x));
  const norm = Math.hypot(...sum);
  return norm > 0 ? sum.map((x) => x / norm) : null;
}

const dot = (a: Float32Array, b: Float32Array) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
};

// shortcut: every pair is compared, fine for hundreds of memories; use an index or a worker if build() gets slow.
function nearestLinks(vectors: { id: string; v: Float32Array }[]): GraphLink[] {
  const links = new Map<string, GraphLink>();
  for (const a of vectors) {
    const best = vectors
      .filter((b) => b !== a)
      .map((b) => ({ id: b.id, score: dot(a.v, b.v) }))
      .sort((x, y) => y.score - x.score)
      .slice(0, NEIGHBOURS);
    // Undirected: a pair that picked each other is one link.
    for (const b of best) links.set([a.id, b.id].sort().join(' '), { source: a.id, target: b.id });
  }
  return [...links.values()];
}

export function createGraphService({ db }: { db: HybridDb }): GraphService {
  return {
    async build() {
      const [memories, entities, chunks] = await db.transaction('r', db.memories, db.entities, db.chunks, () =>
        Promise.all([db.memories.orderBy('createdAt').reverse().toArray(), db.entities.toArray(), db.chunks.toArray()]),
      );
      const byMemory = Map.groupBy(chunks, (c) => c.memoryId);
      return {
        nodes: memories.map((m) => ({
          id: m.id,
          label: labelOf(m, entities),
          type: m.type,
          channel: m.provenance.channel,
          protection: m.protection,
        })),
        links: nearestLinks(
          memories.flatMap((m) => {
            const v = meanVector(byMemory.get(m.id) ?? []);
            return v ? [{ id: m.id, v }] : [];
          }),
        ),
      };
    },
  };
}
