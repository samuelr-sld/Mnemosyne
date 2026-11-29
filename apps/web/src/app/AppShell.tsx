import { useState, type ReactNode } from 'react';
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
  InboxIcon,
  MoonIcon,
  PanelLeftIcon,
  SettingsIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  ShieldIcon,
  SunIcon,
  WifiOffIcon,
} from '../components/ui';

export interface AppShellProps {
  route: PrimaryRoute;
  onNavigate: (route: AppRoute) => void;
  inboxStatus: InboxStatus;
  onDeviceAI: OnDeviceAIState;
  isOffline: boolean;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onOpenSettings: () => void;
  /** Allows the active page to opt out of <main> padding so a canvas spans edge to edge. */
  fullBleed?: boolean;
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
  children,
}: AppShellProps) {
  const [expanded, setExpanded] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );

  const visibleRoutes = PRIMARY_ROUTES.filter(
    (item) => item.id !== 'inbox' || shouldShowInbox(inboxStatus)
  );
  const plainStatus = getPlainPrivacyStatusCopy(onDeviceAI.status, onDeviceAI.downloadFraction);

  const statusIcon =
    plainStatus.tone === 'success' ? (
      <ShieldCheckIcon size={13} />
    ) : (
      <ShieldIcon size={13} />
    );

  return (
    <div className="flex h-screen overflow-hidden bg-[var(--color-bg)] text-[var(--color-text)]">
      <aside
        aria-label="Primary navigation"
        className={[
          'flex shrink-0 flex-col justify-between border-r border-[var(--color-border)] bg-[var(--color-surface)] transition-[width] duration-200',
          expanded ? 'w-56' : 'w-[72px]',
        ].join(' ')}
      >
        <div className="flex flex-col gap-5 p-3">
          <div
            className={[
              'flex items-center gap-2.5 px-1.5 pt-1',
              expanded ? 'justify-between' : 'justify-center',
            ].join(' ')}
          >
            <button
              type="button"
              onClick={() => onNavigate('home')}
              aria-label={`${PRODUCT_NAME} Home`}
              className="focus-ring flex min-w-0 cursor-pointer items-center gap-2.5 rounded-[var(--radius-sm)] py-0.5 text-left"
            >
              <img
                src="/brand/mnemosyne-logo.png"
                alt=""
                aria-hidden="true"
                className="h-8 w-auto shrink-0 object-contain"
              />
              {expanded && (
                <span className="font-serif-display truncate text-xl font-semibold tracking-tight text-[var(--color-text)]">
                  {PRODUCT_NAME}
                </span>
              )}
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
                    'focus-ring relative flex min-h-[42px] cursor-pointer items-center gap-3 rounded-[var(--radius-md)] px-3 py-2 text-sm font-medium transition-colors',
                    expanded ? 'justify-start' : 'justify-center px-0',
                    active
                      ? 'bg-[var(--color-surface-elevated)] text-[var(--color-text)] shadow-[var(--shadow-card)] ring-1 ring-[var(--color-border-accent)]'
                      : 'text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]',
                  ].join(' ')}
                >
                  <span
                    className={[
                      'inline-flex shrink-0 items-center',
                      active ? 'text-[var(--color-primary-strong)]' : '',
                    ].join(' ')}
                  >
                    {renderNavIcon(item.id)}
                  </span>
                  {expanded && <span className="min-w-0 truncate">{item.label}</span>}
                  {item.id === 'inbox' && inboxStatus.pending > 0 && (
                    <span
                      className={[
                        'inline-flex items-center justify-center rounded-full bg-[var(--color-primary-strong)] text-[10px] font-semibold text-[var(--color-on-primary)]',
                        expanded ? 'ml-auto px-2 py-0.5' : 'absolute top-1.5 right-1.5 h-4 min-w-[16px] px-1',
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

        <div className="flex flex-col gap-1.5 border-t border-[var(--color-border)] p-3">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
            title={expanded ? undefined : theme === 'light' ? 'Dark theme' : 'Light theme'}
            className={[
              'focus-ring flex min-h-[40px] cursor-pointer items-center gap-3 rounded-[var(--radius-md)] px-3 py-2 text-sm font-medium text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]',
              expanded ? 'justify-start' : 'justify-center px-0',
            ].join(' ')}
          >
            <span className="inline-flex shrink-0 items-center">
              {theme === 'light' ? <MoonIcon size={18} /> : <SunIcon size={18} />}
            </span>
            {expanded && <span>{theme === 'light' ? 'Dark mode' : 'Light mode'}</span>}
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Open Settings"
            title={expanded ? undefined : 'Settings'}
            className={[
              'focus-ring flex min-h-[40px] cursor-pointer items-center gap-3 rounded-[var(--radius-md)] px-3 py-2 text-sm font-medium text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]',
              expanded ? 'justify-start' : 'justify-center px-0',
            ].join(' ')}
          >
            <span className="inline-flex shrink-0 items-center">
              <SettingsIcon size={18} />
            </span>
            {expanded && <span>Settings</span>}
          </button>

          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-label={expanded ? 'Collapse sidebar' : 'Expand sidebar'}
            aria-expanded={expanded}
            title={expanded ? 'Collapse sidebar' : 'Expand sidebar'}
            className={[
              'focus-ring flex min-h-[36px] cursor-pointer items-center gap-3 rounded-[var(--radius-md)] px-3 py-1.5 text-xs font-medium text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]',
              expanded ? 'justify-start' : 'justify-center px-0',
            ].join(' ')}
          >
            <span className="inline-flex shrink-0 items-center">
              <PanelLeftIcon size={17} />
            </span>
            {expanded && <span>Collapse rail</span>}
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
