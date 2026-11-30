import type { InferenceResult, InferenceSource } from '@hybrid/contracts';

export type TraceStepId = 'query' | 'retrieve' | 'shield' | 'model' | 'answer';
export type TraceStepStatus = 'idle' | 'active' | 'done' | 'error';
export type TraceLifecycle = 'idle' | 'running' | 'done' | 'error';

export interface TraceStep {
  id: TraceStepId;
  name: 'Query' | 'Retrieve' | 'Shield' | 'Model' | 'Answer';
  status: TraceStepStatus;
  detail: string;
  meta?: string;
}

export interface TraceSummary {
  requestedMode: string | null;
  inferenceSource: InferenceSource | null;
  sourceLabel: string;
  latencyMs: number | null;
  latencyLabel: string;
}

export interface BuildTraceInput {
  inference: InferenceResult | null;
  previousInference?: InferenceResult | null;
  status?: TraceLifecycle;
  citationCount?: number;
  redactedCount?: number;
  pendingMode?: string;
  errorMessage?: string | null;
}

export interface TraceTransition {
  fromSource: string;
  toSource: string;
  fromMode: string;
  toMode: string;
  fromLatencyLabel: string;
  toLatencyLabel: string;
  label: string;
}

export interface TraceStripData {
  lifecycle: TraceLifecycle;
  summary: TraceSummary;
  transition: TraceTransition | null;
  steps: [TraceStep, TraceStep, TraceStep, TraceStep, TraceStep];
}

export function normalizeRequestedMode(mode: string | null | undefined): string | null {
  if (!mode) {
    return null;
  }
  const trimmed = mode.trim();
  return trimmed ? trimmed.toUpperCase() : null;
}

export function formatInferenceSource(source: InferenceSource | null | undefined): string {
  if (source === 'ON_DEVICE') {
    return 'ON_DEVICE';
  }
  if (source === 'IN_CLOUD') {
    return 'IN_CLOUD';
  }
  return 'NOT_REPORTED';
}

export function formatLatencyMs(latencyMs: number | null | undefined): string {
  if (latencyMs === null || latencyMs === undefined || !Number.isFinite(latencyMs)) {
    return 'N/A';
  }
  const ms = Math.max(0, Math.round(latencyMs));
  if (ms < 1000) {
    return ms + ' ms';
  }
  return (ms / 1000).toFixed(2) + ' s (' + ms + ' ms)';
}

function formatCitationCount(count: number): string {
  const safeCount = Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0;
  if (safeCount === 0) {
    return '0 chunks matched';
  }
  if (safeCount === 1) {
    return '1 local chunk';
  }
  return safeCount + ' local chunks';
}

export function buildTraceStrip(input: BuildTraceInput): TraceStripData {
  const lifecycle: TraceLifecycle =
    input.status ??
    (input.errorMessage ? 'error' : input.inference !== null ? 'done' : 'idle');

  const transition: TraceTransition | null =
    lifecycle === 'done' && input.previousInference && input.inference
      ? (() => {
          const fromSource = formatInferenceSource(input.previousInference.inferenceSource);
          const toSource = formatInferenceSource(input.inference.inferenceSource);
          return {
            fromSource,
            toSource,
            fromMode: normalizeRequestedMode(input.previousInference.requestedMode) ?? 'UNKNOWN',
            toMode: normalizeRequestedMode(input.inference.requestedMode) ?? 'UNKNOWN',
            fromLatencyLabel: formatLatencyMs(input.previousInference.latencyMs),
            toLatencyLabel: formatLatencyMs(input.inference.latencyMs),
            label: fromSource + ' -> ' + toSource,
          };
        })()
      : null;

  const summary: TraceSummary =
    input.inference !== null
      ? {
          requestedMode: normalizeRequestedMode(input.inference.requestedMode) ?? 'UNKNOWN',
          inferenceSource: input.inference.inferenceSource,
          sourceLabel: formatInferenceSource(input.inference.inferenceSource),
          latencyMs: Number.isFinite(input.inference.latencyMs)
            ? Math.max(0, Math.round(input.inference.latencyMs))
            : null,
          latencyLabel: formatLatencyMs(input.inference.latencyMs),
        }
      : {
          requestedMode:
            lifecycle === 'running' || lifecycle === 'error'
              ? normalizeRequestedMode(input.pendingMode)
              : null,
          inferenceSource: null,
          sourceLabel:
            lifecycle === 'running'
              ? 'PENDING'
              : lifecycle === 'error'
                ? 'FAILED'
                : 'IDLE',
          latencyMs: null,
          latencyLabel:
            lifecycle === 'running'
              ? 'Running...'
              : lifecycle === 'error'
                ? 'Failed'
                : 'Pending',
        };

  if (lifecycle === 'running') {
    return {
      lifecycle,
      summary,
      transition: null,
      steps: [
        { id: 'query', name: 'Query', status: 'done', detail: 'Submitted' },
        { id: 'retrieve', name: 'Retrieve', status: 'active', detail: 'Searching local chunks...' },
        {
          id: 'shield',
          name: 'Shield',
          status: 'idle',
          detail:
            summary.requestedMode === 'ONLY_ON_DEVICE'
              ? 'Local only (no egress)'
              : 'Preparing payload...',
        },
        {
          id: 'model',
          name: 'Model',
          status: 'active',
          detail: 'Mode: ' + (summary.requestedMode ?? 'ONLY_ON_DEVICE'),
          meta: 'Running inference...',
        },
        { id: 'answer', name: 'Answer', status: 'idle', detail: 'Waiting for response...' },
      ],
    };
  }

  if (lifecycle === 'error') {
    const errorMeta = input.errorMessage?.trim() || undefined;
    return {
      lifecycle,
      summary,
      transition: null,
      steps: [
        { id: 'query', name: 'Query', status: 'done', detail: 'Submitted' },
        {
          id: 'retrieve',
          name: 'Retrieve',
          status: 'idle',
          detail:
            input.citationCount !== undefined
              ? formatCitationCount(input.citationCount)
              : 'Not completed',
        },
        {
          id: 'shield',
          name: 'Shield',
          status: 'idle',
          detail:
            input.redactedCount !== undefined
              ? input.redactedCount + ' redacted'
              : 'Local only (no egress)',
        },
        {
          id: 'model',
          name: 'Model',
          status: 'error',
          detail: 'Mode: ' + (summary.requestedMode ?? 'ONLY_ON_DEVICE'),
          meta: 'Inference failed',
        },
        {
          id: 'answer',
          name: 'Answer',
          status: 'error',
          detail: 'No answer',
          ...(errorMeta ? { meta: errorMeta } : {}),
        },
      ],
    };
  }

  if (lifecycle === 'done') {
    const retrieveDetail =
      input.citationCount !== undefined
        ? formatCitationCount(input.citationCount)
        : 'Context attached';

    const shieldDetail =
      input.redactedCount !== undefined
        ? input.redactedCount + ' redacted'
        : summary.requestedMode === 'ONLY_ON_DEVICE'
          ? 'Local only (no egress)'
          : 'Sanitized payload';

    const answerMeta =
      summary.inferenceSource === 'IN_CLOUD'
        ? 'Re-hydrated locally'
        : summary.inferenceSource === 'ON_DEVICE'
          ? 'Returned on-device'
          : 'Returned';

    return {
      lifecycle,
      summary,
      transition,
      steps: [
        { id: 'query', name: 'Query', status: 'done', detail: 'Submitted' },
        { id: 'retrieve', name: 'Retrieve', status: 'done', detail: retrieveDetail },
        { id: 'shield', name: 'Shield', status: 'done', detail: shieldDetail },
        {
          id: 'model',
          name: 'Model',
          status: 'done',
          detail: 'Mode: ' + (summary.requestedMode ?? 'UNKNOWN'),
          meta: transition ? 'Transition: ' + transition.label : 'Source: ' + summary.sourceLabel,
        },
        {
          id: 'answer',
          name: 'Answer',
          status: 'done',
          detail: 'Latency: ' + summary.latencyLabel,
          meta: answerMeta,
        },
      ],
    };
  }

  return {
    lifecycle: 'idle',
    summary,
    transition: null,
    steps: [
      { id: 'query', name: 'Query', status: 'idle', detail: 'Idle' },
      { id: 'retrieve', name: 'Retrieve', status: 'idle', detail: 'Pending' },
      { id: 'shield', name: 'Shield', status: 'idle', detail: 'Pending' },
      { id: 'model', name: 'Model', status: 'idle', detail: 'Waiting for call' },
      { id: 'answer', name: 'Answer', status: 'idle', detail: 'Pending' },
    ],
  };
}

/** Why a question meant for the cloud was answered on the device instead. */
export type AskFallbackReason = 'offline' | 'cloud_failed';

/**
 * The one-line "where did this run" under an answer. Reads real InferenceResult fields only (invariant 8):
 * a null source is never assumed, and a reopened chat has a stored source but no latency.
 */
export function formatRanLine(
  inference: Pick<InferenceResult, 'inferenceSource' | 'latencyMs'> | null,
  restoredSource: InferenceResult['inferenceSource'] = null,
  fallback: AskFallbackReason | null = null
): string {
  const source = inference ? inference.inferenceSource : restoredSource;
  const where =
    source === 'ON_DEVICE'
      ? 'On device'
      : source === 'IN_CLOUD'
        ? 'Cloud'
        : 'Source not reported';
  const timed =
    !inference || !Number.isFinite(inference.latencyMs) || inference.latencyMs < 0
      ? where
      : where + ' · ' + (inference.latencyMs / 1000).toFixed(1) + ' s';
  if (!fallback) {
    return timed;
  }
  return timed + ' · ' + (fallback === 'offline' ? 'offline' : 'cloud unavailable');
}
