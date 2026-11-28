# Contract change 009: Services.network

Status: PROPOSED 2026-11-28. Sam approves it by merging.

## Why

Cloud requests failed while `navigator.onLine` stayed true, so the header and Trace said "Online" and "Improve with cloud"
stayed enabled. Why `onLine` stayed true is not confirmed.

## Change

- New type `NetworkStatus { isOffline(): boolean; subscribe(listener: () => void): Unsubscribe }`.
- `Services` gains `network?: NetworkStatus`. Optional only until the mock has it; absent means use `navigator.onLine`.
- `EgressService.approve()` (Synthesize sends through it too): when the cloud call fails at the network level, it rejects
  with `Offline: cloud calls are unavailable.` (the original error is its `cause`). HTTP errors from a reached server,
  such as a quota or App Check refusal, are unchanged.

## Behaviour

- `isOffline()` is true when `navigator.onLine` is false, or for 30 seconds after a cloud call failed at the network
  level. A successful cloud call or the browser `online` event clears it early.
- The 30 seconds exist so the state cannot stick: the app sends no probe request, so only a new user-approved call can
  tell whether the network is back. After they pass, `isOffline()` is false again even if the network is still down, and
  the next failure sets it again.
- `subscribe` fires when the state changes, and on the browser's `online` and `offline` events.
- A failed send keeps the draft and its egress log row (the row is written before the send). Approving again sends again
  and writes a new row.

## FE

Drive `isOffline` in `App.tsx` from `services.network`: initial value `isOffline()`, then `subscribe`. Fall back to the
current `navigator.onLine` events when `network` is absent.
