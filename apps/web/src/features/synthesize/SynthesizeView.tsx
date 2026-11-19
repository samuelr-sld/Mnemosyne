import { useCallback, useEffect, useState } from 'react';
import type { EgressPreview, EgressResult, MemoryItem, SafeCopyResult } from '@hybrid/contracts';
import { useServices } from '../../app/services';
import { EgressGatePreview, EgressResultView } from '../../components/EgressGatePreview';

export function SynthesizeView({
  refreshKey,
  isOffline,
}: {
  refreshKey: number;
  isOffline: boolean;
}) {
  const { memory, synthesize } = useServices();
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>(['mem-1', 'mem-3']);
  const [instruction, setInstruction] = useState('Summarize deployment and escalation notes.');
  const [flaggedIds, setFlaggedIds] = useState<string[]>([]);
  const [blockedAction, setBlockedAction] = useState<'prepare' | 'safeCopy'>('prepare');
  const [acknowledgedFlagged, setAcknowledgedFlagged] = useState<string[]>([]);
  const [preview, setPreview] = useState<EgressPreview | null>(null);
  const [egressResult, setEgressResult] = useState<EgressResult | null>(null);
  const [safeCopyOut, setSafeCopyOut] = useState<Extract<SafeCopyResult, { status: 'ready' }> | null>(
    null
  );
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const loadMemories = useCallback(async () => {
    const list = await memory.list();
    setMemories(list);
  }, [memory]);

  useEffect(() => {
    void loadMemories();
    return memory.subscribe(() => {
      void loadMemories();
    });
  }, [loadMemories, memory, refreshKey]);

  function toggleId(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
    setFlaggedIds([]);
    setPreview(null);
    setSafeCopyOut(null);
    setStatusNote(null);
  }

  async function handlePrepare(ackOverride?: string[]) {
    setStatusNote(null);
    setEgressResult(null);
    setSafeCopyOut(null);
    try {
      const prepared = await synthesize.prepare(
        selectedIds,
        instruction,
        ackOverride ?? acknowledgedFlagged
      );
      if (prepared.status === 'blocked') {
        setBlockedAction('prepare');
        setFlaggedIds(prepared.flaggedMemoryIds);
        setPreview(null);
        setStatusNote(
          'Egress blocked: memory ' +
            prepared.flaggedMemoryIds.join(', ') +
            ' has injectionFlag === true and requires acknowledgement.'
        );
        return;
      }
      setFlaggedIds([]);
      setPreview(prepared.preview);
    } catch (err) {
      setStatusNote(err instanceof Error ? err.message : 'Synthesize prepare failed.');
    }
  }

  async function handleSafeCopy(ackOverride?: string[]) {
    setStatusNote(null);
    setPreview(null);
    setEgressResult(null);
    try {
      const result = await synthesize.safeCopy(selectedIds, ackOverride ?? acknowledgedFlagged);
      if (result.status === 'blocked') {
        setBlockedAction('safeCopy');
        setFlaggedIds(result.flaggedMemoryIds);
        setSafeCopyOut(null);
        setStatusNote(
          'Safe Copy blocked: acknowledge flagged memory ' +
            result.flaggedMemoryIds.join(', ') +
            ' first.'
        );
        return;
      }
      setFlaggedIds([]);
      setSafeCopyOut(result);
    } catch (err) {
      setStatusNote(err instanceof Error ? err.message : 'Safe Copy failed.');
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-5">
        <h2 className="text-base font-semibold text-slate-100">Synthesize & Safe Copy</h2>
        <p className="mt-1 text-xs text-slate-400">
          Select memories to prepare a gated cloud synthesis or sanitized Safe Copy export. Flagged
          memories trigger a blocking acknowledgement before egress.
        </p>

        <div className="mt-4 space-y-2">
          {memories.map((item) => (
            <label key={item.id} className="flex items-center gap-2 text-xs text-slate-200">
              <input
                type="checkbox"
                checked={selectedIds.includes(item.id)}
                onChange={() => toggleId(item.id)}
              />
              <span className="font-mono">
                {item.id} ({item.title}, {item.protection}
                {item.injectionFlag ? ', injectionFlag' : ''})
              </span>
            </label>
          ))}
        </div>

        <label className="mt-4 block space-y-1 text-xs">
          <span className="text-slate-300">Synthesis instruction</span>
          <input
            type="text"
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
          />
        </label>

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void handlePrepare()}
            className="rounded-md bg-sky-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400"
          >
            Prepare Egress Gate
          </button>
          <button
            type="button"
            onClick={() => void handleSafeCopy()}
            className="rounded-md border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            Safe Copy
          </button>
        </div>
      </div>

      {flaggedIds.length > 0 && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-4 text-xs text-rose-200">
          <div className="font-semibold">Blocking acknowledgement required (Invariant 5 / G6)</div>
          <p className="mt-1">
            Flagged memories: <span className="font-mono">{flaggedIds.join(', ')}</span>
          </p>
          <button
            type="button"
            onClick={() => {
              setAcknowledgedFlagged(flaggedIds);
              if (blockedAction === 'safeCopy') {
                void handleSafeCopy(flaggedIds);
              } else {
                void handlePrepare(flaggedIds);
              }
            }}
            className="mt-2 rounded border border-rose-400/60 bg-rose-900/40 px-3 py-1 text-xs font-medium text-rose-100 hover:bg-rose-800/50"
          >
            Acknowledge flagged memories and retry
          </button>
        </div>
      )}

      {statusNote && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-950/30 p-4 text-xs text-amber-200">
          {statusNote}
        </div>
      )}

      {preview && (
        <EgressGatePreview
          preview={preview}
          onPreviewUpdate={setPreview}
          onApproved={(res) => {
            setPreview(null);
            setEgressResult(res);
          }}
          onCancel={() => setPreview(null)}
        />
      )}

      {egressResult && <EgressResultView result={egressResult} isOffline={isOffline} />}

      {safeCopyOut && (
        <div className="rounded-lg border border-emerald-500/40 bg-slate-900/80 p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-emerald-300">Safe Copy Output</h3>
            <span className="font-mono text-slate-400">
              {safeCopyOut.log.id} | {safeCopyOut.log.redactedCount} redactions
            </span>
          </div>
          <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded border border-slate-800 bg-slate-950 p-3 font-mono text-xs text-emerald-200">
            {safeCopyOut.text}
          </pre>
        </div>
      )}
    </div>
  );
}
