// Runs the built service worker (dist/serviceWorker.js) against a fake chrome API and checks the outbox rules.
// `npm run test:outbox` builds first, so dist/ is never missing or stale. This covers the logic; loading it in real Chrome is the manual steps in docs/spikes/01-outbox.md.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';

const code = readFileSync(new URL('../dist/serviceWorker.js', import.meta.url), 'utf8');
const store = {};
const on = {};
const tick = () => new Promise((r) => setTimeout(r, 0)); // make storage yield so unlocked read-modify-write would interleave
let badge = '';
// The page the injected functions see. executeScript runs them in the worker's realm against these globals.
const page = { selection: '', field: null, bodyText: '', blocked: false, lastTarget: null };
const chrome = {
  action: { setBadgeText: async ({ text }) => void (badge = text) },
  scripting: {
    executeScript: async ({ target, func }) => {
      if (page.blocked) throw new Error('Cannot access contents of the page');
      page.lastTarget = JSON.parse(JSON.stringify(target));
      return [{ result: func() }];
    },
  },
  runtime: {
    id: 'self',
    onInstalled: { addListener: (f) => (on.installed = f) },
    onMessage: { addListener: (f) => (on.internal = f) },
    onMessageExternal: { addListener: (f) => (on.external = f) },
  },
  storage: {
    session: {
      get: async (k) => (await tick(), { [k]: store[k] && structuredClone(store[k]) }),
      set: async (o) => (await tick(), Object.assign(store, structuredClone(o))),
    },
  },
  contextMenus: { create() {}, onClicked: { addListener: (f) => (on.menu = f) } },
};
const window = { getSelection: () => ({ toString: () => page.selection }) };
const document = {
  get activeElement() { return page.field; },
  get body() { return { innerText: page.bodyText }; },
};
const logged = [];
vm.runInNewContext(code, { chrome, window, document, crypto: globalThis.crypto, console: { ...console, error: (e) => logged.push(String(e)) }, structuredClone });

const send = (listener, msg, sender) =>
  new Promise((resolve) => {
    const keep = listener(msg, sender, (r) => resolve(JSON.parse(JSON.stringify(r)))); // plain objects: the worker runs in another vm realm
    if (keep !== true) setTimeout(() => resolve('NO_ASYNC_RESPONSE'), 0);
  });
const internal = (msg, sender = { id: 'self' }) => send(on.internal, msg, sender);
const external = (msg, origin) => send(on.external, msg, { origin });
const APP = 'http://localhost:5173';
const cap = (text) => ({ type: 'capture', kind: 'selection', text, siteUrl: 'https://chat.example.invalid/c/1', title: 'T' });

assert.equal((await internal(cap('hello'))).ok, true, 'internal capture accepted');
assert.equal((await internal(cap('x'), { id: 'other-ext' })).ok, false, 'capture from another extension rejected');
assert.equal((await internal(cap('  '))).ok, false, 'empty text rejected');
assert.equal((await internal({ type: 'capture', kind: 'bogus', text: 'a', siteUrl: '', title: '' })).ok, false, 'bad kind rejected');

for (const origin of ['http://evil.example', 'http://127.0.0.1:5173', 'http://localhost:5174', 'https://localhost:5173', 'http://second-brain-da450.web.app', 'https://evil.web.app', 'https://second-brain-da450.web.app.evil.example',
  // *.vercel.app names are first come, first served. mnemosyne.vercel.app serves someone else's project (checked 2026-11-26),
  // so it and its lookalikes must stay refused: an allowed origin can read and delete the outbox.
  'https://mnemosyne.vercel.app', 'https://mnemosyne.vercel.app.evil.com', 'https://mnemosyne-x.vercel.app',
  // Only the exact production origin is ours: no look-alike, plain http or preview deployment address.
  'https://mnemosyne-zeta.vercel.app.evil.com', 'https://mnemosyne-zeta-x.vercel.app', 'https://evil.mnemosyne-zeta.vercel.app',
  'http://mnemosyne-zeta.vercel.app', 'https://mnemosyne-zeta-git-main-example.vercel.app', undefined]) {
  const r = await external({ type: 'drain' }, origin);
  assert.deepEqual(r, { ok: false, error: 'forbidden' }, `drain from ${origin} rejected`);
}

// The manifest gate and the worker's gate must allow exactly the same origins.
const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
for (const f of manifest.content_scripts.flatMap((c) => c.js)) assert.ok(existsSync(new URL(`../${f}`, import.meta.url)), `${f} was built`);
const listed = manifest.externally_connectable.matches.map((m) => m.replace(/\/\*$/, ''));
const allowed = [...code.match(/ALLOWED_ORIGINS = \[([^\]]*)\]/)[1].matchAll(/["']([^"']+)["']/g)].map((m) => m[1]);
assert.deepEqual(allowed, listed, 'ALLOWED_ORIGINS matches externally_connectable');
for (const origin of listed) assert.equal((await external({ type: 'drain' }, origin)).ok, true, `drain from ${origin} accepted`);

const d1 = await external({ type: 'drain' }, APP);
assert.equal(d1.ok, true);
assert.equal(d1.items.length, 1);
assert.equal(d1.items[0].text, 'hello');
assert.equal((await external({ type: 'drain' }, APP)).items.length, 1, 'drain does not delete');

const id = d1.items[0].id;
assert.equal((await external({ type: 'ack', ids: [id] }, 'http://evil.example')).error, 'forbidden');
assert.equal((await external({ type: 'drain' }, APP)).items.length, 1, 'ack from a bad origin deleted nothing');
assert.equal((await external({ type: 'ack', ids: 'nope' }, APP)).error, 'bad_request');
assert.deepEqual(await external({ type: 'ack', ids: [id] }, APP), { ok: true, removed: 1 });
assert.equal((await external({ type: 'drain' }, APP)).items.length, 0, 'item deleted on ack');
assert.deepEqual(await external({ type: 'ack', ids: [id] }, APP), { ok: true, removed: 0 }, 'ack is idempotent');
assert.equal((await external({ type: 'query' }, APP)).error, 'bad_request', 'no read/search message exists');

// 20 captures racing each other and an ack must all land.
await Promise.all([...Array.from({ length: 20 }, (_, i) => internal(cap(`n${i}`))), external({ type: 'ack', ids: ['none'] }, APP)]);
assert.equal((await external({ type: 'drain' }, APP)).items.length, 20, 'concurrent captures not lost');

// Context menus, badge and the Spike 2 newline fallback (card P2-BE-05).
const wait = () => new Promise((r) => setTimeout(r, 20));
const click = async (info, tab = { id: 7, url: 'https://claude.ai/chat/1', title: 'Chat' }) => {
  store.outbox = [];
  on.menu(info, tab);
  await wait();
  return store.outbox ?? [];
};
const code5 = 'function add(a, b) {\n  const sum = a + b;\n  console.log(sum);\n  return sum;\n}';
const flat = code5.replace(/\s+/g, ' ');
const remember = { menuItemId: 'remember', selectionText: flat, pageUrl: 'https://claude.ai/chat/1' };

page.selection = code5;
let [got] = await click(remember);
assert.equal(got.text, code5, 'the in-page selection keeps newlines and indentation');
assert.deepEqual(page.lastTarget, { tabId: 7 });
assert.equal(badge, '1', 'badge counts the pending item');
await external({ type: 'ack', ids: [got.id] }, APP);
assert.equal(badge, '', 'badge clears after ack');

await click({ ...remember, frameId: 3 });
assert.deepEqual(page.lastTarget, { tabId: 7, frameIds: [3] }, 'reads the clicked frame');

page.selection = '';
page.field = { value: `before ${code5} after`, selectionStart: 7, selectionEnd: 7 + code5.length };
assert.equal((await click(remember))[0].text, code5, 'selection inside a text field');
page.field = { type: 'password', value: 'not-a-real-password', selectionStart: 0, selectionEnd: 5 };
assert.equal((await click(remember))[0].text, flat, 'a password field is never read');
page.field = null;
assert.equal((await click(remember))[0].text, flat, 'empty in-page selection falls back to selectionText');
page.blocked = true;
assert.equal((await click(remember))[0].text, flat, 'unscriptable page falls back to selectionText');
assert.equal((await click({ menuItemId: 'save-page' })).length, 0, 'an unscriptable page is not saved');
assert.equal(logged.length, 1, 'and the failure is logged');
page.blocked = false;

page.bodyText = 'Title\n\n  indented line';
[got] = await click({ menuItemId: 'save-page' });
assert.deepEqual(
  { kind: got.kind, text: got.text, siteUrl: got.siteUrl, title: got.title },
  { kind: 'web_page', text: page.bodyText, siteUrl: 'https://claude.ai/chat/1', title: 'Chat' },
  'save page',
);
await internal(cap('second'));
assert.equal(badge, '2', 'popup captures update the badge');
page.bodyText = '   ';
assert.equal((await click({ menuItemId: 'save-page' })).length, 0, 'an empty page is not saved');
console.log('outbox logic: all checks passed');
