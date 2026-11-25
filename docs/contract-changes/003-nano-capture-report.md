# Contract change 003: report the Nano pass result of a capture (APPROVED, placement A)

Status: APPROVED 2026-11-25 with placement A (Sam delegated the approval to the Architect). Implemented in branch
`contract-003-impl`.

Sources: spec 7.1 ("Degraded mode"), invariant 8 (the Trace shows real pipeline events only), Architect entry of 2026-11-25.

## Why

`protection: 'rules_only'` does not say why. A Nano pass that was never run and one that failed look the same, so Capture
labels both "Skipped", which hid the `kErrorUnknown` failure. FE needs to show "Failed, stored rules only" with the reason.
`CaptureProgress` has no field for it, and `nanoPass` already knows the answer (`error`, and the chunk counts).

## Change (additive)

```ts
export interface NanoReport {
  status: 'done' | 'skipped' | 'failed';
  error?: string; // set when status is 'failed' or 'skipped'
}

export interface MemoryItem {
  // ...existing fields
  nano?: NanoReport; // absent on memories stored before this change, and in mocks that do not set it
}
```

| status | Meaning | `protection` |
| --- | --- | --- |
| `done` | every chunk was answered with usable JSON | `full` |
| `skipped` | the model was not available, so no chunk was run (no Prompt API, `downloadable`, `downloading`) | `rules_only` |
| `failed` | the model was run and did not finish: a call still threw after the retries, a timeout, or unusable JSON | `rules_only` |

`error` is a short technical reason, at most 200 characters: the error name and message (for example
`UnknownError: kErrorUnknown`), or `invalid JSON from 1 of 12 chunks`. A `failed` pass can still have suggestions from the
chunks that succeeded.

## Where the report goes

- **A (recommended): on `MemoryItem`.** `add()` already resolves with it, so Capture reads the result from what it has. It
  also covers extension captures from `InboxService.sync()`, which have no progress callback, and it survives a reload, so
  the Vault can explain a "Rules only" badge.
- **B: on the last `nano` event of `CaptureProgress`.** Nothing is stored. It misses extension captures and is gone after a
  reload.

## Privacy

`error` is stored only in IndexedDB and shown only locally. An error message comes from the browser or the SDK and could
repeat part of the input, so it is treated like `rawText`: it must never enter an egress payload, a Safe Copy, an
`EgressLog` or the console.

## Impact if A is approved

- BE: `packages/contracts` (one type, one optional field), `nanoPass.ts` (name the invalid JSON reason), the nano runner
  (give "not available" its own error name so `skipped` and `failed` can be told apart), `ingest.ts` (set the field). No
  Dexie version bump: the field is not indexed. Tests for the three statuses.
- FE: the Capture stage label and reason; optionally the Vault. A missing field keeps today's behaviour.
- Existing rows are not migrated.

## Decisions (2026-11-25)

1. Placement A: `MemoryItem.nano`. Placement B is not built.
2. As defined in the table above, invalid JSON counts as `failed`.
3. The FE copy is FE's choice. This note's recommendation stands: fixed copy "Failed, stored rules only", with the error
   string as secondary detail.

As built: when the model stops being available after at least one chunk ran, the status is `failed`.
