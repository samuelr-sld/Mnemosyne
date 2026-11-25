import type { AckResponse, DrainResponse, ExternalMessage, InboxService, MemoryItem, OutboxItem } from '@hybrid/contracts';
import type { IngestInput } from '../memory/ingest';

// Real InboxService (card P2-BE-06, spec 4.2 step 4 and Table 6). The outbox lives in the extension until it is acked, and an
// item is acked only after its memory is committed. The memory id IS the outbox item id, so an item delivered twice (the
// tab died between commit and ack) is recognised and only acked.

// Resolves undefined when the extension cannot be reached.
export type ExtensionSend = (message: ExternalMessage) => Promise<unknown>;

interface ChromeRuntime {
  sendMessage(id: string, message: unknown, callback: (response: unknown) => void): void;
  lastError?: { message?: string };
}

// A web page gets chrome.runtime.sendMessage only when an installed extension lists its origin in externally_connectable.
export function createExtensionSend(extensionId: string | undefined, timeoutMs = 5000): ExtensionSend {
  return (message) =>
    new Promise((resolve) => {
      const runtime = (globalThis as { chrome?: { runtime?: ChromeRuntime } }).chrome?.runtime;
      if (!extensionId || !runtime?.sendMessage) return resolve(undefined);
      const timer = setTimeout(() => resolve(undefined), timeoutMs); // a silent worker must not hold the drain lock
      const done = (response: unknown) => {
        clearTimeout(timer);
        resolve(response);
      };
      try {
        // lastError must be read inside the callback, or Chrome logs "Unchecked runtime.lastError" (extension not installed).
        runtime.sendMessage(extensionId, message, (response) => done(runtime.lastError ? undefined : response));
      } catch {
        done(undefined);
      }
    });
}

// Anything from outside the app is checked before it is ingested.
const isItem = (i: unknown): i is OutboxItem => {
  const o = i as Partial<OutboxItem> | null;
  return (
    typeof o?.id === 'string' && (o.kind === 'selection' || o.kind === 'web_page') && typeof o.text === 'string' &&
    typeof o.siteUrl === 'string' && typeof o.title === 'string' && typeof o.capturedAt === 'number'
  );
};

export interface InboxDeps {
  send: ExtensionSend;
  has: (id: string) => Promise<boolean>; // is a memory with this id already committed?
  list: () => Promise<MemoryItem[]>; // memory.list(), newest first
  // Ingests and commits, then awaits committed() before subscribers hear of the new memory (memoryService.addCaptured).
  add: (input: IngestInput & { id: string }, committed: () => Promise<void>) => Promise<MemoryItem>;
  lock?: <T>(run: () => Promise<T>) => Promise<T>;
}

// One drain at a time across tabs, so two tabs never ingest the same item. The lock is released if the tab dies.
const webLock = <T>(run: () => Promise<T>): Promise<T> => navigator.locks.request('hybrid-inbox-drain', run) as Promise<T>;

export function createInboxService({ send, has, list, add, lock = webLock }: InboxDeps): InboxService {
  // null: not installed, or it refused this origin.
  async function drain(): Promise<OutboxItem[] | null> {
    const r = (await send({ type: 'drain' })) as DrainResponse | undefined;
    return r?.ok && Array.isArray(r.items) ? r.items.filter(isItem) : null;
  }

  // A failed ack is not an error: the item comes back on the next drain and has() skips it.
  const ack = async (id: string) => void ((await send({ type: 'ack', ids: [id] })) as AckResponse | undefined);

  async function drainAndIngest(): Promise<MemoryItem[]> {
    const added: MemoryItem[] = [];
    const errors: string[] = [];
    for (const item of (await drain()) ?? []) {
      try {
        if (await has(item.id)) {
          await ack(item.id);
          continue;
        }
        const input = {
          id: item.id,
          type: item.kind,
          title: item.title,
          text: item.text,
          provenance: { channel: 'extension' as const, siteUrl: item.siteUrl, capturedAt: item.capturedAt },
        };
        added.push(await add(input, () => ack(item.id)));
      } catch (e) {
        errors.push(e instanceof Error ? e.message : String(e)); // stays in the outbox; the others still drain
      }
    }
    if (errors.length) throw new Error(`${errors.length} extension capture(s) could not be stored and stay in the outbox: ${errors[0]}`);
    return added;
  }

  let running: Promise<MemoryItem[]> | null = null;

  return {
    async status() {
      const items = await drain(); // drain deletes nothing, so it doubles as the count
      return items ? { installed: true, pending: items.length } : { installed: false, pending: 0 };
    },
    // Window focus and the "Drain inbox" button can fire together: they share one run.
    sync() {
      running ??= lock(drainAndIngest).finally(() => (running = null));
      return running;
    },
    async list() {
      return (await list()).filter((m) => m.provenance.channel === 'extension');
    },
  };
}
