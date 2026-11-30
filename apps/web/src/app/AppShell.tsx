import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import type { InboxStatus } from '@hybrid/contracts';
import { shouldShowInbox } from '../features/inbox/inboxHelpers';
import { PRODUCT_NAME } from './branding';
import { getPlainPrivacyStatusCopy, type OnDeviceAIState } from './onDeviceAI';
import { PRIMARY_ROUTES, type AppRoute, type PrimaryRoute } from './router';
import type { ThemeMode } from './theme';
import {
  BrainIcon,
  Button,
  Chip,
  Details,
  HomeIcon,
  IconSwap,
  InboxIcon,
  MOTION_DURATIONS,
  MoonIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  SettingsIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  ShieldIcon,
  SunIcon,
  useAnimatedPresence,
  WifiOffIcon,
} from '../components/ui';

export const SIDEBAR_STORAGE_KEY = 'mnemosyne-sidebar-expanded';

export function readSidebarExpandedPreference(
  innerWidth: number,
  storage?: Pick<Storage, 'getItem'> | null
): boolean {
  if (innerWidth < 1024) {
    return false;
  }
  try {
    const saved = storage?.getItem(SIDEBAR_STORAGE_KEY);
    if (saved === 'true') {
      return true;
    }
    if (saved === 'false') {
      return false;
    }
  } catch {
    // Ignore storage read errors in restricted contexts.
  }
  return true;
}

export function writeSidebarExpandedPreference(
  expanded: boolean,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  try {
    storage?.setItem(SIDEBAR_STORAGE_KEY, String(expanded));
  } catch {
    // Ignore storage write errors in restricted contexts.
  }
}

export interface AppShellProps {
  route: PrimaryRoute;
  onNavigate: (route: AppRoute) => void;
  inboxStatus: InboxStatus;
  onDeviceAI: OnDeviceAIState;
  isOffline: boolean;
  theme: ThemeMode;
  onToggleTheme: (event?: MouseEvent<HTMLButtonElement>) => void;
  onOpenSettings: () => void;
  /** Allows the active page to opt out of <main> padding so a canvas spans edge to edge. */
  fullBleed?: boolean;
  /** Optional saved-chats list rendered inside the expanded sidebar under primary nav. */
  sidebarChatsSlot?: ReactNode;
  children: ReactNode;
}

function renderNavIcon(id: PrimaryRoute) {
  switch (id) {
    case 'home':
      return <HomeIcon size={19} />;
    case 'brain':
      return <BrainIcon size={19} />;
    case 'inbox':
      return <InboxIcon size={19} />;
  }
}

export function AppShell({
  route,
  onNavigate,
  inboxStatus,
  onDeviceAI,
  isOffline,
  theme,
  onToggleTheme,
  onOpenSettings,
  fullBleed = false,
  sidebarChatsSlot,
  children,
}: AppShellProps) {
  const [expanded, setExpanded] = useState<boolean>(() =>
    typeof window === 'undefined'
      ? true
      : readSidebarExpandedPreference(window.innerWidth, window.localStorage)
  );
  const [knobStretching, setKnobStretching] = useState(false);
  const knobTimerRef = useRef<number | null>(null);
  const recentsPresence = useAnimatedPresence(expanded, MOTION_DURATIONS.exitFast);

  useEffect(() => {
    return () => {
      if (knobTimerRef.current !== null) {
        window.clearTimeout(knobTimerRef.current);
      }
    };
  }, []);

  function handleToggleSidebar() {
    setExpanded((prev) => {
      const next = !prev;
      if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
        writeSidebarExpandedPreference(next, window.localStorage);
      }
      return next;
    });
  }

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

  const visibleRoutes = PRIMARY_ROUTES.filter(
    (item) => item.id !== 'inbox' || shouldShowInbox(inboxStatus)
  );
  const plainStatus = getPlainPrivacyStatusCopy(onDeviceAI.status, onDeviceAI.downloadFraction);

  const statusIcon = (
    <IconSwap iconKey={plainStatus.tone}>
      {plainStatus.tone === 'success' ? (
        <ShieldCheckIcon size={13} />
      ) : (
        <ShieldIcon size={13} />
      )}
    </IconSwap>
  );

  return (
    <div className="flex h-screen overflow-hidden bg-[var(--color-bg)] text-[var(--color-text)]">
      <aside
        aria-label="Primary navigation"
        className={[
          'flex shrink-0 flex-col overflow-hidden border-r border-[var(--color-border)] bg-[var(--color-surface)] transition-[width] duration-[var(--dur-base)] ease-[var(--ease-in-out)] motion-reduce:transition-none',
          expanded ? 'w-56' : 'w-[72px]',
        ].join(' ')}
      >
        <div className="flex shrink-0 flex-col gap-5 p-3 pb-2">
          <div className="flex flex-col items-start gap-2 pt-1">
            <button
              type="button"
              onClick={() => onNavigate('home')}
              aria-label={`${PRODUCT_NAME} Home`}
              title={expanded ? undefined : `${PRODUCT_NAME} Home`}
              className="focus-ring pressable flex h-8 w-full cursor-pointer items-center justify-start overflow-hidden rounded-[var(--radius-sm)] p-0 text-left"
            >
              <span className="inline-flex h-8 w-12 shrink-0 items-center justify-center">
                <img
                  src="/brand/mnemosyne-logo.png"
                  alt=""
                  aria-hidden="true"
                  className="h-7 w-auto object-contain"
                />
              </span>
              <span
                aria-hidden={!expanded}
                className={[
                  'font-serif-display truncate pr-2 text-[19px] font-semibold leading-none tracking-tight text-[var(--color-text)] transition-opacity duration-[var(--dur-fast)] motion-reduce:transition-none',
                  expanded ? 'opacity-100' : 'pointer-events-none opacity-0',
                ].join(' ')}
              >
                {PRODUCT_NAME}
              </span>
            </button>

            <button
              type="button"
              onClick={handleToggleSidebar}
              aria-label={expanded ? 'Collapse sidebar' : 'Expand sidebar'}
              aria-expanded={expanded}
              title={expanded ? 'Collapse sidebar' : 'Expand sidebar'}
              className="focus-ring pressable ml-2 inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
            >
              <IconSwap iconKey={expanded ? 'collapse' : 'expand'}>
                {expanded ? <PanelLeftCloseIcon size={17} /> : <PanelLeftOpenIcon size={17} />}
              </IconSwap>
            </button>
          </div>

          <nav aria-label="Primary routes" className="flex flex-col gap-1.5">
            {visibleRoutes.map((item) => {
              const active = route === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  aria-current={active ? 'page' : undefined}
                  aria-label={
                    item.id === 'inbox' && inboxStatus.pending > 0
                      ? `${item.label} (${inboxStatus.pending} pending)`
                      : item.label
                  }
                  title={expanded ? undefined : item.label}
                  className={[
                    'focus-ring pressable relative flex min-h-[42px] w-full cursor-pointer items-center justify-start overflow-hidden rounded-[var(--radius-md)] p-0 text-sm font-medium transition-colors',
                    active
                      ? 'bg-[var(--color-surface-elevated)] text-[var(--color-text)] shadow-[var(--shadow-card)] ring-1 ring-[var(--color-border-accent)]'
                      : 'text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]',
                  ].join(' ')}
                >
                  <span
                    className={[
                      'relative inline-flex h-[42px] w-12 shrink-0 items-center justify-center',
                      active ? 'text-[var(--color-primary-strong)]' : '',
                    ].join(' ')}
                  >
                    {renderNavIcon(item.id)}
                    {!expanded && item.id === 'inbox' && inboxStatus.pending > 0 && (
                      <span className="tabular-nums absolute top-1.5 right-1.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--color-primary-strong)] px-1 text-[10px] font-semibold text-[var(--color-on-primary)]">
                        {inboxStatus.pending}
                      </span>
                    )}
                  </span>
                  <span
                    aria-hidden={!expanded}
                    className={[
                      'min-w-0 truncate whitespace-nowrap pr-2 transition-opacity duration-[var(--dur-fast)] motion-reduce:transition-none',
                      expanded ? 'opacity-100' : 'pointer-events-none opacity-0',
                    ].join(' ')}
                  >
                    {item.label}
                  </span>
                  {item.id === 'inbox' && inboxStatus.pending > 0 && (
                    <span
                      aria-hidden={!expanded}
                      className={[
                        'tabular-nums ml-auto mr-3 inline-flex shrink-0 items-center justify-center rounded-full bg-[var(--color-primary-strong)] px-2 py-0.5 text-[10px] font-semibold text-[var(--color-on-primary)] transition-opacity duration-[var(--dur-fast)] motion-reduce:transition-none',
                        expanded ? 'opacity-100' : 'pointer-events-none opacity-0',
                      ].join(' ')}
                    >
                      {inboxStatus.pending}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-3 py-2">
          {recentsPresence.mounted && sidebarChatsSlot && (
            <div
              className={[
                'flex min-h-0 flex-1 flex-col border-t border-[var(--color-border)] pt-3',
                recentsPresence.state === 'exiting'
                  ? 'animate-crossfade-exit pointer-events-none'
                  : 'animate-crossfade-enter',
              ].join(' ')}
            >
              {sidebarChatsSlot}
            </div>
          )}
        </div>

        <div className="flex shrink-0 flex-col gap-1.5 border-t border-[var(--color-border)] p-3">
          <button
            type="button"
            onClick={handleThemeClick}
            aria-label={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
            title={expanded ? undefined : theme === 'light' ? 'Dark theme' : 'Light theme'}
            className="focus-ring pressable flex min-h-[40px] w-full cursor-pointer items-center justify-start overflow-hidden rounded-[var(--radius-md)] p-0 text-sm font-medium text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
          >
            <span className="inline-flex h-[40px] w-12 shrink-0 items-center justify-center">
              <IconSwap iconKey={theme}>
                {theme === 'light' ? <MoonIcon size={18} /> : <SunIcon size={18} />}
              </IconSwap>
            </span>
            <span
              aria-hidden={!expanded}
              className={[
                'flex min-w-0 flex-1 items-center gap-2 whitespace-nowrap pr-3 transition-opacity duration-[var(--dur-fast)] motion-reduce:transition-none',
                expanded ? 'opacity-100' : 'pointer-events-none opacity-0',
              ].join(' ')}
            >
              <span className="truncate">{theme === 'light' ? 'Dark mode' : 'Light mode'}</span>
              <span
                aria-hidden="true"
                className="toggle-track ml-auto inline-flex h-5 w-9 shrink-0 items-center rounded-full border border-[var(--color-border-strong)] bg-[var(--color-bg)] p-0.5"
              >
                <span
                  data-stretching={knobStretching ? 'true' : undefined}
                  style={{ '--toggle-tx': theme === 'dark' ? '14px' : '0px' } as CSSProperties}
                  className="toggle-knob block h-3.5 w-3.5 rounded-full bg-[var(--color-primary-strong)]"
                />
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Open Settings"
            title={expanded ? undefined : 'Settings'}
            className="focus-ring pressable flex min-h-[40px] w-full cursor-pointer items-center justify-start overflow-hidden rounded-[var(--radius-md)] p-0 text-sm font-medium text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
          >
            <span className="inline-flex h-[40px] w-12 shrink-0 items-center justify-center">
              <SettingsIcon size={18} />
            </span>
            <span
              aria-hidden={!expanded}
              className={[
                'min-w-0 truncate whitespace-nowrap pr-3 transition-opacity duration-[var(--dur-fast)] motion-reduce:transition-none',
                expanded ? 'opacity-100' : 'pointer-events-none opacity-0',
              ].join(' ')}
            >
              Settings
            </span>
          </button>
        </div>
      </aside>

      <div className="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border)] bg-[var(--color-bg)]/90 px-4 py-3 backdrop-blur-xs sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            {!expanded && (
              <h1 className="font-serif-display truncate text-lg font-semibold tracking-tight text-[var(--color-text)]">
                {PRODUCT_NAME}
              </h1>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Chip tone={plainStatus.tone} size="md" icon={statusIcon}>
              {plainStatus.label}
              {plainStatus.progressLabel ? ` (${plainStatus.progressLabel})` : ''}
            </Chip>

            {plainStatus.showEnableAction && (
              <Button
                variant="primary"
                size="sm"
                disabled={onDeviceAI.isEnabling}
                onClick={() => void onDeviceAI.enableLocal()}
              >
                {onDeviceAI.isEnabling ? 'Enabling...' : 'Enable private AI'}
              </Button>
            )}

            {isOffline && (
              <Chip tone="warning" size="md" icon={<WifiOffIcon size={13} />}>
                Offline
              </Chip>
            )}
          </div>
        </header>

        <main
          className={[
            'group/main flex min-h-0 flex-1 flex-col overflow-hidden',
            fullBleed ? 'p-0' : 'px-4 py-4 sm:px-6 has-[[data-full-bleed=true]]:p-0',
          ].join(' ')}
        >
          {onDeviceAI.error && (
            <div
              className={
                fullBleed
                  ? 'px-4 pt-4 sm:px-6'
                  : 'group-has-[[data-full-bleed=true]]/main:px-4 group-has-[[data-full-bleed=true]]/main:pt-4 sm:group-has-[[data-full-bleed=true]]/main:px-6'
              }
            >
              <div
                role="alert"
                className="mx-auto mb-4 w-full max-w-5xl rounded-[var(--radius-md)] border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] p-3.5 text-xs text-[var(--color-danger)]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-medium">
                    <ShieldAlertIcon size={16} className="shrink-0" />
                    <span>Private mode setup could not finish.</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        onDeviceAI.status === 'needs_download'
                          ? void onDeviceAI.enableLocal()
                          : void onDeviceAI.refreshStatus()
                      }
                    >
                      Try again
                    </Button>
                    <Button variant="ghost" size="sm" onClick={onOpenSettings}>
                      Open Settings
                    </Button>
                  </div>
                </div>
                <Details summary="Details" className="mt-2.5 bg-[var(--color-bg)]">
                  <p className="font-mono text-[11px] break-all text-[var(--color-text)]">
                    {onDeviceAI.error}
                  </p>
                </Details>
              </div>
            </div>
          )}

          <div className="h-full min-h-0 flex-1">{children}</div>
        </main>
      </div>
    </div>
  );
}
