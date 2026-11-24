import { describe, expect, it } from 'vitest';
import type { Citation, MemoryItem } from '@hybrid/contracts';
import { createInitialSeedRecords } from '../../mocks/seedData';
import {
  CLOUD_DEFAULT_STORAGE_KEY,
  enrichCitations,
  formatCitationScore,
  readCloudByDefaultPref,
  resolveAskRoute,
  summarizeAskMemories,
  truncateChunkText,
  uniqueCitedMemoryIds,
  writeCloudByDefaultPref,
} from './askHelpers';

describe('formatCitationScore', () => {
  it('formats finite scores and clamps percent safely', () => {
    expect(formatCitationScore(0.876)).toEqual({ label: '0.88', percent: 88 });
    expect(formatCitationScore(1.25)).toEqual({ label: '1.25', percent: 100 });
    expect(formatCitationScore(-0.2)).toEqual({ label: '-0.20', percent: 0 });
    expect(formatCitationScore(Number.NaN)).toEqual({ label: '0.00', percent: 0 });
  });
});

describe('truncateChunkText', () => {
  it('leaves short text untouched and truncates long text cleanly', () => {
    const short = 'Short chunk text.';
    expect(truncateChunkText(short, 40)).toEqual({
      previewText: short,
      isTruncated: false,
    });

    const long =
      'Alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau.';
    const truncated = truncateChunkText(long, 45);
    expect(truncated.isTruncated).toBe(true);
    expect(truncated.previewText.endsWith('...')).toBe(true);
    expect(truncated.previewText.length).toBeLessThanOrEqual(48);
  });

  it('never splits a UTF-16 surrogate pair when truncating emoji', () => {
    const text = '12345🔑67890';
    // Index 5 is high surrogate of 🔑, index 6 is low surrogate.
    const result = truncateChunkText(text, 6);
    expect(result.isTruncated).toBe(true);
    expect(result.previewText).toBe('12345...');
    const rawPrefix = result.previewText.slice(0, -3);
    const lastCode = rawPrefix.charCodeAt(rawPrefix.length - 1);
    expect(lastCode >= 0xd800 && lastCode <= 0xdbff).toBe(false);
  });
});

describe('enrichCitations', () => {
  it('enriches citations from memory metadata and falls back to memoryId when missing', () => {
    const seeds = createInitialSeedRecords();
    const memoryMap = new Map<string, MemoryItem>(seeds.map((item) => [item.id, item]));

    const citations: Citation[] = [
      {
        memoryId: 'mem-1',
        chunkIndex: 0,
        text: seeds.find((s) => s.id === 'mem-1')!.rawText,
        score: 0.914,
      },
      {
        memoryId: 'mem-missing',
        chunkIndex: 2,
        text: 'Orphaned chunk preview text.',
        score: 0.62,
      },
    ];

    const enriched = enrichCitations(citations, memoryMap);
    expect(enriched).toHaveLength(2);

    expect(enriched[0].title).toBe('Local worker .env sample');
    expect(enriched[0].memory?.protection).toBe('full');
    expect(enriched[0].chunkLabel).toBe('chunk #0');
    expect(enriched[0].scoreLabel).toBe('0.91');
    expect(enriched[0].scorePercent).toBe(91);

    expect(enriched[1].memory).toBeNull();
    expect(enriched[1].title).toBe('mem-missing');
    expect(enriched[1].chunkLabel).toBe('chunk #2');
    expect(enriched[1].scoreLabel).toBe('0.62');
  });
});

describe('summarizeAskMemories and uniqueCitedMemoryIds', () => {
  it('summarizes eligible, flagged, and rules_only counts on seeded memories', () => {
    const seeds = createInitialSeedRecords();
    expect(summarizeAskMemories(seeds)).toEqual({
      totalCount: 5,
      eligibleCount: 4,
      flaggedCount: 1,
      rulesOnlyCount: 2,
    });
  });

  it('deduplicates cited memory IDs while preserving first-seen order', () => {
    const citations: Citation[] = [
      { memoryId: 'mem-5', chunkIndex: 0, text: 'a', score: 0.9 },
      { memoryId: 'mem-1', chunkIndex: 1, text: 'b', score: 0.85 },
      { memoryId: 'mem-5', chunkIndex: 2, text: 'c', score: 0.8 },
      { memoryId: 'mem-2', chunkIndex: 0, text: 'd', score: 0.7 },
    ];
    expect(uniqueCitedMemoryIds(citations)).toEqual(['mem-5', 'mem-1', 'mem-2']);
  });
});

describe('resolveAskRoute and cloud-by-default preference (P2-FE-02)', () => {
  it('routes Nano-first by default, falls back to Nano offline, and sends Nano-unavailable states to Egress Gate', () => {
    expect(
      resolveAskRoute({ localStatus: null, cloudByDefault: false, isOffline: false })
    ).toBe('checking');

    expect(
      resolveAskRoute({ localStatus: 'ready', cloudByDefault: false, isOffline: false })
    ).toBe('local');
    expect(
      resolveAskRoute({ localStatus: 'ready', cloudByDefault: false, isOffline: true })
    ).toBe('local');

    expect(
      resolveAskRoute({ localStatus: 'ready', cloudByDefault: true, isOffline: false })
    ).toBe('cloud');
    expect(
      resolveAskRoute({ localStatus: 'ready', cloudByDefault: true, isOffline: true })
    ).toBe('local_fallback');

    expect(
      resolveAskRoute({ localStatus: 'unavailable', cloudByDefault: false, isOffline: false })
    ).toBe('cloud');
    expect(
      resolveAskRoute({ localStatus: 'needs_download', cloudByDefault: false, isOffline: false })
    ).toBe('cloud');
    expect(
      resolveAskRoute({ localStatus: 'downloading', cloudByDefault: false, isOffline: false })
    ).toBe('cloud');
  });

  it('defaults cloud-by-default preference to false and handles missing storage safely', () => {
    expect(CLOUD_DEFAULT_STORAGE_KEY).toBe('hybrid.ask.cloudByDefault');
    expect(readCloudByDefaultPref()).toBe(false);
    writeCloudByDefaultPref(true);
    expect(readCloudByDefaultPref()).toBe(false);
  });
});
