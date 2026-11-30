import { PRIVACY_CLAIM } from '../../app/branding';
import {
  formatDownloadPercent,
  getOnDeviceAIStatusCopy,
  type OnDeviceAIState,
} from '../../app/onDeviceAI';
import type { AppRoute } from '../../app/router';
import { Button, Details } from '../../components/ui';

interface OnDeviceAIPanelProps {
  ai: OnDeviceAIState;
  isOffline: boolean;
  onNavigate: (route: AppRoute) => void;
}

export function OnDeviceAIPanel({
  ai,
  isOffline,
  onNavigate,
}: OnDeviceAIPanelProps) {
  const percent = ai.downloadFraction !== null ? formatDownloadPercent(ai.downloadFraction) : null;
  const statusCopy = getOnDeviceAIStatusCopy(ai.status, ai.downloadFraction);

  return (
    <section
      aria-label="On-device AI status"
      className="tabular-nums rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-[var(--color-text)]">On-Device AI</h2>
          {ai.status === null && (
            <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-surface-hover)] px-2.5 py-0.5 text-xs text-[var(--color-text-muted)]">
              {statusCopy.chipLabel}
            </span>
          )}
          {ai.status === 'ready' && (
            <span className="rounded-full border border-[var(--color-success-border)] bg-[var(--color-success-bg)] px-2.5 py-0.5 text-xs font-medium text-[var(--color-success)]">
              {statusCopy.chipLabel}
            </span>
          )}
          {ai.status === 'needs_download' && (
            <span className="rounded-full border border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] px-2.5 py-0.5 text-xs font-medium text-[var(--color-warning)]">
              {statusCopy.chipLabel}
            </span>
          )}
          {ai.status === 'downloading' && (
            <>
              <span className="rounded-full border border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] px-2.5 py-0.5 text-xs font-medium text-[var(--color-warning)]">
                {statusCopy.chipLabel}
              </span>
              {statusCopy.progressLabel && (
                <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-accent-tint)] px-2.5 py-0.5 text-xs font-medium text-[var(--color-primary-strong)]">
                  {statusCopy.progressLabel}
                </span>
              )}
            </>
          )}
          {ai.status === 'unavailable' && (
            <span className="rounded-full border border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] px-2.5 py-0.5 text-xs font-medium text-[var(--color-warning)]">
              {statusCopy.chipLabel}
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {ai.status === 'needs_download' && (
            <Button variant="primary" size="sm"
              disabled={ai.isEnabling}
              onClick={() => void ai.enableLocal()}
            >
              Enable on-device AI
            </Button>
          )}
          {ai.status === 'downloading' &&
            (ai.isEnabling ? (
              <Button variant="secondary" size="sm"
                disabled
              >
                Downloading...
              </Button>
            ) : (
              <Button variant="secondary" size="sm"
                onClick={() => void ai.refreshStatus()}
              >
                Refresh status
              </Button>
            ))}
        </div>
      </div>

      {ai.status === null && (
        <p className="mt-3 text-xs text-[var(--color-text-muted)]">
          Checking on-device AI...
        </p>
      )}

      {ai.status === 'ready' && (
        <p className="mt-3 text-xs text-[var(--color-text-muted)]">
          Private mode is ready. Answers and the privacy check run on your device, even offline.
        </p>
      )}

      {ai.status === 'needs_download' && (
        <div className="mt-3 space-y-2 text-xs text-[var(--color-text-muted)]">
          <p>
            Enable on-device AI to download it. This can take several minutes the first time. Until
            then Ask uses the cloud, and names in your question may not be hidden.
          </p>
          {isOffline && (
            <p className="rounded-[var(--radius-sm)] border border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] p-2.5 text-[var(--color-warning)]">
              You are offline. The first download needs a connection.
            </p>
          )}
        </div>
      )}

      {ai.status === 'downloading' && (
        <div aria-live="polite" className="mt-3 space-y-2">
          {percent !== null ? (
            <>
              <div className="flex items-center justify-between text-xs text-[var(--color-primary-strong)]">
                <span>Downloading on-device AI</span>
                <span>{percent}%</span>
              </div>
              <div
                role="progressbar"
                aria-label="On-device model download progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent}
                className="h-2 w-full overflow-hidden rounded-full bg-[var(--color-surface-hover)]"
              >
                <div
                  className="h-full bg-[var(--color-primary-strong)] transition-[width] duration-[var(--dur-base)] ease-[var(--ease-out)]"
                  style={{ width: percent + '%' }}
                />
              </div>
            </>
          ) : (
            <>
              <div className="text-xs text-[var(--color-primary-strong)]">On-device model download in progress...</div>
              <div
                role="progressbar"
                aria-label="On-device model download progress"
                className="h-2 w-full overflow-hidden rounded-full bg-[var(--color-surface-hover)]"
              >
                <div className="h-full w-1/2 animate-pulse rounded-full bg-[var(--color-primary-strong)]" />
              </div>
            </>
          )}
          <p className="text-xs text-[var(--color-text-muted)]">
            New captures get basic privacy until the download finishes.
          </p>
        </div>
      )}

      {ai.status === 'unavailable' && (
        <div className="mt-3 space-y-2.5 rounded-[var(--radius-sm)] border border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] p-3.5 text-xs text-[var(--color-warning)]">
          <p>
            This device cannot run on-device AI. Saved notes get basic privacy: keys, contacts, IDs
            and cards are still hidden on your device, but some names may not be, including names in
            your questions. &quot;Show trace&quot; under an answer shows what was sent.
          </p>
          <p className="font-medium">{PRIVACY_CLAIM}</p>
          <div className="flex flex-wrap gap-2 pt-1">
            <Button variant="secondary" size="sm"
              onClick={() => onNavigate('capture')}
            >
              Go to Capture
            </Button>
            <Button variant="secondary" size="sm"
              onClick={() => onNavigate('vault')}
            >
              Open Brain list
            </Button>
          </div>
        </div>
      )}

      <Details summary="Details" className="mt-3">
        <p>
          Model: Gemini Nano in Chrome. With it, captures get full privacy protection and Ask runs in
          ONLY_ON_DEVICE mode. Without it, captures are marked rules_only: local rules catch keys,
          tokens, .env lines, database links, emails, phone numbers, TIN and PhilSys numbers,
          payment cards, private IP addresses, addresses, and names with affiliations.
        </p>
        {ai.error && <p className="mt-2 break-all font-mono">{ai.error}</p>}
      </Details>

      {ai.error && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] p-3 text-xs text-[var(--color-danger)]">
          <span>On-device AI setup could not finish.</span>
          {ai.status === 'needs_download' ? (
            <Button variant="danger" size="sm"
              onClick={() => void ai.enableLocal()}
            >
              Try again
            </Button>
          ) : (
            <Button variant="danger" size="sm"
              onClick={() => void ai.refreshStatus()}
            >
              Check status
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
