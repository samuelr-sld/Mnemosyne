import { getGenerativeModel, InferenceMode, type GenerativeModel } from 'firebase/ai';
import type { InferenceResult, InferenceSource, SanitizedText } from '@hybrid/contracts';
import { ensureAppCheck, getAi } from './firebase';
import { cloudModel } from './remoteConfig';

// G1 / invariants 1 to 4: these two functions are the only callers of the model.
// Raw text may only enter runLocalOnly. Anything that can reach the cloud takes SanitizedText.

export const createOptions = {
  expectedInputs: [{ type: 'text' as const, languages: ['en'] }],
  expectedOutputs: [{ type: 'text' as const, languages: ['en'] }],
};

// The SDK reports lowercase at runtime (Spike 0); it is absent when the SDK cannot say.
const normalizeSource = (s: string | undefined): InferenceSource | null =>
  s === 'on_device' ? 'ON_DEVICE' : s === 'in_cloud' ? 'IN_CLOUD' : null;

async function generate(model: GenerativeModel, prompt: string, requestedMode: string): Promise<InferenceResult> {
  const t0 = performance.now();
  const { response } = await model.generateContent(prompt);
  return {
    text: response.text(),
    requestedMode,
    inferenceSource: normalizeSource(response.inferenceSource),
    latencyMs: Math.round(performance.now() - t0),
  };
}

// schema is a JSON schema object passed as the on-device responseConstraint.
export function runLocalOnly(prompt: string, schema?: object): Promise<InferenceResult> {
  const model = getGenerativeModel(getAi(), {
    mode: InferenceMode.ONLY_ON_DEVICE,
    onDeviceParams: { createOptions, ...(schema ? { promptOptions: { responseConstraint: schema } } : {}) },
  });
  return generate(model, prompt, InferenceMode.ONLY_ON_DEVICE);
}

// Not an inference entry point (it generates nothing): downloads or loads the on-device model. Chrome requires a user gesture
// when a download is needed, so only the "Enable on-device AI" button may call it. fraction runs 0 to 1.
export function initializeLocalModel(onProgress?: (fraction: number) => void): Promise<void> {
  return getGenerativeModel(getAi(), { mode: InferenceMode.ONLY_ON_DEVICE, onDeviceParams: { createOptions } }).initializeDeviceModel(onProgress);
}

export async function runCloudCapable(prompt: SanitizedText, mode: 'PREFER_ON_DEVICE' | 'ONLY_IN_CLOUD'): Promise<InferenceResult> {
  const cloudAi = await ensureAppCheck(); // G2: the cloud AI instance exists only after App Check
  const model = getGenerativeModel(cloudAi, {
    mode: InferenceMode[mode],
    onDeviceParams: { createOptions },
    inCloudParams: { model: cloudModel() },
  });
  return generate(model, prompt, InferenceMode[mode]);
}
