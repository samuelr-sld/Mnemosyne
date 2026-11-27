import type { RehydratedText } from '@hybrid/contracts';
import { placeholderMatches } from '@hybrid/shield';
import type { HybridDb } from '../memory/db';

// Client-side re-hydration of a cloud reply (G5, invariant 6): placeholders resolve from the local registry, tolerant of
// case, brackets, backticks and spacing. A placeholder with no registry entry stays as written and is reported.
export async function rehydrate(db: HybridDb, text: string, gateAliases: ReadonlyMap<string, string> = new Map()): Promise<RehydratedText> {
  const found = placeholderMatches(text);
  const rows = await db.entities.bulkGet([...new Set(found.map((m) => m.placeholder))]);
  const value = new Map([...rows.filter((r) => r !== undefined).map((r) => [r.placeholder, r.value] as const), ...gateAliases]);
  let out = '';
  let at = 0;
  const unknownPlaceholders: RehydratedText['unknownPlaceholders'] = [];
  for (const m of found) {
    out += text.slice(at, m.start);
    const v = value.get(m.placeholder);
    if (v === undefined) {
      unknownPlaceholders.push({ placeholder: m.placeholder, start: out.length, end: out.length + (m.end - m.start) });
      out += text.slice(m.start, m.end);
    } else out += v;
    at = m.end;
  }
  return { text: out + text.slice(at), unknownPlaceholders };
}
