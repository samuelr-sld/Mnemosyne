<p align="center">
  <img src="apps/web/public/brand/mnemosyne-logo.png" alt="Mnemosyne logo" width="120">
</p>

<h1 align="center">Mnemosyne</h1>

<p align="center"><b>A private second brain with a privacy firewall for AI chats.</b></p>

<p align="center">
  <a href="https://mnemosyne-zeta.vercel.app"><b>Open the live app → mnemosyne-zeta.vercel.app</b></a><br>
  Chrome desktop recommended. Gemini Nano is optional.
</p>

Mnemosyne stores your notes, code, files and links on your device and lets you chat with them. A local Shield scrubs
secrets and personal data on your device before anything can reach the cloud. Answers come from the cloud by default
(Firebase AI Logic) and fall back to on-device Gemini Nano automatically when you are offline or the cloud call fails.

## Why it matters

People paste API keys, customer names and internal notes into AI chats every day, and a "second brain" makes that worse
by collecting all of it in one place. Mnemosyne keeps the useful part, asking an AI about everything you have saved,
without handing the raw data to a cloud model:

- Approve once, at save: keys and tokens are always hidden; names, phone numbers, emails and addresses are asked once,
  with Hide as the default. After that, questions go to the cloud with no extra prompts.
- Only scrubbed text leaves the device. Placeholders like `[PERSON_1]` come back restored on your device.
- Works offline (on-device Nano) and without Nano (rules-only protection), so there is no dead end on any Chrome.

## Firebase AI Logic in the code

Every model call, on the device and in the cloud, goes through the `firebase/ai` SDK (hybrid inference):

- `apps/web/src/ai/firebase.ts`: `getAI(app, { backend: new GoogleAIBackend() })` and App Check.
- `apps/web/src/ai/hybridRouter.ts`: `getGenerativeModel(...)` with `InferenceMode.ONLY_ON_DEVICE` (Gemini Nano: Shield
  pass, titles and summaries, offline Ask) and `InferenceMode.ONLY_IN_CLOUD` (Ask by default, Synthesize), then
  `generateContent(...)`.
- `apps/web/src/ai/remoteConfig.ts`: the cloud model name and chat limits from Firebase Remote Config.

## What it does

- **Capture** (the **+** button): paste a note or code, drop a PDF or text file (`.md`, `.env`, `.json`, `.ts`, ...), or
  save a link. Files are parsed locally and links are never fetched. Each memory gets a title, summary and tags.
- **Shield, at save**: deterministic rules hide secrets, keys, tokens, IDs, cards and IPs automatically (hard tier).
  Names, phone numbers, emails and addresses (soft tier, found by rules and on-device Nano) are shown once in a small
  "Hide these before saving?" card, each set to Hide. Your choices are stored with the note.
- **Ask**: a chat over your memories. Cloud first, with automatic on-device fallback. "Summarize all my notes" and
  "my recent notes" work across the whole Brain. Each reply shows its time, where it ran and how long it took
  ("7:21 PM · Cloud · 2.3 s"), a **Show trace** link and the cited note titles. The model knows the current local time.
- **Trace**: Query → Retrieve → Shield → Model → Answer, with the redaction count and the exact text that was sent.
- **Brain**: a map of related memories (topic colors, source icons, privacy badges, a "?" legend and a note card on
  click) and a list view to browse, filter and review each memory.
- **Inbox**: captures from the extension save straight to the Brain when they are safe. Only captures that need a
  privacy decision wait here; the sidebar and the Ask page show a count.
- **Synthesize and Safe Copy**: combine selected memories through the Egress Gate, or copy a sanitized version.
- **Companion extension**: a Grammarly-style guard on ChatGPT, Claude, Gemini, Gmail and GitHub that underlines secrets
  and contacts as you type, offers Redact per item and "Copy safe version", and never sends anything itself. It can
  also save a selection or page into Mnemosyne.

## How to use it

### Web app

1. Open **https://mnemosyne-zeta.vercel.app** in Chrome on a desktop. No account is needed; everything is stored in
   this browser. If an **Enable private AI** button shows under the prompt box, click it once to download Gemini Nano
   (optional, enables offline answers and name detection).
2. **Save something**: click **+** next to the prompt box and pick **Paste note or code**, **Upload PDF or text file**
   or **Save a link**. Press **Ctrl+Enter** or the capture button.
3. **Answer the privacy question** if one appears: "Hide these before saving?" lists names, phone numbers, emails and
   addresses, each set to **Hide**. Tap a chip to switch it to Keep, then **Save**. Keys and tokens are hidden
   automatically.
4. **Ask**: type a question in the prompt box, for example "What did I save about MQTT?" or "Summarize all my notes",
   and press **Enter**. Under each reply: the time, where it ran and how long it took, **Show trace** to see the exact
   scrubbed text that was sent, and **Source details** with the notes it used.
5. **Explore the Brain** (sidebar): **Map** shows related memories; click a node for its card (Open note, Ask about it),
   hover **?** for the legend, use the toolbar icons to select, refresh or fit. **List** lets you browse, filter,
   review privacy and regenerate summaries.
6. **Inbox** (sidebar) shows only extension captures that need a privacy decision. A count badge appears when there
   are any.
7. **Recents** in the sidebar reopens past chats; **+ New chat** starts a fresh one. **Settings** has light/dark mode,
   the Nano status and how the app was tested.

### Chrome extension

1. Install it (see [Companion extension](#companion-extension) below) and pin **Mnemosyne** in the Chrome toolbar.
2. **Guard**: open ChatGPT, Claude, Gemini, Gmail or GitHub and type as usual. Secrets and contacts are underlined and
   a **Shield: N findings** badge appears at the bottom right.
3. Hover an underlined item to see what it is and its placeholder, then click **Redact** or **Ignore**. Click the
   badge for the **Privacy Check** panel: redact items one by one or use **Copy safe version** and paste that instead.
   The extension never sends or blocks anything itself.
4. **Save to your Brain**: select text, right-click and choose **Remember this**, or right-click anywhere on a page and
   choose **Save this page**. Safe captures go straight into your Brain the next time the app is open; captures with
   names or numbers wait in the app's **Inbox** for one Hide/Keep decision.
5. Click the toolbar icon to turn the guard on or off for the current site.

## How privacy is kept

- Memories are stored in IndexedDB in this browser only. There is no account, no sync and no encryption at rest.
- Only a sanitized copy can be sent. Every cloud request is re-scanned on the device and logged, and anything you were
  never asked about is hidden. Flagged memories (possible prompt injection) still need your explicit OK.
- Cloud calls are protected by Firebase App Check (reCAPTCHA Enterprise).
- The embedding model (MiniLM) and its runtime are served by the app and cached for offline use. Their hashes are
  pinned at build time.

## Shield evaluation

200 synthetic prompts (120 with planted items, 80 clean). Only the first-contact column is held out. Every "in-sample"
number was measured after tuning on the same data. Full details: `eval/results/summary.md`.

| Metric | rules only, first contact (held out) | rules only, in-sample | rules + Nano, in-sample |
| --- | --- | --- | --- |
| Secret recall | 91.01% | 100.00% | 100.00% |
| Blocking false-positive rate | 38.75% | 2.50% | 2.50% |
| Suggestion false-positive rate (user reviews) | none | none | 46.25% |

## Setup

Needs Node 24 and pnpm 12.21.0. Run these from the repo root, in order:

1. `pnpm install`
2. `pnpm fetch:model` downloads the MiniLM weights, copies the ONNX WASM runtime into `apps/web/public/` and checks both
   against pinned hashes. Run it after `pnpm install` and before the first dev or build run: the build fails without
   these files.
3. Copy `.env.example` to `apps/web/.env.local` and fill in your Firebase values. Also set the companion extension's ID
   there, or the Inbox drain silently does nothing:

   ```
   VITE_EXTENSION_ID=hobeaekohanfaoelehgjplnkglpodlbm
   ```

4. `pnpm --filter @hybrid/web dev` for local development, or `pnpm --filter @hybrid/web build` then
   `pnpm --filter @hybrid/web preview`.

`VITE_USE_MOCKS=true` runs the UI against mock services.

### Gemini Nano

The app works without Nano (rules-only protection). For full protection and on-device answers, use a Chrome version with
the Prompt API. When the model still needs a download, an "Enable private AI" button appears under the prompt box.

### Remote Config (optional)

The cloud model and the chat limits can be changed in the Firebase console without a deploy. See
`docs/remote-config.md`. The defaults are used when nothing is published.

## Companion extension

1. Build it: `cd apps/extension`, then `npm run build` (after `pnpm install`).
2. In Chrome, open `chrome://extensions`, turn on Developer mode, click **Load unpacked** and pick `apps/extension` (the
   folder with `manifest.json`, not `dist`).
3. After a rebuild, reload the extension on that page.

## Tests

| Command | What it runs |
| --- | --- |
| `pnpm typecheck` | TypeScript across the workspace |
| `pnpm lint` | ESLint |
| `pnpm test` | Unit tests (Vitest) |
| `pnpm test:browser` | Browser tests in Chromium (Playwright), after `pnpm fetch:model` |
| `pnpm --filter extension test:outbox` | Extension outbox, builds first |
| `pnpm eval:shield`, `pnpm eval:summary` | Shield evaluation and its summary |

CI runs typecheck, lint, unit and browser tests on every push and pull request.

## Deploy (Vercel)

The app is at https://mnemosyne-zeta.vercel.app (not `mnemosyne.vercel.app`, which is an unrelated project).

`vercel.json` sets the install command, build command (`pnpm fetch:model && pnpm --filter @hybrid/web build`), output
directory (`apps/web/dist`), SPA rewrite and cache headers. See `docs/decisions/001-hosting-vercel.md`.

1. Import the repository in Vercel. Leave **Root Directory** at the repository root.
2. Settings > Build and Deployment > Node.js Version: **24.x**.
3. Settings > Environment Variables, **Production** scope only: `ENABLE_EXPERIMENTAL_COREPACK=1` (so Vercel uses pnpm
   12.21.0), the six `VITE_FIREBASE_*` values, `VITE_RECAPTCHA_SITE_KEY` and `VITE_EXTENSION_ID`. Add
   `ENABLE_EXPERIMENTAL_COREPACK=1` to Preview too, so previews build with the same pnpm. **Never set
   `VITE_APPCHECK_DEBUG_TOKEN` in Vercel.** Leave `VITE_USE_MOCKS` unset.
4. Add `mnemosyne-zeta.vercel.app` to the reCAPTCHA Enterprise key. The extension already allows this origin. If you
   deploy your own copy, use your own domain there, in `externally_connectable` in `apps/extension/manifest.json` and in
   `ALLOWED_ORIGINS` in `apps/extension/serviceWorker.ts`. Only add a domain your Vercel project owns.
5. Only the production domain is the app. Preview deployment URLs have no Firebase settings and the extension refuses
   them.

After a deploy, a browser that already had the app open runs the cached version until the next reload.

## Known limits

- Nano does not catch every name. A missed name stays in the sanitized copy and can appear in a generated title or
  summary. See `docs/known-limits.md`.
- About half of the clean evaluation prompts get at least one Nano suggestion to review (46.25%, in-sample).
- The first Nano request after Chrome starts can take several seconds; the app warms Nano up at start.
- Memories saved before a fix keep their old titles and tags until you run Regenerate summaries (Brain, List view).
- Without on-device Nano (Safari, iPad, Firefox), rules still hide keys, phones and emails, but names and addresses are
  not detected.

## Repository layout

```
apps/web/            the app (React, Vite, Dexie, Workbox)
  src/features/      Capture, Vault (Brain list), Inbox, Ask, Synthesize, Trace, Constellation (Brain map)
  src/services/      service implementations behind the contracts
  src/memory/        storage, ingest pipeline, Nano pass, embeddings, retrieval
  src/ai/            Firebase AI Logic, App Check and Remote Config
  src/mocks/         mock services for VITE_USE_MOCKS
apps/extension/      MV3 companion extension (E1 page save, E2 claude.ai guard)
packages/contracts/  shared types and service interfaces
packages/shield/     rules detector, redaction, re-hydration
eval/                Shield evaluation runner and results
pii/                 the original spike detector, kept as the reference for a parity test
tools/               model download and hash checks, lint rule
docs/                spec, roadmap, contract changes, decisions, spike notes, known limits
```

## Contributing and security

See `CONTRIBUTING.md`. Please report security issues privately as described in `SECURITY.md`.

## License

Apache License 2.0. See `LICENSE`.
