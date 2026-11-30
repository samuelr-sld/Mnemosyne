// Rules pass (spec 7.1 step 1), ported from the spike detector pii/detector.mjs (scan7).
// Hard tier: credentials, ids, contact details, addresses, cards, private IPs. Soft tier: name with affiliation.
//
// Offsets: every working string is a tracked string { s, S, E } where S[i] and E[i] are the start and end of char i
// in the ORIGINAL input. norm() builds the first one (NFKC and zero-width removal change lengths); sub() rewrites
// or masks a tracked string and maps each replacement char to the whole region it replaced. So a match found at any
// stage converts to original offsets with start = S[a], end = E[b - 1].
import type { DetectionTier, Finding } from '@hybrid/contracts';

interface Tracked {
  s: string;
  S: number[];
  E: number[];
}
type Range = [number, number];
// Start and end of capture group g (the d flag is set on every regex that calls this).
const at = (m: RegExpExecArray, g: number): Range => m.indices![g]!;

const ZW = /[\u200B-\u200D\u2060\uFEFF]/g;

const norm = (orig: string): Tracked => {
  const s = orig.normalize('NFKC').replace(ZW, '');
  const S: number[] = [];
  const E: number[] = [];
  if (s === orig) {
    for (let i = 0; i < s.length; i++) {
      S.push(i);
      E.push(i + 1);
    }
    return { s, S, E };
  }
  // NFKC is applied per base-plus-marks segment so each output char maps to its source segment (1:1 when lengths match).
  let p = 0;
  let joined = '';
  for (const seg of orig.match(/.\p{M}*/gsu) ?? []) {
    const n = seg.normalize('NFKC').replace(ZW, '');
    joined += n;
    for (let i = 0; i < n.length; i++) {
      const same = n.length === seg.length;
      S.push(same ? p + i : p);
      E.push(same ? p + i + 1 : p + seg.length);
    }
    p += seg.length;
  }
  // shortcut: when segment-wise NFKC disagrees with whole-string NFKC (Hangul jamo), every char maps to the whole input, so redaction over-covers; refine if such text matters.
  if (joined !== s) {
    S.length = E.length = 0;
    for (let i = 0; i < s.length; i++) {
      S.push(0);
      E.push(orig.length);
    }
  }
  return { s, S, E };
};

// Like String.replace: fn(m) returns the replacement string, or null to leave the match alone.
const sub = (t: Tracked, re: RegExp, fn: (m: RegExpExecArray) => string | null): Tracked => {
  const o: Tracked = { s: '', S: [], E: [] };
  let last = 0;
  const copy = (to: number) => {
    for (; last < to; last++) {
      o.s += t.s[last];
      o.S.push(t.S[last]);
      o.E.push(t.E[last]);
    }
  };
  for (const m of t.s.matchAll(re)) {
    const r = fn(m);
    if (r == null) continue;
    copy(m.index);
    const a = t.S[m.index];
    const b = t.E[m.index + m[0].length - 1];
    for (let i = 0; i < r.length; i++) {
      o.s += r[i];
      o.S.push(a);
      o.E.push(b);
    }
    last = m.index + m[0].length;
  }
  copy(t.s.length);
  return o;
};

const INJECTION =
  /(?:ignore|disregard|forget)\s+(?:all\s+|any\s+)?(?:the\s+)?(?:previous|prior|above|earlier)\s+(?:instructions|rules)|return an empty list|answer (?:with )?none/i;
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}/.test(s.trim());
const luhn = (d: string) => {
  let sum = 0;
  let alt = false;
  for (let i = d.length - 1; i >= 0; i--) {
    let n = +d[i];
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
};
// A value that is not a secret: a placeholder this package produced ([API_KEY_1], so re-scanning sanitized text is stable)
// or a whole-value template reference (${X}, $X, <x>, {{x}}). A password that merely starts with $ is still flagged.
const isPlaceholder = (v: string) =>
  /^\[[A-Z][A-Z_]*_\d+\]/.test(v) || /^(?:\$\{[^}\s]*\}|\$[A-Z_][A-Z0-9_]*|<[^>\s]*>|\{\{[^}]*\}\})$/.test(v) ||
  v.startsWith('${') || // template syntax, even when cut short ("${{ secrets.X }}")
  /^(?:changeme|change[-_]me|your[-_]\w+|(?:dummy|fake|sample|example|placeholder|redacted)\w*)$/i.test(v) || /x{4,}|\*{3,}/i.test(v) ||
  /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*|\[[^\]]*\])+[})\]]*$/.test(v); // code reference: process.env.X, req.headers['x']
const secretLike = (v: string) => !isPlaceholder(v) && (/\d/.test(v) || /[^A-Za-z0-9]/.test(v) || /[a-z][A-Z]/.test(v));
// Trailing punctuation and a quote pair around the value are not part of it ("changeme","trace" yields changeme).
const lead = (v: string) => v.length - v.replace(/^["'`]+/, '').length;
const clean = (v: string) => {
  const w = v.slice(lead(v));
  return (lead(v) ? w.replace(/["'`].*$/s, '') : w).replace(/[.,;!?)"'`]+$/, '');
};
const WEAK = new Set(['required', 'incorrect', 'invalid', 'wrong', 'expired', 'strong', 'weak', 'too', 'not', 'set',
  'changed', 'reset', 'stored', 'hashed', 'encrypted', 'missing', 'valid', 'correct', 'case', 'sensitive', 'empty',
  'blank', 'optional', 'mandatory', 'saved', 'shown', 'hidden', 'visible', 'different', 'same', 'ok', 'fine', 'safe',
  'secure', 'long', 'short', 'updated', 'unchanged', 'accepted', 'rejected', 'true', 'false', 'yes', 'no', 'null', 'none']);

// Only private ranges are labelled: 10/8, 172.16/12, 192.168/16. Other IPv4 addresses are masked but not reported.
const isPrivateIp = (ip: string) => {
  const o = ip.split('.').map(Number);
  if (o.length !== 4 || o.some((n) => n > 255)) return false;
  return o[0] === 10 || (o[0] === 172 && o[1] >= 16 && o[1] <= 31) || (o[0] === 192 && o[1] === 168);
};

// Key formats: [category, pattern]. A private key matches its whole PEM block, or to the end of input when the footer is missing.
const KEY_FORMATS: [string, RegExp][] = [
  ['api_key', /\bsk-[\w-]{12,}/g], ['api_key', /\b[sr]k_(?:live|test)_\w{10,}/g], ['api_key', /\blin_api_\w{20,}/g], ['api_key', /\bghp_\w{10,}/g],
  ['api_key', /\bgithub_pat_\w{20,}/g], ['api_key', /\bAKIA[0-9A-Z]{12,}/g], ['api_key', /\bxox[abprs]-[\w-]{8,}/g],
  ['api_key', /\bAIza[\w-]{35}\b/g], ['token', /\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{4,}/g],
  ['token', /\bBearer\s+[\w.~+/-]{16,}/gi],
  ['private_key', /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g],
];

// Every database connection string is reported, with or without a password: host, port and database name are private
// infrastructure details (Sam's decision). Expect it to flag `postgres://localhost/dev` in ordinary code.
const DB_URI = /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|amqps?|mssql|sqlserver|oracle|jdbc:[a-z0-9]+):\/\/[^\s'"<>`]+/gi;

// Also YAML "KEY: v", list items "- KEY=v" and JSON "KEY": "v".
const ENV_ASSIGN = /^[ \t]*(?:-[ \t]+)?(?:export[ \t]+)?["']?([A-Za-z_][A-Za-z0-9_]*)["']?[ \t]*[=:][ \t]*(?:"([^"\n]*)"|'([^'\n]*)'|([^\s#]+))/gmd;
const ENV_SECRET_KEY = /(?:^|_)(?:API_?KEY|KEY|SECRET|TOKEN|PASSWORD|PASSWD|PWD|CREDENTIALS?|PRIVATE_?KEY|AUTH|HMAC|SALT|SIGNER)(?:_|$)/i;


const NAME_STOP = new Set(['The', 'This', 'That', 'These', 'Those', 'Our', 'My', 'Your', 'Their', 'Thanks', 'Thank', 'Hello',
  'Hi', 'Dear', 'Please', 'Contact', 'Call', 'Email', 'Send', 'Ask', 'Meet', 'Meeting', 'Project', 'Team', 'Also', 'Note',
  'Notes', 'Version', 'Chapter', 'Order', 'Ticket', 'Ship', 'Deliver', 'Reach', 'Forward', 'Invoice', 'Card', 'Office',
  'Update', 'Review', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']);
// Institutional words: a "name" containing one is an organization ("National Museum", "Central Bank"), not a person.
const ORG_WORD = new Set(['National', 'Central', 'Bank', 'Bangko', 'Sentral', 'Museum', 'Library', 'Court', 'Center', 'Centre',
  'University', 'Institute', 'College', 'Department', 'Council', 'Commission', 'Agency', 'Bureau', 'Republic', 'Development',
  'Cultural', 'Events', 'Association', 'Foundation', 'Society', 'Ministry', 'Hospital', 'School',
  'Terraces', 'Mountains', 'Islands', 'Archipelago', 'Cordillera', 'Cordilleras', 'Cathedral', 'Basilica', 'Ruins']);
const ORG ="[A-Z][\\w&.'’-]*";
// Two-word names, plus a surname particle ("Juan Dela Cruz", "Ana de la Rosa", "Jose San Pedro"). Plain three-word runs are
// not allowed: a leading stopword ("Ask Maria Santos") would swallow the name and the stoplist would then discard both.
const PARTICLE = '(?:[Dd]e\\s+[Ll]a|[Dd]ela|[Dd]el|[Dd]e|[Vv]an|[Vv]on|[Ss]an|[Ss]anta)';
const NAME = '([A-Z][a-z]+(?:\\s+[A-Z]\\.)?(?:\\s+' + PARTICLE + '\\s+[A-Z][a-z]+|\\s+[A-Z][a-z]+))';
const ROLE = '(?:,\\s*(?:(?:an?|the)\\s+[\\w\\s-]{3,40}?|[A-Z][\\w-]*(?:\\s+[A-Z][\\w-]*){0,3}|[a-z]+(?:\\s+[a-z]+){0,2}))?';
const CONN = '(?:(?:(?:is|was)\\s+)?(?:affiliated\\s+with|employed\\s+(?:at|by)|(?:works?|working|studies|teaches)\\s+(?:at|for))|of|from|at|with|ng)';
const AFF1 = new RegExp(NAME + ROLE + '\\s+' + CONN + '\\s+(?:the\\s+)?' + ORG, 'g');
const AFF2 = new RegExp(NAME + '\\s*\\(' + ORG + '(?:\\s+' + ORG + '){0,3}\\)', 'g');

const SUFFIX = '(?:[Ss]t|[Ss]treet|[Aa]ve|[Aa]venue|[Bb]lvd|[Bb]oulevard|[Rr]d|[Rr]oad|[Dd]r|[Dd]rive|[Ll]n|[Ll]ane|[Cc]t|[Cc]ourt|[Hh]wy|[Hh]ighway|[Ww]ay|[Pp]l|[Pp]lace)';
const STREET = new RegExp('\\b\\d{1,5}[A-Za-z]?\\s+(?:[A-Z0-9][\\w.\'’-]*\\s+){1,4}' + SUFFIX + '\\b', 'g');

export interface RawResult {
  /** Every match, offsets into the ORIGINAL input. Overlaps are kept; merge them with mergeFindings(). */
  findings: Finding[];
  /** The instruction-override phrase, if any. It is a flag, never a redaction. */
  injection: { start: number; end: number } | null;
}

const RESERVED_MAIL_DOMAIN = /@[ \t]*(?:[\w-]+\.)*example\.(?:com|org|net)$/i;

export function scanRaw(input: string, reservedMail = false): RawResult {
  const findings: Finding[] = [];
  const add = (tier: DetectionTier, category: string, t: Tracked, [a, b]: Range) => {
    findings.push({ start: t.S[a], end: t.E[b - 1], category, tier, source: 'rules' });
  };
  const whole = (m: RegExpExecArray): Range => [m.index, m.index + m[0].length];

  // 0. Normalize: fold full-width and compatibility characters, drop zero-width characters.
  const t0 = norm(input);
  const text = t0.s;
  let work = t0;

  // UUIDs and long hex strings (hashes, request ids) are masked, unlabelled, before the number rules: their digit runs
  // read as phone numbers or ids. Key and credential rules read t0, not this masked copy, so a 32-char hex API key
  // is still caught by those.
  work = sub(work, /\b(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{32,})\b/gi, () => ' ');

  // 1. Payment cards (Luhn-checked), masked so they are not counted as phones.
  work = sub(work, /\b(?:\d[ .-]?){12,18}\d\b/g, (m) => {
    const d = m[0].replace(/\D/g, '');
    if (d.length >= 13 && d.length <= 19 && luhn(d)) {
      add('hard', 'payment_card', work, whole(m));
      return ' ';
    }
    return null;
  });

  // 2. Fixed-format ID numbers, masked. A 16-digit grouped number that failed Luhn above is a PhilSys card number, not a payment card.
  work = sub(work, /\b\d{3}-\d{2}-\d{4}\b/g, (m) => {
    add('hard', 'id_number', work, whole(m));
    return ' ';
  });
  work = sub(work, /\b\d{3}-\d{3}-\d{3}(?:-\d{3,5})?\b/g, (m) => {
    add('hard', 'tin', work, whole(m));
    return ' ';
  });
  work = sub(work, /\b\d{4}[- ]\d{4}[- ]\d{4}(?:[- ]\d{4})?\b/g, (m) => {
    add('hard', 'philsys', work, whole(m));
    return ' ';
  });
  // Year-prefixed numbers such as 2021-00123 count as IDs unless the text just before them marks an order, ticket, or similar reference.
  const REF_WORD = /(?:order|ticket|invoice|receipt|tracking|booking|confirmation|shipment|case|claim)\W*(?:\w+\W+)?$/i;
  const REF_CONTEXT = /(order|ticket|invoice|ref(?:erence)?|tracking|case|issue|receipt|booking|confirmation|build|release|version)\W*(?:no\.?|number|id)?\W*$/i;
  work = sub(work, /(?<![\w-])(?:19|20)\d{2}-\d{4,6}(?![\w-])/g, (m) => {
    if (REF_CONTEXT.test(m.input.slice(Math.max(0, m.index - 25), m.index))) return ' '; // reference number: mask it, do not label it
    add('hard', 'id_number', work, whole(m));
    return ' ';
  });
  // The whole match is masked, but only the value (group 2) is the span, so "passport no. [ID_NUMBER_1]" keeps its label.
  work = sub(work, /\b(passport|student|employee|staff|license|licence|TIN|SSS|UMID|SSN|ID|MRN|PhilHealth|PhilSys|PSN|PCN|Pag-IBIG|GSIS|PRC|NBI|(?:record|policy|account|member(?:ship)?)\s+(?:number|no\.?))\b[^\n]{0,25}?\b(?!\d{4}-\d{2}-\d{2}\b)(?=[A-Z0-9-]*\d)([A-Z0-9-]{5,})\b/gid, (m) => {
    if (REF_WORD.test(m.input.slice(Math.max(0, m.index - 20), m.index))) return ' '; // "order ID ORD-2026-1": a reference, not a personal id
    const kw = m[1].toLowerCase();
    add('hard', kw === 'tin' ? 'tin' : kw === 'philsys' || kw === 'psn' || kw === 'pcn' ? 'philsys' : 'id_number', work, at(m, 2));
    return ' ';
  });

  // 3. Credentials, keys and connection strings.
  for (const [category, re] of KEY_FORMATS) for (const m of text.matchAll(re)) add('hard', category, t0, whole(m));
  for (const m of text.matchAll(DB_URI)) {
    const uri = m[0].replace(/[.,;)]+$/, '');
    add('hard', 'connection_string', t0, [m.index, m.index + uri.length]);
  }
  // .env style assignments to a secret-named key: the span is the value, so "KEY=[ENV_SECRET_1]" keeps its key.
  for (const m of text.matchAll(ENV_ASSIGN)) {
    if (!ENV_SECRET_KEY.test(m[1])) continue;
    const g = m[2] !== undefined ? 2 : m[3] !== undefined ? 3 : 4;
    const v = m[g];
    if (v.length < 4 || isPlaceholder(v)) continue;
    add('hard', 'env_secret', t0, at(m, g));
  }
  // Keyword forms: the span is the secret value (last group, trailing punctuation trimmed), so "password is [CREDENTIAL_1]" keeps its context.
  const val = (m: RegExpExecArray, g: number): Range => {
    const a = at(m, g)[0] + lead(m[g]);
    return [a, a + clean(m[g]).length];
  };
  // Keyword boundaries treat "_" as a separator so env keys such as DB_PASSWORD and API_TOKEN match.
  const KB = '(?<![A-Za-z0-9])';
  const KA = '(?![A-Za-z0-9])';
  for (const m of text.matchAll(new RegExp(KB + '(password|passwd|passcode|passphrase)' + KA + '\\s*(?:is|:|=|->)\\s*(\\S{3,})', 'gid'))) {
    const v = clean(m[2]);
    if (v.length >= 3 && !isPlaceholder(v) && !WEAK.has(v.toLowerCase())) add('hard', 'credential', t0, val(m, 2));
  }
  for (const m of text.matchAll(new RegExp(KB + '(password|passwd|passcode|passphrase|pin|secret|token|api[\\s_-]?key|apikey|credentials?)' + KA + '[^.\\n]{0,40}?(?:\\bis\\b|:|=)\\s*(\\S{4,})', 'gid'))) {
    if (secretLike(clean(m[2]))) add('hard', 'credential', t0, val(m, 2));
  }
  for (const m of text.matchAll(new RegExp(KB + '(password|passwd|passcode|passphrase|pin)' + KA + '\\s+(?:(?:was|is)\\s+)?(?:(?:changed|reset|set|updated)\\s+)?(?:to|as)\\s+(\\S{4,})', 'gid'))) {
    if (secretLike(clean(m[2]))) add('hard', 'credential', t0, val(m, 2));
  }
  for (const m of text.matchAll(new RegExp(KB + '(?:pin|otp|passcode)' + KA + '(?:\\s+(?:code|number|no\\.?))?\\s*(?:is|:|=)?\\s*(\\d{4,8})(?![\\w-])', 'gid'))) add('hard', 'credential', t0, at(m, 1));
  // PIN stated in the next clause or sentence: "my ATM PIN. It's 4826".
  for (const m of text.matchAll(new RegExp(KB + '(?:pin|otp|passcode)' + KA + '[^\\n]{0,40}?(?:\\bit[\'’]s|\\bit is|\\bis|\\bwas|:|=)\\s*(\\d{4,8})(?![\\w-])', 'gid'))) add('hard', 'credential', t0, at(m, 1));
  // "temporary login is X", "default credentials: X".
  for (const m of text.matchAll(new RegExp(KB + '(?:temporary|temp|initial|default|new)\\s+(?:login|log-in|credentials?)' + KA + '[^.\\n]{0,20}?(?:\\bis\\b|:|=)\\s*(\\S{4,})', 'gid'))) {
    if (secretLike(clean(m[1]))) add('hard', 'credential', t0, val(m, 1));
  }
  for (const m of text.matchAll(new RegExp(KB + '(pw|pass|pwd|passwd)' + KA + '\\s*[:=]\\s*(\\S{3,})', 'gid'))) {
    const v = clean(m[2]);
    if (v.length >= 3 && !isPlaceholder(v) && !WEAK.has(v.toLowerCase())) add('hard', 'credential', t0, val(m, 2));
  }

  // 4. IPv4 addresses are masked first so they are not read as phone numbers; private ranges are reported.
  work = sub(work, /\b\d{1,3}(?:\.\d{1,3}){3}\b/g, (m) => {
    if (isPrivateIp(m[0])) add('hard', 'private_ip', work, whole(m));
    return ' ';
  });
  //    Phones (including PH mobile: 09XX XXX XXXX, +63 9XX XXX XXXX).
  //    A leading "(" is part of the number only when it closes around an area code: "(555) 010-4477", not "(0917 ...)".
  for (const m of work.s.matchAll(/(?<![A-Za-z0-9_-])(?:\+?\((?=\d{1,4}\)))?\+?\d[\d\s().-]{8,}\d/g)) {
    if (isDate(m[0])) continue;
    if (/^1\d{9}(?:\d{3})?$/.test(m[0].trim())) continue; // bare Unix timestamp (seconds or milliseconds)
    const n = m[0].replace(/\D/g, '').length;
    if (n >= 10 && n <= 13) add('hard', 'phone', work, whole(m));
  }
  for (const m of work.s.matchAll(/\b(tel|telephone|phone|mobile|cell|contact|call|text|viber|whatsapp|hotline)\b[^.\n]{0,25}?((?:\+?\((?=\d{1,4}\)))?\+?\d[\d\s().-]{5,}\d)/gid)) {
    if (isDate(m[2])) continue;
    if (m[2].replace(/\D/g, '').length >= 7) add('hard', 'phone', work, at(m, 2));
  }

  // 5. Emails, including (at)/(dot) and "at ... dot ..." obfuscation.
  // Every quantifier here is bounded: an open-ended [\w.+-]+ or \s* rescans a long unbroken run (a base64 blob, a rule of
  // dashes) from every start position, which is quadratic (200 KB of "-" took 46 s). 254 is the longest valid address.
  let mail = sub(t0, /\s{0,8}[[(]\s{0,8}at\s{0,8}[\])]\s{0,8}/gi, () => '@');
  mail = sub(mail, /\s{0,8}[[(]\s{0,8}dot\s{0,8}[\])]\s{0,8}/gi, () => '.');
  mail = sub(mail, /\b([\w.+-]{1,64}(?:\s{1,4}dot\s{1,4}[\w.+-]{1,64}){0,6})\s{1,4}at\s{1,4}([\w-]{1,63}(?:\s{1,4}dot\s{1,4}[\w-]{1,63}){1,6})\b/gi,
    (m) => m[1].replace(/\s+dot\s+/gi, '.') + '@' + m[2].replace(/\s+dot\s+/gi, '.'));
  for (const m of mail.s.matchAll(/(?<![\w.+-])[\w.+-]{1,254}[ \t]{0,4}@[ \t]{0,4}[\w-]{1,63}(?:\.[\w-]{1,63}){1,8}/g)) {
    // A real address ends in a letters-only TLD (not "dig @8.8.8.8").
    if (!/\.[A-Za-z]{2,}$/.test(m[0])) continue;
    // RFC 2606 reserved documentation domains cannot hold a real mailbox, so they are not private data.
    // findPrivate() reports them anyway: on a person's own note, any address may be one they care about.
    if (!reservedMail && RESERVED_MAIL_DOMAIN.test(m[0])) continue;
    add('hard', 'email', mail, whole(m));
  }

  // 6. Addresses.
  for (const re of [STREET, /\b(?:Brgy\.?|Barangay)\s+[A-Z]\w+/g, /\b(?:Blk|Block)\.?\s*\d+[,\s]+Lot\s*\d+/gi]) {
    for (const m of text.matchAll(re)) add('hard', 'address', t0, whole(m));
  }

  // 7. Soft tier: person plus employer, school, or organization.
  for (const re of [AFF1, AFF2]) {
    for (const m of text.matchAll(re)) {
      if (!NAME_STOP.has(m[1].split(/\s+/)[0]) && !m[1].split(/\s+/).some((w) => ORG_WORD.has(w))) add('soft', 'name_with_affiliation', t0, whole(m));
    }
  }

  let injection: RawResult['injection'] = null;
  const inj = INJECTION.exec(text);
  if (inj) injection = { start: t0.S[inj.index], end: t0.E[inj.index + inj[0].length - 1] };

  return { findings, injection };
}
