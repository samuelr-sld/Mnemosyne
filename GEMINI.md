# GEMINI.md

Guidance for Gemini CLI in this repository. Everything except this intro, the lane section and (in `GEMINI.md`) the Gemini CLI notes is identical in `CLAUDE.md` and `GEMINI.md`; edit both together. Each agent reads only its own file.

## Sources and precedence

- `docs/spec-v3.2.txt` (design) and `docs/roadmap-v3.3.txt` (order of work, guardrails G1 to G8, lanes,
  task cards, checkpoints) are the working copies of the v3.2 specification and the v3.3 roadmap. The
  PDF in `docs/` is the original of the roadmap.
- The roadmap wins on sequencing, ownership and guardrails, and where its R-table (roadmap Section 1)
  explicitly overrides the spec (R10, R12, R14). Deviations Sam records in this file override the roadmap.
  Any other conflict between spec and roadmap, or between either and the code: stop and ask Sam. Do not
  silently pick one.

Recorded deviations:

- BE owns `eval/runner/` and `eval/results/` only, because roadmap Section 4 rule 6 excludes `eval/` from
  the Shield agent's workspace (the Section 4 table gives the BE lane all of `eval/`).
- `docs/contract-changes/` and `docs/spikes/` paths exist although the roadmap does not name them.
- Sam, not the BE agent, runs the first-contact evaluations (the run steps of cards P1-BE-02 and
  P1-BE-07). The BE agent builds the runner against a hand-written fixture and receives only the
  aggregate results.
- The first-contact `rules_only` run was recorded on Nov 23 (`eval/results/first-contact-rules.json`: secret
  recall 91.0%, false-positive rate 38.75%). That file is the held-out baseline and is never overwritten.
  Once Sam copies the dataset into `eval/` and lifts the deny rules in `.claude/settings.json`, the BE agent
  may read it to tune, and every tuned score is reported as in-sample (spec Section 7.4). The full-tier run
  (P1-BE-07) happens after the dataset is visible, so it is also reported as in-sample.
- Title, tags and summary run on-device only (`ONLY_ON_DEVICE`), not `PREFER_ON_DEVICE` with SDK cloud
  fallback as in spec Table 8, because that fallback would send text to the cloud without the Egress gate
  (invariant 5 wins). Without Nano the title is the first line. Recorded 2026-11-24.
- Ask is cloud first, with on-device scrubbing always and automatic on-device fallback when the connection
  drops, in place of Nano-first (spec D17, Table 8). Approved by Sam 2026-11-30.
- Cloud Ask has no per-request approval card (contract change 011; supersedes that part of spec 4.4 and of
  invariant 5). The privacy question is asked once, when a note is saved (contract change 010). Anything the
  user was not asked about is hidden by default. Flagged memories still need acknowledgement. Synthesize
  still uses the approval gate. Confirmed by Sam 2026-11-30.

## Project

Codename: `hybrid-second-brain` (final name undecided; do not invent one).

A privacy firewall between developers and cloud AI, backed by a private local memory. Everything is
stored locally; nothing reaches a cloud model until it has been scrubbed on-device. The user chooses what
is kept when saving. Hosted PWA for desktop Chrome, built for the Web/Chrome track of #BuildHybridAI 2026
(Firebase AI Logic). Solo developer.

- Headline features: Shield, Egress gate, Safe Copy.
- Supporting features: Capture, Ask, Synthesize, the Memory Constellation and the companion extension
  (the memory the firewall protects).
- Primary user: student and indie developers using AI coding agents. Secondary: researchers.
- Privacy claim (use this wording, never stronger): "Nothing leaves the device without local
  scrubbing. You choose what's kept when you save." Never claim zero PII leaves the device.

**Hard deadline:** Nov 30, 2026, 2:00 PM PST (Dec 1, 6:00 AM PHT). Target is one day early.

Dev machine: Windows laptop, i5 12th gen, 16 GB RAM, RTX 3050 Ti 4 GB. Nano may need the CPU path;
check `chrome://on-device-internals`.

## Stack and commands

- React 19, TypeScript (strict), Vite, Tailwind, deployed as a PWA to Firebase Hosting. pnpm workspace
  monorepo: `apps/web`, `apps/extension` (MV3 Chrome extension), `packages/contracts`, `packages/shield`.
- `firebase/ai` (Firebase AI Logic) hybrid inference: Gemini Nano on-device via Chrome Prompt API,
  cloud default `gemini-3.5-flash-lite`.
- Dexie (IndexedDB) for all state. No server-side storage.
- Transformers.js with quantized `all-MiniLM-L6-v2` (384-dim) in a Web Worker for embeddings.
- `pdf.js` for local PDF parsing.
- App Check: reCAPTCHA Enterprise in production, debug token on localhost.
- License: Apache-2.0.

The repo may not be scaffolded yet. Once it is, keep this block accurate.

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

In this project: brute-force dot product, not a vector database; plain functions for the rules
and Nano passes, not a strategy-pattern plugin system. Complexity is added when a real requirement
appears, not before.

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
- Style: no em-dashes in docs, comments or UI copy.
- Hardware steps: when a check needs Sam's own Chrome or laptop (Nano, loading the extension), build
  the harness and exact steps, leave measured cells as `TODO(Sam)`, and say so. Never invent
  measurements or observations.

These guidelines are working if diffs contain fewer unnecessary changes, fewer rewrites happen
because of overcomplication, and clarifying questions come before implementation, not after mistakes.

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
5. **Every cloud-bound request passes the Egress service:** sanitize the user's prompt, rules re-scan
   the assembled payload, and write the `EgressLog` entry (`egressLogs` table) before sending. A cloud
   Ask is then sent with no approval step (contract change 011): every Nano finding on the question and
   earlier turns, every note detail the user was never asked about, and every registry value is hidden by
   default; only values the user chose to keep when saving go out. The reply's trace shows what was sent.
   Synthesize still shows the gate: exact payload preview, manual redaction and approval, and edited text
   is re-scanned before re-minting. Memories with `injectionFlag === true` cannot be sent without explicit
   acknowledgement. With Nano unavailable, unknown names in the question are not detected; the rules and
   the registry still apply.
6. **Registry stays local.** The entity registry and `rawText` never leave IndexedDB. Re-hydration
   of placeholders happens client-side only.
7. **No network for user content** except through the Egress gate. No CDN fetches at runtime; the
   service worker caches the shell, ONNX WASM, MiniLM weights and the `pdf.js` worker (raise Workbox
   `maximumFileSizeToCacheInBytes` above the 2 MiB default).
8. **Trace is real.** Every model call returns `{ text, requestedMode, inferenceSource, latencyMs }`.
   The Trace panel shows real pipeline events only, never model-generated "reasoning steps".
9. **Fixed extension identity.** The public key sits in `manifest.json`, the derived ID in
   `VITE_EXTENSION_ID`, and `key.pem` is in `.gitignore` and never committed. The extension service
   worker validates `sender.origin` on every external message.

### Guardrails G1 to G8 (detail: roadmap Section 2)

- G1 compiler-enforced routing: invariants 1 to 3.
- G2 lazy App Check: `ensureAppCheck()` is a singleton called only inside `runCloudCapable`, so offline
  Ask works; warm the token when the Egress gate opens; verify ordering against an earlier `getAI()` call.
- G3 transaction discipline: finish the rules and Nano passes before opening a Dexie transaction; never
  await a Nano call, fetch, worker message or timer inside one; a single `rw` transaction over `memories`,
  `entities` and `chunks` resolves placeholders and inserts; `entities.value` has a unique index and a
  `ConstraintError` triggers a re-read.
- G4 offset integrity: sort matches by start, then length descending; overlaps mask the union span; the
  hard tier beats the soft tier.
- G5 tolerant re-hydration: match placeholders ignoring case, brackets, backticks and spacing; flag
  unknown placeholders visibly; escape literal placeholder patterns in source text at ingestion.
- G6 egress integrity: invariant 5.
- G7 fixed extension identity: invariant 9.
- G8 contract freeze: `packages/contracts` is frozen at CP0; a change needs a note in
  `docs/contract-changes/` approved by Sam, and both lanes rebase the same day.

## Architecture, Shield and routing

Ownership follows roadmap Section 4. `README.md` and `main` belong to the integrator (Sam); neither
lane edits `README.md`.

```
apps/web/src/
  ai/                   # BE: firebase.ts (lazy App Check), hybridRouter.ts (runLocalOnly / runCloudCapable, trace events)
  memory/               # BE: Dexie schema (memories, entities, chunks, egressLogs), embedWorker, parsers, chunker
  services/             # BE: Memory/Ask/Egress/Synthesize/Inbox/GraphService; index.ts mock/real switch
  sw.ts                 # BE: service worker (Workbox precache)
  features/capture, vault, inbox                     # FE-1
  features/ask, synthesize, constellation, trace      # FE-2 (with components/EgressGatePreview*, EvalSlideModal*)
  app/ components/ (shared parts) index.css mocks/     # FE-1: app shell, navigation, design tokens, shared components
apps/extension/         # MV3: serviceWorker.ts, manifest.json (BE); popup/, guard/ (FE-1)
packages/contracts/     # BE: shared types frozen at v1: SanitizedText, MemoryItem, Chunk, Entity, EgressLog,
                        # OutboxItem, ShieldResult, InferenceResult, extension message protocol
packages/shield/        # BE: rules pass, union-span merge, mintSanitized(), scanForGuard(), aliasForClipboard()
eval/runner/, eval/results/   # BE; the dataset, its scripts, hash and card belong to Sam (see Secrets)
firebase.json           # BE
docs/spikes/            # 00-nano, 01-outbox, 02-newline: BE; 03-guard: FE-1
docs/contract-changes/  # contract-change notes (G8)
```

The roadmap fixes directories, not file names, and does not say where the Nano pass and registry live;
ask rather than guess.

The extension is a write-only outbox in `chrome.storage.session` (spec D3 and Section 5.1): it has no read
path to memories. The web app drains it and acknowledges items after commit. The extension reads page text
on the device; the app never fetches URLs.

### Shield pipeline (sanitize on write, once per memory; spec Section 7.1)

1. Rules pass (scan7): API keys, JWT/Bearer tokens, `.env` assignments, DB connection strings, emails,
   phone numbers (incl. PH mobile formats), TIN, PhilSys, card numbers, private IPv4. G4 union-span
   masking applies, and a Luhn check separates card numbers from PhilSys numbers.
2. Injection flag: text with an instruction-override phrase sets `injectionFlag`. Flagged memories are
   stored but excluded from Ask retrieval until the user reviews and clears the flag (D12).
3. Nano pass (`ONLY_ON_DEVICE`, JSON schema, add-only): names, addresses, account identifiers, project
   codenames. It may add detections and never removes a rules detection.
4. Verification: accept an entity only if its string occurs in the source text after normalizing
   whitespace and case, and replace every occurrence (roadmap R10 overrides the spec's exact-string rule).
5. Global registry: the same value maps to the same placeholder across all memories.
6. Store `rawText`, `sanitizedText`, `protection: 'full' | 'rules_only'`, `injectionFlag`, provenance.

Degraded mode: if Nano is unavailable or returns invalid JSON, keep the rules result, mark `rules_only`,
and show the persistent "Rules only" badge. The app must stay fully usable.

Ask is cloud first, with on-device scrubbing always and automatic on-device fallback when the connection
drops. A cloud answer comes only through the Egress service (invariant 5). When the browser is
offline, or preparing or sending a new question fails, Ask answers on the device without another click and the
reply line says why. With Nano unavailable, Ask still offers the cloud answer and is never a dead end.

### Routing table (spec Table 8)

| Workload | Input | Mode | On failure |
| --- | --- | --- | --- |
| Entity detection | raw chunk | `ONLY_ON_DEVICE` + schema | keep the rules result, mark `rules_only` |
| Title, tags, summary | sanitized | `PREFER_ON_DEVICE` | SDK cloud fallback (safe) |
| Ask (default) and "Improve with cloud" | sanitized notes + question, hidden by default | `ONLY_IN_CLOUD` | new question: automatic Nano answer; "Improve": keep the existing answer |
| Ask fallback (offline or cloud failure) | raw top-k + question | `ONLY_ON_DEVICE` | show the error and offer the gated cloud answer |
| Synthesize | sanitized, approved | `ONLY_IN_CLOUD` | disabled offline |
| Embeddings, Constellation | raw chunks | Transformers.js worker | BM25 (MiniSearch), `USE_BM25_FALLBACK` |

### Platform constraints to respect

- Prompt API is not available in workers: Nano calls run on the main thread; embeddings in a worker.
- On-device inference is single-turn: each Ask request carries system instruction, retrieved chunks,
  a two-line summary of the prior exchange, and the question.
- `initializeDeviceModel()` needs a user gesture: call only from the "Enable on-device AI" button.
- No token counting in hybrid mode: budget by characters (~4 chars/token) until Spike 0 records the
  measured input quota. 800/100 chunker (~200-token chunks), k = 4.
- Retrieval threshold is 0.23, calibrated from 20 labelled pairs in card P1-BE-04
  (`docs/calibration/retrieval-threshold.md`); do not reset it to the spec's 0.45 start value. Constellation uses the mean
  vector per memory and 3 nearest neighbors, not a fixed similarity cutoff.
- Hosted pages cannot fetch other sites (CORS): links are saved as URL, title and note without fetching.
- Prompt API languages: English, Japanese, Spanish, German, French. Filipino text relies on the rules pass.

## Scope

- MVP (spec Table 4, with the roadmap task cards): Capture (paste, type, PDF and text files, links), extension
  inbox, Vault, Shield, Egress gate, Ask, Synthesize, Safe Copy, Trace, and the Constellation (timeboxed).
  Extension tiers (spec Table 5): E1 MVP, E2 target, E3 stretch.
- Stretch, unscheduled: image capture. Cut: voice notes, animated reasoning graph.
- Cut to the post-hackathon roadmap (spec D11 and Section 16): Config scanner, Rotate-key guidance, full
  paste guard, GLiNER PII model, MCP server, realistic pseudonyms, encryption at rest, open-source Shield
  package.

Do not start stretch, cut or post-hackathon work, add dependencies beyond the Stack section and those the
roadmap names (pnpm, Vitest, ESLint, Workbox, pdfjs-dist, react-force-graph-2d), or add server-side code
without asking.

## Secrets and test data (this is a secret-scanning product)

- Never read, print or edit `.env*`, `key.pem`, `firebase-debug.log` or any real credential file.
- Never put real keys, tokens or personal data anywhere: code, tests, fixtures, docs, commit messages.
- The 200-prompt evaluation set is synthetic (120 with planted secrets/PII, 80 clean).
- Build realistic-looking fake secrets at runtime (for example `'sk-' + 'test' + 'FAKE'.repeat(10)`)
  so GitHub push protection and other scanners do not flag the repo. This applies to code, tests and
  fixtures you write. The frozen dataset is written by a separate session and may contain literal fake
  keys; Sam handles any push-protection prompt.
- Use obviously fake identities (for example "Juan Dela Cruz", `09170000000`) in fixtures.
- Evaluation data: the first-contact `rules_only` run is done (see recorded deviations). Read
  `eval/dataset.json` or `eval/source/` only after Sam has copied them into the repo and lifted the deny
  rule; until a deny rule is lifted, never open them, including through Bash, Grep or Glob. Never commit
  them (they are in `.gitignore` and hold literal fake keys); only `eval/dataset.sha256` and
  `eval/results/` are committed. Never hard-code dataset values or ids into a rule: a fix must be a general
  rule. Report every tuned score as in-sample next to the held-out baseline. The runner takes a
  `--dataset <path>` argument; Shield tests still use hand-written fixtures. Never change the deny rules in
  `.claude/settings.json` or the `eval/` entry in `.geminiignore` yourself, and the FE agents never read
  `eval/`.

## Evaluation targets (Shield)

Run in `full`, `rules_only` and offline modes (spec Section 7.4). Record the first-contact score before any
tuning (see Secrets and test data). Secret recall >= 95%;
false-positive rate <= 5% on the 80 clean prompts; report name/address recall, precision, and median/p95
on-device latency per 200-token chunk as measured. Never fabricate or round up results. Cards:
roadmap P1-BE-02, P1-BE-07, P3-BE-01.

## Schedule and checkpoints

Phases, dates, task cards and checkpoint criteria: roadmap Sections 3, 5 and 6; spec Section 13 (schedule)
and Section 14 (decision log). Feature freeze is CP4: after it only hotfixes tied to the judge-test checklist
merge.

- CP0 fallback (D17, roadmap Section 6): if CP0 records a Nano no-go, Ask becomes cloud-first through the Egress
  gate with per-request user approval, and the full tier is presented as conditional on supported hardware.
  Never a silent or automatic fallback.
- Cut rule: if CP3 slips by more than half a day, cut the Constellation first, then move E2 to the CP4
  window (roadmap Section 6).

## UI/UX redesign (Phase 5, approved by Sam 2026-11-28)

After CP4 Sam approved a full redesign of every screen and the navigation, split across two FE lanes:
FE-1 (Gemini, Antigravity) and FE-2 (Claude Code). The feature freeze still holds for logic.

- **What must survive:** every function, state and guardrail in the page flows handoff
  (https://claude.ai/artifact/JoB6fcqFuJc5tsicxBDxxP, ask Sam for access). Layout, words and look are open.
- **Look:** from Sam's design references, posted on the board. Do not invent a direction before they arrive.
- **Skills, required:** run the `ui-ux-pro-max` skill's design-system search before building, and use it for
  every colour, type, spacing, layout and accessibility decision. FE-2 also uses the `frontend-design` skill.
  FE-1's copy is in `.agents/skills/ui-ux-pro-max/` (local, gitignored); FE-2's comes from the installed plugin.
- **Order:** FE-1 first ships the design system (tokens in `index.css`, shared components in `components/`)
  and the app shell with navigation, as one PR. FE-2 builds its screens on it after it merges and never
  defines its own colours, fonts or button styles; a missing shared part is requested from FE-1 on the board.
- **No logic changes:** services, contracts, `packages/`, `memory/`, `ai/`, `sw.ts` and the extension service
  worker are untouched. UI talks to the service interfaces exactly as today.
- **Keep for tests and judges:** element ids, aria-labels and roles that tests use (for example
  `ask-question-input`), the Trace panel, the Egress Gate exact payload view, the raw vs sanitized view, and
  the guardrail UI rules in the FE-1 and FE-2 lane sections.
- **Words:** plain language on the main view (no `ONLY_ON_DEVICE`, "soft tier", offsets or IndexedDB in
  primary text); technical detail goes in an advanced or details view, never removed.
- **Done means:** typecheck, lint and tests pass; every state in the handoff for your screens is designed
  (empty, loading, error, offline, no Nano); works at 1280px and 768px; screenshots on the board; Sam merges.
- **Non-negotiables (Sam, 2026-11-28).** Every redesign PR description ticks each item as done or N/A.
  - **UI:** delete filler badges; drop redundant labels; no italics on random words; mono only where needed
    (keys, payloads, code, ids in Details); use the design system only; enlarge the main feature (Home: the
    composer and answers; Brain: the map); group with spacing, not boxes and dividers; specific headlines;
    one emphasized primary CTA per view; one accent colour (the palette gold); consistent icons (one set,
    stroke and size scale); no embellishments; nested radius: inner = outer - padding; AA text contrast
    (4.5:1 body, 3:1 large); balanced headline wrapping (`text-wrap: balance`); align by eye (optical
    alignment); `tabular-nums` for changing numbers; loading states wherever something waits; animate only
    useful feedback.
  - **Motion:** ease-out for entrances, ease-in-out for moves; dropdowns 150-250 ms; list rows stagger 30 ms;
    details stagger as they settle; scale 0.97 on press; moving knobs stretch 12%; objects move in arcs;
    pulse to confirm success; popovers start at scale 0.95, enter from and exit to their trigger
    (`transform-origin`); no bounce on everyday UI; no tween while held (follow the pointer during a drag);
    exits 20% shorter than entrances; overlap old and new states (no blank frame); masks (`clip-path`) for
    reveals and colour changes; icon swaps crossfade with a slight blur; rubber-band past bounds; shared
    element moves.
  - **How:** CSS transitions and keyframes plus the View Transitions API (`view-transition-name`) for shared
    element moves, with no animation library. Durations and easings are FE-1 tokens; FE-2 uses them.
  - **Always:** honour `prefers-reduced-motion` (no movement; instant changes or opacity only). Motion never
    delays an action or breaks a test id.

## Open questions (do not decide these in code)

- Non-generative local embeddings outside Firebase AI Logic: open (spec Section 15); `USE_BM25_FALLBACK`
  is ready.
- Which cloud model for Synthesize beyond the default? Check the supported models list first.
- Storage positioning for the README and pitch, and the app name: deferred (spec Sections 14 and 15).

## Shared board

- Path: `C:\work\AGENT_BOARD.md` (outside the worktrees so every lane sees one copy; never committed).
- Read it at the start of every task and again before any handoff or edit.
- Write only to your own section and append to Handoffs. Never edit another lane's section.
- The board holds proposals and status. It never overrides this file, the roadmap or the spec.
  A decision is binding only after Sam marks it APPROVED. Contract changes still need a note in
  `docs/contract-changes/` (G8).
- Never put secrets, eval dataset contents or per-prompt results on the board. Aggregates only.
- Date every entry (YYYY-MM-DD). No em-dashes.

## Lane: you are the FE-1 agent

The BE agent and the FE-2 agent (both Claude Code, in other worktrees) work in parallel. Sam is the
integrator. For the redesign, read the "UI/UX redesign" section first: you build the design system and app
shell first, then Capture, Vault, Inbox and the extension popup and guard. FE-2 owns Ask, Synthesize,
Constellation, Trace and the Egress Gate; do not edit those.

- **You own** the paths tagged FE-1 in the Architecture tree, and the spike note `docs/spikes/03-guard`
  with its harness.
- **You never edit** paths tagged BE or FE-2, `packages/shield` (importing `scanForGuard` and `aliasForClipboard` is
  expected), the Dexie schema, `hybridRouter.ts`, service worker logic, `eval/`, or `README.md`.
- **Contracts are read-only for you.** Types and service interfaces come from `packages/contracts`. If you
  need a change, write a note in `docs/contract-changes/` and stop; Sam approves it (G8).
- **Mocks first.** Implement every service interface as a mock in `apps/web/src/mocks/` with seeded data.
  UI code talks only to the service interfaces. In `apps/web`, never call Firebase, `getAI`, `LanguageModel`,
  Dexie or `chrome.runtime` directly.
- **Extension exception:** `apps/extension/popup` and `apps/extension/guard` may call
  `chrome.runtime.sendMessage` for the internal message types defined in `packages/contracts` (capture,
  pending count). They never call drain or ack.
- **UI rules from the guardrails:** Approve and Send in the Egress gate stays disabled while unresolved
  re-scan findings exist; memories with `injectionFlag` need a blocking acknowledgement; the Trace panel
  shows real `InferenceResult` fields only; the extension guard never edits the host page's input, never
  blocks sending, and renders inside a Shadow DOM root.
- **Branches:** one branch per task card, in your own worktree, named with the lowercase card ID (example:
  `p0-fe-01`). Each PR cites its acceptance criteria and the guardrails it touches. Sam merges.
- **Sign-ins:** when a check needs a signed-in site, stop and tell Sam what to do. Never ask for or type
  credentials, and never send a real chat message.

## Gemini CLI notes

- Skills: use `ui-ux-pro-max` from `.agents/skills/ui-ux-pro-max/` (run its `scripts/search.py` with
  `--design-system` before building). It is a local copy, gitignored; never commit it.

- You are a Gemini model, and this app also calls Gemini models. Do not confuse the two: your own
  capabilities say nothing about what Gemini Nano or `gemini-3.5-flash-lite` can do in the browser.
  Check the Firebase AI Logic and Chrome Prompt API docs before relying on an API detail.
- Firebase AI Logic hybrid APIs change quickly. Verify `InferenceMode` names, `inCloudParams`,
  `onDeviceParams` and supported cloud models against current docs before writing code.
- List `.env*` and other credential files in `.geminiignore` so they are never loaded into context.
- Do not run shell commands that deploy, delete data or push without explicit approval, even in
  YOLO or auto-accept mode.
