import { describe, expect, it } from 'vitest';
import { mockServices } from '../mocks';
import { isMockMode, services } from './services';

describe('app/services real-service switch (P1-FE-05)', () => {
  it('wires real memory and ask services from services/index.ts while preserving mock fallbacks for Phase 2/3', () => {
    expect(isMockMode).toBe(false);

    expect(services.memory).not.toBe(mockServices.memory);
    expect(services.ask).not.toBe(mockServices.ask);

    expect(typeof services.memory.add).toBe('function');
    expect(typeof services.memory.list).toBe('function');
    expect(typeof services.memory.detections).toBe('function');
    expect(typeof services.memory.clearInjectionFlag).toBe('function');
    expect(typeof services.memory.remove).toBe('function');
    expect(typeof services.memory.subscribe).toBe('function');

    expect(typeof services.ask.localStatus).toBe('function');
    expect(typeof services.ask.enableLocal).toBe('function');
    expect(typeof services.ask.retrieve).toBe('function');
    expect(typeof services.ask.askLocal).toBe('function');
    expect(typeof services.ask.newConversation).toBe('function');

    expect(services.egress).not.toBe(mockServices.egress); // real since P2-BE-03
    expect(services.synthesize).not.toBe(mockServices.synthesize);
    expect(services.inbox).not.toBe(mockServices.inbox); // real since P2-BE-06
    expect(services.graph).not.toBe(mockServices.graph); // real since P3-BE-02
  });
});
