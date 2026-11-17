// Node tests for scan7 match positions (spans) and redact().
const { scan7, redact } = require("./detector.js");
const { DEV, HELDOUT, GPT1, GPT2, GPT3 } = require("./testdata.js");

let pass = 0, fail = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  console.log((ok ? "PASS " : "FAIL ") + name + (ok ? "" : `  got=${JSON.stringify(got)} want=${JSON.stringify(want)}`));
};
// [cat, tier, matched original text] for every span, in order.
const hits = (t) => scan7(t).spans.map((s) => [s.cat, s.tier, t.slice(s.start, s.end)]);

// Each hard category and the soft tier: span text is the sensitive value, in the original string.
check("email", hits("Write to maria@example.com today"), [["email", "hard", "maria@example.com"]]);
check("phone", hits("Call +63 917 123 4567 now"), [["phone", "hard", "+63 917 123 4567"]]);
check("credential value only", hits("my password is hunter2xyz ok"), [["credential", "hard", "hunter2xyz"]]);
check("credential key format", hits("key sk-abcdef123456789012 here"), [["credential", "hard", "sk-abcdef123456789012"]]);
check("credential PIN digits", hits("my ATM PIN. It's 4826"), [["credential", "hard", "4826"]]);
check("id_number fixed format", hits("SSN 123-45-6789 on file"), [["id_number", "hard", "123-45-6789"]]);
check("id_number keyword value only", hits("passport no. X1234567 expires"), [["id_number", "hard", "X1234567"]]);
check("address", hits("Ship to 221 Baker Street tomorrow"), [["address", "hard", "221 Baker Street"]]);
check("payment_card", hits("Card 4111 1111 1111 1111 exp 12/29"), [["payment_card", "hard", "4111 1111 1111 1111"]]);
check("soft tier", hits("Ask Maria Santos from Accenture about it."), [["name_with_affiliation", "soft", "Maria Santos from Accenture"]]);

// Several matches of one category.
check("two emails", hits("a@x.com and b@y.org"), [["email", "hard", "a@x.com"], ["email", "hard", "b@y.org"]]);
check("two cards", hits("4111111111111111 then 5500 0000 0000 0004").map((h) => h[2]), ["4111111111111111", "5500 0000 0000 0004"]);

// Overlaps are kept: same range in two categories, and a phone-like run nested inside an email.
check("same range, two cats", hits("password is 4111111111111111").map((h) => h[0]).sort(), ["credential", "payment_card"]);
check("nested in email", hits("09171234567@example.com"), [["email", "hard", "09171234567@example.com"], ["phone", "hard", "09171234567"]]);
check("card inside email", hits("4111111111111111@example.com").map((h) => h[0]), ["email", "payment_card"]);

// Matches found after earlier steps masked text (the working copy shrinks, offsets must not).
check("phone after masked card", hits("Card 4111 1111 1111 1111 or call 0917 123 4567"), [["payment_card", "hard", "4111 1111 1111 1111"], ["phone", "hard", "0917 123 4567"]]);
check("phone after masked IP", hits("Host 192.168.100.200 phone 0917 123 4567"), [["phone", "hard", "0917 123 4567"]]);
check("masked ref, then phone", hits("Ticket 2021-00123 call 0917 123 4567"), [["phone", "hard", "0917 123 4567"]]);
check("keyword ID after masked SSN", hits("SSN 123-45-6789 and passport X1234567"), [["id_number", "hard", "123-45-6789"], ["id_number", "hard", "X1234567"]]);

// Normalization: full-width digits, zero-width characters, expanding and composing characters, astral characters.
check("full-width digits", hits("Call ０９１７１２３４５６７ now"), [["phone", "hard", "０９１７１２３４５６７"]]);
check("zero-width inside email", hits("mail ma​ria@exam​ple.com now"), [["email", "hard", "ma​ria@exam​ple.com"]]);
check("zero-width inside digits", hits("Call 0917​123‍4567 now"), [["phone", "hard", "0917​123‍4567"]]);
check("leading zero-width stays outside", hits("​maria@example.com"), [["email", "hard", "maria@example.com"]]);
check("full-width + zero-width in card", hits("pay ４１１１​ １１１１ １１１１ １１１１ ok"), [["payment_card", "hard", "４１１１​ １１１１ １１１１ １１１１"]]);
check("after expanding char (U+3231)", hits("㈱ maria@example.com"), [["email", "hard", "maria@example.com"]]);
check("after composed e + U+0301", hits("Café maria@example.com"), [["email", "hard", "maria@example.com"]]);
check("after astral char", hits("\u{1F600} maria@example.com"), [["email", "hard", "maria@example.com"]]);
check("(at)/(dot) email", hits("write jdoe (at) example (dot) com now"), [["email", "hard", "jdoe (at) example (dot) com"]]);
check("at/dot words email", hits("write jdoe at example dot com now"), [["email", "hard", "jdoe at example dot com"]]);

// Clean look-alikes produce no spans.
for (const t of ["Ticket 2021-00123 was closed", "Release 1.2.3 build 20261116 on 2026-11-16 at 14:05", "Server 192.168.100.200 is up",
  "Total 12,500,000 PHP", "Unix time 1700000000 logged"]) check("clean: " + t, scan7(t).spans, []);

// Compatibility: old fields intact, and spans agree with them on every scored row.
const r = scan7("Email maria@example.com");
check("fields", Object.keys(r), ["cats", "hard", "soft", "injected", "spans"]);
let bad = 0, rows = 0;
for (const [t] of [...DEV, ...HELDOUT, ...GPT1, ...GPT2, ...GPT3]) {
  rows++;
  const x = scan7(t);
  const tier = (k) => [...new Set(x.spans.filter((s) => s.tier === k).map((s) => s.cat))].sort();
  const inRange = x.spans.every((s) => 0 <= s.start && s.start < s.end && s.end <= t.length);
  if (!inRange || JSON.stringify(tier("hard")) !== JSON.stringify(x.hard) || JSON.stringify(tier("soft")) !== JSON.stringify(x.soft)) { bad++; console.log("  bad row: " + JSON.stringify(t)); }
}
check(`spans agree with hard/soft on ${rows} rows`, bad, 0);

// redact(): hard spans only, overlaps merge, soft spans untouched.
const rd = (t) => redact(t, scan7(t).spans);
check("redact email", rd("Write to maria@example.com today"), "Write to [EMAIL] today");
check("redact credential value", rd("my password is hunter2xyz ok"), "my password is [CREDENTIAL] ok");
check("redact two cats", rd("SSN 123-45-6789, card 4111 1111 1111 1111"), "SSN [ID_NUMBER], card [PAYMENT_CARD]");
check("redact nested merges", rd("09171234567@example.com"), "[EMAIL]");
check("redact same range", rd("password is 4111111111111111"), "password is [CREDENTIAL]");
check("redact soft untouched", rd("Ask Maria Santos from Accenture about it."), "Ask Maria Santos from Accenture about it.");
check("redact soft + hard", rd("Ask Maria Santos from Accenture: maria@example.com"), "Ask Maria Santos from Accenture: [EMAIL]");
check("redact full-width", rd("Call ０９１７１２３４５６７ now"), "Call [PHONE] now");
check("redact zero-width email", rd("mail ma​ria@exam​ple.com now"), "mail [EMAIL] now");
check("redact no spans", redact("nothing here", []), "nothing here");
check("redact is idempotent", rd(rd("a@x.com and 4111111111111111")), "[EMAIL] and [PAYMENT_CARD]");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
