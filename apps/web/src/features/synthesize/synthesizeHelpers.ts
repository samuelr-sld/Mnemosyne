import type { MemoryItem, Suggestion } from '@hybrid/contracts';
import { extractSuggestionText, sortSuggestions } from '../vault/vaultDiff';

export interface SafeCopyPendingSuggestion {
  memoryId: string;
  memoryTitle: string;
  snippet: string;
  suggestion: Suggestion;
}

export interface SynthesizeSelectionSummary {
  selectedCount: number;
  rulesOnlyIds: string[];
  flaggedIds: string[];
  cleanSelectableIds: string[];
}

export interface SynthesizeActionsState {
  canSafeCopy: boolean;
  canSynthesize: boolean;
  synthesizeDisabledReason: string | null;
}

/** Keep only selected IDs that still exist in the Vault memory list. */
export function reconcileSelectedMemoryIds(
  selectedIds: readonly string[],
  memories: readonly MemoryItem[]
): string[] {
  const existing = new Set(memories.map((m) => m.id));
  return selectedIds.filter((id) => existing.has(id));
}

/** Summarize protection and injection-flag properties for current selection and Vault items. */
export function summarizeSynthesizeSelection(
  selectedIds: readonly string[],
  memories: readonly MemoryItem[]
): SynthesizeSelectionSummary {
  const selectedSet = new Set(selectedIds);
  const rulesOnlyIds: string[] = [];
  const flaggedIds: string[] = [];
  const cleanSelectableIds: string[] = [];

  for (const item of memories) {
    if (!item.injectionFlag) {
      cleanSelectableIds.push(item.id);
    }
    if (!selectedSet.has(item.id)) {
      continue;
    }
    if (item.protection === 'rules_only') {
      rulesOnlyIds.push(item.id);
    }
    if (item.injectionFlag) {
      flaggedIds.push(item.id);
    }
  }

  return {
    selectedCount: selectedIds.length,
    rulesOnlyIds,
    flaggedIds,
    cleanSelectableIds,
  };
}

/** Format selected-memory count with correct singular/plural grammar. */
export function formatSelectedMemoriesCount(count: number): string {
  return count + (count === 1 ? ' memory selected' : ' memories selected');
}

/** Collect pending soft-tier suggestions across selected memories in selection and offset order. */
export function buildSafeCopyPendingSuggestions(
  selectedIds: readonly string[],
  memories: readonly MemoryItem[],
  suggestionsByMemoryId: ReadonlyMap<string, readonly Suggestion[]>
): SafeCopyPendingSuggestion[] {
  const memoryMap = new Map(memories.map((m) => [m.id, m]));
  const result: SafeCopyPendingSuggestion[] = [];

  for (const id of selectedIds) {
    const mem = memoryMap.get(id);
    if (!mem) {
      continue;
    }
    const pending = sortSuggestions(
      (suggestionsByMemoryId.get(id) ?? []).filter((s) => s.status === 'pending')
    );
    for (const suggestion of pending) {
      result.push({
        memoryId: mem.id,
        memoryTitle: mem.title,
        snippet: extractSuggestionText(mem.rawText, suggestion),
        suggestion,
      });
    }
  }

  return result;
}

/** Load pending soft-tier suggestions for all selected memories before Safe Copy. */
export async function loadSafeCopyPendingSuggestions(
  selectedIds: readonly string[],
  memories: readonly MemoryItem[],
  fetchSuggestions: (id: string) => Promise<Suggestion[]>
): Promise<SafeCopyPendingSuggestion[]> {
  if (selectedIds.length === 0) {
    return [];
  }
  const entries = await Promise.all(
    selectedIds.map(async (id) => [id, await fetchSuggestions(id)] as const)
  );
  return buildSafeCopyPendingSuggestions(selectedIds, memories, new Map(entries));
}

/** Compute Safe Copy and Cloud Synthesis action eligibility (spec Table 8: Synthesize disabled offline). */
export function computeSynthesizeActions(input: {
  selectedCount: number;
  instruction: string;
  isOffline: boolean;
  isBusy: boolean;
}): SynthesizeActionsState {
  const canSafeCopy = !input.isBusy && input.selectedCount > 0;
  const hasInstruction = input.instruction.trim().length > 0;
  const canSynthesize =
    !input.isBusy && !input.isOffline && input.selectedCount > 0 && hasInstruction;

  let synthesizeDisabledReason: string | null = null;
  if (input.isBusy) {
    synthesizeDisabledReason = 'Preparing request...';
  } else if (input.isOffline) {
    synthesizeDisabledReason = 'Cloud synthesis is disabled while offline. Safe Copy works offline.';
  } else if (input.selectedCount === 0) {
    synthesizeDisabledReason = 'Select at least one memory to synthesize or Safe Copy.';
  } else if (!hasInstruction) {
    synthesizeDisabledReason = 'Enter a synthesis instruction before opening the Egress Gate.';
  }

  return {
    canSafeCopy,
    canSynthesize,
    synthesizeDisabledReason,
  };
}
