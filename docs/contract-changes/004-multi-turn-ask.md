# Contract change 004: one multi-turn Ask conversation (version 2, PROPOSED; this is the version Sam's merge approves)

Version 1 merged with PR #77 and recorded on-device answers only. This version replaces it.

Sources: spec 4.4 (Ask), routing table 8, invariants 5 and 6 (G5, G6), D12. The spec describes a single-turn request with a
two-line summary of the prior exchange. Sam decided on 2026-11-27: the last 3 exchanges, with on-device and cloud turns as
one conversation.

## Change

```ts
export interface AskExchange {
  question: string;
  answer: string; // real values; a cloud answer is stored restored
  citationIds: string[]; // memory ids, deduplicated
  source: 'ON_DEVICE' | 'IN_CLOUD';
}

export interface AskService {
  // ...existing methods
  history?(): AskExchange[]; // last 3, oldest first, a copy
}
```

- `newConversation()` keeps its shape and is "New chat": it clears the history, and an answer still in flight on either
  path (including a gate prepared before it) is not recorded.
- `history` is optional only because the FE mock does not have it yet. The real service always has it.
- `EgressRequest`, `EgressPreview` and `EgressService` keep their shapes.

## What is recorded

- `askLocal` answers with notes behind them.
- Approved `cloud_ask` answers with notes behind them (`memoryIds` not empty). `citationIds` are those memory ids.
- A cloud answer whose question is already in the history ("Improve with cloud") replaces that entry in place. Matching is
  by question text, so a new cloud ask that repeats a question verbatim replaces it too. If the on-device turn has already
  left the history, the cloud answer is added as the newest.
- Not recorded: answers with no notes, answers built on an acknowledged flagged memory (D12), failed or cancelled sends,
  synthesis.
- In memory only, empty after a reload.

## What leaves the device

- Only through the gate. For `purpose: 'cloud_ask'`, `prepare` adds the history itself, before the current question. The
  caller never passes it. An improved question and the turns after it are left out. `synthesis` gets no history.
- Every earlier turn, including restored cloud answers, is sanitized like the question: hard tier redacted, new soft-tier
  values listed in `suggestions` and left in the payload until the user accepts.
- When history is in the payload, every value already in the entity registry is pre-redacted (`redacted: true`, can be
  dismissed).
- On approve of a `cloud_ask`, a soft value the user accepted or removed is added to the registry. That first send may use
  `[GATE_PERSON_n]`; later ones use `[PERSON_n]`.

## Behaviour change in `approve`

`EgressResult.answer` now has the drawer's `[GATE_*_N]` aliases already restored, along with registry placeholders. The
service learns each alias from the `edit` call in which one suggested span is swapped for the token. A token typed by hand is
not learned and stays flagged as unknown.
