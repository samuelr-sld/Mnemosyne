import type { Finding, GuardFinding, SanitizedText, ShieldResult } from '@hybrid/contracts';
import { findRules, redact } from './merge';
import { createNamer } from './namer';

export type MintResult =
  | { ok: true; text: SanitizedText; warnings: Finding[] }
  | { ok: false; findings: Finding[] };

// The only production code that produces a SanitizedText (invariant 2; ESLint allows the cast only in this package).
// It does not sanitize: it refuses text in which the rules still find a hard-tier match, and returns the matches so
// the Egress gate can show them as unresolved (G6). Soft-tier matches need the user's decision, so they come back as warnings.
export function mintSanitized(text: string): MintResult {
  const { findings } = findRules(text);
  const hard = findings.filter((f) => f.tier === 'hard');
  if (hard.length) return { ok: false, findings: hard };
  return { ok: true, text: text as SanitizedText, warnings: findings };
}

// Rules pass for ingestion (spec 7.1 steps 1, 2, 6 without the Nano pass): replaces every match with a placeholder and
// mints the result. protection is 'rules_only'; the pipeline raises it to 'full' after a Nano pass. Offsets in
// detections index into the input text. Throws if the output still holds a hard-tier match, which would be a rules bug.
export function sanitizeRules(
  text: string,
  placeholderFor: (f: Finding, value: string) => string = createNamer(),
): ShieldResult {
  const { findings, injection } = findRules(text);
  const red = redact(text, findings, placeholderFor);
  const minted = mintSanitized(red.text);
  if (!minted.ok) throw new Error('shield: hard-tier match left after redaction: ' + minted.findings.map((f) => f.category).join(', '));
  return { sanitizedText: minted.text, protection: 'rules_only', injectionFlag: injection !== null, detections: red.detections };
}

// E2 guard (spec 4.1): every match with a suggested alias, plus the injection phrase (fail closed).
export function scanForGuard(text: string): GuardFinding[] {
  const { findings, injection } = findRules(text);
  const namer = createNamer({ personLetters: true });
  const out: GuardFinding[] = findings.map((f) => ({ ...f, suggestion: namer(f, text.slice(f.start, f.end)) }));
  if (injection) out.push({ ...injection, category: 'prompt_injection', tier: 'hard', source: 'rules', suggestion: 'Review before sending' });
  return out.sort((a, b) => a.start - b.start || b.end - b.start - (a.end - a.start));
}

// "Copy safe version" (spec 4.1 step 5): the text with deterministic aliases. Not a SanitizedText: it is for the clipboard only.
// The injection phrase is reported by scanForGuard but not rewritten.
export function aliasForClipboard(text: string): string {
  const { findings } = findRules(text);
  return redact(text, findings, createNamer({ personLetters: true })).text;
}
