import type { ReactNode } from 'react';
import type { ComposerProps } from '../components/ui';
import type { OnDeviceAIState } from './onDeviceAI';
import type { AppRoute, BrainIntent, BrainViewMode, HomeIntent } from './router';

/**
 * Interface between FE-1's HomeContainer and FE-2's Ask stream / FE-1's Capture flow.
 * FE-2 renders into streamSlot and chatHistorySlot, and configures the shared Composer via composerProps.
 */
export interface HomeContainerProps {
  /** Primary route navigation callback (supports primary and legacy route names). */
  onNavigate: (route: AppRoute) => void;
  /** Shared on-device AI state hook output. */
  onDeviceAI: OnDeviceAIState;
  /** Current network offline flag (including Contract 009 cloud failure window). */
  isOffline: boolean;
  /** Deep-link from Home Ask source cards into Brain with the target memory focused. */
  onOpenMemoryInBrain: (memoryId: string) => void;
  /** Notifies parent when the latest Ask answer updates cited memory ids (feeds highlightedMemoryIds in Brain). */
  onLastAskCitationsChange?: (memoryIds: string[]) => void;
  /** Optional initial query passed via #q=... fragment from extension or bookmarks. */
  initialAskQuery?: string;
  /** Clears #q=... fragment after consumption. */
  onConsumeAskFragment?: () => void;
  /** Optional intent when redirected from /capture or /ask. */
  initialIntent?: HomeIntent;
  /** Clears consumed intent. */
  onConsumeIntent?: () => void;
  /** FE-2 slot: scrollable Q&A conversation stream (renders empty-state greeting when omitted). */
  streamSlot?: ReactNode;
  /** FE-2 slot: optional saved-chats drawer/panel toggle or sidebar content. */
  chatHistorySlot?: ReactNode;
  /** FE-1/FE-2 slot: optional inline capture pipeline/progress card shown in the Home stream. */
  captureStreamSlot?: ReactNode;
  /** FE-2 props merged into the shared Composer (which always stays mounted with the + capture menu). */
  composerProps?: Partial<ComposerProps>;
  /** Callback when the user submits a question in the default Home composer. */
  onAskSubmit?: (question: string) => void;
}

/**
 * Interface between FE-1's BrainContainer and FE-2's Constellation / Synthesize + FE-1's Vault.
 * FE-2 renders into constellationSlot and synthesizeBarSlot without editing BrainContainer.
 */
export interface BrainContainerProps {
  /** Primary route navigation callback. */
  onNavigate: (route: AppRoute) => void;
  /** Active view mode inside Brain: Constellation map (default) or plain List view. */
  viewMode: BrainViewMode;
  /** Switches between Constellation map and plain List view. */
  onViewModeChange: (mode: BrainViewMode) => void;
  /** Currently focused memory id (opens the right-hand SidePanel when non-null). */
  focusedMemoryId: string | null;
  /** Updates the focused memory id; pass null to close the SidePanel. */
  onFocusMemory: (memoryId: string | null) => void;
  /** Multi-selected memory ids for Synthesis / Safe Copy. */
  selectedMemoryIds: string[];
  /** Updates selected memory ids. */
  onSelectedMemoryIdsChange: (ids: string[]) => void;
  /** Deep-linked memory id to pan/zoom/center once in Constellation, then clear via onFocusConsumed. */
  pendingFocusMemoryId?: string | null;
  /** Clears pendingFocusMemoryId after Constellation centers on it. */
  onFocusConsumed?: () => void;
  /** Memory ids cited in the latest Ask answer (highlighted in Constellation). */
  highlightedMemoryIds?: string[];
  /** Optional intent when redirected from /synthesize. */
  initialIntent?: BrainIntent;
  /** Clears consumed intent. */
  onConsumeIntent?: () => void;
  /** Current network offline flag. */
  isOffline: boolean;
  /** Shared on-device AI state hook output. */
  onDeviceAI: OnDeviceAIState;
  /** FE-2 slot: interactive Constellation graph canvas (rendered in 'constellation' mode). */
  constellationSlot?: ReactNode;
  /** FE-1 slot: plain Vault list view (rendered in 'list' mode). */
  listSlot?: ReactNode;
  /** FE-1 slot: Vault memory detail / review / delete UI rendered inside the right SidePanel. */
  detailPanelSlot?: ReactNode;
  /** FE-2 slot: multi-select Synthesize / Safe Copy action bar and Egress Gate trigger. */
  synthesizeBarSlot?: ReactNode;
  /** Optional search/filter bar slot in the Brain workspace header. */
  toolbarSlot?: ReactNode;
  /** Optional custom Legend rendered inside the Constellation canvas. */
  legendSlot?: ReactNode;
}
