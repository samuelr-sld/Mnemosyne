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
  EgressPreview,
  EgressResult,
  LocalStatus,
  MemoryItem,
} from '@hybrid/contracts';
import type { OnDeviceAIState } from '../../app/onDeviceAI';
import type { AppRoute } from '../../app/router';
import { useServices } from '../../app/services';
import { EgressGatePreview, EgressResultView } from '../../components/EgressGatePreview';
import { TracePanel } from '../trace/TracePanel';
import {
  normalizeAskQuestion,
  STARTER_QUESTIONS,
  summarizeAskMemories,
  uniqueCitedMemoryIds,
} from './askHelpers';
import { CitedChunksList } from './CitedChunksList';
import { OnDeviceAIPanel } from './OnDeviceAIPanel';

interface AskViewProps {
  initialAskQuery: string;
  onConsumeAskFragment: () => void;
  isOffline: boolean;
  onDeviceAI: OnDeviceAIState;
  onNavigate: (route: AppRoute) => void;
}

interface CloudAskStubState {
  question: string;
  reason: Exclude<LocalStatus, 'ready'> | 'local_error';
  offlineAtSubmit: boolean;
}

interface AskTurn {
  id: string;
  turnNumber: number;
  question: string;
  askedAt: number;
  localAnswer: AskAnswer;
  cloudResult: EgressResult | null;
}

interface CloudGateState {
  turnId: string;
  preview: EgressPreview;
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
}: AskViewProps) {
  const { ask, egress, memory } = useServices();
  const [question, setQuestion] = useState(() => initialAskQuery || '');
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [hasLoadedMemories, setHasLoadedMemories] = useState(false);
  const [turns, setTurns] = useState<AskTurn[]>([]);
  const [cloudGate, setCloudGate] = useState<CloudGateState | null>(null);
  const [cloudAskStub, setCloudAskStub] = useState<CloudAskStubState | null>(null);
  const [isAskingLocal, setIsAskingLocal] = useState(false);
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [lastLocalError, setLastLocalError] = useState<LocalAskErrorState | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const memorySeqRef = useRef(0);
  const askSeqRef = useRef(0);
  const nextTurnNumberRef = useRef(1);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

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

  useEffect(() => {
    if (onDeviceAI.status === 'ready') {
      setCloudAskStub((prev) => (prev?.reason === 'local_error' ? prev : null));
    }
  }, [onDeviceAI.status]);

  const memoryById = useMemo(
    () => new Map(memories.map((item) => [item.id, item])),
    [memories]
  );

  const memorySummary = useMemo(() => summarizeAskMemories(memories), [memories]);

  function closeActiveCloudGate() {
    setCloudGate((prev) => {
      if (prev) {
        egress.cancel(prev.preview.draftId);
      }
      return null;
    });
  }

  function handleNewChat() {
    askSeqRef.current++;
    nextTurnNumberRef.current = 1;
    closeActiveCloudGate();
    ask.newConversation();
    setTurns([]);
    setCloudAskStub(null);
    setIsAskingLocal(false);
    setPendingQuestion(null);
    setLastLocalError(null);
    setErrorMsg(null);
  }

  async function runLocalAsk(questionOverride?: string) {
    const trimmed = normalizeAskQuestion(questionOverride ?? question);
    if (!trimmed) {
      setErrorMsg('Enter a question before asking.');
      return;
    }

    const seq = ++askSeqRef.current;
    closeActiveCloudGate();
    setErrorMsg(null);
    setLastLocalError(null);
    setCloudAskStub(null);
    setPendingQuestion(trimmed);
    setIsAskingLocal(true);

    try {
      const res = await ask.askLocal(trimmed);
      if (!mountedRef.current || seq !== askSeqRef.current) {
        return;
      }
      const turnNumber = nextTurnNumberRef.current++;
      const newTurn: AskTurn = {
        id: 'turn-' + turnNumber + '-' + Date.now(),
        turnNumber,
        question: trimmed,
        askedAt: Date.now(),
        localAnswer: res,
        cloudResult: null,
      };
      setTurns((prev) => [newTurn, ...prev]);
      setQuestion('');
    } catch (err) {
      if (!mountedRef.current || seq !== askSeqRef.current) {
        return;
      }
      const message = err instanceof Error ? err.message : 'Local Ask failed.';
      setErrorMsg(message);
      setLastLocalError({ question: trimmed, message });
    } finally {
      if (mountedRef.current && seq === askSeqRef.current) {
        setIsAskingLocal(false);
        setPendingQuestion(null);
      }
    }
  }

  function handleCloudAskStub(
    reason?: CloudAskStubState['reason'],
    questionOverride?: string
  ) {
    const trimmed = normalizeAskQuestion(questionOverride ?? question);
    if (!trimmed) {
      setErrorMsg('Enter a question before asking.');
      return;
    }
    const statusReason =
      reason ??
      (onDeviceAI.status === 'ready' || onDeviceAI.status === null
        ? 'unavailable'
        : onDeviceAI.status);
    setErrorMsg(null);
    closeActiveCloudGate();
    // P1-FE-03: stubbed until P2-FE-02 wires Cloud Ask through EgressService.prepare() and the Egress Gate modal.
    setCloudAskStub({
      question: trimmed,
      reason: statusReason,
      offlineAtSubmit: isOffline,
    });
  }

  function submitCurrentQuestion() {
    if (isAskingLocal) {
      return;
    }
    if (onDeviceAI.status === 'ready') {
      void runLocalAsk();
      return;
    }
    if (onDeviceAI.status === null) {
      return;
    }
    handleCloudAskStub(onDeviceAI.status);
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    submitCurrentQuestion();
  }

  function handleQuestionKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitCurrentQuestion();
    }
  }

  async function handleCloudAsk(turnId: string, turnQuestion: string, memoryIds: string[]) {
    setErrorMsg(null);
    setCloudAskStub(null);
    closeActiveCloudGate();
    try {
      const prepared = await egress.prepare({
        purpose: 'cloud_ask',
        prompt: turnQuestion,
        memoryIds,
      });
      if (!mountedRef.current) {
        return;
      }
      if (prepared.status === 'blocked') {
        setErrorMsg('Blocked by flagged memories: ' + prepared.flaggedMemoryIds.join(', '));
        return;
      }
      setCloudGate({ turnId, preview: prepared.preview });
    } catch (err) {
      if (mountedRef.current) {
        setErrorMsg(err instanceof Error ? err.message : 'Cloud Ask gate failed.');
      }
    }
  }

  return (
    <div className="space-y-6">
      <OnDeviceAIPanel
        ai={onDeviceAI}
        isOffline={isOffline}
        onNewChat={handleNewChat}
        onNavigate={onNavigate}
      />

      <form
        onSubmit={handleSubmit}
        className="space-y-3 rounded-lg border border-slate-800 bg-slate-900/70 p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-medium text-slate-300">Question</span>
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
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
          </div>
        </div>

        <label className="block text-xs">
          <span className="sr-only">Question</span>
          <textarea
            rows={2}
            disabled={isAskingLocal}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={handleQuestionKeyDown}
            placeholder="Ask a question about your local memories..."
            className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 disabled:opacity-60"
          />
        </label>

        {turns.length === 0 && !isAskingLocal && memorySummary.eligibleCount > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-[11px] text-slate-400">Try:</span>
            {STARTER_QUESTIONS.map((starter) => (
              <button
                key={starter}
                type="button"
                onClick={() => setQuestion(starter)}
                className="rounded-full border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-slate-300 hover:border-slate-600 hover:bg-slate-800"
              >
                {starter}
              </button>
            ))}
          </div>
        )}

        {hasLoadedMemories &&
          turns.length === 0 &&
          !isAskingLocal &&
          memorySummary.totalCount === 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800 bg-slate-950/80 px-3 py-2 text-xs text-slate-300">
              <span>
                Your local Vault is empty. Capture a note, code snippet, text file, or link first so
                Ask can retrieve and cite your local chunks.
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

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {onDeviceAI.status === null && (
              <button
                type="button"
                disabled
                className="rounded-md border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-300 opacity-60"
              >
                Checking on-device AI...
              </button>
            )}

            {onDeviceAI.status === 'ready' && (
              <button
                type="submit"
                disabled={isAskingLocal}
                className="rounded-md bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                {isAskingLocal ? 'Asking on-device...' : 'Ask on-device'}
              </button>
            )}

            {onDeviceAI.status === 'unavailable' && (
              <>
                <button
                  type="submit"
                  className="rounded-md bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400"
                >
                  Ask with cloud
                </button>
                <span className="text-xs text-slate-400">
                  Local Ask is unavailable on this device. Cloud Ask routes through local scrubbing
                  and the Egress gate (stubbed until P2-FE-02).
                </span>
              </>
            )}

            {onDeviceAI.status === 'needs_download' && (
              <>
                <button
                  type="submit"
                  className="rounded-md bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400"
                >
                  Ask with cloud
                </button>
                <button
                  type="button"
                  disabled={onDeviceAI.isEnabling}
                  onClick={() => void onDeviceAI.enableLocal()}
                  className="rounded-md border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
                >
                  Enable on-device AI
                </button>
              </>
            )}

            {onDeviceAI.status === 'downloading' && (
              <>
                <button
                  type="submit"
                  className="rounded-md bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400"
                >
                  Ask with cloud
                </button>
                <span className="text-xs text-slate-400">
                  On-device AI is downloading. You can use Ask with cloud in the meantime.
                </span>
              </>
            )}
          </div>

          <span className="text-[11px] text-slate-500">
            Enter to submit, Shift+Enter for newline
          </span>
        </div>
      </form>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-lg border border-amber-500/40 bg-amber-950/30 p-4 text-xs text-amber-200"
        >
          <p>{errorMsg}</p>
          {onDeviceAI.status === 'ready' && lastLocalError && (
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={onDeviceAI.isEnabling}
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
                onClick={() => handleCloudAskStub('local_error', lastLocalError.question)}
                className="rounded-md bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400"
              >
                Ask with cloud
              </button>
            </div>
          )}
        </div>
      )}

      {lastLocalError && !isAskingLocal && (
        <TracePanel
          title="Failed Local Ask Trace"
          inference={null}
          status="error"
          pendingMode="ONLY_ON_DEVICE"
          errorMessage={lastLocalError.message}
          isOffline={isOffline}
        />
      )}

      {isAskingLocal && pendingQuestion && (
        <section
          aria-label="Pending on-device Ask"
          className="space-y-4 rounded-lg border border-sky-500/40 bg-slate-900/70 p-4"
        >
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-sky-300">
              Running on-device inference
            </div>
            <p className="mt-1 text-sm text-slate-100">{pendingQuestion}</p>
            <p className="mt-1 text-xs text-slate-400">
              Retrieving top-k local chunks and running{' '}
              <span className="font-mono text-slate-200">ONLY_ON_DEVICE</span> inference...
            </p>
          </div>

          <TracePanel
            inference={null}
            status="running"
            pendingMode="ONLY_ON_DEVICE"
            isOffline={isOffline}
          />
        </section>
      )}

      {cloudAskStub && (
        <section
          aria-label="Cloud Ask stub notice"
          className="space-y-3 rounded-lg border border-sky-500/40 bg-slate-900/80 p-4 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-sky-300">
              Ask with cloud (Egress Gate pending P2-FE-02)
            </h3>
            <span className="rounded-full border border-sky-500/40 bg-sky-500/15 px-2.5 py-0.5 font-mono text-[11px] text-sky-300">
              stubbed: {cloudAskStub.reason}
            </span>
          </div>

          <div className="rounded border border-slate-800 bg-slate-950 p-3">
            <div className="text-[11px] uppercase tracking-wide text-slate-400">
              Queued question
            </div>
            <p className="mt-1 text-sm text-slate-100">{cloudAskStub.question}</p>
          </div>

          <p className="text-slate-300">
            Nothing has been sent to the cloud. In P2-FE-02, <strong>Ask with cloud</strong> will
            scrub your question locally, open the Egress gate preview and manual-redaction drawer,
            and write an <span className="font-mono text-slate-200">egressLogs</span> entry before
            sending on your approval.
          </p>

          {isOffline && (
            <div className="rounded border border-amber-500/40 bg-amber-950/30 p-3 text-amber-200">
              Browser is offline. Cloud Ask requires an internet connection once wired in P2-FE-02,
              while Capture, Vault, and Safe Copy still work offline.
            </div>
          )}

          <p className="font-medium text-slate-200">
            Nothing leaves the device without local scrubbing and user approval.
          </p>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setCloudAskStub(null)}
              className="rounded border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
            >
              Dismiss
            </button>
            {onDeviceAI.status === 'needs_download' && (
              <button
                type="button"
                disabled={onDeviceAI.isEnabling}
                onClick={() => void onDeviceAI.enableLocal()}
                className="rounded bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
              >
                Enable on-device AI
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('capture')}
              className="rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
            >
              Open Capture
            </button>
            <button
              type="button"
              onClick={() => onNavigate('vault')}
              className="rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
            >
              Open Vault
            </button>
          </div>
        </section>
      )}

      {turns.map((turn) => (
        <article
          key={turn.id}
          aria-label={'Ask turn ' + turn.turnNumber}
          className="space-y-4 rounded-lg border border-slate-800 bg-slate-900/70 p-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-800 pb-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-400">
                <span className="rounded bg-slate-800 px-2 py-0.5 text-slate-200">
                  Turn #{turn.turnNumber}
                </span>
                <span>{new Date(turn.askedAt).toLocaleTimeString()}</span>
              </div>
              <p className="text-sm font-medium text-slate-100">{turn.question}</p>
            </div>

            <button
              type="button"
              onClick={() =>
                void handleCloudAsk(
                  turn.id,
                  turn.question,
                  uniqueCitedMemoryIds(turn.localAnswer.citations)
                )
              }
              className="shrink-0 rounded border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 text-xs font-medium text-sky-300 hover:bg-sky-500/25"
            >
              Improve with cloud
            </button>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
              On-Device Answer
            </h3>
            <p className="mt-2 whitespace-pre-wrap text-sm text-slate-100">
              {turn.localAnswer.answer}
            </p>

            <CitedChunksList
              citations={turn.localAnswer.citations}
              memoryById={memoryById}
              onNavigate={onNavigate}
            />
          </div>

          <TracePanel
            title="On-Device Trace"
            inference={turn.localAnswer.inference}
            citationCount={turn.localAnswer.citations.length}
            isOffline={isOffline}
          />

          {cloudGate?.turnId === turn.id && (
            <EgressGatePreview
              preview={cloudGate.preview}
              onPreviewUpdate={(next) =>
                setCloudGate((prev) =>
                  prev && prev.turnId === turn.id ? { ...prev, preview: next } : prev
                )
              }
              onApproved={(res) => {
                setCloudGate(null);
                setTurns((prev) =>
                  prev.map((item) =>
                    item.id === turn.id ? { ...item, cloudResult: res } : item
                  )
                );
              }}
              onCancel={() => setCloudGate(null)}
            />
          )}

          {turn.cloudResult && (
            <EgressResultView result={turn.cloudResult} isOffline={isOffline} />
          )}
        </article>
      ))}

      {turns.length === 0 && !isAskingLocal && !lastLocalError && (
        <TracePanel inference={null} status="idle" isOffline={isOffline} />
      )}
    </div>
  );
}
