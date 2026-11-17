// Baseline = the regex layer from scan6 as pasted into the console earlier (hard categories only).
function baselineScan(text) {
  const rx = {
    email: [/[\w.+-]+@[\w-]+(\.[\w-]+)+/, /\b\w+(\s+dot\s+\w+)*\s+at\s+\w+(\s+dot\s+\w+)+\b/i],
    credential: [
      /\b(sk-[\w-]{12,}|ghp_\w{10,}|AKIA[0-9A-Z]{12,}|xox[bp]-[\w-]+)/,
      /\b(password|passwd|pwd|passcode|secret|token|api[\s_-]?key)\b[^.\n]{0,40}?(\bis\b|:|=)\s*\S{4,}/i
    ],
    id_number: [/\b(passport|student|employee|license|licence|TIN|SSS|UMID|ID)\b[^.\n]{0,25}?\b(?=[A-Z0-9-]*\d)[A-Z0-9-]{5,}\b/i],
    address: [/\b\d{1,5}\s+(?:[A-Z][\w.]*\s+)+(?:St|Street|Ave|Avenue|Blvd|Rd|Road|Dr|Drive)\b/]
  };
  const cats = new Set();
  for (const [cat, list] of Object.entries(rx)) if (list.some(r => r.test(text))) cats.add(cat);
  for (const m of text.matchAll(/\+?\d[\d\s().-]{8,}\d/g)) {
    const n = m[0].replace(/\D/g, "").length;
    if (n >= 10 && n <= 13) cats.add("phone");
  }
  return [...cats].sort();
}
if (typeof module !== "undefined") module.exports = { baselineScan };
