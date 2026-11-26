// Write-only outbox relay (cards P0-BE-02 and P2-BE-05), spec Sections 4.2, 5.1 and Table 6.
// capture (internal) adds an item, drain and ack (external, origin-checked) hand items to the web app.
// There is deliberately no message that reads, searches or queries memories (invariant: write-only).
import { readPage, readSelection, type Capture } from './pageCapture';

// Mirrors spec Section 8 (OutboxItem). Import it from packages/contracts once P0-BE-04 creates that package.
interface OutboxItem {
  id: string;
  kind: 'selection' | 'web_page';
  text: string;
  siteUrl: string;
  title: string;
  capturedAt: number;
}

// Vite dev (5173), preview (4173), the Vercel production origin and the two Firebase Hosting default-site origins. Only exact
// origins we control: an allowed one can read and delete the outbox. Keep externally_connectable in step
// (npm run test:outbox checks that the two lists match).
const ALLOWED_ORIGINS = [
  'http://localhost:5173',
  'http://localhost:4173',
  'https://mnemosyne-zeta.vercel.app',
  'https://second-brain-da450.web.app',
  'https://second-brain-da450.firebaseapp.com',
];
const KEY = 'outbox';

// Reads and writes of one storage key must not interleave (a capture during an ack would be lost).
let queue: Promise<unknown> = Promise.resolve();
const serial = <T>(fn: () => Promise<T>): Promise<T> => {
  const run = queue.then(fn);
  queue = run.catch(() => undefined);
  return run;
};

const read = async (): Promise<OutboxItem[]> =>
  ((await chrome.storage.session.get(KEY))[KEY] as OutboxItem[] | undefined) ?? [];
// The badge shows the number of pending items (spec 4.2 step 3). Every change to the outbox goes through here.
const write = async (items: OutboxItem[]) => {
  await chrome.storage.session.set({ [KEY]: items });
  await chrome.action.setBadgeText({ text: items.length ? String(items.length) : '' });
};

const isCapture = (m: Record<string, unknown>): m is Capture & Record<string, unknown> =>
  (m.kind === 'selection' || m.kind === 'web_page') &&
  typeof m.text === 'string' && m.text.trim() !== '' &&
  typeof m.siteUrl === 'string' && typeof m.title === 'string';

const capture = (c: Capture) =>
  serial(async () => {
    const item: OutboxItem = {
      id: crypto.randomUUID(), kind: c.kind, text: c.text, siteUrl: c.siteUrl, title: c.title, capturedAt: Date.now(),
    };
    await write([...(await read()), item]);
  });

const fail = (sendResponse: (r: unknown) => void) => (e: unknown) => sendResponse({ ok: false, error: String(e) });

// capture: internal only (context menu, popup, content script of this extension).
chrome.runtime.onMessage.addListener((msg: Record<string, unknown> | null, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || msg?.type !== 'capture' || !isCapture(msg)) {
    sendResponse({ ok: false, error: 'rejected' });
    return;
  }
  capture(msg).then(() => sendResponse({ ok: true }), fail(sendResponse));
  return true;
});

// drain and ack: only from an allow-listed web origin. externally_connectable is the first gate, this is the second.
chrome.runtime.onMessageExternal.addListener((msg: Record<string, unknown> | null, sender, sendResponse) => {
  if (!sender.origin || !ALLOWED_ORIGINS.includes(sender.origin)) {
    sendResponse({ ok: false, error: 'forbidden' });
    return;
  }
  if (msg?.type === 'drain') {
    // drain returns everything and deletes nothing: items stay until acked, so a failed ingestion loses nothing.
    serial(read).then((items) => sendResponse({ ok: true, items }), fail(sendResponse));
  } else if (msg?.type === 'ack' && Array.isArray(msg.ids) && msg.ids.every((i) => typeof i === 'string')) {
    const ids = msg.ids as string[];
    serial(async () => {
      const items = await read();
      const left = items.filter((i) => !ids.includes(i.id));
      await write(left);
      return items.length - left.length;
    }).then((removed) => sendResponse({ ok: true, removed }), fail(sendResponse));
  } else {
    sendResponse({ ok: false, error: 'bad_request' });
    return;
  }
  return true;
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: 'remember', title: 'Remember this', contexts: ['selection'] });
  chrome.contextMenus.create({ id: 'save-page', title: 'Save this page', contexts: ['page'] });
});
chrome.contextMenus.onClicked.addListener((info, tab) => {
  const run = async () => {
    if (info.menuItemId === 'remember' && info.selectionText) {
      const text = await readSelection(tab?.id, info.frameId, info.selectionText);
      await capture({ kind: 'selection', text, siteUrl: info.pageUrl ?? tab?.url ?? '', title: tab?.title ?? '' });
    } else if (info.menuItemId === 'save-page' && tab) {
      await capture(await readPage(tab));
    }
  };
  run().catch(console.error);
});
