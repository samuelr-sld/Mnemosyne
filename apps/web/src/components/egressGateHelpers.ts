import type { EgressPreview, EgressSuggestion, Finding, RehydratedText } from '@hybrid/contracts';

export interface ParsedPayloadHistoryTurn {
  question: string;
  answer: string;
}

export interface ParsedPayloadHistory {
  earlierTurns: ParsedPayloadHistoryTurn[];
  rawHistoryBlock: string | null;
}

/**
 * Extract the "Earlier in this chat:" block from an outbound Cloud Ask payload.
 * Reads strictly from the payload string given by EgressService so the drawer
 * never displays history that is not actually being sent.
 */
export function parseEarlierChatFromPayload(payload: string): ParsedPayloadHistory {
  if (!payload) {
    return { earlierTurns: [], rawHistoryBlock: null };
  }

  const normalized = payload.replace(/\r\n/g, '\n');
  const headerMatch = /^\s*Earlier in this chat:\n([\s\S]*)$/.exec(normalized);
  if (!headerMatch) {
    return { earlierTurns: [], rawHistoryBlock: null };
  }

  const afterHeader = headerMatch[1];
  const currentMatch = /\n{1,2}Current question:(?:\n|$)/.exec(afterHeader);
  const rawHistoryBlock = (
    currentMatch ? afterHeader.slice(0, currentMatch.index) : afterHeader
  ).trim();

  if (!rawHistoryBlock) {
    return { earlierTurns: [], rawHistoryBlock: null };
  }

  const earlierTurns: ParsedPayloadHistoryTurn[] = [];
  let current: ParsedPayloadHistoryTurn | null = null;
  let activeField: 'q' | 'a' | null = null;

  for (const line of rawHistoryBlock.split('\n')) {
    if (/^Q:\s*/.test(line)) {
      if (current) {
        earlierTurns.push(current);
      }
      current = { question: line.replace(/^Q:\s*/, ''), answer: '' };
      activeField = 'q';
    } else if (/^A:\s*/.test(line) && current) {
      current.answer = line.replace(/^A:\s*/, '');
      activeField = 'a';
    } else if (current && activeField === 'q') {
      current.question = current.question ? current.question + '\n' + line : line;
    } else if (current && activeField === 'a') {
      current.answer = current.answer ? current.answer + '\n' + line : line;
    }
  }

  if (current) {
    earlierTurns.push(current);
  }

  return { earlierTurns, rawHistoryBlock };
}

export interface CategoryCount {
  category: string;
  count: number;
}

export interface ComputeEgressGateStateInput {
  preview: EgressPreview;
  draftText: string;
  isBusy: boolean;
  isOffline?: boolean;
  gatePlaceholderCategories?: ReadonlyMap<string, string>;
}

export interface EgressGateState {
  hasUnresolved: boolean;
  needsRescan: boolean;
  isEmptyPayload: boolean;
  isOfflineBlocked: boolean;
  canApprove: boolean;
  canRescan: boolean;
  canRevert: boolean;
  approveDisabledReason: string | null;
  sortedCategories: CategoryCount[];
  sortedUnresolved: Finding[];
}

export interface PayloadSegment {
  text: string;
  isPlaceholder: boolean;
}

export interface TextFindingSegment {
  text: string;
  finding: Finding | null;
  findingIndex: number | null;
}

export interface RedactRangeResult {
  text: string;
  changed: boolean;
  cursorPos: number;
}

export interface RedactFindingsResult {
  text: string;
  redactedCount: number;
}

const PLACEHOLDER_REGEX = /\[(?:[A-Z][A-Z0-9_]*_\d+|REDACTED)\]/g;

/** Sort findings in canonical G4 order: start ascending, then length descending. */
export function sortFindingsG4<T extends Finding>(findings: readonly T[]): T[] {
  return [...findings].sort((a, b) => a.start - b.start || b.end - b.start - (a.end - a.start));
}

/** Stable FE-local dismiss key for unredacted soft-tier suggestions across offset shifts. */
export function suggestionDismissKey(
  suggestion: Pick<EgressSuggestion, 'category' | 'original'>
): string {
  return suggestion.category + '\0' + suggestion.original.trim().toLowerCase();
}

/** Filter out FE-dismissed unredacted suggestions and sort in canonical G4 order. */
export function getVisibleEgressSuggestions(
  suggestions: readonly EgressSuggestion[] | undefined,
  dismissedKeys: ReadonlySet<string>
): EgressSuggestion[] {
  if (!suggestions || suggestions.length === 0) {
    return [];
  }
  return sortFindingsG4(
    suggestions.filter((s) => s.redacted || !dismissedKeys.has(suggestionDismissKey(s)))
  );
}

/** Map a soft-tier suggestion category to a non-colliding gate placeholder prefix. */
export function categoryToGatePrefix(category: string): string {
  switch (category) {
    case 'person_name':
    case 'name_with_affiliation':
      return 'GATE_PERSON';
    case 'address':
      return 'GATE_ADDRESS';
    case 'account_id':
      return 'GATE_ACCOUNT';
    case 'project_codename':
      return 'GATE_PROJECT';
    default: {
      const cleaned = category
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');
      return cleaned ? 'GATE_' + cleaned : 'GATE_ENTITY';
    }
  }
}

/** Allocate a numbered gate placeholder for an accepted soft-tier suggestion without colliding with registry tokens. */
export function allocateGatePlaceholder(
  suggestion: Pick<EgressSuggestion, 'category' | 'original'>,
  payload: string,
  existingByKey: ReadonlyMap<string, string>
): { key: string; placeholder: string } {
  const key = suggestionDismissKey(suggestion);
  const existing = existingByKey.get(key);
  if (existing) {
    return { key, placeholder: existing };
  }

  const used = new Set<string>(existingByKey.values());
  const existingTokens = payload.match(/\[GATE_[A-Z0-9_]+_\d+\]/g) ?? [];
  for (const token of existingTokens) {
    used.add(token);
  }

  const prefix = categoryToGatePrefix(suggestion.category);
  let index = 1;
  while (used.has('[' + prefix + '_' + index + ']')) {
    index += 1;
  }
  return { key, placeholder: '[' + prefix + '_' + index + ']' };
}

/** Apply Accept (redact=false -> token) or Dismiss (redact=true -> original) to the outbound payload. */
export function applyEgressSuggestionAction(
  payload: string,
  suggestion: EgressSuggestion,
  token = '[REDACTED]'
): { text: string; changed: boolean } {
  const start = Math.max(0, Math.min(suggestion.start, payload.length));
  const end = Math.max(start, Math.min(suggestion.end, payload.length));
  if (end <= start) {
    return { text: payload, changed: false };
  }
  const replacement = suggestion.redacted ? suggestion.original : token;
  return {
    text: payload.slice(0, start) + replacement + payload.slice(end),
    changed: true,
  };
}

/** Re-hydrate gate-scoped numbered placeholders locally using G5-tolerant matching and shift remaining unknown offsets. */
export function rehydrateGatePlaceholders(
  answer: RehydratedText,
  placeholderToValue: ReadonlyMap<string, string>
): RehydratedText {
  if (placeholderToValue.size === 0 || !answer.text) {
    return answer;
  }

  const normalizedMap = new Map<string, string>();
  for (const [token, original] of placeholderToValue) {
    normalizedMap.set(token.toUpperCase(), original);
  }

  const regex =
    /`?(?:\[\s*(GATE[_ ][A-Za-z][A-Za-z0-9_ ]*?)[_ ]\s*(\d+)\s*\]|\b(GATE_[A-Za-z][A-Za-z0-9_]*?)_(\d+)\b)`?/gi;

  const replacements: { start: number; end: number; delta: number }[] = [];
  let outText = '';
  let cursor = 0;
  let match: RegExpExecArray | null = regex.exec(answer.text);

  while (match !== null) {
    const rawLabel = match[1] ?? match[3];
    const num = match[2] ?? match[4];
    const start = match.index;
    const end = start + match[0].length;
    if (rawLabel && num) {
      const normalized = '[' + rawLabel.toUpperCase().replace(/\s+/g, '_') + '_' + num + ']';
      const original = normalizedMap.get(normalized);
      if (original !== undefined) {
        outText += answer.text.slice(cursor, start) + original;
        cursor = end;
        replacements.push({ start, end, delta: original.length - (end - start) });
      }
    }
    match = regex.exec(answer.text);
  }

  if (replacements.length === 0) {
    return answer;
  }

  outText += answer.text.slice(cursor);

  const nextUnknown: RehydratedText['unknownPlaceholders'] = [];
  for (const marker of answer.unknownPlaceholders) {
    const overlapsReplaced = replacements.some(
      (r) => marker.start < r.end && r.start < marker.end
    );
    if (overlapsReplaced) {
      continue;
    }
    let shift = 0;
    for (const r of replacements) {
      if (r.end <= marker.start) {
        shift += r.delta;
      }
    }
    nextUnknown.push({
      placeholder: marker.placeholder,
      start: marker.start + shift,
      end: marker.end + shift,
    });
  }

  return { text: outText, unknownPlaceholders: nextUnknown };
}

/** Map a [GATE_<PREFIX>_N] placeholder token back to a Shield category name. */
export function gateTokenToCategory(token: string): string {
  const match = /^\[GATE_([A-Z0-9_]+)_\d+\]$/i.exec(token.trim());
  if (!match) {
    return 'unknown';
  }
  const prefix = match[1].toUpperCase();
  switch (prefix) {
    case 'PERSON':
      return 'person_name';
    case 'ADDRESS':
      return 'address';
    case 'ACCOUNT':
      return 'account_id';
    case 'PROJECT':
      return 'project_codename';
    case 'ENTITY':
      return 'unknown';
    default:
      return prefix.toLowerCase();
  }
}

/**
 * Reclassify gate-scoped [GATE_*_N] tokens that the backend counted as "unknown"
 * (because they live outside db.entities) to their real categories for display.
 */
export function resolveGateCategoryCounts(
  preview: Pick<EgressPreview, 'payload' | 'categoryCounts'>,
  gatePlaceholderCategories?: ReadonlyMap<string, string>
): Record<string, number> {
  const counts: Record<string, number> = { ...preview.categoryCounts };
  let remainingUnknown = counts.unknown ?? 0;
  if (remainingUnknown <= 0 || !preview.payload) {
    return counts;
  }

  const tokens = preview.payload.match(/\[GATE_[A-Z0-9_]+_\d+\]/g) ?? [];
  for (const token of tokens) {
    if (remainingUnknown <= 0) {
      break;
    }
    const category = gatePlaceholderCategories?.get(token) ?? gateTokenToCategory(token);
    if (category === 'unknown') {
      continue;
    }
    remainingUnknown -= 1;
    counts[category] = (counts[category] ?? 0) + 1;
  }

  if (remainingUnknown <= 0) {
    delete counts.unknown;
  } else {
    counts.unknown = remainingUnknown;
  }
  return counts;
}

/** Derive Egress Gate button states, warnings, and sorted counts from current draft state. */
export function computeEgressGateState({
  preview,
  draftText,
  isBusy,
  isOffline = false,
  gatePlaceholderCategories,
}: ComputeEgressGateStateInput): EgressGateState {
  const hasUnresolved = preview.unresolved.length > 0;
  const needsRescan = draftText !== preview.payload;
  const isEmptyPayload = preview.payload.trim().length === 0;
  const isOfflineBlocked = Boolean(isOffline);

  const canApprove =
    !isBusy && !hasUnresolved && !needsRescan && !isEmptyPayload && !isOfflineBlocked;
  const canRescan = !isBusy && (needsRescan || hasUnresolved);
  const canRevert = !isBusy && (needsRescan || hasUnresolved);

  let approveDisabledReason: string | null = null;
  if (isBusy) {
    approveDisabledReason = 'Processing request...';
  } else if (hasUnresolved) {
    const count = preview.unresolved.length;
    approveDisabledReason =
      'Resolve ' +
      count +
      ' re-scan finding' +
      (count === 1 ? '' : 's') +
      ' and re-scan before approving.';
  } else if (needsRescan) {
    approveDisabledReason = 'Re-scan your edited text before approving.';
  } else if (isEmptyPayload) {
    approveDisabledReason = 'Outbound payload is empty.';
  } else if (isOfflineBlocked) {
    approveDisabledReason = 'Browser is offline. Cloud calls require an internet connection.';
  }

  const resolvedCounts = resolveGateCategoryCounts(preview, gatePlaceholderCategories);
  const sortedCategories: CategoryCount[] = Object.entries(resolvedCounts)
    .filter(([, count]) => count > 0)
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => b.count - a.count || a.category.localeCompare(b.category));

  return {
    hasUnresolved,
    needsRescan,
    isEmptyPayload,
    isOfflineBlocked,
    canApprove,
    canRescan,
    canRevert,
    approveDisabledReason,
    sortedCategories,
    sortedUnresolved: sortFindingsG4(preview.unresolved),
  };
}

function isEscapedAt(text: string, index: number): boolean {
  let slashes = 0;
  while (index - 1 - slashes >= 0 && text[index - 1 - slashes] === '\\') {
    slashes++;
  }
  return slashes % 2 === 1;
}

/**
 * Split a sanitized outbound payload into plain text and placeholder tokens,
 * treating G5 backslash-escaped literal placeholders as plain text.
 */
export function segmentPayloadPlaceholders(payload: string): PayloadSegment[] {
  if (!payload) {
    return [];
  }

  const segments: PayloadSegment[] = [];
  const regex = new RegExp(PLACEHOLDER_REGEX.source, 'g');
  let cursor = 0;
  let match: RegExpExecArray | null = regex.exec(payload);

  while (match !== null) {
    if (isEscapedAt(payload, match.index)) {
      match = regex.exec(payload);
      continue;
    }

    if (match.index > cursor) {
      segments.push({ text: payload.slice(cursor, match.index), isPlaceholder: false });
    }
    const token = match[0];
    segments.push({ text: token, isPlaceholder: true });
    cursor = match.index + token.length;
    match = regex.exec(payload);
  }

  if (cursor < payload.length) {
    segments.push({ text: payload.slice(cursor), isPlaceholder: false });
  }

  return segments;
}

/** Split text into plain and highlighted segments aligned to UTF-16 Finding offsets. */
export function segmentTextWithFindings(
  text: string,
  findings: readonly Finding[]
): TextFindingSegment[] {
  if (!text) {
    return [];
  }
  if (findings.length === 0) {
    return [{ text, finding: null, findingIndex: null }];
  }

  const sorted = sortFindingsG4(findings);
  const segments: TextFindingSegment[] = [];
  let cursor = 0;

  for (let i = 0; i < sorted.length; i++) {
    const f = sorted[i];
    const start = Math.max(cursor, Math.min(f.start, text.length));
    const end = Math.max(start, Math.min(f.end, text.length));

    if (start > cursor) {
      segments.push({
        text: text.slice(cursor, start),
        finding: null,
        findingIndex: null,
      });
      cursor = start;
    }
    if (end > start) {
      segments.push({
        text: text.slice(start, end),
        finding: f,
        findingIndex: i,
      });
      cursor = end;
    }
  }

  if (cursor < text.length) {
    segments.push({
      text: text.slice(cursor),
      finding: null,
      findingIndex: null,
    });
  }

  return segments;
}

/** Extract a compact single-line snippet for a Finding within text. */
export function extractFindingSnippet(text: string, finding: Finding, maxLen = 48): string {
  const start = Math.max(0, Math.min(finding.start, text.length));
  const end = Math.max(start, Math.min(finding.end, text.length));
  const collapsed = text.slice(start, end).replace(/\s+/g, ' ').trim();
  if (collapsed.length <= maxLen) {
    return collapsed;
  }
  if (maxLen <= 3) {
    return collapsed.slice(0, Math.max(0, maxLen));
  }
  return collapsed.slice(0, maxLen - 3).trimEnd() + '...';
}

/** Replace a selected range in text with a manual redaction token. */
export function redactTextRange(
  text: string,
  start: number,
  end: number,
  token = '[REDACTED]'
): RedactRangeResult {
  const clampedStart = Math.max(0, Math.min(start, text.length));
  const clampedEnd = Math.max(clampedStart, Math.min(end, text.length));
  if (clampedEnd <= clampedStart) {
    return { text, changed: false, cursorPos: clampedStart };
  }

  const next = text.slice(0, clampedStart) + token + text.slice(clampedEnd);
  return {
    text: next,
    changed: true,
    cursorPos: clampedStart + token.length,
  };
}

/** Replace all finding spans (merging overlapping spans) with a manual redaction token. */
export function redactFindingsInText(
  text: string,
  findings: readonly Finding[],
  token = '[REDACTED]'
): RedactFindingsResult {
  if (!text || findings.length === 0) {
    return { text, redactedCount: 0 };
  }

  const clamped = sortFindingsG4(findings)
    .map((f) => ({
      start: Math.max(0, Math.min(f.start, text.length)),
      end: Math.max(0, Math.min(f.end, text.length)),
    }))
    .filter((span) => span.end > span.start);

  if (clamped.length === 0) {
    return { text, redactedCount: 0 };
  }

  const merged: { start: number; end: number }[] = [];
  for (const span of clamped) {
    const prev = merged[merged.length - 1];
    if (!prev || span.start >= prev.end) {
      merged.push({ start: span.start, end: span.end });
    } else if (span.end > prev.end) {
      prev.end = span.end;
    }
  }

  let next = '';
  let cursor = 0;
  for (const span of merged) {
    next += text.slice(cursor, span.start) + token;
    cursor = span.end;
  }
  next += text.slice(cursor);

  return {
    text: next,
    redactedCount: merged.length,
  };
}

export interface RehydratedSegment {
  text: string;
  unknownPlaceholder: RehydratedText['unknownPlaceholders'][number] | null;
}

/** Split re-hydrated cloud text into plain segments and flagged unknown-placeholder markers (G5). */
export function segmentRehydratedText(answer: RehydratedText): RehydratedSegment[] {
  const { text, unknownPlaceholders } = answer;
  if (!text) {
    return [];
  }
  if (unknownPlaceholders.length === 0) {
    return [{ text, unknownPlaceholder: null }];
  }

  const sorted = [...unknownPlaceholders].sort(
    (a, b) => a.start - b.start || b.end - b.start - (a.end - a.start)
  );
  const segments: RehydratedSegment[] = [];
  let cursor = 0;

  for (const marker of sorted) {
    const start = Math.max(cursor, Math.min(marker.start, text.length));
    const end = Math.max(start, Math.min(marker.end, text.length));

    if (start > cursor) {
      segments.push({ text: text.slice(cursor, start), unknownPlaceholder: null });
      cursor = start;
    }
    if (end > start) {
      segments.push({ text: text.slice(start, end), unknownPlaceholder: marker });
      cursor = end;
    }
  }

  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), unknownPlaceholder: null });
  }

  return segments;
}

const HIDDEN_NOUNS: Record<string, readonly [string, string]> = {
  person_name: ['name', 'names'],
  address: ['address', 'addresses'],
  project_codename: ['project name', 'project names'],
  account_id: ['account ID', 'account IDs'],
  api_key: ['key', 'keys'],
  token: ['token', 'tokens'],
  private_key: ['private key', 'private keys'],
  connection_string: ['database link', 'database links'],
  env_secret: ['secret setting', 'secret settings'],
  email: ['email address', 'email addresses'],
  phone: ['phone number', 'phone numbers'],
  payment_card: ['card number', 'card numbers'],
  tin: ['tax ID', 'tax IDs'],
  philsys: ['national ID', 'national IDs'],
  id_number: ['ID number', 'ID numbers'],
  private_ip: ['private IP address', 'private IP addresses'],
};

/** Plain name for one finding's category; the code itself belongs in Details. */
export function plainCategoryLabel(category: string): string {
  return HIDDEN_NOUNS[category]?.[0] ?? 'private item';
}

/** Plain summary of the gate, built only from the preview's category counts, so it cannot claim more than was hidden. */
/** The one line on the compact gate: what goes out, and how much of it was hidden. */
export function buildGateSummaryLine(input: {
  noteCount: number;
  requestLabel: string;
  earlierTurnCount: number;
  hasEarlierChat: boolean;
  hiddenCount: number;
}): string {
  const plural = (n: number, noun: string) => n + ' ' + noun + (n === 1 ? '' : 's');
  const sent = [
    input.noteCount > 0 ? plural(input.noteCount, 'note') : null,
    input.requestLabel,
    input.earlierTurnCount > 0
      ? plural(input.earlierTurnCount, 'earlier chat turn')
      : input.hasEarlierChat
        ? 'earlier chat turns'
        : null,
  ].filter(Boolean);
  const hidden =
    input.hiddenCount > 0 ? plural(input.hiddenCount, 'private item') + ' hidden' : 'nothing hidden automatically';
  return sent.join(' + ') + ' · ' + hidden;
}

export function summarizeHiddenItems(categoryCounts: Readonly<Record<string, number>>): string {
  const parts: string[] = [];
  let other = 0;
  let total = 0;
  for (const [category, count] of Object.entries(categoryCounts).sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0])
  )) {
    if (count <= 0) {
      continue;
    }
    total += count;
    const noun = HIDDEN_NOUNS[category];
    if (noun) {
      parts.push(count + ' ' + noun[count === 1 ? 0 : 1]);
    } else {
      other += count;
    }
  }
  if (total === 0) {
    return 'Nothing was hidden automatically';
  }
  if (other > 0) {
    parts.push(other + (other === 1 ? ' other private item' : ' other private items'));
  }
  const list =
    parts.length === 1
      ? parts[0]
      : parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1];
  return list + ' hidden before sending';
}
