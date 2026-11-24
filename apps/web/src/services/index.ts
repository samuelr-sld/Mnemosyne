import type { Services } from '@hybrid/contracts';
import { ensureAppCheck } from '../ai/firebase';
import { initializeLocalModel, runCloudCapable, runLocalOnly } from '../ai/hybridRouter';
import { db } from '../memory/db';
import { createEmbedder } from '../memory/embedClient';
import { createMemoryService } from '../memory/memoryService';
import { retrieve } from '../memory/retrieval';
import { mockServices } from '../mocks';
import { createAskService } from './askService';
import { createEgressService } from './egressService';
import { rehydrate } from './rehydrate';
import { createSynthesizeService } from './synthesizeService';

// Mock/real switch (contracts-v1 Services). Set VITE_USE_MOCKS=true for all mocks. Otherwise each service that is
// real is used and the rest stay mocks until their cards land. Real so far: memory (P1-BE-06), ask local path (P1-BE-08),
// egress and synthesize (P2-BE-03).
const useMocks = import.meta.env.VITE_USE_MOCKS === 'true';

const embed = createEmbedder();

const nano = async (p: string, schema?: object) => (await runLocalOnly(p, schema)).text;
const egress = createEgressService({
  db,
  nano,
  runCloud: (p) => runCloudCapable(p, 'ONLY_IN_CLOUD'),
  rehydrate: (t) => rehydrate(db, t),
  // Warm the App Check token when the gate opens (G2), online only: offline must make zero requests. A failure here is
  // not fatal; approve() surfaces it when the user actually sends.
  warm: () => {
    if (navigator.onLine) ensureAppCheck().catch(() => {});
  },
});

export const services: Services = useMocks
  ? mockServices
  : {
      ...mockServices,
      memory: createMemoryService({ db, nano, embed }),
      ask: createAskService({ retrieve: (q, threshold) => retrieve({ db, embed }, q, threshold), runLocal: (p) => runLocalOnly(p), initModel: initializeLocalModel }),
      egress,
      synthesize: createSynthesizeService({ db, egress }),
    };
