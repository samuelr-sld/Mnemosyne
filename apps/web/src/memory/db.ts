import Dexie, { type EntityTable } from 'dexie';
import type { Chat, Chunk, Detection, EgressLog, Entity, MemoryItem, OutboxItem, PendingDecision, Suggestion } from '@hybrid/contracts';
import type { NanoPassResult } from './nanoPass';

// MemoryItem plus the Shield detections (offsets into rawText) that MemoryService.detections() returns for the Vault diff.
// A Nano proposal keeps the model's own string (`value`) as the registry key, like Detection does through the registry.
export type StoredSuggestion = Suggestion & { value: string };
// suggestions is absent on rows stored before contract change 002.
// titleFromFirstLine: the title is a stand-in cut from the text, so it may be rebuilt. Missing on rows saved before it existed.
// Contract change 010: `kept` are values the user chose not to hide (they pass the mint gate for this memory only);
// `answeredHide` are choiceKey()s answered "hide", so they are not asked again. Not indexed, so no version bump.
export type StoredMemory = MemoryItem & {
  detections: Detection[];
  suggestions?: StoredSuggestion[];
  titleFromFirstLine?: boolean;
  kept?: string[];
  answeredHide?: string[];
};

// Contract change 012: a capture waiting for the user's decision. `pass` is the Nano result its findings came from, reused
// when it is saved.
export type StoredDecision = PendingDecision & { kind: OutboxItem['kind']; pass: NanoPassResult };

// Spec Section 8: four tables, plus chats (version 2, contract change 005). entities.value is unique (G3): a ConstraintError means another
// capture registered the value first, so the caller re-reads. Placeholder is the primary key.
export class HybridDb extends Dexie {
  memories!: EntityTable<StoredMemory, 'id'>;
  decisions!: EntityTable<StoredDecision, 'id'>;
  entities!: EntityTable<Entity, 'placeholder'>;
  chunks!: EntityTable<Chunk, 'id'>;
  egressLogs!: EntityTable<EgressLog, 'id'>;
  chats!: EntityTable<Chat, 'id'>;

  constructor(name = 'hybrid-second-brain') {
    super(name);
    this.version(1).stores({
      memories: 'id, createdAt',
      entities: 'placeholder, &value',
      chunks: '++id, memoryId',
      egressLogs: 'id, timestamp',
    });
    this.version(2).stores({ chats: 'id, updatedAt' }); // additive: the version 1 tables carry over unchanged
    this.version(3).stores({ decisions: 'id, capturedAt' }); // contract change 012, additive too
  }
}

export const db = new HybridDb();
