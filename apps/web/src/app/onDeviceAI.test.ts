import { describe, expect, it } from 'vitest';
import {
  clampFraction,
  formatDownloadPercent,
  getOnDeviceAIStatusCopy,
} from './onDeviceAI';

describe('onDeviceAI helpers', () => {
  it('clamps fractions into [0, 1]', () => {
    expect(clampFraction(0.42)).toBe(0.42);
    expect(clampFraction(-0.5)).toBe(0);
    expect(clampFraction(1.5)).toBe(1);
    expect(clampFraction(Number.NaN)).toBe(0);
    expect(clampFraction(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('formats download fractions as rounded percentages', () => {
    expect(formatDownloadPercent(0)).toBe(0);
    expect(formatDownloadPercent(0.426)).toBe(43);
    expect(formatDownloadPercent(1)).toBe(100);
    expect(formatDownloadPercent(-1)).toBe(0);
    expect(formatDownloadPercent(2)).toBe(100);
  });

  it('maps every LocalStatus | null to aligned UI copy without stale download-required text', () => {
    const checking = getOnDeviceAIStatusCopy(null, null);
    expect(checking).toEqual({
      chipLabel: 'Checking on-device AI...',
      progressLabel: null,
      showEnableButton: false,
      showAskWithCloudAction: false,
    });

    const ready = getOnDeviceAIStatusCopy('ready', null);
    expect(ready).toEqual({
      chipLabel: 'Full protection (Nano ready)',
      progressLabel: null,
      showEnableButton: false,
      showAskWithCloudAction: false,
    });
    expect(ready.chipLabel.toLowerCase()).not.toContain('download required');

    const needsDownload = getOnDeviceAIStatusCopy('needs_download', null);
    expect(needsDownload).toEqual({
      chipLabel: 'Rules only',
      progressLabel: null,
      showEnableButton: true,
      showAskWithCloudAction: false,
    });
    expect(needsDownload.chipLabel.toLowerCase()).not.toContain('download required');

    const downloadingNoPct = getOnDeviceAIStatusCopy('downloading', null);
    expect(downloadingNoPct).toEqual({
      chipLabel: 'Rules only',
      progressLabel: 'Downloading Nano...',
      showEnableButton: false,
      showAskWithCloudAction: false,
    });

    const downloadingWithPct = getOnDeviceAIStatusCopy('downloading', 0.55);
    expect(downloadingWithPct).toEqual({
      chipLabel: 'Rules only',
      progressLabel: 'Downloading Nano: 55%',
      showEnableButton: false,
      showAskWithCloudAction: false,
    });

    const unavailable = getOnDeviceAIStatusCopy('unavailable', null);
    expect(unavailable).toEqual({
      chipLabel: 'Rules only (Nano not supported on this device)',
      progressLabel: null,
      showEnableButton: false,
      showAskWithCloudAction: true,
    });
  });
});
