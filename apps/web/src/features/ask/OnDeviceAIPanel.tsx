import { PRIVACY_CLAIM } from '../../app/branding';
import {
  formatDownloadPercent,
  getOnDeviceAIStatusCopy,
  type OnDeviceAIState,
} from '../../app/onDeviceAI';
import type { AppRoute } from '../../app/router';

interface OnDeviceAIPanelProps {
  ai: OnDeviceAIState;
  isOffline: boolean;
  onNewChat: () => void;
  onNavigate: (route: AppRoute) => void;
}

export function OnDeviceAIPanel({
  ai,
  isOffline,
  onNewChat,
  onNavigate,
}: OnDeviceAIPanelProps) {
  const percent = ai.downloadFraction !== null ? formatDownloadPercent(ai.downloadFraction) : null;
  const statusCopy = getOnDeviceAIStatusCopy(ai.status, ai.downloadFraction);

  return (
    <section
      aria-label="On-device AI status"
      className="rounded-lg border border-slate-800 bg-slate-900/70 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-slate-100">On-Device AI</h2>
          {ai.status === null && (
            <span className="rounded-full border border-slate-700 bg-slate-800 px-2.5 py-0.5 text-xs text-slate-300">
              {statusCopy.chipLabel}
            </span>
          )}
          {ai.status === 'ready' && (
            <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
              {statusCopy.chipLabel}
            </span>
          )}
          {ai.status === 'needs_download' && (
            <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-xs font-medium text-amber-300">
              {statusCopy.chipLabel}
            </span>
          )}
          {ai.status === 'downloading' && (
            <>
              <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-xs font-medium text-amber-300">
                {statusCopy.chipLabel}
              </span>
              {statusCopy.progressLabel && (
                <span className="rounded-full border border-sky-500/40 bg-sky-500/15 px-2.5 py-0.5 text-xs font-medium text-sky-300">
                  {statusCopy.progressLabel}
                </span>
              )}
            </>
          )}
          {ai.status === 'unavailable' && (
            <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-xs font-medium text-amber-300">
              {statusCopy.chipLabel}
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {ai.status === 'needs_download' && (
            <button
              type="button"
              disabled={ai.isEnabling}
              onClick={() => void ai.enableLocal()}
              className="rounded-md bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
            >
              Enable on-device AI
            </button>
          )}
          {ai.status === 'downloading' &&
            (ai.isEnabling ? (
              <button
                type="button"
                disabled
                className="rounded-md border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200 opacity-75"
              >
                Downloading...
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void ai.refreshStatus()}
                className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
              >
                Refresh status
              </button>
            ))}
          <button
            type="button"
            onClick={onNewChat}
            className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
          >
            New chat
          </button>
        </div>
      </div>

      {ai.status === null && (
        <p className="mt-3 text-xs text-slate-400">
          Checking whether Gemini Nano is available on this device...
        </p>
      )}

      {ai.status === 'ready' && (
        <p className="mt-3 text-xs text-slate-300">
          Gemini Nano is active on this device. Captures receive full Shield protection, and Ask
          runs locally in <span className="font-mono text-emerald-300">ONLY_ON_DEVICE</span> mode
          (including offline).
        </p>
      )}

      {ai.status === 'needs_download' && (
        <div className="mt-3 space-y-2 text-xs text-slate-300">
          <p>
            <strong>{statusCopy.chipLabel}</strong> until on-device AI is enabled. Click{' '}
            <strong>Enable on-device AI</strong> to start Chrome&apos;s local Gemini Nano download,
            which can take several minutes on a fresh profile. You can still use{' '}
            <strong>Ask with cloud</strong> below while waiting.
          </p>
          {isOffline && (
            <p className="rounded border border-amber-500/40 bg-amber-950/30 p-2.5 text-amber-200">
              Browser is offline. A first-time model download requires a network connection unless
              Chrome already cached the model.
            </p>
          )}
        </div>
      )}

      {ai.status === 'downloading' && (
        <div aria-live="polite" className="mt-3 space-y-2">
          {percent !== null ? (
            <>
              <div className="flex items-center justify-between text-xs text-sky-300">
                <span>Downloading on-device model (Gemini Nano)</span>
                <span className="font-mono">{percent}%</span>
              </div>
              <div
                role="progressbar"
                aria-label="On-device model download progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent}
                className="h-2 w-full overflow-hidden rounded-full bg-slate-800"
              >
                <div
                  className="h-full bg-sky-400 transition-all"
                  style={{ width: percent + '%' }}
                />
              </div>
            </>
          ) : (
            <>
              <div className="text-xs text-sky-300">On-device model download in progress...</div>
              <div
                role="progressbar"
                aria-label="On-device model download progress"
                className="h-2 w-full overflow-hidden rounded-full bg-slate-800"
              >
                <div className="h-full w-1/2 animate-pulse rounded-full bg-sky-400" />
              </div>
            </>
          )}
          <p className="text-xs text-slate-400">
            New captures continue in <span className="font-mono text-amber-300">rules_only</span>{' '}
            mode until the download completes.
          </p>
        </div>
      )}

      {ai.status === 'unavailable' && (
        <div className="mt-3 space-y-2.5 rounded border border-amber-500/40 bg-amber-950/30 p-3.5 text-xs text-amber-100">
          <div className="font-semibold text-amber-200">{statusCopy.chipLabel}</div>
          <p className="text-amber-100/90">
            Captures run in <span className="font-mono text-amber-200">rules_only</span> mode with
            zero network calls. Local rules still catch API keys, tokens, .env assignments, database
            URLs, emails, phone numbers (including PH mobile formats), TIN and PhilSys numbers,
            payment cards, private IPv4 ranges, addresses, and names with affiliations. Only the
            extra on-device Nano pass for unstructured names and project codenames is skipped, and
            saved memories carry a <span className="font-mono text-amber-200">rules_only</span>{' '}
            badge.
          </p>
          <p className="text-amber-100/90">
            Local on-device Ask is disabled on this device and replaced by{' '}
            <strong>Ask with cloud</strong> below. Ask never sends text to the cloud automatically;
            every cloud request passes through local scrubbing and the Egress gate for your review
            and approval.
          </p>
          <p className="font-medium text-amber-200">{PRIVACY_CLAIM}</p>
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={() => onNavigate('capture')}
              className="rounded border border-amber-400/40 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-200 hover:bg-amber-500/20"
            >
              Go to Capture
            </button>
            <button
              type="button"
              onClick={() => onNavigate('vault')}
              className="rounded border border-amber-400/40 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-200 hover:bg-amber-500/20"
            >
              Open Vault
            </button>
          </div>
        </div>
      )}

      {ai.error && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">
          <span>{ai.error}</span>
          {ai.status === 'needs_download' ? (
            <button
              type="button"
              onClick={() => void ai.enableLocal()}
              className="rounded border border-rose-400/50 bg-rose-900/40 px-2.5 py-1 font-medium text-rose-100 hover:bg-rose-800/50"
            >
              Try again
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void ai.refreshStatus()}
              className="rounded border border-rose-400/50 bg-rose-900/40 px-2.5 py-1 font-medium text-rose-100 hover:bg-rose-800/50"
            >
              Check status
            </button>
          )}
        </div>
      )}
    </section>
  );
}
