import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { InboxStatus, MemoryItem } from '@hybrid/contracts';
import { EXTENSION_WRITE_ONLY_CLAIM } from '../../app/branding';
import type { AppRoute } from '../../app/router';
import { useServices } from '../../app/services';
import {
  Button,
  Card,
  Chip,
  Details,
  RefreshIcon,
  SearchIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  ShieldIcon,
  staggerStyle,
} from '../../components/ui';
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
            ? 'Saved 1 item from the extension outbox after the local privacy check.'
            : 'Saved ' + drained.length + ' items from the extension outbox after the local privacy check.'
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
    { id: 'rules_only', label: 'Basic privacy', count: counts.rulesOnly },
    { id: 'flagged', label: 'Flagged', count: counts.flagged },
  ];

  return (
    <div className="h-full overflow-y-auto pr-1">
      <div className="mx-auto w-full max-w-5xl space-y-5 pb-4">
      <Card variant="elevated" padding="md" as="section" className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-serif-display text-2xl font-semibold tracking-tight text-[var(--color-text)]">
              Extension Inbox
            </h2>
            <p className="text-xs font-medium text-[var(--color-text)]">
              {EXTENSION_WRITE_ONLY_CLAIM}
            </p>
            <p className="text-xs text-[var(--color-text-muted)]">
              Waiting captures stay in Chrome until they pass your local privacy check and save to
              this browser.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Chip tone={inboxStatus.pending > 0 ? 'accent' : 'neutral'} size="md" className="tabular-nums">
              {formatPendingBadge(inboxStatus.pending)}
            </Chip>
            <Chip tone="neutral" size="md" className="tabular-nums">
              {counts.all} stored
            </Chip>
            {counts.flagged > 0 && (
              <Chip tone="danger" size="md" icon={<ShieldAlertIcon size={13} />} className="tabular-nums">
                {counts.flagged} flagged
              </Chip>
            )}
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<RefreshIcon size={14} />}
              disabled={isRefreshing || isSyncing}
              onClick={() => void handleRefresh()}
            >
              {isRefreshing ? 'Refreshing...' : 'Refresh'}
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={isSyncing || inboxStatus.pending === 0}
              onClick={() => void handleSync()}
            >
              {isSyncing ? 'Saving...' : 'Import waiting items'}
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-border)] pt-3">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Inbox filters">
            {filterTabs.map((tab) => {
              const active = filter === tab.id;
              return (
                <Chip
                  key={tab.id}
                  tone="neutral"
                  size="md"
                  selected={active}
                  onClick={() => setFilter(tab.id)}
                  className="tabular-nums"
                >
                  {tab.label} ({tab.count})
                </Chip>
              );
            })}
          </div>

          <div className="relative w-full sm:w-64">
            <SearchIcon
              size={15}
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--color-text-muted)]"
            />
            <input
              type="search"
              aria-label="Search extension inbox"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by site, title, or tag..."
              className="focus-ring w-full rounded-[var(--radius-md)] border border-[var(--color-border-strong)] bg-[var(--color-bg)] py-1.5 pr-3 pl-8 text-xs text-[var(--color-text)] placeholder:text-[var(--color-text-muted)]"
            />
          </div>
        </div>
      </Card>

      {actionNotice && (
        <div
          role="status"
          className="animate-enter animate-success-pulse rounded-[var(--radius-md)] border border-[var(--color-success-border)] bg-[var(--color-success-bg)] px-4 py-3 text-xs font-medium text-[var(--color-success)]"
        >
          {actionNotice}
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="space-y-2 rounded-[var(--radius-md)] border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] px-4 py-3 text-xs text-[var(--color-danger)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium">Could not update extension inbox.</span>
            <Button variant="ghost" size="sm" onClick={() => setErrorMessage(null)}>
              Dismiss
            </Button>
          </div>
          <Details summary="Details" className="bg-[var(--color-bg)]">
            <p className="font-mono text-[11px] break-all text-[var(--color-text)]">
              {errorMessage}
            </p>
          </Details>
        </div>
      )}

      {isLoadingList ? (
        <Card variant="default" padding="lg" className="text-center text-xs text-[var(--color-text-muted)]">
          Loading extension captures...
        </Card>
      ) : items.length === 0 ? (
        <Card variant="default" padding="lg" className="space-y-3 text-center">
          {inboxStatus.pending > 0 ? (
            <>
              <p className="font-serif-display text-base font-semibold text-[var(--color-text)]">
                Outbox has {formatPendingBadge(inboxStatus.pending)} waiting
              </p>
              <p className="text-xs text-[var(--color-text-muted)]">
                Import waiting captures to run the local privacy check and store them on your device.
              </p>
              <div className="pt-1">
                <Button
                  variant="primary"
                  size="md"
                  disabled={isSyncing}
                  onClick={() => void handleSync()}
                >
                  {isSyncing ? 'Saving...' : 'Import waiting items'}
                </Button>
              </div>
            </>
          ) : (
            <>
              <p className="font-serif-display text-base font-semibold text-[var(--color-text)]">
                No extension captures stored yet
              </p>
              <p className="text-xs text-[var(--color-text-muted)]">
                Use &quot;Remember this&quot; on selected text or &quot;Save this page&quot; in the
                Chrome extension to send captures here.
              </p>
              {onNavigate && (
                <div className="flex flex-wrap justify-center gap-2 pt-1">
                  <Button variant="secondary" size="sm" onClick={() => onNavigate('capture')}>
                    Add a memory
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => onNavigate('brain')}>
                    Open Brain
                  </Button>
                </div>
              )}
            </>
          )}
        </Card>
      ) : filteredItems.length === 0 ? (
        <Card variant="default" padding="lg" className="space-y-3 text-center">
          <p className="font-serif-display text-base font-semibold text-[var(--color-text)]">
            No matching extension captures
          </p>
          <p className="text-xs text-[var(--color-text-muted)]">
            Clear the filter tab or search query to inspect stored extension captures.
          </p>
          <div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setFilter('all');
                setSearchQuery('');
              }}
            >
              Reset filters
            </Button>
          </div>
        </Card>
      ) : (
        <ul aria-label="Extension inbox captures" className="space-y-3">
          {filteredItems.map((item, index) => {
            const origin = formatSiteOrigin(item.provenance.siteUrl);
            const previewText = getInboxPreviewText(item);
            const isJustDrained = recentlySyncedSet.has(item.id);

            return (
              <Card
                key={item.id}
                as="li"
                variant="elevated"
                padding="md"
                style={staggerStyle(index, 'row')}
                className={[
                  'stagger-row space-y-3',
                  isJustDrained ? 'animate-success-pulse' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-[var(--color-text)]">
                        {item.title}
                      </h3>
                      {isJustDrained && (
                        <Chip tone="accent" size="sm">
                          Just saved
                        </Chip>
                      )}
                      <Chip tone="neutral" size="sm">
                        {formatInboxTypeLabel(item.type)}
                      </Chip>
                      <Chip
                        tone={item.protection === 'full' ? 'success' : 'warning'}
                        size="sm"
                        icon={
                          item.protection === 'full' ? (
                            <ShieldCheckIcon size={12} />
                          ) : (
                            <ShieldIcon size={12} />
                          )
                        }
                      >
                        {item.protection === 'full' ? 'Full privacy' : 'Basic privacy'}
                      </Chip>
                      {item.injectionFlag && (
                        <Chip tone="danger" size="sm" icon={<ShieldAlertIcon size={12} />}>
                          Flagged
                        </Chip>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--color-text-muted)]">
                      <span className="font-medium text-[var(--color-text)]">{origin.host}</span>
                      <span>Saved {formatTimestamp(item.provenance.capturedAt)}</span>
                    </div>
                  </div>

                  <Button
                    variant={item.injectionFlag ? 'danger' : 'secondary'}
                    size="sm"
                    onClick={() => onInspectMemory(item.id)}
                  >
                    {item.injectionFlag ? 'Review & clear flag' : 'Inspect in Brain'}
                  </Button>
                </div>

                {previewText && (
                  <p className="text-xs leading-relaxed text-[var(--color-text-muted)]">
                    {previewText}
                  </p>
                )}

                {item.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {item.tags.map((tag) => (
                      <Chip key={tag} tone="neutral" size="sm">
                        #{tag}
                      </Chip>
                    ))}
                  </div>
                )}

                {item.injectionFlag && (
                  <div className="rounded-[var(--radius-sm)] border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] px-3 py-2 text-xs text-[var(--color-danger)]">
                    Flagged for suspicious instructions. Excluded from answers until reviewed and
                    cleared in Brain.
                  </div>
                )}

                <Details summary="Details">
                  <div className="space-y-1 font-mono text-[11px]">
                    <div>
                      channel: <span className="text-[var(--color-text)]">{item.provenance.channel}</span>{' '}
                      | protection:{' '}
                      <span className="text-[var(--color-text)]">{item.protection}</span>
                    </div>
                    <div className="truncate">
                      source: <span className="text-[var(--color-text)]">{origin.fullUrl || 'No page URL recorded'}</span>
                    </div>
                  </div>
                </Details>
              </Card>
            );
          })}
        </ul>
      )}
      </div>
    </div>
  );
}
