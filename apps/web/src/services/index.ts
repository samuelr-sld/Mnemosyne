import type { Services } from '@hybrid/contracts';
import { runLocalOnly } from '../ai/hybridRouter';
import { db } from '../memory/db';
import { createEmbedder } from '../memory/embedClient';
import { createMemoryService } from '../memory/memoryService';
import { mockServices } from '../mocks';

// Mock/real switch (contracts-v1 Services). Set VITE_USE_MOCKS=true for all mocks. Otherwise each service that is
// real is used and the rest stay mocks until their cards land. Real so far: memory (P1-BE-06).
const useMocks = import.meta.env.VITE_USE_MOCKS === 'true';

export const services: Services = useMocks
  ? mockServices
  : { ...mockServices, memory: createMemoryService({ db, nano: async (p, schema) => (await runLocalOnly(p, schema)).text, embed: createEmbedder() }) };
