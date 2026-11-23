import Dexie, { type EntityTable } from 'dexie';
import type { Chunk, EgressLog, Entity, MemoryItem } from '@hybrid/contracts';

// Spec Section 8: four tables. entities.value is unique (G3): a ConstraintError means another
// capture registered the value first, so the caller re-reads. Placeholder is the primary key.
export class HybridDb extends Dexie {
  memories!: EntityTable<MemoryItem, 'id'>;
  entities!: EntityTable<Entity, 'placeholder'>;
  chunks!: EntityTable<Chunk, 'id'>;
  egressLogs!: EntityTable<EgressLog, 'id'>;

  constructor(name = 'hybrid-second-brain') {
    super(name);
    this.version(1).stores({
      memories: 'id, createdAt',
      entities: 'placeholder, &value',
      chunks: '++id, memoryId',
      egressLogs: 'id, timestamp',
    });
  }
}

export const db = new HybridDb();
