import { describe, expect, it } from 'vitest';
import {
  EXTENSION_WRITE_ONLY_CLAIM,
  PRIVACY_CLAIM,
  PRODUCT_MONIKER,
  PRODUCT_NAME,
  PRODUCT_TAGLINE,
  STORAGE_POSITIONING_DETAIL,
  STORAGE_POSITIONING_SHORT,
} from './branding';

describe('app/branding (P3-FE-02 D15/D16 copy)', () => {
  it('sets D16 product name and moniker to Mnemosyne', () => {
    expect(PRODUCT_NAME).toBe('Mnemosyne');
    expect(PRODUCT_MONIKER).toBe('Mn');
  });

  it('uses the approved privacy claim without claiming zero PII leaves the device', () => {
    expect(PRIVACY_CLAIM).toBe(
      "Nothing leaves the device without local scrubbing. You choose what's kept when you save."
    );
    expect(PRIVACY_CLAIM.toLowerCase()).not.toContain('zero pii');
  });

  it('states D15 local-only storage positioning accurately without overclaiming protection', () => {
    expect(STORAGE_POSITIONING_SHORT).toContain('IndexedDB');
    expect(STORAGE_POSITIONING_SHORT).toContain('no account');
    expect(STORAGE_POSITIONING_SHORT).toContain('no cloud sync');
    expect(STORAGE_POSITIONING_SHORT).toContain('no encryption at rest');

    expect(STORAGE_POSITIONING_DETAIL).toContain('browser profile');
    expect(STORAGE_POSITIONING_DETAIL).toContain('IndexedDB');
    expect(STORAGE_POSITIONING_DETAIL).toContain('encryption at rest');
    expect(EXTENSION_WRITE_ONLY_CLAIM).toBe(
      'The extension can write to your second brain but can never read it.'
    );
  });

  it('contains no em-dashes in UI copy constants', () => {
    const allCopy = [
      PRODUCT_NAME,
      PRODUCT_MONIKER,
      PRODUCT_TAGLINE,
      PRIVACY_CLAIM,
      STORAGE_POSITIONING_SHORT,
      STORAGE_POSITIONING_DETAIL,
      EXTENSION_WRITE_ONLY_CLAIM,
    ];
    for (const text of allCopy) {
      expect(text).not.toContain('\u2014');
    }
  });
});
