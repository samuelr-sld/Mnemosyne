import type { LocalStatus, Unsubscribe } from '@hybrid/contracts';

export interface MockScenarioState {
  localStatus: LocalStatus;
  slowCaptureProgress: boolean;
  simulateNanoFailure: boolean;
  forceUnresolvedFindings: boolean;
  simulateOffline: boolean;
  simulateCloudError: boolean;
  includeUnknownPlaceholders: boolean;
  extensionInstalled: boolean;
  inboxPendingCount: number;
}

const DEFAULT_SCENARIOS: MockScenarioState = {
  localStatus: 'ready',
  slowCaptureProgress: false,
  simulateNanoFailure: false,
  forceUnresolvedFindings: false,
  simulateOffline: false,
  simulateCloudError: false,
  includeUnknownPlaceholders: false,
  extensionInstalled: true,
  inboxPendingCount: 2,
};

let currentState: MockScenarioState = { ...DEFAULT_SCENARIOS };
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function getMockScenarios(): MockScenarioState {
  return { ...currentState };
}

export function updateMockScenarios(patch: Partial<MockScenarioState>): MockScenarioState {
  currentState = { ...currentState, ...patch };
  notify();
  return getMockScenarios();
}

export function resetMockScenarios(): MockScenarioState {
  currentState = { ...DEFAULT_SCENARIOS };
  notify();
  return getMockScenarios();
}

export function subscribeMockScenarios(listener: () => void): Unsubscribe {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
