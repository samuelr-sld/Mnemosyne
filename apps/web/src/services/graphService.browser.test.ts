import { afterEach, describe, expect, it } from 'vitest';
import { HybridDb } from '../memory/db';
import type { Embed } from '../memory/embedClient';
import { ingest } from '../memory/ingest';
import { createGraphService } from './graphService';

// Real Chrome IndexedDB. Vectors are chosen by the test, so which memories are near each other is known.
const db = new HybridDb(`test-${crypto.randomUUID()}`);
afterEach(async () => {
  await Promise.all([db.entities.clear(), db.memories.clear(), db.chunks.clear()]);
});

const noEntities = async () => JSON.stringify({ entities: [] });
const unit = (...parts: number[]) => {
  const v = new Float32Array(384);
  v.set(parts);
  const n = Math.hypot(...parts) || 1;
  return v.map((x) => x / n);
};

async function add(text: string, vector: Float32Array, over: { title?: string; channel?: 'app' | 'extension' } = {}) {
  const embed: Embed = async (texts) => texts.map(() => vector);
  const { memory } = await ingest(
    { db, nano: noEntities, embed },
    { type: 'note', title: over.title, text, provenance: { channel: over.channel ?? 'app', capturedAt: 0 } },
  );
  return memory.id;
}

const build = () => createGraphService({ db }).build();
const email = 'juan.delacruz@acme.io';
const key = 'sk-' + 'test' + 'FAKE'.repeat(10);

describe('GraphService.build', () => {
  it('gives one node per memory with its type, channel and protection', async () => {
    const id = await add('plain note', unit(1), { channel: 'extension', title: 'Page' });
    expect((await build()).nodes).toEqual([{ id, label: 'Page', type: 'note', channel: 'extension', protection: 'full' }]);
  });

  it('links each memory to its 3 nearest, once per pair, and never to itself', async () => {
    // Five on an arc: neighbours by angle are neighbours by index.
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) ids.push(await add(`note ${i}`, unit(Math.cos(i * 0.3), Math.sin(i * 0.3))));
    const { links } = await build();
    const pairs = links.map((l) => [ids.indexOf(l.source), ids.indexOf(l.target)].sort().join('-'));
    expect(new Set(pairs).size).toBe(pairs.length);
    // 0 picks 1 2 3; 1 picks 0 2 3; 2 picks 1 3 and 0 or 4; 3 picks 1 2 4; 4 picks 1 2 3. The far pair 0-4 appears only via 2's tie.
    for (const p of ['0-1', '0-2', '0-3', '1-2', '1-3', '2-3', '3-4', '2-4', '1-4']) expect(pairs).toContain(p);
    expect(pairs).not.toContain('0-4');
    expect(links.every((l) => l.source !== l.target)).toBe(true);
  });

  it('keeps a memory without vectors as a node with no links', async () => {
    const embedded = await add('has a vector', unit(1));
    const bare = await add('no vector', new Float32Array(384));
    const g = await build();
    expect(g.nodes.map((n) => n.id).sort()).toEqual([embedded, bare].sort());
    expect(g.links).toEqual([]);
  });

  it('uses the mean of all chunk vectors, not the first', async () => {
    // Two clusters of four, each member's 3 nearest inside its own cluster.
    const cluster = async (name: string, x: number, y: number) => {
      const ids: string[] = [];
      for (let i = 0; i < 4; i++) ids.push(await add(`${name} ${i}`, unit(x, y, i * 0.05)));
      return ids;
    };
    const xs = await cluster('x', 1, 0);
    const ys = await cluster('y', 0, 1);
    const mixed = await add('mixed', unit(1, 0)); // first chunk in the x cluster, the other three in y
    await db.chunks.bulkAdd([1, 2, 3].map((index) => ({ memoryId: mixed, index, text: 't', embedding: unit(0, 1) })));
    const neighbours = (await build()).links.flatMap((l) => (l.source === mixed ? [l.target] : l.target === mixed ? [l.source] : []));
    expect(neighbours).toHaveLength(3);
    expect(neighbours.every((n) => ys.includes(n))).toBe(true);
    expect(neighbours.some((n) => xs.includes(n))).toBe(false);
  });

  it('never puts a raw value in a label', async () => {
    await add(`mail ${email} about the launch`, unit(1)); // first-line title
    await add(`${'x'.repeat(50)} ${email}`, unit(1)); // the 60 char cut falls inside the address
    await add('body', unit(1), { title: `Inbox of ${email.toUpperCase()}` }); // page title with a registry value
    await add('body', unit(1), { title: `Deploy with ${key}` }); // a secret that is only in the title
    const labels = (await build()).nodes.map((n) => n.label);
    expect(labels.join('\n')).not.toMatch(/delacruz|FAKE/i);
    expect(labels).toContain('mail [EMAIL_1] about the launch');
    expect(labels).toContain('Inbox of [EMAIL_1]');
  });

  it('replaces an accepted soft value, such as a name, in a title', async () => {
    await db.entities.add({ placeholder: '[PERSON_1]', value: 'Juan Dela Cruz', category: 'person_name' });
    await add('body', unit(1), { title: 'Notes from juan  dela cruz' });
    expect((await build()).nodes[0].label).toBe('Notes from [PERSON_1]');
  });

  it('builds 50 memories in under 1 s (card acceptance)', async () => {
    for (let i = 0; i < 50; i++) {
      const id = await add(`note ${i} for user${i}@acme.io`, unit(Math.cos(i), Math.sin(i), i % 7));
      await db.chunks.bulkAdd(Array.from({ length: 9 }, (_, j) => ({ memoryId: id, index: j + 1, text: 't', embedding: unit(1, i, j) })));
    }
    const t0 = performance.now();
    const g = await build();
    const ms = performance.now() - t0;
    expect(g.nodes).toHaveLength(50);
    expect(g.links.length).toBeGreaterThanOrEqual(75);
    expect(ms).toBeLessThan(1000);
    console.log(`GraphService.build, 50 memories, 500 chunks: ${Math.round(ms)} ms`);
  }, 30_000);
});
