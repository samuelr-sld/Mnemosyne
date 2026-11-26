# HybridAI-Hackathon

## Setup

Needs Node 24 and pnpm 12.21.0. Run these from the repo root, in order:

1. `pnpm install`
2. `pnpm fetch:model` downloads the MiniLM weights, copies the ONNX WASM runtime into `apps/web/public/` and checks both against pinned hashes. Run it after `pnpm install` and before the first dev or build run: the build fails without these files.
3. Copy `.env.example` to `apps/web/.env.local` and fill in your Firebase values. Also set the companion extension's ID there, or the Inbox drain silently does nothing:

   ```
   VITE_EXTENSION_ID=hobeaekohanfaoelehgjplnkglpodlbm
   ```

4. `pnpm --filter @hybrid/web dev` for local development, or `pnpm --filter @hybrid/web build` then `pnpm --filter @hybrid/web preview`.

## Companion extension

1. Build it: `cd apps/extension`, then `npm run build` (after `pnpm install`).
2. In Chrome, open `chrome://extensions`, turn on Developer mode, click **Load unpacked** and pick `apps/extension` (the folder with `manifest.json`, not `dist`).
3. After a rebuild, reload the extension on that page.

## Deploy (Vercel)

The app is at https://mnemosyne-zeta.vercel.app (not `mnemosyne.vercel.app`, which is an unrelated project).

`vercel.json` sets the install command, build command (`pnpm fetch:model && pnpm --filter @hybrid/web build`), output directory (`apps/web/dist`), SPA rewrite and cache headers. See `docs/decisions/001-hosting-vercel.md`.

1. Import the repository in Vercel. Leave **Root Directory** at the repository root.
2. Settings > Build and Deployment > Node.js Version: **24.x**.
3. Settings > Environment Variables, **Production** scope only: `ENABLE_EXPERIMENTAL_COREPACK=1` (so Vercel uses pnpm 12.21.0), the six `VITE_FIREBASE_*` values, `VITE_RECAPTCHA_SITE_KEY` and `VITE_EXTENSION_ID`. Add `ENABLE_EXPERIMENTAL_COREPACK=1` to Preview too, so previews build with the same pnpm. **Never set `VITE_APPCHECK_DEBUG_TOKEN` in Vercel.** Leave `VITE_USE_MOCKS` unset.
4. Add `mnemosyne-zeta.vercel.app` to the reCAPTCHA Enterprise key. The extension already allows this origin. If you deploy your own copy, use your own domain there, in `externally_connectable` in `apps/extension/manifest.json` and in `ALLOWED_ORIGINS` in `apps/extension/serviceWorker.ts`. Only add a domain your Vercel project owns.
5. Only the production domain is the app. Preview deployment URLs have no Firebase settings and the extension refuses them.
