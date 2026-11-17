const out = document.getElementById("out");
const show = (obj) => { out.textContent = typeof obj === "string" ? obj : JSON.stringify(obj, null, 2); };

async function refreshAvailability() {
  const el = document.getElementById("avail");
  try {
    el.textContent = typeof LanguageModel === "undefined"
      ? "LanguageModel is not defined in the popup"
      : "popup availability: " + (await LanguageModel.availability());
  } catch (e) {
    el.textContent = "popup availability error: " + e;
  }
}

document.getElementById("scan").addEventListener("click", async () => {
  const text = document.getElementById("text").value;
  const t0 = performance.now();
  const result = await screenText(text);
  show({ ...result, totalMs: Math.round(performance.now() - t0) });
});

document.getElementById("probe").addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "probe" }, (res) => {
    show(chrome.runtime.lastError ? { error: chrome.runtime.lastError.message } : { context: "service worker", ...res });
  });
});

document.getElementById("time").addEventListener("click", async () => {
  try {
    if (typeof LanguageModel === "undefined") return show("LanguageModel is not defined in the popup");
    const availability = await LanguageModel.availability();
    if (availability !== "available") return show({ skipped: "availability is " + availability });
    const t0 = performance.now();
    const session = await LanguageModel.create();
    const createMs = performance.now() - t0;
    const t1 = performance.now();
    await session.prompt("Reply with the single word OK.");
    const promptMs = performance.now() - t1;
    session.destroy();
    show({ context: "popup", createMs: Math.round(createMs), shortPromptMs: Math.round(promptMs) });
  } catch (e) {
    show({ error: String(e) });
  }
});

refreshAvailability();
