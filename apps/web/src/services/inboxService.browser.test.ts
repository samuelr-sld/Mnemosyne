import { afterEach, describe, expect, it } from 'vitest';
import type { ExternalMessage, OutboxItem } from '@hybrid/contracts';
import { HybridDb } from '../memory/db';
import type { Embed } from '../memory/embedClient';
import { createMemoryService } from '../memory/memoryService';
import { createInboxService, type ExtensionSend, type InboxDeps } from './inboxService';

// Real Chrome IndexedDB. The extension outbox is a fake that follows spec Table 6: drain deletes nothing, ack deletes.
const db = new HybridDb(`test-${crypto.randomUUID()}`);
afterEach(async () => {
  await Promise.all([db.entities.clear(), db.memories.clear(), db.chunks.clear()]);
});

const item = (n: number): OutboxItem => ({
  id: crypto.randomUUID(),
  kind: n % 2 ? 'web_page' : 'selection',
  text: `capture ${n}: mail juan.delacruz@acme.io\n  second line`,
  siteUrl: `https://claude.ai/chat/${n}`,
  title: `Page ${n}`,
  capturedAt: 1000 + n,
});

function fakeExtension(items: OutboxItem[]) {
  let outbox = [...items];
  const send = async (m: ExternalMessage) => {
    if (m.type === 'drain') return { ok: true, items: [...outbox] };
    outbox = outbox.filter((i) => !m.ids.includes(i.id));
    return { ok: true, removed: m.ids.length };
  };
  return { send, ids: () => outbox.map((i) => i.id) };
}

const vectors: Embed = async (texts) => texts.map(() => new Float32Array(384));

// A "tab": its own services over the shared database and outbox.
function tab(send: ExtensionSend, over: Partial<InboxDeps> & { embed?: Embed } = {}) {
  const memory = createMemoryService({ db, nano: async () => JSON.stringify({ entities: [] }), embed: over.embed ?? vectors });
  const inbox = createInboxService({
    send,
    has: async (id) => !!(await db.memories.get(id)),
    list: () => memory.list(),
    add: (input, committed) => memory.addCaptured(input, committed),
    ...over,
  });
  return { memory, inbox };
}

const storedIds = async () => (await db.memories.toArray()).map((m) => m.id).sort();

describe('InboxService.sync', () => {
  it('ingests through the Shield with extension provenance and acks only after the commit', async () => {
    const items = [item(0), item(1)];
    const ext = fakeExtension(items);
    const committedAtAck: boolean[] = [];
    const { inbox } = tab(async (m) => {
      if (m.type === 'ack') committedAtAck.push(!!(await db.memories.get(m.ids[0])));
      return ext.send(m);
    });
    const added = await inbox.sync();
    expect(committedAtAck).toEqual([true, true]);
    expect(ext.ids()).toEqual([]);
    expect(added).toHaveLength(2);
    expect(added[1]).toMatchObject({
      id: items[1].id,
      type: 'web_page',
      title: 'Page 1',
      rawText: items[1].text,
      provenance: { channel: 'extension', siteUrl: 'https://claude.ai/chat/1', capturedAt: 1001 },
    });
    expect(added[1].sanitizedText).not.toContain('juan.delacruz@acme.io');
    expect(added[1].nano).toEqual({ status: 'done' }); // contract change 003, extension captures
    expect((await inbox.list()).map((m) => m.id).sort()).toEqual(await storedIds());
  });

  // A killed tab is one whose work never resumes: at the kill point, on the second of three items, a promise hangs forever.
  // The dead tab gets its own lock because a real kill releases the Web Lock.
  it.each(['before the commit', 'after the commit, before the ack'])('killing the tab mid-drain %s loses no item and stores none twice', async (at) => {
    const items = [item(0), item(1), item(2)];
    const ext = fakeExtension(items);
    let killed!: () => void;
    const dead = new Promise<void>((r) => (killed = r));
    const die = () => {
      killed();
      return new Promise<never>(() => {});
    };
    const send: ExtensionSend = async (m) =>
      at === 'after the commit, before the ack' && m.type === 'ack' && m.ids[0] === items[1].id ? die() : ext.send(m);
    const embed: Embed = async (texts) => (at === 'before the commit' && texts[0].startsWith('capture 1') ? die() : vectors(texts));

    void tab(send, { embed, lock: (run) => run() }).inbox.sync();
    await dead;
    expect(ext.ids()).toEqual([items[1].id, items[2].id]); // not acked, so still in the extension
    expect(await db.memories.count()).toBe(at === 'before the commit' ? 1 : 2);

    await tab(ext.send).inbox.sync(); // the app is opened again
    expect(ext.ids()).toEqual([]);
    expect(await storedIds()).toEqual(items.map((i) => i.id).sort());
  });

  it('concurrent syncs, in one tab and across two, store each item once', async () => {
    const ext = fakeExtension([item(0), item(1)]);
    const a = tab(ext.send).inbox;
    const b = tab(ext.send).inbox;
    await Promise.all([a.sync(), a.sync(), b.sync()]);
    expect(await db.memories.count()).toBe(2);
  });

  it('an item that cannot be stored stays in the outbox and the others drain', async () => {
    const items = [item(0), item(1)];
    const ext = fakeExtension(items);
    const memory = createMemoryService({ db, nano: async () => JSON.stringify({ entities: [] }), embed: vectors });
    const { inbox } = tab(ext.send, {
      add: async (input, committed) => {
        if (input.id === items[0].id) throw new Error('quota exceeded');
        return memory.addCaptured(input, committed);
      },
    });
    await expect(inbox.sync()).rejects.toThrow('stay in the outbox: quota exceeded');
    expect(ext.ids()).toEqual([items[0].id]);
    expect(await storedIds()).toEqual([items[1].id]);
  });
});
