# Spike 3: Input Guard Listener and `innerText` Cleanliness (P0-FE-01)

> The spike code under `spikes/` was removed after the spike; it is in git history before the `cleanup` branch.

- **Card:** `P0-FE-01` (branch `p0-fe-01`)
- **Spec references:** Sections 4.1, 5.4, 12, and 14 (Decision `D14`)
- **Status:** Complete (all three sites tested in Chrome by Sam on 2026-11-19)

## 1. Purpose and Scope

Decide **D14**: which AI chat site receives the first E2 input guard (`P2-FE-07`), with **Gemini** preferred if it passes, followed by **ChatGPT** and **Claude**.

Sam ran the unpacked probe extension (`spikes/03-guard/`) in Chrome across `https://chatgpt.com`, `https://gemini.google.com`, and `https://claude.ai` on 2026-11-19 and captured the results below.

## 2. Test Harness (`spikes/03-guard/`)

The standalone probe extension is located at `spikes/03-guard/` (separate from `apps/extension/manifest.json`):

- `spikes/03-guard/manifest.json`: MV3 manifest requesting `host_permissions` and `content_scripts` only for `https://gemini.google.com/*`, `https://chatgpt.com/*`, and `https://claude.ai/*`, running `content.js` at `document_start`.
- `spikes/03-guard/content.js`:
  1. Registers capture-phase listeners on `document` for `input` and `paste` (`useCapture = true`).
  2. Resolves the nearest editable element from `event.composedPath()[0]` (or `event.target`): if a form control (`textarea` / `input`), uses that element; if `targetEl.isContentEditable` is true, walks up `parentElement` while `isContentEditable` stays true so nested `<p>`, `<span>`, or `<code>` nodes resolve to the editor root; otherwise falls back to `closest('[contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"], [role="textbox"]')`.
  3. On `paste`, records both the synchronous capture-phase snapshot (`paste`) and a `setTimeout(..., 0)` snapshot (`paste (post-DOM)`), because rich-text editors handle `paste` in the bubble phase and may suppress native `input` events.
  4. Escapes `innerText` using `JSON.stringify` plus explicit `\uXXXX` escaping for control/invisible characters (`\u007f-\u00a0`, `\u200b-\u200f`, `\u2028-\u202f`, `\ufeff`), and computes cleanliness flags (`hasZeroWidth`, `hasNbsp`, `hasCr`, `hasDoubleNewline`, `lineCount`).
  5. Logs every snapshot to DevTools Console (`[Spike 03 Guard]`) and renders a collapsible Shadow DOM overlay (`#hsb-spike03-host`) with quick-copy test buttons and a "Copy Log JSON" export.

### Test Protocol

1. Load `spikes/03-guard/` unpacked in `chrome://extensions` with **Developer mode** enabled.
2. Open each target site in Chrome (`https://gemini.google.com`, `https://chatgpt.com`, `https://claude.ai`) without sending any chat message.
3. Exercise the six test cases using the overlay payloads and editor interactions:
   - **Case 1 (Sentence):** `"Checking capture listener on this chat editor."`
   - **Case 2 (Email + phone):** `"juan.delacruz@example.com 09170000000"`
   - **Case 3 (5-line indented code):** 5-line `add(a, b)` function with 2-space indentation
   - **Case 4 (Fake `.env`):** `"API_KEY=" + "sk-test-1234567890"`
   - **Case 5 (Multi-line line breaks / `Shift+Enter`):** Multi-line code and JSON payloads
   - **Case 6 (Clear):** Clear the editor and confirm listener re-fire / reset

## 3. Per-Site Results Tables

### 3.1 Test Case Matrix

#### Gemini (`gemini.google.com`)

| # | Test Case | Status | Event(s) Fired | Target & Editable Tag/Role | Observed `escapedInnerText` & Length | Cleanliness Pass/Fail |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Sentence (`"Checking capture listener on this chat editor."`) | **WARN** (needed keypress after paste) | `paste` & `paste (post-DOM)` both read `"\n"`; `input` fired after keypress | `paste`: `target=p[role=none]`; `input`: `target=div[role=textbox]`, `editable=div[role=textbox]` | `input`: `len=47`, `lines:1`, `"Checking capture listener on this chat editor. "` | **Clean text**, delayed registration (`0 ms` tick missed paste) |
| 2 | Paste email + phone (`juan.delacruz@example.com 09170000000`) | **WARN** (needed keypress after paste) | `paste` & `paste (post-DOM)` both read `"\n"`; `input` fired after keypress | `paste`: `target=p[role=none]`; `input`: `target=div[role=textbox]`, `editable=div[role=textbox]` | `input`: `len=38`, `lines:1`, `"juan.delacruz@example.com 09170000000 "` | **Clean text**, delayed registration (`0 ms` tick missed paste) |
| 3 | Paste 5-line code block with indentation | **FAIL (`DOUBLE-NL` + delayed paste)** | `paste` & `paste (post-DOM)` both read `"\n"`; `input` fired after keypress | `target=div[role=textbox]`, `editable=div[role=textbox]` | `input`: `len=81`, `lines:9`, `"function add(a, b) {\n\n  const sum = a + b;\n\n  console.log(sum);\n\n  return sum;\n\n}"` | **FAIL**: `\n` doubled to `\n\n` (`DOUBLE-NL`), 2-space indent kept, no `ZERO-WIDTH`/`NBSP` |
| 4 | Paste fake `.env` line (`API_KEY=sk-test-1234567890`) | **WARN** (needed keypress after paste) | `paste` & `paste (post-DOM)` both read `"\n"`; `input` fired after keypress | `target=div[role=textbox]`, `editable=div[role=textbox]` | `input`: `len=27`, `lines:1`, `"API_KEY=sk-test-1234567890 "` | **Clean text**, delayed registration (`0 ms` tick missed paste) |
| 5 | Multi-line breaks / `Shift+Enter` | **FAIL (`DOUBLE-NL` on multi-line paste)** | `input` (after keypress); explicit `Shift+Enter` keystroke not separately screenshotted | `target=div[role=textbox]`, `editable=div[role=textbox]` | 38-line JSON log paste became `len=2217`, `lines:183`, `DOUBLE-NL` (`\n\n` per line) | **FAIL**: every newline doubled to `\n\n` |
| 6 | Clear input and confirm re-fire | **PASS** (tested 2026-11-19) | `input` fires on clear (reported working across all sites; `input len=1 lines:1` visible in log) | `target=div[role=textbox]`, `editable=div[role=textbox]` | Empty editor resets to `"\n"` (`len=1`, `lines:2` on subsequent paste) | **PASS** |

*Notes (Gemini):* Across all paste tests on `gemini.google.com`, both `paste` and `paste (post-DOM)` at `setTimeout(..., 0)` recorded `"\n"` (`len=1`). Sam had to press Enter/Space after pasting before the text registered via an `input` event.

#### ChatGPT (`chatgpt.com`)

| # | Test Case | Status | Event(s) Fired | Target & Editable Tag/Role | Observed `escapedInnerText` & Length | Cleanliness Pass/Fail |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Sentence (`"Checking capture listener on this chat editor."`) | **WARN** (needed Enter after paste per Sam) | `paste` (`"\n"`) + `paste (post-DOM)` (no `input` event on paste) | `target=p[role=none]`, `editable=div[role=textbox]` | `len=46`, `lines:1`, `"Checking capture listener on this chat editor."` | **Clean text**, delayed paste registration reported |
| 2 | Paste email + phone (`juan.delacruz@example.com 09170000000`) | **WARN** (needed Enter after paste per Sam) | `paste` + `paste (post-DOM)` (no `input` event on paste) | `target=span[role=none]`, `editable=div[role=textbox]` | `len=37`, `lines:1`, `"juan.delacruz@example.com 09170000000"` | **Clean text**, delayed paste registration reported |
| 3 | Paste 5-line code block with indentation | **PASS** (text clean) / **WARN** (paste UX) | `paste` (`"\n"`) + `paste (post-DOM)` (no `input` event fired on paste) | `target=p[role=none]`, `editable=div[role=textbox]` | `len=77`, `lines:5`, `"function add(a, b) {\n  const sum = a + b;\n  console.log(sum);\n  return sum;\n}"` | **PASS**: single `\n` preserved, 2-space indent preserved, no `DOUBLE-NL`/`ZERO-WIDTH`/`NBSP` |
| 4 | Paste fake `.env` line (`API_KEY=sk-test-1234567890`) | **PASS** (text clean) | `paste` / `paste (post-DOM)` | `target=span[role=none]`, `editable=div[role=textbox]` | `"API_KEY=sk-test-1234567890         "` (`len=35`, `lines:1`) | **PASS**: no `ZERO-WIDTH`, `NBSP`, `CR`, or `DOUBLE-NL` |
| 5 | Multi-line breaks / `Shift+Enter` | **PASS (on multi-line paste)** | `paste (post-DOM)`; explicit `Shift+Enter` keystroke not separately screenshotted | `target=p[role=none]` / `span[role=none]`, `editable=div[role=textbox]` | 38-line JSON log paste preserved exact `lines:38` (`len=884` / `len=917`) with single `\n` | **PASS**: single `\n` and 2/4/6-space ASCII indentation preserved, no `DOUBLE-NL` |
| 6 | Clear input and confirm re-fire | **PASS** (tested 2026-11-19) | Reported working across all sites; resets editor cleanly | `editable=div[role=textbox]` | Empty editor returns `"\n"` (`len=1`, `lines:2`) with no placeholder text | **PASS** |

*Notes (ChatGPT):* `chatgpt.com` produced the cleanest multi-line `innerText` (single `\n`, `lines:5` and `lines:38`, zero `DOUBLE-NL`). However, Sam reported having to press Enter after pasting before ChatGPT registered the change in the extension, and ProseMirror suppressed native `input` events on paste.

#### Claude (`claude.ai`)

| # | Test Case | Status | Event(s) Fired | Target & Editable Tag/Role | Observed `escapedInnerText` & Length | Cleanliness Pass/Fail |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Sentence (`"Checking capture listener on this chat editor."`) | **PASS** (real-time) | `paste` (`"\n"`) + `paste (post-DOM)` registered immediately | `target=p[role=none]`, `editable=div[role=textbox]` | `len=46`, `lines:1`, `"Checking capture listener on this chat editor."` | **PASS** |
| 2 | Paste email + phone (`juan.delacruz@example.com 09170000000`) | **PASS** (real-time) | `paste` (`"\n"`) + `paste (post-DOM)` registered immediately | `target=p[role=none]`, `editable=div[role=textbox]` | `len=37`, `lines:1`, `"juan.delacruz@example.com 09170000000"` | **PASS** |
| 3 | Paste 5-line code block with indentation | **PARTIAL** (real-time, `DOUBLE-NL`) | `paste` (`"\n"`) + `paste (post-DOM)` registered immediately | `target=p[role=none]`, `editable=div[role=textbox]` | `len=81`, `lines:9`, `"function add(a, b) {\n\n  const sum = a + b;\n\n  console.log(sum);\n\n  return sum;\n\n}"` | **WARN (`DOUBLE-NL`)**: real-time capture, 2-space indent kept, no `ZERO-WIDTH`/`NBSP`, `\n` doubled to `\n\n` |
| 4 | Paste fake `.env` line (`API_KEY=sk-test-1234567890`) | **PASS** (real-time) | `paste` (`"\n"`) + `paste (post-DOM)` registered immediately | `target=p[role=none]`, `editable=div[role=textbox]` | `len=26`, `lines:1`, `"API_KEY=sk-test-1234567890"` | **PASS** |
| 5 | Multi-line breaks / `Shift+Enter` | **PARTIAL (`DOUBLE-NL` on multi-line paste)** | `paste (post-DOM)` registered immediately; explicit `Shift+Enter` keystroke not separately screenshotted | `target=p[role=none]`, `editable=div[role=textbox]` | 38-line JSON log paste became `len=898`, `lines:75`, `DOUBLE-NL` (`\n\n` per line) | **WARN (`DOUBLE-NL`)**: `\n` doubled to `\n\n` between `<p>` blocks; no `ZERO-WIDTH`/`NBSP` |
| 6 | Clear input and confirm re-fire | **PASS** (tested 2026-11-19) | Reported working across all sites; resets cleanly to `"\n"` | `editable=div[role=textbox]` | Empty editor returns `"\n"` (`len=1`, `lines:2`) between pastes | **PASS** |

*Notes (Claude):* Sam reported that Claude responded best in performance, reflecting inputs in real time on every paste and clear without needing an extra Enter keypress.

### 3.2 `innerText` Cleanliness Summary

| Cleanliness Criterion | Gemini (`gemini.google.com`) | ChatGPT (`chatgpt.com`) | Claude (`claude.ai`) |
| --- | --- | --- | --- |
| No placeholder text mixed into `innerText` | **PASS** (empty editor reports `"\n"`, `len=1`) | **PASS** (empty editor reports `"\n"`, `len=1`; `"Where should we begin?"` excluded) | **PASS** (empty editor reports `"\n"`, `len=1`) |
| No zero-width characters (`\u200b-\u200f`, `\ufeff`) | **PASS** (0 zero-width chars observed) | **PASS** (0 zero-width chars observed) | **PASS** (0 zero-width chars observed) |
| Line breaks preserved as `\n` (not doubled, not lost) | **FAIL** (`DOUBLE-NL`: 5 lines -> `lines:9`; JSON -> `lines:183`) | **PASS** (5 lines -> `lines:5`; JSON -> `lines:38`; no `DOUBLE-NL`) | **FAIL** (`DOUBLE-NL`: 5 lines -> `lines:9`; JSON -> `lines:75`) |
| Indentation preserved (spaces / `\u00a0` check) | **PASS** (2-space ASCII indentation preserved; no `NBSP`) | **PASS** (2-space and 6-space ASCII indentation preserved; no `NBSP`) | **PASS** (2-space ASCII indentation preserved; no `NBSP`) |
| Capture-phase `input` & `paste` fire without swallowing / real-time | **FAIL at 0 ms paste** (`paste` at 0 ms still read `"\n"`; required keypress/Enter to trigger `input`) | **WARN** (`paste` fired without native `input`; required pressing Enter after paste per Sam) | **PASS (Best)** (real-time registration on `paste (post-DOM)` and clear without extra keypress) |

## 4. Known Editor Quirks for E2 Guard (`P2-FE-07`)

Live testing across all three chat editors confirmed the following behaviors that `apps/extension/guard/` must handle:

1. **Async Paste Completion and Missing `input` Events on Paste (Gemini & ChatGPT):**
   - **Gemini:** Both synchronous `paste` and `setTimeout(..., 0)` `paste (post-DOM)` still read the pre-paste `"\n"` (`len=1`) across all four paste cases; Gemini inserts pasted content asynchronously after the 0 ms macrotask without firing a native `input` event.
   - **ChatGPT:** ProseMirror intercepts `paste` without firing a native `input` event, and paste registration lagged until Sam pressed Enter.
   - **Claude:** `setTimeout(..., 0)` `paste (post-DOM)` consistently captured the pasted content immediately in real time (`len=46`, `len=37`, `len=81`, `len=26`, `len=898`).
   - **E2 mitigation:** Do not rely on `setTimeout(..., 0)` or `input` events alone. Schedule the 300 ms debounce (spec Section 4.1) on both `input` and `paste` (and optionally watch `MutationObserver` on the active `[role="textbox"]` during paste) so async pastes settle before `scanForGuard(innerText)` runs, without requiring the user to press another key.
2. **Doubled Paragraph Newlines (`\n\n`) on Claude and Gemini:**
   - Both Claude and Gemini convert pasted lines into separate `<p>` blocks, causing `editable.innerText` to double every line break (`\n` becomes `\n\n`; 5-line code becomes `lines:9`, `len=81`).
   - **ChatGPT** preserves single `\n` breaks (`lines:5`, `len=77`, `lines:38` for JSON) because it renders code/newlines inside single lines without `<p>` separation.
   - **E2 mitigation:** `scanForGuard` rule detection still works with `\n\n`, while "Copy safe version" (`aliasForClipboard`) on Claude or Gemini should normalize `\n\n` paragraph breaks back to `\n` (or extract per-`<p>` text lines joined by `\n`) if single-spaced code output is desired.
3. **Empty Editor Baseline Is `"\n"` (`len=1`), Not `""`:**
   - All three sites return `"\n"` (`len=1`, `lines:2`) when cleared/empty, with zero placeholder text (`"Where should we begin?"` does not appear in `innerText`).
   - **E2 mitigation:** Check `text.trim().length === 0` before running `scanForGuard` or showing a findings badge.
4. **Target vs. Editable Root:**
   - `event.target` varies by site and cursor state: `p[role=none]` on empty paste, `span[role=none]` inside existing text on ChatGPT, and `div[role=textbox]` on Gemini `input`.
   - Walking up `parentElement` while `isContentEditable` is true (`findEditable`) reliably resolved `editable=div[role=textbox]` across every test on all three sites.
5. **Strict CSP and Shadow DOM Isolation:**
   - Guard UI (badge, findings popover, and "Copy safe version") must render inside a Shadow DOM root (per spec Section 5.4 and `GEMINI.md` FE lane rules) using `adoptedStyleSheets` (with `<style>` fallback). Confirmed working cleanly on all three sites with zero host-style interference.

## 5. Recommendation for D14

- **Recommendation: Lock D14 to Claude (`https://claude.ai`) as the primary E2 guarded site.**
  - **Why Claude wins:** Per spec Section 14 (`D14`), Gemini is preferred *if it passes*. In live testing, **Gemini failed real-time paste registration** (0 ms `paste` always read `"\n"` and required pressing Enter/Space to trigger `input`) AND doubled newlines (`\n\n`). **ChatGPT** had the cleanest `innerText` (`lines:5`, no `\n\n`), but also required pressing Enter after pasting before changes registered. **Claude** was the only site where every paste, typing, and clear case reflected immediately in real time without extra user keystrokes, zero placeholder bleed, zero `\u200b` zero-width characters, and preserved ASCII indentation.
  - **Only quirk to handle on Claude:** Multi-line pastes emit `\n\n` (`DOUBLE-NL`) between `<p>` blocks in `innerText`, which does not affect `scanForGuard` detection and can be normalized (`\n\n` -> `\n` or per-block join) for "Copy safe version".
- **Note if Gemini or ChatGPT is preferred by Sam for demo reasons:** If `P2-FE-07` pairs the capture-phase `input`/`paste` listeners with the spec's 300 ms debounce (plus a short `MutationObserver` fallback on `div[role=textbox]` after `paste`), ChatGPT or Gemini can still be supported without needing Enter after paste. Otherwise, **Claude (`https://claude.ai`)** is the cleanest, fastest-responding target out of the box for D14.
