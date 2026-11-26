import type { LocalStatus } from '@hybrid/contracts';
import { createOptions } from '../ai/hybridRouter';

type Availability = { availability(options: object): Promise<string> };

// The one answer to "will the next capture or Ask use Nano?". The pipeline (createNanoRun) and the UI
// (AskService.localStatus) both read it. It asks Chrome every time and remembers nothing; it is a status query, not a
// model call. Only 'ready' means Nano is used.
export async function nanoStatus(): Promise<LocalStatus> {
  try {
    const state = await (globalThis as { LanguageModel?: Availability }).LanguageModel?.availability(createOptions);
    if (state === 'available') return 'ready';
    if (state === 'downloadable') return 'needs_download';
    return state === 'downloading' ? 'downloading' : 'unavailable';
  } catch {
    return 'unavailable';
  }
}
