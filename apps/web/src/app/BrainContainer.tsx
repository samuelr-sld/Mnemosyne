import { useEffect } from 'react';
import { flushSync } from 'react-dom';
import type { BrainContainerProps } from './containerSlots';
import {
  BrainIcon,
  Chip,
  ListIcon,
  runViewTransition,
  SidePanel,
  VIEW_TRANSITION_NAMES,
  viewTransitionName,
} from '../components/ui';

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

  // The old and new views overlap, so switching never shows a blank frame.
  const switchView = (mode: typeof viewMode) =>
    void runViewTransition(() => flushSync(() => onViewModeChange(mode)));

  return (
    // The Brain page is the dotted canvas. AppShell drops its padding, so the title row and list inset themselves.
    <div
      data-full-bleed="true"
      className="bg-constellation-dots flex h-full min-h-0 flex-col gap-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 sm:px-6">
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
              onClick={() => switchView('constellation')}
              className={[
                'focus-ring pressable inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium',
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
              onClick={() => switchView('list')}
              className={[
                'focus-ring pressable inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium',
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
            <Chip tone="accent" size="md" className="tabular-nums">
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

      <div
        style={viewTransitionName(VIEW_TRANSITION_NAMES.brainSurface)}
        className="flex min-h-0 flex-1 overflow-hidden"
      >
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          {viewMode === 'constellation' ? (
            <div
              data-slot="brain-constellation"
              className="relative flex min-h-0 flex-1 flex-col justify-between gap-4 overflow-y-auto"
            >
              {constellationSlot && <div className="min-h-0 flex-1">{constellationSlot}</div>}

              {legendSlot && (
                <div className="max-w-sm">
                  {legendSlot}
                </div>
              )}
            </div>
          ) : (
            <div
              data-slot="brain-list"
              className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6"
            >
              {listSlot}
            </div>
          )}

          {synthesizeBarSlot && (
            <div
              data-slot="brain-synthesize"
              className="shrink-0 border-t border-[var(--color-border)] bg-[var(--color-surface)]/85 p-3 sm:px-5"
            >
              {synthesizeBarSlot}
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
