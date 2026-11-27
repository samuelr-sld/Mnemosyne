import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockSanitized } from '@hybrid/shield/testing';

const calls: string[] = [];
const getGenerativeModel = vi.fn();
vi.mock('firebase/ai', () => ({
  InferenceMode: { PREFER_ON_DEVICE: 'prefer_on_device', ONLY_ON_DEVICE: 'only_on_device', ONLY_IN_CLOUD: 'only_in_cloud' },
  getGenerativeModel: (...a: unknown[]) => getGenerativeModel(...a),
}));
vi.mock('./firebase', () => ({
  getAi: () => ({}),
  ensureAppCheck: () => (calls.push('appcheck'), Promise.resolve({})),
}));

import { initializeLocalModel, runCloudCapable, runLocalOnly } from './hybridRouter';

const fakeModel = (source: string | undefined) => ({
  generateContent: async () => (calls.push('generate'), { response: { text: () => 'hi', inferenceSource: source } }),
});

beforeEach(() => {
  calls.length = 0;
  getGenerativeModel.mockReset();
});

describe('routing rule (invariant 1)', () => {
  it('a raw string cannot reach runCloudCapable', () => {
    // @ts-expect-error raw string must not be accepted by the cloud-capable wrapper
    void runCloudCapable('raw secret', 'ONLY_IN_CLOUD').catch(() => {});
  });

  it('runCloudCapable exposes no PREFER_IN_CLOUD', () => {
    // @ts-expect-error PREFER_IN_CLOUD is not a permitted mode
    void runCloudCapable(mockSanitized('x'), 'PREFER_IN_CLOUD').catch(() => {});
  });
});

describe('runLocalOnly', () => {
  it('is hardcoded to ONLY_ON_DEVICE, passes the schema, skips App Check, and normalizes the source', async () => {
    getGenerativeModel.mockReturnValue(fakeModel('on_device'));
    const schema = { type: 'object' };
    const r = await runLocalOnly('raw text', schema);
    const params = getGenerativeModel.mock.calls[0][1];
    expect(params.mode).toBe('only_on_device');
    expect(params.onDeviceParams.promptOptions.responseConstraint).toBe(schema);
    expect(calls).toEqual(['generate']);
    expect(r).toMatchObject({ text: 'hi', requestedMode: 'only_on_device', inferenceSource: 'ON_DEVICE' });
    expect(r.latencyMs).toBeGreaterThanOrEqual(0);
  });
});

describe('initializeLocalModel', () => {
  it('initializes an ONLY_ON_DEVICE model, forwards download progress, and never generates or touches App Check', async () => {
    const initializeDeviceModel = vi.fn(async (cb?: (f: number) => void) => cb?.(0.5));
    getGenerativeModel.mockReturnValue({ initializeDeviceModel });
    const seen: number[] = [];
    await initializeLocalModel((f) => seen.push(f));
    expect(getGenerativeModel.mock.calls[0][1].mode).toBe('only_on_device');
    expect(seen).toEqual([0.5]);
    expect(calls).toEqual([]);
  });
});

describe('runCloudCapable', () => {
  it('calls ensureAppCheck before generating and maps in_cloud', async () => {
    getGenerativeModel.mockReturnValue(fakeModel('in_cloud'));
    const r = await runCloudCapable(mockSanitized('clean'), 'ONLY_IN_CLOUD');
    expect(getGenerativeModel.mock.calls[0][1].mode).toBe('only_in_cloud');
    expect(calls).toEqual(['appcheck', 'generate']);
    expect(getGenerativeModel.mock.calls[0][1].inCloudParams).toEqual({ model: 'gemini-3.5-flash-lite' }); // no Remote Config loaded
    expect(r.inferenceSource).toBe('IN_CLOUD');
  });

  it('reports a null source when the SDK gives none', async () => {
    getGenerativeModel.mockReturnValue(fakeModel(undefined));
    expect((await runCloudCapable(mockSanitized('clean'), 'PREFER_ON_DEVICE')).inferenceSource).toBeNull();
  });
});
