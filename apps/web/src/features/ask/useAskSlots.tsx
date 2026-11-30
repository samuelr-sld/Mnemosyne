import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Citation, EgressPrepared, EgressResult, MemoryItem } from '@hybrid/contracts';
import type { OnDeviceAIState } from '../../app/onDeviceAI';
import type { AppRoute } from '../../app/router';
import { useServices } from '../../app/services';
import { Button, Details, type ComposerProps } from '../../components/ui';
import { TracePanel } from '../trace/TracePanel';
import type { AskFallbackReason } from '../trace/traceHelpers';
import { AskTurnCard, QuestionBubble, type AskTurn } from './AskTurnCard';
import {
  buildAnswerAnnouncement,
  deleteSavedChat,
  getAskComposerState,
  getImproveWithCloudState,
  hasPriorGroundedTurn,
  isChatFullError,
  isChatOnlyCloudPayload,
  listSavedChats,
  nextQuestionAfterAskAbort,
  nextQuestionAfterAskStart,
  normalizeAskQuestion,
  openSavedChat,
  pendingDecisionsNotice,
  readActiveChatId,
  readAskHistory,
  readAskLimits,
  readAskTurnsLeft,
  resolveAskRoute,
  summarizeAskMemories,
  uniqueCitedMemoryIds,
  type SavedChat,
  type SavedChatSummary,
} from './askHelpers';
import { ChatListPanel } from './ChatListPanel';
import { OnDeviceAIPanel } from './OnDeviceAIPanel';

export interface AskSlotsProps {
  initialAskQuery?: string;
  onConsumeAskFragment?: () => void;
  isOffline: boolean;
  onDeviceAI: OnDeviceAIState;
  onNavigate: (route: AppRoute) => void;
  /** The source card deep link: opens the note in Brain, focused. */
  onOpenMemoryInBrain?: (memoryId: string) => void;
  onLastAskCitationsChange?: (memoryIds: string[]) => void;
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

interface CloudSend {
  mode: 'new_turn' | 'improve_turn';
  turnId: string | null;
  question: string;
  citations: Citation[];
  memoryIds: string[];
  hasFlaggedMemory: boolean;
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

export interface AskSlots {
  /** Undefined while there is nothing to show, so Home keeps its greeting. */
  streamSlot: ReactNode | undefined;
  chatHistorySlot: ReactNode;
  composerProps: ComposerProps;
}

export function useAskSlots({
  initialAskQuery,
  onConsumeAskFragment,
  isOffline,
  onDeviceAI,
  onNavigate,
  onOpenMemoryInBrain,
  onLastAskCitationsChange,
}: AskSlotsProps): AskSlots {
  const { ask, egress, inbox, memory } = useServices();
  const [pendingDecisionCount, setPendingDecisionCount] = useState(0);
  // Lives as long as the app is open: a reload shows the notice again.
  const [isDecisionNoticeDismissed, setDecisionNoticeDismissed] = useState(false);
  const [question, setQuestion] = useState(() => initialAskQuery || '');
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [hasLoadedMemories, setHasLoadedMemories] = useState(false);
  const [turns, setTurns] = useState<AskTurn[]>([]);
  const [chats, setChats] = useState<SavedChatSummary[]>([]);
  const [isLoadingChats, setIsLoadingChats] = useState(true);
  const [activeChatId, setActiveChatId] = useState<string | null>(() => readActiveChatId(ask));
  const [blockedCloudAsk, setBlockedCloudAsk] = useState<BlockedCloudAskState | null>(null);
  const [cloudFlagAckChecked, setCloudFlagAckChecked] = useState(false);
  const [isAskingLocal, setIsAskingLocal] = useState(false);
  const [isPreparingCloud, setIsPreparingCloud] = useState(false);
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [lastLocalError, setLastLocalError] = useState<LocalAskErrorState | null>(null);
  const [lastCloudErrorQuestion, setLastCloudErrorQuestion] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorDetail, setErrorDetail] = useState<string | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');

  const mountedRef = useRef(true);
  const memorySeqRef = useRef(0);
  const askSeqRef = useRef(0);
  const chatListSeqRef = useRef(0);
  const chatOpSeqRef = useRef(0);
  const nextTurnNumberRef = useRef(1);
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
    let latest = 0;
    let active = true;
    const load = async () => {
      const seq = ++latest;
      try {
        // Optional in the contract: the mock inbox does not have it yet (012).
        const list = await inbox.pendingDecisions?.();
        if (active && seq === latest) {
          setPendingDecisionCount(list?.length ?? 0);
        }
      } catch {
        // The notice is a shortcut only; the Inbox still lists what is waiting.
      }
    };
    void load();
    const unsubscribe = inbox.subscribe?.(() => void load());
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [inbox]);

  useEffect(() => {
    if (initialAskQuery) {
      setQuestion(initialAskQuery);
      onConsumeAskFragment?.();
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
    isOffline,
  });

  const isBusy = isAskingLocal || isPreparingCloud;
  const { maxChatTurns, historyTurns } = readAskLimits(ask);
  const turnsRemaining = readAskTurnsLeft(ask, turns.length);
  const usedTurns = Math.min(maxChatTurns, Math.max(0, maxChatTurns - turnsRemaining));
  const isChatFull = turnsRemaining === 0;
  const composerState = getAskComposerState({ isBusy, isChatFull, routeTarget });
  const improveCloudState = getImproveWithCloudState({ isBusy, isOffline });

  function clearPendingAndAlertState() {
    setBlockedCloudAsk(null);
    setCloudFlagAckChecked(false);
    setIsAskingLocal(false);
    setIsPreparingCloud(false);
    setPendingQuestion(null);
    setLastLocalError(null);
    setLastCloudErrorQuestion(null);
    setErrorMsg(null);
    setErrorDetail(null);
  }

  function handleNewChat() {
    askSeqRef.current++;
    chatOpSeqRef.current++;
    nextTurnNumberRef.current = 1;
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
      setErrorMsg('That saved chat could not be opened.');
      setErrorDetail(err instanceof Error ? err.message : null);
    }
  }

  async function handleDeleteChat(id: string) {
    const opSeq = ++chatOpSeqRef.current;
    const wasActive = id === activeChatId || id === readActiveChatId(ask);
    if (wasActive) {
      askSeqRef.current++;
      nextTurnNumberRef.current = 1;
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
      setErrorMsg('That saved chat could not be deleted.');
      setErrorDetail(err instanceof Error ? err.message : null);
    }
  }

  // `fallback` marks a question that was meant for the cloud; its reply line says why it ran here.
  async function runLocalAsk(questionOverride?: string, fallback?: AskFallbackReason) {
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
        fallback,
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
        setErrorMsg('Your device could not answer. Try again.');
        setErrorDetail(message);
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

  function discardDraft(prepared: EgressPrepared) {
    if (prepared.status === 'ready') {
      egress.cancel(prepared.preview.draftId);
    }
  }

  // Contract change 011: a ready cloud Ask is sent at once. A flagged memory is 'blocked' until acknowledged.
  async function sendCloud(send: CloudSend, draftId: string, seq: number) {
    let res: EgressResult;
    try {
      res = await egress.approve(draftId);
    } catch (err) {
      egress.cancel(draftId);
      throw err;
    }
    if (!mountedRef.current) {
      return;
    }
    if (seq !== askSeqRef.current) {
      // The user moved on while it was in flight. The service saved it to the chat it was asked in.
      void refreshChats();
      return;
    }
    applyCloudAnswer(send, res);
  }

  function applyCloudAnswer(send: CloudSend, res: EgressResult) {
    setErrorMsg(null);
    setLastLocalError(null);
    setLastCloudErrorQuestion(null);
    onLastAskCitationsChange?.(uniqueCitedMemoryIds(send.citations));

    if (send.mode === 'new_turn') {
      const answeredFromChat = isChatOnlyCloudPayload(
        res.log.payload,
        send.citations.length
      );
      const turnNumber = nextTurnNumberRef.current++;
      const newTurn: AskTurn = {
        id: 'turn-' + turnNumber + '-' + Date.now(),
        turnNumber,
        question: send.question,
        askedAt: Date.now(),
        localAnswer: null,
        restoredAnswerText: null,
        restoredCitationIds: [],
        restoredSource: null,
        hasFlaggedMemory: send.hasFlaggedMemory,
        answeredFromChat,
        cloudCitations: send.citations,
        cloudResult: res,
      };
      setTurns((prev) => [...prev, newTurn]);
      setActiveChatId(readActiveChatId(ask));
      void refreshChats();
      setLiveAnnouncement(
        buildAnswerAnnouncement({
          turnNumber,
          source: res.result.inferenceSource ?? 'IN_CLOUD',
          citationCount: send.citations.length,
          answeredFromChat,
          answerText: res.answer.text,
        })
      );
      return;
    }

    const targetTurn = turns.find((item) => item.id === send.turnId);
    setTurns((prev) =>
      prev.map((item) => {
        if (item.id !== send.turnId) {
          return item;
        }
        const turnCitedCount =
          (item.localAnswer?.citations.length ?? item.cloudCitations.length) ||
          item.restoredCitationIds.length;
        return {
          ...item,
          cloudResult: res,
          hasFlaggedMemory: item.hasFlaggedMemory || send.hasFlaggedMemory,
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
        citationCount: send.citations.length,
        answerText: res.answer.text,
      })
    );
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
        discardDraft(prepared);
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

      await sendCloud(
        {
          mode: 'new_turn',
          turnId: null,
          question: trimmed,
          citations,
          memoryIds,
          hasFlaggedMemory: Boolean(acknowledgedFlagged && acknowledgedFlagged.length > 0),
        },
        prepared.preview.draftId,
        seq
      );
    } catch (err) {
      if (!mountedRef.current || seq !== askSeqRef.current) {
        return;
      }
      if (isChatFullError(err)) {
        setErrorMsg('This chat is full. Start a new chat.');
        setLastCloudErrorQuestion(null);
        void refreshChats();
      } else if (onDeviceAI.status === 'ready') {
        void runLocalAsk(trimmed, navigator.onLine === false ? 'offline' : 'cloud_failed');
      } else {
        setLastCloudErrorQuestion(trimmed);
        setErrorMsg('The cloud request failed.');
        setErrorDetail(err instanceof Error ? err.message : null);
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
        discardDraft(prepared);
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

      await sendCloud(
        {
          mode: 'improve_turn',
          turnId: turn.id,
          question: turn.question,
          citations,
          memoryIds,
          hasFlaggedMemory: Boolean(acknowledgedFlagged && acknowledgedFlagged.length > 0),
        },
        prepared.preview.draftId,
        seq
      );
    } catch (err) {
      if (!mountedRef.current || seq !== askSeqRef.current) {
        return;
      }
      setErrorMsg('The cloud request failed.');
      setErrorDetail(err instanceof Error ? err.message : null);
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
    if (routeTarget === 'local_fallback') {
      void runLocalAsk(undefined, 'offline');
      return;
    }
    void prepareCloudAskForNewTurn();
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

  const emptyVault = hasLoadedMemories && memorySummary.totalCount === 0;
  const allFlagged =
    hasLoadedMemories && memorySummary.totalCount > 0 && memorySummary.eligibleCount === 0;
  const showAIPanel = onDeviceAI.status === 'downloading' || Boolean(onDeviceAI.error);
  const hasStream =
    turns.length > 0 ||
    isBusy ||
    Boolean(lastLocalError || errorMsg || blockedCloudAsk) ||
    isChatFull ||
    showAIPanel;

  const streamSlot = hasStream ? (
    <div className="space-y-4 tabular-nums">
      {showAIPanel && (
        <OnDeviceAIPanel ai={onDeviceAI} isOffline={isOffline} onNavigate={onNavigate} />
      )}

      <section aria-label="Conversation messages" className="space-y-6">
        {turns.map((turn) => (
          <AskTurnCard
            key={turn.id}
            turn={turn}
            memoryById={memoryById}
            memoriesLoaded={hasLoadedMemories}
            isOffline={isOffline}
            improveState={improveCloudState}
            onImprove={() => void handleImproveWithCloud(turn)}
            onNavigate={onNavigate}
            onOpenMemory={onOpenMemoryInBrain}
          />
        ))}

        {lastLocalError && !isBusy && (
          <Details summary="Details of the failed answer">
            <TracePanel
              title="Failed Local Ask Trace"
              inference={null}
              status="error"
              pendingMode="ONLY_ON_DEVICE"
              errorMessage={lastLocalError.message}
              isOffline={isOffline}
            />
          </Details>
        )}

        {isBusy && pendingQuestion && (
          <section
            aria-label={isAskingLocal ? 'Pending on-device Ask' : 'Pending Cloud Ask'}
            className="space-y-3"
          >
            <QuestionBubble question={pendingQuestion} />
            <p role="status" className="text-sm text-[var(--color-text-muted)]">
              {isAskingLocal
                ? 'Answering on your device...'
                : 'Hiding private info, then asking the cloud...'}
            </p>
            <Details summary="Details">
              <TracePanel
                inference={null}
                status="running"
                pendingMode={isAskingLocal ? 'ONLY_ON_DEVICE' : 'ONLY_IN_CLOUD'}
                isOffline={isOffline}
              />
            </Details>
          </section>
        )}
        <div ref={threadEndRef} aria-hidden="true" />
      </section>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-[var(--radius-lg)] border border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] p-4 text-xs text-[var(--color-warning)]"
        >
          <div className="flex items-start justify-between gap-2">
            <p>{errorMsg}</p>
            <Button variant="secondary" size="sm"
              onClick={() => {
                setErrorMsg(null);
                setLastLocalError(null);
                setLastCloudErrorQuestion(null);
                setErrorDetail(null);
              }} className="shrink-0"
            >
              Dismiss
            </Button>
          </div>
          {errorDetail && (
            <Details summary="Details" className="mt-2">
              <p className="break-all font-mono">{errorDetail}</p>
            </Details>
          )}
          {onDeviceAI.status === 'ready' && lastLocalError && (
            <div className="mt-2 flex flex-wrap gap-2">
              <Button variant="secondary" size="sm"
                disabled={onDeviceAI.isEnabling || isBusy}
                onClick={() => {
                  setErrorMsg(null);
                  setLastLocalError(null);
                  void onDeviceAI.enableLocal();
                }}
              >
                Enable on-device AI
              </Button>
              <Button variant="primary" size="sm"
                disabled={isBusy}
                onClick={() => void prepareCloudAskForNewTurn(lastLocalError.question)}
              >
                Ask
              </Button>
            </div>
          )}
          {onDeviceAI.status === 'ready' &&
            !lastLocalError &&
            (lastCloudErrorQuestion || question.trim()) && (
              <div className="mt-2 flex flex-wrap gap-2">
                <Button variant="primary" size="sm"
                  disabled={isBusy}
                  onClick={() => void runLocalAsk(lastCloudErrorQuestion ?? question)}
                >
                  Ask on-device instead
                </Button>
              </div>
            )}
          {onDeviceAI.status !== 'ready' && (
            <div className="mt-2 flex flex-wrap gap-2">
              {onDeviceAI.status === 'needs_download' && (
                <Button variant="secondary" size="sm"
                  disabled={onDeviceAI.isEnabling || isBusy}
                  onClick={() => void onDeviceAI.enableLocal()}
                >
                  Enable on-device AI
                </Button>
              )}
              <Button variant="secondary" size="sm"
                onClick={() => onNavigate('vault')}
              >
                Open Brain list
              </Button>
              <Button variant="secondary" size="sm"
                onClick={() => onNavigate('synthesize')}
              >
                Safe Copy
              </Button>
            </div>
          )}
        </div>
      )}

      {blockedCloudAsk && (
        <section
          role="alert"
          aria-label="Flagged memories acknowledgement for Cloud Ask"
          className="space-y-3 rounded-[var(--radius-lg)] border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] p-4 text-xs text-[var(--color-danger)]"
        >
          <div className="font-semibold text-[var(--color-danger)]">
            Flagged memory acknowledgement required
          </div>
          <p className="text-[var(--color-danger)]">
            These notes contain text that tries to give the AI instructions. They are only sent
            if you confirm:{' '}
            <span className="font-semibold">
              {blockedCloudAsk.flaggedMemoryIds
                .map((id) => memoryTitles.get(id) ?? id)
                .join(', ')}
            </span>
          </p>
          <label className="flex items-start gap-2 text-[var(--color-text)]">
            <input
              type="checkbox"
              checked={cloudFlagAckChecked}
              onChange={(e) => setCloudFlagAckChecked(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              I know these notes are flagged. Send their safe copies to the cloud with my question.
            </span>
          </label>
          <Details summary="Details">
            <p className="break-all font-mono">{blockedCloudAsk.flaggedMemoryIds.join(', ')}</p>
          </Details>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" size="sm"
              disabled={!cloudFlagAckChecked || isBusy}
              onClick={handleAcknowledgeBlockedCloudAsk}
            >
              Confirm and send
            </Button>
            <Button variant="secondary" size="sm"
              disabled={isBusy}
              onClick={handleSkipFlaggedInCloudAsk}
            >
              Ask without flagged memories
            </Button>
            <Button variant="secondary" size="sm"
              disabled={isBusy}
              onClick={() => {
                if (blockedCloudAsk.mode === 'new_turn') {
                  setQuestion((prev) => nextQuestionAfterAskAbort(prev, blockedCloudAsk.question));
                }
                setBlockedCloudAsk(null);
                setCloudFlagAckChecked(false);
              }}
            >
              Cancel
            </Button>
          </div>
        </section>
      )}

      {isChatFull && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] px-4 py-3 text-sm text-[var(--color-warning)]"
        >
          <span>This chat is full. Start a new chat</span>
          <Button variant="primary" size="sm" onClick={handleNewChat}>
            Start a new chat
          </Button>
        </div>
      )}

    </div>
  ) : undefined;

  const topRow = (
    <>
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {liveAnnouncement}
      </div>
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {pendingDecisionCount > 0 && !isDecisionNoticeDismissed && (
          <span className="flex basis-full items-center justify-between gap-2">
            <Button variant="ghost" size="sm" onClick={() => onNavigate('inbox')}>
              {pendingDecisionsNotice(pendingDecisionCount)}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              aria-label="Dismiss the pending decisions notice"
              onClick={() => {
                setDecisionNoticeDismissed(true);
                questionInputRef.current?.focus();
              }}
            >
              Dismiss
            </Button>
          </span>
        )}
        {turns.length > 0 && (
          <span title={'The model reads the last ' + historyTurns + ' answers that used notes.'}>
            {usedTurns} of {maxChatTurns} turns
          </span>
        )}
        {!hasLoadedMemories && <span role="status">Loading your notes...</span>}
        {emptyVault && (
          <Button variant="ghost" size="sm" onClick={() => onNavigate('capture')}>
            No saved notes yet. Capture a memory
          </Button>
        )}
        {memorySummary.flaggedCount > 0 && (
          <Button variant="ghost" size="sm" onClick={() => onNavigate('vault')}>
            {allFlagged
              ? 'All notes are flagged and left out. Review them'
              : memorySummary.flaggedCount + ' flagged left out. Review'}
          </Button>
        )}
        {routeTarget === 'checking' && <span>Checking on-device AI...</span>}
        {routeTarget === 'local_fallback' && (
          <span className="text-[var(--color-warning)]">Offline: answering on your device.</span>
        )}
        {onDeviceAI.status === 'needs_download' && (
          <Button
            variant="secondary"
            size="sm"
            disabled={onDeviceAI.isEnabling || isBusy}
            onClick={() => void onDeviceAI.enableLocal()}
          >
            Enable on-device AI
          </Button>
        )}
        {onDeviceAI.status === 'unavailable' && (
          <span>On-device AI is not available here, so names in your question may not be hidden.</span>
        )}
        {routeTarget === 'cloud' && isOffline && (
          <>
            <span className="text-[var(--color-warning)]">
              Offline: cloud answers need a connection.
            </span>
            <Button variant="ghost" size="sm" onClick={() => onNavigate('synthesize')}>
              Safe Copy still works
            </Button>
          </>
        )}
      </span>
    </>
  );

  const composerProps: ComposerProps = {
    inputId: 'ask-question-input',
    inputLabel: 'Question',
    inputRef: questionInputRef,
    value: question,
    onChange: setQuestion,
    onSubmit: submitCurrentQuestion,
    disabled: composerState.inputDisabled,
    disabledReason: isChatFull ? 'This chat is full. Start a new chat to keep asking.' : undefined,
    submitDisabled: composerState.submitDisabled,
    isSubmitting: isBusy,
    submitLabel: 'Ask',
    placeholder: isBusy
      ? 'Type your next question while this answer finishes...'
      : 'Ask about your notes...',
    topRow,
  };

  const chatHistorySlot = (
    <ChatListPanel
      chats={chats}
      activeChatId={activeChatId}
      maxChatTurns={maxChatTurns}
      isLoading={isLoadingChats}
      onNewChat={() => {
        handleNewChat();
        onNavigate('home');
      }}
      onSelectChat={(id) => {
        onNavigate('home');
        void handleOpenChat(id);
      }}
      onDeleteChat={(id) => void handleDeleteChat(id)}
    />
  );

  return { streamSlot, chatHistorySlot, composerProps };
}
