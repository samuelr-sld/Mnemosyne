import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { EgressPreview, EgressResult, MemoryItem, SafeCopyResult } from '@hybrid/contracts';
import type { AppRoute } from '../../app/router';
import { useServices } from '../../app/services';
import { EgressGatePreview, EgressResultView } from '../../components/EgressGatePreview';
import {
  computeSynthesizeActions,
  formatSelectedMemoriesCount,
  loadSafeCopyPendingSuggestions,
  reconcileSelectedMemoryIds,
  summarizeSynthesizeSelection,
  type SafeCopyPendingSuggestion,
} from './synthesizeHelpers';

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard?.writeText) {
      return false;
    }
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function SynthesizeView({
  refreshKey,
  isOffline,
  onNavigate,
}: {
  refreshKey: number;
  isOffline: boolean;
  onNavigate?: (route: AppRoute) => void;
}) {
  const { egress, memory, synthesize } = useServices();
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [listVersion, setListVersion] = useState(0);
  const [isLoadingMemories, setIsLoadingMemories] = useState(true);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [instruction, setInstruction] = useState('');
  const [flaggedIds, setFlaggedIds] = useState<string[]>([]);
  const [blockedAction, setBlockedAction] = useState<'prepare' | 'safeCopy'>('prepare');
  const [flagAckChecked, setFlagAckChecked] = useState(false);
  const [acknowledgedFlagged, setAcknowledgedFlagged] = useState<string[]>([]);
  const [preview, setPreview] = useState<EgressPreview | null>(null);
  const [egressResult, setEgressResult] = useState<EgressResult | null>(null);
  const [safeCopyOut, setSafeCopyOut] = useState<Extract<SafeCopyResult, { status: 'ready' }> | null>(
    null
  );
  const [safeCopyReviewOpen, setSafeCopyReviewOpen] = useState(false);
  const [safeCopySuggestions, setSafeCopySuggestions] = useState<SafeCopyPendingSuggestion[]>([]);
  const [reviewingSuggestionKey, setReviewingSuggestionKey] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const listSeqRef = useRef(0);
  const opSeqRef = useRef(0);
  const suggestionsSeqRef = useRef(0);
  const previewDraftRef = useRef<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  previewDraftRef.current = preview?.draftId ?? null;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      if (previewDraftRef.current) {
        egress.cancel(previewDraftRef.current);
      }
    };
  }, [egress]);

  const showToast = useCallback((message: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToastMessage(message);
    toastTimerRef.current = window.setTimeout(() => {
      if (mountedRef.current) {
        setToastMessage(null);
      }
      toastTimerRef.current = null;
    }, 4000);
  }, []);

  const loadMemories = useCallback(async () => {
    const seq = ++listSeqRef.current;
    try {
      const list = await memory.list();
      if (!mountedRef.current || seq !== listSeqRef.current) {
        return;
      }
      setMemories(list);
      setListVersion((v) => v + 1);
      setSelectedIds((prev) => reconcileSelectedMemoryIds(prev, list));
    } catch (err) {
      if (mountedRef.current && seq === listSeqRef.current) {
        setStatusNote(err instanceof Error ? err.message : 'Failed to load Vault memories.');
      }
    } finally {
      if (mountedRef.current && seq === listSeqRef.current) {
        setIsLoadingMemories(false);
      }
    }
  }, [memory]);

  useEffect(() => {
    void loadMemories();
    return memory.subscribe(() => {
      void loadMemories();
    });
  }, [loadMemories, memory, refreshKey]);

  useEffect(() => {
    if (!safeCopyReviewOpen) {
      return;
    }
    if (selectedIds.length === 0) {
      setSafeCopySuggestions([]);
      setSafeCopyReviewOpen(false);
      return;
    }
    const seq = ++suggestionsSeqRef.current;
    void loadSafeCopyPendingSuggestions(selectedIds, memories, memory.suggestions)
      .then((pending) => {
        if (!mountedRef.current || seq !== suggestionsSeqRef.current) {
          return;
        }
        setSafeCopySuggestions(pending);
      })
      .catch((err) => {
        if (mountedRef.current && seq === suggestionsSeqRef.current) {
          setStatusNote(err instanceof Error ? err.message : 'Failed to load suggestions.');
        }
      });
  }, [safeCopyReviewOpen, selectedIds, memories, listVersion, memory]);

  const memoryTitles = useMemo(
    () => new Map(memories.map((item) => [item.id, item.title])),
    [memories]
  );

  const selectionSummary = useMemo(
    () => summarizeSynthesizeSelection(selectedIds, memories),
    [selectedIds, memories]
  );

  const actions = useMemo(
    () =>
      computeSynthesizeActions({
        selectedCount: selectedIds.length,
        instruction,
        isOffline,
        isBusy,
      }),
    [selectedIds.length, instruction, isOffline, isBusy]
  );

  function cancelActivePreview() {
    setPreview((prev) => {
      if (prev) {
        egress.cancel(prev.draftId);
      }
      return null;
    });
  }

  function resetSelectionSideEffects() {
    cancelActivePreview();
    setFlaggedIds([]);
    setFlagAckChecked(false);
    setAcknowledgedFlagged([]);
    setSafeCopyOut(null);
    setSafeCopyReviewOpen(false);
    setSafeCopySuggestions([]);
    setReviewingSuggestionKey(null);
    setStatusNote(null);
  }

  function toggleId(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
    resetSelectionSideEffects();
  }

  function selectAllClean() {
    setSelectedIds(selectionSummary.cleanSelectableIds);
    resetSelectionSideEffects();
  }

  function clearSelection() {
    setSelectedIds([]);
    resetSelectionSideEffects();
  }

  function removeFlaggedFromSelection() {
    const flaggedSet = new Set(flaggedIds);
    setSelectedIds((prev) => prev.filter((id) => !flaggedSet.has(id)));
    resetSelectionSideEffects();
  }

  async function handlePrepare(ackOverride?: string[]) {
    if (isBusy) {
      return;
    }
    const seq = ++opSeqRef.current;
    cancelActivePreview();
    setStatusNote(null);
    setEgressResult(null);
    setSafeCopyOut(null);
    setSafeCopyReviewOpen(false);
    setSafeCopySuggestions([]);
    setReviewingSuggestionKey(null);
    setIsBusy(true);

    try {
      const prepared = await synthesize.prepare(
        selectedIds,
        instruction,
        ackOverride ?? acknowledgedFlagged
      );
      if (!mountedRef.current || seq !== opSeqRef.current) {
        return;
      }
      if (prepared.status === 'blocked') {
        setBlockedAction('prepare');
        setFlaggedIds(prepared.flaggedMemoryIds);
        setFlagAckChecked(false);
        setPreview(null);
        setStatusNote(
          'Egress blocked: memory ' +
            prepared.flaggedMemoryIds.join(', ') +
            ' is flagged and requires acknowledgement.'
        );
        return;
      }
      setFlaggedIds([]);
      setFlagAckChecked(false);
      setPreview(prepared.preview);
    } catch (err) {
      if (mountedRef.current && seq === opSeqRef.current) {
        setStatusNote(err instanceof Error ? err.message : 'Synthesize prepare failed.');
      }
    } finally {
      if (mountedRef.current && seq === opSeqRef.current) {
        setIsBusy(false);
      }
    }
  }

  async function executeSafeCopy(ackOverride?: string[]) {
    if (isBusy) {
      return;
    }
    const seq = ++opSeqRef.current;
    cancelActivePreview();
    setSafeCopyReviewOpen(false);
    setStatusNote(null);
    setEgressResult(null);
    setIsBusy(true);

    try {
      const result = await synthesize.safeCopy(selectedIds, ackOverride ?? acknowledgedFlagged);
      if (!mountedRef.current || seq !== opSeqRef.current) {
        return;
      }
      if (result.status === 'blocked') {
        setBlockedAction('safeCopy');
        setFlaggedIds(result.flaggedMemoryIds);
        setFlagAckChecked(false);
        setSafeCopyOut(null);
        setStatusNote(
          'Safe Copy blocked: acknowledge flagged memory ' +
            result.flaggedMemoryIds.join(', ') +
            ' first.'
        );
        return;
      }
      setFlaggedIds([]);
      setFlagAckChecked(false);
      setSafeCopySuggestions([]);
      setSafeCopyOut(result);

      const copied = await copyTextToClipboard(result.text);
      if (!mountedRef.current) {
        return;
      }
      showToast(
        copied
          ? 'Safe Copy copied to clipboard (' +
              result.log.redactedCount +
              ' redactions, log ' +
              result.log.id +
              ').'
          : 'Safe Copy prepared (' +
              result.log.redactedCount +
              ' redactions, log ' +
              result.log.id +
              '). Copy from the preview below.'
      );
    } catch (err) {
      if (mountedRef.current && seq === opSeqRef.current) {
        setStatusNote(err instanceof Error ? err.message : 'Safe Copy failed.');
      }
    } finally {
      if (mountedRef.current && seq === opSeqRef.current) {
        setIsBusy(false);
      }
    }
  }

  async function handleSafeCopyClick() {
    if (isBusy || reviewingSuggestionKey !== null) {
      return;
    }
    if (safeCopyReviewOpen) {
      void executeSafeCopy();
      return;
    }

    const seq = ++opSeqRef.current;
    cancelActivePreview();
    setStatusNote(null);
    setEgressResult(null);
    setIsBusy(true);

    let pending: SafeCopyPendingSuggestion[];
    try {
      pending = await loadSafeCopyPendingSuggestions(selectedIds, memories, memory.suggestions);
    } catch (err) {
      if (mountedRef.current && seq === opSeqRef.current) {
        setStatusNote(err instanceof Error ? err.message : 'Failed to load suggestions.');
        setIsBusy(false);
      }
      return;
    }

    if (!mountedRef.current || seq !== opSeqRef.current) {
      return;
    }

    setIsBusy(false);
    if (pending.length > 0) {
      setSafeCopySuggestions(pending);
      setSafeCopyReviewOpen(true);
      return;
    }

    void executeSafeCopy();
  }

  async function handleReviewSafeCopySuggestion(
    item: SafeCopyPendingSuggestion,
    action: 'accept' | 'dismiss'
  ) {
    if (isBusy || reviewingSuggestionKey !== null) {
      return;
    }
    const key = item.memoryId + ':' + item.suggestion.start;
    setStatusNote(null);
    setReviewingSuggestionKey(key);
    try {
      await memory.reviewSuggestion(item.memoryId, item.suggestion.start, action);
    } catch (err) {
      if (mountedRef.current) {
        setStatusNote(err instanceof Error ? err.message : 'Failed to review suggestion.');
      }
    } finally {
      if (mountedRef.current) {
        setReviewingSuggestionKey(null);
      }
    }
  }

  async function handleCopyAgain() {
    if (!safeCopyOut) {
      return;
    }
    const copied = await copyTextToClipboard(safeCopyOut.text);
    if (!mountedRef.current) {
      return;
    }
    showToast(
      copied
        ? 'Safe Copy copied to clipboard.'
        : 'Clipboard access unavailable. Select and copy the text below.'
    );
  }

  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-100">Synthesize & Safe Copy</h2>
            <p className="mt-1 text-xs text-slate-400">
              Select memories to prepare a gated cloud synthesis or sanitized Safe Copy export.
              Flagged memories trigger a blocking acknowledgement before egress.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            <button
              type="button"
              disabled={isBusy || selectionSummary.cleanSelectableIds.length === 0}
              onClick={selectAllClean}
              className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
            >
              Select all clean ({selectionSummary.cleanSelectableIds.length})
            </button>
            <button
              type="button"
              disabled={isBusy || selectedIds.length === 0}
              onClick={clearSelection}
              className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
            >
              Clear selection
            </button>
          </div>
        </div>

        {isOffline && (
          <div className="mt-4 rounded border border-amber-500/40 bg-amber-950/30 p-3 text-xs text-amber-200">
            Browser is offline. Cloud synthesis is disabled, while Safe Copy remains available
            locally.
          </div>
        )}

        <div className="mt-4">
          {isLoadingMemories ? (
            <div
              role="status"
              className="rounded border border-slate-800 bg-slate-950 p-4 text-xs text-slate-400"
            >
              Loading local Vault memories...
            </div>
          ) : memories.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-slate-800 bg-slate-950 p-4 text-xs text-slate-300">
              <span>
                No memories in your Vault yet. Capture notes, code, files, or links first, then
                return here to synthesize them through the Egress Gate or export a redacted Safe
                Copy.
              </span>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('capture')}
                  className="shrink-0 rounded-md bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400"
                >
                  Open Capture
                </button>
              )}
            </div>
          ) : (
            <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {memories.map((item) => {
                const checked = selectedIds.includes(item.id);
                return (
                  <label
                    key={item.id}
                    className={
                      checked
                        ? 'flex cursor-pointer flex-wrap items-center justify-between gap-2 rounded-md border border-sky-500/50 bg-sky-950/20 px-3 py-2 text-xs'
                        : 'flex cursor-pointer flex-wrap items-center justify-between gap-2 rounded-md border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs hover:border-slate-700'
                    }
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={isBusy}
                        onChange={() => toggleId(item.id)}
                      />
                      <span className="truncate font-medium text-slate-100">{item.title}</span>
                      <span className="font-mono text-[11px] text-slate-400">{item.type}</span>
                    </span>

                    <span className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-300">
                        {item.provenance.channel}
                      </span>
                      <span
                        className={
                          item.protection === 'full'
                            ? 'rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-emerald-300'
                            : 'rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-amber-300'
                        }
                      >
                        {item.protection}
                      </span>
                      {item.injectionFlag && (
                        <span className="rounded-full border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-rose-300">
                          Flagged
                        </span>
                      )}
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </div>

        <label className="mt-4 block space-y-1 text-xs">
          <span className="text-slate-300">Synthesis instruction</span>
          <input
            type="text"
            disabled={isBusy}
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            placeholder="Summarize deployment and escalation notes."
            className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 disabled:opacity-60"
          />
        </label>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!actions.canSynthesize}
              onClick={() => void handlePrepare()}
              className="rounded-md bg-sky-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {isBusy ? 'Preparing...' : 'Prepare Egress Gate'}
            </button>
            <button
              type="button"
              disabled={!actions.canSafeCopy || reviewingSuggestionKey !== null}
              onClick={() => void handleSafeCopyClick()}
              className="rounded-md border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Safe Copy
            </button>
          </div>

          <span className="text-[11px] text-slate-400">
            {!isLoadingMemories && memories.length === 0
              ? 'Capture a memory first to use Synthesize or Safe Copy.'
              : actions.synthesizeDisabledReason
                ? actions.synthesizeDisabledReason
                : formatSelectedMemoriesCount(selectionSummary.selectedCount)}
          </span>
        </div>
      </div>

      {safeCopyReviewOpen && (
        <section
          aria-label="Safe Copy soft-tier suggestions"
          className="space-y-3 rounded-lg border border-purple-500/40 bg-purple-950/20 p-4 text-xs text-purple-100"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="font-semibold text-purple-200">
                Review soft-tier suggestions before Safe Copy
              </div>
              <span className="rounded-full border border-purple-500/40 bg-purple-500/15 px-2.5 py-0.5 font-mono text-[11px] font-medium text-purple-200">
                {safeCopySuggestions.length} pending
              </span>
            </div>
            <span className="rounded-full border border-purple-500/40 bg-purple-500/15 px-2 py-0.5 text-[11px] font-medium text-purple-200">
              Never blocks Safe Copy
            </span>
          </div>

          <p className="text-purple-200/90">
            Accepting redacts the span in the stored memory before copying; dismissing leaves it
            unredacted. You can copy immediately with or without reviewing.
          </p>

          {safeCopySuggestions.length === 0 ? (
            <p className="text-emerald-300">All soft-tier suggestions reviewed. Ready to copy.</p>
          ) : (
            <ul className="space-y-2">
              {safeCopySuggestions.map((item) => {
                const key = item.memoryId + ':' + item.suggestion.start;
                const isReviewingThis = reviewingSuggestionKey === key;
                return (
                  <li
                    key={key}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-purple-500/30 bg-slate-950/90 px-3 py-2"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-slate-300">{item.memoryTitle}</span>
                      <span className="font-mono text-slate-100">&quot;{item.snippet}&quot;</span>
                      <span className="rounded bg-purple-500/20 px-1.5 py-0.5 font-mono text-[11px] text-purple-200">
                        {item.suggestion.category}
                      </span>
                      <span className="font-mono text-[11px] text-slate-400">
                        [{item.suggestion.start}..{item.suggestion.end}]
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        disabled={isBusy || reviewingSuggestionKey !== null}
                        onClick={() => void handleReviewSafeCopySuggestion(item, 'accept')}
                        className="rounded border border-emerald-500/50 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {isReviewingThis ? 'Saving...' : 'Accept'}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy || reviewingSuggestionKey !== null}
                        onClick={() => void handleReviewSafeCopySuggestion(item, 'dismiss')}
                        className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        Dismiss
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              disabled={isBusy || reviewingSuggestionKey !== null}
              onClick={() => void executeSafeCopy()}
              className="rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Copy to clipboard
            </button>
            <button
              type="button"
              disabled={isBusy || reviewingSuggestionKey !== null}
              onClick={() => {
                setSafeCopyReviewOpen(false);
                setSafeCopySuggestions([]);
              }}
              className="rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800 disabled:opacity-40"
            >
              Cancel
            </button>
          </div>
        </section>
      )}

      {flaggedIds.length > 0 && (
        <div
          role="alert"
          className="space-y-3 rounded-lg border border-rose-500/40 bg-rose-950/30 p-4 text-xs text-rose-100"
        >
          <div className="font-semibold text-rose-200">
            Flagged memory acknowledgement required
          </div>
          <p className="text-rose-200/90">
            Flagged memories requiring acknowledgement:{' '}
            <span className="font-mono">
              {flaggedIds
                .map((id) => {
                  const title = memoryTitles.get(id);
                  return title ? title + ' (' + id + ')' : id;
                })
                .join(', ')}
            </span>
          </p>
          <label className="flex items-start gap-2 text-slate-200">
            <input
              type="checkbox"
              checked={flagAckChecked}
              onChange={(e) => setFlagAckChecked(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              I acknowledge these memories contain flagged instruction-override text and want to
              proceed with {blockedAction === 'safeCopy' ? 'Safe Copy' : 'the Egress Gate'}.
            </span>
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!flagAckChecked || isBusy}
              onClick={() => {
                setAcknowledgedFlagged(flaggedIds);
                if (blockedAction === 'safeCopy') {
                  void executeSafeCopy(flaggedIds);
                } else {
                  void handlePrepare(flaggedIds);
                }
              }}
              className="rounded-md bg-rose-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-rose-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Acknowledge flagged memories and continue
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={removeFlaggedFromSelection}
              className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
            >
              Remove flagged from selection
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => {
                setFlaggedIds([]);
                setFlagAckChecked(false);
                setStatusNote(null);
              }}
              className="rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {statusNote && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-950/30 p-4 text-xs text-amber-200"
        >
          <span>{statusNote}</span>
          <div className="flex shrink-0 gap-2">
            {actions.canSafeCopy && !statusNote.startsWith('Safe Copy') && (
              <button
                type="button"
                disabled={isBusy || reviewingSuggestionKey !== null}
                onClick={() => void handleSafeCopyClick()}
                className="rounded border border-amber-400/50 bg-amber-900/40 px-2.5 py-1 text-xs font-medium text-amber-100 hover:bg-amber-800/50 disabled:opacity-50"
              >
                Use Safe Copy locally
              </button>
            )}
            <button
              type="button"
              onClick={() => setStatusNote(null)}
              className="rounded border border-amber-400/40 bg-amber-950/60 px-2.5 py-1 text-xs text-amber-100 hover:bg-amber-900/50"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 right-4 z-40 flex max-w-md items-center justify-between gap-3 rounded-lg border border-emerald-500/50 bg-slate-900 px-4 py-3 text-xs text-emerald-200 shadow-lg shadow-slate-950"
        >
          <span>{toastMessage}</span>
          <button
            type="button"
            onClick={() => setToastMessage(null)}
            className="rounded border border-slate-700 px-2 py-0.5 text-[11px] text-slate-300 hover:bg-slate-800"
          >
            Dismiss
          </button>
        </div>
      )}

      {preview && (
        <EgressGatePreview
          preview={preview}
          purpose="synthesis"
          isOffline={isOffline}
          memoryTitles={memoryTitles}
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
            <div>
              <h3 className="text-sm font-semibold text-emerald-300">Safe Copy Output</h3>
              <span className="font-mono text-[11px] text-slate-400">
                {safeCopyOut.log.id} | {safeCopyOut.log.redactedCount} redactions | purpose:{' '}
                {safeCopyOut.log.purpose}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyAgain()}
              className="rounded border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-xs font-medium text-emerald-200 hover:bg-emerald-500/25"
            >
              Copy again
            </button>
          </div>
          <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded border border-slate-800 bg-slate-950 p-3 font-mono text-xs text-emerald-200">
            {safeCopyOut.text}
          </pre>
        </div>
      )}
    </div>
  );
}
