import { beforeEach, describe, expect, it } from 'vitest';
import type { EgressPreview, EgressSuggestion, Finding } from '@hybrid/contracts';
import { mockSanitized } from '@hybrid/shield/testing';
import { createMockServices, resetMockScenarios, updateMockScenarios } from '../mocks';
import {
  allocateGatePlaceholder,
  applyEgressSuggestionAction,
  buildGateSummaryLine,
  computeEgressGateState,
  extractFindingSnippet,
  getVisibleEgressSuggestions,
  parseEarlierChatFromPayload,
  redactFindingsInText,
  redactTextRange,
  rehydrateGatePlaceholders,
  resolveGateCategoryCounts,
  segmentPayloadPlaceholders,
  segmentRehydratedText,
  segmentTextWithFindings,
  suggestionDismissKey,
  plainCategoryLabel,
  summarizeHiddenItems,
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

describe('Egress Gate soft-tier suggestions', () => {
  beforeEach(() => {
    resetMockScenarios();
  });

  it('never blocks Approve when soft-tier suggestions exist and applies FE-local dismiss + edit helpers', () => {
    const personSug: EgressSuggestion = {
      start: 6,
      end: 18,
      category: 'person_name',
      tier: 'soft',
      source: 'nano',
      redacted: false,
      original: 'Maria Santos',
    };
    const acctSug: EgressSuggestion = {
      start: 24,
      end: 38,
      category: 'account_id',
      tier: 'soft',
      source: 'nano',
      redacted: true,
      original: 'ACCT-884210',
    };
    const payload = mockSanitized('Check Maria Santos acct [ACCOUNT_ID_1].');
    const preview = makePreview({
      payload,
      suggestions: [acctSug, personSug],
    });

    const state = computeEgressGateState({
      preview,
      draftText: payload,
      isBusy: false,
    });
    expect(state.canApprove).toBe(true);
    expect(state.approveDisabledReason).toBeNull();

    const dismissed = new Set<string>([suggestionDismissKey(personSug), suggestionDismissKey(acctSug)]);
    const visible = getVisibleEgressSuggestions(preview.suggestions, dismissed);
    expect(visible).toEqual([acctSug]);

    expect(applyEgressSuggestionAction(payload, personSug, '[REDACTED]')).toEqual({
      text: 'Check [REDACTED] acct [ACCOUNT_ID_1].',
      changed: true,
    });
    expect(applyEgressSuggestionAction(payload, acctSug)).toEqual({
      text: 'Check Maria Santos acct ACCT-884210.',
      changed: true,
    });
  });

  it('supports scenario suggestions on mock EgressService: Accept via edit, Dismiss redacted=true restoring original, FE-local Dismiss, and Approve unblocked', async () => {
    const services = createMockServices();
    const prepared = await services.egress.prepare({
      purpose: 'synthesis',
      prompt: 'Summarize account ownership',
      memoryIds: ['mem-1'],
    });
    expect(prepared.status).toBe('ready');
    if (prepared.status !== 'ready') {
      return;
    }

    const sugs = prepared.preview.suggestions ?? [];
    expect(sugs.map((s) => [s.category, s.redacted])).toEqual([
      ['person_name', false],
      ['address', false],
      ['account_id', true],
    ]);
    expect(prepared.preview.payload).toContain('[ACCOUNT_ID_1]');
    expect(prepared.preview.payload).toContain('Maria Santos');

    // Accept unredacted person_name via edit()
    const person = sugs.find((s) => s.category === 'person_name')!;
    const acceptEdit = applyEgressSuggestionAction(prepared.preview.payload, person, '[REDACTED]');
    const afterAccept = await services.egress.edit(prepared.preview.draftId, acceptEdit.text);
    expect(afterAccept.payload).not.toContain('Maria Santos');
    expect(afterAccept.suggestions?.some((s) => s.category === 'person_name')).toBe(false);

    // Dismiss pre-redacted account_id via edit() restoring original
    const acct = afterAccept.suggestions!.find((s) => s.category === 'account_id')!;
    const restoreEdit = applyEgressSuggestionAction(afterAccept.payload, acct);
    const afterRestore = await services.egress.edit(afterAccept.draftId, restoreEdit.text);
    expect(afterRestore.payload).toContain('ACCT-884210');
    expect(afterRestore.suggestions?.some((s) => s.category === 'account_id')).toBe(false);

    // Remaining address suggestion stays FE-dismissible and never blocks Approve
    const addr = afterRestore.suggestions!.find((s) => s.category === 'address')!;
    const dismissedKeys = new Set([suggestionDismissKey(addr)]);
    expect(getVisibleEgressSuggestions(afterRestore.suggestions, dismissedKeys)).toEqual([]);

    const result = await services.egress.approve(afterRestore.draftId);
    expect(result.result.inferenceSource).toBe('IN_CLOUD');
  });

  it('allocates distinct numbered gate placeholders, reuses for repeats, and skips existing payload tokens', () => {
    const keyMap = new Map<string, string>();
    const first = allocateGatePlaceholder(
      { category: 'person_name', original: 'Maria Santos' },
      'Existing [GATE_PERSON_1] and [PERSON_1] in payload.',
      keyMap
    );
    expect(first.placeholder).toBe('[GATE_PERSON_2]');
    keyMap.set(first.key, first.placeholder);

    const repeat = allocateGatePlaceholder(
      { category: 'person_name', original: '  maria santos ' },
      'Existing [GATE_PERSON_1] and [GATE_PERSON_2].',
      keyMap
    );
    expect(repeat).toEqual(first);

    const second = allocateGatePlaceholder(
      { category: 'person_name', original: 'Jose Reyes' },
      'Existing [GATE_PERSON_1] and [GATE_PERSON_2].',
      keyMap
    );
    expect(second.placeholder).toBe('[GATE_PERSON_3]');

    const addr = allocateGatePlaceholder({ category: 'address', original: 'Makati Ave' }, '', keyMap);
    expect(addr.placeholder).toBe('[GATE_ADDRESS_1]');
    const acct = allocateGatePlaceholder({ category: 'account_id', original: 'ACCT-1' }, '', keyMap);
    expect(acct.placeholder).toBe('[GATE_ACCOUNT_1]');
    const proj = allocateGatePlaceholder(
      { category: 'project_codename', original: 'Project Talos' },
      '',
      keyMap
    );
    expect(proj.placeholder).toBe('[GATE_PROJECT_1]');
  });

  it('rehydrates gate placeholders tolerantly (G5) and shifts remaining unknown placeholder offsets', () => {
    const map = new Map<string, string>([
      ['[GATE_PERSON_1]', 'Maria Santos'],
      ['[GATE_ADDRESS_1]', '14 Ayala Ave'],
    ]);
    const raw =
      'Summary for [GATE_PERSON_1], `[gate_person_1]`, [Gate Person 1], GATE_ADDRESS_1, and [PERSON_99].';
    const unknownIdx = raw.indexOf('[PERSON_99]');
    const gateUnknownIdx = raw.indexOf('[GATE_PERSON_1]');
    const rehydrated = rehydrateGatePlaceholders(
      {
        text: raw,
        unknownPlaceholders: [
          {
            placeholder: '[GATE_PERSON_1]',
            start: gateUnknownIdx,
            end: gateUnknownIdx + '[GATE_PERSON_1]'.length,
          },
          {
            placeholder: '[PERSON_99]',
            start: unknownIdx,
            end: unknownIdx + '[PERSON_99]'.length,
          },
        ],
      },
      map
    );

    expect(rehydrated.text).toBe(
      'Summary for Maria Santos, Maria Santos, Maria Santos, 14 Ayala Ave, and [PERSON_99].'
    );
    expect(rehydrated.unknownPlaceholders).toHaveLength(1);
    const shifted = rehydrated.unknownPlaceholders[0];
    expect(shifted.placeholder).toBe('[PERSON_99]');
    expect(rehydrated.text.slice(shifted.start, shifted.end)).toBe('[PERSON_99]');
  });

  it('supports Accept with numbered gate placeholder through mock EgressService edit + local rehydration', async () => {
    const services = createMockServices();
    const prepared = await services.egress.prepare({
      purpose: 'synthesis',
      prompt: 'Summarize owner',
      memoryIds: ['mem-1'],
    });
    expect(prepared.status).toBe('ready');
    if (prepared.status !== 'ready') {
      return;
    }

    const person = prepared.preview.suggestions!.find((s) => s.category === 'person_name')!;
    const keyMap = new Map<string, string>();
    const valueMap = new Map<string, string>();
    const { key, placeholder } = allocateGatePlaceholder(person, prepared.preview.payload, keyMap);
    expect(placeholder).toBe('[GATE_PERSON_1]');
    keyMap.set(key, placeholder);
    valueMap.set(placeholder, person.original);

    const next = applyEgressSuggestionAction(prepared.preview.payload, person, placeholder);
    const edited = await services.egress.edit(prepared.preview.draftId, next.text);
    expect(edited.unresolved).toEqual([]);
    expect(edited.payload).toContain('[GATE_PERSON_1]');
    expect(edited.payload).not.toContain(person.original);

    const reply = rehydrateGatePlaceholders(
      {
        text: 'Owner is [GATE_PERSON_1].',
        unknownPlaceholders: [{ placeholder: '[GATE_PERSON_1]', start: 9, end: 24 }],
      },
      valueMap
    );
    expect(reply).toEqual({
      text: 'Owner is ' + person.original + '.',
      unknownPlaceholders: [],
    });
  });

  it('reclassifies gate-accepted [GATE_*_N] unknown counts to their real categories in SCRUBBED CATEGORIES', () => {
    const payload = mockSanitized(
      'Contact [EMAIL_1] with [GATE_PERSON_1] and [GATE_PERSON_2].'
    );
    const preview = makePreview({
      payload,
      redactedCount: 3,
      categoryCounts: { email: 1, unknown: 2 },
    });
    const state = computeEgressGateState({ preview, draftText: payload, isBusy: false });
    expect(state.sortedCategories).toEqual([
      { category: 'person_name', count: 2 },
      { category: 'email', count: 1 },
    ]);

    const mixed = resolveGateCategoryCounts({
      payload: mockSanitized('A [GATE_PERSON_1] and [GATE_PERSON_2] plus [OTHER_1].'),
      categoryCounts: { unknown: 3 },
    });
    expect(mixed).toEqual({ person_name: 2, unknown: 1 });

    const multi = resolveGateCategoryCounts({
      payload: mockSanitized(
        '[GATE_PERSON_1] [GATE_ADDRESS_1] [GATE_ACCOUNT_1] [GATE_PROJECT_1]'
      ),
      categoryCounts: { unknown: 4 },
    });
    expect(multi).toEqual({
      person_name: 1,
      address: 1,
      account_id: 1,
      project_codename: 1,
    });

    const overridden = resolveGateCategoryCounts(
      {
        payload: mockSanitized('Note for [GATE_PERSON_1].'),
        categoryCounts: { unknown: 1 },
      },
      new Map([['[GATE_PERSON_1]', 'name_with_affiliation']])
    );
    expect(overridden).toEqual({ name_with_affiliation: 1 });
  });
});

describe('multi-turn Ask payload history parsing and mock EgressService integration', () => {
  beforeEach(() => {
    resetMockScenarios();
  });

  it('parses Earlier in this chat turns from outbound payloads and preserves unformatted edits', () => {
    expect(parseEarlierChatFromPayload('Plain prompt\n\nNote 1:\nhello')).toEqual({
      earlierTurns: [],
      rawHistoryBlock: null,
    });

    const multiTurnPayload = [
      'Earlier in this chat:',
      'Q: Who owns staging?',
      'A: [PERSON_1] owns staging.',
      'Q: What port is used?',
      'A: Port 8080.',
      '',
      'Current question:',
      'What about retries?',
      '',
      'Note 1:',
      'Retry budget is 3.',
    ].join('\n');

    expect(parseEarlierChatFromPayload(multiTurnPayload)).toEqual({
      earlierTurns: [
        { question: 'Who owns staging?', answer: '[PERSON_1] owns staging.' },
        { question: 'What port is used?', answer: 'Port 8080.' },
      ],
      rawHistoryBlock:
        'Q: Who owns staging?\nA: [PERSON_1] owns staging.\nQ: What port is used?\nA: Port 8080.',
    });

    const editedRaw = 'Earlier in this chat:\nCustom edited context\n\nCurrent question:\nFollow-up?';
    expect(parseEarlierChatFromPayload(editedRaw)).toEqual({
      earlierTurns: [],
      rawHistoryBlock: 'Custom edited context',
    });
  });

  it('includes earlier turns for cloud_ask, truncates at the improved turn, and excludes synthesis', async () => {
    const services = createMockServices();
    await services.ask.askLocal('Turn one question?');
    await services.ask.askLocal('Turn two question?');

    // New cloud follow-up includes both earlier turns.
    const followUp = await services.egress.prepare({
      purpose: 'cloud_ask',
      prompt: 'Turn three follow-up?',
      memoryIds: ['mem-1'],
    });
    expect(followUp.status).toBe('ready');
    if (followUp.status === 'ready') {
      const parsed = parseEarlierChatFromPayload(followUp.preview.payload);
      expect(parsed.earlierTurns.map((t) => t.question)).toEqual([
        'Turn one question?',
        'Turn two question?',
      ]);
      expect(followUp.preview.payload).toContain('Current question:\nTurn three follow-up?');
      services.egress.cancel(followUp.preview.draftId);
    }

    // "Improve with cloud" on turn 2 sends only turn 1 as earlier history.
    const improveTurn2 = await services.egress.prepare({
      purpose: 'cloud_ask',
      prompt: 'Turn two question?',
      memoryIds: ['mem-1'],
    });
    expect(improveTurn2.status).toBe('ready');
    if (improveTurn2.status === 'ready') {
      const parsed = parseEarlierChatFromPayload(improveTurn2.preview.payload);
      expect(parsed.earlierTurns.map((t) => t.question)).toEqual(['Turn one question?']);
      expect(improveTurn2.preview.payload).toContain('Current question:\nTurn two question?');
      services.egress.cancel(improveTurn2.preview.draftId);
    }

    // "Improve with cloud" on turn 1 sends no earlier history.
    const improveTurn1 = await services.egress.prepare({
      purpose: 'cloud_ask',
      prompt: 'Turn one question?',
      memoryIds: ['mem-1'],
    });
    expect(improveTurn1.status).toBe('ready');
    if (improveTurn1.status === 'ready') {
      expect(parseEarlierChatFromPayload(improveTurn1.preview.payload).rawHistoryBlock).toBeNull();
      services.egress.cancel(improveTurn1.preview.draftId);
    }

    // Synthesis never includes chat history.
    const synth = await services.egress.prepare({
      purpose: 'synthesis',
      prompt: 'Summarize notes',
      memoryIds: ['mem-1'],
    });
    expect(synth.status).toBe('ready');
    if (synth.status === 'ready') {
      expect(parseEarlierChatFromPayload(synth.preview.payload).rawHistoryBlock).toBeNull();
      services.egress.cancel(synth.preview.draftId);
    }

    // Approved cloud_ask with notes is recorded and included in subsequent cloud_ask payloads.
    const cloudTurn = await services.egress.prepare({
      purpose: 'cloud_ask',
      prompt: 'Turn three cloud question?',
      memoryIds: ['mem-1'],
    });
    expect(cloudTurn.status).toBe('ready');
    if (cloudTurn.status === 'ready') {
      await services.egress.approve(cloudTurn.preview.draftId);
    }

    const afterCloud = await services.egress.prepare({
      purpose: 'cloud_ask',
      prompt: 'Turn four follow-up?',
      memoryIds: ['mem-1'],
    });
    expect(afterCloud.status).toBe('ready');
    if (afterCloud.status === 'ready') {
      const parsed = parseEarlierChatFromPayload(afterCloud.preview.payload);
      expect(parsed.earlierTurns.map((t) => t.question)).toEqual([
        'Turn one question?',
        'Turn two question?',
        'Turn three cloud question?',
      ]);
      services.egress.cancel(afterCloud.preview.draftId);
    }
  });
});

describe('summarizeHiddenItems', () => {
  it('lists counts in plain words, largest first', () => {
    expect(summarizeHiddenItems({ api_key: 1, person_name: 3 })).toBe('3 names and 1 key hidden before sending');
    expect(summarizeHiddenItems({ email: 2, phone: 1, tin: 1 })).toBe(
      '2 email addresses, 1 phone number and 1 tax ID hidden before sending'
    );
  });
  it('says nothing was hidden for empty or zero counts', () => {
    expect(summarizeHiddenItems({})).toBe('Nothing was hidden automatically');
    expect(summarizeHiddenItems({ email: 0 })).toBe('Nothing was hidden automatically');
  });
  it('names one category in plain words, never as a code', () => {
    expect(plainCategoryLabel('person_name')).toBe('name');
    expect(plainCategoryLabel('mystery_code')).toBe('private item');
  });
  it('counts unknown categories instead of dropping them', () => {
    expect(summarizeHiddenItems({ mystery: 2 })).toBe('2 other private items hidden before sending');
  });
});

describe('buildGateSummaryLine', () => {
  const base = { requestLabel: 'your question', earlierTurnCount: 0, hasEarlierChat: false };

  it('names the notes, the question and what was hidden', () => {
    expect(buildGateSummaryLine({ ...base, noteCount: 3, hiddenCount: 2 })).toBe(
      '3 notes + your question · 2 private items hidden'
    );
    expect(buildGateSummaryLine({ ...base, noteCount: 0, hiddenCount: 0 })).toBe(
      'your question · nothing hidden automatically'
    );
  });

  it('always says when earlier chat is being sent', () => {
    expect(buildGateSummaryLine({ ...base, noteCount: 1, hiddenCount: 1, earlierTurnCount: 2 })).toBe(
      '1 note + your question + 2 earlier chat turns · 1 private item hidden'
    );
    expect(buildGateSummaryLine({ ...base, noteCount: 0, hiddenCount: 0, hasEarlierChat: true })).toContain(
      'earlier chat turns'
    );
  });
});
