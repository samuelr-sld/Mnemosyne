import { afterEach, describe, expect, it } from 'vitest';
import Dexie from 'dexie';
import { HybridDb } from './db';

// Runs in real Chrome (pnpm test:browser). Each test uses a database name that never existed, i.e. a fresh profile.
const fresh = () => `test-${crypto.randomUUID()}`;
const open: Dexie[] = [];
const track = <T extends Dexie>(d: T): T => (open.push(d), d);
afterEach(async () => {
  await Promise.all(open.splice(0).map((d) => d.delete()));
});

describe('HybridDb migration', () => {
  it('creates the six tables at version 3 on a fresh profile', async () => {
    const name = fresh();
    expect(await Dexie.exists(name)).toBe(false);
    const db = track(new HybridDb(name));
    await db.open();
    expect(db.verno).toBe(3);
    expect(db.tables.map((t) => t.name).sort()).toEqual(['chats', 'chunks', 'decisions', 'egressLogs', 'entities', 'memories']);
  });

  it('rejects a duplicate entities.value with ConstraintError', async () => {
    const db = track(new HybridDb(fresh()));
    await db.entities.add({ placeholder: '[EMAIL_1]', value: 'a@example.com', category: 'email' });
    await expect(db.entities.add({ placeholder: '[EMAIL_2]', value: 'a@example.com', category: 'email' })).rejects.toMatchObject({ name: 'ConstraintError' });
  });

  it('upgrades a database written by version 1, keeping every row, and adds empty chats and decisions tables', async () => {
    const name = fresh();
    // The version 1 schema as shipped, written without HybridDb.
    const v1 = new Dexie(name);
    v1.version(1).stores({ memories: 'id, createdAt', entities: 'placeholder, &value', chunks: '++id, memoryId', egressLogs: 'id, timestamp' });
    await v1.table('memories').add({ id: 'm1', createdAt: 1, rawText: 'note' });
    await v1.table('entities').add({ placeholder: '[EMAIL_1]', value: 'a@example.com', category: 'email' });
    await v1.table('chunks').add({ memoryId: 'm1', text: 'note' });
    await v1.table('egressLogs').add({ id: 'log1', timestamp: 2 });
    const before = await Promise.all(v1.tables.map(async (t) => [t.name, await t.toArray()] as const));
    v1.close();

    const db = track(new HybridDb(name));
    await db.open();
    expect(db.verno).toBe(3);
    for (const [table, rows] of before) expect(await db.table(table).toArray()).toEqual(rows);
    expect(await db.chats.count()).toBe(0);
    expect(await db.decisions.count()).toBe(0);
    await expect(db.entities.add({ placeholder: '[EMAIL_2]', value: 'a@example.com', category: 'email' })).rejects.toMatchObject({ name: 'ConstraintError' });
    expect(await db.chunks.where('memoryId').equals('m1').count()).toBe(1);
  });

  it('keeps data when a later schema version is opened over the current database', async () => {
    const name = fresh();
    const v1 = new HybridDb(name);
    await v1.entities.add({ placeholder: '[EMAIL_1]', value: 'a@example.com', category: 'email' });
    v1.close();

    // Stands in for the next real version: adds an index to memories.
    class HybridDbV2 extends HybridDb {
      constructor(n: string) {
        super(n);
        this.version(4).stores({ memories: 'id, createdAt, type' });
      }
    }
    const v2 = track(new HybridDbV2(name));
    await v2.open();
    expect(v2.verno).toBe(4);
    expect(await v2.entities.get('[EMAIL_1]')).toMatchObject({ value: 'a@example.com' });
    expect(v2.memories.schema.idxByName['type']).toBeDefined();
  });
});
