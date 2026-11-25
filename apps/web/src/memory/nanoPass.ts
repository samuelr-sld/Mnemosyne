import type { Finding, NanoReport } from '@hybrid/contracts';

// Spec 7.1 step 3 and 4, roadmap R10. Pure functions: the model call is injected, so the prompt, the schema, the
// parsing and the verification can all be measured offline against recorded model output.

export const NANO_CATEGORIES = ['person_name', 'address', 'account_id', 'project_codename'] as const;
export type NanoCategory = (typeof NANO_CATEGORIES)[number];
export interface NanoEntity { text: string; category: NanoCategory }

// Add-only: the model can only list extra entities, there is no field to remove or edit a rules detection.
export const ENTITY_SCHEMA = {
  type: 'object',
  properties: {
    entities: {
      type: 'array',
      items: {
        type: 'object',
        properties: { text: { type: 'string' }, category: { type: 'string', enum: [...NANO_CATEGORIES] } },
        required: ['text', 'category'],
      },
    },
  },
  required: ['entities'],
};

export const buildPrompt = (chunk: string): string =>
  'You find private details in text. List every one of these, each as an exact string copied from the text:\n' +
  '- person_name: full names of people, including a first name that appears alone.\n' +
  '- address: street addresses and places where a person lives or works.\n' +
  '- account_id: account, customer, employee or student identifiers.\n' +
  '- project_codename: internal project or product codenames.\n' +
  'Do not invent anything. Do not list emails, phone numbers, API keys or passwords. If there is nothing, return an empty list.\n' +
  'Example: "Juan Dela Cruz of Project Bluebird lives at 12 Mabini St, Quezon City." ->\n' +
  '{"entities":[{"text":"Juan Dela Cruz","category":"person_name"},{"text":"Project Bluebird","category":"project_codename"},' +
  '{"text":"12 Mabini St, Quezon City","category":"address"}]}\n\n' +
  `Text:\n${chunk}`;

// ~800 chars is ~200 tokens, the unit Spike 0 timed. The window overlaps by 100 so a name on a boundary is seen whole.
// shortcut: character windows, not sentence aware; P1-BE-04's chunker can replace this if it should be shared.
export function splitForNano(text: string, size = 800, overlap = 100): string[] {
  if (text.length <= size) return [text];
  const out: string[] = [];
  for (let at = 0; ; at += size - overlap) {
    out.push(text.slice(at, at + size));
    if (at + size >= text.length) return out;
  }
}

// Defensive: Nano output may be invalid JSON, the wrong shape or hold unknown categories. Returns null when unusable.
export function parseEntities(raw: string): NanoEntity[] | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  const list = (data as { entities?: unknown } | null)?.entities;
  if (!Array.isArray(list)) return null;
  const out: NanoEntity[] = [];
  for (const e of list as { text?: unknown; category?: unknown }[]) {
    if (typeof e?.text === 'string' && NANO_CATEGORIES.includes(e.category as NanoCategory)) {
      out.push({ text: e.text, category: e.category as NanoCategory });
    }
  }
  return out;
}

export const collapse = (s: string): string => s.replace(/\s+/g, ' ').trim();

// R10: an entity is accepted only if its string occurs in the source ignoring case and whitespace differences, and
// then every such occurrence is returned (not just the first). Whole-word only, so "Ana" does not match inside "Banana".
export function findOccurrences(text: string, entity: string): { start: number; end: number }[] {
  const words = collapse(entity).split(' ').filter(Boolean);
  if (words.join('').length < 3) return [];
  const esc = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+');
  const re = new RegExp(`(?<![\\p{L}\\p{N}])${esc}(?![\\p{L}\\p{N}])`, 'giu');
  return [...text.matchAll(re)].map((m) => ({ start: m.index, end: m.index + m[0].length }));
}

// Shape checks per category, so technical text the model over-reads (identifiers, library names, file paths) is dropped
// before it can mask clean prose. General rules, not tuned to any dataset. Mixed-case identifiers and digits are not names.
const STREET = /\b(?:st|street|ave|avenue|rd|road|blvd|boulevard|lane|ln|drive|dr|barangay|brgy|city|subdivision|village|floor|unit|bldg|building)\b/i;
const CUE = /(?:project|codename|code name|code-named|codenamed|operation|internal)(?:\s+(?:is|called|named))?\W{0,3}$/i;
// A "name" whose last word is a field, an organisation or a software noun ("Human-Computer Interaction"). Words that are
// also common surnames (Park, Page, Hall, Law, Banks) are left out on purpose.
const NOT_A_SURNAME =
  /(?:^|[ -])(?:interaction|interface|system|systems|science|sciences|engineering|technology|technologies|management|development|intelligence|learning|computing|analysis|research|studies|education|architecture|communication|communications|information|security|software|hardware|database|network|networks|application|applications|framework|platform|university|college|institute|department|school|faculty)$/i;
export function plausible(e: NanoEntity, text: string): boolean {
  const t = collapse(e.text);
  switch (e.category) {
    case 'person_name':
      // Letters only, every word capitalised (particles like "dela" or "van" allowed), no camelCase or code-like tokens.
      return /^\p{Lu}[\p{L}'.-]*(?: (?:\p{Lu}[\p{L}'.-]*|dela|de|del|van|von|da|bin|ibn|ng))*$/u.test(t) && !/\p{Ll}\p{Lu}/u.test(t) && !NOT_A_SURNAME.test(t);
    case 'account_id':
      return /\d/.test(t);
    case 'address':
      return /\d/.test(t) || STREET.test(t);
    case 'project_codename': {
      if (/^project\s/i.test(t)) return true;
      return findOccurrences(text, t).some((h) => CUE.test(text.slice(Math.max(0, h.start - 24), h.start)));
    }
  }
}

// "Surname, Given M." (rosters, author lists, forms). The model tends to propose only the given names, which would leave the
// surname in the clear after Accept. The middle initial and both boundaries are required, so a sentence such as
// "However, John F. Kennedy said" does not match. Without an initial the form is not told apart from an ordinary comma.
const PARTICLES = String.raw`(?:(?:[Dd]e[ ][Ll]a|[Dd]e[ ]los|[Dd]ela|[Dd]el|[Dd]e|[Dd]a|[Vv]an|[Vv]on|[Ss]an|[Ss]anta)[ ]+)*`;
const WORD = String.raw`\p{Lu}[\p{L}'’-]+`; // two characters or more, so an initial is not a word. One repeat: no heavy backtracking.
const NOT_OPENING = String.raw`(?!(?:Hello|Hi|Hey|Dear|Thanks|Thank|However|Also|Yes|No|Sincerely|Regards|Best|Cheers|Sorry|Okay|Today|Yesterday|Tomorrow|Finally|Then|So)\b)`;
const SURNAME_FIRST = new RegExp(
  // starts a line (bullets and numbering allowed) or follows a list separator
  String.raw`(?<=(?:^|\n)[ \t]*(?:(?:[-*•]|\d{1,3}[.)])[ \t]+)?|[;:|\t(,&][ \t]*|\band[ ]+)` +
    `${NOT_OPENING}${PARTICLES}(?:${WORD})(?:[ ]+${PARTICLES}(?:${WORD}))?` +
    String.raw`,[ ]+(?:(?:${WORD})[ ]+){1,3}(?:\p{Lu}\.[ ]?)*\p{Lu}\.` +
    String.raw`(?:,?[ ]+(?:Jr|Sr|II|III|IV)\b\.?)?` +
    // ends the entry
    String.raw`(?=[ ]*(?:$|[\r\n;|\t),&(\[\d–—]|and\b)|[ ]{2})`,
  'gu',
);

// A person_name span that touches such an entry covers the whole entry.
function wholeEntry(entries: { start: number; end: number }[], hit: { start: number; end: number }) {
  return entries.find((x) => hit.start < x.end && x.start < hit.end) ?? hit;
}

export interface NanoStats {
  chunks: number;
  invalid: number; // chunks whose output was not usable JSON
  proposed: number; // entities the model listed, deduplicated
  verified: number; // of those, found in the source
  rejected: number; // proposals dropped by the shape checks (plausible)
}

export interface NanoPassResult {
  findings: Finding[]; // soft tier, source 'nano', offsets into the raw text
  canonical: Map<string, string>; // "start:end" -> the entity string as the model gave it, for the registry key
  available: boolean; // false when the model could not be called at all
  error?: string; // why a chunk was lost to a failed call; local only (contract change 003)
  report: NanoReport;
  complete: boolean; // every chunk was answered with usable JSON; only then is protection 'full'
  stats: NanoStats;
}

export type NanoRun = (prompt: string, schema: object) => Promise<string>;

// The runner gives "the model is not available" this error name, which separates 'skipped' from 'failed'.
export const NANO_UNAVAILABLE = 'NanoUnavailableError';

// Chrome throws UnknownError (kErrorUnknown) intermittently, on any chunk, so that one error is worth retrying.
const RETRIES = 2;

export async function nanoPass(
  text: string,
  run: NanoRun,
  onProgress?: (done: number, total: number) => void,
): Promise<NanoPassResult> {
  const chunks = splitForNano(text);
  const stats: NanoStats = { chunks: chunks.length, invalid: 0, proposed: 0, verified: 0, rejected: 0 };
  const proposed = new Map<string, NanoEntity>();
  let available = true;
  let error: string | undefined;
  let failed = 0; // chunks that still threw UnknownError after the retries
  let ran = false; // the model was called at least once
  for (const [i, chunk] of chunks.entries()) {
    onProgress?.(i, chunks.length);
    let raw: string | undefined;
    let thrown = '';
    for (let attempt = 0; raw === undefined && attempt <= RETRIES; attempt++) {
      try {
        raw = await run(buildPrompt(chunk), ENTITY_SCHEMA);
        ran = true;
      } catch (e) {
        thrown = e instanceof Error ? `${e.name}: ${e.message}`.slice(0, 200) : String(e).slice(0, 200);
        const name = (e as Error | null)?.name;
        if (name !== NANO_UNAVAILABLE) ran = true;
        if (name === 'UnknownError') continue;
        available = false; // unavailable, timed out or cancelled: stop, the rules result stands (degraded mode)
        break;
      }
    }
    if (raw === undefined) {
      error = thrown; // a call that succeeded on retry leaves no error
      if (!available) break;
      failed++; // the other chunks still run; their findings are kept
      continue;
    }
    const entities = parseEntities(raw);
    if (!entities) stats.invalid++;
    else for (const e of entities) proposed.set(collapse(e.text).toLowerCase(), proposed.get(collapse(e.text).toLowerCase()) ?? e);
  }
  onProgress?.(chunks.length, chunks.length);
  stats.proposed = proposed.size;

  const findings: Finding[] = [];
  const canonical = new Map<string, string>();
  const entries = [...text.matchAll(SURNAME_FIRST)].map((m) => ({ start: m.index, end: m.index + m[0].length }));
  for (const e of proposed.values()) {
    if (!plausible(e, text)) {
      stats.rejected++;
      continue;
    }
    const hits = findOccurrences(text, e.text);
    if (hits.length) stats.verified++;
    for (const hit of hits) {
      const h = e.category === 'person_name' ? wholeEntry(entries, hit) : hit;
      const key = `${h.start}:${h.end}`;
      if (h !== hit && canonical.has(key)) continue; // surname and given names proposed separately
      findings.push({ start: h.start, end: h.end, category: e.category, tier: 'soft', source: 'nano' });
      canonical.set(key, h === hit ? collapse(e.text) : collapse(text.slice(h.start, h.end)));
    }
  }
  const complete = available && failed === 0 && stats.invalid === 0;
  const report: NanoReport = complete
    ? { status: 'done' }
    : { status: ran ? 'failed' : 'skipped', error: error ?? `invalid JSON from ${stats.invalid} of ${stats.chunks} chunks` };
  return { findings, canonical, available, error, complete, report, stats };
}
