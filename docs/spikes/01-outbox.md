# Spike 1: MV3 outbox relay (card P0-BE-02)

> The spike code under `spikes/` was removed after the spike; it is in git history before the `cleanup` branch.

Status: built. The service-worker logic passes a scripted check against a fake `chrome` API (agent-run). Everything that needs
real Chrome is `TODO(Sam)`. Nothing below was observed in a real browser by the agent.

Spec: Section 5.1 (write-only outbox), Table 6 (messages), Table 7 (permissions). Guardrail G7 (`sender.origin` on every external message).

## What it does

| Message | From | Handler | Result |
| --- | --- | --- | --- |
| `capture` `{ type, kind, text, siteUrl, title }` | inside the extension only (`sender.id` must be this extension) | `chrome.runtime.onMessage` and the "Remember this" context-menu item | appends an `OutboxItem` (id, capturedAt added by the worker) to `chrome.storage.session` key `outbox` |
| `drain` `{ type }` | web app | `chrome.runtime.onMessageExternal`, origin allow-list `http://localhost:5173` | `{ ok: true, items }`; deletes nothing |
| `ack` `{ type, ids }` | web app | same | removes those ids, `{ ok: true, removed }`; idempotent |

Anything else from the web returns `{ ok: false, error: 'bad_request' }`; a disallowed origin returns `{ ok: false, error: 'forbidden' }`.
There is no read, search or query message. Two gates apply to web callers: `externally_connectable` in the manifest (Chrome blocks other
origins before the worker runs) and the allow-list inside the worker.

## Run the scripted check (agent-run, passed)

```
cd apps/extension
npm install --no-package-lock
npm run build
npm run test:outbox
```

It covers: internal capture accepted; capture from another extension, empty text and a bad `kind` rejected; drain from
`http://evil.example`, `http://127.0.0.1:5173`, `http://localhost:5174`, `https://localhost:5173` and a missing origin rejected;
drain does not delete; ack from a bad origin deletes nothing; ack removes the item and is idempotent; 20 concurrent captures
alongside an ack are all kept (this check fails if the worker's serialising lock is removed); the context-menu path captures.

## Manual steps for Sam (real Chrome)

1. Build: `cd apps/extension && npm install --no-package-lock && npm run build` (creates `dist/serviceWorker.js`).
2. `chrome://extensions`, Developer mode on. If the extension from card 1 is loaded, click its reload icon; otherwise "Load unpacked" and
   pick `apps/extension/`. Confirm the ID is `hobeaekohanfaoelehgjplnkglpodlbm` and there is no "Errors" button.
3. Click the "service worker" link on the card to open its DevTools console. Leave it open.
4. At the repo root copy `.env.example` to `.env.local` (the value is the public extension ID, not a secret).
5. `cd spikes/01-outbox && npm install --no-package-lock && npm run dev`, then open `http://localhost:5173`. The ID field should be filled.
6. Make a dummy item: on any normal web page select some text, right-click, choose "Remember this".
7. In the service-worker console run `(await chrome.storage.session.get('outbox'))` and confirm one item with your text.
8. Happy path on `http://localhost:5173`: press 1 (drain): expect `ok: true` and your item. Press 3 (drain again) before acking: the item is still there.
   Press 2 (ack): expect `removed: 1`. Press 3 again: expect `items: []`. Re-run the step 7 command: the outbox is empty.
9. Rejected origin: open `http://127.0.0.1:5173` (same page, different origin) and press 1. Expect a "blocked" or `lastError` result, never
   items. Capture another item first so a leak would be visible.
10. Optional persistence: capture an item, wait about a minute (the worker goes idle), drain: the item should still be there.
    Close all Chrome windows, reopen: the outbox should be empty (session storage is memory-only).

## Results (TODO(Sam))

| # | Check | Result |
| --- | --- | --- |
| 2 | Extension loads, correct ID, no errors | Loaded unpacked from `apps/extension/` after `npm run build`; the relay worked, so it loaded. ID reported by Sam as `hobeaekohanfaoelehgjplnkglpodlbm` (matches). No "Errors" button. A "Warnings" button appeared while `key.pem` was inside `apps/extension/`; Sam moved `key.pem` out of the repo and the warnings went away. No `.env*` file was in the extension folder (Sam checked) |
| 6 to 7 | "Remember this" adds an item to `chrome.storage.session` | Pass: `get('outbox')` returned one item (selection from code.org page) |
| 8 | drain on localhost:5173 returns the item and deletes nothing | Pass: `ok: true`, item with id, kind `selection`, siteUrl, title, text, capturedAt. Sam reports a second drain before ack kept the item |
| 8 | ack deletes it; second drain empty | Pass per Sam ("all steps worked as intended"); exact ack and empty-drain log text not pasted |
| 9 | call from `http://127.0.0.1:5173` is rejected (exact message) | Pass per Sam; exact message not pasted. An earlier drain showed "chrome.runtime.sendMessage is not available on this origin" before the extension was reachable from the page |
| 10 | survives worker idle; cleared when Chrome closes | TODO(Sam) |

Acceptance (roadmap P0-BE-02): a dummy item drains to localhost:5173 and is deleted on ack; a call from any other origin is rejected.
Verified by agent: the logic only (scripted check). Needs Sam: the real-Chrome rows above.

## Notes

- The "other origin" test in step 9 is rejected by Chrome itself (the page does not get `chrome.runtime.sendMessage`), which tests the
  manifest gate. The worker's own allow-list is exercised only by the scripted check, because Chrome never delivers a message
  from an unlisted origin. If you want a real-Chrome test of the second gate, add `http://127.0.0.1:5173/*` to `externally_connectable`
  temporarily and repeat step 9: the worker should answer `forbidden`. Revert afterwards.
- `OutboxItem` is declared locally in `serviceWorker.ts` to match spec Section 8, because `packages/contracts` does not exist yet
  (P0-BE-04). Import it from there once it does; the contract freeze (G8) applies then.
- `@types/chrome` was added as a dev dependency of `apps/extension` (type checking only). It is not in the Stack list.
- The context-menu item "Check against my memory" (spec Table 7) is not part of this spike.
- The allow-list holds only the localhost origin; add the production origin to both the worker and `externally_connectable` when
  the Hosting URL is known.
- The manifest now has `background.service_worker` = `dist/serviceWorker.js`, so load the `apps/extension/` folder (not `dist/`).
  `dist/` is gitignored and must be built first.
