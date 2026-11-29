import { useEffect, useState, type MouseEvent } from 'react';
import {
  PRIVACY_CLAIM,
  PRODUCT_NAME,
  PRODUCT_TAGLINE,
  STORAGE_POSITIONING_DETAIL,
  STORAGE_POSITIONING_SHORT,
} from './branding';
import { getOnDeviceAIStatusCopy, type OnDeviceAIState } from './onDeviceAI';
import {
  Button,
  Card,
  Chip,
  CloseIcon,
  Details,
  MOTION_DURATIONS,
  ShieldCheckIcon,
  useAnimatedPresence,
} from '../components/ui';

export interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  onDeviceAI: OnDeviceAIState;
  isOffline: boolean;
  onOpenEvalSlide: (event?: MouseEvent<HTMLButtonElement>) => void;
}

type SettingsTab = 'advanced' | 'about';

export function SettingsModal({
  open,
  onClose,
  onDeviceAI,
  isOffline,
  onOpenEvalSlide,
}: SettingsModalProps) {
  const [tab, setTab] = useState<SettingsTab>('advanced');
  const presence = useAnimatedPresence(open, MOTION_DURATIONS.exitFast);

  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose, open]);

  if (!presence.mounted) {
    return null;
  }

  const isExiting = presence.state === 'exiting';
  const technicalStatus = getOnDeviceAIStatusCopy(onDeviceAI.status, onDeviceAI.downloadFraction);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      className={[
        'fixed inset-0 z-50 flex items-center justify-center bg-[var(--color-scrim)] p-4 backdrop-blur-xs',
        isExiting ? 'animate-crossfade-exit pointer-events-none' : 'animate-crossfade-enter',
      ].join(' ')}
    >
      <div
        className={[
          'max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-[var(--radius-xl)] border border-[var(--color-border)] bg-[var(--color-surface-elevated)] p-6 shadow-[var(--shadow-elevated)]',
          isExiting ? 'animate-popover-exit' : 'animate-popover',
        ].join(' ')}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--color-border)] pb-4">
          <div>
            <h2
              id="settings-modal-title"
              className="font-serif-display text-xl font-semibold text-[var(--color-text)]"
            >
              Settings
            </h2>
            <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
              Technical status, local storage details, and verification benchmarks.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Settings"
            className="focus-ring pressable inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[var(--color-text-muted)] hover:bg-[var(--color-surface)] hover:text-[var(--color-text)]"
          >
            <CloseIcon size={18} />
          </button>
        </div>

        <div role="tablist" aria-label="Settings sections" className="mt-4 flex gap-2">
          <Button
            role="tab"
            aria-selected={tab === 'advanced'}
            variant={tab === 'advanced' ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setTab('advanced')}
          >
            Advanced
          </Button>
          <Button
            role="tab"
            aria-selected={tab === 'about'}
            variant={tab === 'about' ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setTab('about')}
          >
            About
          </Button>
        </div>

        {tab === 'advanced' ? (
          <div key="advanced" className="mt-5 space-y-4 animate-enter stagger-details">
            <Card variant="default" padding="md" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[var(--color-text)]">
                    On-device AI (Gemini Nano)
                  </h3>
                  <p className="text-xs text-[var(--color-text-muted)]">
                    Used for private local answers and finding names or addresses on your device.
                  </p>
                </div>
                <Chip
                  tone={onDeviceAI.status === 'ready' ? 'success' : 'warning'}
                  size="sm"
                  icon={<ShieldCheckIcon size={13} />}
                >
                  {technicalStatus.chipLabel}
                </Chip>
              </div>

              {technicalStatus.progressLabel && (
                <p className="text-xs font-medium text-[var(--color-primary-strong)]">
                  {technicalStatus.progressLabel}
                </p>
              )}

              {onDeviceAI.error && (
                <Details summary="Last setup error">
                  <p className="font-mono text-[11px] break-all text-[var(--color-danger)]">
                    {onDeviceAI.error}
                  </p>
                </Details>
              )}

              <div className="flex flex-wrap gap-2">
                {technicalStatus.showEnableButton && (
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={onDeviceAI.isEnabling}
                    onClick={() => void onDeviceAI.enableLocal()}
                  >
                    {onDeviceAI.isEnabling ? 'Enabling...' : 'Enable on-device AI'}
                  </Button>
                )}
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void onDeviceAI.refreshStatus()}
                >
                  Check status
                </Button>
              </div>
            </Card>

            <Card variant="default" padding="md" className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[var(--color-text)]">Network</h3>
                <Chip tone={isOffline ? 'warning' : 'neutral'} size="sm">
                  {isOffline ? 'Browser offline' : 'Browser online'}
                </Chip>
              </div>
              <p className="text-xs text-[var(--color-text-muted)]">
                Local capture, search, and on-device answers stay available offline. Cloud features
                always ask for your approval first.
              </p>
            </Card>

            <Card variant="default" padding="md" className="space-y-2">
              <h3 className="text-sm font-semibold text-[var(--color-text)]">
                Local storage &amp; security model
              </h3>
              <p className="text-xs text-[var(--color-text-muted)]">{STORAGE_POSITIONING_SHORT}</p>
              <Details summary="Technical storage details">
                <p className="leading-relaxed text-[var(--color-text)]">
                  {STORAGE_POSITIONING_DETAIL}
                </p>
              </Details>
            </Card>
          </div>
        ) : (
          <div key="about" className="mt-5 space-y-4 animate-enter stagger-details">
            <Card variant="featured" padding="md" className="flex items-center gap-4">
              <img
                src="/brand/mnemosyne-logo.png"
                alt=""
                aria-hidden="true"
                className="h-14 w-auto shrink-0 object-contain"
              />
              <div>
                <h3 className="font-serif-display text-xl font-semibold text-[var(--color-text)]">
                  {PRODUCT_NAME}
                </h3>
                <p className="text-xs text-[var(--color-text-muted)]">{PRODUCT_TAGLINE}</p>
                <p className="mt-1.5 text-xs font-medium text-[var(--color-text)]">
                  {PRIVACY_CLAIM}
                </p>
              </div>
            </Card>

            <Card variant="default" padding="md" className="space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-[var(--color-text)]">How we tested</h3>
                <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                  Inspect the 200-prompt privacy check evaluation slide comparing the held-out
                  baseline against the full local pipeline.
                </p>
              </div>
              <Button
                variant="primary"
                size="sm"
                onClick={(event) => {
                  onOpenEvalSlide(event);
                  onClose();
                }}
              >
                Open evaluation summary
              </Button>
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}
