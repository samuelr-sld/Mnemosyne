import { beforeEach, describe, expect, it } from 'vitest';
import type { Citation, InferenceResult, MemoryItem } from '@hybrid/contracts';
import { createMockServices, resetMockScenarios } from '../../mocks';
import { createInitialSeedRecords } from '../../mocks/seedData';
import {
  buildAnswerAnnouncement,
  CLOUD_DEFAULT_STORAGE_KEY,
  DEFAULT_ASK_LIMITS,
  deleteSavedChat,
  enrichCitations,
  formatChatUpdatedAt,
  formatCitationScore,
  getAskComposerState,
  getImproveWithCloudState,
  getTurnTraceBadge,
  hasPriorGroundedTurn,
  isChatFullError,
  isChatOnlyCloudPayload,
  listSavedChats,
  nextQuestionAfterAskAbort,
  nextQuestionAfterAskStart,
  OFFLINE_CLOUD_REASON,
  openSavedChat,
  readActiveChatId,
  readAskHistory,
  readAskLimits,
  readAskTurnsLeft,
  readCloudByDefaultPref,
  resolveAskRoute,
  sortChatSummariesNewestFirst,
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

    expect(
      buildAnswerAnnouncement({
        turnNumber: 3,
        source: 'ON_DEVICE',
        citationCount: 0,
        answeredFromChat: true,
        answerText: 'Your first question asked about worker config.',
      })
    ).toBe(
      'Turn 3 answered on device (ON_DEVICE), answered from this chat (no notes cited). Your first question asked about worker config.'
    );

    expect(
      buildAnswerAnnouncement({
        turnNumber: 4,
        source: 'ON_DEVICE',
        citationCount: 0,
        answeredFromChat: false,
        answerText: 'Nothing found in your notes.',
      })
    ).toBe('Turn 4 answered on device (ON_DEVICE), 0 cited chunks. Nothing found in your notes.');
  });

  it('detects chat-only 0-citation turns from grounded history and cloud payload headers', () => {
    const turns = [
      { citationCount: 0, flagged: false },
      { citationCount: 2, flagged: true },
      { citationCount: 0, flagged: false },
      { citationCount: 1, flagged: false },
      { citationCount: 0, flagged: false },
    ];

    expect(hasPriorGroundedTurn(turns, 0)).toBe(false);
    expect(hasPriorGroundedTurn(turns, 2)).toBe(false);
    expect(hasPriorGroundedTurn(turns, 3)).toBe(false);
    expect(hasPriorGroundedTurn(turns, 4)).toBe(true);

    expect(isChatOnlyCloudPayload('Earlier in this chat:\nQ: Hi\nA: Hello', 0)).toBe(true);
    expect(isChatOnlyCloudPayload('Earlier in this chat:\nQ: Hi\nA: Hello', 1)).toBe(false);
    expect(isChatOnlyCloudPayload('What is my worker port?', 0)).toBe(false);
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

describe('saved chats helpers and mock AskService saved-chats lifecycle (BE #81)', () => {
  beforeEach(() => {
    resetMockScenarios();
  });

  it('formats updatedAt labels, detects ChatFullError, and sorts summaries newest first', () => {
    const now = Date.UTC(2026, 10, 27, 12, 0, 0);
    expect(formatChatUpdatedAt(now - 20_000, now)).toBe('Just now');
    expect(formatChatUpdatedAt(now - 5 * 60_000, now)).toBe('5m ago');
    expect(formatChatUpdatedAt(now - 3 * 3_600_000, now)).toBe('3h ago');
    expect(formatChatUpdatedAt(now - 26 * 3_600_000, now)).toBe('Yesterday');

    const fullErr = new Error('This chat is full, start a new chat.');
    fullErr.name = 'ChatFullError';
    expect(isChatFullError(fullErr)).toBe(true);
    expect(isChatFullError(new Error('Other'))).toBe(false);

    const sorted = sortChatSummariesNewestFirst([
      { id: 'c1', title: 'Old', createdAt: 10, updatedAt: 100, turnCount: 1 },
      { id: 'c2', title: 'New', createdAt: 20, updatedAt: 300, turnCount: 2 },
      { id: 'c3', title: 'Mid', createdAt: 15, updatedAt: 200, turnCount: 1 },
    ]);
    expect(sorted.map((c) => c.id)).toEqual(['c2', 'c3', 'c1']);
  });

  it('creates, lists, opens, deletes saved chats, enforces 10-turn limit, and allows Improve on full chats', async () => {
    const services = createMockServices();
    expect(readActiveChatId(services.ask)).toBeNull();
    expect(readAskLimits(services.ask)).toEqual(DEFAULT_ASK_LIMITS);
    expect(readAskTurnsLeft(services.ask, 0)).toBe(DEFAULT_ASK_LIMITS.maxChatTurns);
    expect(await listSavedChats(services.ask)).toEqual([]);

    // First answered ask creates a chat with a single-line 60-char title.
    const longQ =
      '  What is the   deployment schedule and\nescalation contact for production worker nodes?  ';
    await services.ask.askLocal(longQ);
    const firstChatId = readActiveChatId(services.ask);
    expect(firstChatId).not.toBeNull();
    expect(readAskTurnsLeft(services.ask, 1)).toBe(9);

    let list = await listSavedChats(services.ask);
    expect(list).toHaveLength(1);
    expect(list[0].title.length).toBeLessThanOrEqual(60);
    expect(list[0].title).not.toContain('\n');
    expect(list[0].turnCount).toBe(1);

    // Flagged cloud turn is saved in chat turns with flagged:true, excluded from history().
    const flaggedPrep = await services.egress.prepare({
      purpose: 'cloud_ask',
      prompt: 'Flagged note check?',
      memoryIds: ['mem-3'],
      acknowledgedFlagged: ['mem-3'],
    });
    expect(flaggedPrep.status).toBe('ready');
    if (flaggedPrep.status === 'ready') {
      await services.egress.approve(flaggedPrep.preview.draftId);
    }
    const reopenedFirst = await openSavedChat(services.ask, firstChatId!);
    expect(reopenedFirst?.turns).toHaveLength(2);
    expect(reopenedFirst?.turns[1].flagged).toBe(true);
    expect(readAskHistory(services.ask).map((h) => h.question)).toEqual([longQ]);

    // Improve replaces matching turn in place keeping original timestamp.
    const originalAt = reopenedFirst!.turns[0].at;
    const improveFirst = await services.egress.prepare({
      purpose: 'cloud_ask',
      prompt: longQ,
      memoryIds: ['mem-1'],
    });
    expect(improveFirst.status).toBe('ready');
    if (improveFirst.status === 'ready') {
      await services.egress.approve(improveFirst.preview.draftId);
    }
    const afterImprove = await openSavedChat(services.ask, firstChatId!);
    expect(afterImprove?.turns).toHaveLength(2);
    expect(afterImprove?.turns[0].source).toBe('IN_CLOUD');
    expect(afterImprove?.turns[0].at).toBe(originalAt);

    // Start a second chat and fill it to 10 turns (with a no-notes turn included).
    services.ask.newConversation();
    expect(readActiveChatId(services.ask)).toBeNull();
    expect(readAskTurnsLeft(services.ask, 0)).toBe(10);

    // Add 10 turns: 9 normal + 1 no-notes cloud ask.
    const noNotes = await services.egress.prepare({
      purpose: 'cloud_ask',
      prompt: 'Turn 1 no notes',
      memoryIds: [],
    });
    if (noNotes.status === 'ready') {
      await services.egress.approve(noNotes.preview.draftId);
    }
    const secondChatId = readActiveChatId(services.ask)!;
    expect(secondChatId).not.toBeNull();
    expect(secondChatId).not.toBe(firstChatId);

    // Prepare a gate while 9 turns remain, then fill up to 10 before approving.
    for (let i = 2; i <= 9; i++) {
      await services.ask.askLocal('Turn ' + i + ' question?');
    }
    expect(readAskTurnsLeft(services.ask, 9)).toBe(1);

    const raceGate = await services.egress.prepare({
      purpose: 'cloud_ask',
      prompt: 'Race turn 11?',
      memoryIds: ['mem-1'],
    });
    await services.ask.askLocal('Turn 10 question?');
    expect(readAskTurnsLeft(services.ask, 10)).toBe(0);

    // Full chat rejects askLocal, new egress.prepare, and the pre-full race approve with ChatFullError.
    await expect(services.ask.askLocal('Turn 11 local?')).rejects.toMatchObject({
      name: 'ChatFullError',
    });
    await expect(
      services.egress.prepare({
        purpose: 'cloud_ask',
        prompt: 'Turn 11 cloud?',
        memoryIds: ['mem-1'],
      })
    ).rejects.toMatchObject({ name: 'ChatFullError' });
    if (raceGate.status === 'ready') {
      await expect(services.egress.approve(raceGate.preview.draftId)).rejects.toMatchObject({
        name: 'ChatFullError',
      });
    }

    // Improve with cloud on an existing turn still works on a full 10-turn chat.
    const improveFull = await services.egress.prepare({
      purpose: 'cloud_ask',
      prompt: 'Turn 10 question?',
      memoryIds: ['mem-1'],
    });
    expect(improveFull.status).toBe('ready');
    if (improveFull.status === 'ready') {
      await services.egress.approve(improveFull.preview.draftId);
    }
    const secondFull = await openSavedChat(services.ask, secondChatId);
    expect(secondFull?.turns).toHaveLength(10);
    expect(secondFull?.turns[9].source).toBe('IN_CLOUD');

    // listChats orders newest updated first; unknown openChat rejects; delete active clears activeChatId.
    list = await listSavedChats(services.ask);
    expect(list.map((c) => c.id)).toEqual([secondChatId, firstChatId]);
    await expect(openSavedChat(services.ask, 'chat-does-not-exist')).rejects.toThrow(/Unknown chat/);

    await deleteSavedChat(services.ask, secondChatId);
    expect(readActiveChatId(services.ask)).toBeNull();
    expect(readAskTurnsLeft(services.ask, 0)).toBe(10);
    expect((await listSavedChats(services.ask)).map((c) => c.id)).toEqual([firstChatId]);
  });

  it('reads ask.limits?.() with { maxChatTurns: 10, historyTurns: 3 } fallback and clamps readAskTurnsLeft dynamically', () => {
    const services = createMockServices();
    const askAboveTen = {
      ...services.ask,
      limits: () => ({ maxChatTurns: 25, historyTurns: 5 }),
      turnsLeft: () => 18,
    };
    expect(readAskLimits(askAboveTen)).toEqual({ maxChatTurns: 25, historyTurns: 5 });
    expect(readAskTurnsLeft(askAboveTen, 0)).toBe(18);

    const askAboveMax = {
      ...services.ask,
      limits: () => ({ maxChatTurns: 25, historyTurns: 5 }),
      turnsLeft: () => 30,
    };
    expect(readAskTurnsLeft(askAboveMax, 0)).toBe(25);

    const askBelowTen = {
      ...services.ask,
      limits: () => ({ maxChatTurns: 4, historyTurns: 1 }),
      turnsLeft: () => 8,
    };
    expect(readAskLimits(askBelowTen)).toEqual({ maxChatTurns: 4, historyTurns: 1 });
    expect(readAskTurnsLeft(askBelowTen, 0)).toBe(4);

    const askFallbackOnly = {
      ...services.ask,
      limits: () => ({ maxChatTurns: 15, historyTurns: 2 }),
      turnsLeft: undefined,
    };
    expect(readAskTurnsLeft(askFallbackOnly, 4)).toBe(11);
  });
});

describe('Ask composer state while running and offline Improve with cloud (S1, S4)', () => {
  it('keeps question input editable while busy and blocks only submit and Enter until answer finishes', () => {
    expect(
      getAskComposerState({ isBusy: true, isChatFull: false, routeTarget: 'local' })
    ).toEqual({
      inputDisabled: false,
      submitDisabled: true,
      canSubmitOnEnter: false,
    });

    expect(
      getAskComposerState({ isBusy: false, isChatFull: false, routeTarget: 'local' })
    ).toEqual({
      inputDisabled: false,
      submitDisabled: false,
      canSubmitOnEnter: true,
    });

    expect(
      getAskComposerState({ isBusy: false, isChatFull: false, routeTarget: 'cloud' })
    ).toEqual({
      inputDisabled: false,
      submitDisabled: false,
      canSubmitOnEnter: true,
    });

    expect(
      getAskComposerState({ isBusy: false, isChatFull: false, routeTarget: 'checking' })
    ).toEqual({
      inputDisabled: false,
      submitDisabled: true,
      canSubmitOnEnter: false,
    });

    expect(
      getAskComposerState({ isBusy: false, isChatFull: true, routeTarget: 'local' })
    ).toEqual({
      inputDisabled: true,
      submitDisabled: true,
      canSubmitOnEnter: false,
    });
  });

  it('preserves text typed while an answer runs and restores aborted submits only when empty', () => {
    expect(nextQuestionAfterAskStart('First question?', 'First question?', false)).toBe('');
    expect(nextQuestionAfterAskStart('Follow-up typed while retrying', 'Old question?', true)).toBe(
      'Follow-up typed while retrying'
    );
    expect(nextQuestionAfterAskStart('  Old question?  ', 'Old question?', true)).toBe('');

    expect(nextQuestionAfterAskAbort('Typed next question', 'Submitted question')).toBe(
      'Typed next question'
    );
    expect(nextQuestionAfterAskAbort('   ', 'Submitted question')).toBe('Submitted question');
  });

  it('disables Improve with cloud with an offline reason when offline', () => {
    expect(getImproveWithCloudState({ isBusy: false, isOffline: true })).toEqual({
      disabled: true,
      reason: OFFLINE_CLOUD_REASON,
    });
    expect(getImproveWithCloudState({ isBusy: true, isOffline: true })).toEqual({
      disabled: true,
      reason: OFFLINE_CLOUD_REASON,
    });
    expect(getImproveWithCloudState({ isBusy: true, isOffline: false })).toEqual({
      disabled: true,
      reason: null,
    });
    expect(getImproveWithCloudState({ isBusy: false, isOffline: false })).toEqual({
      disabled: false,
      reason: null,
    });
  });
});
