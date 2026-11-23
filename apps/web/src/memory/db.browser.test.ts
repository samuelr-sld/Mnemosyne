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
  it('creates the four tables at version 1 on a fresh profile', async () => {
    const name = fresh();
    expect(await Dexie.exists(name)).toBe(false);
    const db = track(new HybridDb(name));
    await db.open();
    expect(db.verno).toBe(1);
    expect(db.tables.map((t) => t.name).sort()).toEqual(['chunks', 'egressLogs', 'entities', 'memories']);
  });

  it('rejects a duplicate entities.value with ConstraintError', async () => {
    const db = track(new HybridDb(fresh()));
    await db.entities.add({ placeholder: '[EMAIL_1]', value: 'a@example.com', category: 'email' });
    await expect(db.entities.add({ placeholder: '[EMAIL_2]', value: 'a@example.com', category: 'email' })).rejects.toMatchObject({ name: 'ConstraintError' });
  });

  it('keeps data when a later schema version is opened over a version 1 database', async () => {
    const name = fresh();
    const v1 = new HybridDb(name);
    await v1.entities.add({ placeholder: '[EMAIL_1]', value: 'a@example.com', category: 'email' });
    v1.close();

    // Stands in for the next real version: adds an index to memories.
    class HybridDbV2 extends HybridDb {
      constructor(n: string) {
        super(n);
        this.version(2).stores({ memories: 'id, createdAt, type' });
      }
    }
    const v2 = track(new HybridDbV2(name));
    await v2.open();
    expect(v2.verno).toBe(2);
    expect(await v2.entities.get('[EMAIL_1]')).toMatchObject({ value: 'a@example.com' });
    expect(v2.memories.schema.idxByName['type']).toBeDefined();
  });
});
