# Contract change 001: ShieldResult and the six service interfaces (APPROVED by Sam)

Status: approved by Sam, applied to `packages/contracts/src/index.ts`, committed in P0-BE-04 (`16402f7`) and tagged `contracts-v1`. Both lanes are on `main` with it.

Sources: spec Sections 4.4, 7.1, 7.2, 8.2, Table 8; roadmap Section 4 rule 1 and cards P1-FE-01 to 05, P2-FE-01 to 05,
P1-BE-06/08, P2-BE-01/02/04/06, P3-BE-02; Spike 0 note (`docs/spikes/00-nano.md`).
The spec defines no method signatures, so every signature is derived from what a card says the UI or service does.

## What is in the draft

| Type | Derived from |
| --- | --- |
| `Finding`, `Detection`, `ShieldResult` | Spec 7.1 steps 1 to 6 and Section 10 item 2 (offsets); G4; P1-FE-02 (Vault highlights align with Shield offsets) |
| `MemoryService` | P1-FE-01 (Capture, progress states), P1-FE-02 (Vault, Review and Clear Flag), P1-BE-06 (background title job) |
| `AskService` | P1-BE-08 (`localAvailable` flag), P1-FE-03 (Enable on-device AI), spec 4.4, D17 |
| `EgressService`, `RehydratedText` | Spec 7.2, G5, G6, P2-BE-01/02, P2-FE-01 (Approve disabled while re-scan findings exist), P2-FE-02 |
| `SynthesizeService` | P2-BE-04, P2-FE-03 (blocking acknowledgement for flagged memories) |
| `InboxService` | P2-BE-06 (drain, ack after commit, not-installed detection), P2-FE-05 |
| `GraphService` | Spec 8.2, P3-BE-02 |
| `Services` | Roadmap rule 2 (`services/index.ts` mock/real switch) |

Rules the draft encodes:

- No method accepts raw text on a cloud path. Cloud answers exist only as `EgressService.approve` (invariant 5); `AskService` has no cloud method.
- Flagged memories return `{ status: 'blocked' }` until the caller passes `acknowledgedFlagged` (invariant 5), instead of throwing.
- Offsets are UTF-16 code units, start inclusive and end exclusive, so the FE can `slice` directly.
- Failures (offline, cloud error, Nano not ready) reject with `Error`. No typed error union in v1.

## Decisions

1. `inferenceSource` keeps the uppercase `'ON_DEVICE' | 'IN_CLOUD'`; `hybridRouter.ts` normalizes the SDK's lowercase values.
2. `detections(id)` stays an on-demand method, so `list()` never carries offsets. Storage is the BE's call at P1-BE-01;
   preferred: store them (about 60 bytes each, so about 1 KB for a memory with 20), because stored offsets match exactly what was redacted.
3. `SynthesizeService.prepare` kept: it owns the synthesis instruction and the offline-disabled rule, so the UI cannot bypass them.
4. "Use cloud answers by default" is an FE-local preference; no service method.
5. Added: `GuardFinding` (return type of `scanForGuard`, which is `Finding` plus a suggested placeholder; `aliasForClipboard` returns `string`)
   and `MemoryService.remove`. Deferred, to be added by a later note if needed: `TraceEvent` (P1-FE-04 builds the strip from `InferenceResult`).
6. `File` is used in `CaptureInput`; the `DOM` lib was added to the root `tsconfig.json`.
7. The two-line summary of the prior exchange stays inside `AskService`; added `newConversation()` for a "New chat" action.

## Next

Done: committed, tagged `contracts-v1`, FE rebased on it (G8). Any further change needs a new note in this folder.
