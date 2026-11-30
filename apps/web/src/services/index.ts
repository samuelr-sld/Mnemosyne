import type { Services } from '@hybrid/contracts';
import { ensureAppCheck } from '../ai/firebase';
import { initializeLocalModel,runCloudCapable, runLocalOnly, warmLocalModel } from '../ai/hybridRouter';
import { chatLimits, loadRemoteConfig } from '../ai/remoteConfig';
import { db } from '../memory/db';
import { createEmbedder } from '../memory/embedClient';
import { createMemoryService, scanCapture } from '../memory/memoryService';
import { NANO_UNAVAILABLE } from '../memory/nanoPass';
import { retrieve } from '../memory/retrieval';
import { mockServices } from '../mocks';
import { createAskService } from './askService';
import { createEgressService } from './egressService';
import { createGraphService } from './graphService';
import { createExtensionSend, createInboxService } from './inboxService';
import { createNetworkStatus } from './network';
import { nanoStatus } from './nanoStatus';
import { rehydrate } from './rehydrate';
import { createSynthesizeService } from './synthesizeService';

// Mock/real switch (contracts-v1 Services). Set VITE_USE_MOCKS=true for all mocks. Otherwise every service is real:
// memory (P1-BE-06), ask local path (P1-BE-08), egress and synthesize (P2-BE-03), inbox (P2-BE-06), graph (P3-BE-02).
const useMocks = import.meta.env.VITE_USE_MOCKS === 'true';

const embed = createEmbedder();

// While Chrome is still downloading the model the SDK call never settles, and nanoPass only degrades to rules-only on a
// throw. So read nanoStatus() first, the same value the UI shows, and throw unless the model is ready.
// The timeout is a backstop, far above the measured p95 of about 11 s per chunk.
// shortcut: a timed-out call is abandoned, not aborted; pass an AbortSignal through runLocalOnly if that costs anything.
export function createNanoRun(timeoutMs = 60_000) {
  const run = async (p: string, schema?: object) => {
    const state = await nanoStatus();
    if (state !== 'ready') {
      throw Object.assign(new Error(`On-device model is not available (${state}).`), { name: NANO_UNAVAILABLE });
    }
    return (await runLocalOnly(p, schema)).text;
  };
  return (p: string, schema?: object) =>
    new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('On-device model timed out.')), timeoutMs);
      run(p, schema).then(resolve, reject).finally(() => clearTimeout(timer));
    });
}

const nano = createNanoRun();
// In idle time and never awaited, so neither the page nor a capture waits for it.
const warmNano = () =>
  requestIdleCallback(() => {
    nanoStatus()
      .then((state) => (state === 'ready' ? warmLocalModel() : undefined))
      .catch((e: Error) => console.warn('on-device warm-up failed: ' + e.name));
  });
const ask = createAskService({ chats: db.chats, limits: chatLimits,status: nanoStatus, hasNotes: async () => (await db.memories.filter((m) => !m.injectionFlag).count()) > 0, retrieve: (q, threshold) => retrieve({ db, embed }, q, threshold), runLocal: (p) => runLocalOnly(p), initModel: (onProgress) => initializeLocalModel(onProgress).then(() => void warmNano()) });
const network = createNetworkStatus();
const egress = createEgressService({
  db,
  nano,
  runCloud: (p) => network.watch(() => runCloudCapable(p, 'ONLY_IN_CLOUD')),
  rehydrate: (t, gateAliases) => rehydrate(db, t, gateAliases),
  chat: ask.chat,
  // Warm the App Check token when the gate opens (G2), online only: offline must make zero requests. A failure here is
  // not fatal; approve() surfaces it when the user actually sends.
  warm: () => {
    if (navigator.onLine) ensureAppCheck().catch(() => {});
  },
});

const memory = createMemoryService({ db, nano, embed });
const inbox = createInboxService({
  send: createExtensionSend(import.meta.env.VITE_EXTENSION_ID),
  has: async (id) => !!(await db.memories.get(id)),
  list: () => memory.list(),
  add: (input, committed, scanned) => memory.addCaptured(input, committed, scanned),
  decisions: { table: db.decisions, scan: (text) => scanCapture(text, nano), memory },
});

// Drain when the app opens and every time its window regains focus (spec 4.2). Without the extension this does nothing.
if (!useMocks && typeof window !== 'undefined') {
  const drain = () => void inbox.sync().catch((e: Error) => console.warn(e.message));
  window.addEventListener('focus', drain);
  drain();
  // Load the worker, WASM and MiniLM while the page can still reach them, so a first Ask made offline works.
  embed(['warm-up']).catch((e: Error) => console.warn(e.message));
  // Not awaited: the defaults apply until it settles. It makes no request while offline.
  loadRemoteConfig().catch((e: Error) => console.warn('remote config not loaded: ' + e.message));
  // shortcut: a download still running at app start is not warmed when it finishes, unless this tab started it.
  warmNano();
}

export const services: Services = useMocks
  ? mockServices
  : {
      memory,
      ask,
      egress,
      synthesize: createSynthesizeService({ db, egress }),
      inbox,
      graph: createGraphService({ db }),
      network,
    };
