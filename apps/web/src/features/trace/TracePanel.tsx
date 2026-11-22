import type { InferenceResult } from '@hybrid/contracts';

interface TracePanelProps {
  inference: InferenceResult | null;
  redactedCount?: number;
  isOffline: boolean;
}

export function TracePanel({ inference, redactedCount = 0, isOffline }: TracePanelProps) {
  const steps = [
    { name: 'Query', detail: inference ? 'Submitted' : 'Idle' },
    { name: 'Retrieve', detail: inference ? 'Local chunks' : 'Pending' },
    { name: 'Shield', detail: redactedCount + ' redacted' },
    {
      name: 'Model',
      detail: inference
        ? inference.requestedMode + ' -> ' + (inference.inferenceSource ?? 'NONE')
        : 'Waiting',
    },
    {
      name: 'Answer',
      detail: inference ? inference.latencyMs + ' ms' : 'Pending',
    },
  ];

  return (
    <section
      aria-label="Inference trace panel"
      className="rounded-lg border border-slate-800 bg-slate-900/80 p-4"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-100">Trace Strip</h3>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span
            className={
              isOffline
                ? 'rounded-full bg-amber-500/15 px-2.5 py-0.5 font-medium text-amber-300'
                : 'rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-medium text-emerald-300'
            }
          >
            {isOffline ? 'Offline' : 'Online'}
          </span>
          {inference && (
            <span
              className={
                inference.inferenceSource === 'ON_DEVICE'
                  ? 'rounded-full bg-emerald-500/20 px-2.5 py-0.5 font-medium text-emerald-300'
                  : 'rounded-full bg-sky-500/20 px-2.5 py-0.5 font-medium text-sky-300'
              }
            >
              {inference.inferenceSource ?? 'NO_SOURCE'}
            </span>
          )}
        </div>
      </div>

      <ol className="grid gap-2 sm:grid-cols-5">
        {steps.map((step, index) => (
          <li
            key={step.name}
            className="rounded border border-slate-800 bg-slate-950/70 px-3 py-2"
          >
            <div className="text-[11px] uppercase tracking-wide text-slate-400">
              {index + 1}. {step.name}
            </div>
            <div className="mt-0.5 text-xs font-medium text-slate-200">{step.detail}</div>
          </li>
        ))}
      </ol>
    </section>
  );
}
