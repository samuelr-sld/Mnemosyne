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
