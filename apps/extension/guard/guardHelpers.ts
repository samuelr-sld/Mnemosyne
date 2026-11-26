import type { GuardFinding } from '../../../packages/contracts/src';
import { aliasForClipboard, scanForGuard } from '../../../packages/shield/src';

export const GUARD_DEBOUNCE_MS = 300;

export interface GuardSummary {
  findings: GuardFinding[];
  hardCount: number;
  softCount: number;
  injectionCount: number;
  hasFindings: boolean;
  badgeLabel: string;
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
  if (lf.includes('\n\n') && !/(^|[^\n])\n(?!\n)/.test(lf)) {
    return lf.replace(/\n\n/g, '\n');
  }
  return lf;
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

  const findings = scanForGuard(normalized);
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
