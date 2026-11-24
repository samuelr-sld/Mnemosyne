import { beforeEach, describe, expect, it } from 'vitest';
import { escapePlaceholders } from '@hybrid/shield';
import { HybridDb } from '../memory/db';
import { rehydrate } from './rehydrate';

let db: HybridDb;
beforeEach(async () => {
  db = new HybridDb(`rehydrate-${crypto.randomUUID()}`);
  await db.entities.bulkAdd([
    { placeholder: '[API_KEY_1]', value: 'FAKE-KEY-VALUE', category: 'api_key' },
    { placeholder: '[PERSON_1]', value: 'Juan Dela Cruz', category: 'person_name' },
  ]);
});

describe('rehydrate (G5)', () => {
  it.each(['[API_KEY_1]', 'API_KEY_1', '[Api Key 1]', '`[API_KEY_1]`', '`API_KEY_1`', '[ api_key_1 ]', '[api key 1]'])('resolves %s', async (form) => {
    const r = await rehydrate(db, `Set ${form} now`);
    expect(r).toEqual({ text: 'Set FAKE-KEY-VALUE now', unknownPlaceholders: [] });
  });

  it('flags unknown placeholders with offsets into the output and leaves them as written', async () => {
    const r = await rehydrate(db, '[PERSON_1] uses [API_KEY_9] and [PHONE_2]');
    expect(r.text).toBe('Juan Dela Cruz uses [API_KEY_9] and [PHONE_2]');
    expect(r.unknownPlaceholders.map((u) => [u.placeholder, r.text.slice(u.start, u.end)])).toEqual([
      ['[API_KEY_9]', '[API_KEY_9]'],
      ['[PHONE_2]', '[PHONE_2]'],
    ]);
  });

  it('leaves ordinary prose alone', async () => {
    const r = await rehydrate(db, 'Note [1] says see item 2 of http_2, UTF_8 and phone 2');
    expect(r).toEqual({ text: 'Note [1] says see item 2 of http_2, UTF_8 and phone 2', unknownPlaceholders: [] });
  });

  it('does not resolve a literal placeholder that was escaped at ingestion', async () => {
    const r = await rehydrate(db, escapePlaceholders('the doc says [API_KEY_1] and API_KEY_1'));
    expect(r.text).toBe('the doc says [A​PI_KEY_1] and A​PI_KEY_1');
    expect(r.unknownPlaceholders).toEqual([]);
  });
});
