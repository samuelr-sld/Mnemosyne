import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import {
  PRIVACY_CLAIM,
  PRODUCT_NAME,
  PRODUCT_TAGLINE,
  STORAGE_POSITIONING_DETAIL,
  STORAGE_POSITIONING_SHORT,
} from './branding';
import { getOnDeviceAIStatusCopy, type OnDeviceAIState } from './onDeviceAI';
import type { ThemeMode } from './theme';
import {
  Button,
  Card,
  Chip,
  CloseIcon,
  Details,
  IconSwap,
  MOTION_DURATIONS,
  MoonIcon,
  ShieldCheckIcon,
  SunIcon,
  useAnimatedPresence,
} from '../components/ui';

export interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  onDeviceAI: OnDeviceAIState;
  isOffline: boolean;
  theme: ThemeMode;
  onToggleTheme: (event?: MouseEvent<HTMLButtonElement>) => void;
  onOpenEvalSlide: (event?: MouseEvent<HTMLButtonElement>) => void;
}

type SettingsTab = 'advanced' | 'about';

export function SettingsModal({
  open,
  onClose,
  onDeviceAI,
  isOffline,
  theme,
  onToggleTheme,
  onOpenEvalSlide,
}: SettingsModalProps) {
  const [tab, setTab] = useState<SettingsTab>('advanced');
  const [knobStretching, setKnobStretching] = useState(false);
  const knobTimerRef = useRef<number | null>(null);
  const presence = useAnimatedPresence(open, MOTION_DURATIONS.exitFast);

  useEffect(() => {
    return () => {
      if (knobTimerRef.current !== null) {
        window.clearTimeout(knobTimerRef.current);
      }
    };
  }, []);

  function handleThemeClick(event: MouseEvent<HTMLButtonElement>) {
    setKnobStretching(true);
    if (knobTimerRef.current !== null) {
      window.clearTimeout(knobTimerRef.current);
    }
    knobTimerRef.current = window.setTimeout(() => {
      setKnobStretching(false);
    }, MOTION_DURATIONS.base);
    onToggleTheme(event);
  }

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
            <Card
              variant="default"
              padding="md"
              className="flex flex-wrap items-center justify-between gap-3"
            >
              <div>
                <h3 className="text-sm font-semibold text-[var(--color-text)]">Appearance</h3>
                <p className="text-xs text-[var(--color-text-muted)]">
                  {theme === 'light' ? 'Light mode (Gilded Marble)' : 'Dark mode'}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={theme === 'dark'}
                aria-label={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
                onClick={handleThemeClick}
                className="focus-ring pressable inline-flex min-h-[36px] cursor-pointer items-center gap-2.5 rounded-[var(--radius-md)] border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-3 py-1.5 text-xs font-medium text-[var(--color-text)] transition-colors hover:bg-[var(--color-surface-hover)]"
              >
                <IconSwap iconKey={theme}>
                  {theme === 'light' ? <SunIcon size={16} /> : <MoonIcon size={16} />}
                </IconSwap>
                <span>Dark mode</span>
                <span
                  aria-hidden="true"
                  className="toggle-track inline-flex h-5 w-9 shrink-0 items-center rounded-full border border-[var(--color-border-strong)] bg-[var(--color-surface)] p-0.5"
                >
                  <span
                    data-stretching={knobStretching ? 'true' : undefined}
                    style={{ '--toggle-tx': theme === 'dark' ? '14px' : '0px' } as CSSProperties}
                    className="toggle-knob block h-3.5 w-3.5 rounded-full bg-[var(--color-primary-strong)]"
                  />
                </span>
              </button>
            </Card>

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
                Local capture, search, and on-device answers stay available offline. Cloud answers
                are scrubbed on your device first. You choose what&apos;s kept when you save.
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
                <h3 className="text-sm font-semibold text-[var(--color-text)]">How it was tested</h3>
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
