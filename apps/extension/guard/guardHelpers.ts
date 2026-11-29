import type { GuardFinding } from '../../../packages/contracts/src';
import { aliasForClipboard, scanForGuard } from '../../../packages/shield/src';

export const GUARD_DEBOUNCE_MS = 300;
export const SITE_DISABLED_STORAGE_KEY = 'guardDisabledSites';

export const EXCLUDED_APP_ORIGINS = [
  'http://localhost:5173',
  'http://localhost:4173',
  'https://mnemosyne-zeta.vercel.app',
  'https://second-brain-da450.web.app',
  'https://second-brain-da450.firebaseapp.com',
] as const;

export interface GuardSummary {
  findings: GuardFinding[];
  hardCount: number;
  softCount: number;
  injectionCount: number;
  hasFindings: boolean;
  badgeLabel: string;
}

export interface SensitiveFieldMeta {
  tagName: string;
  inputType?: string | null;
  autocomplete?: string | null;
}

const SKIPPED_INPUT_TYPES = new Set([
  'password',
  'hidden',
  'submit',
  'button',
  'reset',
  'image',
  'checkbox',
  'radio',
  'file',
  'range',
  'color',
  'date',
  'datetime-local',
  'month',
  'time',
  'week',
  'number',
]);

const SENSITIVE_AUTOCOMPLETE_RE =
  /^(?:cc-(?:name|given-name|additional-name|family-name|number|exp|exp-month|exp-year|csc|type)|one-time-code|current-password|new-password|webauthn)$/i;

const PLAIN_CATEGORY_LABELS: Record<string, string> = {
  api_key: 'API key',
  token: 'Auth token',
  env_secret: 'Secret assignment',
  db_url: 'Database URL',
  email: 'Email address',
  phone: 'Phone number',
  tin: 'Tax ID (TIN)',
  philsys: 'PhilSys ID',
  credit_card: 'Card number',
  private_ip: 'Private IP address',
  person_name: 'Name',
  address: 'Address',
  account_id: 'Account ID',
  project_codename: 'Project codename',
  prompt_injection: 'Suspicious instruction',
};

function hasDoubleNewlineCollapse(lf: string): boolean {
  return lf.includes('\n\n') && !/(^|[^\n])\n(?!\n)/.test(lf);
}

/**
 * Normalize editor text before scanning or aliasing:
 * - Convert CRLF/CR to LF.
 * - Treat whitespace-only baseline (e.g. "\n" in empty contenteditable) as empty.
 * - Collapse Claude-style doubled paragraph breaks (\n\n) back to \n when no single \n exists (Spike 3).
 */
export function normalizeGuardText(raw: string): string {
  const lf = raw.replace(/\r\n?/g, '\n');
  if (lf.trim().length === 0) {
    return '';
  }
  if (hasDoubleNewlineCollapse(lf)) {
    return lf.replace(/\n\n/g, '\n');
  }
  return lf;
}

/** Summarize an already-filtered list of guard findings into badge copy and tier counts. */
export function summarizeGuardFindings(findings: GuardFinding[]): GuardSummary {
  let hardCount = 0;
  let softCount = 0;
  let injectionCount = 0;

  for (const finding of findings) {
    if (finding.category === 'prompt_injection') {
      injectionCount++;
    } else if (finding.tier === 'hard') {
      hardCount++;
    } else {
      softCount++;
    }
  }

  const badgeLabel =
    findings.length === 0
      ? ''
      : findings.length === 1
        ? 'Shield: 1 finding'
        : 'Shield: ' + findings.length + ' findings';

  return {
    findings,
    hardCount,
    softCount,
    injectionCount,
    hasFindings: findings.length > 0,
    badgeLabel,
  };
}

/** Run shared Shield guard rules on normalized editor text and summarize finding counts. */
export function analyzeGuardInput(rawText: string): GuardSummary {
  const normalized = normalizeGuardText(rawText);
  if (!normalized) {
    return {
      findings: [],
      hardCount: 0,
      softCount: 0,
      injectionCount: 0,
      hasFindings: false,
      badgeLabel: '',
    };
  }

  return summarizeGuardFindings(scanForGuard(normalized));
}

/** Build an aliased copy of the editor input for clipboard export via shared Shield rules. */
export function buildSafeClipboardText(rawText: string): string {
  const normalized = normalizeGuardText(rawText);
  if (!normalized) {
    return '';
  }
  return aliasForClipboard(normalized);
}

/** Extract a compact single-line snippet matching scanForGuard offsets over normalized text. */
export function extractGuardSnippet(
  rawText: string,
  finding: GuardFinding,
  maxLen = 40
): string {
  const normalized = normalizeGuardText(rawText);
  const start = Math.max(0, Math.min(finding.start, normalized.length));
  const end = Math.max(start, Math.min(finding.end, normalized.length));
  const collapsed = normalized.slice(start, end).replace(/\s+/g, ' ').trim();
  if (collapsed.length <= maxLen) {
    return collapsed;
  }
  if (maxLen <= 3) {
    return collapsed.slice(0, Math.max(0, maxLen));
  }
  return collapsed.slice(0, maxLen - 3).trimEnd() + '...';
}

/** Format a concise tier breakdown subtitle for the E2 guard popover. */
export function formatGuardBreakdown(summary: GuardSummary): string {
  const parts: string[] = [];
  if (summary.hardCount > 0) {
    parts.push(summary.hardCount + ' hard warning' + (summary.hardCount === 1 ? '' : 's'));
  }
  if (summary.softCount > 0) {
    parts.push(summary.softCount + ' soft confirmation' + (summary.softCount === 1 ? '' : 's'));
  }
  if (summary.injectionCount > 0) {
    parts.push(
      summary.injectionCount +
        ' prompt injection warning' +
        (summary.injectionCount === 1 ? '' : 's')
    );
  }
  return parts.join(', ');
}

/** Return true for Mnemosyne's own origins so the extension never highlights the app itself. */
export function isExcludedAppOrigin(origin: string): boolean {
  const normalized = origin.trim().replace(/\/+$/, '').toLowerCase();
  return EXCLUDED_APP_ORIGINS.some((allowed) => allowed.toLowerCase() === normalized);
}

/** Extract a normalized hostname key for per-site toggling, or null for non-web / excluded origins. */
export function siteKeyFromUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (isExcludedAppOrigin(parsed.origin)) {
      return null;
    }
    return parsed.hostname.toLowerCase() || null;
  } catch {
    return null;
  }
}

/** Return true when the active hostname is present in the persisted disabled-sites list. */
export function isSiteDisabled(disabledSites: readonly string[], host: string | null): boolean {
  if (!host) {
    return false;
  }
  const normalized = host.trim().toLowerCase();
  return disabledSites.some((entry) => entry.trim().toLowerCase() === normalized);
}

/** Add or remove a hostname from the persisted disabled-sites list without duplicates. */
export function toggleSiteDisabled(
  disabledSites: readonly string[],
  host: string,
  disabled: boolean
): string[] {
  const normalized = host.trim().toLowerCase();
  const next = new Set(
    disabledSites.map((entry) => entry.trim().toLowerCase()).filter(Boolean)
  );
  if (normalized) {
    if (disabled) {
      next.add(normalized);
    } else {
      next.delete(normalized);
    }
  }
  return Array.from(next).sort();
}

/** Return true when a form field must never be scanned or decorated (passwords, payment, OTP). */
export function isSensitiveFieldMeta(meta: SensitiveFieldMeta): boolean {
  const tag = meta.tagName.toLowerCase();
  if (tag === 'input') {
    const type = (meta.inputType ?? 'text').trim().toLowerCase();
    if (SKIPPED_INPUT_TYPES.has(type)) {
      return true;
    }
  }
  const tokens = (meta.autocomplete ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return tokens.some((token) => SENSITIVE_AUTOCOMPLETE_RE.test(token));
}

/** Convert a Shield finding category id into plain user-facing copy. */
export function plainGuardCategoryLabel(category: string): string {
  return PLAIN_CATEGORY_LABELS[category] ?? 'Private info';
}

/** Build a session-stable ignore key from a finding's category and exact matched text. */
export function findingIgnoreKey(rawText: string, finding: GuardFinding): string {
  const normalized = normalizeGuardText(rawText);
  const start = Math.max(0, Math.min(finding.start, normalized.length));
  const end = Math.max(start, Math.min(finding.end, normalized.length));
  return finding.category + ':' + normalized.slice(start, end);
}

/** Filter out findings ignored by the user during the current page session. */
export function filterIgnoredFindings(
  rawText: string,
  findings: readonly GuardFinding[],
  ignoredKeys: ReadonlySet<string>
): GuardFinding[] {
  if (ignoredKeys.size === 0) {
    return [...findings];
  }
  return findings.filter((finding) => !ignoredKeys.has(findingIgnoreKey(rawText, finding)));
}

interface RawLineUnit {
  rawStart: number;
  rawEnd: number;
  isNewline: boolean;
}

function tokenizeRawUnits(rawText: string): RawLineUnit[] {
  const units: RawLineUnit[] = [];
  let i = 0;
  while (i < rawText.length) {
    if (rawText[i] === '\r') {
      const nextIsLf = rawText[i + 1] === '\n';
      const end = i + (nextIsLf ? 2 : 1);
      units.push({ rawStart: i, rawEnd: end, isNewline: true });
      i = end;
    } else if (rawText[i] === '\n') {
      units.push({ rawStart: i, rawEnd: i + 1, isNewline: true });
      i++;
    } else {
      units.push({ rawStart: i, rawEnd: i + 1, isNewline: false });
      i++;
    }
  }
  return units;
}

/**
 * Map a character offset from `normalizeGuardText(rawText)` back to `rawText`.
 * Handles CRLF -> LF conversion and Claude-style collapsed `\n\n` breaks.
 */
export function mapNormalizedOffsetToRaw(rawText: string, normalizedOffset: number): number {
  const target = Math.max(0, normalizedOffset);
  const lf = rawText.replace(/\r\n?/g, '\n');
  if (lf.trim().length === 0) {
    return 0;
  }
  const collapse = hasDoubleNewlineCollapse(lf);
  const units = tokenizeRawUnits(rawText);

  let normPos = 0;
  let u = 0;
  while (u < units.length && normPos < target) {
    if (collapse && units[u].isNewline && units[u + 1]?.isNewline) {
      u += 2;
      normPos += 1;
    } else {
      u += 1;
      normPos += 1;
    }
  }

  return u < units.length ? units[u].rawStart : rawText.length;
}

/**
 * Apply a single-finding replacement onto `rawText` and return the raw indices and next text.
 * Returns null for `prompt_injection` findings (never auto-rewritten) or invalid spans.
 */
export function applySingleRedaction(
  rawText: string,
  finding: GuardFinding
): { text: string; start: number; end: number; replacement: string } | null {
  if (finding.category === 'prompt_injection') {
    return null;
  }
  const normalized = normalizeGuardText(rawText);
  if (
    !normalized ||
    finding.start < 0 ||
    finding.end <= finding.start ||
    finding.end > normalized.length
  ) {
    return null;
  }
  const start = mapNormalizedOffsetToRaw(rawText, finding.start);
  const end = mapNormalizedOffsetToRaw(rawText, finding.end);
  if (end <= start) {
    return null;
  }
  const replacement = finding.suggestion;
  return {
    text: rawText.slice(0, start) + replacement + rawText.slice(end),
    start,
    end,
    replacement,
  };
}
