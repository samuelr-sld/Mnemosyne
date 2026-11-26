// Main-thread side of embedWorker.ts. One worker, created on first use.
export type Embed = (texts: string[]) => Promise<Float32Array[]>;

export function createEmbedder(): Embed {
  let worker: Worker | undefined;
  let nextId = 0;
  const pending = new Map<number, { ok: (v: Float32Array[]) => void; fail: (e: Error) => void }>();
  const failAll = (e: Error) => {
    pending.forEach((p) => p.fail(e));
    pending.clear();
  };
  return (texts) => {
    if (!worker) {
      worker = new Worker(new URL('./embedWorker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<{ id: number; vectors?: Float32Array[]; error?: string }>) => {
        const p = pending.get(data.id);
        pending.delete(data.id);
        if (data.vectors) p?.ok(data.vectors);
        else p?.fail(new Error(`embedding failed: ${data.error}`));
      };
      worker.onerror = (e) => {
        // A worker script that cannot be loaded fires a bare Event: no message at all.
        const why = e.message || 'the worker script did not load (the browser gives no reason; offline with no cached copy is one cause)';
        failAll(new Error(`embedding worker crashed: ${why}`));
        worker?.terminate();
        worker = undefined; // the next call starts a fresh worker
      };
    }
    const id = nextId++;
    return new Promise((ok, fail) => {
      pending.set(id, { ok, fail });
      worker!.postMessage({ id, texts });
    });
  };
}
