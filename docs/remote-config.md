# Remote Config

Code: `apps/web/src/ai/remoteConfig.ts`.

## Keys

| Key | Console type | Default (in code) | Accepted | Effect |
| --- | --- | --- | --- | --- |
| `cloud_model` | String | `gemini-3.5-flash-lite` | `gemini-` then 1 to 60 of `a-z 0-9 . -` | model for every cloud call |
| `max_chat_turns` | Number | `10` | whole number 1 to 50 | turns one Ask chat can hold |
| `history_turns` | Number | `3` | whole number 1 to 6 | earlier grounded exchanges in the on-device prompt and in the cloud ask payload |

A missing key or a value outside "Accepted" gives the default.

## What Sam does in the Firebase console

No key has to exist: the app runs on the defaults without any of them. To change a setting without a deploy:

1. Open the app's project, then Remote Config (under Run).
2. Add the parameters above with exactly these names, then press **Publish changes**.
3. Change `max_chat_turns` or `history_turns` from the default only after the UI reads `limits()` (contract change 007).
   Until then the UI shows wrong turn counts.
4. If the Web API key has API restrictions (Google Cloud console, Credentials), allow **Firebase Remote Config API** and
   **Firebase Installations API**. Without them the fetch fails and the app stays on the defaults.

Before changing `cloud_model`, check the name against the supported models list. Only its shape is checked here: a name
that does not exist makes cloud calls fail. App Check and the Egress gate apply to every model.

Anything in Remote Config is readable by anyone with the app. Never put a secret in it.

## Behaviour

- The fetch starts when the app opens and is not awaited. Until it finishes, the defaults (or the values activated in an
  earlier session) apply.
- Started offline, the app makes no Remote Config request and does not fetch until it is next opened.
- The SDK fetches at most once every 12 hours per browser, so a published change can take that long to arrive. To test at
  once, use a new browser profile or clear the site data (this also deletes the local memories and chats).
- The request goes to Google with a Firebase installation id and app metadata. No user content is sent. Mock mode makes
  no request.
