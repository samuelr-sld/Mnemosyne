import { useCallback, useEffect, useState } from 'react';
import type { InboxStatus, MemoryItem, PendingDecision } from '@hybrid/contracts';
import type { AppRoute } from '../../app/router';
import { useServices } from '../../app/services';
import {
  Button,
  Card,
  Chip,
  Details,
  RefreshIcon,
  ShieldAlertIcon,
  staggerStyle,
} from '../../components/ui';
import {
  buildPrivacyAnswers,
  createInitialPrivacyChoices,
  formatAutoHiddenNote,
  formatPrivacyChoiceValue,
  PRIVACY_CHOICE_KIND_LABEL,
  setAllPrivacyChoices,
  togglePrivacyChoice,
} from '../capture/captureHelpers';
import {
  formatPendingBadge,
  formatSiteOrigin,
  getDecisionTitle,
  safeReadInboxStatus,
  safeReadPendingDecisions,
} from './inboxHelpers';

interface InboxViewProps {
  refreshKey: number;
  inboxStatus: InboxStatus;
  onStatusUpdated: (status: InboxStatus) => void;
  onInspectMemory: (memoryId: string) => void;
  onNavigate?: (route: AppRoute) => void;
}

function formatTimestamp(ms: number): string {
  return new Date(ms).toLocaleString();
}

export function InboxView({
  refreshKey,
  inboxStatus,
  onStatusUpdated,
  onInspectMemory,
  onNavigate,
}: InboxViewProps) {
  const { inbox, memory } = useServices();

  const [decisions, setDecisions] = useState<PendingDecision[]>([]);
  const [choicesById, setChoicesById] = useState<Record<string, Record<string, boolean>>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [busyIds, setBusyIds] = useState<Record<string, boolean>>({});
  const [savedNotice, setSavedNotice] = useState<{
    message: string;
    memoryId?: string;
    flagged?: boolean;
  } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadDecisions = useCallback(async () => {
    try {
      const nextList = await safeReadPendingDecisions(inbox);
      setDecisions(nextList);
      setChoicesById((prev) => {
        const next: Record<string, Record<string, boolean>> = {};
        for (const item of nextList) {
          const defaults = createInitialPrivacyChoices(item.findings);
          const existing = prev[item.id];
          if (!existing) {
            next[item.id] = defaults;
            continue;
          }
          const merged: Record<string, boolean> = {};
          for (const finding of item.findings) {
            merged[finding.text] = existing[finding.text] ?? defaults[finding.text];
          }
          next[item.id] = merged;
        }
        return next;
      });
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to load pending inbox decisions.'
      );
    } finally {
      setIsLoading(false);
    }
  }, [inbox]);

  useEffect(() => {
    void loadDecisions();
    const onFocus = () => {
      void loadDecisions();
    };
    window.addEventListener('focus', onFocus);
    const unsubscribeMemory = memory.subscribe(() => {
      void loadDecisions();
    });
    const unsubscribeInbox =
      inbox.subscribe?.(() => {
        void loadDecisions();
      }) ?? (() => {});
    return () => {
      window.removeEventListener('focus', onFocus);
      unsubscribeMemory();
      unsubscribeInbox();
    };
  }, [inbox, loadDecisions, memory, refreshKey]);

  async function handleRefresh() {
    if (isRefreshing) {
      return;
    }
    setErrorMessage(null);
    setSavedNotice(null);
    setIsRefreshing(true);
    try {
      const nextStatus = await safeReadInboxStatus(inbox);
      onStatusUpdated(nextStatus);
      await loadDecisions();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to refresh inbox status.');
    } finally {
      setIsRefreshing(false);
    }
  }

  async function handleSync() {
    if (isSyncing || inboxStatus.pending === 0) {
      return;
    }
    setErrorMessage(null);
    setSavedNotice(null);
    setIsSyncing(true);
    try {
      const drained = await inbox.sync();
      const nextStatus = await safeReadInboxStatus(inbox);
      onStatusUpdated(nextStatus);
      await loadDecisions();
      if (drained.length > 0) {
        setSavedNotice({
          message:
            drained.length === 1
              ? '1 safe capture saved straight to Brain.'
              : drained.length + ' safe captures saved straight to Brain.',
        });
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Inbox import failed.');
    } finally {
      setIsSyncing(false);
    }
  }

  async function handleResolve(decision: PendingDecision) {
    if (!inbox.resolve || busyIds[decision.id]) {
      return;
    }
    setErrorMessage(null);
    setSavedNotice(null);
    setBusyIds((prev) => ({ ...prev, [decision.id]: true }));
    try {
      const currentChoices =
        choicesById[decision.id] ?? createInitialPrivacyChoices(decision.findings);
      const answers = buildPrivacyAnswers(decision.findings, currentChoices);
      const saved: MemoryItem = await inbox.resolve(decision.id, answers);
      await loadDecisions();
      setSavedNotice({
        message: saved.injectionFlag
          ? 'Saved to Brain (flagged). Review it in Brain before using it in Ask.'
          : 'Saved to Brain.',
        memoryId: saved.id,
        flagged: saved.injectionFlag,
      });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not save this capture.');
    } finally {
      setBusyIds((prev) => {
        const next = { ...prev };
        delete next[decision.id];
        return next;
      });
    }
  }

  async function handleDiscard(decisionId: string) {
    if (!inbox.discard || busyIds[decisionId]) {
      return;
    }
    setErrorMessage(null);
    setSavedNotice(null);
    setBusyIds((prev) => ({ ...prev, [decisionId]: true }));
    try {
      await inbox.discard(decisionId);
      await loadDecisions();
      setSavedNotice({ message: 'Capture discarded.' });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not discard this capture.');
    } finally {
      setBusyIds((prev) => {
        const next = { ...prev };
        delete next[decisionId];
        return next;
      });
    }
  }

  return (
    <div className="h-full overflow-y-auto pr-1">
      <div className="mx-auto w-full max-w-4xl space-y-4 pb-6">
        <Card variant="elevated" padding="md" as="section">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <h2 className="font-serif-display text-2xl font-semibold tracking-tight text-[var(--color-text)]">
                Inbox
              </h2>
              <p className="text-xs text-[var(--color-text-muted)]">
                Safe extension captures save straight to Brain. Captures that need a privacy choice
                or review wait here.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {decisions.length > 0 && (
                <Chip tone="accent" size="md" className="tabular-nums">
                  {formatPendingBadge(decisions.length)}
                </Chip>
              )}
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<RefreshIcon size={14} />}
                disabled={isRefreshing || isSyncing}
                onClick={() => void handleRefresh()}
              >
                {isRefreshing ? 'Refreshing...' : 'Refresh'}
              </Button>
              {inboxStatus.pending > 0 && (
                <Button
                  variant="primary"
                  size="sm"
                  disabled={isSyncing}
                  onClick={() => void handleSync()}
                >
                  {isSyncing ? 'Importing...' : 'Import waiting items'}
                </Button>
              )}
            </div>
          </div>
        </Card>

        {savedNotice && (
          <div
            role="status"
            className="animate-enter flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--color-success-border)] bg-[var(--color-success-bg)] px-4 py-2.5 text-xs font-medium text-[var(--color-success)]"
          >
            <span>{savedNotice.message}</span>
            {savedNotice.memoryId && (
              <Button
                variant={savedNotice.flagged ? 'danger' : 'secondary'}
                size="sm"
                onClick={() => onInspectMemory(savedNotice.memoryId!)}
              >
                {savedNotice.flagged ? 'Review in Brain' : 'Open in Brain'}
              </Button>
            )}
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="space-y-2 rounded-[var(--radius-md)] border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] px-4 py-3 text-xs text-[var(--color-danger)]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium">Could not update extension inbox.</span>
              <Button variant="ghost" size="sm" onClick={() => setErrorMessage(null)}>
                Dismiss
              </Button>
            </div>
            <Details summary="Details" className="bg-[var(--color-bg)]">
              <p className="font-mono text-[11px] break-all text-[var(--color-text)]">
                {errorMessage}
              </p>
            </Details>
          </div>
        )}

        {isLoading ? (
          <Card variant="default" padding="lg" className="text-center text-xs text-[var(--color-text-muted)]">
            Loading pending decisions...
          </Card>
        ) : decisions.length === 0 ? (
          <Card variant="default" padding="lg" className="space-y-3 text-center">
            <p className="font-serif-display text-base font-semibold text-[var(--color-text)]">
              Nothing needs your decision.
            </p>
            <p className="text-xs text-[var(--color-text-muted)]">
              Safe captures from the extension save straight to Brain.
            </p>
            <div className="flex flex-wrap justify-center gap-2 pt-1">
              {inboxStatus.pending > 0 && (
                <Button
                  variant="primary"
                  size="sm"
                  disabled={isSyncing}
                  onClick={() => void handleSync()}
                >
                  {isSyncing ? 'Importing...' : 'Import waiting items'}
                </Button>
              )}
              {onNavigate && (
                <Button variant="secondary" size="sm" onClick={() => onNavigate('brain')}>
                  Open Brain
                </Button>
              )}
            </div>
          </Card>
        ) : (
          <ul aria-label="Pending extension decisions" className="space-y-3">
            {decisions.map((decision, index) => {
              const origin = formatSiteOrigin(decision.siteUrl);
              const title = getDecisionTitle(decision.title, decision.text);
              const autoHiddenNote = formatAutoHiddenNote(decision.hiddenAutomatically);
              const choices =
                choicesById[decision.id] ?? createInitialPrivacyChoices(decision.findings);
              const isBusy = Boolean(busyIds[decision.id]);

              return (
                <Card
                  key={decision.id}
                  as="li"
                  variant="elevated"
                  padding="md"
                  style={staggerStyle(index, 'row')}
                  className="stagger-row space-y-3"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="min-w-0 break-words text-sm font-semibold text-[var(--color-text)]">
                        {title}
                      </h3>
                      {decision.flagged && (
                        <Chip tone="danger" size="sm" icon={<ShieldAlertIcon size={12} />}>
                          Flagged
                        </Chip>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--color-text-muted)]">
                      <span className="font-medium text-[var(--color-text)]">{origin.host}</span>
                      <span>Captured {formatTimestamp(decision.capturedAt)}</span>
                    </div>
                  </div>

                  {autoHiddenNote && (
                    <p className="text-xs text-[var(--color-text-muted)]">{autoHiddenNote}</p>
                  )}

                  {decision.flagged && (
                    <div className="rounded-[var(--radius-sm)] border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] px-3 py-2 text-xs text-[var(--color-danger)]">
                      Possible prompt injection detected. Saving keeps this note flagged and
                      excluded from Ask until you review it in Brain.
                    </div>
                  )}

                  {decision.findings.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--color-text-muted)]">
                        <span>Hide these before saving? Tap a chip to Keep instead.</span>
                        {decision.findings.length >= 2 && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={
                                isBusy ||
                                decision.findings.every(
                                  (f) => (choices[f.text] ?? f.suggestion === 'hide') === true
                                )
                              }
                              onClick={() =>
                                setChoicesById((prev) => ({
                                  ...prev,
                                  [decision.id]: setAllPrivacyChoices(decision.findings, true),
                                }))
                              }
                              className="focus-ring cursor-pointer rounded-[var(--radius-sm)] px-1.5 py-0.5 underline underline-offset-2 hover:text-[var(--color-text)] disabled:cursor-not-allowed disabled:opacity-50 disabled:no-underline"
                            >
                              Hide all
                            </button>
                            <span aria-hidden="true">/</span>
                            <button
                              type="button"
                              disabled={
                                isBusy ||
                                decision.findings.every(
                                  (f) => (choices[f.text] ?? f.suggestion === 'hide') === false
                                )
                              }
                              onClick={() =>
                                setChoicesById((prev) => ({
                                  ...prev,
                                  [decision.id]: setAllPrivacyChoices(decision.findings, false),
                                }))
                              }
                              className="focus-ring cursor-pointer rounded-[var(--radius-sm)] px-1.5 py-0.5 underline underline-offset-2 hover:text-[var(--color-text)] disabled:cursor-not-allowed disabled:opacity-50 disabled:no-underline"
                            >
                              Keep all
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {decision.findings.map((finding) => {
                          const isHidden =
                            choices[finding.text] ?? finding.suggestion === 'hide';
                          const kindLabel = PRIVACY_CHOICE_KIND_LABEL[finding.kind];
                          return (
                            <button
                              key={finding.text}
                              type="button"
                              aria-pressed={isHidden}
                              aria-label={
                                finding.text +
                                ', ' +
                                kindLabel +
                                ', ' +
                                (isHidden ? 'Hide' : 'Keep')
                              }
                              title={finding.text}
                              disabled={isBusy}
                              onClick={() =>
                                setChoicesById((prev) => ({
                                  ...prev,
                                  [decision.id]: togglePrivacyChoice(
                                    prev[decision.id] ??
                                      createInitialPrivacyChoices(decision.findings),
                                    finding.text
                                  ),
                                }))
                              }
                              className={[
                                'focus-ring pressable inline-flex max-w-full cursor-pointer flex-wrap items-center gap-x-1.5 gap-y-0.5 rounded-full border px-3 py-1.5 text-left text-xs font-medium transition-colors',
                                isHidden
                                  ? 'border-[var(--color-primary-strong)] bg-[var(--color-primary-strong)] text-[var(--color-on-primary)]'
                                  : 'border-[var(--color-border-strong)] bg-[var(--color-bg)] text-[var(--color-text-muted)] line-through hover:text-[var(--color-text)]',
                              ].join(' ')}
                            >
                              <span aria-hidden="true">{isHidden ? '\u2713' : '\u25CB'}</span>
                              <span className="break-all">
                                {formatPrivacyChoiceValue(finding.text, finding.kind)}
                              </span>
                              <span className="shrink-0 opacity-75">
                                {'\u00B7 ' + kindLabel}
                              </span>
                              <span className="shrink-0 rounded-full bg-black/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide dark:bg-white/15">
                                {isHidden ? 'Hide' : 'Keep'}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <Details summary="Show note">
                    <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap break-words font-sans text-xs leading-relaxed text-[var(--color-text)]">
                      {decision.text}
                    </pre>
                  </Details>

                  <div className="flex flex-wrap items-center gap-2 border-t border-[var(--color-border)] pt-3">
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={isBusy}
                      loading={isBusy}
                      onClick={() => void handleResolve(decision)}
                    >
                      Save to Brain
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={isBusy}
                      onClick={() => void handleDiscard(decision.id)}
                    >
                      Discard
                    </Button>
                  </div>
                </Card>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
