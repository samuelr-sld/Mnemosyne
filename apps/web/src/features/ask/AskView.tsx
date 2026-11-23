import { useEffect, useState, type FormEvent } from 'react';
import type {
  AskAnswer,
  EgressPreview,
  EgressResult,
  LocalStatus,
} from '@hybrid/contracts';
import type { OnDeviceAIState } from '../../app/onDeviceAI';
import type { AppRoute } from '../../app/router';
import { useServices } from '../../app/services';
import { EgressGatePreview, EgressResultView } from '../../components/EgressGatePreview';
import { TracePanel } from '../trace/TracePanel';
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

export function AskView({
  initialAskQuery,
  onConsumeAskFragment,
  isOffline,
  onDeviceAI,
  onNavigate,
}: AskViewProps) {
  const { ask, egress } = useServices();
  const [question, setQuestion] = useState(
    () => initialAskQuery || 'What worker config and retrieval architecture notes do I have?'
  );
  const [answer, setAnswer] = useState<AskAnswer | null>(null);
  const [cloudPreview, setCloudPreview] = useState<EgressPreview | null>(null);
  const [cloudResult, setCloudResult] = useState<EgressResult | null>(null);
  const [cloudAskStub, setCloudAskStub] = useState<CloudAskStubState | null>(null);
  const [isAskingLocal, setIsAskingLocal] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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

  function handleNewChat() {
    ask.newConversation();
    setAnswer(null);
    setCloudPreview(null);
    setCloudResult(null);
    setCloudAskStub(null);
    setErrorMsg(null);
  }

  async function runLocalAsk() {
    const trimmed = question.trim();
    if (!trimmed) {
      setErrorMsg('Enter a question before asking.');
      return;
    }
    setErrorMsg(null);
    setCloudPreview(null);
    setCloudResult(null);
    setCloudAskStub(null);
    setIsAskingLocal(true);
    try {
      const res = await ask.askLocal(trimmed);
      setAnswer(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Local Ask failed.');
    } finally {
      setIsAskingLocal(false);
    }
  }

  function handleCloudAskStub(reason?: CloudAskStubState['reason']) {
    const trimmed = question.trim();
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
    setCloudPreview(null);
    setCloudResult(null);
    // P1-FE-03: stubbed until P2-FE-02 wires Cloud Ask through EgressService.prepare() and the Egress Gate modal.
    setCloudAskStub({
      question: trimmed,
      reason: statusReason,
      offlineAtSubmit: isOffline,
    });
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (onDeviceAI.status === 'ready') {
      void runLocalAsk();
      return;
    }
    if (onDeviceAI.status === null) {
      return;
    }
    handleCloudAskStub(onDeviceAI.status);
  }

  async function handleCloudAsk(memoryIds: string[]) {
    setErrorMsg(null);
    setCloudResult(null);
    setCloudAskStub(null);
    try {
      const prepared = await egress.prepare({
        purpose: 'cloud_ask',
        prompt: question,
        memoryIds,
      });
      if (prepared.status === 'blocked') {
        setErrorMsg('Blocked by flagged memories: ' + prepared.flaggedMemoryIds.join(', '));
        return;
      }
      setCloudPreview(prepared.preview);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Cloud Ask gate failed.');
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
        <label className="block space-y-1 text-xs">
          <span className="text-slate-300">Question</span>
          <input
            type="text"
            required
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
          />
        </label>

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
      </form>

      {errorMsg && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-950/30 p-4 text-xs text-amber-200">
          <p>{errorMsg}</p>
          {onDeviceAI.status === 'ready' && (
            <button
              type="button"
              onClick={() => handleCloudAskStub('local_error')}
              className="mt-2 rounded-md bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400"
            >
              Ask with cloud
            </button>
          )}
        </div>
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

      {answer && (
        <div className="space-y-4">
          <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                On-Device Answer
              </h3>
              <button
                type="button"
                onClick={() =>
                  void handleCloudAsk(
                    Array.from(new Set(answer.citations.map((c) => c.memoryId)))
                  )
                }
                className="rounded border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 text-xs font-medium text-sky-300 hover:bg-sky-500/25"
              >
                Improve with cloud
              </button>
            </div>
            <p className="mt-2 text-sm text-slate-100">{answer.answer}</p>

            <h4 className="mt-4 text-xs font-semibold uppercase tracking-wide text-slate-400">
              Cited Chunks ({answer.citations.length})
            </h4>
            <ul className="mt-2 space-y-2">
              {answer.citations.map((c) => (
                <li
                  key={c.memoryId + '-' + c.chunkIndex}
                  className="rounded border border-slate-800 bg-slate-950 p-3 text-xs"
                >
                  <div className="flex justify-between font-mono text-slate-400">
                    <span>
                      {c.memoryId} (chunk {c.chunkIndex})
                    </span>
                    <span>score {c.score}</span>
                  </div>
                  <p className="mt-1 whitespace-pre-wrap text-slate-200">{c.text}</p>
                </li>
              ))}
            </ul>
          </div>

          {!cloudResult && <TracePanel inference={answer.inference} isOffline={isOffline} />}
        </div>
      )}

      {cloudPreview && (
        <EgressGatePreview
          preview={cloudPreview}
          onPreviewUpdate={setCloudPreview}
          onApproved={(res) => {
            setCloudPreview(null);
            setCloudResult(res);
          }}
          onCancel={() => setCloudPreview(null)}
        />
      )}

      {cloudResult && <EgressResultView result={cloudResult} isOffline={isOffline} />}

      {!answer && !cloudResult && <TracePanel inference={null} isOffline={isOffline} />}
    </div>
  );
}
