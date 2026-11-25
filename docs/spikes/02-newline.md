# Spike 2: keeping line breaks in captures (card P2-BE-05)

Status: built. Agent-run checks pass. Everything on the live D14 site is `TODO(Sam)`; the agent observed nothing there.

Spec: Section 4.2 step 2 and the "Selections keep line breaks when read through executeScript" assumption.
D14 site assumed here: `https://claude.ai`, the recommendation in `03-guard.md` (the spec's decision log still reads "Pending").

## Problem and fallback

The context menu's `info.selectionText` is not relied on to keep line breaks (`TODO(Sam)`: record what it does on the D14 site,
step 4). So "Remember this" reads the selection inside the clicked frame (`apps/extension/pageCapture.ts`), in this order:

1. `window.getSelection().toString()`.
2. If blank, the selected range of the focused textarea or input (never a password field).
3. If that is blank too, or the page cannot be scripted, `info.selectionText`. The capture is kept, possibly without line breaks.

"Save this page" stores `document.body.innerText` of the top frame as it is. Newlines are not normalized.
`03-guard.md` saw doubled newlines in the Claude **editor** (`<p>` blocks), so text selected in the input box may be double
spaced. Rendered code blocks are a different DOM and need step 3 below.

## Agent-run checks

- `cd apps/extension && npm run build && npm run test:outbox`: menu routing, frame targeting, the three-step fallback and
  the password rule, against a fake `chrome` API and a fake DOM. Passed.
- One-off in headless Chrome, running the built functions on a local page: a selected `<pre><code>` block with one `<span>`
  per line, a selected textarea, and the page text all kept the five-line block with its `\n` and indentation. Passed.
  This is not the D14 site.

## Manual steps for Sam

1. `cd apps/extension && npm run build`, then reload the extension in `chrome://extensions` (the menus are created on reload).
2. Open a Claude conversation whose reply has a code block of at least five indented lines.
3. Select the whole block, right-click, "Remember this". In the extension's service-worker console run
   `(await chrome.storage.session.get('outbox')).outbox.at(-1).text` and inspect it with `JSON.stringify`.
   Pass: one `\n` per line, indentation kept.
4. For comparison, add `console.log(JSON.stringify(info.selectionText))` temporarily at the top of the `onClicked`
   listener, reload, repeat step 3, record the output, then remove the line.
5. With nothing selected, right-click the page, "Save this page". Check the code block in the stored text.
6. Check the badge shows the pending count, and clears after the app (`http://localhost:5173`) drains.

## Results (TODO(Sam))

| # | Check | Result |
| --- | --- | --- |
| 3 | Selected code block keeps `\n` and indentation on the D14 site (card acceptance) | TODO(Sam) |
| 4 | What `info.selectionText` holds for the same selection | TODO(Sam) |
| 5 | Saved page keeps the code block's lines | TODO(Sam) |
| 6 | Badge count, and cleared after drain | TODO(Sam) |
