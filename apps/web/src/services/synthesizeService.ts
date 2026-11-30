import type { EgressLog, EgressService, SafeCopyResult, SynthesizeService } from '@hybrid/contracts';
import { findPrivate, keptIn, mintSanitized } from '@hybrid/shield';
import type { HybridDb } from '../memory/db';

// Synthesize and Safe Copy (spec 4.5, P2-BE-04 scope kept to what the wiring needs). Synthesize is the Egress gate with the
// synthesis instruction applied; Safe Copy copies sanitized text to the clipboard and logs it. Nothing here calls a model.

export interface SynthesizeDeps {
  db: HybridDb;
  egress: EgressService;
  isOnline?: () => boolean;
}

const SYSTEM = 'Combine your notes below into one clear answer, calling them "your notes". Keep every [PLACEHOLDER] token exactly as written. ';

export function createSynthesizeService({ db, egress, isOnline = () => navigator.onLine }: SynthesizeDeps): SynthesizeService {
  return {
    async prepare(memoryIds, instruction, acknowledgedFlagged) {
      if (!isOnline()) throw new Error('Synthesize is disabled while offline.');
      return egress.prepare({ purpose: 'synthesis', prompt: SYSTEM + instruction, memoryIds, acknowledgedFlagged });
    },

    async safeCopy(memoryIds, acknowledgedFlagged): Promise<SafeCopyResult> {
      const rows = await db.memories.bulkGet(memoryIds);
      const missing = memoryIds.filter((_, i) => !rows[i]);
      if (missing.length) throw new Error('Unknown memories: ' + missing.join(', '));
      const memories = rows.map((m) => m!);
      const flaggedMemoryIds = memories.filter((m) => m.injectionFlag && !(acknowledgedFlagged ?? []).includes(m.id)).map((m) => m.id);
      if (flaggedMemoryIds.length) return { status: 'blocked', flaggedMemoryIds };
      // G6: the stored text is re-scanned, so a rule added after capture still applies. A hit stops the copy instead of
      // silently editing the text; the memory needs re-capturing.
      const stored = memories.map((m) => m.sanitizedText).join('\n\n');
      const kept = memories.flatMap((m) => m.kept ?? []);
      const minted = mintSanitized(stored, kept);
      if (!minted.ok) throw new Error('safe copy: hard-tier match left in stored text: ' + minted.findings.map((f) => f.category).join(', '));
      // Notes saved before findPrivate() can still hold an address the mint check does not look for.
      const isKept = keptIn(stored, kept);
      if (findPrivate(stored).findings.some((f) => f.category === 'email' && !isKept(f))) throw new Error('safe copy: an email address is left in stored text');
      const found = minted.text.match(/\[[A-Z][A-Z_]*_\d+\]/g) ?? [];
      const rowsFor = await db.entities.bulkGet([...new Set(found)]);
      const log: EgressLog = {
        id: crypto.randomUUID(),
        timestamp: Date.now(),
        purpose: 'safe_copy',
        memoryIds,
        payload: minted.text,
        redactedCount: found.length,
        categories: [...new Set(rowsFor.filter((r) => r).map((r) => r!.category))],
        requestedMode: 'NONE',
        inferenceSource: null,
      };
      await db.egressLogs.add(log);
      return { status: 'ready', text: minted.text, log };
    },
  };
}
