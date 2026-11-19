import { useEffect, useState } from 'react';
import type { EgressPreview, EgressResult } from '@hybrid/contracts';
import { useServices } from '../app/services';
import { TracePanel } from '../features/trace/TracePanel';

interface EgressGatePreviewProps {
  preview: EgressPreview;
  onPreviewUpdate: (next: EgressPreview) => void;
  onApproved: (result: EgressResult) => void;
  onCancel: () => void;
}

export function EgressGatePreview({
  preview,
  onPreviewUpdate,
  onApproved,
  onCancel,
}: EgressGatePreviewProps) {
  const { egress } = useServices();
  const [draftText, setDraftText] = useState<string>(preview.payload);
  const [gateError, setGateError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    setDraftText(preview.payload);
  }, [preview.draftId, preview.payload]);

  async function handleRescanEdit() {
    setGateError(null);
    setIsBusy(true);
    try {
      const updated = await egress.edit(preview.draftId, draftText);
      onPreviewUpdate(updated);
    } catch (err) {
      setGateError(err instanceof Error ? err.message : 'Re-scan failed.');
    } finally {
      setIsBusy(false);
    }
  }

  async function handleApprove() {
    setGateError(null);
    setIsBusy(true);
    try {
      const result = await egress.approve(preview.draftId);
      onApproved(result);
    } catch (err) {
      setGateError(err instanceof Error ? err.message : 'Egress approval failed.');
    } finally {
      setIsBusy(false);
    }
  }

  const hasUnresolved = preview.unresolved.length > 0;

  return (
    <div className="space-y-4 rounded-lg border border-sky-500/40 bg-slate-900/90 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-sky-300">Egress Gate Preview</h3>
          <p className="text-xs text-slate-400">
            Draft <span className="font-mono">{preview.draftId}</span> |{' '}
            {preview.redactedCount} redaction(s)
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            egress.cancel(preview.draftId);
            onCancel();
          }}
          className="rounded border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800"
        >
          Cancel
        </button>
      </div>

      {Object.keys(preview.categoryCounts).length > 0 && (
        <div className="flex flex-wrap gap-2 text-xs">
          {Object.entries(preview.categoryCounts).map(([cat, count]) => (
            <span key={cat} className="rounded bg-slate-800 px-2 py-0.5 font-mono text-slate-200">
              {cat}: {count}
            </span>
          ))}
        </div>
      )}

      {preview.rulesOnlyMemoryIds.length > 0 && (
        <div className="rounded border border-amber-500/40 bg-amber-950/30 p-3 text-xs text-amber-200">
          Warning: rules_only memories included ({preview.rulesOnlyMemoryIds.join(', ')}). Review
          the outbound text carefully before approving.
        </div>
      )}

      <div className="space-y-1 text-xs">
        <div className="text-slate-300">Last clean minted payload (outbound):</div>
        <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded border border-slate-800 bg-slate-950 p-3 font-mono text-xs text-emerald-200">
          {preview.payload}
        </pre>
      </div>

      <label className="block space-y-1 text-xs">
        <span className="text-slate-300">Edit outbound text (re-scanned before re-minting)</span>
        <textarea
          rows={4}
          value={draftText}
          onChange={(e) => setDraftText(e.target.value)}
          className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100"
        />
      </label>

      {hasUnresolved && (
        <div className="rounded border border-rose-500/50 bg-rose-950/40 p-3 text-xs text-rose-200">
          <div className="font-semibold">
            Unresolved re-scan findings ({preview.unresolved.length}): Approve and Send is disabled.
          </div>
          <ul className="mt-1 list-inside list-disc font-mono">
            {preview.unresolved.map((f, idx) => (
              <li key={idx}>
                {f.category} ({f.tier}, [{f.start}..{f.end}])
              </li>
            ))}
          </ul>
        </div>
      )}

      {gateError && (
        <div className="rounded border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">
          {gateError}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={isBusy}
          onClick={() => void handleRescanEdit()}
          className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
        >
          Re-scan edited text
        </button>
        <button
          type="button"
          disabled={isBusy || hasUnresolved}
          onClick={() => void handleApprove()}
          className="rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Approve and Send
        </button>
      </div>
    </div>
  );
}

export function EgressResultView({
  result,
  isOffline,
}: {
  result: EgressResult;
  isOffline: boolean;
}) {
  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-emerald-500/40 bg-slate-900/80 p-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-emerald-300">Cloud Response (Re-hydrated)</h3>
          <span className="font-mono text-slate-400">
            log {result.log.id} | {result.log.redactedCount} redacted
          </span>
        </div>
        <p className="mt-2 whitespace-pre-wrap text-sm text-slate-100">{result.answer.text}</p>
        {result.answer.unknownPlaceholders.length > 0 && (
          <div className="mt-3 rounded border border-amber-500/40 bg-amber-950/30 p-2.5 text-amber-200">
            Unknown placeholder(s) returned by model:{' '}
            <span className="font-mono">
              {result.answer.unknownPlaceholders.map((p) => p.placeholder).join(', ')}
            </span>
          </div>
        )}
      </div>
      <TracePanel
        inference={result.result}
        redactedCount={result.log.redactedCount}
        isOffline={isOffline}
      />
    </div>
  );
}
