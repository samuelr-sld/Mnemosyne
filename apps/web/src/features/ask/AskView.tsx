import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type {
  AskAnswer,
  EgressPreview,
  EgressResult,
  LocalStatus,
} from '@hybrid/contracts';
import { useServices } from '../../app/services';
import { EgressGatePreview, EgressResultView } from '../../components/EgressGatePreview';
import { TracePanel } from '../trace/TracePanel';

interface AskViewProps {
  refreshKey: number;
  initialAskQuery: string;
  onConsumeAskFragment: () => void;
  isOffline: boolean;
}

export function AskView({
  refreshKey,
  initialAskQuery,
  onConsumeAskFragment,
  isOffline,
}: AskViewProps) {
  const { ask, egress } = useServices();
  const [localStatus, setLocalStatus] = useState<LocalStatus>('ready');
  const [downloadFraction, setDownloadFraction] = useState<number | null>(null);
  const [question, setQuestion] = useState(
    () => initialAskQuery || 'What worker config and retrieval architecture notes do I have?'
  );
  const [answer, setAnswer] = useState<AskAnswer | null>(null);
  const [cloudPreview, setCloudPreview] = useState<EgressPreview | null>(null);
  const [cloudResult, setCloudResult] = useState<EgressResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    const status = await ask.localStatus();
    setLocalStatus(status);
  }, [ask]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus, refreshKey]);

  useEffect(() => {
    if (initialAskQuery) {
      setQuestion(initialAskQuery);
      onConsumeAskFragment();
    }
  }, [initialAskQuery, onConsumeAskFragment]);

  async function handleEnableLocal() {
    setErrorMsg(null);
    const next = await ask.enableLocal((fraction) => {
      setDownloadFraction(fraction);
    });
    setDownloadFraction(null);
    setLocalStatus(next);
  }

  async function handleAskLocal(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setCloudPreview(null);
    setCloudResult(null);
    try {
      const res = await ask.askLocal(question);
      setAnswer(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Local Ask failed.');
    }
  }

  async function handleCloudAsk(memoryIds: string[]) {
    setErrorMsg(null);
    setCloudResult(null);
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
      <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">On-Device AI Status</h2>
            <p className="text-xs text-slate-400">
              Current LocalStatus: <strong className="text-slate-200">{localStatus}</strong>
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {localStatus === 'needs_download' && (
              <button
                type="button"
                onClick={() => void handleEnableLocal()}
                className="rounded-md bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400"
              >
                Enable on-device AI
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                ask.newConversation();
                setAnswer(null);
                setCloudPreview(null);
                setCloudResult(null);
              }}
              className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
            >
              New chat
            </button>
          </div>
        </div>

        {downloadFraction !== null && (
          <div className="mt-3 text-xs text-sky-300">
            Downloading on-device model: {Math.round(downloadFraction * 100)}%
          </div>
        )}

        {localStatus === 'unavailable' && (
          <div className="mt-3 rounded border border-amber-500/40 bg-amber-950/30 p-3 text-xs text-amber-200">
            Gemini Nano is unavailable on this device. Protection runs in rules_only mode. You can
            still ask using the gated cloud path (Ask question enters the Egress gate for scrubbing
            and approval).
          </div>
        )}
      </div>

      <form
        onSubmit={handleAskLocal}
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

        <div className="flex flex-wrap gap-2">
          {localStatus === 'ready' ? (
            <button
              type="submit"
              className="rounded-md bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
            >
              Ask on-device
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleCloudAsk([])}
              className="rounded-md bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400"
            >
              Ask with cloud (Egress gate)
            </button>
          )}
        </div>
      </form>

      {errorMsg && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-950/30 p-4 text-xs text-amber-200">
          {errorMsg}
        </div>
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
