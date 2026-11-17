# GEMINI.md

Guidance for Gemini CLI in this repository. Keep this file in sync with `CLAUDE.md`; only the
"Gemini CLI notes" section differs. The sources of truth are
"Hybrid AI Second Brain: Architecture Specification v2" (finalized 2026-11-16) for design decisions and
"Implementation Roadmap v3.3 and Agent Task Delegation" (2026-11-17,
`docs/Hybrid AI Second Brain Implementation Roadmap v3.3 and Agent Task Delegation.pdf`) for repo layout,
guardrails G1-G8, lanes, task cards and schedule. Where the two differ, the newer roadmap wins and this
file already reflects it. For any other disagreement between code and either document, stop and ask; do
not silently pick one.

## READ FIRST: v3.3 overrides (supersede anything below that conflicts)

Spec v2 is retired. Sources of truth are now `docs/spec-v3.2.txt` (design) and `docs/roadmap-v3.3.txt` (order of work, guardrails G1 to G8, task cards, checkpoints). If the two conflict, stop and ask; do not pick one. Everything below this block keeps applying (the four working principles, invariants, secrets rules, platform constraints, Gemini CLI notes) except where this table says otherwise.

| Topic | Old text below | Now |
| --- | --- | --- |
| Repo layout | single `src/` tree | pnpm monorepo: `packages/shield`, `packages/contracts`, `apps/web`, `apps/extension`, `eval/` |
| Package manager | npm | pnpm |
| Protection level | `regex_only`, "Reduced protection" badge | `rules_only`, "Rules only" badge |
| Nano pass | detects names, addresses and more | add-only: may add detections, never remove a rules detection |
| Branded type | produced inside `src/ai/shield/` | declared once in `packages/contracts`; minted only by `mintSanitized()` in `packages/shield`; UI code never creates sanitized text |
| Egress gate | `egressGate.ts` | `EgressService` (G6) plus the Egress Gate modal in the UI |
| MVP scope | 8 features incl. Config scanner and Rotate-key | Capture, Extension inbox, Shield, Ask (Nano-first, "Improve with cloud"), Synthesize, Safe Copy, Trace, Constellation (timeboxed). Config scanner and Rotate-key are cut to the roadmap. Extension: E1 MVP, E2 target, E3 stretch |
| URL capture | none | links saved as URL, title and note, never fetched; the extension reads page text on device |
| Ask without Nano | offer cloud Ask via the gate | same; the screen must never be a dead end, and Ask never falls back to the cloud automatically |
| Schedule | Nov 16 to 30 list below | roadmap Sections 3 and 5; feature freeze end of Nov 27 |

**Evaluation isolation.** Do not read `eval/`. It is also listed in `.geminiignore`.

**Style.** No em-dashes in docs, comments or UI copy.

## Lane: you are the FE agent

A separate BE agent (Claude Code, in another worktree) works in parallel. Ignore `CLAUDE.md`.

- **You own:** `apps/web/src/features/**`, `apps/web/src/app/`, `apps/web/src/components/`, `apps/web/src/mocks/`, `apps/extension/popup/`, `apps/extension/guard/`, and the spike files your cards name (`docs/spikes/03-*`, `spikes/03-guard/`).
- **You never touch:** `packages/shield`, the Dexie schema, `hybridRouter.ts`, service worker logic, `apps/extension/manifest.json`, `apps/extension/serviceWorker.ts`, `firebase.json`, `eval/`.
- **Contracts are read-only for you.** Types and service interfaces come from `packages/contracts`. If you need a change, write a note in `docs/contract-changes/` and stop; Sam approves it.
- **Mocks first.** Implement every service interface as a mock in `apps/web/src/mocks/` with seeded data. UI code talks only to the service interfaces. Never call Firebase, `getAI`, `LanguageModel`, Dexie or `chrome.runtime` directly from UI code.
- **UI rules from the guardrails:** Approve and Send in the Egress Gate stays disabled while unresolved re-scan findings exist; memories with `injectionFlag` need a blocking acknowledgement; the Trace panel shows real `InferenceResult` fields only; the extension guard never edits the host page's input, never blocks sending, and renders inside a Shadow DOM root.
- **Branches:** one branch per task card, in your own worktree, named with the lowercase card ID (example: `p0-fe-01`). The standing rule below still holds: do not commit or push unless Sam asks. Sam merges.
- **Sign-ins:** when a check needs a signed-in site, stop and tell Sam what to do. Never ask for or type credentials, and never send a real chat message. Never invent observations.

## Project

Codename: `hybrid-second-brain` (final name undecided; do not invent one).

A privacy firewall between developers and cloud AI, backed by a private local memory. Everything is
stored locally; nothing reaches a cloud model until it has been scrubbed on-device and approved by the
user. Hosted PWA for desktop Chrome, built for the Web/Chrome track of #BuildHybridAI 2026
(Firebase AI Logic). Solo developer.

- Headline features: Shield, Egress gate, Safe Copy.
- Supporting features: Capture, Ask, Synthesize (the memory the firewall protects).
- Primary user: student and indie developers using AI coding agents. Secondary: researchers.
- Privacy claim (use this wording, never stronger): "Nothing leaves the device without local
  scrubbing and user approval." Never claim zero PII leaves the device.

**Hard deadline:** Nov 30, 2026, 2:00 PM PST (Dec 1, 6:00 AM PHT). Target is one day early.

## Stack

- React 19, TypeScript (strict), Vite, Tailwind, deployed as a PWA to Firebase Hosting. pnpm workspace
  monorepo: `apps/web`, `apps/extension` (MV3 Chrome extension), `packages/contracts`, `packages/shield`.
- `firebase/ai` (Firebase AI Logic) hybrid inference: Gemini Nano on-device via Chrome Prompt API,
  cloud default `gemini-3.5-flash-lite`.
- Dexie (IndexedDB) for all state. No server-side storage.
- Transformers.js with quantized `all-MiniLM-L6-v2` (384-dim) in a Web Worker for embeddings.
- `pdf.js` for local PDF parsing.
- App Check: reCAPTCHA Enterprise in production, debug token on localhost.
- License: Apache-2.0.

## Commands

The repo may not be scaffolded yet. Once it is, keep this section accurate.

```bash
pnpm install
pnpm dev               # Vite dev server (localhost, App Check debug token); confirm script names at P0-BE-04
pnpm build             # production build
pnpm preview           # serve the build locally
pnpm exec tsc --noEmit # type check; must pass before any commit
pnpm lint
pnpm test              # Vitest unit tests (P0-BE-04 runs lint and test in CI)
pnpm eval:shield       # 200-prompt Shield evaluation runner CLI (P1-BE-02, to be added)
firebase deploy --only hosting
```

## How to work

Four principles govern every change. They bias toward caution over speed; for trivial tasks
(typos, a one-line config fix) use judgment. Worked examples of each, with the wrong and right
version side by side, are in `docs/agent-examples.md`. Read it when unsure how a principle applies.

### 1. Think before coding

Do not assume. Do not hide confusion. Surface tradeoffs.

- State assumptions explicitly before implementing. If uncertain, ask.
- If a request has several readings, list them; do not pick silently.
- If a simpler approach exists, say so and push back when warranted.
- If something is unclear, stop, name what is confusing, and ask.
- Name the spec section the change implements. If the spec does not cover it, say so.

In this project: "add a PII pattern" needs the exact formats and a false-positive check against
the 80 clean prompts; "speed up the Shield" could mean Nano latency, ingestion throughput or
perceived speed, so ask which.

### 2. Simplicity first

Minimum code that solves the problem. Nothing speculative.

- No features beyond what was asked; no abstractions for single-use code.
- No configurability nobody requested; no error handling for impossible scenarios. (Model calls,
  Nano JSON parsing and network calls fail in practice, so those do get handled.)
- If 200 lines could be 50, rewrite it. Ask: "Would a senior engineer call this overcomplicated?"

In this project: brute-force dot product, not a vector database; plain functions for the regex
and Nano passes, not a strategy-pattern plugin system; a static table for rotate-key links.
Complexity is added when a real requirement appears, not before. A 14-day deadline makes this
doubly important.

### 3. Surgical changes

Touch only what you must. Clean up only your own mess.

- Do not "improve" adjacent code, comments or formatting. Do not refactor what is not broken.
- Match existing style, even if you would do it differently.
- Mention unrelated dead code; do not delete it.
- Remove imports, variables or functions that your own change made unused, and nothing else.

The test: every changed line traces directly to the request.

### 4. Goal-driven execution

Define success criteria. Loop until verified.

- "Add a pattern" -> write positive and negative test cases, then make them pass.
- "Fix the bug" -> write a test that reproduces it, then make it pass.
- "Refactor X" -> tests pass before and after.
- For multi-step tasks, state a brief plan first:

```
1. [Step] -> verify: [check]
2. [Step] -> verify: [check]
```

Project checks that count as verification: `pnpm exec tsc --noEmit`, lint, unit tests, the Shield
evaluation targets below, and for routing changes a test that a raw `string` cannot reach
`runCloudCapable` (a `// @ts-expect-error` compile test). Report failures honestly; never claim
a check passed without running it.

### Standing rules

- Add or update unit tests for every Shield, router or gate change.
- Do not commit or push unless asked.

These guidelines are working if diffs contain fewer unnecessary changes, fewer rewrites happen
because of overcomplication, and clarifying questions come before implementation, not after mistakes.

## Roadmap v3.3 operating rules

Work is split into a BE lane and an FE lane with disjoint write access; the integrator (Sam) approves
contracts and signs off checkpoints. If the lane or task card is not stated, ask.

- BE lane writes: `packages/shield`, `packages/contracts`, `apps/web/src/{memory,ai,services}/`,
  `apps/web/src/sw.ts`, `apps/extension/serviceWorker.ts`, `apps/extension/manifest.json`, `eval/`,
  `firebase.json`. Never touches `.tsx`, CSS or Shadow DOM markup.
- FE lane writes: `apps/web/src/{features,app,components,mocks}/`, `apps/extension/{popup,guard}/`.
  Never touches Shield rules, the Dexie schema, the router or service-worker logic.
- One branch per task card, named by its ID (for example `p1-be-06`). Each PR cites its acceptance
  criteria and the guardrails it touches. No card from the next phase merges before the checkpoint
  is signed off.
- G8 contract freeze: types in `packages/contracts` are frozen at CP0 (Nov 18, tag v1). A change needs
  an integrator-approved contract-change note; both lanes rebase the same day.
- Evaluation isolation: the 200-prompt dataset is generated and SHA-256-hashed in a separate session
  (P0-EV-01) before any Shield code exists. Shield work never reads `eval/`; its tests use
  hand-written fixtures. Only the evaluation runner (P1-BE-02) reads the dataset.
- FE builds against mocks in `apps/web/src/mocks/`; `services/index.ts` switches mock and real.
- Feature freeze at CP4 (end of Nov 27). After it, only hotfixes tied to the judge-test checklist merge.

## Non-negotiable invariants

These are the product. Breaking one is a bug even if tests pass.

1. **Routing rule.** Raw text may only be sent with `ONLY_ON_DEVICE`. Any mode that can reach the
   cloud (`PREFER_ON_DEVICE`, `ONLY_IN_CLOUD`) accepts `SanitizedText` only; the router does not
   expose `PREFER_IN_CLOUD`. Enforce in the type system, not by convention.
2. **Branded type.** `type SanitizedText = string & { readonly __brand: 'sanitized' }`, declared once
   in `packages/contracts` and frozen at tag v1 (keep the string-literal brand; never a `unique symbol`).
   Only `mintSanitized()` in `packages/shield` may produce it. Never cast `as SanitizedText` anywhere
   else, including tests (use a Shield helper or a dedicated test factory inside `packages/shield`).
   ESLint `no-restricted-syntax` rejects the cast everywhere else.
3. **Two entry points only.** `hybridRouter.ts` exposes `runLocalOnly(prompt: string, schema?)`, hardcoded to
   `ONLY_ON_DEVICE`, and `runCloudCapable(prompt: SanitizedText, mode: 'PREFER_ON_DEVICE' |
   'ONLY_IN_CLOUD')`. No other module calls the model.
4. **Everything through Firebase AI Logic.** All generative calls use `getGenerativeModel` from
   `firebase/ai`. Never call Chrome's `LanguageModel` directly.
5. **Every cloud-bound request passes the Egress gate:** sanitize the user's prompt, regex re-scan
   the assembled payload, show the preview drawer, allow manual redaction, require approval, write
   the `EgressLog` entry (`egressLogs` table) before sending. Text edited in the gate is re-scanned
   before re-minting. Memories with `injectionFlag === true` cannot enter the gate without explicit
   acknowledgement. With Nano unavailable, the Ask question alone still passes through the gate.
6. **Registry stays local.** The entity registry and `rawText` never leave IndexedDB. Re-hydration
   of placeholders happens client-side only.
7. **No network for user content** except through the Egress gate. No CDN fetches at runtime; the
   service worker caches the shell, ONNX WASM, MiniLM weights and the `pdf.js` worker (raise Workbox
   `maximumFileSizeToCacheInBytes` above the 2 MiB default).
8. **Trace is real.** Every model call returns `{ text, requestedMode, inferenceSource, latencyMs }`.
   The Trace panel shows real pipeline events only, never model-generated "reasoning steps".
9. **Fixed extension identity (G7).** The public key sits in `manifest.json`, the derived ID in
   `VITE_EXTENSION_ID`, and `key.pem` is in `.gitignore` and never committed. The extension service
   worker validates `sender.origin` on every external message.

## Architecture

```
apps/web/src/
  ai/                   # BE: firebase.ts (lazy App Check), hybridRouter.ts (runLocalOnly / runCloudCapable, trace events)
  memory/               # BE: Dexie schema (memories, entities, chunks, egressLogs), embedWorker, parsers, chunker
  services/             # BE: Memory/Ask/Egress/Synthesize/Inbox/GraphService; index.ts mock/real switch
  sw.ts                 # BE: service worker (Workbox precache)
  features/             # FE: capture, vault, ask, synthesize, constellation, safeCopy, trace/TracePanel.tsx
                        #     (configScanner has no task card in roadmap v3.3)
  app/ components/ mocks/   # FE
apps/extension/         # MV3: serviceWorker.ts, manifest.json (BE); popup/, guard/ (FE)
packages/contracts/     # shared types frozen at v1: SanitizedText, MemoryItem, Chunk, Entity, EgressLog,
                        # OutboxItem, ShieldResult, InferenceResult, extension message protocol
packages/shield/        # rules pass, union-span merge, mintSanitized(), scanForGuard(), aliasForClipboard()
eval/                   # evaluation dataset (hash-committed), runner results; BE-only, never read by Shield work
```

The roadmap fixes directories, not file names, and does not say where the Nano pass and registry live;
ask rather than guess.

### Shield pipeline (sanitize on write, once per memory)

1. Regex pass: API keys, JWT/Bearer tokens, `.env` assignments, DB connection strings, emails,
   phone numbers (incl. PH mobile formats), TIN, PhilSys, card numbers, private IPv4. Overlapping
   matches mask the union span (sorted by start, then length descending; hard tier beats soft tier,
   G4), and a Luhn check separates card numbers from PhilSys numbers.
2. Nano pass (`ONLY_ON_DEVICE`, JSON schema): names, addresses, account identifiers, project codenames.
3. Verification: accept an entity only if its string occurs in the source text after normalizing
   whitespace and case; mask every occurrence, not just the first.
4. Global registry: same value maps to the same placeholder across all memories. `entities.value`
   has a unique index; a `ConstraintError` triggers a re-read.
5. Store `rawText`, `sanitizedText`, `protection: 'full' | 'rules_only'`.

Transaction discipline (G3): finish the rules pass and Nano pass before opening any Dexie transaction;
one `rw` transaction over `memories`, `entities` and `chunks` then resolves placeholders and inserts.
Never await a Nano call, fetch, worker message or timer inside a transaction (IndexedDB auto-commits
and throws `PrematureCommitError`).

Re-hydration (G5): match placeholders ignoring case, brackets, backticks and spacing; flag placeholders
absent from `entities` visibly; escape literal placeholder patterns in source text at ingestion.

Degraded mode: if Nano is unavailable or returns invalid JSON, keep the rules-only result, mark
`rules_only`, and show the persistent "Reduced protection" badge. The app must stay fully usable, and
Ask offers the cloud option through the Egress gate instead of a dead end. If Spike 0 records a Nano
no-go at CP0, Ask becomes cloud-first through the gate and the full tier is presented as conditional
on supported hardware.

### Routing table

| Workload | Input | Mode | On failure |
| --- | --- | --- | --- |
| Entity detection | raw chunk | `ONLY_ON_DEVICE` + schema | keep regex result, `rules_only` |
| Title, tags, summary | sanitized | `PREFER_ON_DEVICE` | SDK cloud fallback (safe) |
| Ask | raw top-k + question | `ONLY_ON_DEVICE` | offer cloud Ask via the gate |
| Synthesize | sanitized, approved | `ONLY_IN_CLOUD` | disabled offline |
| Embeddings | raw chunks | Transformers.js worker | BM25 (MiniSearch) |

### Platform constraints to respect

- Prompt API is not available in workers: Nano calls run on the main thread; embeddings in a worker.
- On-device inference is single-turn: each Ask request carries system instruction, retrieved chunks,
  a two-line summary of the prior exchange, and the question.
- `initializeDeviceModel()` needs a user gesture: call only from the "Enable on-device AI" button.
- No token counting in hybrid mode: budget by characters (~4 chars/token) until Spike 0 records the
  measured input quota, which then sets the Ask prompt budget. 800/100 chunker (~200-token chunks), k = 4.
- Retrieval threshold starts at 0.45 and is calibrated from 20 labelled question pairs (P1-BE-05).
  Constellation uses the mean vector per memory and 3 nearest neighbors, not a fixed similarity cutoff.
- Initialize App Check lazily, before the first cloud call only, so offline Ask works (G2): an
  `ensureAppCheck()` singleton called only inside `runCloudCapable`, token warmed when the Egress gate
  opens. Verify ordering against an earlier `getAI()` call on Nov 25.
- Hosted pages cannot fetch other sites (CORS): no URL capture in the web app.
- Prompt API languages: English, Japanese, Spanish, German, French. Filipino text relies on regex.

## Scope guard

MVP (8): Capture, Shield, Ask, Synthesize, Safe Copy, Trace, Config scanner, Rotate-key guidance.
Roadmap v3.3 also schedules, as task cards: Egress gate UI, Vault, Inbox, extension E1 (clipper, Nov 26),
minimal extension E2 (regex-only paste guard on one demo site, Nov 26) and Memory Constellation
(Nov 27, 4-hour hard stop). If CP3 slips more than half a day, cut Constellation first and move E2 to
the CP4 window. E3 ("Check against my memory" menu) is optional and only after submission.
Config scanner and Rotate-key guidance have no task cards in roadmap v3.3: ask before starting them.
Stretch (unscheduled): image capture. Cut: voice notes, animated CoT graph.
Post-hackathon roadmap only: full paste guard, GLiNER PII model, MCP server, realistic pseudonyms,
encryption at rest, open-source Shield package.

Do not start stretch or post-hackathon work, add dependencies the roadmap does not name (it names
pnpm, Vitest, ESLint, Workbox, pdfjs-dist, react-force-graph-2d), or add server-side code without asking.

## Gemini CLI notes

- You are a Gemini model, and this app also calls Gemini models. Do not confuse the two: your own
  capabilities say nothing about what Gemini Nano or `gemini-3.5-flash-lite` can do in the browser.
  Check the Firebase AI Logic and Chrome Prompt API docs before relying on an API detail.
- Firebase AI Logic hybrid APIs change quickly. Verify `InferenceMode` names, `inCloudParams`,
  `onDeviceParams` and supported cloud models against current docs before writing code.
- List `.env*` and other credential files in `.geminiignore` so they are never loaded into context.
- Do not run shell commands that deploy, delete data or push without explicit approval, even in
  YOLO or auto-accept mode.

## Secrets and test data (this is a secret-scanning product)

- Never read, print or edit `.env*`, `key.pem`, `firebase-debug.log` or any real credential file.
- Never put real keys, tokens or personal data anywhere: code, tests, fixtures, docs, commit messages.
- The 200-prompt evaluation set is synthetic (120 with planted secrets/PII, 80 clean).
- Build realistic-looking fake secrets at runtime (for example `'sk-' + 'test' + 'FAKE'.repeat(10)`)
  so GitHub push protection and other scanners do not flag the repo.
- Use obviously fake identities (for example "Juan Dela Cruz", `09170000000`) in fixtures.

## Evaluation targets (Shield)

Run in `full` and `rules_only` modes and offline. First contact: rules_only on Nov 19 (P1-BE-02), full
on Nov 21-22 (P1-BE-07; the roadmap gives both dates), results stored separately in `eval/results/`;
later runs after detector tuning are labelled in-sample. Secret recall >= 95%; false-positive rate <= 5%
on the 80 clean prompts; report name/address recall, precision, and median/p95 on-device latency
per 200-token chunk as measured. Never fabricate or round up results.

## Schedule

Six checkpoint gates (CP0 to CP5); the integrator signs one off before the next phase's cards merge.

- Nov 17-18, Phase 0 (CP0 Nov 18): Spike 0 (Nano via `firebase/ai`: offline zero-network, on-device
  JSON schema, input quota, init API), Spike 1 (MV3 outbox relay), Spike 3 (input listener on the D14
  demo site); fixed extension key; scaffold; isolated evaluation-set session; Shield rules core.
- Nov 19-23, Phase 1 (CP1 Nov 21, CP2 Nov 23): Dexie, evaluation runner, parsers, retrieval, router,
  ingestion pipeline, local Ask, PWA precache, Capture/Vault/Ask/Trace UI.
- Nov 24-26, Phase 2 (CP3 Nov 26): Egress gate, re-hydration, cloud path and App Check, Synthesize,
  Safe Copy, extension E1/E2, Inbox, Trace v2. Spike 2 (newline fallback) on Nov 26.
- Nov 27-28, Phase 3: evaluation runs, Constellation or cut, D15/D16 copy. CP4 feature freeze end of
  Nov 27. Nov 28: production deploy and clean-profile judge test (without Nano, then with the unpacked
  extension), CP5.
- Nov 29: demo video (under 3 minutes). Nov 30: submit, before Dec 1, 06:00 PHT.

Dev machine: Windows laptop, i5 12th gen, 16 GB RAM, RTX 3050 Ti 4 GB. Nano may need the CPU path;
check `chrome://on-device-internals`.

## Open questions (do not decide these in code)

- Are non-generative local embeddings outside Firebase AI Logic allowed? (BM25 fallback ready behind
  a `USE_BM25_FALLBACK` flag; the roadmap risk register lists them as possibly ruled out.)
- Which cloud model for Synthesize beyond the default? Check the supported models list first.
- Encrypt the entity registry at rest after the hackathon?
