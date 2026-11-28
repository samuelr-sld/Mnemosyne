import type { AskService, Citation, InferenceResult, LocalStatus, MemoryItem } from '@hybrid/contracts';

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

export interface AskComposerState {
  inputDisabled: boolean;
  submitDisabled: boolean;
  canSubmitOnEnter: boolean;
}

export function getAskComposerState(input: {
  isBusy: boolean;
  isChatFull: boolean;
  routeTarget: AskRouteTarget;
}): AskComposerState {
  return {
    inputDisabled: input.isChatFull,
    submitDisabled: input.isBusy || input.isChatFull || input.routeTarget === 'checking',
    canSubmitOnEnter: !input.isBusy && !input.isChatFull && input.routeTarget !== 'checking',
  };
}

export function nextQuestionAfterAskStart(
  currentQuestion: string,
  submittedQuestion: string,
  usedOverride: boolean
): string {
  if (!usedOverride) {
    return '';
  }
  return normalizeAskQuestion(currentQuestion) === submittedQuestion ? '' : currentQuestion;
}

export function nextQuestionAfterAskAbort(
  currentQuestion: string,
  submittedQuestion: string
): string {
  return currentQuestion.trim() === '' ? submittedQuestion : currentQuestion;
}

export const OFFLINE_CLOUD_REASON = 'Offline: cloud calls are unavailable.';

export interface ImproveWithCloudState {
  disabled: boolean;
  reason: string | null;
}

export function getImproveWithCloudState(input: {
  isBusy: boolean;
  isOffline: boolean;
}): ImproveWithCloudState {
  if (input.isOffline) {
    return {
      disabled: true,
      reason: OFFLINE_CLOUD_REASON,
    };
  }
  if (input.isBusy) {
    return {
      disabled: true,
      reason: null,
    };
  }
  return {
    disabled: false,
    reason: null,
  };
}

export interface AskLimits {
  maxChatTurns: number;
  historyTurns: number;
}

export const DEFAULT_ASK_LIMITS: Readonly<AskLimits> = {
  maxChatTurns: 10,
  historyTurns: 3,
};

export interface AskExchangeSnapshot {
  question: string;
  answer: string;
  citationIds: string[];
  source?: 'ON_DEVICE' | 'IN_CLOUD';
}

export interface SavedChatTurn extends AskExchangeSnapshot {
  source: 'ON_DEVICE' | 'IN_CLOUD';
  at: number;
  flagged?: boolean;
}

export interface SavedChat {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  turns: SavedChatTurn[];
}

export interface SavedChatSummary {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  turnCount: number;
}

export type AskServiceWithSavedChats = AskService & {
  listChats?: () => Promise<SavedChatSummary[]>;
  openChat?: (id: string) => Promise<SavedChat>;
  deleteChat?: (id: string) => Promise<void>;
  activeChatId?: () => string | null;
  turnsLeft?: () => number;
  limits?: () => AskLimits;
};

export function readAskLimits(ask: AskService): AskLimits {
  const ext = ask as AskServiceWithSavedChats;
  if (typeof ext.limits !== 'function') {
    return { ...DEFAULT_ASK_LIMITS };
  }
  const raw = ext.limits();
  const maxChatTurns =
    Number.isFinite(raw.maxChatTurns) && raw.maxChatTurns >= 1
      ? Math.floor(raw.maxChatTurns)
      : DEFAULT_ASK_LIMITS.maxChatTurns;
  const historyTurns =
    Number.isFinite(raw.historyTurns) && raw.historyTurns >= 1
      ? Math.floor(raw.historyTurns)
      : DEFAULT_ASK_LIMITS.historyTurns;
  return { maxChatTurns, historyTurns };
}

export function isChatFullError(err: unknown): boolean {
  return err instanceof Error && err.name === 'ChatFullError';
}

export function sortChatSummariesNewestFirst(
  chats: readonly SavedChatSummary[]
): SavedChatSummary[] {
  return [...chats].sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt);
}

export function readActiveChatId(ask: AskService): string | null {
  const ext = ask as AskServiceWithSavedChats;
  return typeof ext.activeChatId === 'function' ? ext.activeChatId() : null;
}

export function readAskTurnsLeft(ask: AskService, fallbackTurnCount: number): number {
  const ext = ask as AskServiceWithSavedChats;
  const { maxChatTurns } = readAskLimits(ask);
  if (typeof ext.turnsLeft === 'function') {
    return Math.max(0, Math.min(maxChatTurns, ext.turnsLeft()));
  }
  return Math.max(0, maxChatTurns - fallbackTurnCount);
}

export async function listSavedChats(ask: AskService): Promise<SavedChatSummary[]> {
  const ext = ask as AskServiceWithSavedChats;
  if (typeof ext.listChats !== 'function') {
    return [];
  }
  const items = await ext.listChats();
  return sortChatSummariesNewestFirst(items);
}

export async function openSavedChat(ask: AskService, id: string): Promise<SavedChat | null> {
  const ext = ask as AskServiceWithSavedChats;
  if (typeof ext.openChat !== 'function') {
    return null;
  }
  const chat = await ext.openChat(id);
  return {
    ...chat,
    turns: chat.turns.map((turn) => ({
      ...turn,
      citationIds: [...turn.citationIds],
    })),
  };
}

export async function deleteSavedChat(ask: AskService, id: string): Promise<void> {
  const ext = ask as AskServiceWithSavedChats;
  if (typeof ext.deleteChat !== 'function') {
    return;
  }
  await ext.deleteChat(id);
}

export function formatChatUpdatedAt(timestamp: number, now = Date.now()): string {
  if (!Number.isFinite(timestamp)) {
    return '';
  }
  const diffMs = Math.max(0, now - timestamp);
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) {
    return 'Just now';
  }
  if (diffMin < 60) {
    return diffMin + 'm ago';
  }
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) {
    return diffHours + 'h ago';
  }
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) {
    return 'Yesterday';
  }
  return new Date(timestamp).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

/**
 * Safely reads the BE-maintained multi-turn Ask history (up to 3 grounded exchanges).
 * Uses an optional check so FE stays compatible across PR #77/#78 merge boundaries.
 */
export function readAskHistory(ask: AskService): AskExchangeSnapshot[] {
  const withHistory = ask as AskService & { history?: () => AskExchangeSnapshot[] };
  if (typeof withHistory.history !== 'function') {
    return [];
  }
  return withHistory.history().map((item) => ({
    question: item.question,
    answer: item.answer,
    citationIds: [...item.citationIds],
    source: item.source ?? 'ON_DEVICE',
  }));
}

export interface AskTurnTraceBadge {
  label: 'ON_DEVICE' | 'IN_CLOUD' | 'ON_DEVICE -> IN_CLOUD';
  tone: 'local' | 'cloud' | 'hybrid';
  latencySummary: string | null;
}

function formatLatencyLabel(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) {
    return '0 ms';
  }
  return Math.round(ms) + ' ms';
}

export function getTurnTraceBadge(input: {
  localInference: InferenceResult | null;
  cloudInference: InferenceResult | null;
  restoredSource?: 'ON_DEVICE' | 'IN_CLOUD' | null;
  restoredFromHistory?: boolean;
}): AskTurnTraceBadge | null {
  const {
    localInference,
    cloudInference,
    restoredSource = null,
    restoredFromHistory = false,
  } = input;
  if (localInference && cloudInference) {
    return {
      label: 'ON_DEVICE -> IN_CLOUD',
      tone: 'hybrid',
      latencySummary:
        formatLatencyLabel(localInference.latencyMs) +
        ' -> ' +
        formatLatencyLabel(cloudInference.latencyMs),
    };
  }
  if (cloudInference) {
    return {
      label: cloudInference.inferenceSource ?? 'IN_CLOUD',
      tone: 'cloud',
      latencySummary: formatLatencyLabel(cloudInference.latencyMs),
    };
  }
  if (localInference) {
    return {
      label: localInference.inferenceSource ?? 'ON_DEVICE',
      tone: 'local',
      latencySummary: formatLatencyLabel(localInference.latencyMs),
    };
  }
  const historySource = restoredSource ?? (restoredFromHistory ? 'ON_DEVICE' : null);
  if (historySource) {
    return {
      label: historySource,
      tone: historySource === 'IN_CLOUD' ? 'cloud' : 'local',
      latencySummary: null,
    };
  }
  return null;
}

export interface TurnGroundingMeta {
  citationCount: number;
  flagged?: boolean;
}

/**
 * Mirrors BE's carried() filter in askService.ts: an exchange becomes part of
 * chat history only when it had citations and was not built on a flagged memory.
 */
export function hasPriorGroundedTurn(
  turns: readonly TurnGroundingMeta[],
  turnIndex: number
): boolean {
  const limit = Math.min(Math.max(0, turnIndex), turns.length);
  for (let i = 0; i < limit; i++) {
    const turn = turns[i];
    if (turn && turn.citationCount > 0 && !turn.flagged) {
      return true;
    }
  }
  return false;
}

/**
 * BE prefixes cloud Ask payloads that include chat history with
 * "Earlier in this chat:\n". Combined with 0 cited chunks, that marks a
 * chat-only cloud answer rather than an empty "nothing found" reply.
 */
export function isChatOnlyCloudPayload(payload: string, citationCount: number): boolean {
  return citationCount === 0 && payload.startsWith('Earlier in this chat:\n');
}

export function buildAnswerAnnouncement(input: {
  turnNumber: number;
  source: 'ON_DEVICE' | 'IN_CLOUD';
  improved?: boolean;
  citationCount: number;
  answeredFromChat?: boolean;
  answerText: string;
}): string {
  const { previewText } = truncateChunkText(input.answerText.replace(/\s+/g, ' ').trim(), 180);
  if (input.improved) {
    return 'Turn ' + input.turnNumber + ' improved in cloud (IN_CLOUD). ' + previewText;
  }
  const citePart =
    input.citationCount === 0 && input.answeredFromChat
      ? 'answered from this chat (no notes cited)'
      : input.citationCount === 1
        ? '1 cited chunk'
        : input.citationCount + ' cited chunks';
  const where =
    input.source === 'IN_CLOUD' ? 'in cloud (IN_CLOUD)' : 'on device (ON_DEVICE)';
  return 'Turn ' + input.turnNumber + ' answered ' + where + ', ' + citePart + '. ' + previewText;
}
