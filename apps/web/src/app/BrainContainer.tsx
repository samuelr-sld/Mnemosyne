import { useEffect } from 'react';
import type { BrainContainerProps } from './containerSlots';
import {
  BrainIcon,
  Button,
  Card,
  Chip,
  DEFAULT_CONSTELLATION_LEGEND_GROUPS,
  Details,
  Legend,
  ListIcon,
  PanelRightIcon,
  SidePanel,
  SparklesIcon,
} from '../components/ui';

export function BrainContainer({
  onNavigate,
  viewMode,
  onViewModeChange,
  focusedMemoryId,
  onFocusMemory,
  selectedMemoryIds,
  initialIntent,
  onConsumeIntent,
  isOffline,
  constellationSlot,
  listSlot,
  detailPanelSlot,
  synthesizeBarSlot,
  toolbarSlot,
  legendSlot,
}: BrainContainerProps) {
  useEffect(() => {
    if (initialIntent === 'synthesize') {
      onConsumeIntent?.();
    }
  }, [initialIntent, onConsumeIntent]);

  const panelOpen = focusedMemoryId !== null;

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <h2 className="font-serif-display text-2xl font-semibold tracking-tight text-[var(--color-text)]">
              Brain
            </h2>
            <p className="text-xs text-[var(--color-text-muted)]">
              Explore connected memories, inspect privacy details, or synthesize selected notes.
            </p>
          </div>

          <div
            role="group"
            aria-label="Brain view mode"
            className="inline-flex rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] p-1"
          >
            <button
              type="button"
              aria-pressed={viewMode === 'constellation'}
              onClick={() => onViewModeChange('constellation')}
              className={[
                'focus-ring inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors',
                viewMode === 'constellation'
                  ? 'bg-[var(--color-primary-strong)] text-[var(--color-on-primary)]'
                  : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]',
              ].join(' ')}
            >
              <BrainIcon size={14} />
              <span>Map</span>
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'list'}
              onClick={() => onViewModeChange('list')}
              className={[
                'focus-ring inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors',
                viewMode === 'list'
                  ? 'bg-[var(--color-primary-strong)] text-[var(--color-on-primary)]'
                  : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]',
              ].join(' ')}
            >
              <ListIcon size={14} />
              <span>List</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {toolbarSlot}
          {selectedMemoryIds.length > 0 && (
            <Chip tone="accent" size="md">
              {selectedMemoryIds.length} selected
            </Chip>
          )}
          {isOffline && (
            <Chip tone="warning" size="sm">
              Offline (cloud synthesis paused)
            </Chip>
          )}
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<PanelRightIcon size={15} />}
            onClick={() => onFocusMemory(panelOpen ? null : 'preview')}
          >
            {panelOpen ? 'Close panel' : 'Item panel'}
          </Button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)]/40 shadow-[var(--shadow-card)]">
        <div className="relative flex min-h-[460px] min-w-0 flex-1 flex-col">
          {viewMode === 'constellation' ? (
            <div
              data-slot="brain-constellation"
              className="bg-constellation-dots relative flex min-h-0 flex-1 flex-col justify-between p-4 sm:p-6"
            >
              {constellationSlot ? (
                <div className="min-h-0 flex-1">{constellationSlot}</div>
              ) : (
                <div className="my-auto flex flex-col items-center justify-center text-center">
                  <Card variant="elevated" padding="lg" className="max-w-md">
                    <div className="mx-auto mb-3 inline-flex h-10 w-10 items-center justify-center rounded-full bg-[var(--color-accent-tint)] text-[var(--color-primary-strong)]">
                      <BrainIcon size={20} />
                    </div>
                    <h3 className="font-serif-display text-lg font-semibold text-[var(--color-text)]">
                      Memory map slot
                    </h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-[var(--color-text-muted)]">
                      Your interactive Constellation graph renders on this dotted canvas. Clicking
                      a node opens its privacy review and details in the right panel.
                    </p>
                    <div className="mt-4 flex flex-wrap justify-center gap-2">
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => onFocusMemory('preview')}
                      >
                        Preview side panel
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => onNavigate('capture')}
                      >
                        Add a memory
                      </Button>
                    </div>
                  </Card>
                </div>
              )}

              <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
                <div className="max-w-sm">
                  {legendSlot ?? (
                    <Legend
                      groups={DEFAULT_CONSTELLATION_LEGEND_GROUPS}
                      collapsible
                      defaultCollapsed={false}
                    />
                  )}
                </div>

                {synthesizeBarSlot ? (
                  <div data-slot="brain-synthesize">{synthesizeBarSlot}</div>
                ) : (
                  <div data-slot="brain-synthesize">
                    <Card variant="featured" padding="sm" className="flex items-center gap-3">
                      <SparklesIcon
                        size={16}
                        className="shrink-0 text-[var(--color-primary-strong)]"
                      />
                      <span className="text-xs text-[var(--color-text-muted)]">
                        Select memories to synthesize or Safe Copy
                      </span>
                    </Card>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div data-slot="brain-list" className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
              {listSlot ?? (
                <Card variant="elevated" padding="lg" className="mx-auto max-w-lg text-center">
                  <h3 className="font-serif-display text-lg font-semibold text-[var(--color-text)]">
                    Memory list slot
                  </h3>
                  <p className="mt-1.5 text-xs text-[var(--color-text-muted)]">
                    The searchable Vault list renders here for quick browsing alongside the Map
                    view.
                  </p>
                  <div className="mt-4 flex justify-center gap-2">
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => onViewModeChange('constellation')}
                    >
                      Back to Map
                    </Button>
                  </div>
                </Card>
              )}
            </div>
          )}
        </div>

        <SidePanel
          open={panelOpen}
          onClose={() => onFocusMemory(null)}
          title={focusedMemoryId === 'preview' ? 'Memory details' : 'Selected memory'}
          subtitle={
            focusedMemoryId === 'preview'
              ? 'Vault detail slot preview'
              : focusedMemoryId
                ? `ID ${focusedMemoryId.slice(0, 8)}`
                : undefined
          }
        >
          <div data-slot="brain-detail" className="space-y-4">
            {detailPanelSlot ?? (
              <>
                <Card variant="subtle" padding="md">
                  <p className="text-xs font-semibold text-[var(--color-text)]">
                    Memory inspection panel
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--color-text-muted)]">
                    When you select a node on the map or an item in the list, its summary, tags,
                    possible private info review, and delete actions load here.
                  </p>
                </Card>
                <Details summary="Details">
                  <p>
                    Original text with privacy highlights and technical metadata live inside this
                    disclosure so the primary workspace stays calm.
                  </p>
                </Details>
              </>
            )}
          </div>
        </SidePanel>
      </div>
    </div>
  );
}
