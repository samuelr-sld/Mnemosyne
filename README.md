# Mnemosyne: a local privacy firewall and second brain

Mnemosyne stores your notes, files and links on your device and lets you ask questions about them. A local Shield
removes secrets and personal data before anything is stored for the cloud, and nothing leaves the device unless you
approve the exact text in the Egress Gate. Questions are answered on the device by Gemini Nano when it can, and in the
cloud (Firebase AI Logic) when you ask for it.

Live app: https://mnemosyne-zeta.vercel.app (Chrome desktop; Gemini Nano is optional).

## Why it matters

People paste API keys, customer names and internal notes into AI chats every day, and a "second brain" makes that worse
by collecting all of it in one place. Mnemosyne keeps the useful part, asking an AI about everything you have saved,
without handing the raw data to a cloud model:

- Private by default: memories stay in the browser, and on-device Gemini Nano answers most questions with no network.
- Cloud quality when you choose it: one click sends a scrubbed copy to a cloud model, and you see and approve the exact
  text first. Names come back restored on your device.
- Works offline, and works without Nano (rules-only protection), so there is no dead end on any Chrome.

## Firebase AI Logic in the code

Every model call, on the device and in the cloud, goes through the `firebase/ai` SDK (hybrid inference):

- `apps/web/src/ai/firebase.ts`: `getAI(app, { backend: new GoogleAIBackend() })` and App Check.
- `apps/web/src/ai/hybridRouter.ts`: `getGenerativeModel(...)` with `InferenceMode.ONLY_ON_DEVICE` (Gemini Nano: Shield
  pass, titles and summaries, on-device Ask) and `InferenceMode.ONLY_IN_CLOUD` (Ask "Improve with cloud", Synthesize),
  then `generateContent(...)`.
- `apps/web/src/ai/remoteConfig.ts`: the cloud model name and chat limits from Firebase Remote Config.

## What it does

- **Capture**: paste a note or code, drop a PDF or text file (`.md`, `.env`, `.json`, `.ts`, ...), or save a link. Files
  are parsed locally and links are never fetched.
- **Shield**: deterministic rules redact secrets, keys, contacts, IDs, cards and IPs (hard tier). Gemini Nano, on the
  device, suggests names and other soft items for you to accept or dismiss (soft tier). Each memory keeps the raw text
  on the device and a sanitized copy that is the only thing eligible for the cloud.
- **Vault**: compare raw and sanitized text, review suggestions, and regenerate titles, tags and summaries.
- **Ask**: a chat over your memories with cited chunks. It runs on the device by default, offline too. "Improve with
  cloud" sends a scrubbed request through the Egress Gate, and names come back restored on the device. Chats are saved
  locally; the model reads the most recent turns.
- **Egress Gate**: shows the exact outbound payload, lets you edit or redact it, and logs every approved send.
- **Synthesize and Safe Copy**: combine several memories through the gate, or copy a sanitized version.
- **Trace**: shows for every answer whether it ran on the device or in the cloud, and what was redacted.
- **Constellation**: a graph of related memories, labelled with sanitized titles only.
- **Companion extension**: "Save this page" into an inbox that the app drains (E1), and a guard on claude.ai that flags
  secrets in the prompt box and copies a safe version (E2). It never edits or blocks the site's input.

## How privacy is kept

- Memories are stored in IndexedDB in this browser only. There is no account, no sync and no encryption at rest.
- Only a sanitized copy can be sent, only through the Egress Gate, and only after you approve it.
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
the Prompt API. When the model still needs a download, the header shows an "Enable on-device AI" button.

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
- Memories saved before a fix keep their old titles and tags until you run Regenerate in Vault.

## Repository layout

```
apps/web/            the app (React, Vite, Dexie, Workbox)
  src/features/      Capture, Vault, Inbox, Ask, Synthesize, Trace, Constellation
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
