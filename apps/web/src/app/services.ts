import { createContext, useContext } from 'react';
import type { Services } from '@hybrid/contracts';
import { mockServices } from '../mocks';

// Proposal for FE-owned services access:
// Re-exports mockServices until BE delivers apps/web/src/services/index.ts (roadmap Section 4 rule 2).
export const services: Services = mockServices;

export const ServicesContext = createContext<Services>(services);

export function useServices(): Services {
  return useContext(ServicesContext);
}
