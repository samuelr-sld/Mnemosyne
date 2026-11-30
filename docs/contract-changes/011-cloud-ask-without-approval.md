# Contract change 011: cloud Ask without a per-request approval

Status: APPROVED by Sam 2026-11-30 (confirmed in the BE chat, with "hide unasked names").
Supersedes the per-request approval in invariant 5 and spec 4.4, for cloud Ask only.

## Why

Sam wants one privacy question, at save time (010). A second card on every cloud Ask is not wanted.

## Change

No type change in `packages/contracts`. The Ask view calls `egress.prepare()` and, when it returns `ready`, calls
`egress.approve()` at once. `blocked` (a flagged memory) still needs the explicit acknowledgement.

For `purpose: 'cloud_ask'`, `prepare()` now hides by default:

- every Nano finding on the question and on earlier chat turns,
- every unanswered Nano finding stored with an attached note,
- every value already in the registry,
- as before, every rules match.

Values the user chose to keep when saving an attached note are sent. Every `EgressSuggestion` of a cloud Ask has
`redacted: true`. The assembled payload is still re-scanned and the `EgressLog` row is still written before the send.
Synthesize and Safe Copy are unchanged.

## What is given up

- Nobody sees the payload before it is sent. It can be read afterwards in the reply's trace and the egress log.
- A detail that detection misses is sent. With Nano unavailable, a new name in the question, or in a note saved
  without Nano, is not detected.

## Privacy claim

"Nothing leaves the device without local scrubbing. You choose what's kept when you save."
