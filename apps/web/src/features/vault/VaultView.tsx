import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MemoryItem } from '@hybrid/contracts';
import type { OnDeviceAIState } from '../../app/onDeviceAI';
import type { AppRoute } from '../../app/router';
import { useServices } from '../../app/services';
import {
  Button,
  Card,
  Chip,
  Details,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  ShieldIcon,
  formatSourceTypeLabel,
  staggerStyle,
} from '../../components/ui';
import { VaultDetailPanel } from './VaultDetailPanel';
import {
  countVaultCategories,
  filterMemories,
  formatRegenerateConfirmCopy,
  formatRegenerateResultCopy,
  getRegenerateSummariesState,
  hasRegenerateSummaries,
  type MemoryServiceWithRegenerate,
  type VaultFilter,
} from './vaultDiff';

interface VaultViewProps {
  refreshKey: number;
  initialSelectedId?: string | null;
  onConsumeInitialSelection?: () => void;
  onDeviceAI?: OnDeviceAIState;
  onNavigate?: (route: AppRoute) => void;
  selectedIds?: string[];
  onToggleSelect?: (memoryId: string) => void;
}

function formatTimestamp(ms: number): string {
  return new Date(ms).toLocaleString();
}

export function VaultView({
  refreshKey,
  initialSelectedId,
  onConsumeInitialSelection,
  onDeviceAI,
  onNavigate,
  selectedIds,
  onToggleSelect,
}: VaultViewProps) {
  const { memory } = useServices();

  const [items, setItems] = useState<MemoryItem[]>([]);
  const [isLoadingList, setIsLoadingList] = useState(true);

  const [filter, setFilter] = useState<VaultFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [confirmRegenerate, setConfirmRegenerate] = useState(false);
  const [isRegenerating, setIsRegenerating] = useState(false);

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

  const loadVault = useCallback(async () => {
    const seq = ++listSeqRef.current;
    try {
      const list = await memory.list();
      if (!mountedRef.current || seq !== listSeqRef.current) {
        return;
      }
      setItems(list);
      setErrorMessage(null);
    } catch (err) {
      if (!mountedRef.current || seq !== listSeqRef.current) {
        return;
      }
      setErrorMessage(err instanceof Error ? err.message : 'Failed to load saved memories.');
    } finally {
      if (mountedRef.current && seq === listSeqRef.current) {
        setIsLoadingList(false);
      }
    }
  }, [memory]);

  useEffect(() => {
    void loadVault();
    return memory.subscribe(() => {
      void loadVault();
    });
  }, [loadVault, memory, refreshKey]);

  useEffect(() => {
    if (isLoadingList || !initialSelectedId) {
      return;
    }
    if (items.some((item) => item.id === initialSelectedId)) {
      setFilter('all');
      setSearchQuery('');
      setSelectedId(initialSelectedId);
    }
    onConsumeInitialSelection?.();
  }, [initialSelectedId, isLoadingList, items, onConsumeInitialSelection]);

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

  const selectedSet = useMemo(() => new Set(selectedIds ?? []), [selectedIds]);

  const hasRegenerateMethod = hasRegenerateSummaries(memory);
  const regenState = getRegenerateSummariesState({
    hasMethod: hasRegenerateMethod,
    nanoStatus: onDeviceAI?.status ?? null,
    memoryCount: items.length,
    isLoading: isLoadingList,
    isRegenerating,
  });

  useEffect(() => {
    if (!regenState.enabled && !isRegenerating) {
      setConfirmRegenerate(false);
    }
  }, [regenState.enabled, isRegenerating]);

  async function handleRegenerateSummaries() {
    const regenerate = (memory as MemoryServiceWithRegenerate).regenerateSummaries;
    if (typeof regenerate !== 'function' || !regenState.enabled || isRegenerating) {
      return;
    }
    setErrorMessage(null);
    setActionNotice(null);
    setConfirmRegenerate(false);
    setIsRegenerating(true);
    try {
      const updatedCount = await regenerate();
      if (!mountedRef.current) {
        return;
      }
      await loadVault();
      if (!mountedRef.current) {
        return;
      }
      setActionNotice(formatRegenerateResultCopy(updatedCount));
    } catch (err) {
      if (mountedRef.current) {
        setErrorMessage(err instanceof Error ? err.message : 'Failed to regenerate summaries.');
      }
    } finally {
      if (mountedRef.current) {
        setIsRegenerating(false);
      }
    }
  }

  const filterTabs: { id: VaultFilter; label: string; count: number }[] = [
    { id: 'all', label: 'All', count: counts.all },
    { id: 'full', label: 'Full privacy', count: counts.full },
    { id: 'rules_only', label: 'Basic privacy', count: counts.rulesOnly },
    { id: 'flagged', label: 'Flagged', count: counts.flagged },
  ];

  return (
    <div className="space-y-5">
      <Card as="section" variant="elevated" padding="md" className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-serif-display text-lg font-semibold text-[var(--color-text)]">
              Saved memories
            </h3>
            <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
              Browse notes stored on this device, review possible private info, or inspect what was
              hidden.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {regenState.visible && (
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<RefreshIcon size={14} />}
                disabled={!regenState.enabled}
                aria-describedby={regenState.disabledReason ? 'vault-regen-reason' : undefined}
                onClick={() => setConfirmRegenerate((prev) => !prev)}
              >
                {isRegenerating ? 'Regenerating...' : 'Regenerate summaries'}
              </Button>
            )}
            {onNavigate && (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<PlusIcon size={14} />}
                onClick={() => onNavigate('capture')}
              >
                New capture
              </Button>
            )}
          </div>
        </div>

        {regenState.visible && regenState.disabledReason && !isRegenerating && (
          <div
            id="vault-regen-reason"
            className="flex flex-wrap items-center gap-2 text-xs text-[var(--color-text-muted)]"
          >
            <span>{regenState.disabledReason}</span>
            {onDeviceAI?.status === 'needs_download' && (
              <Button
                variant="primary"
                size="sm"
                disabled={onDeviceAI.isEnabling}
                onClick={() => void onDeviceAI.enableLocal()}
              >
                Enable private AI
              </Button>
            )}
          </div>
        )}

        {regenState.visible && confirmRegenerate && !isRegenerating && (
          <div
            role="group"
            aria-label="Confirm regenerate summaries"
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setConfirmRegenerate(false);
              }
            }}
            className="animate-clip-reveal flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--color-border-accent)] bg-[var(--color-accent-tint)] px-3.5 py-2.5 text-xs text-[var(--color-text)]"
          >
            <span>{formatRegenerateConfirmCopy(items.length)}</span>
            <div className="flex shrink-0 gap-2">
              <Button
                variant="primary"
                size="sm"
                onClick={() => void handleRegenerateSummaries()}
              >
                Confirm regenerate
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setConfirmRegenerate(false)}>
                Cancel
              </Button>
            </div>
          </div>
        )}

        {isRegenerating && (
          <div
            role="status"
            aria-live="polite"
            className="tabular-nums rounded-[var(--radius-md)] border border-[var(--color-border-accent)] bg-[var(--color-accent-tint)] px-3.5 py-2.5 text-xs text-[var(--color-text)]"
          >
            Updating tags and summaries for {items.length}{' '}
            {items.length === 1 ? 'memory' : 'memories'} on your device... Titles are kept.
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-border)] pt-3">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Vault filters">
            {filterTabs.map((tab) => (
              <Chip
                key={tab.id}
                tone="neutral"
                size="md"
                selected={filter === tab.id}
                onClick={() => setFilter(tab.id)}
                className="tabular-nums"
              >
                {tab.label} ({tab.count})
              </Chip>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <SearchIcon
              size={15}
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--color-text-muted)]"
            />
            <input
              type="search"
              aria-label="Search Vault memories"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by title, tag, or type..."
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
            <span className="font-medium">Could not load saved memories.</span>
            <div className="flex shrink-0 gap-2">
              <Button variant="secondary" size="sm" onClick={() => void loadVault()}>
                Retry
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setErrorMessage(null)}>
                Dismiss
              </Button>
            </div>
          </div>
          <Details summary="Details" className="bg-[var(--color-bg)]">
            <p className="font-mono text-[11px] break-all text-[var(--color-text)]">
              {errorMessage}
            </p>
          </Details>
        </div>
      )}

      {isLoadingList ? (
        <Card variant="default" padding="lg" role="status" className="text-center text-xs text-[var(--color-text-muted)]">
          Loading saved memories...
        </Card>
      ) : items.length === 0 ? (
        <Card variant="default" padding="lg" className="space-y-3 text-center">
          <p className="font-serif-display text-base font-semibold text-[var(--color-text)]">
            No memories stored yet
          </p>
          <p className="mx-auto max-w-xl text-xs text-[var(--color-text-muted)]">
            Save a note, code snippet, PDF, text file, or link first. Each item is scrubbed on
            your device so you can inspect what was hidden and review possible private info here.
          </p>
          {onNavigate && (
            <div className="pt-1">
              <Button variant="primary" size="md" onClick={() => onNavigate('capture')}>
                Capture your first memory
              </Button>
            </div>
          )}
        </Card>
      ) : filteredItems.length === 0 ? (
        <Card variant="default" padding="lg" className="space-y-3 text-center">
          <p className="font-serif-display text-base font-semibold text-[var(--color-text)]">
            No matching memories
          </p>
          <p className="text-xs text-[var(--color-text-muted)]">
            Try clearing the filter tab or search query to inspect stored memories.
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
        <div className="grid gap-5 lg:grid-cols-12">
          <aside className="lg:col-span-5">
            <Card variant="default" padding="sm">
              <div className="mb-2.5 flex items-center justify-between px-1 text-[11px] font-semibold tracking-wide text-[var(--color-text-muted)] uppercase">
                <span className="tabular-nums">Memories ({filteredItems.length})</span>
                <span>Newest first</span>
              </div>
              <ul aria-label="Stored memories" className="max-h-[42rem] space-y-2 overflow-y-auto pr-1">
                {filteredItems.map((item, index) => {
                  const isSelected = item.id === effectiveSelectedId;
                  const isChecked = selectedSet.has(item.id);
                  return (
                    <li
                      key={item.id}
                      className="stagger-row flex items-stretch gap-2"
                      style={staggerStyle(index, 'row')}
                    >
                      {onToggleSelect && (
                        <label
                          className="flex shrink-0 cursor-pointer items-center px-1"
                          aria-label={`Select ${item.title} for synthesis`}
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => onToggleSelect(item.id)}
                            className="h-4 w-4 accent-[var(--color-primary-strong)]"
                          />
                        </label>
                      )}
                      <button
                        type="button"
                        aria-current={isSelected ? 'true' : undefined}
                        onClick={() => {
                          setSelectedId(item.id);
                          setActionNotice(null);
                        }}
                        className={[
                          'focus-ring pressable min-w-0 flex-1 cursor-pointer rounded-[var(--radius-md)] border p-3 text-left',
                          isSelected
                            ? 'border-[var(--color-border-accent)] bg-[var(--color-surface-elevated)] shadow-[var(--shadow-card)]'
                            : 'border-[var(--color-border)] bg-[var(--color-bg)] hover:bg-[var(--color-surface-elevated)]',
                        ].join(' ')}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="truncate text-xs font-semibold text-[var(--color-text)]">
                            {item.title}
                          </span>
                          <Chip
                            tone={item.protection === 'full' ? 'success' : 'warning'}
                            size="sm"
                            icon={
                              item.protection === 'full' ? (
                                <ShieldCheckIcon size={11} />
                              ) : (
                                <ShieldIcon size={11} />
                              )
                            }
                          >
                            {item.protection === 'full' ? 'Full' : 'Basic'}
                          </Chip>
                        </div>

                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--color-text-muted)]">
                          <span>{formatSourceTypeLabel(item.type)}</span>
                          <span>·</span>
                          <span>{formatTimestamp(item.createdAt)}</span>
                          {item.injectionFlag && (
                            <Chip tone="danger" size="sm" icon={<ShieldAlertIcon size={11} />}>
                              Flagged
                            </Chip>
                          )}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </Card>
          </aside>

          {effectiveSelectedId && (
            <div className="lg:col-span-7">
              <VaultDetailPanel
                memoryId={effectiveSelectedId}
                refreshKey={refreshKey}
                onDeleted={(deletedId) => {
                  if (selectedId === deletedId) {
                    setSelectedId(null);
                  }
                  void loadVault();
                }}
                onActionNotice={setActionNotice}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
