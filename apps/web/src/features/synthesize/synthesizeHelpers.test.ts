import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Suggestion } from '@hybrid/contracts';
import { createMockServices, resetMockScenarios, updateMockScenarios } from '../../mocks';
import { createInitialSeedRecords } from '../../mocks/seedData';
import {
  buildSafeCopyPendingSuggestions,
  computeSynthesizeActions,
  formatSelectedMemoriesCount,
  loadSafeCopyPendingSuggestions,
  reconcileSelectedMemoryIds,
  summarizeSynthesizeSelection,
} from './synthesizeHelpers';

describe('synthesizeHelpers selection and actions', () => {
  it('reconciles stale selected IDs against live Vault memories and summarizes flags', () => {
    const seeds = createInitialSeedRecords();
    const reconciled = reconcileSelectedMemoryIds(['mem-1', 'mem-deleted', 'mem-3'], seeds);
    expect(reconciled).toEqual(['mem-1', 'mem-3']);

    const summary = summarizeSynthesizeSelection(reconciled, seeds);
    expect(summary.selectedCount).toBe(2);
    expect(summary.rulesOnlyIds).toEqual(['mem-3']);
    expect(summary.flaggedIds).toEqual(['mem-3']);
    expect(summary.cleanSelectableIds).toEqual(['mem-1', 'mem-2', 'mem-4', 'mem-5']);
  });

  it('disables cloud synthesis offline while keeping Safe Copy available', () => {
    const offlineState = computeSynthesizeActions({
      selectedCount: 2,
      instruction: 'Summarize notes',
      isOffline: true,
      isBusy: false,
    });
    expect(offlineState.canSafeCopy).toBe(true);
    expect(offlineState.canSynthesize).toBe(false);
    expect(offlineState.synthesizeDisabledReason).toMatch(/offline/i);

    const emptySelection = computeSynthesizeActions({
      selectedCount: 0,
      instruction: 'Summarize notes',
      isOffline: false,
      isBusy: false,
    });
    expect(emptySelection.canSafeCopy).toBe(false);
    expect(emptySelection.canSynthesize).toBe(false);

    const noInstruction = computeSynthesizeActions({
      selectedCount: 1,
      instruction: '   ',
      isOffline: false,
      isBusy: false,
    });
    expect(noInstruction.canSafeCopy).toBe(true);
    expect(noInstruction.canSynthesize).toBe(false);
    expect(noInstruction.synthesizeDisabledReason).toMatch(/instruction/i);
  });

  it('formats singular and plural selected memory counts', () => {
    expect(formatSelectedMemoriesCount(0)).toBe('0 memories selected');
    expect(formatSelectedMemoriesCount(1)).toBe('1 memory selected');
    expect(formatSelectedMemoriesCount(2)).toBe('2 memories selected');
  });
});

describe('mock SynthesizeService and Safe Copy blocking flow (P2-FE-03 / G6)', () => {
  beforeEach(() => {
    resetMockScenarios();
  });

  it('blocks prepare and safeCopy for flagged memories until acknowledged, and keeps safeCopy working offline', async () => {
    const services = createMockServices();

    const blockedPrepare = await services.synthesize.prepare(['mem-1', 'mem-3'], 'Summarize');
    expect(blockedPrepare).toEqual({ status: 'blocked', flaggedMemoryIds: ['mem-3'] });

    const blockedCopy = await services.synthesize.safeCopy(['mem-1', 'mem-3']);
    expect(blockedCopy).toEqual({ status: 'blocked', flaggedMemoryIds: ['mem-3'] });

    const readyPrepare = await services.synthesize.prepare(['mem-1', 'mem-3'], 'Summarize', [
      'mem-3',
    ]);
    expect(readyPrepare.status).toBe('ready');

    updateMockScenarios({ simulateOffline: true });
    await expect(
      services.synthesize.prepare(['mem-1'], 'Summarize')
    ).rejects.toThrow(/offline/i);

    const offlineSafeCopy = await services.synthesize.safeCopy(['mem-1', 'mem-3'], ['mem-3']);
    expect(offlineSafeCopy.status).toBe('ready');
    if (offlineSafeCopy.status === 'ready') {
      expect(offlineSafeCopy.log.purpose).toBe('safe_copy');
      expect(offlineSafeCopy.log.redactedCount).toBeGreaterThan(0);
      expect(offlineSafeCopy.text).toContain('[API_KEY_1]');
    }
  });
});

describe('Safe Copy option A soft-tier suggestion review', () => {
  beforeEach(() => {
    resetMockScenarios();
  });

  it('collects pending suggestions in selection and offset order and skips empty selections', async () => {
    const seeds = createInitialSeedRecords();
    const extraSuggestions = new Map<string, Suggestion[]>([
      [
        'mem-1',
        [
          {
            start: 10,
            end: 20,
            category: 'person_name',
            tier: 'soft',
            source: 'nano',
            status: 'dismissed',
          },
          ...seeds.find((s) => s.id === 'mem-1')!.suggestions,
        ],
      ],
      ['mem-5', []],
    ]);

    const collected = buildSafeCopyPendingSuggestions(['mem-5', 'mem-1'], seeds, extraSuggestions);
    expect(collected.map((item) => [item.memoryId, item.suggestion.category, item.snippet])).toEqual([
      ['mem-1', 'person_name', 'Maria Santos'],
      ['mem-1', 'address', '123 Rizal Ave, Makati City'],
      ['mem-1', 'account_id', 'ACCT-884210'],
    ]);

    const spy = vi.fn(async () => []);
    expect(await loadSafeCopyPendingSuggestions([], seeds, spy)).toEqual([]);
    expect(spy).not.toHaveBeenCalled();
  });

  it('reviews pending suggestions before Safe Copy and never blocks copying', async () => {
    const services = createMockServices();
    const memories = await services.memory.list();

    const initialPending = await loadSafeCopyPendingSuggestions(
      ['mem-1', 'mem-5'],
      memories,
      services.memory.suggestions
    );
    expect(initialPending.map((item) => item.suggestion.category)).toEqual([
      'person_name',
      'address',
      'account_id',
    ]);

    // Accept person_name before copying -> redacted in Safe Copy output
    await services.memory.reviewSuggestion('mem-1', initialPending[0].suggestion.start, 'accept');
    // Dismiss address -> removed from pending, remains unredacted in Safe Copy output
    await services.memory.reviewSuggestion('mem-1', initialPending[1].suggestion.start, 'dismiss');

    const refreshedMemories = await services.memory.list();
    const remainingPending = await loadSafeCopyPendingSuggestions(
      ['mem-1', 'mem-5'],
      refreshedMemories,
      services.memory.suggestions
    );
    expect(remainingPending.map((item) => item.suggestion.category)).toEqual(['account_id']);

    // Copying while account_id suggestion is still pending succeeds without blocking
    const copied = await services.synthesize.safeCopy(['mem-1']);
    expect(copied.status).toBe('ready');
    if (copied.status === 'ready') {
      expect(copied.text).not.toContain('Maria Santos');
      expect(copied.text).toContain('[PERSON_2]');
      expect(copied.text).toContain('123 Rizal Ave, Makati City');
      expect(copied.text).toContain('ACCT-884210');
    }
  });
});
