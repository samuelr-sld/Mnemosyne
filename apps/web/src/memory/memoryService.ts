import type { CaptureInput, CaptureProgress, Detection, MemoryItem, MemoryService } from '@hybrid/contracts';
import { mintSanitized, redact } from '@hybrid/shield';
import type { StoredMemory } from './db';
import { firstLine, ingest, isConstraint, resolvePlaceholders, type IngestDeps, type IngestInput } from './ingest';
import { parseFile, parseLink } from './parsers';
import { fallbackSummary, hasPlaceholder, hideValues } from './summary';

// Real MemoryService over Dexie (P1-BE-06). Parsers live in parsers.ts (P1-BE-03).

const TITLE_SCHEMA = {
  type: 'object',
  properties: { title: { type: 'string' }, tags: { type: 'array', items: { type: 'string' } }, summary: { type: 'string' } },
  required: ['title', 'tags', 'summary'],
};
const TITLE_BUDGET_CHARS = 3000; // ~750 tokens at 4 chars/token, far below the 9216-token window

// addCaptured is outside the contract: only the inbox uses it, because CaptureInput has no provenance or extension types.
export type RealMemoryService = Required<MemoryService> & {
  addCaptured(input: IngestInput, committed: () => Promise<void>): Promise<MemoryItem>;
};

export function createMemoryService({ db, nano, embed }: IngestDeps): RealMemoryService {
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((l) => l());
  // contracts-v1: MemoryItem carries no offsets; they are served only by detections(id).
  const toItem = ({ detections: _offsets, suggestions: _suggestions, titleFromFirstLine: _flag, ...item }: StoredMemory): MemoryItem => item;

  // Rows saved before the flag: their stand-in was cut from the raw text (for a link with no title, the whole URL).
  // shortcut: a typed or page title identical to that line is taken for a stand-in too; nothing stored tells them apart.
  const isFirstLineTitle = (row: StoredMemory) =>
    row.titleFromFirstLine ?? (row.title === firstLine(row.rawText) || (row.type === 'link' && row.title === row.rawText.split('\n')[0]));

  // Background job: title, tags and summary from the SANITIZED text, on device only. Routing table 8 allows a cloud
  // fallback here, but invariant 5 says cloud-bound text needs the Egress gate, so this never reaches the cloud.
  // Soft values are hidden first (see summary.ts). A rules-only memory never reaches the model: its names are unknown.
  // Without keepTitle, only a first-line title is rebuilt.
  async function describeMemory(id: string, keepTitle?: boolean): Promise<boolean> {
    const row = await db.memories.get(id);
    if (!row) return false;
    const patch: Partial<StoredMemory> = fallbackSummary(row.type, row.sanitizedText);
    // Dismissed suggestions stay: the user said they are not private. The registry covers values accepted elsewhere.
    const hidden = [...(row.suggestions ?? []).filter((s) => s.status !== 'dismissed'), ...(await db.entities.toArray())];
    const standIn = isFirstLineTitle(row);
    const keep = keepTitle ?? !standIn;
    if (!keep && standIn) Object.assign(patch, { title: firstLine(hideValues(row.sanitizedText, hidden)), titleFromFirstLine: true });
    if (row.protection === 'full') {
      try {
        const parsed = JSON.parse(await nano(
          'Give a short title (max 8 words), up to 5 lowercase tags and a one sentence summary of this note. ' +
          `Keep any [PLACEHOLDER] tokens as they are.\n\n${hideValues(row.sanitizedText, hidden).slice(0, TITLE_BUDGET_CHARS)}`,
          TITLE_SCHEMA,
        )) as { title?: unknown; tags?: unknown; summary?: unknown } | null;
        if (!keep && typeof parsed?.title === 'string' && parsed.title.trim()) {
          Object.assign(patch, { title: hideValues(parsed.title.trim(), hidden).slice(0, 80), titleFromFirstLine: false });
        }
        if (typeof parsed?.summary === 'string' && parsed.summary.trim()) patch.summary = hideValues(parsed.summary.trim(), hidden);
        if (Array.isArray(parsed?.tags)) {
          // A tag that held a hidden value or a placeholder is dropped, not reworded.
          patch.tags = parsed.tags
            .filter((t): t is string => typeof t === 'string' && !hasPlaceholder(t) && hideValues(t, hidden) === t)
            .slice(0, 5);
        }
      } catch {
        // Nano unavailable or bad output: the fallback and the first-line title stay.
      }
    }
    await db.memories.update(id, patch);
    notify();
    return true;
  }
  const describeLater = (id: string, keepTitle: boolean) =>
    void describeMemory(id, keepTitle).catch((e: Error) => console.warn('summary not saved: ' + e.name));

  // Ingests, runs committed() (the inbox ack) once the memory is in Dexie, then tells subscribers and starts the summary job.
  async function store(input: IngestInput, onProgress?: (p: CaptureProgress) => void, committed?: () => Promise<void>, keepTitle?: boolean) {
    const { memory } = await ingest({ db, nano, embed }, input, onProgress);
    try {
      await committed?.();
    } finally {
      notify();
      describeLater(memory.id, !!keepTitle);
    }
    return toItem(memory);
  }

  return {
    // The page title from the extension is kept.
    addCaptured: (input, committed) => store(input, undefined, committed, !!input.title?.trim()),
    async add(input: CaptureInput, onProgress?: (p: CaptureProgress) => void) {
      onProgress?.({ stage: 'parse' });
      const provenance = { channel: 'app' as const, capturedAt: Date.now() };
      // Notes and code are used as typed; links are saved as given and never fetched (CORS, spec 4.2); files go through parsers.ts.
      const { text, title } = 'file' in input ? await parseFile(input) : input.type === 'link' ? parseLink(input) : input;
      // A title the user typed is kept; a file name or a first line is only a stand-in for Nano's title.
      const typed = !('file' in input) && !!input.title?.trim();
      return store({ type: input.type, title, text, provenance }, onProgress, undefined, typed);
    },
    // Contract changes 006 and 008: rewrites the tags and summary of every stored memory, and the title only where it is a
    // first-line stand-in. One at a time, because Nano runs on the main thread.
    async regenerateSummaries() {
      let done = 0;
      for (const id of await db.memories.toCollection().primaryKeys()) if (await describeMemory(id)) done++;
      return done;
    },
    async list() {
      return (await db.memories.orderBy('createdAt').reverse().toArray()).map(toItem);
    },
    async get(id) {
      const row = await db.memories.get(id);
      return row && toItem(row);
    },
    async detections(id) {
      return (await db.memories.get(id))?.detections ?? [];
    },
    async suggestions(id) {
      return ((await db.memories.get(id))?.suggestions ?? []).map(({ value: _value, ...s }) => s);
    },
    // Contract change 002. Accept registers the value and rebuilds sanitizedText from rawText with the existing detections
    // plus this span (they never overlap: ingestion drops Nano spans that touch a rules span), all in one rw transaction (G3).
    async reviewSuggestion(id, start, action) {
      for (let attempt = 0; ; attempt++) {
        try {
          await db.transaction('rw', db.memories, db.entities, async () => {
            const row = await db.memories.get(id);
            const sug = row?.suggestions?.find((s) => s.start === start);
            if (!row || !sug) throw new Error(`No suggestion at ${start} for memory ${id}`);
            if (sug.status !== 'pending') return;
            const suggestions = row.suggestions!.map((s) => (s === sug ? { ...s, status: action === 'accept' ? ('accepted' as const) : ('dismissed' as const) } : s));
            if (action === 'dismiss') return void (await db.memories.update(id, { suggestions }));
            const placeholders = await resolvePlaceholders(db, [sug], () => sug.value);
            const detections: Detection[] = [...row.detections, { ...sug, placeholder: placeholders.get(sug.start)! }].sort((a, b) => a.start - b.start);
            const red = redact(row.rawText, detections, (f) => detections.find((d) => d.start === f.start)!.placeholder, true);
            const minted = mintSanitized(red.text);
            if (!minted.ok) throw new Error('shield: hard-tier match left after redaction: ' + minted.findings.map((f) => f.category).join(', '));
            await db.memories.update(id, { suggestions, detections, sanitizedText: minted.text });
          });
          break;
        } catch (e) {
          if (!isConstraint(e) || attempt >= 4) throw e;
        }
      }
      notify();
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
