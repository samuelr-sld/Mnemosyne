import { createContext, useContext } from 'react';
import type { Services } from '@hybrid/contracts';
import { services } from '../services';

export { services };

export const isMockMode = import.meta.env.VITE_USE_MOCKS === 'true';

export const ServicesContext = createContext<Services>(services);

export function useServices(): Services {
  return useContext(ServicesContext);
}
