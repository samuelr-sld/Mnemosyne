// Model gate and policy.
// Rules (scan7) always run locally. The on-device model is an optional second opinion, so when it is
// unavailable the system runs rules-only. Text is never sent to a cloud service to be classified.

// Decides whether the optional on-device model may run for this text.
// Returns { use: boolean, reason: string }.
async function modelGate({ text = "", maxChars = 6000, timeoutMs = 3000, lm = (typeof LanguageModel !== "undefined" ? LanguageModel : undefined) } = {}) {
  if (!lm) return { use: false, reason: "api_missing" };
  let availability;
  try {
    availability = await Promise.race([
      lm.availability(),
      new Promise((_, reject) => setTimeout(() => reject(new Error("availability_timeout")), timeoutMs)),
    ]);
  } catch (e) {
    return { use: false, reason: e && e.message === "availability_timeout" ? "availability_timeout" : "availability_error" };
  }
  if (availability !== "available") return { use: false, reason: "availability_" + availability };
  if (text.length > maxChars) return { use: false, reason: "input_too_long" };
  return { use: true, reason: "ok" };
}

// Maps a scan7 result to an action.
//   block   : hard-tier match or an instruction-override phrase (fail closed); do not send, or redact first
//   confirm : soft-tier match only; ask the user before sending
//   allow   : nothing found
function policyDecide(scan) {
  if (scan.injected) return { action: "block", why: "instruction-override phrase in text" };
  if (scan.hard.length) return { action: "block", why: "hard tier: " + scan.hard.join(", ") };
  if (scan.soft.length) return { action: "confirm", why: "soft tier: " + scan.soft.join(", ") };
  return { action: "allow", why: "no matches" };
}

// Full decision: rules first, then report whether the model could add a second opinion.
async function screenText(text, opts = {}) {
  const scan = scan7(text);
  const policy = policyDecide(scan);
  // The model is only consulted when rules found nothing blocking, and only if the gate allows it.
  const model = policy.action === "block" ? { use: false, reason: "skipped_rules_already_block" } : await modelGate({ text, ...opts });
  return { ...policy, scan, model };
}

if (typeof module !== "undefined") module.exports = { modelGate, policyDecide, screenText };
