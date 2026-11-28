import { describe, expect, it } from 'vitest';
import { fallbackSummary, hasPlaceholder, hideValues } from './summary';

const maria = [{ value: 'Maria Lopez', category: 'person_name' }];

describe('hideValues', () => {
  it('hides the full name and each part, in any case and in tag form', () => {
    const out = hideValues('Maria Lopez said MARIA will call. Ask lopez. #maria maria-lopez maria_notes', maria);
    expect(out).not.toMatch(/maria|lopez/i);
    expect(out).toContain('someone said someone will call');
  });

  it('keeps other words, particles and longer words that only contain a name part', () => {
    const out = hideValues('The dela Cruz file on Mariana', [...maria, { value: 'Juan dela Cruz', category: 'person_name' }]);
    expect(out).toBe('The dela someone file on Mariana');
  });

  it('hides a codename and an address without splitting them into words', () => {
    const out = hideValues('Project Bluebird meets at 12 Mabini St. The project is late.', [
      { value: 'Project Bluebird', category: 'project_codename' },
      { value: '12 Mabini St', category: 'address' },
    ]);
    expect(out).toBe('a project meets at a place. The project is late.');
  });
});

describe('hasPlaceholder', () => {
  it('matches a tag that is or contains a placeholder, in the shapes Nano returns', () => {
    for (const tag of ['[API_KEY_1]', '#[API_KEY_1]', '#[api_key_1]', 'key-[EMAIL_2]', '[ api key 1 ]', 'api_key_1', '#EMAIL_12', '[api_key_1']) {
      expect(hasPlaceholder(tag), tag).toBe(true);
    }
  });

  it('keeps ordinary tags, label tags included', () => {
    for (const tag of ['release', '#deploy', 'api-key', 'note', 'sprint_3_review', 'es2022', 'q4']) expect(hasPlaceholder(tag), tag).toBe(false);
  });
});

describe('fallbackSummary', () => {
  it('is built from the type, size and placeholder labels only', () => {
    const r = fallbackSummary('note', 'Maria Lopez uses [EMAIL_1], [EMAIL_2] and [API_KEY_1]');
    expect(r).toEqual({ summary: 'A note of 7 words. Redacted: 2 email, 1 api key.', tags: ['note', 'email', 'api-key'] });
    expect(JSON.stringify(r)).not.toMatch(/maria/i);
  });
});
