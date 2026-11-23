import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { Detection, InboxStatus, MemoryItem } from '@hybrid/contracts';
import type { AppRoute } from '../../app/router';
import { useServices } from '../../app/services';
import {
  buildVaultDiff,
  countVaultCategories,
  filterMemories,
  type VaultFilter,
} from './vaultDiff';

interface VaultViewProps {
  refreshKey: number;
  onNavigate?: (route: AppRoute) => void;
}

function formatTimestamp(ms: number): string {
  return new Date(ms).toLocaleString();
}

export function VaultView({ refreshKey, onNavigate }: VaultViewProps) {
  const { memory, inbox } = useServices();

  const [items, setItems] = useState<MemoryItem[]>([]);
  const [listVersion, setListVersion] = useState(0);
  const [isLoadingList, setIsLoadingList] = useState(true);

  const [filter, setFilter] = useState<VaultFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [detections, setDetections] = useState<Detection[]>([]);
  const [isLoadingDetections, setIsLoadingDetections] = useState(false);
  const [activeDetectionIndex, setActiveDetectionIndex] = useState<number | null>(null);

  const [reviewingFlagId, setReviewingFlagId] = useState<string | null>(null);
  const [flagAckChecked, setFlagAckChecked] = useState(false);
  const [isClearingFlag, setIsClearingFlag] = useState(false);

  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [isRemoving, setIsRemoving] = useState(false);

  const [inboxStatus, setInboxStatus] = useState<InboxStatus | null>(null);
  const [isSyncingInbox, setIsSyncingInbox] = useState(false);

  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const listSeqRef = useRef(0);
  const detectionsSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadVault = useCallback(async () => {
    const seq = ++listSeqRef.current;
    try {
      const [status, list] = await Promise.all([
        inbox.status().catch((): InboxStatus => ({ installed: false, pending: 0 })),
        memory.list(),
      ]);
      if (!mountedRef.current || seq !== listSeqRef.current) {
        return;
      }
      setInboxStatus(status);
      setItems(list);
      setListVersion((v) => v + 1);
    } catch (err) {
      if (!mountedRef.current || seq !== listSeqRef.current) {
        return;
      }
      setErrorMessage(err instanceof Error ? err.message : 'Failed to load Vault memories.');
    } finally {
      if (mountedRef.current && seq === listSeqRef.current) {
        setIsLoadingList(false);
      }
    }
  }, [inbox, memory]);

  useEffect(() => {
    void loadVault();
    return memory.subscribe(() => {
      void loadVault();
    });
  }, [loadVault, memory, refreshKey]);

  const counts = useMemo(() => countVaultCategories(items), [items]);
  const filteredItems = useMemo(
    () => filterMemories(items, filter, searchQuery),
    [items, filter, searchQuery]
  );

  const effectiveSelectedId = useMemo(() => {
    if (selectedId && filteredItems.some((item) => item.id === selectedId)) {
      return selectedId;
    }
    return filteredItems[0]?.id ?? null;
  }, [filteredItems, selectedId]);

  const selectedItem = useMemo(
    () => filteredItems.find((item) => item.id === effectiveSelectedId) ?? null,
    [filteredItems, effectiveSelectedId]
  );

  useEffect(() => {
    setActiveDetectionIndex(null);
    setReviewingFlagId(null);
    setFlagAckChecked(false);
    setConfirmRemoveId(null);
  }, [effectiveSelectedId]);

  useEffect(() => {
    if (!effectiveSelectedId) {
      setDetections([]);
      setIsLoadingDetections(false);
      return;
    }

    const seq = ++detectionsSeqRef.current;
    setIsLoadingDetections(true);
    void memory
      .detections(effectiveSelectedId)
      .then((hits) => {
        if (!mountedRef.current || seq !== detectionsSeqRef.current) {
          return;
        }
        setDetections(hits);
      })
      .catch((err) => {
        if (!mountedRef.current || seq !== detectionsSeqRef.current) {
          return;
        }
        setDetections([]);
        setErrorMessage(err instanceof Error ? err.message : 'Failed to load Shield detections.');
      })
      .finally(() => {
        if (mountedRef.current && seq === detectionsSeqRef.current) {
          setIsLoadingDetections(false);
        }
      });
  }, [effectiveSelectedId, listVersion, memory]);

  const diff = useMemo(() => {
    if (!selectedItem) {
      return null;
    }
    return buildVaultDiff(selectedItem.rawText, selectedItem.sanitizedText, detections);
  }, [selectedItem, detections]);

  async function handleClearFlag(id: string) {
    if (!flagAckChecked || isClearingFlag) {
      return;
    }
    setErrorMessage(null);
    setActionNotice(null);
    setIsClearingFlag(true);
    try {
      await memory.clearInjectionFlag(id);
      if (!mountedRef.current) {
        return;
      }
      setReviewingFlagId(null);
      setFlagAckChecked(false);
      setActionNotice(
        'Cleared injection flag on ' + id + '. Memory is now eligible for Ask retrieval.'
      );
      await loadVault();
    } catch (err) {
      if (mountedRef.current) {
        setErrorMessage(err instanceof Error ? err.message : 'Failed to clear injection flag.');
      }
    } finally {
      if (mountedRef.current) {
        setIsClearingFlag(false);
      }
    }
  }

  async function handleRemove(id: string) {
    if (isRemoving) {
      return;
    }
    setErrorMessage(null);
    setActionNotice(null);
    setIsRemoving(true);
    try {
      await memory.remove(id);
      if (!mountedRef.current) {
        return;
      }
      if (selectedId === id) {
        setSelectedId(null);
      }
      setConfirmRemoveId(null);
      setActionNotice('Removed memory ' + id + '.');
      await loadVault();
    } catch (err) {
      if (mountedRef.current) {
        setErrorMessage(err instanceof Error ? err.message : 'Failed to remove memory.');
      }
    } finally {
      if (mountedRef.current) {
        setIsRemoving(false);
      }
    }
  }

  async function handleSyncInbox() {
    if (isSyncingInbox) {
      return;
    }
    setErrorMessage(null);
    setActionNotice(null);
    setIsSyncingInbox(true);
    try {
      const drained = await inbox.sync();
      if (!mountedRef.current) {
        return;
      }
      setActionNotice('Synced ' + drained.length + ' extension outbox item(s).');
      await loadVault();
    } catch (err) {
      if (mountedRef.current) {
        setErrorMessage(err instanceof Error ? err.message : 'Inbox drain failed.');
      }
    } finally {
      if (mountedRef.current) {
        setIsSyncingInbox(false);
      }
    }
  }

  function toggleDetectionHighlight(index: number) {
    setActiveDetectionIndex((prev) => (prev === index ? null : index));
  }

  function handleMarkKeyDown(e: KeyboardEvent<HTMLElement>, index: number) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      toggleDetectionHighlight(index);
    }
  }

  const filterTabs: { id: VaultFilter; label: string; count: number }[] = [
    { id: 'all', label: 'All', count: counts.all },
    { id: 'full', label: 'Full', count: counts.full },
    { id: 'rules_only', label: 'Rules only', count: counts.rulesOnly },
    { id: 'flagged', label: 'Flagged', count: counts.flagged },
  ];

  return (
    <div className="space-y-6">
      {inboxStatus?.installed && (
        <section
          aria-label="Extension inbox"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-900/70 p-4"
        >
          <div>
            <h3 className="text-sm font-semibold text-slate-100">Extension Inbox</h3>
            <p className="text-xs text-slate-400">
              Pending outbox items: <strong className="text-slate-200">{inboxStatus.pending}</strong>
            </p>
          </div>
          <button
            type="button"
            disabled={isSyncingInbox || inboxStatus.pending === 0}
            onClick={() => void handleSyncInbox()}
            className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
          >
            {isSyncingInbox ? 'Draining inbox...' : 'Drain inbox'}
          </button>
        </section>
      )}

      <section className="space-y-4 rounded-lg border border-slate-800 bg-slate-900/70 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-100">Memory Vault</h2>
            <p className="mt-1 text-xs text-slate-400">
              Inspect local raw text against Shield sanitized copies. Raw text and the entity
              registry never leave IndexedDB.
            </p>
          </div>
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('capture')}
              className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              New capture
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Vault filters">
            {filterTabs.map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={
                    active
                      ? 'rounded-md bg-sky-500/20 px-3 py-1.5 text-xs font-semibold text-sky-300 ring-1 ring-sky-500/50'
                      : 'rounded-md border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800'
                  }
                >
                  {tab.label} ({tab.count})
                </button>
              );
            })}
          </div>

          <input
            type="search"
            aria-label="Search Vault memories"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter by title, tag, type, or ID..."
            className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 sm:w-64"
          />
        </div>
      </section>

      {actionNotice && (
        <div
          role="status"
          className="rounded-lg border border-emerald-500/40 bg-emerald-950/30 px-4 py-3 text-xs text-emerald-200"
        >
          {actionNotice}
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="rounded-lg border border-rose-500/40 bg-rose-950/30 px-4 py-3 text-xs text-rose-200"
        >
          {errorMessage}
        </div>
      )}

      {isLoadingList ? (
        <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-8 text-center text-xs text-slate-400">
          Loading local memories...
        </div>
      ) : items.length === 0 ? (
        <div className="space-y-3 rounded-lg border border-slate-800 bg-slate-900/60 p-8 text-center text-xs">
          <p className="text-sm font-medium text-slate-200">No memories stored yet</p>
          <p className="text-slate-400">
            Capture notes, code, files, or links locally to inspect Shield redactions here.
          </p>
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('capture')}
              className="rounded-md bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400"
            >
              Open Capture
            </button>
          )}
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="space-y-3 rounded-lg border border-slate-800 bg-slate-900/60 p-8 text-center text-xs">
          <p className="text-sm font-medium text-slate-200">No matching memories</p>
          <p className="text-slate-400">
            Try clearing the filter tab or search query to inspect stored memories.
          </p>
          <button
            type="button"
            onClick={() => {
              setFilter('all');
              setSearchQuery('');
            }}
            className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
          >
            Reset filters
          </button>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          <aside className="lg:col-span-4">
            <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-3">
              <div className="mb-2 flex items-center justify-between px-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                <span>Memories ({filteredItems.length})</span>
                <span>Newest first</span>
              </div>
              <ul aria-label="Stored memories" className="max-h-[42rem] space-y-2 overflow-y-auto pr-1">
                {filteredItems.map((item) => {
                  const isSelected = item.id === effectiveSelectedId;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        aria-current={isSelected ? 'true' : undefined}
                        onClick={() => {
                          setSelectedId(item.id);
                          setActionNotice(null);
                        }}
                        className={
                          isSelected
                            ? 'w-full rounded-md border border-sky-500/60 bg-sky-950/25 p-3 text-left transition-colors'
                            : 'w-full rounded-md border border-slate-800 bg-slate-950/70 p-3 text-left transition-colors hover:border-slate-700 hover:bg-slate-900'
                        }
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="truncate text-xs font-semibold text-slate-100">
                            {item.title}
                          </span>
                          <span
                            className={
                              item.protection === 'full'
                                ? 'shrink-0 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-300'
                                : 'shrink-0 rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-300'
                            }
                          >
                            {item.protection}
                          </span>
                        </div>

                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-slate-400">
                          <span>{item.type}</span>
                          <span>|</span>
                          <span>{item.provenance.channel}</span>
                          {item.injectionFlag && (
                            <span className="rounded-full border border-rose-500/40 bg-rose-500/15 px-1.5 py-0.5 text-rose-300">
                              injectionFlag
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-[10px] text-slate-500">
                          {formatTimestamp(item.createdAt)}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </aside>

          {selectedItem && diff && (
            <section
              aria-label="Selected memory inspector"
              className="space-y-4 lg:col-span-8"
            >
              <div className="space-y-3 rounded-lg border border-slate-800 bg-slate-900/70 p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <h3 className="text-base font-semibold text-slate-100">
                      {selectedItem.title}
                    </h3>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] text-slate-400">
                      <span>{selectedItem.id}</span>
                      <span>|</span>
                      <span>{selectedItem.type}</span>
                      <span>|</span>
                      <span>channel: {selectedItem.provenance.channel}</span>
                      <span>|</span>
                      <span>{formatTimestamp(selectedItem.provenance.capturedAt)}</span>
                    </div>
                    {selectedItem.provenance.siteUrl && (
                      <div className="truncate font-mono text-[11px] text-slate-400">
                        source: {selectedItem.provenance.siteUrl}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className={
                        selectedItem.protection === 'full'
                          ? 'rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 font-medium text-emerald-300'
                          : 'rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 font-medium text-amber-300'
                      }
                    >
                      {selectedItem.protection === 'full'
                        ? 'Full protection (full)'
                        : 'Rules only (rules_only)'}
                    </span>

                    {selectedItem.injectionFlag && (
                      <span className="rounded-full border border-rose-500/40 bg-rose-500/15 px-2.5 py-0.5 font-medium text-rose-300">
                        injectionFlag
                      </span>
                    )}

                    {confirmRemoveId === selectedItem.id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isRemoving}
                          onClick={() => void handleRemove(selectedItem.id)}
                          className="rounded border border-rose-500/70 bg-rose-600/80 px-2.5 py-1 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                        >
                          {isRemoving ? 'Removing...' : 'Confirm remove'}
                        </button>
                        <button
                          type="button"
                          disabled={isRemoving}
                          onClick={() => setConfirmRemoveId(null)}
                          className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-700"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmRemoveId(selectedItem.id)}
                        className="rounded border border-rose-700/60 bg-rose-950/50 px-2.5 py-1 text-xs text-rose-300 hover:bg-rose-900/50"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>

                {(selectedItem.summary || selectedItem.tags.length > 0) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs text-slate-300">
                    <span>{selectedItem.summary}</span>
                    {selectedItem.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {selectedItem.tags.map((tag) => (
                          <span
                            key={tag}
                            className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-slate-300"
                          >
                            #{tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {selectedItem.protection === 'rules_only' && (
                  <div className="rounded border border-amber-500/40 bg-amber-950/30 p-3 text-xs text-amber-200">
                    Captured in <strong>rules_only</strong> mode. Local rules scanned secrets,
                    contact details, IDs, and addresses, while the on-device Gemini Nano entity pass
                    did not run.
                  </div>
                )}

                {selectedItem.injectionFlag && (
                  <div className="space-y-3 rounded border border-rose-500/40 bg-rose-950/30 p-4 text-xs text-rose-100">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-rose-200">
                          Prompt injection warning (excluded from Ask retrieval)
                        </div>
                        <p className="mt-0.5 text-rose-200/90">
                          This memory contains an instruction-override phrase and is excluded from
                          Ask until you review the raw content and clear the flag (D12).
                        </p>
                      </div>
                      {reviewingFlagId !== selectedItem.id && (
                        <button
                          type="button"
                          onClick={() => {
                            setReviewingFlagId(selectedItem.id);
                            setFlagAckChecked(false);
                          }}
                          className="rounded-md border border-emerald-500/50 bg-emerald-950/60 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-900/60"
                        >
                          Review and Clear Flag
                        </button>
                      )}
                    </div>

                    {reviewingFlagId === selectedItem.id && (
                      <div className="space-y-3 rounded border border-rose-500/40 bg-slate-950/80 p-3 text-xs">
                        <div className="font-medium text-slate-200">
                          Review details: channel{' '}
                          <span className="font-mono">{selectedItem.provenance.channel}</span>
                          {selectedItem.provenance.siteUrl
                            ? ' (' + selectedItem.provenance.siteUrl + ')'
                            : ''}
                          . Inspect the Raw Text pane below for instruction-override phrases before
                          clearing.
                        </div>
                        <label className="flex items-start gap-2 text-slate-200">
                          <input
                            type="checkbox"
                            checked={flagAckChecked}
                            onChange={(e) => setFlagAckChecked(e.target.checked)}
                            className="mt-0.5"
                          />
                          <span>
                            I have reviewed this memory and want to include it in Ask retrieval.
                          </span>
                        </label>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={!flagAckChecked || isClearingFlag}
                            onClick={() => void handleClearFlag(selectedItem.id)}
                            className="rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            {isClearingFlag ? 'Clearing flag...' : 'Clear flag'}
                          </button>
                          <button
                            type="button"
                            disabled={isClearingFlag}
                            onClick={() => {
                              setReviewingFlagId(null);
                              setFlagAckChecked(false);
                            }}
                            className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="space-y-4 rounded-lg border border-slate-800 bg-slate-900/70 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="text-sm font-semibold text-slate-100">
                      Raw vs Sanitized Diff
                    </h4>
                    <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-slate-200">
                      {diff.detections.length} redaction{diff.detections.length === 1 ? '' : 's'}
                    </span>
                    {diff.detections.length > 0 && (
                      <span className="font-mono text-[11px] text-slate-400">
                        {diff.hardCount} hard, {diff.softCount} soft | {diff.rulesCount} rules,{' '}
                        {diff.nanoCount} nano
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="inline-flex items-center gap-1 text-rose-300">
                      <span className="h-2 w-2 rounded-sm bg-rose-500/60 ring-1 ring-rose-400" />
                      Hard tier
                    </span>
                    <span className="inline-flex items-center gap-1 text-purple-300">
                      <span className="h-2 w-2 rounded-sm bg-purple-500/60 ring-1 ring-purple-400" />
                      Soft tier
                    </span>
                    <span className="inline-flex items-center gap-1 text-emerald-300">
                      <span className="h-2 w-2 rounded-sm bg-emerald-500/50 ring-1 ring-emerald-400" />
                      Placeholder
                    </span>
                    {diff.detections.length > 0 && (
                      <span
                        className={
                          diff.exactAlignment
                            ? 'rounded bg-emerald-500/15 px-2 py-0.5 text-emerald-300'
                            : 'rounded bg-amber-500/15 px-2 py-0.5 text-amber-300'
                        }
                      >
                        {diff.exactAlignment
                          ? 'UTF-16 offsets aligned'
                          : 'Fallback placeholder alignment'}
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid gap-3 md:grid-cols-2">
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                      Raw Text (local only)
                    </div>
                    <pre
                      aria-label="Raw text with Shield offset highlights"
                      className="max-h-72 overflow-auto whitespace-pre-wrap rounded border border-slate-800 bg-slate-950 p-3 font-mono text-xs text-slate-200"
                    >
                      {diff.rawSegments.length === 0
                        ? '(empty)'
                        : diff.rawSegments.map((segment, idx) => {
                            if (!segment.detection || segment.detectionIndex === null) {
                              return <span key={idx}>{segment.text}</span>;
                            }
                            const d = segment.detection;
                            const detIndex = segment.detectionIndex;
                            const isActive = activeDetectionIndex === detIndex;
                            const baseClass =
                              d.tier === 'hard'
                                ? 'cursor-pointer rounded bg-rose-500/30 px-0.5 text-rose-100 ring-1 ring-rose-500/50'
                                : 'cursor-pointer rounded bg-purple-500/30 px-0.5 text-purple-100 ring-1 ring-purple-500/50';
                            return (
                              <mark
                                key={idx}
                                role="button"
                                tabIndex={0}
                                aria-pressed={isActive}
                                title={
                                  d.placeholder +
                                  ' (' +
                                  d.category +
                                  ', ' +
                                  d.tier +
                                  ', ' +
                                  d.source +
                                  ', [' +
                                  d.start +
                                  '..' +
                                  d.end +
                                  '])'
                                }
                                onClick={() => toggleDetectionHighlight(detIndex)}
                                onKeyDown={(e) => handleMarkKeyDown(e, detIndex)}
                                className={
                                  isActive
                                    ? baseClass + ' ring-2 ring-sky-400 ring-offset-1 ring-offset-slate-950'
                                    : baseClass
                                }
                              >
                                {segment.text}
                              </mark>
                            );
                          })}
                    </pre>
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                      Sanitized Copy (cloud-eligible)
                    </div>
                    <pre
                      aria-label="Sanitized copy with placeholder highlights"
                      className="max-h-72 overflow-auto whitespace-pre-wrap rounded border border-slate-800 bg-slate-950 p-3 font-mono text-xs text-slate-200"
                    >
                      {diff.sanitizedSegments.length === 0
                        ? '(empty)'
                        : diff.sanitizedSegments.map((segment, idx) => {
                            if (!segment.detection || segment.detectionIndex === null) {
                              return <span key={idx}>{segment.text}</span>;
                            }
                            const d = segment.detection;
                            const detIndex = segment.detectionIndex;
                            const isActive = activeDetectionIndex === detIndex;
                            const baseClass =
                              'cursor-pointer rounded bg-emerald-500/25 px-0.5 text-emerald-200 ring-1 ring-emerald-500/50';
                            return (
                              <mark
                                key={idx}
                                role="button"
                                tabIndex={0}
                                aria-pressed={isActive}
                                title={
                                  d.placeholder +
                                  ' replacing [' +
                                  d.start +
                                  '..' +
                                  d.end +
                                  '] (' +
                                  d.category +
                                  ', ' +
                                  d.tier +
                                  ', ' +
                                  d.source +
                                  ')'
                                }
                                onClick={() => toggleDetectionHighlight(detIndex)}
                                onKeyDown={(e) => handleMarkKeyDown(e, detIndex)}
                                className={
                                  isActive
                                    ? baseClass + ' ring-2 ring-sky-400 ring-offset-1 ring-offset-slate-950'
                                    : baseClass
                                }
                              >
                                {segment.text}
                              </mark>
                            );
                          })}
                    </pre>
                  </div>
                </div>

                <div className="border-t border-slate-800 pt-3">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-300">
                    <span>Shield Detections ({diff.detections.length})</span>
                    {activeDetectionIndex !== null && (
                      <button
                        type="button"
                        onClick={() => setActiveDetectionIndex(null)}
                        className="text-[11px] font-normal text-sky-300 hover:underline"
                      >
                        Clear highlight
                      </button>
                    )}
                  </div>

                  {isLoadingDetections ? (
                    <p className="mt-2 text-xs text-slate-400">Loading detections...</p>
                  ) : diff.detections.length === 0 ? (
                    <p className="mt-2 text-xs text-slate-500">
                      No entities detected in this memory.
                    </p>
                  ) : (
                    <ul className="mt-2 space-y-1.5">
                      {diff.detections.map((d, idx) => {
                        const isActive = activeDetectionIndex === idx;
                        return (
                          <li key={idx}>
                            <button
                              type="button"
                              aria-pressed={isActive}
                              onClick={() => toggleDetectionHighlight(idx)}
                              className={
                                isActive
                                  ? 'flex w-full flex-wrap items-center gap-2 rounded border border-sky-500/60 bg-sky-950/30 px-3 py-1.5 text-left font-mono text-xs'
                                  : 'flex w-full flex-wrap items-center gap-2 rounded border border-slate-800 bg-slate-950 px-3 py-1.5 text-left font-mono text-xs hover:border-slate-700'
                              }
                            >
                              <span className="text-slate-500">#{idx + 1}</span>
                              <span className="text-sky-300">{d.placeholder}</span>
                              <span className="text-slate-400">
                                [{d.start}..{d.end}]
                              </span>
                              <span className="text-slate-200">
                                &quot;{selectedItem.rawText.slice(d.start, d.end)}&quot;
                              </span>
                              <span className="text-slate-400">{d.category}</span>
                              <span
                                className={
                                  d.tier === 'hard'
                                    ? 'rounded bg-rose-500/20 px-1.5 py-0.5 text-rose-300'
                                    : 'rounded bg-purple-500/20 px-1.5 py-0.5 text-purple-300'
                                }
                              >
                                {d.tier}
                              </span>
                              <span className="text-slate-400">via {d.source}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
