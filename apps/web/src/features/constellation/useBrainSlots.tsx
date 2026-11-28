import type { ReactNode } from 'react';
import type { AppRoute } from '../../app/router';
import { SynthesizeView } from '../synthesize/SynthesizeView';
import { ConstellationView } from './ConstellationView';

const SYNTHESIZE_BAR_ID = 'brain-synthesize-bar';

export interface BrainSlotsProps {
  refreshKey: number;
  isOffline: boolean;
  onNavigate: (route: AppRoute) => void;
  onFocusMemory: (memoryId: string | null) => void;
  selectedMemoryIds: string[];
  onSelectedMemoryIdsChange: (ids: string[]) => void;
  pendingFocusMemoryId?: string | null;
  onFocusConsumed?: () => void;
  highlightedMemoryIds?: string[];
}

export interface BrainSlots {
  constellationSlot: ReactNode; // the legend is part of it, because it names this graph's topics
  synthesizeBarSlot: ReactNode;
}

/** Brain's FE-2 slots. The selection is App's state, so the map, the list and the Synthesize bar share it. */
export function useBrainSlots({
  refreshKey,
  isOffline,
  onNavigate,
  onFocusMemory,
  selectedMemoryIds,
  onSelectedMemoryIdsChange,
  pendingFocusMemoryId,
  onFocusConsumed,
  highlightedMemoryIds,
}: BrainSlotsProps): BrainSlots {
  return {
    constellationSlot: (
      <ConstellationView
        refreshKey={refreshKey}
        highlightedMemoryIds={highlightedMemoryIds}
        selectedMemoryIds={selectedMemoryIds}
        onSelectedMemoryIdsChange={onSelectedMemoryIdsChange}
        onOpenMemory={onFocusMemory}
        onSynthesize={() => document.getElementById(SYNTHESIZE_BAR_ID)?.scrollIntoView({ block: 'nearest' })}
        focusMemoryId={pendingFocusMemoryId}
        onFocusConsumed={onFocusConsumed}
        onNavigate={onNavigate}
      />
    ),
    synthesizeBarSlot: (
      <div id={SYNTHESIZE_BAR_ID}>
        <SynthesizeView
          refreshKey={refreshKey}
          isOffline={isOffline}
          onNavigate={onNavigate}
          selectedMemoryIds={selectedMemoryIds}
          onSelectedMemoryIdsChange={onSelectedMemoryIdsChange}
        />
      </div>
    ),
  };
}
