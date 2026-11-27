import type { Finding } from '@hybrid/contracts';

const LABEL: Record<string, string> = {
  email: 'EMAIL', phone: 'PHONE', credential: 'CREDENTIAL', api_key: 'API_KEY', token: 'TOKEN',
  private_key: 'PRIVATE_KEY', env_secret: 'ENV_SECRET', connection_string: 'DB_URL', id_number: 'ID_NUMBER',
  tin: 'TIN', philsys: 'PHILSYS', payment_card: 'CARD', private_ip: 'PRIVATE_IP', address: 'ADDRESS',
  name_with_affiliation: 'PERSON', person_name: 'PERSON', account_id: 'ACCOUNT', project_codename: 'PROJECT',
};

// Shared with the persistent registry (apps/web ingestion) so placeholders keep one [LABEL_N] shape.
export const labelFor = (category: string): string => LABEL[category] ?? category.toUpperCase();

// G5: tolerant placeholder syntax. Brackets with any label ("[Api Key 1]", "[api_key_1]", in backticks or not), or a
// bare known label with underscores ("API_KEY_1"). The label is group 1 or 3, the number group 2 or 4.
// shortcut: bare forms with spaces ("Api Key 1") are not matched, they collide with prose; upgrade if models do this.
const KNOWN = [...new Set(Object.values(LABEL))].join('|');
const placeholderRe = () =>
  new RegExp(String.raw`\`?(?:\[\s*([A-Za-z][A-Za-z_ ]*?)[_ ]\s*(\d+)\s*\]|\b(GATE_[A-Z]+|${KNOWN})_(\d+)\b)\`?`, 'gi');
export const placeholderMatches = (text: string) =>
  [...text.matchAll(placeholderRe())].map((m) => {
    const label = (m[1] ?? m[3]!).toUpperCase().replace(/ +/g, '_');
    return { start: m.index!, end: m.index! + m[0].length, placeholder: `[${label}_${m[2] ?? m[4]}]` };
  });

// Source text that already looks like a placeholder must not be re-hydrated into a registry value: a zero-width space
// after the first letter breaks the match and survives a round trip (G5, ingestion escaping).
export const escapePlaceholders = (text: string): string =>
  text.replace(placeholderRe(), (m) => m.replace(/[A-Za-z]/, (c) => c + '​'));

// A soft-tier match is "Maria Santos from Accenture"; the same person should keep one alias across phrasings.
const personName = (v: string) => /^[A-Z][a-z]+(?:\s+[A-Z]\.)?\s+[A-Z][a-z]+/.exec(v)?.[0] ?? v;
const letters = (n: number) => {
  let s = '';
  for (n++; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};

// Deterministic placeholders: the same (category, value) always gets the same name within one namer, numbered per
// category in order of first use. Values compare ignoring case and whitespace. This in-memory form is for the guard,
// Safe Copy and tests; the persistent registry (Dexie, P1-BE-06) must keep the same [LABEL_N] shape.
// personLetters: "Person A" instead of [PERSON_1] (spec 4.1 guard suggestions).
export function createNamer(opts: { personLetters?: boolean } = {}) {
  const seen = new Map<string, string>();
  const counts = new Map<string, number>();
  return (f: Pick<Finding, 'category'>, value: string): string => {
    const v = f.category === 'name_with_affiliation' ? personName(value) : value;
    const key = f.category + '\u0000' + v.toLowerCase().replace(/\s+/g, ' ').trim();
    const known = seen.get(key);
    if (known) return known;
    const label = labelFor(f.category);
    const n = (counts.get(label) ?? 0) + 1;
    counts.set(label, n);
    const name = f.category === 'name_with_affiliation' && opts.personLetters ? `Person ${letters(n - 1)}` : `[${label}_${n}]`;
    seen.set(key, name);
    return name;
  };
}
