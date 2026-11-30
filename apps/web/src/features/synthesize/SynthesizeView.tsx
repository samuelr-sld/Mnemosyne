import type { CSSProperties } from 'react';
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
import {
  Button,
  Chip,
  Details,
  MOTION_DURATIONS,
  useAnimatedPresence,
} from '../../components/ui';
import { plainCategoryLabel } from '../../components/egressGateHelpers';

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

export interface SynthesizeViewProps {
  refreshKey: number;
  isOffline: boolean;
  onNavigate?: (route: AppRoute) => void;
  /** Selection owned by Brain (map or list). Without it the view shows its own picker. */
  selectedMemoryIds?: string[];
  onSelectedMemoryIdsChange?: (ids: string[]) => void;
  /** Given with onOpenChange, the view is a bar that opens and closes. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function SynthesizeView({
  refreshKey,
  isOffline,
  onNavigate,
  selectedMemoryIds,
  onSelectedMemoryIdsChange,
  open = false,
  onOpenChange,
}: SynthesizeViewProps) {
  const { egress, memory, synthesize } = useServices();
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [listVersion, setListVersion] = useState(0);
  const [isLoadingMemories, setIsLoadingMemories] = useState(true);
  // shortcut: the local selection and picker serve App.tsx until FE-1 calls useBrainSlots; delete them then.
  const [localIds, setLocalIds] = useState<string[]>([]);
  const selectedIds = selectedMemoryIds ?? localIds;
  const selectionRef = useRef({ ids: selectedIds, onChange: onSelectedMemoryIdsChange });
  selectionRef.current = { ids: selectedIds, onChange: onSelectedMemoryIdsChange };
  const setSelectedIds = useCallback((next: string[] | ((prev: string[]) => string[])) => {
    const { ids, onChange } = selectionRef.current;
    const value = typeof next === 'function' ? next(ids) : next;
    if (value.join('\n') === ids.join('\n')) {
      return;
    }
    (onChange ?? setLocalIds)(value);
  }, []);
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
  const [errorDetail, setErrorDetail] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const toast = useAnimatedPresence(toastMessage !== null, MOTION_DURATIONS.exitBase);
  const lastToastRef = useRef('');
  lastToastRef.current = toastMessage ?? lastToastRef.current;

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
        setStatusNote('Your notes could not be loaded.');
        setErrorDetail(err instanceof Error ? err.message : null);
      }
    } finally {
      if (mountedRef.current && seq === listSeqRef.current) {
        setIsLoadingMemories(false);
      }
    }
  }, [memory, setSelectedIds]);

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
          setStatusNote('Possible private info could not be loaded.');
        setErrorDetail(err instanceof Error ? err.message : null);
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
    setErrorDetail(null);
  }

  const selectionKey = selectedIds.join('\n');
  const previousSelectionKeyRef = useRef(selectionKey);
  useEffect(() => {
    if (previousSelectionKeyRef.current !== selectionKey) {
      previousSelectionKeyRef.current = selectionKey;
      resetSelectionSideEffects();
    }
  });

  function toggleId(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function selectAllClean() {
    setSelectedIds(selectionSummary.cleanSelectableIds);
  }

  function clearSelection() {
    setSelectedIds([]);
  }

  function removeFlaggedFromSelection() {
    const flaggedSet = new Set(flaggedIds);
    setSelectedIds((prev) => prev.filter((id) => !flaggedSet.has(id)));
  }

  async function handlePrepare(ackOverride?: string[]) {
    if (isBusy) {
      return;
    }
    const seq = ++opSeqRef.current;
    cancelActivePreview();
    setStatusNote(null);
    setErrorDetail(null);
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
        setStatusNote(null);
    setErrorDetail(null);
        return;
      }
      setFlaggedIds([]);
      setFlagAckChecked(false);
      setPreview(prepared.preview);
    } catch (err) {
      if (mountedRef.current && seq === opSeqRef.current) {
        setStatusNote('Synthesize could not be prepared.');
        setErrorDetail(err instanceof Error ? err.message : null);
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
    setErrorDetail(null);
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
        setStatusNote(null);
    setErrorDetail(null);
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
        setStatusNote('Safe Copy did not work.');
        setErrorDetail(err instanceof Error ? err.message : null);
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
    setErrorDetail(null);
    setEgressResult(null);
    setIsBusy(true);

    let pending: SafeCopyPendingSuggestion[];
    try {
      pending = await loadSafeCopyPendingSuggestions(selectedIds, memories, memory.suggestions);
    } catch (err) {
      if (mountedRef.current && seq === opSeqRef.current) {
        setStatusNote('Possible private info could not be loaded.');
        setErrorDetail(err instanceof Error ? err.message : null);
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
    setErrorDetail(null);
    setReviewingSuggestionKey(key);
    try {
      await memory.reviewSuggestion(item.memoryId, item.suggestion.start, action);
    } catch (err) {
      if (mountedRef.current) {
        setStatusNote('That change was not saved.');
        setErrorDetail(err instanceof Error ? err.message : null);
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

  const controlled = selectedMemoryIds !== undefined;
  // As Brain's bar it starts as one row, so the map keeps its height. Children stay mounted while hidden.
  const collapsed = onOpenChange !== undefined && !open;

  return (
    // Without a Brain selection this is App.tsx's old form, framed in a fixed dark panel.
    <div
      data-theme={controlled ? undefined : 'dark'}
      className={
        collapsed
          ? '[&>*:not(:first-child)]:hidden [&>:first-child>*:not(:first-child)]:hidden'
          : 'space-y-3 tabular-nums' +
            // Only the card's newly shown rows fade: animating the root would also trap the approval window.
            (onOpenChange
              ? ' max-h-[50dvh] overflow-y-auto [&>:first-child>:not(:first-child)]:animate-[mn-crossfade-enter_var(--dur-base)_var(--ease-out)]'
              : '')
      }
    >
      <div className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface-elevated)] p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-serif-display text-base font-semibold text-[var(--color-text)]">
            {formatSelectedMemoriesCount(selectionSummary.selectedCount)}
          </h3>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm"
              disabled={isBusy || selectionSummary.cleanSelectableIds.length === 0}
              onClick={selectAllClean}
            >
              Select all clean ({selectionSummary.cleanSelectableIds.length})
            </Button>
            <Button variant="ghost" size="sm"
              disabled={isBusy || selectedIds.length === 0}
              onClick={clearSelection}
            >
              Clear selection
            </Button>
            {onOpenChange && (
              <Button variant="secondary" size="sm" aria-expanded={!collapsed} onClick={() => onOpenChange(!open)}>
                {collapsed ? 'Open Synthesize' : 'Hide Synthesize'}
              </Button>
            )}
          </div>
        </div>

        {isOffline && (
          <div className="mt-4 rounded-[var(--radius-sm)] border border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] p-3 text-xs text-[var(--color-warning)]">
            You are offline. Synthesize needs a connection. Safe Copy still works.
          </div>
        )}

        {isLoadingMemories ? (
          <p role="status" className="mt-3 text-sm text-[var(--color-text-muted)]">
            Loading your notes...
          </p>
        ) : memories.length === 0 ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm text-[var(--color-text-muted)]">
            <span>No saved notes yet. Capture one, then synthesize it or make a Safe Copy.</span>
            {onNavigate && (
              <Button variant="primary" size="sm" onClick={() => onNavigate('capture')} className="shrink-0">
                Open Capture
              </Button>
            )}
          </div>
        ) : controlled ? (
          selectedIds.length === 0 && (
            <p className="mt-2 text-sm text-[var(--color-text-muted)]">
              Select notes on the map or in List view to synthesize them or make a Safe Copy.
            </p>
          )
        ) : (
            <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {memories.map((item, rowIndex) => {
                const checked = selectedIds.includes(item.id);
                return (
                  <label
                    key={item.id}
                    style={{ '--row-index': rowIndex } as CSSProperties}
                    className={
                      checked
                        ? 'stagger-row flex cursor-pointer flex-wrap items-center justify-between gap-2 rounded-[var(--radius-sm)] bg-[var(--color-accent-tint)] px-3 py-2 text-xs'
                        : 'stagger-row flex cursor-pointer flex-wrap items-center justify-between gap-2 rounded-[var(--radius-sm)] px-3 py-2 text-xs hover:bg-[var(--color-surface-hover)]'
                    }
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={isBusy}
                        onChange={() => toggleId(item.id)}
                      />
                      <span className="truncate font-medium text-[var(--color-text)]">{item.title}</span>
                    </span>

                    <span className="flex flex-wrap items-center gap-1.5">
                      {item.protection === 'rules_only' && <Chip tone="warning">Basic privacy</Chip>}
                      {item.injectionFlag && <Chip tone="danger">Flagged</Chip>}
                    </span>
                  </label>
                );
              })}
            </div>
        )}

        <label className="mt-4 block space-y-1 text-xs">
          <span className="text-[var(--color-text-muted)]">What should it do with these notes?</span>
          <input
            type="text"
            disabled={isBusy}
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            placeholder="Summarize deployment and escalation notes."
            className="w-full rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-sm text-[var(--color-text)] placeholder:text-[var(--color-text-muted)] disabled:opacity-60"
          />
        </label>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" size="sm"
              disabled={!actions.canSynthesize}
              onClick={() => void handlePrepare()}
            >
              {isBusy ? 'Preparing...' : 'Synthesize'}
            </Button>
            <Button variant="secondary" size="sm"
              disabled={!actions.canSafeCopy || reviewingSuggestionKey !== null}
              onClick={() => void handleSafeCopyClick()}
            >
              Safe Copy
            </Button>
          </div>

          <span className="text-xs text-[var(--color-text-muted)]">
            {selectedIds.length > 0 ? actions.synthesizeDisabledReason : null}
          </span>
        </div>
      </div>

      {safeCopyReviewOpen && (
        <section
          aria-label="Safe Copy possible private info"
          className="space-y-3 rounded-[var(--radius-lg)] border border-[var(--color-soft-border)] bg-[var(--color-soft-bg)] p-4 text-xs text-[var(--color-soft)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="font-semibold text-[var(--color-soft)]">
                Possible private info: review before Safe Copy
              </div>
              <span className="rounded-full border border-[var(--color-soft-border)] bg-[var(--color-soft-bg)] px-2.5 py-0.5 text-xs font-medium text-[var(--color-soft)]">
                {safeCopySuggestions.length} pending
              </span>
            </div>
            <span className="rounded-full border border-[var(--color-soft-border)] bg-[var(--color-soft-bg)] px-2 py-0.5 text-xs font-medium text-[var(--color-soft)]">
              Does not block Safe Copy
            </span>
          </div>

          <p className="text-[var(--color-soft)]">
            Accept hides it in the saved note before copying. Dismiss leaves it visible. You can
            also copy without reviewing.
          </p>

          {safeCopySuggestions.length === 0 ? (
            <p className="text-[var(--color-success)]">All reviewed. Ready to copy.</p>
          ) : (
            <ul className="space-y-2">
              {safeCopySuggestions.map((item) => {
                const key = item.memoryId + ':' + item.suggestion.start;
                const isReviewingThis = reviewingSuggestionKey === key;
                return (
                  <li
                    key={key}
                    className="flex flex-wrap items-center justify-between gap-2 py-1"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-[var(--color-text-muted)]">{item.memoryTitle}</span>
                      <span className="text-[var(--color-text)]">&quot;{item.snippet}&quot;</span>
                      <span className="text-xs text-[var(--color-soft)]">
                        {plainCategoryLabel(item.suggestion.category)}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      <Button variant="secondary" size="sm"
                        disabled={isBusy || reviewingSuggestionKey !== null}
                        onClick={() => void handleReviewSafeCopySuggestion(item, 'accept')}
                      >
                        {isReviewingThis ? 'Saving...' : 'Accept'}
                      </Button>
                      <Button variant="secondary" size="sm"
                        disabled={isBusy || reviewingSuggestionKey !== null}
                        onClick={() => void handleReviewSafeCopySuggestion(item, 'dismiss')}
                      >
                        Dismiss
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="flex flex-wrap gap-2 pt-1">
            <Button variant="primary" size="sm"
              disabled={isBusy || reviewingSuggestionKey !== null}
              onClick={() => void executeSafeCopy()}
            >
              Copy to clipboard
            </Button>
            <Button variant="secondary" size="sm"
              disabled={isBusy || reviewingSuggestionKey !== null}
              onClick={() => {
                setSafeCopyReviewOpen(false);
                setSafeCopySuggestions([]);
              }}
            >
              Cancel
            </Button>
          </div>
        </section>
      )}

      {flaggedIds.length > 0 && (
        <div
          role="alert"
          className="space-y-3 rounded-[var(--radius-lg)] border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] p-4 text-xs text-[var(--color-danger)]"
        >
          <div className="font-semibold text-[var(--color-danger)]">
            Flagged memory acknowledgement required
          </div>
          <p className="text-[var(--color-danger)]">
            These notes contain text that tries to give the AI instructions:{' '}
            <span className="font-semibold">
              {flaggedIds.map((id) => memoryTitles.get(id) ?? id).join(', ')}
            </span>
          </p>
          <Details summary="Details">
            <p className="break-all font-mono">{flaggedIds.join(', ')}</p>
          </Details>
          <label className="flex items-start gap-2 text-[var(--color-text)]">
            <input
              type="checkbox"
              checked={flagAckChecked}
              onChange={(e) => setFlagAckChecked(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              I know these notes are flagged. Continue to{' '}
              {blockedAction === 'safeCopy' ? 'Safe Copy' : 'the review before sending'}.
            </span>
          </label>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" size="sm"
              disabled={!flagAckChecked || isBusy}
              onClick={() => {
                setAcknowledgedFlagged(flaggedIds);
                if (blockedAction === 'safeCopy') {
                  void executeSafeCopy(flaggedIds);
                } else {
                  void handlePrepare(flaggedIds);
                }
              }}
            >
              Confirm and continue
            </Button>
            <Button variant="secondary" size="sm"
              disabled={isBusy}
              onClick={removeFlaggedFromSelection}
            >
              Remove flagged from selection
            </Button>
            <Button variant="secondary" size="sm"
              disabled={isBusy}
              onClick={() => {
                setFlaggedIds([]);
                setFlagAckChecked(false);
                setStatusNote(null);
    setErrorDetail(null);
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}

      {statusNote && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-lg)] border border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] p-4 text-xs text-[var(--color-warning)]"
        >
          <div className="min-w-0 space-y-2">
            <span>{statusNote}</span>
            {errorDetail && (
              <Details summary="Details">
                <p className="break-all font-mono">{errorDetail}</p>
              </Details>
            )}
          </div>
          <div className="flex shrink-0 gap-2">
            {actions.canSafeCopy && !statusNote.startsWith('Safe Copy') && (
              <Button variant="secondary" size="sm"
                disabled={isBusy || reviewingSuggestionKey !== null}
                onClick={() => void handleSafeCopyClick()}
              >
                Use Safe Copy locally
              </Button>
            )}
            <Button variant="secondary" size="sm"
              onClick={() => setStatusNote(null)}
            >
              Dismiss
            </Button>
          </div>
        </div>
      )}

      {toast.mounted && (
        <div
          role="status"
          aria-live="polite"
          className={(toast.state === 'exiting' ? 'animate-exit' : 'animate-enter') + ' fixed bottom-4 right-4 z-40 flex max-w-md items-center justify-between gap-3 rounded-[var(--radius-lg)] border border-[var(--color-success-border)] bg-[var(--color-surface)] px-4 py-3 text-xs text-[var(--color-success)] shadow-lg shadow-none'}
        >
          <span>{lastToastRef.current}</span>
          <Button variant="secondary" size="sm"
            onClick={() => setToastMessage(null)}
          >
            Dismiss
          </Button>
        </div>
      )}

      {preview && (
        <EgressGatePreview
          preview={preview}
          isOffline={isOffline}
          memoryTitles={memoryTitles}
          noteCount={selectedIds.length}
          requestLabel="your request"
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
        <div className="animate-success-pulse rounded-[var(--radius-lg)] border border-[var(--color-success-border)] bg-[var(--color-surface)] p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[var(--color-success)]">Safe Copy</h3>
              <span className="text-xs text-[var(--color-text-muted)]">
                {safeCopyOut.log.redactedCount} item{safeCopyOut.log.redactedCount === 1 ? '' : 's'} hidden
              </span>
            </div>
            <Button variant="secondary" size="sm"
              onClick={() => void handleCopyAgain()}
            >
              Copy again
            </Button>
          </div>
          <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-bg)] p-3 font-mono text-xs text-[var(--color-success)]">
            {safeCopyOut.text}
          </pre>
          <Details summary="Details" className="mt-2">
            <p className="break-all font-mono">
              {safeCopyOut.log.id} | purpose: {safeCopyOut.log.purpose}
            </p>
          </Details>
        </div>
      )}
    </div>
  );
}
