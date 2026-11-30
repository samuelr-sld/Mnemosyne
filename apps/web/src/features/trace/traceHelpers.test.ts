import { beforeEach, describe, expect, it } from 'vitest';
import { createMockServices, resetMockScenarios } from '../../mocks';
import {
  buildTraceStrip,
  formatInferenceSource,
  formatRanLine,
  formatLatencyMs,
  normalizeRequestedMode,
} from './traceHelpers';

describe('traceHelpers formatting', () => {
  it('normalizes requestedMode across lowercase SDK and uppercase mock values', () => {
    expect(normalizeRequestedMode('only_on_device')).toBe('ONLY_ON_DEVICE');
    expect(normalizeRequestedMode('prefer_on_device')).toBe('PREFER_ON_DEVICE');
    expect(normalizeRequestedMode('only_in_cloud')).toBe('ONLY_IN_CLOUD');
    expect(normalizeRequestedMode('ONLY_ON_DEVICE')).toBe('ONLY_ON_DEVICE');
    expect(normalizeRequestedMode('  only_on_device  ')).toBe('ONLY_ON_DEVICE');
    expect(normalizeRequestedMode('')).toBeNull();
    expect(normalizeRequestedMode('   ')).toBeNull();
    expect(normalizeRequestedMode(null)).toBeNull();
    expect(normalizeRequestedMode(undefined)).toBeNull();
  });

  it('formats inferenceSource honestly without mislabeling null', () => {
    expect(formatInferenceSource('ON_DEVICE')).toBe('ON_DEVICE');
    expect(formatInferenceSource('IN_CLOUD')).toBe('IN_CLOUD');
    expect(formatInferenceSource(null)).toBe('NOT_REPORTED');
    expect(formatInferenceSource(undefined)).toBe('NOT_REPORTED');
  });

  it('formats latencyMs for sub-second, multi-second, and invalid values', () => {
    expect(formatLatencyMs(0)).toBe('0 ms');
    expect(formatLatencyMs(640)).toBe('640 ms');
    expect(formatLatencyMs(1000)).toBe('1.00 s (1000 ms)');
    expect(formatLatencyMs(1735)).toBe('1.74 s (1735 ms)');
    expect(formatLatencyMs(12789)).toBe('12.79 s (12789 ms)');
    expect(formatLatencyMs(-5)).toBe('0 ms');
    expect(formatLatencyMs(Number.NaN)).toBe('N/A');
    expect(formatLatencyMs(null)).toBe('N/A');
  });
});

describe('buildTraceStrip', () => {
  it('builds idle, running, and error lifecycles across all 5 steps', () => {
    const idle = buildTraceStrip({ inference: null, status: 'idle' });
    expect(idle.lifecycle).toBe('idle');
    expect(idle.steps.map((s) => s.name)).toEqual([
      'Query',
      'Retrieve',
      'Shield',
      'Model',
      'Answer',
    ]);
    expect(idle.summary).toEqual({
      requestedMode: null,
      inferenceSource: null,
      sourceLabel: 'IDLE',
      latencyMs: null,
      latencyLabel: 'Pending',
    });

    const running = buildTraceStrip({
      inference: null,
      status: 'running',
      pendingMode: 'only_on_device',
    });
    expect(running.lifecycle).toBe('running');
    expect(running.steps[1].status).toBe('active');
    expect(running.steps[2].detail).toBe('Local only (no egress)');
    expect(running.steps[3].status).toBe('active');
    expect(running.steps[3].detail).toBe('Mode: ONLY_ON_DEVICE');

    const error = buildTraceStrip({
      inference: null,
      status: 'error',
      pendingMode: 'ONLY_ON_DEVICE',
      errorMessage: 'On-device session timed out.',
    });
    expect(error.lifecycle).toBe('error');
    expect(error.summary.sourceLabel).toBe('FAILED');
    expect(error.steps[3].status).toBe('error');
    expect(error.steps[4].status).toBe('error');
    expect(error.steps[4].meta).toBe('On-device session timed out.');
  });

  it('builds a local Ask trace from InferenceResult with citation count edge cases', () => {
    const trace = buildTraceStrip({
      inference: {
        text: 'Local answer',
        requestedMode: 'only_on_device',
        inferenceSource: 'ON_DEVICE',
        latencyMs: 640,
      },
      citationCount: 3,
    });

    expect(trace.lifecycle).toBe('done');
    expect(trace.summary).toEqual({
      requestedMode: 'ONLY_ON_DEVICE',
      inferenceSource: 'ON_DEVICE',
      sourceLabel: 'ON_DEVICE',
      latencyMs: 640,
      latencyLabel: '640 ms',
    });
    expect(trace.steps.map((s) => s.name)).toEqual([
      'Query',
      'Retrieve',
      'Shield',
      'Model',
      'Answer',
    ]);
    expect(trace.steps[1].detail).toBe('3 local chunks');
    expect(trace.steps[2].detail).toBe('Local only (no egress)');
    expect(trace.steps[3].detail).toBe('Mode: ONLY_ON_DEVICE');
    expect(trace.steps[3].meta).toBe('Source: ON_DEVICE');
    expect(trace.steps[4].detail).toBe('Latency: 640 ms');
    expect(trace.steps[4].meta).toBe('Returned on-device');

    const zeroCitations = buildTraceStrip({
      inference: {
        text: 'No context',
        requestedMode: 'only_on_device',
        inferenceSource: 'ON_DEVICE',
        latencyMs: 410,
      },
      citationCount: 0,
    });
    expect(zeroCitations.steps[1].detail).toBe('0 chunks matched');

    const singleCitation = buildTraceStrip({
      inference: {
        text: 'One chunk',
        requestedMode: 'only_on_device',
        inferenceSource: 'ON_DEVICE',
        latencyMs: 510,
      },
      citationCount: 1,
    });
    expect(singleCitation.steps[1].detail).toBe('1 local chunk');
  });

  it('builds a cloud Ask trace with redacted count and reports null inferenceSource honestly', () => {
    const cloudTrace = buildTraceStrip({
      inference: {
        text: 'Cloud answer',
        requestedMode: 'only_in_cloud',
        inferenceSource: 'IN_CLOUD',
        latencyMs: 1420,
      },
      redactedCount: 4,
    });

    expect(cloudTrace.steps[2].detail).toBe('4 redacted');
    expect(cloudTrace.steps[3].detail).toBe('Mode: ONLY_IN_CLOUD');
    expect(cloudTrace.steps[3].meta).toBe('Source: IN_CLOUD');
    expect(cloudTrace.steps[4].detail).toBe('Latency: 1.42 s (1420 ms)');
    expect(cloudTrace.steps[4].meta).toBe('Re-hydrated locally');

    const unreported = buildTraceStrip({
      inference: {
        text: 'Fallback answer',
        requestedMode: 'prefer_on_device',
        inferenceSource: null,
        latencyMs: 820,
      },
    });
    expect(unreported.summary.inferenceSource).toBeNull();
    expect(unreported.summary.sourceLabel).toBe('NOT_REPORTED');
    expect(unreported.steps[3].meta).toBe('Source: NOT_REPORTED');
    expect(unreported.steps[4].meta).toBe('Returned');
    expect(unreported.transition).toBeNull();
  });

  it('tracks ON_DEVICE to IN_CLOUD transition within one answer cycle when previousInference is provided', () => {
    const hybridTrace = buildTraceStrip({
      previousInference: {
        text: 'Local answer',
        requestedMode: 'ONLY_ON_DEVICE',
        inferenceSource: 'ON_DEVICE',
        latencyMs: 640,
      },
      inference: {
        text: 'Cloud answer',
        requestedMode: 'ONLY_IN_CLOUD',
        inferenceSource: 'IN_CLOUD',
        latencyMs: 1150,
      },
      citationCount: 2,
      redactedCount: 3,
    });

    expect(hybridTrace.transition).toEqual({
      fromSource: 'ON_DEVICE',
      toSource: 'IN_CLOUD',
      fromMode: 'ONLY_ON_DEVICE',
      toMode: 'ONLY_IN_CLOUD',
      fromLatencyLabel: '640 ms',
      toLatencyLabel: '1.15 s (1150 ms)',
      label: 'ON_DEVICE -> IN_CLOUD',
    });
    expect(hybridTrace.steps[1].detail).toBe('2 local chunks');
    expect(hybridTrace.steps[2].detail).toBe('3 redacted');
    expect(hybridTrace.steps[3].detail).toBe('Mode: ONLY_IN_CLOUD');
    expect(hybridTrace.steps[3].meta).toBe('Transition: ON_DEVICE -> IN_CLOUD');
  });
});

describe('AskService to Trace integration with mockServices', () => {
  beforeEach(() => {
    resetMockScenarios();
  });

  it('records mode, source, and latency for every answer, excludes flagged mem-3, and clears context on newConversation', async () => {
    const services = createMockServices();

    const first = await services.ask.askLocal('What worker config notes do I have?');
    const second = await services.ask.askLocal('What about deployment escalation?');

    const firstTrace = buildTraceStrip({
      inference: first.inference,
      citationCount: first.citations.length,
    });
    const secondTrace = buildTraceStrip({
      inference: second.inference,
      citationCount: second.citations.length,
    });

    for (const trace of [firstTrace, secondTrace]) {
      expect(trace.summary.requestedMode).toBe('ONLY_ON_DEVICE');
      expect(trace.summary.inferenceSource).toBe('ON_DEVICE');
      expect(trace.summary.latencyMs).toBeGreaterThan(0);
      expect(trace.steps).toHaveLength(5);
    }

    const citedIds = [...first.citations, ...second.citations].map((c) => c.memoryId);
    expect(citedIds).not.toContain('mem-3');

    expect(second.answer).toContain('Continuing from prior exchange');

    services.ask.newConversation();
    const afterReset = await services.ask.askLocal('How are embeddings configured?');
    expect(afterReset.answer).not.toContain('Continuing from prior exchange');
  });
});

describe('formatRanLine', () => {
  it('says why a question meant for the cloud was answered on the device', () => {
    const local = { inferenceSource: 'ON_DEVICE' as const, latencyMs: 1400 };
    expect(formatRanLine(local, null, 'offline')).toBe('On device · 1.4 s · offline');
    expect(formatRanLine(local, null, 'cloud_failed')).toBe('On device · 1.4 s · cloud unavailable');
  });

  it('shows the real source and latency in seconds', () => {
    expect(formatRanLine({ inferenceSource: 'ON_DEVICE', latencyMs: 1792 })).toBe('On device · 1.8 s');
    expect(formatRanLine({ inferenceSource: 'IN_CLOUD', latencyMs: 2400 })).toBe('Cloud · 2.4 s');
  });
  it('never assumes a missing source, even with a restored one', () => {
    expect(formatRanLine({ inferenceSource: null, latencyMs: 100 }, 'ON_DEVICE')).toBe('Source not reported · 0.1 s');
    expect(formatRanLine(null)).toBe('Source not reported');
  });
  it('gives a reopened chat the stored source and no number', () => {
    expect(formatRanLine(null, 'IN_CLOUD')).toBe('Cloud');
  });
});
