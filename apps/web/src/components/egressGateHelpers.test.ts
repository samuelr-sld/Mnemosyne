import { beforeEach, describe, expect, it } from 'vitest';
import type { EgressPreview, Finding } from '@hybrid/contracts';
import { mockSanitized } from '@hybrid/shield/testing';
import { createMockServices, resetMockScenarios, updateMockScenarios } from '../mocks';
import {
  computeEgressGateState,
  extractFindingSnippet,
  redactFindingsInText,
  redactTextRange,
  segmentPayloadPlaceholders,
  segmentRehydratedText,
  segmentTextWithFindings,
} from './egressGateHelpers';

function makePreview(overrides: Partial<EgressPreview> = {}): EgressPreview {
  return {
    draftId: 'draft-1',
    payload: mockSanitized('Summarize [API_KEY_1] and [EMAIL_1] notes.'),
    redactedCount: 2,
    categoryCounts: { email: 1, credential: 2 },
    rulesOnlyMemoryIds: [],
    unresolved: [],
    ...overrides,
  };
}

describe('computeEgressGateState (P2-FE-01 / G6)', () => {
  it('enables approve only when clean, synced, non-empty, idle, and online', () => {
    const preview = makePreview();
    const ready = computeEgressGateState({
      preview,
      draftText: preview.payload,
      isBusy: false,
      isOffline: false,
    });

    expect(ready.canApprove).toBe(true);
    expect(ready.canRescan).toBe(false);
    expect(ready.canRevert).toBe(false);
    expect(ready.approveDisabledReason).toBeNull();
    expect(ready.sortedCategories).toEqual([
      { category: 'credential', count: 2 },
      { category: 'email', count: 1 },
    ]);
  });

  it('disables approve while unresolved re-scan findings exist even if draft matches payload', () => {
    const findings: Finding[] = [
      { start: 15, end: 25, category: 'phone', tier: 'hard', source: 'rules' },
      { start: 2, end: 8, category: 'credential', tier: 'hard', source: 'rules' },
      { start: 2, end: 12, category: 'email', tier: 'hard', source: 'rules' },
    ];
    const preview = makePreview({ unresolved: findings });
    const state = computeEgressGateState({
      preview,
      draftText: preview.payload,
      isBusy: false,
    });

    expect(state.hasUnresolved).toBe(true);
    expect(state.canApprove).toBe(false);
    expect(state.canRescan).toBe(true);
    expect(state.canRevert).toBe(true);
    expect(state.approveDisabledReason).toContain('3 re-scan findings');
    expect(state.sortedUnresolved.map((f) => [f.start, f.end])).toEqual([
      [2, 12],
      [2, 8],
      [15, 25],
    ]);
  });

  it('disables approve on un-scanned inline edits, busy state, offline state, or empty payload', () => {
    const preview = makePreview();

    const edited = computeEgressGateState({
      preview,
      draftText: preview.payload + ' extra',
      isBusy: false,
    });
    expect(edited.needsRescan).toBe(true);
    expect(edited.canApprove).toBe(false);
    expect(edited.canRescan).toBe(true);
    expect(edited.approveDisabledReason).toMatch(/Re-scan/i);

    const busy = computeEgressGateState({
      preview,
      draftText: preview.payload,
      isBusy: true,
    });
    expect(busy.canApprove).toBe(false);
    expect(busy.canRescan).toBe(false);

    const offline = computeEgressGateState({
      preview,
      draftText: preview.payload,
      isBusy: false,
      isOffline: true,
    });
    expect(offline.canApprove).toBe(false);
    expect(offline.isOfflineBlocked).toBe(true);
    expect(offline.approveDisabledReason).toMatch(/offline/i);

    const empty = computeEgressGateState({
      preview: makePreview({ payload: mockSanitized('   ') }),
      draftText: '   ',
      isBusy: false,
    });
    expect(empty.isEmptyPayload).toBe(true);
    expect(empty.canApprove).toBe(false);
  });
});

describe('payload placeholder and finding segmentation', () => {
  it('highlights placeholders and [REDACTED] while preserving G5 escaped literals as plain text', () => {
    const segments = segmentPayloadPlaceholders(
      'Literal \\[EMAIL_1] stays plain, real [EMAIL_1] and [REDACTED] highlight.'
    );
    expect(segments.map((s) => s.text).join('')).toBe(
      'Literal \\[EMAIL_1] stays plain, real [EMAIL_1] and [REDACTED] highlight.'
    );
    expect(segments.filter((s) => s.isPlaceholder).map((s) => s.text)).toEqual([
      '[EMAIL_1]',
      '[REDACTED]',
    ]);
  });

  it('segments unresolved findings cleanly and extracts bounded snippets', () => {
    const text = 'Check 09170000000 and\njuan.delacruz@acmecorp.io now';
    const findings: Finding[] = [
      { start: 6, end: 17, category: 'phone', tier: 'hard', source: 'rules' },
      { start: 22, end: 47, category: 'email', tier: 'hard', source: 'rules' },
    ];
    const segments = segmentTextWithFindings(text, findings);
    expect(segments.map((s) => s.text).join('')).toBe(text);
    expect(segments.filter((s) => s.finding !== null).map((s) => s.text)).toEqual([
      '09170000000',
      'juan.delacruz@acmecorp.io',
    ]);
    expect(extractFindingSnippet(text, findings[1], 18)).toBe('juan.delacruz@a...');
  });
});

describe('manual redaction helpers', () => {
  it('replaces selected text with [REDACTED] and ignores empty selections', () => {
    expect(redactTextRange('Call Maria Santos now', 5, 17)).toEqual({
      text: 'Call [REDACTED] now',
      changed: true,
      cursorPos: 15,
    });
    expect(redactTextRange('No selection', 4, 4)).toEqual({
      text: 'No selection',
      changed: false,
      cursorPos: 4,
    });
  });

  it('redacts overlapping and disjoint findings cleanly', () => {
    const text = 'Contact Juan (juan@acmecorp.io) at 09170000000';
    const findings: Finding[] = [
      { start: 8, end: 12, category: 'person_name', tier: 'soft', source: 'nano' },
      { start: 8, end: 31, category: 'email', tier: 'hard', source: 'rules' },
      { start: 35, end: 46, category: 'phone', tier: 'hard', source: 'rules' },
    ];
    expect(redactFindingsInText(text, findings)).toEqual({
      text: 'Contact [REDACTED] at [REDACTED]',
      redactedCount: 2,
    });
  });
});

describe('mock EgressService G6 lifecycle', () => {
  beforeEach(() => {
    resetMockScenarios();
  });

  it('blocks approval when edited text introduces secrets until redacted and re-scanned', async () => {
    const services = createMockServices();
    const prepared = await services.egress.prepare({
      purpose: 'synthesis',
      prompt: 'Summarize deployment notes',
      memoryIds: ['mem-1', 'mem-2'],
    });
    expect(prepared.status).toBe('ready');
    if (prepared.status !== 'ready') {
      return;
    }

    expect(prepared.preview.rulesOnlyMemoryIds).toEqual(['mem-2']);
    expect(
      computeEgressGateState({
        preview: prepared.preview,
        draftText: prepared.preview.payload,
        isBusy: false,
      }).canApprove
    ).toBe(true);

    const fakeSecret = 'sk-' + 'test' + 'FAKE'.repeat(4);
    const leakedEdit = prepared.preview.payload + '\nKEY=' + fakeSecret;
    const afterLeak = await services.egress.edit(prepared.preview.draftId, leakedEdit);
    expect(afterLeak.unresolved.length).toBeGreaterThan(0);
    expect(afterLeak.payload).toBe(prepared.preview.payload);

    const blockedState = computeEgressGateState({
      preview: afterLeak,
      draftText: leakedEdit,
      isBusy: false,
    });
    expect(blockedState.canApprove).toBe(false);
    await expect(services.egress.approve(afterLeak.draftId)).rejects.toThrow(/unresolved/i);

    const cleaned = redactFindingsInText(leakedEdit, afterLeak.unresolved);
    const afterClean = await services.egress.edit(afterLeak.draftId, cleaned.text);
    expect(afterClean.unresolved).toEqual([]);
    expect(afterClean.payload).toContain('[REDACTED]');

    const cleanState = computeEgressGateState({
      preview: afterClean,
      draftText: afterClean.payload,
      isBusy: false,
    });
    expect(cleanState.canApprove).toBe(true);

    const result = await services.egress.approve(afterClean.draftId);
    expect(result.result.inferenceSource).toBe('IN_CLOUD');
    expect(result.log.payload).toBe(afterClean.payload);
  });

  it('keeps approve disabled when forceUnresolvedFindings scenario is active', async () => {
    updateMockScenarios({ forceUnresolvedFindings: true });
    const services = createMockServices();
    const prepared = await services.egress.prepare({
      purpose: 'cloud_ask',
      prompt: 'Check status',
      memoryIds: ['mem-1'],
    });
    expect(prepared.status).toBe('ready');
    if (prepared.status !== 'ready') {
      return;
    }

    expect(
      computeEgressGateState({
        preview: prepared.preview,
        draftText: prepared.preview.payload,
        isBusy: false,
      }).canApprove
    ).toBe(false);

    const afterEdit = await services.egress.edit(prepared.preview.draftId, 'Clean note');
    expect(afterEdit.unresolved.length).toBeGreaterThan(0);
    expect(
      computeEgressGateState({
        preview: afterEdit,
        draftText: 'Clean note',
        isBusy: false,
      }).canApprove
    ).toBe(false);
  });
});

describe('segmentRehydratedText (G5 unknown placeholder markers)', () => {
  it('returns plain text when there are no unknown placeholders and flags inline markers accurately', () => {
    expect(
      segmentRehydratedText({
        text: 'Cloud synthesis referencing Juan Dela Cruz.',
        unknownPlaceholders: [],
      })
    ).toEqual([
      { text: 'Cloud synthesis referencing Juan Dela Cruz.', unknownPlaceholder: null },
    ]);

    const mixedText = 'Contact Juan Dela Cruz or [PERSON_99] and [EMAIL_99].';
    const firstStart = mixedText.indexOf('[PERSON_99]');
    const secondStart = mixedText.indexOf('[EMAIL_99]');
    const segments = segmentRehydratedText({
      text: mixedText,
      unknownPlaceholders: [
        { placeholder: '[EMAIL_99]', start: secondStart, end: secondStart + '[EMAIL_99]'.length },
        { placeholder: '[PERSON_99]', start: firstStart, end: firstStart + '[PERSON_99]'.length },
      ],
    });

    expect(segments.map((s) => s.text).join('')).toBe(mixedText);
    expect(segments.filter((s) => s.unknownPlaceholder !== null).map((s) => s.text)).toEqual([
      '[PERSON_99]',
      '[EMAIL_99]',
    ]);
  });
});
