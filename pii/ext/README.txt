PII Spike extension

1. Unzip this folder.
2. Open chrome://extensions, turn on Developer mode, click "Load unpacked", and choose the unzipped folder.
3. Click the extension's toolbar icon (pin it from the puzzle-piece menu if needed).

Buttons:
- Screen text: runs the scanner and the model gate on the pasted text.
- Probe service worker: checks whether LanguageModel exists in the background service worker and what availability() returns there.
- Time model (popup): times LanguageModel.create() and one short prompt from the popup. Runs only when availability is "available".

The top line shows availability() as seen from the popup. Record all three results.
