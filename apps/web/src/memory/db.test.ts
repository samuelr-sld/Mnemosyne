import { afterEach, describe, expect, it } from 'vitest';
import { HybridDb } from './db';

// Needs a real IndexedDB, so it runs in a browser and is skipped under Node (see PR notes).
describe.skipIf(typeof indexedDB === 'undefined')('HybridDb migration on a fresh profile', () => {
  const name = `test-${Math.random().toString(36).slice(2)}`;
  const db = new HybridDb(name);
  afterEach(() => db.delete());

  it('creates the four tables at version 1 and enforces unique entities.value', async () => {
    await db.open();
    expect(db.verno).toBe(1);
    expect(db.tables.map((t) => t.name).sort()).toEqual(['chunks', 'egressLogs', 'entities', 'memories']);
    await db.entities.add({ placeholder: '[EMAIL_1]', value: 'a@example.com', category: 'email' });
    await expect(db.entities.add({ placeholder: '[EMAIL_2]', value: 'a@example.com', category: 'email' })).rejects.toMatchObject({ name: 'ConstraintError' });
  });
});
