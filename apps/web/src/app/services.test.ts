import type { CaptureStage } from '@hybrid/contracts';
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

    expect(services.egress).toBe(mockServices.egress);
    expect(services.synthesize).toBe(mockServices.synthesize);
    expect(services.inbox).toBe(mockServices.inbox);
    expect(services.graph).toBe(mockServices.graph);
  });

  it('reports inbox absent in real mode until P2-BE-06 lands', async () => {
    await expect(services.inbox.status()).resolves.toEqual({ installed: false, pending: 0 });
  });

  it('handles unavailable Prompt API cleanly on real AskService', async () => {
    expect('LanguageModel' in globalThis).toBe(false);
    await expect(services.ask.localStatus()).resolves.toBe('unavailable');
    await expect(services.ask.enableLocal()).resolves.toBe('unavailable');
    await expect(services.ask.askLocal('test question')).rejects.toThrow(/not ready/i);
  });

  it('emits parse stage and rejects cleanly on PDF capture until P1-BE-03 merges', async () => {
    const stages: CaptureStage[] = [];
    const pdf = new File(['%PDF-1.4'], 'sample.pdf', { type: 'application/pdf' });

    await expect(
      services.memory.add({ type: 'pdf', file: pdf }, (p) => {
        stages.push(p.stage);
      })
    ).rejects.toThrow(/PDF parsing is not available yet/i);

    expect(stages).toEqual(['parse']);
  });
});
