import { useState, type ReactNode } from 'react';
import type { AppRoute } from '../../app/router';
import { SynthesizeView } from '../synthesize/SynthesizeView';
import { ConstellationView } from './ConstellationView';

export interface BrainSlotsProps {
  refreshKey: number;
  isOffline: boolean;
  onNavigate: (route: AppRoute) => void;
  onFocusMemory: (memoryId: string | null) => void;
  onOpenMemoryInList?: (memoryId: string) => void;
  onAskAboutMemory?: (title: string) => void;
  selectedMemoryIds: string[];
  onSelectedMemoryIdsChange: (ids: string[]) => void;
  pendingFocusMemoryId?: string | null;
  onFocusConsumed?: () => void;
  highlightedMemoryIds?: string[];
}

export interface BrainSlots {
  constellationSlot: ReactNode; // the legend is part of it, because it names this graph's topics
  synthesizeBarSlot: ReactNode;
  openSynthesize: () => void;
}

/** Brain's FE-2 slots. The selection is App's state, so the map, the list and the Synthesize bar share it. */
export function useBrainSlots({
  refreshKey,
  isOffline,
  onNavigate,
  onOpenMemoryInList,
  onAskAboutMemory,
  selectedMemoryIds,
  onSelectedMemoryIdsChange,
  pendingFocusMemoryId,
  onFocusConsumed,
  highlightedMemoryIds,
}: BrainSlotsProps): BrainSlots {
  const [synthesizeOpen, setSynthesizeOpen] = useState(false);
  return {
    constellationSlot: (
      <ConstellationView
        embedded
        refreshKey={refreshKey}
        highlightedMemoryIds={highlightedMemoryIds}
        selectedMemoryIds={selectedMemoryIds}
        onSelectedMemoryIdsChange={onSelectedMemoryIdsChange}
        onInspectMemory={onOpenMemoryInList}
        onAskAboutMemory={onAskAboutMemory}
        onSynthesize={() => setSynthesizeOpen(true)}
        focusMemoryId={pendingFocusMemoryId}
        onFocusConsumed={onFocusConsumed}
        onNavigate={onNavigate}
      />
    ),
    synthesizeBarSlot: synthesizeOpen ? (
      <SynthesizeView
        refreshKey={refreshKey}
        isOffline={isOffline}
        onNavigate={onNavigate}
        selectedMemoryIds={selectedMemoryIds}
        onSelectedMemoryIdsChange={onSelectedMemoryIdsChange}
        open={synthesizeOpen}
        onOpenChange={setSynthesizeOpen}
      />
    ) : null,
    openSynthesize: () => setSynthesizeOpen(true),
  };
}
