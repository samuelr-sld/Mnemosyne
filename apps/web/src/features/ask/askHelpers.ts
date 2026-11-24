import type { Citation, LocalStatus, MemoryItem } from '@hybrid/contracts';

export const CLOUD_DEFAULT_STORAGE_KEY = 'hybrid.ask.cloudByDefault';

export type AskRouteTarget = 'checking' | 'local' | 'local_fallback' | 'cloud';

export function readCloudByDefaultPref(): boolean {
  try {
    return globalThis.localStorage?.getItem(CLOUD_DEFAULT_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeCloudByDefaultPref(enabled: boolean): void {
  try {
    globalThis.localStorage?.setItem(CLOUD_DEFAULT_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

/**
 * Resolve how submitting a question routes under D17 and spec 4.4:
 * - Nano ready + toggle off -> local
 * - Nano ready + toggle on + online -> cloud (through Egress Gate)
 * - Nano ready + toggle on + offline -> local_fallback (spec Table 8 row 4)
 * - Nano unavailable / needs_download / downloading -> cloud (R14: through Egress Gate, no dead end)
 */
export function resolveAskRoute(input: {
  localStatus: LocalStatus | null;
  cloudByDefault: boolean;
  isOffline: boolean;
}): AskRouteTarget {
  if (input.localStatus === null) {
    return 'checking';
  }
  if (input.localStatus === 'ready') {
    if (!input.cloudByDefault) {
      return 'local';
    }
    return input.isOffline ? 'local_fallback' : 'cloud';
  }
  return 'cloud';
}

export const CHUNK_PREVIEW_LIMIT = 260;

export const STARTER_QUESTIONS: readonly string[] = [
  'What worker config and retrieval architecture notes do I have?',
  'Which deployment or escalation contacts are in my notes?',
  'How are local embeddings and retrieval configured?',
];

export interface EnrichedCitation {
  citation: Citation;
  memory: MemoryItem | null;
  title: string;
  chunkLabel: string;
  scoreLabel: string;
  scorePercent: number;
  previewText: string;
  isTruncated: boolean;
}

export interface AskMemorySummary {
  totalCount: number;
  eligibleCount: number;
  flaggedCount: number;
  rulesOnlyCount: number;
}

export function formatCitationScore(score: number): { label: string; percent: number } {
  if (!Number.isFinite(score)) {
    return { label: '0.00', percent: 0 };
  }
  const clamped = Math.min(1, Math.max(0, score));
  return {
    label: score.toFixed(2),
    percent: Math.round(clamped * 100),
  };
}

export function truncateChunkText(
  text: string,
  limit = CHUNK_PREVIEW_LIMIT
): { previewText: string; isTruncated: boolean } {
  if (limit <= 0) {
    return text.length > 0
      ? { previewText: '...', isTruncated: true }
      : { previewText: '', isTruncated: false };
  }
  if (text.length <= limit) {
    return { previewText: text, isTruncated: false };
  }

  let cut = limit;
  const minBoundary = Math.max(1, limit - 40);
  if (!/\s/.test(text[limit] ?? '')) {
    for (let i = limit - 1; i >= minBoundary; i--) {
      if (/\s/.test(text[i] ?? '')) {
        cut = i;
        break;
      }
    }
  }

  // Avoid splitting a UTF-16 surrogate pair in half.
  if (cut > 0) {
    const prevCode = text.charCodeAt(cut - 1);
    if (prevCode >= 0xd800 && prevCode <= 0xdbff) {
      cut--;
    }
  }

  return {
    previewText: text.slice(0, cut).trimEnd() + '...',
    isTruncated: true,
  };
}

export function enrichCitations(
  citations: readonly Citation[],
  memoryMap: ReadonlyMap<string, MemoryItem>,
  previewLimit = CHUNK_PREVIEW_LIMIT
): EnrichedCitation[] {
  return citations.map((citation) => {
    const memory = memoryMap.get(citation.memoryId) ?? null;
    const title = memory?.title || citation.memoryId;
    const chunkLabel = 'chunk #' + citation.chunkIndex;
    const { label: scoreLabel, percent: scorePercent } = formatCitationScore(citation.score);
    const { previewText, isTruncated } = truncateChunkText(citation.text, previewLimit);

    return {
      citation,
      memory,
      title,
      chunkLabel,
      scoreLabel,
      scorePercent,
      previewText,
      isTruncated,
    };
  });
}

export function summarizeAskMemories(memories: readonly MemoryItem[]): AskMemorySummary {
  let eligibleCount = 0;
  let flaggedCount = 0;
  let rulesOnlyCount = 0;

  for (const item of memories) {
    if (item.injectionFlag) {
      flaggedCount++;
    } else {
      eligibleCount++;
    }
    if (item.protection === 'rules_only') {
      rulesOnlyCount++;
    }
  }

  return {
    totalCount: memories.length,
    eligibleCount,
    flaggedCount,
    rulesOnlyCount,
  };
}

export function uniqueCitedMemoryIds(citations: readonly Citation[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const citation of citations) {
    if (!seen.has(citation.memoryId)) {
      seen.add(citation.memoryId);
      result.push(citation.memoryId);
    }
  }
  return result;
}

export function normalizeAskQuestion(raw: string): string {
  return raw.trim();
}
