import { describe, expect, it } from 'vitest';
import { mockSanitized } from './testing';

describe('mockSanitized', () => {
  it('returns the same text, typed as SanitizedText', () => {
    expect(mockSanitized('hello [API_KEY_1]')).toBe('hello [API_KEY_1]');
  });
});
