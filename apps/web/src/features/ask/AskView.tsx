import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import type {
  AskAnswer,
  Citation,
  EgressPreview,
  EgressResult,
  MemoryItem,
} from '@hybrid/contracts';
import type { OnDeviceAIState } from '../../app/onDeviceAI';
import type { AppRoute } from '../../app/router';
import { useServices } from '../../app/services';
import { SafeMarkdown } from '../../components/SafeMarkdown';
import { EgressGatePreview, EgressResultView } from '../../components/EgressGatePreview';
import { TracePanel } from '../trace/TracePanel';
import {
  buildAnswerAnnouncement,
  deleteSavedChat,
  getAskComposerState,
  getImproveWithCloudState,
  getTurnTraceBadge,
  hasPriorGroundedTurn,
  isChatFullError,
  isChatOnlyCloudPayload,
  listSavedChats,
  nextQuestionAfterAskAbort,
  nextQuestionAfterAskStart,
  normalizeAskQuestion,
  openSavedChat,
  readActiveChatId,
  readAskHistory,
  readAskLimits,
  readAskTurnsLeft,
  readCloudByDefaultPref,
  resolveAskRoute,
  STARTER_QUESTIONS,
  summarizeAskMemories,
  uniqueCitedMemoryIds,
  writeCloudByDefaultPref,
  type SavedChat,
  type SavedChatSummary,
} from './askHelpers';
import { ChatListPanel } from './ChatListPanel';
import { CitedChunksList } from './CitedChunksList';
import { OnDeviceAIPanel } from './OnDeviceAIPanel';

interface AskViewProps {
  initialAskQuery: string;
  onConsumeAskFragment: () => void;
  isOffline: boolean;
  onDeviceAI: OnDeviceAIState;
  onNavigate: (route: AppRoute) => void;
  onInspectMemory?: (memoryId: string) => void;
  onLastAskCitationsChange?: (memoryIds: string[]) => void;
}

interface AskTurn {
  id: string;
  turnNumber: number;
  question: string;
  askedAt: number | null;
  localAnswer: AskAnswer | null;
  restoredAnswerText: string | null;
  restoredCitationIds: string[];
  restoredSource: 'ON_DEVICE' | 'IN_CLOUD' | null;
  restoredFlagged?: boolean;
  hasFlaggedMemory?: boolean;
  answeredFromChat?: boolean;
  cloudCitations: Citation[];
  cloudResult: EgressResult | null;
}

function mapSavedChatToTurns(chat: SavedChat): AskTurn[] {
  const meta = chat.turns.map((item) => ({
    citationCount: item.citationIds.length,
    flagged: item.flagged,
  }));
  return chat.turns.map((item, idx) => ({
    id: chat.id + '-turn-' + (idx + 1) + '-' + item.at,
    turnNumber: idx + 1,
    question: item.question,
    askedAt: item.at,
    localAnswer: null,
    restoredAnswerText: item.answer,
    restoredCitationIds: [...item.citationIds],
    restoredSource: item.source,
    restoredFlagged: item.flagged,
    hasFlaggedMemory: item.flagged,
    answeredFromChat: item.citationIds.length === 0 && hasPriorGroundedTurn(meta, idx),
    cloudCitations: [],
    cloudResult: null,
  }));
}

interface CloudGateState {
  mode: 'new_turn' | 'improve_turn';
  turnId: string | null;
  question: string;
  citations: Citation[];
  hasFlaggedMemory?: boolean;
  preview: EgressPreview;
}

interface BlockedCloudAskState {
  mode: 'new_turn' | 'improve_turn';
  turnId: string | null;
  question: string;
  memoryIds: string[];
  citations: Citation[];
  flaggedMemoryIds: string[];
}

interface LocalAskErrorState {
  question: string;
  message: string;
}

export function AskView({
  initialAskQuery,
  onConsumeAskFragment,
  isOffline,
  onDeviceAI,
  onNavigate,
  onInspectMemory,
  onLastAskCitationsChange,
}: AskViewProps) {
  const { ask, egress, memory } = useServices();
  const [question, setQuestion] = useState(() => initialAskQuery || '');
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [hasLoadedMemories, setHasLoadedMemories] = useState(false);
  const [turns, setTurns] = useState<AskTurn[]>([]);
  const [chats, setChats] = useState<SavedChatSummary[]>([]);
  const [isLoadingChats, setIsLoadingChats] = useState(true);
  const [activeChatId, setActiveChatId] = useState<string | null>(() => readActiveChatId(ask));
  const [cloudByDefault, setCloudByDefault] = useState<boolean>(() => readCloudByDefaultPref());
  const [cloudGate, setCloudGate] = useState<CloudGateState | null>(null);
  const [blockedCloudAsk, setBlockedCloudAsk] = useState<BlockedCloudAskState | null>(null);
  const [cloudFlagAckChecked, setCloudFlagAckChecked] = useState(false);
  const [isAskingLocal, setIsAskingLocal] = useState(false);
  const [isPreparingCloud, setIsPreparingCloud] = useState(false);
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [lastLocalError, setLastLocalError] = useState<LocalAskErrorState | null>(null);
  const [lastCloudErrorQuestion, setLastCloudErrorQuestion] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');

  const mountedRef = useRef(true);
  const memorySeqRef = useRef(0);
  const askSeqRef = useRef(0);
  const chatListSeqRef = useRef(0);
  const chatOpSeqRef = useRef(0);
  const nextTurnNumberRef = useRef(1);
  const threadScrollRef = useRef<HTMLDivElement | null>(null);
  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const questionInputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refreshChats = useCallback(async () => {
    const seq = ++chatListSeqRef.current;
    try {
      const next = await listSavedChats(ask);
      if (!mountedRef.current || seq !== chatListSeqRef.current) {
        return;
      }
      setChats(next);
      setActiveChatId(readActiveChatId(ask));
    } catch {
      // Keep Ask usable if saved-chat listing fails.
    } finally {
      if (mountedRef.current && seq === chatListSeqRef.current) {
        setIsLoadingChats(false);
      }
    }
  }, [ask]);

  useEffect(() => {
    void refreshChats();
    const currentId = readActiveChatId(ask);
    if (!currentId) {
      return;
    }
    const opSeq = ++chatOpSeqRef.current;
    void openSavedChat(ask, currentId)
      .then((chat) => {
        if (!mountedRef.current || opSeq !== chatOpSeqRef.current || !chat) {
          return;
        }
        const mapped = mapSavedChatToTurns(chat);
        nextTurnNumberRef.current = mapped.length + 1;
        setTurns(mapped);
        setActiveChatId(chat.id);
      })
      .catch(() => {
        // Ignore stale active chat restore errors on mount.
      });
  }, [ask, refreshChats]);

  const latestTurn = turns.length > 0 ? turns[turns.length - 1] : null;
  const latestCloudLogId = latestTurn?.cloudResult?.log.id ?? null;

  useEffect(() => {
    if (turns.length === 0 && !pendingQuestion) {
      return;
    }
    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const endEl = threadEndRef.current;
    if (endEl && typeof endEl.scrollIntoView === 'function') {
      endEl.scrollIntoView({
        behavior: reducedMotion ? 'auto' : 'smooth',
        block: 'end',
      });
    } else if (threadScrollRef.current) {
      threadScrollRef.current.scrollTop = threadScrollRef.current.scrollHeight;
    }
  }, [turns.length, latestCloudLogId, pendingQuestion]);

  const loadMemories = useCallback(async () => {
    const seq = ++memorySeqRef.current;
    try {
      const list = await memory.list();
      if (!mountedRef.current || seq !== memorySeqRef.current) {
        return;
      }
      setMemories(list);
    } catch {
      // Keep Ask usable even if memory metadata listing fails.
    } finally {
      if (mountedRef.current && seq === memorySeqRef.current) {
        setHasLoadedMemories(true);
      }
    }
  }, [memory]);

  useEffect(() => {
    void loadMemories();
    return memory.subscribe(() => {
      void loadMemories();
    });
  }, [loadMemories, memory]);

  useEffect(() => {
    if (initialAskQuery) {
      setQuestion(initialAskQuery);
      onConsumeAskFragment();
    }
  }, [initialAskQuery, onConsumeAskFragment]);

  const memoryById = useMemo(
    () => new Map(memories.map((item) => [item.id, item])),
    [memories]
  );

  const memoryTitles = useMemo(
    () => new Map(memories.map((item) => [item.id, item.title])),
    [memories]
  );

  const memorySummary = useMemo(() => summarizeAskMemories(memories), [memories]);

  const routeTarget = resolveAskRoute({
    localStatus: onDeviceAI.status,
    cloudByDefault,
    isOffline,
  });

  const isBusy = isAskingLocal || isPreparingCloud;
  const { maxChatTurns, historyTurns } = readAskLimits(ask);
  const turnsRemaining = readAskTurnsLeft(ask, turns.length);
  const usedTurns = Math.min(maxChatTurns, Math.max(0, maxChatTurns - turnsRemaining));
  const isChatFull = turnsRemaining === 0;
  const composerState = getAskComposerState({ isBusy, isChatFull, routeTarget });
  const improveCloudState = getImproveWithCloudState({ isBusy, isOffline });

  function closeActiveCloudGate() {
    setCloudGate((prev) => {
      if (prev) {
        egress.cancel(prev.preview.draftId);
      }
      return null;
    });
  }

  function handleToggleCloudDefault(checked: boolean) {
    setCloudByDefault(checked);
    writeCloudByDefaultPref(checked);
  }

  function clearPendingAndAlertState() {
    setBlockedCloudAsk(null);
    setCloudFlagAckChecked(false);
    setIsAskingLocal(false);
    setIsPreparingCloud(false);
    setPendingQuestion(null);
    setLastLocalError(null);
    setLastCloudErrorQuestion(null);
    setErrorMsg(null);
  }

  function handleNewChat() {
    askSeqRef.current++;
    chatOpSeqRef.current++;
    nextTurnNumberRef.current = 1;
    closeActiveCloudGate();
    ask.newConversation();
    setTurns([]);
    setActiveChatId(null);
    onLastAskCitationsChange?.([]);
    clearPendingAndAlertState();
    void refreshChats();
    setLiveAnnouncement('Started a new chat.');
    questionInputRef.current?.focus();
  }

  async function handleOpenChat(id: string) {
    const opSeq = ++chatOpSeqRef.current;
    askSeqRef.current++;
    closeActiveCloudGate();
    clearPendingAndAlertState();

    try {
      const chat = await openSavedChat(ask, id);
      if (!mountedRef.current || opSeq !== chatOpSeqRef.current || !chat) {
        return;
      }
      const mapped = mapSavedChatToTurns(chat);
      nextTurnNumberRef.current = mapped.length + 1;
      setTurns(mapped);
      setActiveChatId(chat.id);
      const lastCitations = mapped[mapped.length - 1]?.restoredCitationIds ?? [];
      onLastAskCitationsChange?.(lastCitations);
      void refreshChats();
      setLiveAnnouncement(
        'Opened chat ' +
          (chat.title || 'Untitled chat') +
          ', ' +
          mapped.length +
          ' of ' +
          readAskLimits(ask).maxChatTurns +
          ' turns.'
      );
    } catch (err) {
      if (!mountedRef.current || opSeq !== chatOpSeqRef.current) {
        return;
      }
      setErrorMsg(err instanceof Error ? err.message : 'Failed to open saved chat.');
    }
  }

  async function handleDeleteChat(id: string) {
    const opSeq = ++chatOpSeqRef.current;
    const wasActive = id === activeChatId || id === readActiveChatId(ask);
    if (wasActive) {
      askSeqRef.current++;
      nextTurnNumberRef.current = 1;
      closeActiveCloudGate();
      setTurns([]);
      setActiveChatId(null);
      onLastAskCitationsChange?.([]);
      clearPendingAndAlertState();
    }

    try {
      await deleteSavedChat(ask, id);
      if (!mountedRef.current || opSeq !== chatOpSeqRef.current) {
        return;
      }
      await refreshChats();
      setLiveAnnouncement(
        wasActive ? 'Deleted active chat. Started a new chat.' : 'Deleted saved chat.'
      );
    } catch (err) {
      if (!mountedRef.current || opSeq !== chatOpSeqRef.current) {
        return;
      }
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete saved chat.');
    }
  }

  async function runLocalAsk(questionOverride?: string) {
    if (isBusy) {
      return;
    }
    if (isChatFull) {
      setErrorMsg('This chat is full. Start a new chat.');
      return;
    }
    const trimmed = normalizeAskQuestion(questionOverride ?? question);
    if (!trimmed) {
      setErrorMsg('Enter a question before asking.');
      return;
    }

    const seq = ++askSeqRef.current;
    closeActiveCloudGate();
    clearPendingAndAlertState();
    setPendingQuestion(trimmed);
    setQuestion((prev) => nextQuestionAfterAskStart(prev, trimmed, questionOverride !== undefined));
    setIsAskingLocal(true);

    try {
      const hadPriorHistory =
        typeof (ask as { history?: unknown }).history === 'function'
          ? readAskHistory(ask).length > 0
          : hasPriorGroundedTurn(
              turns.map((item) => ({
                citationCount: item.localAnswer
                  ? item.localAnswer.citations.length
                  : item.cloudCitations.length > 0
                    ? item.cloudCitations.length
                    : item.restoredCitationIds.length,
                flagged: item.restoredFlagged || item.hasFlaggedMemory,
              })),
              turns.length
            );
      const res = await ask.askLocal(trimmed);
      if (!mountedRef.current || seq !== askSeqRef.current) {
        return;
      }
      const answeredFromChat = res.citations.length === 0 && hadPriorHistory;
      const turnNumber = nextTurnNumberRef.current++;
      const newTurn: AskTurn = {
        id: 'turn-' + turnNumber + '-' + Date.now(),
        turnNumber,
        question: trimmed,
        askedAt: Date.now(),
        localAnswer: res,
        restoredAnswerText: null,
        restoredCitationIds: [],
        restoredSource: null,
        answeredFromChat,
        cloudCitations: [],
        cloudResult: null,
      };
      setTurns((prev) => [...prev, newTurn]);
      setActiveChatId(readActiveChatId(ask));
      void refreshChats();
      onLastAskCitationsChange?.(uniqueCitedMemoryIds(res.citations));
      setLiveAnnouncement(
        buildAnswerAnnouncement({
          turnNumber,
          source: res.inference.inferenceSource ?? 'ON_DEVICE',
          citationCount: res.citations.length,
          answeredFromChat,
          answerText: res.answer,
        })
      );
    } catch (err) {
      if (!mountedRef.current || seq !== askSeqRef.current) {
        return;
      }
      if (isChatFullError(err)) {
        setErrorMsg('This chat is full. Start a new chat.');
        setLastLocalError(null);
        void refreshChats();
      } else {
        const message = err instanceof Error ? err.message : 'Local Ask failed.';
        setErrorMsg(message);
        setLastLocalError({ question: trimmed, message });
        setQuestion((prev) => nextQuestionAfterAskAbort(prev, trimmed));
      }
    } finally {
      if (mountedRef.current && seq === askSeqRef.current) {
        setIsAskingLocal(false);
        setPendingQuestion(null);
      }
    }
  }

  async function prepareCloudAskForNewTurn(
    questionOverride?: string,
    acknowledgedFlagged?: string[],
    memoryIdsOverride?: string[],
    citationsOverride?: Citation[]
  ) {
    if (isBusy) {
      return;
    }
    if (isChatFull) {
      setErrorMsg('This chat is full. Start a new chat.');
      return;
    }
    const trimmed = normalizeAskQuestion(questionOverride ?? question);
    if (!trimmed) {
      setErrorMsg('Enter a question before asking.');
      return;
    }

    const seq = ++askSeqRef.current;
    closeActiveCloudGate();
    clearPendingAndAlertState();
    setPendingQuestion(trimmed);
    setQuestion((prev) => nextQuestionAfterAskStart(prev, trimmed, questionOverride !== undefined));
    setIsPreparingCloud(true);

    try {
      let citations = citationsOverride;
      if (!citations) {
        try {
          citations = await ask.retrieve(trimmed);
        } catch {
          // Invariant 5 / BE EgressService handoff: if retrieval fails or returns empty, question-only cloud Ask still passes through the gate.
          citations = [];
        }
      }
      if (!mountedRef.current || seq !== askSeqRef.current) {
        return;
      }

      const memoryIds = memoryIdsOverride ?? uniqueCitedMemoryIds(citations);
      const prepared = await egress.prepare({
        purpose: 'cloud_ask',
        prompt: trimmed,
        memoryIds,
        acknowledgedFlagged,
      });
      if (!mountedRef.current || seq !== askSeqRef.current) {
        return;
      }

      if (prepared.status === 'blocked') {
        setBlockedCloudAsk({
          mode: 'new_turn',
          turnId: null,
          question: trimmed,
          memoryIds,
          citations,
          flaggedMemoryIds: prepared.flaggedMemoryIds,
        });
        return;
      }

      setCloudGate({
        mode: 'new_turn',
        turnId: null,
        question: trimmed,
        citations,
        hasFlaggedMemory: Boolean(acknowledgedFlagged && acknowledgedFlagged.length > 0),
        preview: prepared.preview,
      });
    } catch (err) {
      if (!mountedRef.current || seq !== askSeqRef.current) {
        return;
      }
      if (isChatFullError(err)) {
        setErrorMsg('This chat is full. Start a new chat.');
        setLastCloudErrorQuestion(null);
        void refreshChats();
      } else {
        setLastCloudErrorQuestion(trimmed);
        setErrorMsg(err instanceof Error ? err.message : 'Failed to prepare Cloud Ask gate.');
        setQuestion((prev) => nextQuestionAfterAskAbort(prev, trimmed));
      }
    } finally {
      if (mountedRef.current && seq === askSeqRef.current) {
        setIsPreparingCloud(false);
        setPendingQuestion(null);
      }
    }
  }

  async function handleImproveWithCloud(
    turn: AskTurn,
    acknowledgedFlagged?: string[],
    memoryIdsOverride?: string[]
  ) {
    if (isBusy || isOffline) {
      return;
    }
    const seq = ++askSeqRef.current;
    const citations = turn.localAnswer?.citations ?? turn.cloudCitations;
    const rawFallbackIds =
      citations.length > 0 ? uniqueCitedMemoryIds(citations) : turn.restoredCitationIds;
    const fallbackMemoryIds = hasLoadedMemories
      ? rawFallbackIds.filter((id) => memoryById.has(id))
      : rawFallbackIds;
    const memoryIds = memoryIdsOverride ?? fallbackMemoryIds;

    closeActiveCloudGate();
    clearPendingAndAlertState();
    setIsPreparingCloud(true);

    try {
      const prepared = await egress.prepare({
        purpose: 'cloud_ask',
        prompt: turn.question,
        memoryIds,
        acknowledgedFlagged,
      });
      if (!mountedRef.current || seq !== askSeqRef.current) {
        return;
      }

      if (prepared.status === 'blocked') {
        setBlockedCloudAsk({
          mode: 'improve_turn',
          turnId: turn.id,
          question: turn.question,
          memoryIds,
          citations,
          flaggedMemoryIds: prepared.flaggedMemoryIds,
        });
        return;
      }

      setCloudGate({
        mode: 'improve_turn',
        turnId: turn.id,
        question: turn.question,
        citations,
        hasFlaggedMemory: Boolean(acknowledgedFlagged && acknowledgedFlagged.length > 0),
        preview: prepared.preview,
      });
    } catch (err) {
      if (!mountedRef.current || seq !== askSeqRef.current) {
        return;
      }
      setErrorMsg(err instanceof Error ? err.message : 'Cloud Ask gate failed.');
    } finally {
      if (mountedRef.current && seq === askSeqRef.current) {
        setIsPreparingCloud(false);
      }
    }
  }

  function submitCurrentQuestion() {
    if (!composerState.canSubmitOnEnter) {
      return;
    }
    if (routeTarget === 'local' || routeTarget === 'local_fallback') {
      void runLocalAsk();
      return;
    }
    void prepareCloudAskForNewTurn();
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    submitCurrentQuestion();
  }

  function handleQuestionKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (composerState.canSubmitOnEnter) {
        submitCurrentQuestion();
      }
    }
  }

  function handleAcknowledgeBlockedCloudAsk() {
    if (!blockedCloudAsk || !cloudFlagAckChecked || isBusy) {
      return;
    }
    const current = blockedCloudAsk;
    if (current.mode === 'new_turn') {
      void prepareCloudAskForNewTurn(
        current.question,
        current.flaggedMemoryIds,
        current.memoryIds,
        current.citations
      );
      return;
    }
    const targetTurn = turns.find((t) => t.id === current.turnId);
    if (targetTurn) {
      void handleImproveWithCloud(targetTurn, current.flaggedMemoryIds, current.memoryIds);
    }
  }

  function handleSkipFlaggedInCloudAsk() {
    if (!blockedCloudAsk || isBusy) {
      return;
    }
    const current = blockedCloudAsk;
    const flaggedSet = new Set(current.flaggedMemoryIds);
    const cleanMemoryIds = current.memoryIds.filter((id) => !flaggedSet.has(id));
    const cleanCitations = current.citations.filter((c) => !flaggedSet.has(c.memoryId));

    if (current.mode === 'new_turn') {
      void prepareCloudAskForNewTurn(
        current.question,
        undefined,
        cleanMemoryIds,
        cleanCitations
      );
      return;
    }
    const targetTurn = turns.find((t) => t.id === current.turnId);
    if (targetTurn) {
      void handleImproveWithCloud(targetTurn, undefined, cleanMemoryIds);
    }
  }

  return (
    <div className="space-y-6">
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {liveAnnouncement}
      </div>

      <OnDeviceAIPanel ai={onDeviceAI} isOffline={isOffline} onNavigate={onNavigate} />

      <div className="grid gap-6 lg:grid-cols-[260px_minmax(0,1fr)] lg:items-start">
        <ChatListPanel
          chats={chats}
          activeChatId={activeChatId}
          maxChatTurns={maxChatTurns}
          isLoading={isLoadingChats}
          onNewChat={handleNewChat}
          onSelectChat={(id) => void handleOpenChat(id)}
          onDeleteChat={(id) => void handleDeleteChat(id)}
        />

        <div className="min-w-0 space-y-4">
          <section
            aria-label="Conversation thread"
            className="space-y-4 rounded-lg border border-slate-800 bg-slate-900/40 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div className="flex flex-wrap items-baseline gap-2">
                <h3 className="text-sm font-semibold text-slate-100">Conversation</h3>
                <span
                  className={
                    isChatFull
                      ? 'rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-mono text-[11px] font-medium text-amber-300'
                      : 'rounded-full border border-slate-700 bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-slate-300'
                  }
                >
                  {usedTurns} of {maxChatTurns} turns
                </span>
              </div>
              <span className="text-[11px] text-slate-400">
                Model reads last {historyTurns} grounded{' '}
                {historyTurns === 1 ? 'exchange' : 'exchanges'}
              </span>
            </div>

        <div
          ref={threadScrollRef}
          role="region"
          aria-label="Conversation messages"
          tabIndex={0}
          className="max-h-[60vh] space-y-4 overflow-y-auto pr-1 focus:outline-none focus:ring-2 focus:ring-sky-500/60"
        >
          {turns.length === 0 && !isBusy && !lastLocalError && (
            <div className="space-y-4">
              {hasLoadedMemories && memorySummary.totalCount === 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800 bg-slate-950/80 px-3 py-2 text-xs text-slate-300">
                  <span>
                    Your local Vault is empty. Capture a note, code snippet, text file, or link
                    first so Ask can retrieve and cite your local chunks, or ask a question directly
                    through the Egress Gate.
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigate('capture')}
                    className="shrink-0 rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-sky-300 hover:bg-slate-700"
                  >
                    Open Capture
                  </button>
                </div>
              )}

              {hasLoadedMemories &&
                memorySummary.totalCount > 0 &&
                memorySummary.eligibleCount === 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-rose-500/40 bg-rose-950/25 px-3 py-2 text-xs text-rose-200">
                    <span>
                      All stored memories are currently flagged and excluded from Ask retrieval.
                      Review and clear flags in Vault to include them, or ask a question directly
                      through the Egress Gate.
                    </span>
                    <button
                      type="button"
                      onClick={() => onNavigate('vault')}
                      className="shrink-0 rounded border border-rose-400/50 bg-rose-900/40 px-2.5 py-1 text-xs font-medium text-rose-100 hover:bg-rose-800/50"
                    >
                      Open Vault
                    </button>
                  </div>
                )}

              {memorySummary.eligibleCount > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="text-[11px] text-slate-400">Try:</span>
                  {STARTER_QUESTIONS.map((starter) => (
                    <button
                      key={starter}
                      type="button"
                      onClick={() => {
                        setQuestion(starter);
                        questionInputRef.current?.focus();
                      }}
                      className="rounded-full border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-slate-300 hover:border-slate-600 hover:bg-slate-800"
                    >
                      {starter}
                    </button>
                  ))}
                </div>
              )}

              <TracePanel inference={null} status="idle" isOffline={isOffline} />
            </div>
          )}

          {turns.map((turn) => {
            const citedCount = turn.localAnswer
              ? turn.localAnswer.citations.length
              : turn.cloudCitations.length > 0
                ? turn.cloudCitations.length
                : turn.restoredCitationIds.length;
            const traceBadge = getTurnTraceBadge({
              localInference: turn.localAnswer?.inference ?? null,
              cloudInference: turn.cloudResult?.result ?? null,
              restoredSource: turn.restoredSource,
            });
            const badgeClass =
              traceBadge?.tone === 'hybrid'
                ? 'rounded-full border border-sky-500/40 bg-sky-500/15 px-2.5 py-0.5 font-mono text-[10px] font-medium text-sky-200'
                : traceBadge?.tone === 'cloud'
                  ? 'rounded-full border border-sky-500/40 bg-sky-500/15 px-2.5 py-0.5 font-mono text-[10px] font-medium text-sky-300'
                  : 'rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[10px] font-medium text-emerald-300';

            return (
              <article
                key={turn.id}
                aria-label={'Ask turn ' + turn.turnNumber}
                className="space-y-4 rounded-lg border border-slate-800 bg-slate-900/70 p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-800 pb-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-400">
                      <span className="rounded bg-slate-800 px-2 py-0.5 text-slate-200">
                        Turn #{turn.turnNumber}
                      </span>
                      {turn.askedAt !== null && (
                        <span>{new Date(turn.askedAt).toLocaleTimeString()}</span>
                      )}
                      {traceBadge && (
                        <span
                          aria-label={'Trace source: ' + traceBadge.label}
                          className={badgeClass}
                        >
                          {traceBadge.label}
                          {traceBadge.latencySummary ? ' | ' + traceBadge.latencySummary : ''}
                        </span>
                      )}
                      {turn.localAnswer === null && turn.restoredAnswerText === null && (
                        <span className="rounded-full border border-sky-500/40 bg-sky-500/15 px-2 py-0.5 text-[10px] font-medium text-sky-300">
                          Cloud Ask (Egress gated)
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-medium text-slate-100">{turn.question}</p>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                    {citedCount > 0 && (
                      <button
                        type="button"
                        onClick={() => onNavigate('constellation')}
                        className="rounded border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-200 hover:bg-amber-500/20"
                      >
                        View in Constellation
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={improveCloudState.disabled}
                      title={improveCloudState.reason ?? undefined}
                      aria-describedby={
                        improveCloudState.reason ? 'ask-improve-offline-' + turn.id : undefined
                      }
                      onClick={() => void handleImproveWithCloud(turn)}
                      className="rounded border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 text-xs font-medium text-sky-300 hover:bg-sky-500/25 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {turn.cloudResult
                        ? 'Re-run with cloud'
                        : turn.localAnswer ||
                            (turn.restoredAnswerText !== null && turn.restoredSource !== 'IN_CLOUD')
                          ? 'Improve with cloud'
                          : 'Ask cloud again'}
                    </button>
                    {improveCloudState.reason && (
                      <span
                        id={'ask-improve-offline-' + turn.id}
                        className="w-full text-right text-[11px] text-amber-300"
                      >
                        {improveCloudState.reason}
                      </span>
                    )}
                  </div>
                </div>

                {turn.localAnswer && (
                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                      On-Device Answer
                    </h4>
                    <p className="mt-2 whitespace-pre-wrap text-sm text-slate-100">
                      {turn.localAnswer.answer}
                    </p>

                    <CitedChunksList
                      citations={turn.localAnswer.citations}
                      memoryById={memoryById}
                      answeredFromChat={turn.answeredFromChat}
                      onNavigate={onNavigate}
                      onInspectMemory={onInspectMemory}
                    />
                  </div>
                )}

                {!turn.localAnswer && turn.restoredAnswerText !== null && (
                  <div className="space-y-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                          {turn.restoredSource === 'IN_CLOUD'
                            ? 'Cloud Answer (Saved Chat)'
                            : 'On-Device Answer'}
                        </h4>
                        {turn.restoredFlagged && (
                          <span className="rounded-full border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[10px] font-medium text-rose-300">
                            Acknowledged flagged
                          </span>
                        )}
                      </div>
                      <SafeMarkdown
                        text={turn.restoredAnswerText}
                        className="mt-2 space-y-2 text-sm text-slate-100"
                      />
                    </div>

                    {turn.restoredCitationIds.length > 0 && (
                      <div className="space-y-1.5">
                        <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                          Cited Memories ({turn.restoredCitationIds.length})
                        </h4>
                        <ul className="space-y-1.5">
                          {turn.restoredCitationIds.map((memId, idx) => {
                            const mem = memoryById.get(memId);
                            return (
                              <li
                                key={memId}
                                className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800 bg-slate-950 px-3 py-2 text-xs"
                              >
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-mono text-[11px] font-semibold text-sky-300">
                                    [{idx + 1}]
                                  </span>
                                  <span className="font-medium text-slate-100">
                                    {mem ? mem.title : 'Deleted memory'}
                                  </span>
                                  <span className="font-mono text-[11px] text-slate-400">
                                    {memId}
                                  </span>
                                </div>
                                {mem && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onInspectMemory
                                        ? onInspectMemory(memId)
                                        : onNavigate('vault')
                                    }
                                    className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] text-sky-300 hover:bg-slate-800"
                                  >
                                    Inspect in Vault
                                  </button>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    )}

                    {turn.restoredCitationIds.length === 0 && turn.answeredFromChat && (
                      <div className="rounded border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs text-slate-300">
                        Answered from this chat (no notes cited)
                      </div>
                    )}
                  </div>
                )}

                {turn.cloudResult && (
                  <EgressResultView
                    result={turn.cloudResult}
                    isOffline={isOffline}
                    showTrace={false}
                  />
                )}

                {turn.localAnswer === null && turn.cloudCitations.length > 0 && (
                  <CitedChunksList
                    citations={turn.cloudCitations}
                    memoryById={memoryById}
                    onNavigate={onNavigate}
                    onInspectMemory={onInspectMemory}
                  />
                )}

                {turn.localAnswer === null &&
                  turn.restoredAnswerText === null &&
                  turn.cloudCitations.length === 0 &&
                  turn.answeredFromChat && (
                    <div className="rounded border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs text-slate-300">
                      Answered from this chat (no notes cited)
                    </div>
                  )}

                {turn.cloudResult ? (
                  <TracePanel
                    title={
                      turn.localAnswer || turn.restoredAnswerText !== null
                        ? 'Trace Strip (ON_DEVICE -> IN_CLOUD)'
                        : 'Cloud Ask Trace'
                    }
                    inference={turn.cloudResult.result}
                    previousInference={turn.localAnswer?.inference ?? null}
                    citationCount={citedCount}
                    redactedCount={turn.cloudResult.log.redactedCount}
                    isOffline={isOffline}
                  />
                ) : (
                  turn.localAnswer && (
                    <TracePanel
                      title="On-Device Trace"
                      inference={turn.localAnswer.inference}
                      citationCount={turn.localAnswer.citations.length}
                      isOffline={isOffline}
                    />
                  )
                )}
              </article>
            );
          })}

          {lastLocalError && !isBusy && (
            <TracePanel
              title="Failed Local Ask Trace"
              inference={null}
              status="error"
              pendingMode="ONLY_ON_DEVICE"
              errorMessage={lastLocalError.message}
              isOffline={isOffline}
            />
          )}

          {isBusy && pendingQuestion && (
            <section
              aria-label={isAskingLocal ? 'Pending on-device Ask' : 'Preparing Cloud Ask'}
              className="space-y-4 rounded-lg border border-sky-500/40 bg-slate-900/70 p-4"
            >
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-sky-300">
                  {isAskingLocal ? 'Running on-device inference' : 'Scrubbing for Egress Gate'}
                </div>
                <p className="mt-1 text-sm text-slate-100">{pendingQuestion}</p>
                <p className="mt-1 text-xs text-slate-400">
                  {isAskingLocal ? (
                    <>
                      Retrieving top-k local chunks and running{' '}
                      <span className="font-mono text-slate-200">ONLY_ON_DEVICE</span> inference...
                    </>
                  ) : (
                    <>
                      Retrieving eligible local chunks, scrubbing your question locally, and
                      preparing the Egress Gate preview...
                    </>
                  )}
                </p>
              </div>

              <TracePanel
                inference={null}
                status="running"
                pendingMode={isAskingLocal ? 'ONLY_ON_DEVICE' : 'ONLY_IN_CLOUD'}
                isOffline={isOffline}
              />
            </section>
          )}

          <div ref={threadEndRef} aria-hidden="true" />
        </div>
      </section>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-lg border border-amber-500/40 bg-amber-950/30 p-4 text-xs text-amber-200"
        >
          <div className="flex items-start justify-between gap-2">
            <p>{errorMsg}</p>
            <button
              type="button"
              onClick={() => {
                setErrorMsg(null);
                setLastLocalError(null);
                setLastCloudErrorQuestion(null);
              }}
              className="shrink-0 rounded border border-amber-400/50 bg-amber-900/40 px-2.5 py-1 text-[11px] font-medium text-amber-100 hover:bg-amber-800/50"
            >
              Dismiss
            </button>
          </div>
          {onDeviceAI.status === 'ready' && lastLocalError && (
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={onDeviceAI.isEnabling || isBusy}
                onClick={() => {
                  setErrorMsg(null);
                  setLastLocalError(null);
                  void onDeviceAI.enableLocal();
                }}
                className="rounded-md border border-amber-400/50 bg-amber-900/40 px-3 py-1.5 text-xs font-medium text-amber-100 hover:bg-amber-800/50 disabled:opacity-50"
              >
                Enable on-device AI
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void prepareCloudAskForNewTurn(lastLocalError.question)}
                className="rounded-md bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
              >
                Ask with cloud
              </button>
            </div>
          )}
          {onDeviceAI.status === 'ready' &&
            !lastLocalError &&
            (lastCloudErrorQuestion || question.trim()) && (
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void runLocalAsk(lastCloudErrorQuestion ?? question)}
                  className="rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  Ask on-device instead
                </button>
              </div>
            )}
          {onDeviceAI.status !== 'ready' && (
            <div className="mt-2 flex flex-wrap gap-2">
              {onDeviceAI.status === 'needs_download' && (
                <button
                  type="button"
                  disabled={onDeviceAI.isEnabling || isBusy}
                  onClick={() => void onDeviceAI.enableLocal()}
                  className="rounded-md border border-amber-400/50 bg-amber-900/40 px-3 py-1.5 text-xs font-medium text-amber-100 hover:bg-amber-800/50 disabled:opacity-50"
                >
                  Enable on-device AI
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate('vault')}
                className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
              >
                Open Vault
              </button>
              <button
                type="button"
                onClick={() => onNavigate('synthesize')}
                className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
              >
                Safe Copy
              </button>
            </div>
          )}
        </div>
      )}

      {blockedCloudAsk && (
        <section
          role="alert"
          aria-label="Flagged memories acknowledgement for Cloud Ask"
          className="space-y-3 rounded-lg border border-rose-500/40 bg-rose-950/30 p-4 text-xs text-rose-100"
        >
          <div className="font-semibold text-rose-200">
            Flagged memory acknowledgement required
          </div>
          <p className="text-rose-200/90">
            Flagged memories that look like prompt-injection attempts cannot enter the Egress Gate
            without explicit acknowledgement:{' '}
            <span className="font-mono">
              {blockedCloudAsk.flaggedMemoryIds
                .map((id) => {
                  const title = memoryTitles.get(id);
                  return title ? title + ' (' + id + ')' : id;
                })
                .join(', ')}
            </span>
          </p>
          <label className="flex items-start gap-2 text-slate-200">
            <input
              type="checkbox"
              checked={cloudFlagAckChecked}
              onChange={(e) => setCloudFlagAckChecked(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              I acknowledge these memories are flagged and want to review their sanitized copies in
              the Egress Gate.
            </span>
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!cloudFlagAckChecked || isBusy}
              onClick={handleAcknowledgeBlockedCloudAsk}
              className="rounded-md bg-rose-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-rose-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Acknowledge and open Egress Gate
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={handleSkipFlaggedInCloudAsk}
              className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
            >
              Ask without flagged memories
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => {
                if (blockedCloudAsk.mode === 'new_turn') {
                  setQuestion((prev) => nextQuestionAfterAskAbort(prev, blockedCloudAsk.question));
                }
                setBlockedCloudAsk(null);
                setCloudFlagAckChecked(false);
              }}
              className="rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
          </div>
        </section>
      )}

      {isChatFull && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-950/30 px-4 py-3 text-xs text-amber-200"
        >
          <span>This chat is full. Start a new chat</span>
          <button
            type="button"
            onClick={handleNewChat}
            className="rounded-md bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400"
          >
            Start a new chat
          </button>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="space-y-3 rounded-lg border border-slate-800 bg-slate-900/70 p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <label htmlFor="ask-question-input" className="font-medium text-slate-300">
            Question
          </label>
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
            {!hasLoadedMemories ? (
              <span role="status">Loading local memories...</span>
            ) : (
              <>
                <span>
                  {memorySummary.eligibleCount} eligible local memor
                  {memorySummary.eligibleCount === 1 ? 'y' : 'ies'}
                </span>
                {memorySummary.flaggedCount > 0 && (
                  <>
                    <span>|</span>
                    <button
                      type="button"
                      onClick={() => onNavigate('vault')}
                      className="text-rose-300 hover:underline"
                    >
                      {memorySummary.flaggedCount} flagged excluded
                    </button>
                  </>
                )}
                {memorySummary.totalCount === 0 && (
                  <>
                    <span>|</span>
                    <button
                      type="button"
                      onClick={() => onNavigate('capture')}
                      className="text-sky-300 hover:underline"
                    >
                      Capture a memory
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        </div>

        <textarea
          id="ask-question-input"
          ref={questionInputRef}
          rows={2}
          disabled={composerState.inputDisabled}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={handleQuestionKeyDown}
          placeholder={
            isChatFull
              ? 'This chat is full. Start a new chat to keep asking.'
              : isBusy
                ? 'Type your next question while this answer finishes...'
                : 'Ask a question about your local memories...'
          }
          className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 disabled:opacity-60"
        />

        <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800/80 bg-slate-950/60 px-3 py-2 text-xs">
          <label className="flex items-center gap-2 text-slate-200">
            <input
              type="checkbox"
              checked={cloudByDefault}
              disabled={isBusy}
              onChange={(e) => handleToggleCloudDefault(e.target.checked)}
            />
            <span>Use cloud answers by default</span>
          </label>
          <span className="text-[11px] text-slate-400">
            Off by default (Nano-first). Cloud answers always scrub locally and open the Egress
            Gate, falling back to Nano when offline.
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {routeTarget === 'checking' && (
              <button
                type="button"
                disabled
                className="rounded-md border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-300 opacity-60"
              >
                Checking on-device AI...
              </button>
            )}

            {(routeTarget === 'local' || routeTarget === 'local_fallback') && (
              <>
                <button
                  type="submit"
                  disabled={composerState.submitDisabled}
                  className="rounded-md bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  {isAskingLocal
                    ? 'Asking on-device...'
                    : routeTarget === 'local_fallback'
                      ? 'Ask on-device (offline fallback)'
                      : 'Ask on-device'}
                </button>
                {routeTarget === 'local_fallback' && (
                  <span className="text-xs text-amber-300">
                    Offline: cloud-by-default is falling back to local Gemini Nano.
                  </span>
                )}
              </>
            )}

            {routeTarget === 'cloud' && (
              <>
                <button
                  type="submit"
                  disabled={composerState.submitDisabled}
                  className="rounded-md bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
                >
                  {isPreparingCloud ? 'Preparing Egress Gate...' : 'Ask with cloud'}
                </button>

                {onDeviceAI.status === 'needs_download' && (
                  <button
                    type="button"
                    disabled={onDeviceAI.isEnabling || isBusy}
                    onClick={() => void onDeviceAI.enableLocal()}
                    className="rounded-md border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
                  >
                    Enable on-device AI
                  </button>
                )}

                {onDeviceAI.status === 'unavailable' && (
                  <span className="text-xs text-slate-400">
                    Local Ask is unavailable on this device. Your question and retrieved chunks are
                    scrubbed locally and opened in the Egress Gate before anything leaves.
                  </span>
                )}

                {onDeviceAI.status === 'downloading' && (
                  <span className="text-xs text-slate-400">
                    On-device AI is downloading. You can use Ask with cloud through the Egress Gate
                    in the meantime.
                  </span>
                )}

                {isOffline && (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-amber-200">
                    <span>
                      Offline: Cloud Ask needs an internet connection, while offline Ask needs
                      on-device Gemini Nano.
                    </span>
                    {onDeviceAI.status === 'needs_download' && (
                      <button
                        type="button"
                        disabled={onDeviceAI.isEnabling || isBusy}
                        onClick={() => void onDeviceAI.enableLocal()}
                        className="rounded border border-amber-400/50 bg-amber-900/40 px-2 py-0.5 text-[11px] font-medium text-amber-100 hover:bg-amber-800/50 disabled:opacity-50"
                      >
                        Enable on-device AI
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onNavigate('vault')}
                      className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] text-slate-200 hover:bg-slate-700"
                    >
                      Open Vault
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('synthesize')}
                      className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] text-slate-200 hover:bg-slate-700"
                    >
                      Safe Copy
                    </button>
                  </div>
                )}
              </>
            )}
          </div>

          <span className="text-[11px] text-slate-500">
            Enter to submit, Shift+Enter for newline
          </span>
        </div>
      </form>

      {cloudGate && (
        <EgressGatePreview
          preview={cloudGate.preview}
          purpose="cloud_ask"
          isOffline={isOffline}
          memoryTitles={memoryTitles}
          questionRulesOnly={onDeviceAI.status !== 'ready'}
          onPreviewUpdate={(next) =>
            setCloudGate((prev) =>
              prev && prev.preview.draftId === next.draftId ? { ...prev, preview: next } : prev
            )
          }
          onApproved={(res) => {
            const approvedGate = cloudGate;
            setCloudGate(null);
            setErrorMsg(null);
            setLastLocalError(null);
            setLastCloudErrorQuestion(null);
            onLastAskCitationsChange?.(uniqueCitedMemoryIds(approvedGate.citations));

            if (approvedGate.mode === 'new_turn') {
              const answeredFromChat = isChatOnlyCloudPayload(
                res.log.payload,
                approvedGate.citations.length
              );
              const turnNumber = nextTurnNumberRef.current++;
              const newTurn: AskTurn = {
                id: 'turn-' + turnNumber + '-' + Date.now(),
                turnNumber,
                question: approvedGate.question,
                askedAt: Date.now(),
                localAnswer: null,
                restoredAnswerText: null,
                restoredCitationIds: [],
                restoredSource: null,
                hasFlaggedMemory: approvedGate.hasFlaggedMemory,
                answeredFromChat,
                cloudCitations: approvedGate.citations,
                cloudResult: res,
              };
              setTurns((prev) => [...prev, newTurn]);
              setActiveChatId(readActiveChatId(ask));
              void refreshChats();
              setLiveAnnouncement(
                buildAnswerAnnouncement({
                  turnNumber,
                  source: res.result.inferenceSource ?? 'IN_CLOUD',
                  citationCount: approvedGate.citations.length,
                  answeredFromChat,
                  answerText: res.answer.text,
                })
              );
              return;
            }

            const targetTurn = turns.find((item) => item.id === approvedGate.turnId);
            setTurns((prev) =>
              prev.map((item) => {
                if (item.id !== approvedGate.turnId) {
                  return item;
                }
                const turnCitedCount =
                  (item.localAnswer?.citations.length ?? item.cloudCitations.length) ||
                  item.restoredCitationIds.length;
                return {
                  ...item,
                  cloudResult: res,
                  hasFlaggedMemory: item.hasFlaggedMemory || approvedGate.hasFlaggedMemory,
                  answeredFromChat:
                    turnCitedCount === 0
                      ? item.answeredFromChat || isChatOnlyCloudPayload(res.log.payload, 0)
                      : false,
                };
              })
            );
            setActiveChatId(readActiveChatId(ask));
            void refreshChats();
            setLiveAnnouncement(
              buildAnswerAnnouncement({
                turnNumber: targetTurn?.turnNumber ?? turns.length,
                source: res.result.inferenceSource ?? 'IN_CLOUD',
                improved: true,
                citationCount: approvedGate.citations.length,
                answerText: res.answer.text,
              })
            );
          }}
          onCancel={() => {
            if (cloudGate.mode === 'new_turn') {
              setQuestion((prev) => nextQuestionAfterAskAbort(prev, cloudGate.question));
            }
            setCloudGate(null);
          }}
        />
      )}
        </div>
      </div>
    </div>
  );
}
