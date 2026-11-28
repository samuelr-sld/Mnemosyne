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

import { initializeLocalModel, runCloudCapable, runLocalOnly, warmLocalModel } from './hybridRouter';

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

describe('on-device model reuse (S5)', () => {
  // Each test uses its own schema: idle models are kept for the life of the module.
  const made = () => getGenerativeModel.mock.calls.length;
  beforeEach(() => void getGenerativeModel.mockImplementation(() => fakeModel('on_device')));

  it('reuses one model per schema for calls in sequence', async () => {
    await runLocalOnly('a', { title: 'one' });
    await runLocalOnly('b', { title: 'one' });
    expect(made()).toBe(1);
    await runLocalOnly('c', { title: 'two' });
    expect(made()).toBe(2);
  });

  it('never shares a model between two calls in flight, then reuses both', async () => {
    const schema = { title: 'parallel' };
    await Promise.all([runLocalOnly('a', schema), runLocalOnly('b', schema)]);
    expect(made()).toBe(2);
    await Promise.all([runLocalOnly('c', schema), runLocalOnly('d', schema)]);
    expect(made()).toBe(2);
  });

  it('keeps the model after a failed call', async () => {
    const schema = { title: 'failing' };
    const generateContent = vi.fn().mockRejectedValueOnce(new Error('UnknownError')).mockResolvedValue({ response: { text: () => 'ok' } });
    getGenerativeModel.mockReturnValue({ generateContent });
    await expect(runLocalOnly('a', schema)).rejects.toThrow('UnknownError');
    await expect(runLocalOnly('a', schema)).resolves.toMatchObject({ text: 'ok' });
    expect(made()).toBe(1);
  });

  it('warms through an on-device only call, without App Check', async () => {
    // A model without a schema may already be idle from an earlier test, so watch the calls, not how many were made.
    await warmLocalModel();
    expect(getGenerativeModel.mock.calls.every(([, p]) => p.mode === 'only_on_device')).toBe(true);
    expect(calls).not.toContain('appcheck');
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
