import type { CSSProperties } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type {
  EgressPreview,
  EgressResult,
  EgressSuggestion,
  InferenceResult,
} from '@hybrid/contracts';
import { PRIVACY_CLAIM } from '../app/branding';
import { useServices } from '../app/services';
import { TracePanel } from '../features/trace/TracePanel';
import { formatRanLine } from '../features/trace/traceHelpers';
import { SafeMarkdown } from './SafeMarkdown';
import {
  allocateGatePlaceholder,
  applyEgressSuggestionAction,
  buildGateSummaryLine,
  computeEgressGateState,
  extractFindingSnippet,
  getVisibleEgressSuggestions,
  parseEarlierChatFromPayload,
  redactFindingsInText,
  redactTextRange,
  rehydrateGatePlaceholders,
  segmentPayloadPlaceholders,
  segmentTextWithFindings,
  suggestionDismissKey,
  plainCategoryLabel,
  summarizeHiddenItems,
} from './egressGateHelpers';
import { Button, Details, getTriggerTransformOrigin, MOTION_DURATIONS, prefersReducedMotion } from './ui';

export interface EgressGatePreviewProps {
  preview: EgressPreview;
  onPreviewUpdate: (next: EgressPreview) => void;
  onApproved: (result: EgressResult) => void;
  onCancel: () => void;
  isOffline?: boolean;
  memoryTitles?: ReadonlyMap<string, string>;
  questionRulesOnly?: boolean;
  /** Notes in the outbound payload, for the summary line. */
  noteCount: number;
  requestLabel?: string;
  /**
   * Set when this question can be answered on the device instead. If the connection drops or the send fails, the gate
   * drops its draft and calls this; the gate sends nothing more.
   */
  onFallback?: (reason: 'offline' | 'cloud_failed') => void;
}

function renderSegmentedPlaceholders(text: string) {
  return segmentPayloadPlaceholders(text).map((seg, idx) =>
    seg.isPlaceholder ? (
      <span
        key={idx}
        className="rounded-[var(--radius-sm)] bg-[var(--color-success-bg)] px-1 py-0.5 text-[var(--color-success)] ring-1 ring-[var(--color-success-border)]"
      >
        {seg.text}
      </span>
    ) : (
      <span key={idx}>{seg.text}</span>
    )
  );
}

/** Points the popover origin at the focused control, which is the one that opened the window. */
function setOriginFromTrigger(dialog: HTMLDivElement | null) {
  if (dialog && !dialog.style.getPropertyValue('--mn-origin')) {
    const trigger = document.activeElement === document.body ? null : document.activeElement;
    dialog.style.setProperty('--mn-origin', getTriggerTransformOrigin(trigger, dialog, 'center'));
  }
}

/**
 * The window closes at once; a copy of it, which takes no clicks, shrinks back toward the trigger.
 * Nothing waits for the animation, and ids and roles are stripped so the copy never matches a query.
 */
function leaveTowardTrigger(overlay: HTMLDivElement | null) {
  if (!overlay || prefersReducedMotion()) {
    return;
  }
  const ghost = overlay.cloneNode(true) as HTMLDivElement;
  for (const el of [ghost, ...ghost.querySelectorAll('*')]) {
    for (const name of ['id', 'role', 'aria-label', 'aria-labelledby', 'aria-modal']) {
      el.removeAttribute(name);
    }
  }
  ghost.inert = true;
  ghost.setAttribute('aria-hidden', 'true');
  ghost.setAttribute('data-exit-copy', '');
  ghost.classList.add('pointer-events-none', 'animate-crossfade-exit');
  ghost.firstElementChild?.classList.replace('animate-popover', 'animate-popover-exit');
  document.body.appendChild(ghost);
  // A copy starts scrolled to the top; keep it where the reader was.
  const scrolled = overlay.querySelectorAll('.overflow-y-auto');
  ghost.querySelectorAll('.overflow-y-auto').forEach((el, i) => {
    el.scrollTop = scrolled[i]?.scrollTop ?? 0;
  });
  window.setTimeout(() => ghost.remove(), MOTION_DURATIONS.exitBase);
}

export function EgressGatePreview({
  preview,
  onPreviewUpdate,
  onApproved,
  onCancel,
  isOffline = false,
  memoryTitles,
  questionRulesOnly = false,
  noteCount,
  requestLabel = 'your question',
  onFallback,
}: EgressGatePreviewProps) {
  const { egress } = useServices();
  const [draftText, setDraftText] = useState<string>(preview.payload);
  const [lastScannedText, setLastScannedText] = useState<string>(preview.payload);
  const [selectionRange, setSelectionRange] = useState<{ start: number; end: number }>({
    start: 0,
    end: 0,
  });
  const [lastScanNote, setLastScanNote] = useState<string | null>(null);
  const [gateError, setGateError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<'rescan' | 'approve' | null>(null);
  const [dismissedSuggestionKeys, setDismissedSuggestionKeys] = useState<Set<string>>(
    () => new Set()
  );

  const [showPayload, setShowPayload] = useState(false);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useRef(true);
  const opSeqRef = useRef(0);
  const prevDraftIdRef = useRef(preview.draftId);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const gateKeyToPlaceholderRef = useRef<Map<string, string>>(new Map());
  const gatePlaceholderToValueRef = useRef<Map<string, string>>(new Map());
  const gatePlaceholderCategoryRef = useRef<Map<string, string>>(new Map());

  useEffect(() => {
    mountedRef.current = true;
    const keyMap = gateKeyToPlaceholderRef.current;
    const valueMap = gatePlaceholderToValueRef.current;
    const categoryMap = gatePlaceholderCategoryRef.current;
    return () => {
      mountedRef.current = false;
      keyMap.clear();
      valueMap.clear();
      categoryMap.clear();
    };
  }, []);

  useEffect(() => {
    if (prevDraftIdRef.current !== preview.draftId) {
      prevDraftIdRef.current = preview.draftId;
      setDraftText(preview.payload);
      setLastScannedText(preview.payload);
      setSelectionRange({ start: 0, end: 0 });
      setLastScanNote(null);
      setGateError(null);
      setDismissedSuggestionKeys(new Set());
      setShowPayload(false);
      gateKeyToPlaceholderRef.current.clear();
      gatePlaceholderToValueRef.current.clear();
      gatePlaceholderCategoryRef.current.clear();
    }
  }, [preview.draftId, preview.payload]);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  const isBusy = busyAction !== null;

  const handleCancel = useCallback(() => {
    if (isBusy) {
      return;
    }
    opSeqRef.current++;
    gateKeyToPlaceholderRef.current.clear();
    gatePlaceholderToValueRef.current.clear();
    gatePlaceholderCategoryRef.current.clear();
    egress.cancel(preview.draftId);
    leaveTowardTrigger(overlayRef.current);
    onCancel();
  }, [egress, isBusy, onCancel, preview.draftId]);

  useEffect(() => {
    function onKeyDown(e: globalThis.KeyboardEvent) {
      if (e.key === 'Escape' && !isBusy) {
        e.preventDefault();
        handleCancel();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleCancel, isBusy]);

  // Send takes focus when the card opens, or Cancel while Send is off.
  useEffect(() => {
    const root = overlayRef.current;
    const send = root?.querySelector<HTMLButtonElement>('[data-egress-send]');
    const target = send && !send.disabled ? send : root?.querySelector<HTMLButtonElement>('[data-egress-cancel]');
    target?.focus({ preventScroll: true });
  }, [preview.draftId]);

  const fellBackRef = useRef<string | null>(null);
  const fallBack = useCallback(
    (reason: 'offline' | 'cloud_failed') => {
      if (!onFallback || fellBackRef.current === preview.draftId) {
        return;
      }
      fellBackRef.current = preview.draftId;
      opSeqRef.current++;
      gateKeyToPlaceholderRef.current.clear();
      gatePlaceholderToValueRef.current.clear();
      gatePlaceholderCategoryRef.current.clear();
      egress.cancel(preview.draftId);
      leaveTowardTrigger(overlayRef.current);
      onFallback(reason);
    },
    [egress, onFallback, preview.draftId]
  );

  // A send in flight is left to fail or finish by itself, so an answer can never arrive twice.
  useEffect(() => {
    if (isOffline && !isBusy) {
      fallBack('offline');
    }
  }, [isOffline, isBusy, fallBack]);

  const gateState = useMemo(
    () =>
      computeEgressGateState({
        preview,
        draftText,
        isBusy,
        isOffline,
        gatePlaceholderCategories: gatePlaceholderCategoryRef.current,
      }),
    [preview, draftText, isBusy, isOffline]
  );

  const visibleSuggestions = useMemo(
    () => getVisibleEgressSuggestions(preview.suggestions, dismissedSuggestionKeys),
    [preview.suggestions, dismissedSuggestionKeys]
  );

  const payloadSegments = useMemo(
    () => segmentPayloadPlaceholders(preview.payload),
    [preview.payload]
  );

  const payloadHistory = useMemo(
    () => parseEarlierChatFromPayload(preview.payload),
    [preview.payload]
  );

  const unresolvedSegments = useMemo(
    () =>
      gateState.hasUnresolved
        ? segmentTextWithFindings(lastScannedText, gateState.sortedUnresolved)
        : [],
    [gateState.hasUnresolved, gateState.sortedUnresolved, lastScannedText]
  );

  // The exact text opens by itself when it needs attention: unresolved findings, or edits waiting for a re-scan.
  const mustShowPayload = gateState.hasUnresolved || gateState.needsRescan;
  useEffect(() => {
    if (mustShowPayload) {
      setShowPayload(true);
    }
  }, [mustShowPayload]);

  const hiddenSummary = summarizeHiddenItems(
    Object.fromEntries(gateState.sortedCategories.map((item) => [item.category, item.count]))
  );
  const earlierTurnCount = payloadHistory.earlierTurns.length;
  const summaryLine = buildGateSummaryLine({
    noteCount,
    requestLabel,
    earlierTurnCount,
    hasEarlierChat: payloadHistory.rawHistoryBlock !== null,
    hiddenCount: gateState.sortedCategories.reduce((total, item) => total + item.count, 0),
  });
  // Anything that may still be visible is said on the card itself, so one click never hides that risk.
  const visibleCount = visibleSuggestions.filter((s) => !s.redacted).length;
  const cardWarnings = [
    questionRulesOnly ? 'Your question got basic privacy only.' : null,
    preview.rulesOnlyMemoryIds.length > 0
      ? preview.rulesOnlyMemoryIds.length +
        (preview.rulesOnlyMemoryIds.length === 1 ? ' note has' : ' notes have') +
        ' basic privacy only.'
      : null,
    visibleCount > 0
      ? visibleCount + (visibleCount === 1 ? ' possible private item is' : ' possible private items are') + ' still visible.'
      : null,
  ].filter(Boolean);

  async function runRescan(nextText: string, successNote?: string) {
    if (isBusy) {
      return;
    }
    const seq = ++opSeqRef.current;
    setDraftText(nextText);
    setGateError(null);
    setLastScanNote(null);
    setBusyAction('rescan');

    try {
      const updated = await egress.edit(preview.draftId, nextText);
      if (!mountedRef.current || seq !== opSeqRef.current) {
        return;
      }
      setLastScannedText(nextText);
      onPreviewUpdate(updated);
      if (updated.unresolved.length === 0) {
        setLastScanNote(
          successNote ?? 'Re-scan clean. Outbound payload updated and ready for approval.'
        );
      }
    } catch (err) {
      if (!mountedRef.current || seq !== opSeqRef.current) {
        return;
      }
      setGateError(err instanceof Error ? err.message : 'Re-scan failed.');
    } finally {
      if (mountedRef.current && seq === opSeqRef.current) {
        setBusyAction(null);
      }
    }
  }

  function handleAcceptSuggestion(suggestion: EgressSuggestion) {
    if (isBusy || gateState.needsRescan || suggestion.redacted) {
      return;
    }
    const { key, placeholder } = allocateGatePlaceholder(
      suggestion,
      preview.payload,
      gateKeyToPlaceholderRef.current
    );
    const next = applyEgressSuggestionAction(preview.payload, suggestion, placeholder);
    if (!next.changed) {
      return;
    }
    gateKeyToPlaceholderRef.current.set(key, placeholder);
    gatePlaceholderToValueRef.current.set(placeholder, suggestion.original);
    gatePlaceholderCategoryRef.current.set(placeholder, suggestion.category);
    void runRescan(
      next.text,
      'Redacted suggested span as ' + placeholder + ' and re-scanned outbound payload.'
    );
  }

  function handleDismissSuggestion(suggestion: EgressSuggestion) {
    if (isBusy) {
      return;
    }
    if (suggestion.redacted) {
      if (gateState.needsRescan) {
        return;
      }
      const next = applyEgressSuggestionAction(preview.payload, suggestion);
      if (!next.changed) {
        return;
      }
      void runRescan(next.text, 'Restored original text and re-scanned outbound payload.');
      return;
    }

    const key = suggestionDismissKey(suggestion);
    setDismissedSuggestionKeys((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });
  }

  async function handleApprove() {
    if (!gateState.canApprove) {
      return;
    }
    const seq = ++opSeqRef.current;
    setGateError(null);
    setBusyAction('approve');

    try {
      const result = await egress.approve(preview.draftId);
      if (!mountedRef.current || seq !== opSeqRef.current) {
        return;
      }
      const answer = rehydrateGatePlaceholders(result.answer, gatePlaceholderToValueRef.current);
      gateKeyToPlaceholderRef.current.clear();
      gatePlaceholderToValueRef.current.clear();
      gatePlaceholderCategoryRef.current.clear();
      leaveTowardTrigger(overlayRef.current);
      onApproved({ ...result, answer });
    } catch (err) {
      if (!mountedRef.current || seq !== opSeqRef.current) {
        return;
      }
      if (onFallback && !(err instanceof Error && err.name === 'ChatFullError')) {
        fallBack(navigator.onLine === false ? 'offline' : 'cloud_failed');
        return;
      }
      setGateError(err instanceof Error ? err.message : 'Egress approval failed.');
    } finally {
      if (mountedRef.current && seq === opSeqRef.current) {
        setBusyAction(null);
      }
    }
  }

  function syncSelectionFromTextarea() {
    const el = textareaRef.current;
    if (!el) {
      return;
    }
    setSelectionRange({ start: el.selectionStart, end: el.selectionEnd });
  }

  function handleManualRedactSelection() {
    if (isBusy) {
      return;
    }
    const el = textareaRef.current;
    const start = el ? el.selectionStart : selectionRange.start;
    const end = el ? el.selectionEnd : selectionRange.end;
    const redacted = redactTextRange(draftText, start, end);
    if (!redacted.changed) {
      return;
    }

    setDraftText(redacted.text);
    setLastScanNote(null);
    setGateError(null);
    setSelectionRange({ start: redacted.cursorPos, end: redacted.cursorPos });

    requestAnimationFrame(() => {
      if (mountedRef.current && textareaRef.current) {
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(redacted.cursorPos, redacted.cursorPos);
      }
    });
  }

  function handleRedactFindingsAndRescan() {
    if (isBusy || !gateState.hasUnresolved) {
      return;
    }
    const { text } = redactFindingsInText(draftText, gateState.sortedUnresolved);
    void runRescan(text);
  }

  function handleEditorKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && gateState.canRescan) {
      e.preventDefault();
      void runRescan(draftText);
    }
  }

  const hasSelection = selectionRange.end > selectionRange.start;

  return (
    <div
      ref={overlayRef}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--color-scrim)] p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          handleCancel();
        }
      }}
    >
      <div
        ref={setOriginFromTrigger}
        role="dialog"
        aria-modal="true"
        aria-labelledby="egress-gate-title"
        className={
          'animate-popover flex max-h-[90vh] tabular-nums w-full flex-col overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] shadow-2xl shadow-none ' +
          (showPayload ? 'max-w-3xl' : 'max-w-md')
        }
      >
        <header className="space-y-1.5 px-5 pt-4">
          <h3 id="egress-gate-title" className="font-serif-display text-xl font-semibold text-[var(--color-text)]">
            Send to cloud?
          </h3>
          <p data-egress-summary className="text-sm text-[var(--color-text)]">
            {summaryLine}
          </p>
        </header>

        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-3">
          {cardWarnings.length > 0 && (
            <p className="rounded-[var(--radius-sm)] border border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] px-3 py-2 text-xs text-[var(--color-warning)]">
              {cardWarnings.join(' ')} Check &quot;Review what&apos;s sent&quot;.
            </p>
          )}

          {gateState.hasUnresolved && (
            <section
              role="alert"
              aria-label="Unresolved re-scan findings"
              className="space-y-3 rounded-[var(--radius-lg)] border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] p-4 text-xs text-[var(--color-danger)]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold text-[var(--color-danger)]">
                  Private text found ({preview.unresolved.length}): Send is off until you
                  hide it.
                </div>
                {draftText === lastScannedText && (
                  <Button variant="danger" size="sm"
                    disabled={isBusy}
                    onClick={handleRedactFindingsAndRescan}
                  >
                    Redact findings & re-scan
                  </Button>
                )}
              </div>

              <pre className="max-h-32 overflow-auto whitespace-pre-wrap rounded-[var(--radius-sm)] border border-[var(--color-danger-border)] bg-[var(--color-bg)] p-2.5 font-mono text-xs text-[var(--color-text)]">
                {unresolvedSegments.map((seg, idx) =>
                  seg.finding ? (
                    <mark
                      key={idx}
                      title={
                        seg.finding.category +
                        ' (' +
                        seg.finding.tier +
                        ', [' +
                        seg.finding.start +
                        '..' +
                        seg.finding.end +
                        '])'
                      }
                      className="rounded-[var(--radius-sm)] bg-[var(--color-danger-bg)] px-0.5 text-[var(--color-danger)] ring-1 ring-[var(--color-danger-border)]"
                    >
                      {seg.text}
                    </mark>
                  ) : (
                    <span key={idx}>{seg.text}</span>
                  )
                )}
              </pre>

              <Details summary="Details">
              <ul className="space-y-1 font-mono text-xs text-[var(--color-danger)]">
                {gateState.sortedUnresolved.map((f, idx) => {
                  const snippet = extractFindingSnippet(lastScannedText, f);
                  return (
                    <li key={idx}>
                      {f.category} ({f.tier}, {f.source}, [{f.start}..{f.end}])
                      {snippet ? ': "' + snippet + '"' : ''}
                    </li>
                  );
                })}
              </ul>
              </Details>
            </section>
          )}

          <Details
            summary="Review what's sent"
            open={showPayload}
            onOpenChange={setShowPayload}
          >
            <div className="space-y-4 text-[var(--color-text)]">
          <section aria-label="Redaction counts by category">
            <p className="text-sm text-[var(--color-text)]">{hiddenSummary}</p>
          </section>

          {questionRulesOnly && (
            <div className="rounded-[var(--radius-lg)] border border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] p-3.5 text-xs text-[var(--color-warning)]">
              <div className="font-semibold text-[var(--color-warning)]">
                Your question got basic privacy only
              </div>
              <p className="mt-1 text-[var(--color-warning)]">
                On-device AI is not running, so names, addresses, or project names in your question
                may not be hidden. Read the exact text before you approve.
              </p>
            </div>
          )}

          {preview.rulesOnlyMemoryIds.length > 0 && (
            <div className="rounded-[var(--radius-lg)] border border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] p-3.5 text-xs text-[var(--color-warning)]">
              <div className="font-semibold text-[var(--color-warning)]">
                {preview.rulesOnlyMemoryIds.length} note
                {preview.rulesOnlyMemoryIds.length === 1 ? ' has' : 's have'} basic privacy only
              </div>
              <p className="mt-1">
                Names or project names may still be visible in:{' '}
                <span className="font-semibold">
                  {preview.rulesOnlyMemoryIds.map((id) => memoryTitles?.get(id) ?? id).join(', ')}
                </span>
                . Keys, contacts, IDs and addresses were hidden. Check the exact text and redact
                anything else before sending.
              </p>
            </div>
          )}

          {visibleSuggestions.length > 0 && (
            <section
              aria-label="Possible private info"
              className="space-y-2.5 rounded-[var(--radius-lg)] border border-[var(--color-soft-border)] bg-[var(--color-soft-bg)] p-3.5 text-xs text-[var(--color-soft)]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold text-[var(--color-soft)]">
                  Possible private info ({visibleSuggestions.length})
                </div>
              </div>

              <p className="text-[var(--color-soft)]">
                These do not block sending. Names and addresses stay visible unless you accept hiding them. Items already hidden
                can be restored with Dismiss.
              </p>

              {gateState.needsRescan && (
                <p className="text-xs text-[var(--color-warning)]">
                  Re-scan your edited text before applying payload suggestion edits.
                </p>
              )}

              <ul className="space-y-2">
                {visibleSuggestions.map((s, rowIndex) => {
                  const spanText = preview.payload.slice(s.start, s.end);
                  return (
                    <li
                      key={s.start + '-' + s.end + '-' + String(s.redacted)}
                      style={{ '--row-index': rowIndex } as CSSProperties}
                      className="stagger-row flex flex-wrap items-center justify-between gap-2 py-1"
                    >
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className={s.redacted ? 'font-mono text-[var(--color-text)]' : 'text-[var(--color-text)]'}>
                          {s.redacted ? spanText : '"' + spanText + '"'}
                        </span>
                        <span className="text-[var(--color-soft)]">
                          {plainCategoryLabel(s.category)}
                        </span>
                        {s.redacted ? (
                          <span className="text-[var(--color-success)]">
                            Hidden (original: &quot;{s.original}&quot;)
                          </span>
                        ) : (
                          <span className="text-[var(--color-text-muted)]">still visible</span>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {!s.redacted && (
                          <Button variant="secondary" size="sm"
                            disabled={isBusy || gateState.needsRescan}
                            onClick={() => handleAcceptSuggestion(s)}
                          >
                            Accept
                          </Button>
                        )}
                        <Button variant="secondary" size="sm"
                          disabled={isBusy || (s.redacted && gateState.needsRescan)}
                          onClick={() => handleDismissSuggestion(s)}
                        >
                          Dismiss
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {payloadHistory.rawHistoryBlock !== null && (
            <section
              aria-label="Earlier chat turns in outbound payload"
              className="space-y-2 rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-accent-tint)] p-3.5 text-xs text-[var(--color-primary-strong)]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold text-[var(--color-primary-strong)]">Earlier chat turns being sent</div>
                <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-accent-tint)] px-2 py-0.5 text-xs font-medium text-[var(--color-primary-strong)]">
                  {payloadHistory.earlierTurns.length > 0
                    ? payloadHistory.earlierTurns.length +
                      ' turn' +
                      (payloadHistory.earlierTurns.length === 1 ? '' : 's')
                    : 'Included'}
                </span>
              </div>
              <p className="text-[var(--color-primary-strong)]">
                Included automatically in the outbound payload below. Review or redact any details
                in the inline editor before approving.
              </p>
              {payloadHistory.earlierTurns.length > 0 ? (
                <ol className="space-y-2">
                  {payloadHistory.earlierTurns.map((turn, idx) => (
                    <li
                      key={idx}
                      className="space-y-1 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-bg)] p-2.5 font-mono text-xs text-[var(--color-text)]"
                    >
                      <div className="whitespace-pre-wrap">
                        <span className="font-semibold text-[var(--color-primary-strong)]">Q: </span>
                        {renderSegmentedPlaceholders(turn.question)}
                      </div>
                      {turn.answer && (
                        <div className="whitespace-pre-wrap text-[var(--color-text-muted)]">
                          <span className="font-semibold text-[var(--color-success)]">A: </span>
                          {renderSegmentedPlaceholders(turn.answer)}
                        </div>
                      )}
                    </li>
                  ))}
                </ol>
              ) : (
                <pre className="max-h-36 overflow-auto whitespace-pre-wrap rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-bg)] p-2.5 font-mono text-xs text-[var(--color-text)]">
                  {renderSegmentedPlaceholders(payloadHistory.rawHistoryBlock)}
                </pre>
              )}
            </section>
          )}

          <section aria-label="Exact outbound payload" className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-[var(--color-text)]">
                Exactly what is sent (last checked copy)
              </span>
              {gateState.hasUnresolved ? (
                <span className="rounded-full border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] px-2.5 py-0.5 text-xs font-medium text-[var(--color-danger)]">
                  Blocked by findings
                </span>
              ) : gateState.needsRescan ? (
                <span className="rounded-full border border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] px-2.5 py-0.5 text-xs font-medium text-[var(--color-warning)]">
                  Re-scan required
                </span>
              ) : (
                <span className="rounded-full border border-[var(--color-success-border)] bg-[var(--color-success-bg)] px-2.5 py-0.5 text-xs font-medium text-[var(--color-success)]">
                  Ready to send
                </span>
              )}
            </div>

            <pre className="max-h-56 overflow-auto whitespace-pre-wrap rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-bg)] p-3 font-mono text-xs text-[var(--color-text)]">
              {payloadSegments.length === 0
                ? '(empty payload)'
                : payloadSegments.map((seg, idx) =>
                    seg.isPlaceholder ? (
                      <span
                        key={idx}
                        className="rounded-[var(--radius-sm)] bg-[var(--color-success-bg)] px-1 py-0.5 text-[var(--color-success)] ring-1 ring-[var(--color-success-border)]"
                      >
                        {seg.text}
                      </span>
                    ) : (
                      <span key={idx}>{seg.text}</span>
                    )
                  )}
            </pre>
          </section>

          <section aria-label="Manual redaction editor" className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="egress-gate-editor"
                className="text-xs font-medium text-[var(--color-text)]"
              >
                Edit or hide more
              </label>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" size="sm"
                  disabled={!gateState.canRescan}
                  onClick={() => void runRescan(draftText)}
                >
                  {busyAction === 'rescan' ? 'Re-scanning...' : 'Re-scan edited text'}
                </Button>
                <Button variant="secondary" size="sm"
                  disabled={isBusy || !hasSelection}
                  onClick={handleManualRedactSelection}
                >
                  Redact selection
                </Button>
                {gateState.canRevert && (
                  <Button variant="secondary" size="sm"
                    disabled={isBusy}
                    onClick={() => void runRescan(preview.payload)}
                  >
                    Revert to last clean payload
                  </Button>
                )}
              </div>
            </div>

            <textarea
              id="egress-gate-editor"
              ref={textareaRef}
              rows={6}
              disabled={isBusy}
              value={draftText}
              onChange={(e) => {
                setDraftText(e.target.value);
                setLastScanNote(null);
                setGateError(null);
              }}
              onSelect={syncSelectionFromTextarea}
              onKeyUp={syncSelectionFromTextarea}
              onMouseUp={syncSelectionFromTextarea}
              onKeyDown={handleEditorKeyDown}
              className="w-full rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 font-mono text-xs text-[var(--color-text)] disabled:opacity-60"
            />

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-[var(--color-text-muted)]">
                Highlight text and click Redact selection, or edit directly. Ctrl+Enter to re-scan.
              </span>
              {gateState.needsRescan && !gateState.hasUnresolved && (
                <span className="text-[var(--color-warning)]">
                  Edited text must be re-scanned before Send unlocks.
                </span>
              )}
              {!gateState.needsRescan && !gateState.hasUnresolved && lastScanNote && (
                <span className="text-[var(--color-success)]">{lastScanNote}</span>
              )}
            </div>
          </section>

          <Details summary="Details">
            <p className="break-all font-mono">
              draft {preview.draftId} | {preview.redactedCount} automated redaction
              {preview.redactedCount === 1 ? '' : 's'} | {preview.payload.length} outbound chars
            </p>
            {gateState.sortedCategories.length > 0 && (
              <p className="mt-1 font-mono">
                {gateState.sortedCategories.map((c) => c.category + ': ' + c.count).join(', ')}
              </p>
            )}
            {preview.rulesOnlyMemoryIds.length > 0 && (
              <p className="mt-1 break-all font-mono">rules_only: {preview.rulesOnlyMemoryIds.join(', ')}</p>
            )}
          </Details>
            </div>
          </Details>

          {gateError && (
            <div
              role="alert"
              className="space-y-1 rounded-[var(--radius-lg)] border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] p-3 text-xs text-[var(--color-danger)]"
            >
              <div>The request could not continue.</div>
              <div className="text-xs text-[var(--color-danger)]">
                Your draft is still here and nothing new was sent. Edit, try Send again,
                or Cancel.
              </div>
              <Details summary="Details">
                <p className="break-all font-mono">{gateError}</p>
              </Details>
            </div>
          )}
        </div>

        <footer className="space-y-2.5 px-5 pt-1 pb-4">
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" size="sm"
              data-egress-send
              disabled={!gateState.canApprove}
              onClick={() => void handleApprove()}
              // A key still held down from the composer must never approve.
              onKeyDown={(e) => {
                if (e.repeat) {
                  e.preventDefault();
                }
              }}
            >
              {busyAction === 'approve' ? 'Sending...' : 'Send'}
            </Button>
            <Button variant="secondary" size="sm"
              data-egress-cancel
              disabled={isBusy}
              onClick={handleCancel}
            >
              Cancel
            </Button>
          </div>
          <p className="text-xs text-[var(--color-text-muted)]">
            {gateState.approveDisabledReason ? (
              <span
                className={
                  gateState.hasUnresolved
                    ? 'font-medium text-[var(--color-danger)]'
                    : 'font-medium text-[var(--color-warning)]'
                }
              >
                {gateState.approveDisabledReason}
              </span>
            ) : (
              PRIVACY_CLAIM + ' Send saves a record of this exact text on your device first.'
            )}
          </p>
        </footer>
      </div>
    </div>
  );
}

export { EgressGatePreview as EgressGateModal };

export interface EgressResultViewProps {
  result: EgressResult;
  isOffline: boolean;
  showTrace?: boolean;
  previousInference?: InferenceResult | null;
  citationCount?: number;
}

export function EgressResultView({
  result,
  isOffline,
  showTrace = true,
  previousInference = null,
  citationCount,
}: EgressResultViewProps) {
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <p className="text-xs font-semibold text-[var(--color-info)]">
          Cloud answer. Your private details were put back on this device.
        </p>
        <SafeMarkdown
          text={result.answer.text}
          unknownPlaceholders={result.answer.unknownPlaceholders}
          className="mt-2 space-y-2 text-sm text-[var(--color-text)]"
        />
        {result.answer.unknownPlaceholders.length > 0 && (
          <div className="mt-3 rounded-[var(--radius-sm)] border border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] p-2.5 text-[var(--color-warning)]">
            Some hidden items could not be put back and are marked in the answer:{' '}
            <span className="font-mono">
              {result.answer.unknownPlaceholders.map((p) => p.placeholder).join(', ')}
            </span>
          </div>
        )}
      </div>
      {showTrace && (
        <>
          <p className="text-xs text-[var(--color-text-muted)]">{formatRanLine(result.result)}</p>
          <Details summary="Details">
            <p className="mb-2 break-all font-mono">
              log {result.log.id} | {result.log.redactedCount} redacted
            </p>
            <TracePanel
              inference={result.result}
              previousInference={previousInference}
              citationCount={citationCount}
              redactedCount={result.log.redactedCount}
              isOffline={isOffline}
            />
          </Details>
        </>
      )}
    </div>
  );
}
