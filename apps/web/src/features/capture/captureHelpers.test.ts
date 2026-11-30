import { beforeEach, describe, expect, it } from 'vitest';
import { createMockServices, resetMockScenarios, updateMockScenarios } from '../../mocks';
import {
  applyCaptureProgress,
  buildPrivacyAnswers,
  classifyCaptureFile,
  completeCapturePipeline,
  createInitialPipelineState,
  createInitialPrivacyChoices,
  failCapturePipeline,
  formatAutoHiddenNote,
  formatPrivacyChoiceValue,
  getCaptureButtonLabels,
  getCaptureStageDisplay,
  isCaptureInProgress,
  isCapturePipelineFailed,
  PRIVACY_CHOICE_KIND_LABEL,
  setAllPrivacyChoices,
  stageProgressPercent,
  togglePrivacyChoice,
  validateCaptureUrl,
  warnBeforeUnload,
} from './captureHelpers';

describe('captureHelpers pipeline state', () => {
  it('marks nano skipped when rules_only completes after real nanoPass progress events', () => {
    let state = createInitialPipelineState();
    state = applyCaptureProgress(state, { stage: 'parse' });
    state = applyCaptureProgress(state, { stage: 'rules' });
    state = applyCaptureProgress(state, { stage: 'nano', done: 0, total: 1 });
    state = applyCaptureProgress(state, { stage: 'nano', done: 1, total: 1 });
    state = applyCaptureProgress(state, { stage: 'embed', done: 0, total: 1 });
    state = applyCaptureProgress(state, { stage: 'embed', done: 1, total: 1 });
    state = applyCaptureProgress(state, { stage: 'store' });

    const rulesOnlyDone = completeCapturePipeline(state, 'rules_only');
    expect(rulesOnlyDone.parse.status).toBe('done');
    expect(rulesOnlyDone.rules.status).toBe('done');
    expect(rulesOnlyDone.nano.status).toBe('skipped');
    expect(rulesOnlyDone.embed.status).toBe('done');
    expect(rulesOnlyDone.store.status).toBe('done');

    const fullDone = completeCapturePipeline(state, 'full');
    expect(fullDone.nano.status).toBe('done');
  });

  it('tracks 0-based multi-chunk counts and marks active stage failed on error', () => {
    let state = createInitialPipelineState();
    state = applyCaptureProgress(state, { stage: 'embed', done: 0, total: 2 });
    expect(stageProgressPercent(state.embed.done, state.embed.total)).toBe(0);

    state = applyCaptureProgress(state, { stage: 'embed', done: 1, total: 2 });
    expect(stageProgressPercent(state.embed.done, state.embed.total)).toBe(50);

    state = applyCaptureProgress(state, { stage: 'embed', done: 2, total: 2 });
    expect(stageProgressPercent(state.embed.done, state.embed.total)).toBe(100);

    const failed = failCapturePipeline(state);
    expect(failed.embed.status).toBe('error');
    expect(failed.parse.status).toBe('skipped');
  });
});

describe('classifyCaptureFile and validateCaptureUrl', () => {
  it('accepts .env, .env.local, .md, and .pdf files while rejecting empty or binary image files', () => {
    expect(classifyCaptureFile(new File(['KEY=1'], '.env', { type: '' }))).toEqual({
      ok: true,
      type: 'text_file',
    });
    expect(classifyCaptureFile(new File(['KEY=1'], '.env.local', { type: '' }))).toEqual({
      ok: true,
      type: 'text_file',
    });
    expect(classifyCaptureFile(new File(['# Notes'], 'notes.md', { type: 'text/markdown' }))).toEqual({
      ok: true,
      type: 'text_file',
    });
    expect(
      classifyCaptureFile(new File(['%PDF-1.4'], 'paper.pdf', { type: 'application/pdf' }))
    ).toEqual({
      ok: true,
      type: 'pdf',
    });

    const empty = classifyCaptureFile(new File([], 'empty.txt', { type: 'text/plain' }));
    expect(empty.ok).toBe(false);

    const png = classifyCaptureFile(new File(['png'], 'image.png', { type: 'image/png' }));
    expect(png.ok).toBe(false);
  });

  it('accepts http and https URLs and rejects javascript or empty URLs', () => {
    expect(validateCaptureUrl('https://example.com/docs')).toEqual({
      ok: true,
      url: 'https://example.com/docs',
    });
    expect(validateCaptureUrl('http://localhost:5173/ask')).toEqual({
      ok: true,
      url: 'http://localhost:5173/ask',
    });
    expect(validateCaptureUrl('javascript:alert(1)').ok).toBe(false);
    expect(validateCaptureUrl('   ').ok).toBe(false);
  });
});

describe('getCaptureButtonLabels', () => {
  it('shows busy copy only on the active capture form so note capture never shows Saving link...', () => {
    expect(getCaptureButtonLabels(null, 'note', null)).toEqual({
      textLabel: 'Capture note',
      fileLabel: 'Capture text file',
      linkLabel: 'Save link',
    });

    expect(getCaptureButtonLabels(null, 'code', 'pdf')).toEqual({
      textLabel: 'Capture code',
      fileLabel: 'Capture PDF',
      linkLabel: 'Save link',
    });

    expect(getCaptureButtonLabels('text', 'note', 'pdf')).toEqual({
      textLabel: 'Running Shield...',
      fileLabel: 'Capture PDF',
      linkLabel: 'Save link',
    });

    expect(getCaptureButtonLabels('file', 'code', 'pdf')).toEqual({
      textLabel: 'Capture code',
      fileLabel: 'Capturing file...',
      linkLabel: 'Save link',
    });

    expect(getCaptureButtonLabels('link', 'note', null)).toEqual({
      textLabel: 'Capture note',
      fileLabel: 'Capture text file',
      linkLabel: 'Saving link...',
    });
  });
});

describe('captureHelpers NanoReport labels and mock nano statuses', () => {
  beforeEach(() => {
    resetMockScenarios();
  });

  it('derives Capture stage 3 labels from nano.status and preserves legacy behavior when nano is absent', () => {
    let base = createInitialPipelineState();
    base = applyCaptureProgress(base, { stage: 'parse' });
    base = applyCaptureProgress(base, { stage: 'rules' });
    base = applyCaptureProgress(base, { stage: 'nano', done: 0, total: 2 });
    base = applyCaptureProgress(base, { stage: 'embed', done: 1, total: 1 });
    base = applyCaptureProgress(base, { stage: 'store' });

    const donePipeline = completeCapturePipeline(base, 'full', { status: 'done' });
    expect(donePipeline.nano.status).toBe('done');
    expect(isCapturePipelineFailed(donePipeline)).toBe(false);
    expect(
      getCaptureStageDisplay('nano', donePipeline.nano, {
        protection: 'full',
        nano: { status: 'done' },
      })
    ).toEqual({
      detail: 'Done',
      secondaryError: null,
    });

    const skippedPipeline = completeCapturePipeline(base, 'rules_only', {
      status: 'skipped',
      error: 'Model unavailable.',
    });
    expect(skippedPipeline.nano.status).toBe('skipped');
    expect(isCapturePipelineFailed(skippedPipeline)).toBe(false);
    expect(
      getCaptureStageDisplay('nano', skippedPipeline.nano, {
        protection: 'rules_only',
        nano: { status: 'skipped', error: 'Model unavailable.' },
      })
    ).toEqual({
      detail: 'Skipped (on-device AI not ready)',
      secondaryError: null,
    });

    const failedPipeline = completeCapturePipeline(base, 'rules_only', {
      status: 'failed',
      error: 'UnknownError: kErrorUnknown on chunk 2',
    });
    expect(failedPipeline.nano.status).toBe('error');
    expect(failedPipeline.store.status).toBe('done');
    expect(isCapturePipelineFailed(failedPipeline)).toBe(false);
    expect(
      getCaptureStageDisplay('nano', failedPipeline.nano, {
        protection: 'rules_only',
        nano: { status: 'failed', error: 'UnknownError: kErrorUnknown on chunk 2' },
      })
    ).toEqual({
      detail: 'Failed, stored rules only',
      secondaryError: 'UnknownError: kErrorUnknown on chunk 2',
    });

    // Legacy row without nano keeps today's protection-based behavior
    const legacyRulesOnly = completeCapturePipeline(base, 'rules_only');
    expect(
      getCaptureStageDisplay('nano', legacyRulesOnly.nano, { protection: 'rules_only' })
    ).toEqual({
      detail: 'Skipped (rules_only)',
      secondaryError: null,
    });

    // Hard pipeline failure before store finishes still marks overall pipeline failed
    const aborted = failCapturePipeline(applyCaptureProgress(createInitialPipelineState(), { stage: 'parse' }));
    expect(isCapturePipelineFailed(aborted)).toBe(true);
  });

  it('sets done, skipped, and failed nano statuses in mock services and keeps nano.error out of egress payloads', async () => {
    const services = createMockServices();
    const list = await services.memory.list();
    const byId = new Map(list.map((item) => [item.id, item]));
    expect(byId.get('mem-1')?.nano).toEqual({ status: 'done' });
    expect(byId.get('mem-2')?.nano?.status).toBe('skipped');
    expect(byId.get('mem-3')?.nano?.status).toBe('failed');
    expect(byId.get('mem-5')?.nano).toBeUndefined();

    updateMockScenarios({ localStatus: 'ready', simulateNanoFailure: false });
    const doneMem = await services.memory.add({ type: 'note', text: 'Normal full note' });
    expect(doneMem.protection).toBe('full');
    expect(doneMem.nano).toEqual({ status: 'done' });

    updateMockScenarios({ localStatus: 'needs_download', simulateNanoFailure: false });
    const skippedMem = await services.memory.add({ type: 'note', text: 'Model not downloaded yet' });
    expect(skippedMem.protection).toBe('rules_only');
    expect(skippedMem.nano?.status).toBe('skipped');

    updateMockScenarios({ localStatus: 'ready', simulateNanoFailure: true });
    const failedMem = await services.memory.add({ type: 'note', text: 'Simulated chunk failure' });
    expect(failedMem.protection).toBe('rules_only');
    expect(failedMem.nano?.status).toBe('failed');
    expect(failedMem.nano?.error).toBeTruthy();

    const safeCopy = await services.synthesize.safeCopy([failedMem.id]);
    expect(safeCopy.status).toBe('ready');
    if (safeCopy.status === 'ready') {
      expect(safeCopy.text).not.toContain(failedMem.nano!.error!);
      expect(safeCopy.log.payload).not.toContain(failedMem.nano!.error!);
    }

    const prepared = await services.egress.prepare({
      purpose: 'cloud_ask',
      prompt: 'Summarize note',
      memoryIds: [failedMem.id],
    });
    expect(prepared.status).toBe('ready');
    if (prepared.status === 'ready') {
      expect(prepared.preview.payload).not.toContain(failedMem.nano!.error!);
    }
  });
});

describe('isCaptureInProgress and warnBeforeUnload (S6)', () => {
  it('returns false when no capture pipeline exists and true across every unfinished stage', () => {
    expect(isCaptureInProgress(null)).toBe(false);

    let state = createInitialPipelineState();
    expect(isCaptureInProgress(state)).toBe(true);

    state = applyCaptureProgress(state, { stage: 'parse' });
    expect(isCaptureInProgress(state)).toBe(true);

    state = applyCaptureProgress(state, { stage: 'rules' });
    expect(isCaptureInProgress(state)).toBe(true);

    state = applyCaptureProgress(state, { stage: 'nano', done: 0, total: 2 });
    expect(isCaptureInProgress(state)).toBe(true);
    state = applyCaptureProgress(state, { stage: 'nano', done: 2, total: 2 });
    expect(isCaptureInProgress(state)).toBe(true);

    state = applyCaptureProgress(state, { stage: 'embed', done: 0, total: 2 });
    expect(isCaptureInProgress(state)).toBe(true);
    state = applyCaptureProgress(state, { stage: 'embed', done: 2, total: 2 });
    expect(isCaptureInProgress(state)).toBe(true);

    state = applyCaptureProgress(state, { stage: 'store' });
    expect(isCaptureInProgress(state)).toBe(true);
  });

  it('returns false once capture completes (full, skipped, failed nano, or immediate completion)', () => {
    let base = createInitialPipelineState();
    base = applyCaptureProgress(base, { stage: 'parse' });
    base = applyCaptureProgress(base, { stage: 'rules' });
    base = applyCaptureProgress(base, { stage: 'nano', done: 1, total: 1 });
    base = applyCaptureProgress(base, { stage: 'embed', done: 1, total: 1 });
    base = applyCaptureProgress(base, { stage: 'store' });

    expect(isCaptureInProgress(completeCapturePipeline(base, 'full', { status: 'done' }))).toBe(
      false
    );
    expect(
      isCaptureInProgress(completeCapturePipeline(base, 'rules_only', { status: 'skipped' }))
    ).toBe(false);
    expect(
      isCaptureInProgress(
        completeCapturePipeline(base, 'rules_only', {
          status: 'failed',
          error: 'UnknownError',
        })
      )
    ).toBe(false);
    expect(
      isCaptureInProgress(completeCapturePipeline(createInitialPipelineState(), 'rules_only'))
    ).toBe(false);
  });

  it('returns false once capture fails at parse, embed, or store', () => {
    const parseFailed = failCapturePipeline(
      applyCaptureProgress(createInitialPipelineState(), { stage: 'parse' })
    );
    expect(isCaptureInProgress(parseFailed)).toBe(false);

    let atEmbed = applyCaptureProgress(createInitialPipelineState(), { stage: 'parse' });
    atEmbed = applyCaptureProgress(atEmbed, { stage: 'rules' });
    atEmbed = applyCaptureProgress(atEmbed, { stage: 'embed', done: 0, total: 2 });
    expect(isCaptureInProgress(failCapturePipeline(atEmbed))).toBe(false);

    let atStore = applyCaptureProgress(atEmbed, { stage: 'store' });
    atStore = failCapturePipeline(atStore);
    expect(isCaptureInProgress(atStore)).toBe(false);
  });

  it('calls preventDefault and sets returnValue to empty string in warnBeforeUnload', () => {
    let prevented = false;
    const fakeEvent = {
      returnValue: 'initial',
      preventDefault() {
        prevented = true;
      },
    };
    warnBeforeUnload(fakeEvent);
    expect(prevented).toBe(true);
    expect(fakeEvent.returnValue).toBe('');
  });
});

describe('save-time privacy helpers', () => {
  const findings = [
    { text: 'Maria Lopez', kind: 'name' as const, suggestion: 'hide' as const },
    { text: '09171234567', kind: 'phone' as const, suggestion: 'hide' as const },
    { text: 'very.long.email.address@example.com', kind: 'email' as const, suggestion: 'hide' as const },
  ];

  it('formats choice labels, phone prefixes, long values, and auto-hidden notes', () => {
    expect(PRIVACY_CHOICE_KIND_LABEL.project).toBe('project');
    expect(formatPrivacyChoiceValue('  Maria   Lopez ', 'name')).toBe('Maria Lopez');
    expect(formatPrivacyChoiceValue('09171234567', 'phone')).toBe('0917\u2026');
    expect(formatPrivacyChoiceValue('very.long.email.address@example.com', 'email')).toBe(
      'very.long.email.address\u2026'
    );
    expect(formatAutoHiddenNote(0)).toBeNull();
    expect(formatAutoHiddenNote(1)).toBe('1 secret hidden automatically');
    expect(formatAutoHiddenNote(2)).toBe('2 secrets hidden automatically');
  });

  it('defaults chips to hide, supports toggle, hide-all, keep-all, and builds answers', () => {
    const initial = createInitialPrivacyChoices(findings);
    expect(initial).toEqual({
      'Maria Lopez': true,
      '09171234567': true,
      'very.long.email.address@example.com': true,
    });

    const toggled = togglePrivacyChoice(initial, 'Maria Lopez');
    expect(toggled['Maria Lopez']).toBe(false);
    expect(toggled['09171234567']).toBe(true);

    const allKept = setAllPrivacyChoices(findings, false);
    expect(buildPrivacyAnswers(findings, allKept)).toEqual([
      { text: 'Maria Lopez', hide: false },
      { text: '09171234567', hide: false },
      { text: 'very.long.email.address@example.com', hide: false },
    ]);

    const allHidden = setAllPrivacyChoices(findings, true);
    expect(allHidden['Maria Lopez']).toBe(true);
    expect(allHidden['very.long.email.address@example.com']).toBe(true);
  });
});
