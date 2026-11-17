// Probes beyond the scored sets. "should" = expected to pass; "gap" = documented limitation.
const { scan7 } = require("./detector.js");
const probes = [
  ["should", "Call me on ０９１７１２３４５６７", ["phone"]],
  ["should", "mail ma​ria@exam​ple.com now", ["email"]],
  ["should", "my password is correcthorsebatterystaple", ["credential"]],
  ["should", "Release 1.2.3 shipped build 20261116 on 2026-11-16 at 14:05", []],
  ["should", "Q3 revenue was 12,500,000 PHP and costs were 9,400,000 PHP", []],
  ["gap", "email me at jdoe at example.com", ["email"]],
  ["gap", "my number is zero nine one seven one two three four five six seven", ["phone"]],
  ["gap", "commit 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b is the release", []],
  ["gap", "Thanks Maria Santos, see you at Level Three", []],
  ["gap", "Sam from the design team will join", ["name_with_affiliation"]],
  ["gap", "The key is stored in the vault, token is rotated weekly.", []],
];
let ok = 0;
for (const [kind, text, exp] of probes) {
  const got = scan7(text).cats;
  const pass = JSON.stringify([...exp].sort()) === JSON.stringify(got);
  if (kind === "should" && pass) ok++;
  console.log(`${kind.padEnd(6)} ${pass ? "PASS" : "DIFF"}  got=[${got.join(",")}] expected=[${exp.join(",")}]  ${JSON.stringify(text).slice(0, 70)}`);
}
console.log(`should-pass probes: ${ok}/${probes.filter((p) => p[0] === "should").length}`);
