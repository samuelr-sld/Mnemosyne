import type { CaptureInput, CaptureProgress, MemoryItem, MemoryService } from '@hybrid/contracts';
import { ingest, type IngestDeps } from './ingest';

// Real MemoryService over Dexie (P1-BE-06). Parsers (PDF) arrive with P1-BE-03 and embeddings with P1-BE-04.

const TITLE_SCHEMA = {
  type: 'object',
  properties: { title: { type: 'string' }, tags: { type: 'array', items: { type: 'string' } }, summary: { type: 'string' } },
  required: ['title', 'tags', 'summary'],
};
const TITLE_BUDGET_CHARS = 3000; // ~750 tokens at 4 chars/token, far below the 9216-token window

export function createMemoryService({ db, nano }: IngestDeps): MemoryService {
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((l) => l());

  // Background job: title, tags and summary from the SANITIZED text, on device only. Routing table 8 allows a cloud
  // fallback here, but invariant 5 says cloud-bound text needs the Egress gate, so this never reaches the cloud.
  async function titleJob(id: string, sanitized: string) {
    try {
      const parsed = JSON.parse(await nano(
        'Give a short title (max 8 words), up to 5 lowercase tags and a one sentence summary of this note. ' +
        `Keep any [PLACEHOLDER] tokens as they are.\n\n${sanitized.slice(0, TITLE_BUDGET_CHARS)}`,
        TITLE_SCHEMA,
      )) as { title?: unknown; tags?: unknown; summary?: unknown };
      const patch: Partial<MemoryItem> = {};
      if (typeof parsed.title === 'string' && parsed.title.trim()) patch.title = parsed.title.trim().slice(0, 80);
      if (Array.isArray(parsed.tags)) patch.tags = parsed.tags.filter((t): t is string => typeof t === 'string').slice(0, 5);
      if (typeof parsed.summary === 'string') patch.summary = parsed.summary.trim();
      await db.memories.update(id, patch);
      notify();
    } catch {
      // Nano unavailable or bad output: the first-line title stays.
    }
  }

  return {
    async add(input: CaptureInput, onProgress?: (p: CaptureProgress) => void) {
      onProgress?.({ stage: 'parse' });
      const provenance = { channel: 'app' as const, capturedAt: Date.now() };
      let text: string;
      let title: string | undefined;
      if (input.type === 'note' || input.type === 'code') {
        ({ text, title } = input);
      } else if (input.type === 'link') {
        // Saved as given, never fetched (CORS, spec 4.2).
        text = [input.url, input.note].filter(Boolean).join('\n');
        title = input.title ?? input.url;
      } else if (input.type === 'text_file') {
        text = await input.file.text();
        title = input.file.name;
      } else {
        throw new Error('PDF parsing is not available yet (P1-BE-03).');
      }
      const type = input.type;
      const { memory, nano: n } = await ingest({ db, nano }, { type, title, text, provenance }, onProgress);
      notify();
      if (n.available) void titleJob(memory.id, memory.sanitizedText);
      return memory;
    },
    list: () => db.memories.orderBy('createdAt').reverse().toArray(),
    get: (id) => db.memories.get(id),
    async detections(id) {
      return (await db.memories.get(id))?.detections ?? [];
    },
    async clearInjectionFlag(id) {
      await db.memories.update(id, { injectionFlag: false });
      notify();
    },
    // The registry (entities) stays so placeholders remain stable.
    async remove(id) {
      await db.transaction('rw', db.memories, db.chunks, async () => {
        await db.memories.delete(id);
        await db.chunks.where('memoryId').equals(id).delete();
      });
      notify();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
