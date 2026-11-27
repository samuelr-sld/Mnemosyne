import type { Detection, LocalStatus, MemoryItem, MemoryService, Suggestion } from '@hybrid/contracts';

export type MemoryServiceWithRegenerate = MemoryService & {
  regenerateSummaries?: () => Promise<number>;
};

export interface RegenerateSummariesState {
  visible: boolean;
  enabled: boolean;
  disabledReason: string | null;
}

export function hasRegenerateSummaries(memory: MemoryService): boolean {
  return typeof (memory as MemoryServiceWithRegenerate).regenerateSummaries === 'function';
}

export function getRegenerateSummariesState(input: {
  hasMethod: boolean;
  nanoStatus: LocalStatus | null;
  memoryCount: number;
  isLoading: boolean;
  isRegenerating: boolean;
}): RegenerateSummariesState {
  if (!input.hasMethod) {
    return { visible: false, enabled: false, disabledReason: null };
  }
  if (input.isRegenerating) {
    return {
      visible: true,
      enabled: false,
      disabledReason: 'Regenerating tags and summaries on-device...',
    };
  }
  if (input.nanoStatus === null) {
    return {
      visible: true,
      enabled: false,
      disabledReason: 'Checking on-device Gemini Nano availability...',
    };
  }
  if (input.nanoStatus === 'needs_download') {
    return {
      visible: true,
      enabled: false,
      disabledReason:
        'Disabled until on-device Gemini Nano is enabled (otherwise only fallback summaries would be written).',
    };
  }
  if (input.nanoStatus === 'downloading') {
    return {
      visible: true,
      enabled: false,
      disabledReason: 'Disabled while on-device Gemini Nano is downloading.',
    };
  }
  if (input.nanoStatus === 'unavailable') {
    return {
      visible: true,
      enabled: false,
      disabledReason: 'Disabled: on-device Gemini Nano is unavailable on this device.',
    };
  }
  if (input.isLoading) {
    return {
      visible: true,
      enabled: false,
      disabledReason: 'Loading local memories...',
    };
  }
  if (input.memoryCount === 0) {
    return {
      visible: true,
      enabled: false,
      disabledReason: 'Capture a memory first to regenerate summaries.',
    };
  }
  return { visible: true, enabled: true, disabledReason: null };
}

export function formatRegenerateConfirmCopy(memoryCount: number): string {
  const noun = memoryCount === 1 ? 'memory' : 'memories';
  return 'Rewrites tags and summaries of all ' + memoryCount + ' ' + noun + '; titles are kept.';
}

export function formatRegenerateResultCopy(updatedCount: number): string {
  const noun = updatedCount === 1 ? 'memory' : 'memories';
  return 'Updated ' + updatedCount + ' ' + noun;
}

export type VaultFilter = 'all' | 'full' | 'rules_only' | 'flagged';

export interface VaultDiffSegment {
  text: string;
  start: number;
  end: number;
  detection: Detection | null;
  detectionIndex: number | null;
}

export interface VaultDiffResult {
  rawSegments: VaultDiffSegment[];
  sanitizedSegments: VaultDiffSegment[];
  detections: Detection[];
  exactAlignment: boolean;
  hardCount: number;
  softCount: number;
  rulesCount: number;
  nanoCount: number;
}

/** Sort detections in canonical G4 order: start ascending, then length descending. */
export function sortDetections(detections: readonly Detection[]): Detection[] {
  return [...detections].sort((a, b) => a.start - b.start || b.end - b.start - (a.end - a.start));
}

/** Sort soft-tier suggestions in canonical G4 order: start ascending, then length descending. */
export function sortSuggestions(suggestions: readonly Suggestion[]): Suggestion[] {
  return [...suggestions].sort((a, b) => a.start - b.start || b.end - b.start - (a.end - a.start));
}

/** Partition suggestions by review status while preserving canonical offset order. */
export function partitionSuggestions(suggestions: readonly Suggestion[]): {
  pending: Suggestion[];
  accepted: Suggestion[];
  dismissed: Suggestion[];
} {
  const pending: Suggestion[] = [];
  const accepted: Suggestion[] = [];
  const dismissed: Suggestion[] = [];
  for (const s of sortSuggestions(suggestions)) {
    if (s.status === 'pending') {
      pending.push(s);
    } else if (s.status === 'accepted') {
      accepted.push(s);
    } else {
      dismissed.push(s);
    }
  }
  return { pending, accepted, dismissed };
}

/** Extract the raw text span referenced by a UTF-16 Suggestion offset range. */
export function extractSuggestionText(
  rawText: string,
  suggestion: Pick<Suggestion, 'start' | 'end'>
): string {
  const start = Math.max(0, Math.min(suggestion.start, rawText.length));
  const end = Math.max(start, Math.min(suggestion.end, rawText.length));
  return rawText.slice(start, end);
}

function findUnescapedIndex(haystack: string, needle: string, fromIndex: number): number {
  if (!needle) {
    return -1;
  }
  let idx = haystack.indexOf(needle, fromIndex);
  while (idx !== -1) {
    let slashes = 0;
    while (idx - 1 - slashes >= 0 && haystack[idx - 1 - slashes] === '\\') {
      slashes++;
    }
    if (slashes % 2 === 0) {
      return idx;
    }
    idx = haystack.indexOf(needle, idx + 1);
  }
  return -1;
}

function tryBuildExactSanitizedSegments(
  rawText: string,
  sanitizedText: string,
  sorted: readonly Detection[]
): VaultDiffSegment[] | null {
  let prevRawEnd = 0;
  let sanCursor = 0;
  const segments: VaultDiffSegment[] = [];

  for (let i = 0; i < sorted.length; i++) {
    const d = sorted[i];
    const gap = rawText.slice(prevRawEnd, d.start);
    if (!sanitizedText.startsWith(gap, sanCursor)) {
      return null;
    }
    if (gap.length > 0) {
      segments.push({
        text: gap,
        start: sanCursor,
        end: sanCursor + gap.length,
        detection: null,
        detectionIndex: null,
      });
      sanCursor += gap.length;
    }

    if (!d.placeholder || !sanitizedText.startsWith(d.placeholder, sanCursor)) {
      return null;
    }
    segments.push({
      text: d.placeholder,
      start: sanCursor,
      end: sanCursor + d.placeholder.length,
      detection: d,
      detectionIndex: i,
    });
    sanCursor += d.placeholder.length;
    prevRawEnd = d.end;
  }

  const tail = rawText.slice(prevRawEnd);
  if (sanitizedText.slice(sanCursor) !== tail) {
    return null;
  }
  if (tail.length > 0) {
    segments.push({
      text: tail,
      start: sanCursor,
      end: sanCursor + tail.length,
      detection: null,
      detectionIndex: null,
    });
  }

  return segments;
}

function buildFallbackSanitizedSegments(
  sanitizedText: string,
  sorted: readonly Detection[]
): VaultDiffSegment[] {
  let sanCursor = 0;
  const segments: VaultDiffSegment[] = [];

  for (let i = 0; i < sorted.length; i++) {
    const d = sorted[i];
    const pos = findUnescapedIndex(sanitizedText, d.placeholder, sanCursor);
    if (pos === -1) {
      continue;
    }
    if (pos > sanCursor) {
      segments.push({
        text: sanitizedText.slice(sanCursor, pos),
        start: sanCursor,
        end: pos,
        detection: null,
        detectionIndex: null,
      });
    }
    const end = pos + d.placeholder.length;
    segments.push({
      text: d.placeholder,
      start: pos,
      end,
      detection: d,
      detectionIndex: i,
    });
    sanCursor = end;
  }

  if (sanCursor < sanitizedText.length) {
    segments.push({
      text: sanitizedText.slice(sanCursor),
      start: sanCursor,
      end: sanitizedText.length,
      detection: null,
      detectionIndex: null,
    });
  }

  return segments;
}

/**
 * Align raw text and sanitized text segments against Shield UTF-16 Detection offsets
 * (start inclusive, end exclusive). Falls back to unescaped placeholder matching when
 * sanitized gaps differ from raw gaps (e.g., G5 literal placeholder escaping).
 */
export function buildVaultDiff(
  rawText: string,
  sanitizedText: string,
  detections: readonly Detection[]
): VaultDiffResult {
  const sorted = sortDetections(detections);
  const rawSegments: VaultDiffSegment[] = [];
  let rawCursor = 0;
  let rawBoundsValid = true;

  for (let i = 0; i < sorted.length; i++) {
    const d = sorted[i];
    if (
      !Number.isInteger(d.start) ||
      !Number.isInteger(d.end) ||
      d.start < rawCursor ||
      d.start >= d.end ||
      d.end > rawText.length
    ) {
      rawBoundsValid = false;
    }

    const start = Math.max(rawCursor, Math.min(d.start, rawText.length));
    const end = Math.max(start, Math.min(d.end, rawText.length));

    if (start > rawCursor) {
      rawSegments.push({
        text: rawText.slice(rawCursor, start),
        start: rawCursor,
        end: start,
        detection: null,
        detectionIndex: null,
      });
      rawCursor = start;
    }

    if (end > start) {
      rawSegments.push({
        text: rawText.slice(start, end),
        start,
        end,
        detection: d,
        detectionIndex: i,
      });
      rawCursor = end;
    }
  }

  if (rawCursor < rawText.length) {
    rawSegments.push({
      text: rawText.slice(rawCursor),
      start: rawCursor,
      end: rawText.length,
      detection: null,
      detectionIndex: null,
    });
  }

  const exactSanitized = rawBoundsValid
    ? tryBuildExactSanitizedSegments(rawText, sanitizedText, sorted)
    : null;
  const exactAlignment = exactSanitized !== null;
  const sanitizedSegments = exactSanitized ?? buildFallbackSanitizedSegments(sanitizedText, sorted);

  let hardCount = 0;
  let softCount = 0;
  let rulesCount = 0;
  let nanoCount = 0;
  for (const d of sorted) {
    if (d.tier === 'hard') {
      hardCount++;
    } else {
      softCount++;
    }
    if (d.source === 'rules') {
      rulesCount++;
    } else {
      nanoCount++;
    }
  }

  return {
    rawSegments,
    sanitizedSegments,
    detections: sorted,
    exactAlignment,
    hardCount,
    softCount,
    rulesCount,
    nanoCount,
  };
}

/** Count memories across Vault filter tabs. */
export function countVaultCategories(items: readonly MemoryItem[]): {
  all: number;
  full: number;
  rulesOnly: number;
  flagged: number;
} {
  let full = 0;
  let rulesOnly = 0;
  let flagged = 0;
  for (const item of items) {
    if (item.protection === 'full') {
      full++;
    } else {
      rulesOnly++;
    }
    if (item.injectionFlag) {
      flagged++;
    }
  }
  return {
    all: items.length,
    full,
    rulesOnly,
    flagged,
  };
}

/** Filter memories by protection/flag tab and case-insensitive search query. */
export function filterMemories(
  items: readonly MemoryItem[],
  filter: VaultFilter,
  query: string
): MemoryItem[] {
  const needle = query.trim().toLowerCase();
  return items.filter((item) => {
    if (filter === 'full' && item.protection !== 'full') {
      return false;
    }
    if (filter === 'rules_only' && item.protection !== 'rules_only') {
      return false;
    }
    if (filter === 'flagged' && !item.injectionFlag) {
      return false;
    }
    if (!needle) {
      return true;
    }
    const haystack = [
      item.title,
      item.id,
      item.type,
      item.summary,
      item.tags.join(' '),
      item.provenance.siteUrl ?? '',
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(needle);
  });
}
