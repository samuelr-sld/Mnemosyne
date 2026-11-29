import type { CSSProperties } from 'react';
import type { InferenceResult } from '@hybrid/contracts';
import {
  buildTraceStrip,
  type TraceLifecycle,
  type TraceStepStatus,
} from './traceHelpers';

export interface TracePanelProps {
  inference: InferenceResult | null;
  previousInference?: InferenceResult | null;
  isOffline: boolean;
  status?: TraceLifecycle;
  citationCount?: number;
  redactedCount?: number;
  pendingMode?: string;
  errorMessage?: string | null;
  title?: string;
}

const STEP_CARD_CLASSES: Record<TraceStepStatus, string> = {
  idle: 'border-[var(--color-border)] bg-[var(--color-bg)]',
  active: 'border-[var(--color-border-accent)] bg-[var(--color-accent-tint)]',
  done: 'border-[var(--color-success-border)] bg-[var(--color-bg)]',
  error: 'border-[var(--color-danger-border)] bg-[var(--color-danger-bg)]',
};

export function TracePanel({
  inference,
  previousInference = null,
  isOffline,
  status,
  citationCount,
  redactedCount,
  pendingMode,
  errorMessage,
  title,
}: TracePanelProps) {
  const { lifecycle, summary, transition, steps } = buildTraceStrip({
    inference,
    previousInference,
    status,
    citationCount,
    redactedCount,
    pendingMode,
    errorMessage,
  });

  const sourceChipClass =
    summary.inferenceSource === 'ON_DEVICE'
      ? 'rounded-full bg-[var(--color-success-bg)] px-2.5 py-0.5 font-mono font-medium text-[var(--color-success)]'
      : summary.inferenceSource === 'IN_CLOUD'
        ? 'rounded-full bg-[var(--color-accent-tint)] px-2.5 py-0.5 font-mono font-medium text-[var(--color-primary-strong)]'
        : 'rounded-full bg-[var(--color-warning-bg)] px-2.5 py-0.5 font-mono font-medium text-[var(--color-warning)]';

  return (
    <section
      aria-label="Inference trace panel"
      className="tabular-nums rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-2">
          <h3 className="text-sm font-semibold text-[var(--color-text)]">{title ?? 'Trace Strip'}</h3>
          <span className="text-xs text-[var(--color-text-muted)]">Real pipeline events only</span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span
            className={
              isOffline
                ? 'inline-flex items-center gap-1.5 rounded-full border border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] px-2.5 py-0.5 font-medium text-[var(--color-warning)]'
                : 'inline-flex items-center gap-1.5 rounded-full border border-[var(--color-success-border)] bg-[var(--color-success-bg)] px-2.5 py-0.5 font-medium text-[var(--color-success)]'
            }
          >
            <span
              aria-hidden="true"
              className={
                isOffline
                  ? 'h-1.5 w-1.5 rounded-full bg-[var(--color-warning)]'
                  : 'h-1.5 w-1.5 rounded-full bg-[var(--color-success)]'
              }
            />
            {isOffline ? 'Network: Offline' : 'Network: Online'}
          </span>

          {lifecycle === 'running' && (
            <span className="rounded-full bg-[var(--color-accent-tint)] px-2.5 py-0.5 font-medium text-[var(--color-primary-strong)]">
              Running...
            </span>
          )}

          {lifecycle === 'error' && (
            <span className="rounded-full bg-[var(--color-danger-bg)] px-2.5 py-0.5 font-medium text-[var(--color-danger)]">
              Error
            </span>
          )}

          {transition !== null && (
            <span className="rounded-full border border-[var(--color-border-accent)] bg-[var(--color-accent-tint)] px-2.5 py-0.5 font-mono font-medium text-[var(--color-primary-strong)]">
              {transition.label}
            </span>
          )}

          {redactedCount !== undefined && (
            <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-surface-hover)] px-2.5 py-0.5 font-mono text-[var(--color-text)]">
              {redactedCount} redacted
            </span>
          )}

          {inference !== null && (
            <>
              <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-surface-hover)] px-2.5 py-0.5 font-mono text-[var(--color-text)]">
                {summary.requestedMode}
              </span>
              <span className={sourceChipClass}>{summary.sourceLabel}</span>
              <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-surface-hover)] px-2.5 py-0.5 font-mono text-[var(--color-text)]">
                {summary.latencyLabel}
              </span>
            </>
          )}
        </div>
      </div>

      {transition !== null && (
        <div className="mb-3 rounded-[var(--radius-sm)] border border-[var(--color-border-accent)] bg-[var(--color-bg)] px-3 py-2 font-mono text-xs text-[var(--color-text-muted)]">
          Cycle: {transition.fromMode} ({transition.fromSource}, {transition.fromLatencyLabel}) {'->'}{' '}
          {transition.toMode} ({transition.toSource}, {transition.toLatencyLabel})
        </div>
      )}

      <ol className="grid gap-2 sm:grid-cols-5">
        {steps.map((step, index) => {
          const isModelOrAnswer = step.id === 'model' || step.id === 'answer';
          return (
            <li
              key={step.id}
              style={{ '--row-index': index } as CSSProperties}
              className={'stagger-row rounded-[var(--radius-sm)] border px-3 py-2 ' + STEP_CARD_CLASSES[step.status]}
            >
              <div className="text-xs text-[var(--color-text-muted)]">
                {index + 1}. {step.name}
              </div>
              <div
                className={
                  isModelOrAnswer
                    ? 'mt-0.5 font-mono text-xs font-medium text-[var(--color-text)]'
                    : 'mt-0.5 text-xs font-medium text-[var(--color-text)]'
                }
              >
                {step.detail}
              </div>
              {step.meta && (
                <div
                  className={
                    step.status === 'error'
                      ? 'mt-0.5 text-xs text-[var(--color-danger)]'
                      : 'mt-0.5 text-xs text-[var(--color-text-muted)]'
                  }
                >
                  {step.meta}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
