# Contract change 007: AskService.limits()

Status: PROPOSED 2026-11-27. Sam approves it by merging.

## Why

Remote Config can now change the turns per chat and the earlier exchanges the model sees (`docs/remote-config.md`). The
UI hardcodes both ("N of 10 turns", "Model reads last 3 grounded exchanges") and caps `turnsLeft()` at 10, so with any
other limit it would show wrong counts.

## Change

- New type `ChatLimits { maxChatTurns: number; historyTurns: number }`.
- `AskService` gains `limits?(): ChatLimits`. Optional only until the mock has it; absent means 10 and 3.
- `history()` returns up to `limits().historyTurns` exchanges (was always 3). This also sets the history the gate adds to
  a cloud ask. Supersedes the fixed numbers in 004 and 005.
- `turnsLeft()` never goes below 0. A saved chat longer than a lowered limit is full.

## Behaviour

The values can change once, shortly after startup, when a fetch activates. There is no change event: read `limits()` when
rendering rather than storing it.

## FE

Replace the `MAX_CHAT_TURNS` constant in `askHelpers.ts` (and its use in `AskView.tsx` and `ChatListPanel.tsx`) and the
"last 3" text with `ask.limits?.()`, falling back to 10 and 3. Until then, leave the console values at their defaults. A
chat in the list can hold more turns than the current limit.
