import { defineConfig } from 'vite';

// Origin must be exactly http://localhost:5173 (the externally_connectable and allow-list entry).
// Listening on 127.0.0.1 lets http://127.0.0.1:5173 serve the same page as the "other origin" test.
export default defineConfig({
  envDir: '../..', // reads VITE_EXTENSION_ID from the repo-root .env.local
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
});
