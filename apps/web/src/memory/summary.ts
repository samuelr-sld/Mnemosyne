import type { MemoryType } from '@hybrid/contracts';
import { findOccurrences } from './nanoPass';

// Title, tags and summary (CP3 B5). sanitizedText still shows the soft-tier values the user has not accepted, so those are
// hidden before the model sees the text, and again in what it returns. Pure functions; the model call is in memoryService.

export interface Hidden {
  value: string;
  category: string;
}

// A plain word, not a placeholder: the model would copy a token into the tags.
const STAND_IN: Record<string, string> = { person_name: 'someone', address: 'a place', project_codename: 'a project' };
const PARTICLE = /^(?:dela|del|van|von|bin|ibn)$/i;

// Every occurrence, ignoring case. A person is also hidden by each part of the name ("Maria" after "Maria Lopez").
// shortcut: a name part under 3 characters is only hidden inside the full name; names the Shield never saw are not hidden.
export function hideValues(text: string, hidden: Hidden[]): string {
  const terms = hidden.flatMap(({ value, category }) => {
    const parts = category === 'person_name' ? value.split(/[\s,]+/).map((p) => p.replace(/\.$/, '')) : [];
    return [value, ...parts.filter((p) => !PARTICLE.test(p))].map((term) => ({ term, as: STAND_IN[category] ?? 'a detail' }));
  });
  let out = text;
  for (const { term, as } of terms.sort((a, b) => b.term.length - a.term.length)) {
    for (const hit of findOccurrences(out, term).reverse()) out = out.slice(0, hit.start) + as + out.slice(hit.end);
  }
  return out;
}

// A tag is never a placeholder and never holds one. Nano lowercases them and may drop the brackets, so any bracket counts,
// and so does a tag that is only a bare placeholder name.
// shortcut: a real tag shaped like word_2 is dropped too.
export const hasPlaceholder = (tag: string): boolean => /[[\]]|^#?(?:[a-z]+_)+\d+$/i.test(tag.trim());

// No model: used for rules-only memories (their names were never detected, so no text may be quoted) and when Nano fails.
// Only the type, the word count and the placeholder labels of sanitizedText go in.
export function fallbackSummary(type: MemoryType, sanitized: string): { summary: string; tags: string[] } {
  const counts = new Map<string, number>();
  for (const [, label] of sanitized.matchAll(/\[([A-Z][A-Z_]*)_\d+\]/g)) {
    const name = label.toLowerCase().replaceAll('_', ' ');
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const words = sanitized.split(/\s+/).filter(Boolean).length;
  const redacted = [...counts].map(([name, n]) => `${n} ${name}`).join(', ');
  return {
    summary: `A ${type} of ${words} word${words === 1 ? '' : 's'}.${redacted ? ` Redacted: ${redacted}.` : ''}`,
    tags: [type, ...[...counts.keys()].map((n) => n.replaceAll(' ', '-'))].slice(0, 5),
  };
}
