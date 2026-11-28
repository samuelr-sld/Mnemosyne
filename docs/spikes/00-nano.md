# Spike 0: Gemini Nano through firebase/ai (card P0-BE-01)

> The spike code under `spikes/` was removed after the spike; it is in git history before the `cleanup` branch.

Status: harness built and run by Sam on their laptop (2 runs). Figures below are copied from the exported JSON; the agent
measured nothing. Closed: Network tab check for test 3 (empty list in run 3), model version and backend (rows 7 and 60), and the go/no-go decision (GO, below).

## Verified against the Firebase docs (Nov 19)

| Spec says | Docs say | Action |
| --- | --- | --- |
| `initializeDeviceModel()` | `model.initializeDeviceModel(callback)`: a method on the model instance returned by `getGenerativeModel`, awaited, with a progress callback receiving a fraction 0 to 1 | Name is right; signature differs. Correct spec Section 6 text: the call needs the model instance and takes a progress callback |
| Input quota readable from the API | Docs state a 9216-token cap for on-device inference; they expose no quota or version API | Measured: Chrome 157's `LanguageModel` session reports `contextWindow` = 9216 (the old `inputQuota` name is gone). The spike reads it as a spike-only diagnostic (CLAUDE.md invariant 4 forbids that in app code). Needs your OK; see the note below. Spec wording "input quota" should become "context window" |
| Model version string | Not exposed by `firebase/ai` | Read at `chrome://on-device-internals`: `nano_v3_gpu_low_tier_model` (`nano_v3_gpu_component` 2025.8.8.1141) and `gemma4_gpu_low_tier_model` (`gemma4_component` 2026.8.7.929), both installed, backend GPU. See Results row 7 |

Other facts from the docs: minimum SDK 12.5.0 for on-device inference and `inferenceSource` (values `ON_DEVICE`,
`IN_CLOUD`); 13.0.0 or later for the `gemini-3.5-flash-lite` default. On-device is single-turn text only, no tools.
Desktop Chrome 139 or later is required. Structured output uses `onDeviceParams.promptOptions.responseConstraint`.
Token counting is unreliable in hybrid mode.

## How to run

1. Create `spikes/00-nano/.env.local` (guide in the chat reply and in `.env.example`). Never commit it.
2. `cd spikes/00-nano`, then `npm install --no-package-lock` (pnpm is not installed here and the workspace arrives with P0-BE-04).
3. `npm run dev`, then open `http://localhost:5174` in Chrome (not Incognito).
4. Run tests 1 to 7 in order. Test 3 needs DevTools > Network > Offline. Click "Export results JSON" at the end.
5. Paste the figures into the table below. Attach the exported JSON next to this file as `00-nano-results.json` if you want it kept.

## Results

| # | Check | Result |
| --- | --- | --- |
Two runs, exported 2026-11-19 03:57 UTC and 04:09 UTC (`spike-00-nano-1795060626260.json`, `spike-00-nano-1795061352255.json`), Chrome 157 on Windows, 16 logical cores, 16 GB. Where the runs differ, both are given; tests 1 to 4 and 7 matched.

| # | Check | Result |
| --- | --- | --- |
| 1 | Init API call works from a button; download progress shown | Call succeeded in 1 ms. Progress never rose above 0, so the model was already downloaded and the progress display is untested. Re-test on a fresh profile if you want it shown |
| 2 | ONLY_ON_DEVICE returns text; `inferenceSource` | Works. `inferenceSource` = `on_device` (lowercase; the SDK constant is `InferenceSource.ON_DEVICE = 'on_device'`). One short sentence: 615 ms in run 1 (model already loaded) and **12,789 ms in run 2, the first call after a page reload (cold start)**; later calls were fast again |
| 3 | Offline generation works; requests counted by PerformanceObserver; confirmed in Network tab | `navigator.onLine = false`, generation worked (681 ms and 703 ms in the two runs), PerformanceObserver count 0 both times. Network tab: the screenshot supplied shows only page-load requests to localhost (no throttling selected, timeline 0 to 100 ms), so it does not cover the generation call. Run 3 (Sam, Offline on, log cleared): generation worked (10,190 ms, a slow first call), `navigatorOnLine` false, counter 0, and Sam reports the Network tab list was empty. Run 4 (Nov 22, screenshot reviewed by the agent): DevTools Network throttling set to Offline, log empty ("Currently recording network activity"), generation worked (1,735 ms, `inferenceSource` `on_device`), `navigatorOnLine` false, `networkRequestCount` 0, `networkRequests` `[]`. Offline generation made no network requests |
| 4 | Structured output: parsed / valid / verified in source, of 20; planted entities found | 20/20 parsed, 20/20 valid against the schema, 20/20 entity strings found in the source. Planted entities matched exactly: 62/80. Latency about 1.9 to 2.7 s per short sentence. Synthetic 20-prompt check, not the 200-prompt evaluation, and the 62/80 uses exact-match scoring, so partial spans count as misses |
| 5 | `inputQuota` from the API; largest prompt that succeeded (chars, approx tokens); first failure | Run 2 (the API read worked after the harness fix): the session property is now `contextWindow` = **9216** (`inputQuota` is absent in Chrome 157; the session also exposes `contextUsage`, `measureContextUsage`, `oncontextoverflow`). This matches the 9,216-token figure in the Firebase docs. Search for the largest prompt (repeated English filler), identical in both runs: largest OK 40,960 chars, first failure 41,472 chars (`QuotaExceededError: The input is too large.`). That is about 4.4 chars/token for this filler; ordinary text and code will usually pack fewer chars per token, so budget at or below 4 chars/token. Latency at 16k chars was 14.2 s in run 1 and 3.6 s in run 2, so large-prompt latency is noisy |
| 6 | Latency per ~200-token chunk over 20 runs: median, p95 | Run 1 was invalid (12 of 20 succeeded, 8 `AbortError: The request was cancelled`; cause not established). Run 2 with the button guard: **20 of 20 succeeded**, median **11.2 s**, p95 **18.9 s** (nearest rank, the 19th of 20), range 9.1 to 19.6 s. The first two runs were the slowest (17.5 s, 18.9 s), the maximum was 19.6 s |
| 7 | Model version (`chrome://on-device-internals`); Chrome version; CPU or GPU path | Chrome 157. `LanguageModel.params()` returned nothing. `chrome://on-device-internals` Tools tab: "Device performance class: Medium" (its Load control reports "Unable to get default model path", which did not stop page generation). Broker State tab (screenshot `chrome___on-device-internals_.png`): installed asset `nano_v3_gpu_component`, version 2025.8.8.1141, state Ready; weights `OptGuideOnDeviceModel\2025.8.8.1141\weights.bin`, 4,072.13 MiB; the model row `nano_v3_gpu_low_tier_model` lists backend type **GPU (fastest inference)**. VRAM check: 3962 MiB actual, 3000 MiB required. Not installed: `gemma4_component` 2026.8.7.929 (use case `prompt_api_gemma4` shows "Pending Usage"). Crash count 0/3. So the installed model is named Nano v3, not 4, and the backend is GPU, not CPU as expected |

Hardware: i5 12th gen, 16 GB RAM, RTX 3050 Ti 4 GB. Backend per `chrome://on-device-internals`: GPU for `nano_v3`.

### Run with `chrome://flags/#gemma4-for-built-in-ai` Enabled

From `spike-00-nano-1795063691498.json` (exported 2026-11-19 04:48 UTC), same machine and Chrome 157. The Nano v3 table above
is the baseline. Which model answered is inferred, not printed by any API: after enabling the flag, `gemma4_component`
(2026.8.7.929) installed (Ready, 100%), the use case `prompt_api_gemma4` shows Requested and Available, and its model
`gemma4_gpu_low_tier_model` (2,360.73 MiB, backend GPU) is listed beside `nano_v3_gpu_low_tier_model` (4,072.13 MiB, GPU).

| # | Check | Nano v3 (flag Default) | Gemma 4 (flag Enabled) |
| --- | --- | --- | --- |
| 1 | Init and download progress | 1 ms, no progress (already installed) | **273,535 ms (about 4.6 min)**, progress callback reached 1.0 (download progress display verified) |
| 2 | ONLY_ON_DEVICE short generation | 615 to 703 ms warm; 12.8 s cold | 683 ms, `inferenceSource` `on_device` |
| 3 | Offline generation | works, 0 requests, Network tab empty | works (1,605 ms), `navigatorOnLine` false, counter 0. Sam reports the Network tab was also empty for this run |
| 4 | Structured output, 20 prompts | 20 parsed, 20 valid, 20 verified in source; planted 62/80 | 20 parsed, 20 valid, **19 verified in source** (one run returned an entity string not in the source; the run is not identified in the export); planted **79/80**. About 1.74 to 2.2 s per short sentence |
| 5 | Context window and largest prompt | `contextWindow` 9216; 40,960 chars OK, 41,472 fails | identical: 9216; 40,960 OK, 41,472 fails. Latency at 32k chars 9.8 s (v3: 21.2 s in run 2) and at 40k chars 11.0 s (v3: 18.0 s / 19.0 s) |
| 6 | Latency, 20 runs, ~200-token chunk | 20/20; median 11.2 s; p95 18.9 s; max 19.6 s | 20/20; median **6.4 s**; p95 **10.0 s** (19th of 20); max 10.9 s; range 5.7 to 10.9 s |
| 7 | Model and backend | `nano_v3_gpu_component` 2025.8.8.1141, GPU | `gemma4_component` 2026.8.7.929, GPU |

Reading these: on this laptop Gemma 4 is about 1.8 times faster at the chunk level (median), found more of the planted
entities on this synthetic 20-prompt set (79/80 against 62/80; exact-match scoring, not the 200-prompt evaluation), and
has the same 9216-token window. One output contained an entity not present in the source, so the Shield's verification
step (R10) is doing real work and must stay. A 25-chunk document would take about 2.7 minutes at the 6.4 s median.
Enabling the flag took a manual change in `chrome://flags` plus a download of several minutes; a judge on default Chrome
would get `nano_v3`.

## Go / no-go (decision rule)

- No-go if offline generation makes network calls (test 3: any request count above zero that the Network tab confirms).
- No-go if p95 latency (test 6) is unusable for a background ingestion queue. The threshold is your call; this is
  a judgment, not a number the spec fixes. Suggested working line: if one 200-token chunk can take more than
  about 30 s at p95, a 10-chunk PDF blocks the queue for minutes. Line set by Sam: **p95 at or below 30 s per
  200-token chunk**. It was set on Nov 19 after the Nano v3 and Gemma 4 numbers had been seen, so it is a usability
  judgment, not a pre-registered threshold.
- Also record, without it being a no-go on its own: structured-output validity below 20 of 20 (spec risk: parse
  defensively; the Shield already degrades to `rules_only`), and the model version if the Web track requires
  Gemini Nano 4.

Decision: **GO** (Sam). Date: 2026-11-19.

Basis, from the measured runs above:
- Offline generation made no network requests on either model (counter 0, Network tab empty).
- p95 per 200-token chunk: 18.9 s on Nano v3 (default Chrome) and 10.0 s on Gemma 4 (flag enabled), both within the
  30 s line. Measured on one laptop (i5 12th gen, 16 GB, RTX 3050 Ti 4 GB, GPU backend); judge machines may be slower.
- On-device use through `firebase/ai` with `nano_v3` is acceptable per the Firebase reply relayed above.

Consequences for later cards:
- The Shield's Nano pass runs as a background ingestion queue with visible progress (a 25-chunk document is about
  4.7 min on Nano v3 and 2.7 min on Gemma 4 at the medians). The first Nano call after a page load can take 10 to 13 s.
- Keep the R10 verification step: one Gemma 4 output contained an entity not present in the source.
- The README and the CP5 clean-profile check must say that the default Chrome model is `nano_v3` and that the Gemma 4
  flag is optional.

## What D17 does on no-go (spec D17, roadmap Section 6 fallback)

If CP0 records a Nano no-go, Ask becomes cloud-first through the Egress gate with per-request user approval, and
the full tier is presented as conditional on supported hardware. It is never a silent or automatic fallback. The
Shield stays usable as `rules_only` (rules pass, "Rules only" badge), so capture, Vault, Egress gate and Safe Copy
still work. Roadmap R14 (Ask offers the gated cloud option when Nano is unavailable) covers the same case on judge machines.

## Notes and open points

- App Check is deliberately not initialised in this spike (G2: lazy, cloud calls only). If ONLY_ON_DEVICE generation
  fails with an App Check or API-key error, record the exact message: that would be the spec risk "App Check blocks
  on-device calls offline".
- The `contextWindow` = 9216 figure came from reading Chrome's `LanguageModel` session directly in the two earlier
  harness versions (invariant 4 and the contest rules forbid that in app code). Those reads have been removed from
  `spikes/00-nano/src/main.ts`, so every model call in the spike now goes through `firebase/ai`. The 9216 value is kept
  here as a measured result (same on Nano v3 and Gemma 4, and equal to the Firebase docs); a re-run of test 5 now reports
  only the largest-prompt search. The exported JSON files from the earlier runs still show the direct reads' output.
- Resource timing sees only fetches made by this page. Extension, service worker and browser-internal traffic
  (the model download) do not appear, so confirm in the Network tab.
- The first generation can include model warm-up; it is kept in the latency numbers.
- Chrome may need `chrome://flags/#optimization-guide-on-device-model` set to "Enabled BypassPerfRequirement"
  on weaker hardware. This comes from general Chrome Prompt API guidance, not from the Firebase pages I read. Verify.
- The docs say `inferenceSource` is `ON_DEVICE` or `IN_CLOUD`. At runtime the values are lowercase `'on_device'` and
  `'in_cloud'` (the SDK constants are `InferenceSource.ON_DEVICE` and `.IN_CLOUD`). `InferenceResult` in
  `packages/contracts` (frozen at CP0, G8) should reuse the SDK type or the lowercase literals, and the Trace panel should map them to labels.
- Spec risk "rules may require Gemini Nano 4 for the Web track": the installed asset is named `nano_v3_*`. Chrome also lists
  a `gemma4_component` (not installed). Sam's summary of the #BuildHybridAI rules (pasted, not read by the agent from the
  source) says Gemini Nano 4 is the required on-device model for Web, used through `firebase/ai`, with App Check
  required (debug tokens accepted) and runtime use of the SDK provable in the public repo. This spike ran on the
  `nano_v3` asset, so it has not yet been shown to run on Nano 4. Candidate path found in Sam's Chrome 157.0.8103.79:
  `chrome://flags/#gemma4-for-built-in-ai` ("Gemma 4 for Built-in AI": makes all built-in AI APIs, Prompt included,
  use the Gemma 4 model), plus `#on-device-model-speculative-decoding` (also enables Gemma 4) and `#decisions-api`
  (runs Gemma 4 on the CPU). All were at Default. Whether "Gemma 4" in Chrome is what the rules call "Gemini Nano 4" is
  not confirmed. Answer relayed by Sam (Nov 19) from a Firebase reply to a question about Chrome showing
  `nano_v3_gpu_high_tier_model`: using the on-device model through the Firebase AI Logic SDK is fine even if Chrome
  provides Nano v3; the Gemma 4 flag may be needed to get the newer model. This is a relayed reply, not the rules text
  or a contest-organizer ruling. The Gemma 4 re-run is in the section above, with Nano v3 as the baseline.
- Spec/roadmap conflicts noticed: none for this card. Spec Section 6 names `initializeDeviceModel()` without its receiver.
