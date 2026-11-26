import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { InboxStatus, MemoryItem } from '@hybrid/contracts';
import type { AppRoute } from '../../app/router';
import { useServices } from '../../app/services';
import {
  countInboxCategories,
  filterInboxMemories,
  formatInboxTypeLabel,
  formatPendingBadge,
  formatSiteOrigin,
  getInboxPreviewText,
  normalizeInboxMemories,
  safeReadInboxStatus,
  type InboxFilter,
} from './inboxHelpers';

interface InboxViewProps {
  refreshKey: number;
  inboxStatus: InboxStatus;
  onStatusUpdated: (status: InboxStatus) => void;
  onInspectMemory: (memoryId: string) => void;
  onNavigate?: (route: AppRoute) => void;
}

function formatTimestamp(ms: number): string {
  return new Date(ms).toLocaleString();
}

export function InboxView({
  refreshKey,
  inboxStatus,
  onStatusUpdated,
  onInspectMemory,
  onNavigate,
}: InboxViewProps) {
  const { inbox, memory } = useServices();

  const [items, setItems] = useState<MemoryItem[]>([]);
  const [isLoadingList, setIsLoadingList] = useState(true);
  const [filter, setFilter] = useState<InboxFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [isSyncing, setIsSyncing] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [recentlySyncedIds, setRecentlySyncedIds] = useState<string[]>([]);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const listSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadInboxList = useCallback(async () => {
    const seq = ++listSeqRef.current;
    try {
      const list = await inbox.list();
      if (!mountedRef.current || seq !== listSeqRef.current) {
        return;
      }
      setItems(normalizeInboxMemories(list));
    } catch (err) {
      if (!mountedRef.current || seq !== listSeqRef.current) {
        return;
      }
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to load extension inbox captures.'
      );
    } finally {
      if (mountedRef.current && seq === listSeqRef.current) {
        setIsLoadingList(false);
      }
    }
  }, [inbox]);

  useEffect(() => {
    void loadInboxList();
    const onFocus = () => {
      void loadInboxList();
    };
    window.addEventListener('focus', onFocus);
    const unsubscribe = memory.subscribe(() => {
      void loadInboxList();
    });
    return () => {
      window.removeEventListener('focus', onFocus);
      unsubscribe();
    };
  }, [loadInboxList, memory, refreshKey]);

  async function handleRefresh() {
    if (isRefreshing) {
      return;
    }
    setErrorMessage(null);
    setActionNotice(null);
    setIsRefreshing(true);
    try {
      const nextStatus = await safeReadInboxStatus(inbox);
      if (!mountedRef.current) {
        return;
      }
      onStatusUpdated(nextStatus);
      if (nextStatus.installed) {
        await loadInboxList();
      }
    } catch (err) {
      if (mountedRef.current) {
        setErrorMessage(err instanceof Error ? err.message : 'Failed to refresh inbox status.');
      }
    } finally {
      if (mountedRef.current) {
        setIsRefreshing(false);
      }
    }
  }

  async function handleSync() {
    if (isSyncing || inboxStatus.pending === 0) {
      return;
    }
    setErrorMessage(null);
    setActionNotice(null);
    setIsSyncing(true);
    try {
      const drained = await inbox.sync();
      if (!mountedRef.current) {
        return;
      }
      if (drained.length > 0) {
        setRecentlySyncedIds((prev) => Array.from(new Set([...drained.map((d) => d.id), ...prev])));
        setActionNotice(
          drained.length === 1
            ? 'Drained 1 item from the extension outbox through the Shield.'
            : 'Drained ' + drained.length + ' items from the extension outbox through the Shield.'
        );
      } else {
        setActionNotice('Outbox was already empty.');
      }
      const nextStatus = await safeReadInboxStatus(inbox);
      if (!mountedRef.current) {
        return;
      }
      onStatusUpdated(nextStatus);
      await loadInboxList();
    } catch (err) {
      if (mountedRef.current) {
        setErrorMessage(err instanceof Error ? err.message : 'Inbox drain failed.');
      }
    } finally {
      if (mountedRef.current) {
        setIsSyncing(false);
      }
    }
  }

  const counts = useMemo(() => countInboxCategories(items), [items]);
  const filteredItems = useMemo(
    () => filterInboxMemories(items, filter, searchQuery),
    [items, filter, searchQuery]
  );
  const recentlySyncedSet = useMemo(() => new Set(recentlySyncedIds), [recentlySyncedIds]);

  const filterTabs: { id: InboxFilter; label: string; count: number }[] = [
    { id: 'all', label: 'All', count: counts.all },
    { id: 'selection', label: 'Selections', count: counts.selection },
    { id: 'web_page', label: 'Web pages', count: counts.webPage },
    { id: 'rules_only', label: 'Rules only', count: counts.rulesOnly },
    { id: 'flagged', label: 'Flagged', count: counts.flagged },
  ];

  return (
    <div className="space-y-6">
      <section className="space-y-4 rounded-lg border border-slate-800 bg-slate-900/70 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-100">Extension Inbox</h2>
            <p className="text-xs text-slate-300">
              The extension can write to your second brain but can never read it.
            </p>
            <p className="text-[11px] text-slate-400">
              Pending captures wait in Chrome session storage until drained locally through the
              Shield and committed to IndexedDB.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span
              className={
                inboxStatus.pending > 0
                  ? 'rounded-full border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 font-medium text-sky-300'
                  : 'rounded-full border border-slate-700 bg-slate-800 px-2.5 py-1 font-medium text-slate-300'
              }
            >
              {formatPendingBadge(inboxStatus.pending)}
            </span>
            <span className="rounded-full border border-slate-700 bg-slate-800 px-2.5 py-1 text-slate-300">
              {counts.all} stored
            </span>
            {counts.flagged > 0 && (
              <span className="rounded-full border border-rose-500/40 bg-rose-500/15 px-2.5 py-1 font-medium text-rose-300">
                {counts.flagged} flagged
              </span>
            )}
            <button
              type="button"
              disabled={isRefreshing || isSyncing}
              onClick={() => void handleRefresh()}
              className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
            >
              {isRefreshing ? 'Refreshing...' : 'Refresh'}
            </button>
            <button
              type="button"
              disabled={isSyncing || inboxStatus.pending === 0}
              onClick={() => void handleSync()}
              className="rounded-md bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {isSyncing ? 'Draining inbox...' : 'Drain inbox'}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Inbox filters">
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
            aria-label="Search extension inbox"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter by URL, title, tag, or ID..."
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
          Loading extension inbox captures...
        </div>
      ) : items.length === 0 ? (
        <div className="space-y-3 rounded-lg border border-slate-800 bg-slate-900/60 p-8 text-center text-xs">
          {inboxStatus.pending > 0 ? (
            <>
              <p className="text-sm font-medium text-slate-200">
                Outbox has {formatPendingBadge(inboxStatus.pending)} waiting
              </p>
              <p className="text-slate-400">
                Drain the extension outbox to run Shield ingestion locally and store captures with
                provenance.
              </p>
              <button
                type="button"
                disabled={isSyncing}
                onClick={() => void handleSync()}
                className="rounded-md bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-40"
              >
                {isSyncing ? 'Draining inbox...' : 'Drain inbox'}
              </button>
            </>
          ) : (
            <>
              <p className="text-sm font-medium text-slate-200">
                No extension captures stored yet
              </p>
              <p className="text-slate-400">
                Use &quot;Remember this&quot; on selected text or &quot;Save this page&quot; in the
                Chrome extension, then drain the outbox here.
              </p>
              {onNavigate && (
                <div className="flex flex-wrap justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onNavigate('capture')}
                    className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
                  >
                    Open Capture
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('vault')}
                    className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
                  >
                    Open Vault
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="space-y-3 rounded-lg border border-slate-800 bg-slate-900/60 p-8 text-center text-xs">
          <p className="text-sm font-medium text-slate-200">No matching extension captures</p>
          <p className="text-slate-400">
            Clear the filter tab or search query to inspect stored extension captures.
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
        <ul aria-label="Extension inbox captures" className="space-y-3">
          {filteredItems.map((item) => {
            const origin = formatSiteOrigin(item.provenance.siteUrl);
            const previewText = getInboxPreviewText(item);
            const isJustDrained = recentlySyncedSet.has(item.id);

            return (
              <li
                key={item.id}
                className="space-y-3 rounded-lg border border-slate-800 bg-slate-900/70 p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-slate-100">{item.title}</h3>
                      {isJustDrained && (
                        <span className="rounded-full border border-sky-500/40 bg-sky-500/15 px-2 py-0.5 text-[10px] font-medium text-sky-300">
                          Just drained
                        </span>
                      )}
                      <span className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 font-mono text-[10px] text-slate-300">
                        {formatInboxTypeLabel(item.type)}
                      </span>
                      <span
                        className={
                          item.protection === 'full'
                            ? 'rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-300'
                            : 'rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-300'
                        }
                      >
                        {item.protection === 'full'
                          ? 'Full protection (full)'
                          : 'Rules only (rules_only)'}
                      </span>
                      {item.injectionFlag && (
                        <span className="rounded-full border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[10px] font-medium text-rose-300">
                          injectionFlag
                        </span>
                      )}
                    </div>

                    <div className="text-[11px] text-slate-400">
                      Captured {formatTimestamp(item.provenance.capturedAt)}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onInspectMemory(item.id)}
                    className={
                      item.injectionFlag
                        ? 'rounded-md border border-rose-500/50 bg-rose-950/50 px-3 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-900/50'
                        : 'rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700'
                    }
                  >
                    {item.injectionFlag ? 'Review & clear flag in Vault' : 'Inspect in Vault'}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded border border-slate-800 bg-slate-950/70 px-3 py-2 text-[11px]">
                  <span className="font-mono text-slate-400">
                    channel: <strong className="text-slate-200">{item.provenance.channel}</strong>
                  </span>
                  <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-slate-200">
                    {origin.host}
                  </span>
                  <span className="min-w-0 truncate font-mono text-slate-400">
                    {origin.fullUrl || 'No page URL recorded'}
                  </span>
                </div>

                {previewText && <p className="text-xs text-slate-300">{previewText}</p>}

                {item.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {item.tags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] text-slate-300"
                      >
                        #{tag}
                      </span>
                    ))}
                  </div>
                )}

                {item.injectionFlag && (
                  <div className="rounded border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-xs text-rose-200">
                    Flagged for prompt injection. Excluded from Ask retrieval until reviewed and
                    cleared in Vault.
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
