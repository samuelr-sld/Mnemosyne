import type { Services } from '@hybrid/contracts';
import { createMockServices } from './mockServices';

export const mockServices: Services = createMockServices();
export { createMockServices } from './mockServices';
export { MockScenarioControls } from './MockScenarioControls';
export {
  getMockScenarios,
  resetMockScenarios,
  subscribeMockScenarios,
  updateMockScenarios,
  type MockScenarioState,
} from './scenarios';
