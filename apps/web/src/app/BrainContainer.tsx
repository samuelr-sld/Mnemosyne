import { useEffect } from 'react';
import type { BrainContainerProps } from './containerSlots';
import { BrainIcon, Chip, ListIcon, SidePanel } from '../components/ui';

export function BrainContainer({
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
        </div>
      </div>

      <div className="flex min-h-0 flex-1 overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)]/40 shadow-[var(--shadow-card)]">
        <div className="relative flex min-h-[460px] min-w-0 flex-1 flex-col">
          {viewMode === 'constellation' ? (
            <div
              data-slot="brain-constellation"
              className="bg-constellation-dots relative flex min-h-0 flex-1 flex-col justify-between gap-4 overflow-y-auto p-4 sm:p-6"
            >
              {constellationSlot && <div className="min-h-0 flex-1">{constellationSlot}</div>}

              {(legendSlot || synthesizeBarSlot) && (
                <div className="flex flex-wrap items-end justify-between gap-3">
                  {legendSlot && <div className="max-w-sm">{legendSlot}</div>}
                  {synthesizeBarSlot && (
                    <div data-slot="brain-synthesize" className="w-full flex-1">
                      {synthesizeBarSlot}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div
              data-slot="brain-list"
              className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6"
            >
              {listSlot}
              {synthesizeBarSlot && (
                <div data-slot="brain-synthesize" className="w-full">
                  {synthesizeBarSlot}
                </div>
              )}
            </div>
          )}
        </div>

        <SidePanel
          open={panelOpen}
          onClose={() => onFocusMemory(null)}
          title="Selected memory"
        >
          <div data-slot="brain-detail" className="space-y-4">
            {detailPanelSlot}
          </div>
        </SidePanel>
      </div>
    </div>
  );
}
