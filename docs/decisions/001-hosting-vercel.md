# Decision 001: host the web app on Vercel

Date: 2026-11-26. Decided by Sam (posted on the board by the Architect).

## Decision

The PWA is hosted on Vercel instead of Firebase Hosting. The hackathon rules allow any host as long as Firebase AI Logic and
App Check are used, and both stay: generative calls go through `firebase/ai`, and the live build attests with reCAPTCHA
Enterprise only. The App Check debug token is used by the dev server only. The product name is Mnemosyne.

## What this overrides

- Spec v3.2: the stack line ("deployed to Firebase Hosting as a PWA"), the other mentions of Firebase Hosting, and Table 10,
  "App delivery". Read that row as: Vercel, HTTPS with managed certificates. Status: Protected.
- Roadmap v3.3, card P3-BE-03: "Firebase Hosting deploy" becomes a Vercel deploy. The acceptance criterion (the production URL
  drains the extension outbox) is unchanged.
- The stack line and the `firebase deploy` command in `CLAUDE.md` and `GEMINI.md` (not edited by this note).

The spec and roadmap text files are left as written.

## Production address: settled

The production address is `https://mnemosyne-zeta.vercel.app`, assigned by Vercel to our project (Sam, 2026-11-26). It is the
only Vercel origin in the extension.

The decision first named `https://mnemosyne.vercel.app`. On 2026-11-26 that address already served an unrelated project (a
desktop notifier download page). `*.vercel.app` names are shared by all Vercel users. The extension must not allow an origin we
do not control, because an allowed origin can read and delete the captured text waiting in the outbox. So that address stays in
no allow-list, and `test:outbox` checks that it is refused, together with look-alikes of both addresses.

## Consequences

- `vercel.json` holds the build settings, the SPA rewrite and the cache headers.
- `firebase.json`, `.firebaserc` and the two Firebase origins in the extension are kept.
- The rewrite leaves out `/assets/`, `/models/` and `/ort/`, so a missing file is a 404 and never `index.html`.
