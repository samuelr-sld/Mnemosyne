import { expect, it } from 'vitest';
import { labelFor } from './namer';

it('labelFor maps known and Nano categories and upper-cases unknown ones', () => {
  expect(labelFor('email')).toBe('EMAIL');
  expect(labelFor('person_name')).toBe('PERSON');
  expect(labelFor('project_codename')).toBe('PROJECT');
  expect(labelFor('weird_thing')).toBe('WEIRD_THING');
});
