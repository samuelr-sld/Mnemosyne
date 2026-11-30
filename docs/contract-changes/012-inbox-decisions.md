# Contract change 012: extension captures save themselves unless they need a decision

Status: PROPOSED 2026-11-30. Requested in the Architect's NEXT STEPS marked "approved by Sam". Sam approves this note by
merging.

## Change (additive)

- `PendingDecision { id, title, text, siteUrl, capturedAt, findings: PrivacyChoice[], hiddenAutomatically, flagged }`
- `InboxService.pendingDecisions?()`, `resolve?(id, choices)`, `discard?(id)`, `subscribe?(listener)`. Optional only until
  the mock has them.
- Not in the contract: a Dexie `decisions` table (database version 3, additive).

## Behaviour

- On drain every capture is scanned (rules and Nano). Nothing to ask and not flagged: saved at once, secrets and ids
  replaced.
- Personal details (the 010 choices), or a possible prompt injection: not saved. The raw capture waits in `decisions`, on
  this device only, and is acked after it is stored there. No memory, chunk or registry entry exists yet.
- `resolve` saves it with the choices. A finding with no choice is hidden. The injection flag stays on the saved memory
  (D12): saving is not the review that clears it. `discard` deletes it for good.
- `sync()` returns only the captures it saved.
- With Nano unavailable, names are not detected, so a capture whose only personal detail is a name saves at once.
