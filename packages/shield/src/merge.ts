import type { Detection, Finding } from '@hybrid/contracts';
import { escapePlaceholders } from './namer';
import { scanRaw, type RawResult } from './rules';

// G4: sort by start ascending, then length descending. Overlapping matches (including partial overlaps) become one
// union span, labelled with the winning category: the first hard match in sorted order, else the first match.
// Spans that only touch (end equals the next start) stay separate.
export function mergeFindings(findings: readonly Finding[]): Finding[] {
  const sorted = [...findings].sort((a, b) => a.start - b.start || b.end - b.start - (a.end - a.start));
  const out: Finding[] = [];
  let cur: Finding | undefined;
  for (const f of sorted) {
    if (cur && f.start < cur.end) {
      const hardWins = f.tier === 'hard' && cur.tier === 'soft';
      cur = {
        start: cur.start,
        end: Math.max(cur.end, f.end),
        category: hardWins ? f.category : cur.category,
        tier: hardWins ? 'hard' : cur.tier,
        source: hardWins ? f.source : cur.source,
      };
      out[out.length - 1] = cur;
    } else {
      cur = { ...f };
      out.push(cur);
    }
  }
  return out;
}

export interface RulesResult {
  /** Merged findings (G4), sorted, offsets into the original input. */
  findings: Finding[];
  injection: RawResult['injection'];
}

export function findRules(text: string, reservedMail = false): RulesResult {
  const raw = scanRaw(text, reservedMail);
  return { findings: mergeFindings(raw.findings), injection: raw.injection };
}

// For the user's own text (saving a note, building a cloud payload): also reports addresses at the reserved documentation
// domains. findRules skips those so that code and docs samples do not count as findings (evaluation, extension guard).
export const findPrivate = (text: string): RulesResult => findRules(text, true);

// Replaces each merged finding with the placeholder chosen by placeholderFor(finding, matchedText).
// The caller owns the registry: it can resolve placeholders first (one Dexie transaction, G3) and pass a sync lookup.
export function redact(
  text: string,
  findings: readonly Finding[],
  placeholderFor: (f: Finding, value: string) => string,
  escapeLiterals = false, // storage and egress: literal placeholder-like source text is escaped (G5)
): { text: string; detections: Detection[] } {
  let out = '';
  let at = 0;
  const detections: Detection[] = [];
  const esc = escapeLiterals ? escapePlaceholders : (t: string) => t;
  for (const f of findings) {
    const placeholder = placeholderFor(f, text.slice(f.start, f.end));
    out += esc(text.slice(at, f.start)) + placeholder;
    at = f.end;
    detections.push({ ...f, placeholder });
  }
  return { text: out + esc(text.slice(at)), detections };
}
