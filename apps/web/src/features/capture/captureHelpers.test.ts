import { describe, expect, it } from 'vitest';
import {
  applyCaptureProgress,
  classifyCaptureFile,
  completeCapturePipeline,
  createInitialPipelineState,
  failCapturePipeline,
  stageProgressPercent,
  validateCaptureUrl,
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

  it('marks parse failed and leaves later stages pending when add() rejects at parse', () => {
    let state = createInitialPipelineState();
    state = applyCaptureProgress(state, { stage: 'parse' });

    const failed = failCapturePipeline(state);
    expect(failed.parse.status).toBe('error');
    expect(failed.rules.status).toBe('pending');
    expect(failed.nano.status).toBe('pending');
    expect(failed.embed.status).toBe('pending');
    expect(failed.store.status).toBe('pending');
  });

  it('handles real multi-chunk nano unavailable sequence ending in rules_only', () => {
    let state = createInitialPipelineState();
    state = applyCaptureProgress(state, { stage: 'parse' });
    state = applyCaptureProgress(state, { stage: 'rules' });
    state = applyCaptureProgress(state, { stage: 'nano', done: 0, total: 2 });
    state = applyCaptureProgress(state, { stage: 'nano', done: 2, total: 2 });
    state = applyCaptureProgress(state, { stage: 'embed', done: 0, total: 2 });
    state = applyCaptureProgress(state, { stage: 'embed', done: 2, total: 2 });
    state = applyCaptureProgress(state, { stage: 'store' });

    const done = completeCapturePipeline(state, 'rules_only');
    expect(done.parse.status).toBe('done');
    expect(done.rules.status).toBe('done');
    expect(done.nano.status).toBe('skipped');
    expect(done.embed.status).toBe('done');
    expect(done.store.status).toBe('done');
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
