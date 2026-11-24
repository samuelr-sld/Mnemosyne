import { clientsClaim } from 'workbox-core';
import { createHandlerBoundToURL, precacheAndRoute, cleanupOutdatedCaches } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';

// The tsconfig uses the DOM lib, so declare only what this file touches instead of pulling in the webworker lib.
declare const self: { __WB_MANIFEST: Array<string | { url: string; revision: string | null }>; skipWaiting(): Promise<void> };

// Invariant 7: the shell, ONNX WASM, MiniLM weights and the pdf.js worker are precached; nothing is fetched from a CDN.
void self.skipWaiting();
clientsClaim();
cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);
// SPA routes (/capture, /ask, ...) resolve to the cached shell so a reload works offline.
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html')));
