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

// Idle on-device models, by schema. The SDK creates a new Chrome session for every call (a prompted session keeps what it
// was told, so none is prompted twice) and destroys that model object's previous one, so reusing the object stops sessions
// piling up. The last one stays alive, which keeps Nano loaded. A model is never shared by two calls in flight: the second
// would destroy the session the first is using.
const idle = new Map<string, GenerativeModel[]>();

// schema is a JSON schema object passed as the on-device responseConstraint.
export async function runLocalOnly(prompt: string, schema?: object): Promise<InferenceResult> {
  const key = JSON.stringify(schema) ?? '';
  const free = idle.get(key) ?? [];
  idle.set(key, free);
  const model =
    free.pop() ??
    getGenerativeModel(getAi(), {
      mode: InferenceMode.ONLY_ON_DEVICE,
      onDeviceParams: { createOptions, ...(schema ? { promptOptions: { responseConstraint: schema } } : {}) },
    });
  try {
    return await generate(model, prompt, InferenceMode.ONLY_ON_DEVICE);
  } finally {
    free.push(model);
  }
}

// The first session and prompt after a page load took about 11.5 s, a later pair about 1.9 s (board S5), so one tiny
// prompt pays that cost early. The caller checks that Nano is 'ready': this must never start a download.
export async function warmLocalModel(): Promise<void> {
  await runLocalOnly('Reply with the word OK.');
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
