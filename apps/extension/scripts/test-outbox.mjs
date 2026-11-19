// Runs the built service worker (dist/serviceWorker.js) against a fake chrome API and checks the outbox rules.
// Run `npm run build` first. This covers the logic; loading it in real Chrome is the manual steps in docs/spikes/01-outbox.md.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const code = readFileSync(new URL('../dist/serviceWorker.js', import.meta.url), 'utf8');
const store = {};
const on = {};
const tick = () => new Promise((r) => setTimeout(r, 0)); // make storage yield so unlocked read-modify-write would interleave
const chrome = {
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
vm.runInNewContext(code, { chrome, crypto: globalThis.crypto, console, structuredClone });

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

for (const origin of ['http://evil.example', 'http://127.0.0.1:5173', 'http://localhost:5174', 'https://localhost:5173', undefined]) {
  const r = await external({ type: 'drain' }, origin);
  assert.deepEqual(r, { ok: false, error: 'forbidden' }, `drain from ${origin} rejected`);
}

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

store.outbox = [];
on.menu({ menuItemId: 'remember', selectionText: 'from menu', pageUrl: 'https://chat.example.invalid/' }, { title: 'Chat' });
await new Promise((r) => setTimeout(r, 20));
assert.equal(store.outbox[0]?.text, 'from menu', 'context menu capture');
console.log('outbox logic: all checks passed');
