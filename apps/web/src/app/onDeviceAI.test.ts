import { describe, expect, it } from 'vitest';
import { clampFraction, formatDownloadPercent } from './onDeviceAI';

describe('onDeviceAI download progress helpers', () => {
  it('clamps finite fractions to [0, 1] and defaults non-finite values to 0', () => {
    expect(clampFraction(0)).toBe(0);
    expect(clampFraction(0.333)).toBe(0.333);
    expect(clampFraction(0.5)).toBe(0.5);
    expect(clampFraction(1)).toBe(1);
    expect(clampFraction(-0.25)).toBe(0);
    expect(clampFraction(1.75)).toBe(1);
    expect(clampFraction(Number.NaN)).toBe(0);
    expect(clampFraction(Number.POSITIVE_INFINITY)).toBe(0);
    expect(clampFraction(Number.NEGATIVE_INFINITY)).toBe(0);
  });

  it('formats SDK fractions into rounded integer percentages', () => {
    expect(formatDownloadPercent(0)).toBe(0);
    expect(formatDownloadPercent(0.333)).toBe(33);
    expect(formatDownloadPercent(0.5)).toBe(50);
    expect(formatDownloadPercent(0.996)).toBe(100);
    expect(formatDownloadPercent(1)).toBe(100);
    expect(formatDownloadPercent(-0.1)).toBe(0);
    expect(formatDownloadPercent(1.4)).toBe(100);
    expect(formatDownloadPercent(Number.NaN)).toBe(0);
    expect(formatDownloadPercent(Number.POSITIVE_INFINITY)).toBe(0);
  });
});
