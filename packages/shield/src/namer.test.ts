import { expect, it } from 'vitest';
import { labelFor } from './namer';

it('labelFor maps known and Nano categories and upper-cases unknown ones', () => {
  expect(labelFor('email')).toBe('EMAIL');
  expect(labelFor('person_name')).toBe('PERSON');
  expect(labelFor('project_codename')).toBe('PROJECT');
  expect(labelFor('weird_thing')).toBe('WEIRD_THING');
});

it('escapePlaceholders breaks literal placeholder-like text and redact(escape) leaves findings alone', async () => {
  const { escapePlaceholders, placeholderMatches } = await import('./namer');
  const { redact } = await import('./merge');
  expect(placeholderMatches('a [Api Key 1] b `TOKEN_2` c')).toMatchObject([{ placeholder: '[API_KEY_1]' }, { placeholder: '[TOKEN_2]' }]);
  expect(placeholderMatches(escapePlaceholders('[API_KEY_1] API_KEY_1'))).toEqual([]);
  const f = { start: 11, end: 14, category: 'email', tier: 'hard', source: 'rules' } as never;
  expect(redact('[PERSON_1] abc [PERSON_1]', [f], () => '[EMAIL_1]', true).text).toBe('[P​ERSON_1] [EMAIL_1] [P​ERSON_1]');
});
