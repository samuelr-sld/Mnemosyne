// Service worker probe: reports whether the Prompt API exists in this context and what availability() returns.
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === "probe") {
    (async () => {
      const result = { hasLanguageModel: typeof LanguageModel !== "undefined" };
      try {
        if (result.hasLanguageModel) result.availability = await LanguageModel.availability();
      } catch (e) {
        result.error = String(e);
      }
      sendResponse(result);
    })();
    return true; // keep the message channel open for the async response
  }
});
