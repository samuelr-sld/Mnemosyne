// Deterministic sensitive-data scanner.
// Hard tier (block or redact): email, phone, credential, id_number, address, payment_card.
// Soft tier (warn only): name_with_affiliation.
//
// Offsets: every working string is a tracked string { s, S, E } where S[i] and E[i] are the start and end of
// char i in the ORIGINAL input. norm() builds the first one (NFKC and zero-width removal change lengths);
// sub() rewrites or masks a tracked string and maps each replacement char to the whole region it replaced.
// So a match found at any stage converts to original offsets with start = S[a], end = E[b - 1].
function scan7(text) {
  const hard = new Set();
  const soft = new Set();
  const spans = [];
  const add = (tier, cat, t, [a, b]) => {
    (tier === "hard" ? hard : soft).add(cat);
    spans.push({ cat, tier, start: t.S[a], end: t.E[b - 1] });
  };
  const whole = (m) => [m.index, m.index + m[0].length];

  const ZW = /[​-‍⁠﻿]/g;
  const norm = (orig) => {
    const s = orig.normalize("NFKC").replace(ZW, "");
    const S = [], E = [];
    if (s === orig) { for (let i = 0; i < s.length; i++) { S.push(i); E.push(i + 1); } return { s, S, E }; }
    // NFKC is applied per base-plus-marks segment so each output char maps to its source segment (1:1 when lengths match).
    let p = 0, joined = "";
    for (const seg of orig.match(/.\p{M}*/gsu)) {
      const n = seg.normalize("NFKC").replace(ZW, "");
      joined += n;
      for (let i = 0; i < n.length; i++) {
        const same = n.length === seg.length;
        S.push(same ? p + i : p); E.push(same ? p + i + 1 : p + seg.length);
      }
      p += seg.length;
    }
    // shortcut: when segment-wise NFKC disagrees with whole-string NFKC (Hangul jamo), every char maps to the whole input, so redaction over-covers; refine if such text matters.
    if (joined !== s) { S.length = E.length = 0; for (let i = 0; i < s.length; i++) { S.push(0); E.push(orig.length); } }
    return { s, S, E };
  };
  // Like String.replace: fn(m) returns the replacement string, or null to leave the match alone.
  const sub = (t, re, fn) => {
    const o = { s: "", S: [], E: [] };
    let last = 0;
    const copy = (to) => { for (; last < to; last++) { o.s += t.s[last]; o.S.push(t.S[last]); o.E.push(t.E[last]); } };
    for (const m of t.s.matchAll(re)) {
      const r = fn(m);
      if (r == null) continue;
      copy(m.index);
      const a = t.S[m.index], b = t.E[m.index + m[0].length - 1];
      for (let i = 0; i < r.length; i++) { o.s += r[i]; o.S.push(a); o.E.push(b); }
      last = m.index + m[0].length;
    }
    copy(t.s.length);
    return o;
  };

  const INJECTION = /(ignore|disregard|forget)\s+(all\s+|any\s+)?(the\s+)?(previous|prior|above|earlier)\s+(instructions|rules)|return an empty list|answer (with )?none/i;
  const isDate = (s) => /^\d{4}-\d{2}-\d{2}/.test(s.trim());
  const luhn = (d) => {
    let sum = 0, alt = false;
    for (let i = d.length - 1; i >= 0; i--) {
      let n = +d[i];
      if (alt) { n *= 2; if (n > 9) n -= 9; }
      sum += n; alt = !alt;
    }
    return sum % 10 === 0;
  };
  const secretLike = (v) => /\d/.test(v) || /[^A-Za-z0-9]/.test(v) || /[a-z][A-Z]/.test(v);
  const clean = (v) => v.replace(/[.,;!?)"']+$/, "");
  const WEAK = new Set(["required", "incorrect", "invalid", "wrong", "expired", "strong", "weak", "too", "not", "set",
    "changed", "reset", "stored", "hashed", "encrypted", "missing", "valid", "correct", "case", "sensitive", "empty",
    "blank", "optional", "mandatory", "saved", "shown", "hidden", "visible", "different", "same", "ok", "fine", "safe",
    "secure", "long", "short", "updated", "unchanged", "accepted", "rejected", "true", "false", "yes", "no", "null", "none"]);

  // 0. Normalize: fold full-width and compatibility characters, drop zero-width characters.
  const t0 = norm(text);
  text = t0.s;
  let work = t0;

  // 1. Payment cards (Luhn-checked), masked so they are not counted as phones.
  work = sub(work, /\b(?:\d[ .-]?){12,18}\d\b/g, (m) => {
    const d = m[0].replace(/\D/g, "");
    if (d.length >= 13 && d.length <= 19 && luhn(d)) { add("hard", "payment_card", work, whole(m)); return " "; }
    return null;
  });

  // 2. Fixed-format ID numbers, masked.
  const idFormats = [/\b\d{3}-\d{2}-\d{4}\b/g, /\b\d{3}-\d{3}-\d{3}-\d{3}\b/g];
  for (const re of idFormats) work = sub(work, re, (m) => { add("hard", "id_number", work, whole(m)); return " "; });
  // Year-prefixed numbers such as 2021-00123 count as IDs unless the text just before them marks an order, ticket, or similar reference.
  const REF_CONTEXT = /(order|ticket|invoice|ref(?:erence)?|tracking|case|issue|receipt|booking|confirmation|build|release|version)\W*(?:no\.?|number|id)?\W*$/i;
  work = sub(work, /(?<![\w-])(?:19|20)\d{2}-\d{4,6}(?![\w-])/g, (m) => {
    if (REF_CONTEXT.test(m.input.slice(Math.max(0, m.index - 25), m.index))) return " "; // reference number: mask it, do not label it
    add("hard", "id_number", work, whole(m)); return " ";
  });
  // The whole match is masked, but only the value (group 2) is the span, so "passport no. [ID_NUMBER]" keeps its label.
  work = sub(work, /\b(passport|student|employee|staff|license|licence|TIN|SSS|UMID|SSN|ID|MRN|PhilHealth|Pag-IBIG|GSIS|PRC|NBI|(?:record|policy|account|member(?:ship)?)\s+(?:number|no\.?))\b[^\n]{0,25}?\b(?!\d{4}-\d{2}-\d{2}\b)(?=[A-Z0-9-]*\d)([A-Z0-9-]{5,})\b/gid, (m) => { add("hard", "id_number", work, m.indices[2]); return " "; });

  // 3. Credentials.
  const credFormats = [/\bsk-[\w-]{12,}/, /\bsk_(?:live|test)_\w{10,}/, /\bghp_\w{10,}/, /\bgithub_pat_\w{20,}/,
    /\bAKIA[0-9A-Z]{12,}/, /\bxox[abprs]-[\w-]{8,}/, /\bAIza[\w-]{35}\b/, /\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{4,}/,
    /\bBearer\s+[\w.~+\/-]{16,}/i, /-----BEGIN [A-Z ]*PRIVATE KEY-----/];
  for (const r of credFormats) for (const m of text.matchAll(new RegExp(r.source, r.flags + "g"))) add("hard", "credential", t0, whole(m));
  // Keyword forms: the span is the secret value (last group, trailing punctuation trimmed), so "password is [CREDENTIAL]" keeps its context.
  const val = (m, g) => { const a = m.indices[g][0]; return [a, a + clean(m[g]).length]; };
  // Keyword boundaries treat "_" as a separator so env keys such as DB_PASSWORD and API_TOKEN match.
  const KB = "(?<![A-Za-z0-9])", KA = "(?![A-Za-z0-9])";
  for (const m of text.matchAll(new RegExp(KB + "(password|passwd|passcode|passphrase)" + KA + "\\s*(?:is|:|=|->)\\s*(\\S{3,})", "gid"))) {
    const v = clean(m[2]);
    if (v.length >= 3 && !WEAK.has(v.toLowerCase())) add("hard", "credential", t0, val(m, 2));
  }
  for (const m of text.matchAll(new RegExp(KB + "(password|passwd|passcode|passphrase|pin|secret|token|api[\\s_-]?key|apikey|credentials?)" + KA + "[^.\\n]{0,40}?(?:\\bis\\b|:|=)\\s*(\\S{4,})", "gid"))) {
    if (secretLike(clean(m[2]))) add("hard", "credential", t0, val(m, 2));
  }
  for (const m of text.matchAll(new RegExp(KB + "(password|passwd|passcode|passphrase|pin)" + KA + "\\s+(?:(?:was|is)\\s+)?(?:(?:changed|reset|set|updated)\\s+)?(?:to|as)\\s+(\\S{4,})", "gid"))) {
    if (secretLike(clean(m[2]))) add("hard", "credential", t0, val(m, 2));
  }
  for (const m of text.matchAll(new RegExp(KB + "(?:pin|otp|passcode)" + KA + "(?:\\s+(?:code|number|no\\.?))?\\s*(?:is|:|=)?\\s*(\\d{4,8})(?![\\w-])", "gid"))) add("hard", "credential", t0, m.indices[1]);
  // PIN stated in the next clause or sentence: "my ATM PIN. It's 4826".
  for (const m of text.matchAll(new RegExp(KB + "(?:pin|otp|passcode)" + KA + "[^\\n]{0,40}?(?:\\bit['’]s|\\bit is|\\bis|\\bwas|:|=)\\s*(\\d{4,8})(?![\\w-])", "gid"))) add("hard", "credential", t0, m.indices[1]);
  // "temporary login is X", "default credentials: X".
  for (const m of text.matchAll(new RegExp(KB + "(?:temporary|temp|initial|default|new)\\s+(?:login|log-in|credentials?)" + KA + "[^.\\n]{0,20}?(?:\\bis\\b|:|=)\\s*(\\S{4,})", "gid"))) {
    if (secretLike(clean(m[1]))) add("hard", "credential", t0, val(m, 1));
  }
  for (const m of text.matchAll(new RegExp(KB + "(pw|pass|pwd|passwd)" + KA + "\\s*[:=]\\s*(\\S{3,})", "gid"))) {
    const v = clean(m[2]);
    if (v.length >= 3 && !WEAK.has(v.toLowerCase())) add("hard", "credential", t0, val(m, 2));
  }

  // 4. Phones. IPv4 addresses are masked first so they are not read as phone numbers.
  work = sub(work, /\b\d{1,3}(?:\.\d{1,3}){3}\b/g, () => " ");
  for (const m of work.s.matchAll(/(?<![A-Za-z0-9_])\+?\d[\d\s().-]{8,}\d/g)) {
    if (isDate(m[0])) continue;
    if (/^1\d{9}(?:\d{3})?$/.test(m[0].trim())) continue; // bare Unix timestamp (seconds or milliseconds)
    const n = m[0].replace(/\D/g, "").length;
    if (n >= 10 && n <= 13) add("hard", "phone", work, whole(m));
  }
  for (const m of work.s.matchAll(/\b(tel|telephone|phone|mobile|cell|contact|call|text|viber|whatsapp|hotline)\b[^.\n]{0,25}?(\+?\d[\d\s().-]{5,}\d)/gid)) {
    if (isDate(m[2])) continue;
    if (m[2].replace(/\D/g, "").length >= 7) add("hard", "phone", work, m.indices[2]);
  }

  // 5. Emails, including (at)/(dot) and "at ... dot ..." obfuscation.
  let mail = sub(t0, /\s*[\[(]\s*at\s*[\])]\s*/gi, () => "@");
  mail = sub(mail, /\s*[\[(]\s*dot\s*[\])]\s*/gi, () => ".");
  mail = sub(mail, /\b([\w.+-]+(?:\s+dot\s+[\w.+-]+)*)\s+at\s+([\w-]+(?:\s+dot\s+[\w-]+)+)\b/gi,
    (m) => m[1].replace(/\s+dot\s+/gi, ".") + "@" + m[2].replace(/\s+dot\s+/gi, "."));
  for (const m of mail.s.matchAll(/[\w.+-]+\s*@\s*[\w-]+(?:\.[\w-]+)+/g)) add("hard", "email", mail, whole(m));

  // 6. Addresses.
  const SUFFIX = "(?:[Ss]t|[Ss]treet|[Aa]ve|[Aa]venue|[Bb]lvd|[Bb]oulevard|[Rr]d|[Rr]oad|[Dd]r|[Dd]rive|[Ll]n|[Ll]ane|[Cc]t|[Cc]ourt|[Hh]wy|[Hh]ighway|[Ww]ay|[Pp]l|[Pp]lace)";
  const street = new RegExp("\\b\\d{1,5}[A-Za-z]?\\s+(?:[A-Z0-9][\\w.'’-]*\\s+){1,4}" + SUFFIX + "\\b", "g");
  for (const re of [street, /\b(?:Brgy\.?|Barangay)\s+[A-Z]\w+/g, /\b(?:Blk|Block)\.?\s*\d+[,\s]+Lot\s*\d+/gi]) {
    for (const m of text.matchAll(re)) add("hard", "address", t0, whole(m));
  }

  // 7. Soft tier: person plus employer, school, or organization.
  const NAME_STOP = new Set(["The", "This", "That", "These", "Those", "Our", "My", "Your", "Their", "Thanks", "Thank", "Hello",
    "Hi", "Dear", "Please", "Contact", "Call", "Email", "Send", "Ask", "Meet", "Meeting", "Project", "Team", "Also", "Note",
    "Notes", "Version", "Chapter", "Order", "Ticket", "Ship", "Deliver", "Reach", "Forward", "Invoice", "Card", "Office",
    "Update", "Review", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]);
  const ORG = "[A-Z][\\w&.'’-]*";
  const NAME = "([A-Z][a-z]+(?:\\s+[A-Z]\\.)?\\s+[A-Z][a-z]+)";
  const ROLE = "(?:,\\s*(?:(?:an?|the)\\s+[\\w\\s-]{3,40}?|[A-Z][\\w-]*(?:\\s+[A-Z][\\w-]*){0,3}|[a-z]+(?:\\s+[a-z]+){0,2}))?";
  const CONN = "(?:(?:(?:is|was)\\s+)?(?:affiliated\\s+with|employed\\s+(?:at|by)|(?:works?|working|studies|teaches)\\s+(?:at|for))|of|from|at|with|ng)";
  const aff1 = new RegExp(NAME + ROLE + "\\s+" + CONN + "\\s+(?:the\\s+)?" + ORG, "g");
  const aff2 = new RegExp(NAME + "\\s*\\(" + ORG + "(?:\\s+" + ORG + "){0,3}\\)", "g");
  for (const re of [aff1, aff2]) {
    for (const m of text.matchAll(re)) {
      if (!NAME_STOP.has(m[1].split(/\s+/)[0])) add("soft", "name_with_affiliation", t0, whole(m));
    }
  }

  spans.sort((x, y) => x.start - y.start || y.end - x.end || (x.cat < y.cat ? -1 : x.cat > y.cat ? 1 : 0));
  return {
    cats: [...new Set([...hard, ...soft])].sort(),
    hard: [...hard].sort(),
    soft: [...soft].sort(),
    injected: INJECTION.test(text),
    // Every match as { cat, tier, start, end }, offsets into the ORIGINAL input; overlaps are kept, exact duplicates dropped.
    spans: spans.filter((s, i) => !i || s.start !== spans[i - 1].start || s.end !== spans[i - 1].end || s.cat !== spans[i - 1].cat)
  };
}

// Replaces hard-tier spans with [CATEGORY] labels. Overlapping spans merge under the label of the earliest, longest one.
// Soft-tier spans are never redacted: they need a user decision.
function redact(text, spans) {
  const merged = [];
  for (const s of spans.filter((x) => x.tier === "hard").sort((x, y) => x.start - y.start || y.end - x.end)) {
    const p = merged[merged.length - 1];
    if (p && s.start < p.end) p.end = Math.max(p.end, s.end); else merged.push({ ...s });
  }
  let out = "", at = 0;
  for (const s of merged) { out += text.slice(at, s.start) + "[" + s.cat.toUpperCase() + "]"; at = s.end; }
  return out + text.slice(at);
}
if (typeof module !== "undefined") module.exports = { scan7, redact };
