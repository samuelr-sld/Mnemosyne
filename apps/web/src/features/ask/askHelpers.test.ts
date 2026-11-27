import { beforeEach, describe, expect, it } from 'vitest';
import type { Citation, InferenceResult, MemoryItem } from '@hybrid/contracts';
import { createMockServices, resetMockScenarios } from '../../mocks';
import { createInitialSeedRecords } from '../../mocks/seedData';
import {
  buildAnswerAnnouncement,
  CLOUD_DEFAULT_STORAGE_KEY,
  enrichCitations,
  formatCitationScore,
  getTurnTraceBadge,
  readAskHistory,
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

describe('multi-turn Ask thread helpers and mock AskService.history()', () => {
  beforeEach(() => {
    resetMockScenarios();
  });

  it('derives Trace badges from real InferenceResult fields and restored history', () => {
    const localInf: InferenceResult = {
      text: 'ok',
      requestedMode: 'ONLY_ON_DEVICE',
      inferenceSource: 'ON_DEVICE',
      latencyMs: 640,
    };
    const cloudInf: InferenceResult = {
      text: 'ok',
      requestedMode: 'ONLY_IN_CLOUD',
      inferenceSource: 'IN_CLOUD',
      latencyMs: 920,
    };

    expect(getTurnTraceBadge({ localInference: localInf, cloudInference: null })).toEqual({
      label: 'ON_DEVICE',
      tone: 'local',
      latencySummary: '640 ms',
    });
    expect(getTurnTraceBadge({ localInference: null, cloudInference: cloudInf })).toEqual({
      label: 'IN_CLOUD',
      tone: 'cloud',
      latencySummary: '920 ms',
    });
    expect(getTurnTraceBadge({ localInference: localInf, cloudInference: cloudInf })).toEqual({
      label: 'ON_DEVICE -> IN_CLOUD',
      tone: 'hybrid',
      latencySummary: '640 ms -> 920 ms',
    });
    expect(
      getTurnTraceBadge({ localInference: null, cloudInference: null, restoredFromHistory: true })
    ).toEqual({
      label: 'ON_DEVICE',
      tone: 'local',
      latencySummary: null,
    });
    expect(
      getTurnTraceBadge({
        localInference: null,
        cloudInference: null,
        restoredSource: 'IN_CLOUD',
      })
    ).toEqual({
      label: 'IN_CLOUD',
      tone: 'cloud',
      latencySummary: null,
    });
    expect(
      getTurnTraceBadge({
        localInference: null,
        cloudInference: null,
        restoredSource: 'ON_DEVICE',
      })
    ).toEqual({
      label: 'ON_DEVICE',
      tone: 'local',
      latencySummary: null,
    });
    expect(getTurnTraceBadge({ localInference: null, cloudInference: null })).toBeNull();
  });

  it('formats accessible screen-reader live announcements for local and cloud answers', () => {
    const longAnswer = 'Word '.repeat(60).trim();
    const localMsg = buildAnswerAnnouncement({
      turnNumber: 1,
      source: 'ON_DEVICE',
      citationCount: 1,
      answerText: longAnswer,
    });
    expect(localMsg.startsWith('Turn 1 answered on device (ON_DEVICE), 1 cited chunk. ')).toBe(
      true
    );
    expect(localMsg.endsWith('...')).toBe(true);

    expect(
      buildAnswerAnnouncement({
        turnNumber: 2,
        source: 'IN_CLOUD',
        citationCount: 2,
        answerText: 'Cloud response ready.',
      })
    ).toBe('Turn 2 answered in cloud (IN_CLOUD), 2 cited chunks. Cloud response ready.');

    expect(
      buildAnswerAnnouncement({
        turnNumber: 1,
        source: 'IN_CLOUD',
        improved: true,
        citationCount: 1,
        answerText: 'Improved cloud answer.',
      })
    ).toBe('Turn 1 improved in cloud (IN_CLOUD). Improved cloud answer.');
  });

  it('records up to 3 grounded ON_DEVICE/IN_CLOUD turns oldest-first, replaces on Improve, and clears via newConversation', async () => {
    const services = createMockServices();
    expect(readAskHistory(services.ask)).toEqual([]);

    await services.ask.askLocal('First question?');
    await services.ask.askLocal('Second question?');
    await services.ask.askLocal('Third question?');
    await services.ask.askLocal('Fourth question?');

    const history = readAskHistory(services.ask);
    expect(history).toHaveLength(3);
    expect(history.map((h) => [h.question, h.source])).toEqual([
      ['Second question?', 'ON_DEVICE'],
      ['Third question?', 'ON_DEVICE'],
      ['Fourth question?', 'ON_DEVICE'],
    ]);
    expect(history[0].citationIds.length).toBeGreaterThan(0);
    expect(new Set(history[0].citationIds).size).toBe(history[0].citationIds.length);

    // Defensive copy check: mutating the returned array does not mutate internal service state.
    history[0].citationIds.push('tampered-id');
    history.pop();
    expect(readAskHistory(services.ask)).toHaveLength(3);
    expect(readAskHistory(services.ask)[0].citationIds).not.toContain('tampered-id');

    // Improve with cloud replaces the matching turn in place with source: 'IN_CLOUD'.
    const improvePrep = await services.egress.prepare({
      purpose: 'cloud_ask',
      prompt: 'Third question?',
      memoryIds: ['mem-1'],
    });
    expect(improvePrep.status).toBe('ready');
    if (improvePrep.status === 'ready') {
      await services.egress.approve(improvePrep.preview.draftId);
    }
    expect(readAskHistory(services.ask).map((h) => [h.question, h.source])).toEqual([
      ['Second question?', 'ON_DEVICE'],
      ['Third question?', 'IN_CLOUD'],
      ['Fourth question?', 'ON_DEVICE'],
    ]);

    // New cloud_ask with notes appends with source: 'IN_CLOUD' and trims to max 3.
    const cloudNew = await services.egress.prepare({
      purpose: 'cloud_ask',
      prompt: 'Fifth cloud question?',
      memoryIds: ['mem-1', 'mem-1'],
    });
    expect(cloudNew.status).toBe('ready');
    if (cloudNew.status === 'ready') {
      await services.egress.approve(cloudNew.preview.draftId);
    }
    const afterCloudNew = readAskHistory(services.ask);
    expect(afterCloudNew.map((h) => [h.question, h.source])).toEqual([
      ['Third question?', 'IN_CLOUD'],
      ['Fourth question?', 'ON_DEVICE'],
      ['Fifth cloud question?', 'IN_CLOUD'],
    ]);
    expect(afterCloudNew[2].citationIds).toEqual(['mem-1']);

    // Cloud ask with no memories, acknowledged flagged memory, or synthesis is NOT recorded.
    const noNotesCloud = await services.egress.prepare({
      purpose: 'cloud_ask',
      prompt: 'No notes cloud?',
      memoryIds: [],
    });
    if (noNotesCloud.status === 'ready') {
      await services.egress.approve(noNotesCloud.preview.draftId);
    }
    const flaggedCloud = await services.egress.prepare({
      purpose: 'cloud_ask',
      prompt: 'Flagged cloud?',
      memoryIds: ['mem-3'],
      acknowledgedFlagged: ['mem-3'],
    });
    if (flaggedCloud.status === 'ready') {
      await services.egress.approve(flaggedCloud.preview.draftId);
    }
    const synthPrep = await services.synthesize.prepare(['mem-1'], 'Summarize');
    if (synthPrep.status === 'ready') {
      await services.egress.approve(synthPrep.preview.draftId);
    }
    expect(readAskHistory(services.ask).map((h) => h.question)).toEqual([
      ['Third question?'],
      ['Fourth question?'],
      ['Fifth cloud question?'],
    ].flat());

    // newConversation() clears history and ignores in-flight askLocal AND pre-prepared gate approvals.
    const preResetGate = await services.egress.prepare({
      purpose: 'cloud_ask',
      prompt: 'Prepared before reset?',
      memoryIds: ['mem-1'],
    });
    const inFlight = services.ask.askLocal('In-flight before reset?');
    services.ask.newConversation();
    await inFlight;
    if (preResetGate.status === 'ready') {
      await services.egress.approve(preResetGate.preview.draftId);
    }
    expect(readAskHistory(services.ask)).toEqual([]);

    // Zero-citation local answers are not recorded in history.
    const all = await services.memory.list();
    for (const item of all) {
      await services.memory.remove(item.id);
    }
    const zeroCitations = await services.ask.askLocal('Anything left?');
    expect(zeroCitations.citations).toEqual([]);
    expect(readAskHistory(services.ask)).toEqual([]);
  });
});
