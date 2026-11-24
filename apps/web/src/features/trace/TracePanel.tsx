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
  idle: 'border-slate-800 bg-slate-950/70',
  active: 'border-sky-500/50 bg-sky-950/25',
  done: 'border-emerald-500/30 bg-slate-950/80',
  error: 'border-rose-500/50 bg-rose-950/25',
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
      ? 'rounded-full bg-emerald-500/20 px-2.5 py-0.5 font-mono font-medium text-emerald-300'
      : summary.inferenceSource === 'IN_CLOUD'
        ? 'rounded-full bg-sky-500/20 px-2.5 py-0.5 font-mono font-medium text-sky-300'
        : 'rounded-full bg-amber-500/20 px-2.5 py-0.5 font-mono font-medium text-amber-300';

  return (
    <section
      aria-label="Inference trace panel"
      className="rounded-lg border border-slate-800 bg-slate-900/80 p-4"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-2">
          <h3 className="text-sm font-semibold text-slate-100">{title ?? 'Trace Strip'}</h3>
          <span className="text-[11px] text-slate-400">Real pipeline events only</span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span
            className={
              isOffline
                ? 'inline-flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 font-medium text-amber-300'
                : 'inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 font-medium text-emerald-300'
            }
          >
            <span
              aria-hidden="true"
              className={
                isOffline
                  ? 'h-1.5 w-1.5 rounded-full bg-amber-400'
                  : 'h-1.5 w-1.5 rounded-full bg-emerald-400'
              }
            />
            {isOffline ? 'Network: Offline' : 'Network: Online'}
          </span>

          {lifecycle === 'running' && (
            <span className="rounded-full bg-sky-500/20 px-2.5 py-0.5 font-medium text-sky-300">
              Running...
            </span>
          )}

          {lifecycle === 'error' && (
            <span className="rounded-full bg-rose-500/20 px-2.5 py-0.5 font-medium text-rose-300">
              Error
            </span>
          )}

          {transition !== null && (
            <span className="rounded-full border border-sky-500/50 bg-sky-500/20 px-2.5 py-0.5 font-mono font-medium text-sky-200">
              {transition.label}
            </span>
          )}

          {redactedCount !== undefined && (
            <span className="rounded-full border border-slate-700 bg-slate-800 px-2.5 py-0.5 font-mono text-slate-200">
              {redactedCount} redacted
            </span>
          )}

          {inference !== null && (
            <>
              <span className="rounded-full border border-slate-700 bg-slate-800 px-2.5 py-0.5 font-mono text-slate-200">
                {summary.requestedMode}
              </span>
              <span className={sourceChipClass}>{summary.sourceLabel}</span>
              <span className="rounded-full border border-slate-700 bg-slate-800 px-2.5 py-0.5 font-mono text-slate-200">
                {summary.latencyLabel}
              </span>
            </>
          )}
        </div>
      </div>

      {transition !== null && (
        <div className="mb-3 rounded border border-sky-500/30 bg-slate-950/80 px-3 py-2 font-mono text-[11px] text-slate-300">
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
              className={'rounded border px-3 py-2 ' + STEP_CARD_CLASSES[step.status]}
            >
              <div className="text-[11px] uppercase tracking-wide text-slate-400">
                {index + 1}. {step.name}
              </div>
              <div
                className={
                  isModelOrAnswer
                    ? 'mt-0.5 font-mono text-xs font-medium text-slate-200'
                    : 'mt-0.5 text-xs font-medium text-slate-200'
                }
              >
                {step.detail}
              </div>
              {step.meta && (
                <div
                  className={
                    step.status === 'error'
                      ? 'mt-0.5 text-[11px] text-rose-300'
                      : 'mt-0.5 text-[11px] text-slate-400'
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
