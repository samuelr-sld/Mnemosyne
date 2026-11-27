import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type {
  EgressPreview,
  EgressRequest,
  EgressResult,
  EgressSuggestion,
  InferenceResult,
} from '@hybrid/contracts';
import { PRIVACY_CLAIM } from '../app/branding';
import { useServices } from '../app/services';
import { TracePanel } from '../features/trace/TracePanel';
import {
  allocateGatePlaceholder,
  applyEgressSuggestionAction,
  computeEgressGateState,
  extractFindingSnippet,
  getVisibleEgressSuggestions,
  parseEarlierChatFromPayload,
  redactFindingsInText,
  redactTextRange,
  rehydrateGatePlaceholders,
  segmentPayloadPlaceholders,
  segmentRehydratedText,
  segmentTextWithFindings,
  suggestionDismissKey,
} from './egressGateHelpers';

export interface EgressGatePreviewProps {
  preview: EgressPreview;
  onPreviewUpdate: (next: EgressPreview) => void;
  onApproved: (result: EgressResult) => void;
  onCancel: () => void;
  purpose?: EgressRequest['purpose'];
  isOffline?: boolean;
  memoryTitles?: ReadonlyMap<string, string>;
  questionRulesOnly?: boolean;
}

function purposeBadgeLabel(purpose?: EgressRequest['purpose']): string {
  if (purpose === 'cloud_ask') {
    return 'Cloud Ask';
  }
  if (purpose === 'synthesis') {
    return 'Cloud Synthesis';
  }
  return 'Cloud Egress';
}

function renderSegmentedPlaceholders(text: string) {
  return segmentPayloadPlaceholders(text).map((seg, idx) =>
    seg.isPlaceholder ? (
      <span
        key={idx}
        className="rounded bg-emerald-500/20 px-1 py-0.5 text-emerald-300 ring-1 ring-emerald-500/40"
      >
        {seg.text}
      </span>
    ) : (
      <span key={idx}>{seg.text}</span>
    )
  );
}

export function EgressGatePreview({
  preview,
  onPreviewUpdate,
  onApproved,
  onCancel,
  purpose,
  isOffline = false,
  memoryTitles,
  questionRulesOnly = false,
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
      onApproved({ ...result, answer });
    } catch (err) {
      if (!mountedRef.current || seq !== opSeqRef.current) {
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          handleCancel();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="egress-gate-title"
        className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-sky-500/40 bg-slate-900 shadow-2xl shadow-slate-950"
      >
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 bg-slate-900/95 px-5 py-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 id="egress-gate-title" className="text-base font-semibold text-sky-300">
                Egress Gate Approval
              </h3>
              <span className="rounded-full border border-sky-500/40 bg-sky-500/15 px-2.5 py-0.5 text-[11px] font-medium text-sky-200">
                {purposeBadgeLabel(purpose)}
              </span>
            </div>
            <p className="font-mono text-xs text-slate-400">
              draft {preview.draftId} | {preview.redactedCount} automated redaction
              {preview.redactedCount === 1 ? '' : 's'} | {preview.payload.length} outbound chars
            </p>
          </div>

          <button
            type="button"
            aria-label="Close Egress Gate modal"
            disabled={isBusy}
            onClick={handleCancel}
            className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
          >
            Close
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <div className="rounded-lg border border-slate-800 bg-slate-950/80 px-3.5 py-2.5 text-xs text-slate-300">
            {PRIVACY_CLAIM}
          </div>

          <section aria-label="Redaction counts by category" className="space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
              Scrubbed Categories
            </div>
            {gateState.sortedCategories.length > 0 ? (
              <div className="flex flex-wrap gap-2 text-xs">
                {gateState.sortedCategories.map((item) => (
                  <span
                    key={item.category}
                    className="rounded-md border border-slate-700 bg-slate-800/80 px-2.5 py-1 font-mono text-slate-200"
                  >
                    {item.category}: {item.count}
                  </span>
                ))}
              </div>
            ) : (
              <span className="inline-block rounded-md border border-slate-800 bg-slate-950 px-2.5 py-1 font-mono text-xs text-slate-400">
                0 automated redactions
              </span>
            )}
          </section>

          {questionRulesOnly && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-950/30 p-3.5 text-xs text-amber-100">
              <div className="font-semibold text-amber-200">
                Question scrubbed in rules_only mode
              </div>
              <p className="mt-1 text-amber-200/90">
                Gemini Nano is not active on this device, so your question was scrubbed by local
                rules alone. Review it carefully for names, addresses, or codenames before approving.
              </p>
            </div>
          )}

          {preview.rulesOnlyMemoryIds.length > 0 && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-950/30 p-3.5 text-xs text-amber-100">
              <div className="font-semibold text-amber-200">
                Rules-only protection warning ({preview.rulesOnlyMemoryIds.length} memor
                {preview.rulesOnlyMemoryIds.length === 1 ? 'y' : 'ies'})
              </div>
              <p className="mt-1 text-amber-200/90">
                The on-device Gemini Nano entity pass did not run on:{' '}
                <span className="font-mono">
                  {preview.rulesOnlyMemoryIds
                    .map((id) => {
                      const title = memoryTitles?.get(id);
                      return title ? title + ' (' + id + ')' : id;
                    })
                    .join(', ')}
                </span>
                . Secrets, contacts, IDs, and addresses were scrubbed by rules, while unstructured
                names or project codenames should be reviewed and redacted manually below before
                sending.
              </p>
            </div>
          )}

          {visibleSuggestions.length > 0 && (
            <section
              aria-label="Soft-tier suggestions"
              className="space-y-2.5 rounded-lg border border-purple-500/40 bg-purple-950/20 p-3.5 text-xs text-purple-100"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold text-purple-200">
                  Soft-tier suggestions ({visibleSuggestions.length})
                </div>
                <span className="rounded-full border border-purple-500/40 bg-purple-500/15 px-2 py-0.5 text-[11px] font-medium text-purple-200">
                  Never blocks Approve
                </span>
              </div>

              <p className="text-purple-200/90">
                Review Nano soft-tier spans in the outbound payload. Account IDs and previously
                redacted registry entities are pre-redacted and can be dismissed to restore the
                original text; new names and addresses remain unredacted unless you accept.
              </p>

              {gateState.needsRescan && (
                <p className="text-[11px] text-amber-300">
                  Re-scan your edited text before applying payload suggestion edits.
                </p>
              )}

              <ul className="space-y-2">
                {visibleSuggestions.map((s) => {
                  const spanText = preview.payload.slice(s.start, s.end);
                  return (
                    <li
                      key={s.start + '-' + s.end + '-' + String(s.redacted)}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-purple-500/30 bg-slate-950/90 px-3 py-2"
                    >
                      <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                        <span className="text-slate-100">
                          {s.redacted ? spanText : '"' + spanText + '"'}
                        </span>
                        <span className="rounded bg-purple-500/20 px-1.5 py-0.5 text-purple-200">
                          {s.category}
                        </span>
                        <span className="text-slate-400">
                          [{s.start}..{s.end}]
                        </span>
                        {s.redacted ? (
                          <span className="text-emerald-300">
                            Pre-redacted (original: &quot;{s.original}&quot;)
                          </span>
                        ) : (
                          <span className="text-slate-400">unredacted</span>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {!s.redacted && (
                          <button
                            type="button"
                            disabled={isBusy || gateState.needsRescan}
                            onClick={() => handleAcceptSuggestion(s)}
                            className="rounded border border-emerald-500/50 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            Accept
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isBusy || (s.redacted && gateState.needsRescan)}
                          onClick={() => handleDismissSuggestion(s)}
                          className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          Dismiss
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {gateState.hasUnresolved && (
            <section
              role="alert"
              aria-label="Unresolved re-scan findings"
              className="space-y-3 rounded-lg border border-rose-500/50 bg-rose-950/35 p-4 text-xs text-rose-100"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold text-rose-200">
                  Unresolved re-scan findings ({preview.unresolved.length}): Approve and Send is
                  disabled.
                </div>
                {draftText === lastScannedText && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={handleRedactFindingsAndRescan}
                    className="rounded-md border border-rose-400/60 bg-rose-900/50 px-2.5 py-1 text-xs font-semibold text-rose-100 hover:bg-rose-800/60 disabled:opacity-50"
                  >
                    Redact findings & re-scan
                  </button>
                )}
              </div>

              <pre className="max-h-32 overflow-auto whitespace-pre-wrap rounded border border-rose-500/40 bg-slate-950 p-2.5 font-mono text-xs text-slate-200">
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
                      className="rounded bg-rose-500/35 px-0.5 text-rose-100 ring-1 ring-rose-400/70"
                    >
                      {seg.text}
                    </mark>
                  ) : (
                    <span key={idx}>{seg.text}</span>
                  )
                )}
              </pre>

              <ul className="space-y-1 font-mono text-[11px] text-rose-200">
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
            </section>
          )}

          {payloadHistory.rawHistoryBlock !== null && (
            <section
              aria-label="Earlier chat turns in outbound payload"
              className="space-y-2 rounded-lg border border-sky-500/35 bg-sky-950/20 p-3.5 text-xs text-sky-100"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold text-sky-200">Earlier chat turns being sent</div>
                <span className="rounded-full border border-sky-500/40 bg-sky-500/15 px-2 py-0.5 text-[11px] font-medium text-sky-200">
                  {payloadHistory.earlierTurns.length > 0
                    ? payloadHistory.earlierTurns.length +
                      ' turn' +
                      (payloadHistory.earlierTurns.length === 1 ? '' : 's')
                    : 'Included'}
                </span>
              </div>
              <p className="text-sky-200/90">
                Included automatically in the outbound payload below. Review or redact any details
                in the inline editor before approving.
              </p>
              {payloadHistory.earlierTurns.length > 0 ? (
                <ol className="space-y-2">
                  {payloadHistory.earlierTurns.map((turn, idx) => (
                    <li
                      key={idx}
                      className="space-y-1 rounded border border-sky-500/30 bg-slate-950/90 p-2.5 font-mono text-[11px] text-slate-200"
                    >
                      <div className="whitespace-pre-wrap">
                        <span className="font-semibold text-sky-300">Q: </span>
                        {renderSegmentedPlaceholders(turn.question)}
                      </div>
                      {turn.answer && (
                        <div className="whitespace-pre-wrap text-slate-300">
                          <span className="font-semibold text-emerald-300">A: </span>
                          {renderSegmentedPlaceholders(turn.answer)}
                        </div>
                      )}
                    </li>
                  ))}
                </ol>
              ) : (
                <pre className="max-h-36 overflow-auto whitespace-pre-wrap rounded border border-sky-500/30 bg-slate-950/90 p-2.5 font-mono text-[11px] text-slate-200">
                  {renderSegmentedPlaceholders(payloadHistory.rawHistoryBlock)}
                </pre>
              )}
            </section>
          )}

          <section aria-label="Exact outbound payload" className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-200">
                Exact outbound payload (last clean mint)
              </span>
              {gateState.hasUnresolved ? (
                <span className="rounded-full border border-rose-500/40 bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-medium text-rose-300">
                  Blocked by findings
                </span>
              ) : gateState.needsRescan ? (
                <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-medium text-amber-300">
                  Re-scan required
                </span>
              ) : (
                <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                  Ready to send
                </span>
              )}
            </div>

            <pre className="max-h-56 overflow-auto whitespace-pre-wrap rounded-md border border-slate-800 bg-slate-950 p-3 font-mono text-xs text-slate-200">
              {payloadSegments.length === 0
                ? '(empty payload)'
                : payloadSegments.map((seg, idx) =>
                    seg.isPlaceholder ? (
                      <span
                        key={idx}
                        className="rounded bg-emerald-500/20 px-1 py-0.5 text-emerald-300 ring-1 ring-emerald-500/40"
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
                className="text-xs font-medium text-slate-200"
              >
                Inline editor (manual redaction)
              </label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={isBusy || !hasSelection}
                  onClick={handleManualRedactSelection}
                  className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Redact selection
                </button>
                {gateState.canRevert && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void runRescan(preview.payload)}
                    className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-slate-800 disabled:opacity-40"
                  >
                    Revert to last clean payload
                  </button>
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
              className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 disabled:opacity-60"
            />

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="text-slate-400">
                Highlight text and click Redact selection, or edit directly. Ctrl+Enter to re-scan.
              </span>
              {gateState.needsRescan && !gateState.hasUnresolved && (
                <span className="text-amber-300">
                  Edited text must be re-scanned before Approve and Send unlocks.
                </span>
              )}
              {!gateState.needsRescan && !gateState.hasUnresolved && lastScanNote && (
                <span className="text-emerald-300">{lastScanNote}</span>
              )}
            </div>
          </section>

          {gateError && (
            <div
              role="alert"
              className="space-y-1 rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200"
            >
              <div>{gateError}</div>
              <div className="text-[11px] text-rose-200/85">
                Your local draft is intact and nothing new was sent. Edit, retry Approve and Send,
                or Cancel to return.
              </div>
            </div>
          )}
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 bg-slate-900/95 px-5 py-3.5">
          <div className="text-xs text-slate-300">
            {gateState.approveDisabledReason ? (
              <span
                className={
                  gateState.hasUnresolved
                    ? 'font-medium text-rose-300'
                    : 'font-medium text-amber-300'
                }
              >
                {gateState.approveDisabledReason}
              </span>
            ) : (
              <span className="text-slate-400">
                Approving writes this exact payload to local{' '}
                <span className="font-mono text-slate-300">egressLogs</span> before calling the
                cloud model.
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={isBusy}
              onClick={handleCancel}
              className="rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-40"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!gateState.canRescan}
              onClick={() => void runRescan(draftText)}
              className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {busyAction === 'rescan' ? 'Re-scanning...' : 'Re-scan edited text'}
            </button>
            <button
              type="button"
              disabled={!gateState.canApprove}
              onClick={() => void handleApprove()}
              className="rounded-md bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {busyAction === 'approve' ? 'Sending...' : 'Approve and Send'}
            </button>
          </div>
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
  const answerSegments = segmentRehydratedText(result.answer);

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-emerald-500/40 bg-slate-900/80 p-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-emerald-300">Cloud Response (Re-hydrated)</h3>
          <span className="font-mono text-slate-400">
            log {result.log.id} | {result.log.redactedCount} redacted
          </span>
        </div>
        <p className="mt-2 whitespace-pre-wrap text-sm text-slate-100">
          {answerSegments.map((seg, idx) =>
            seg.unknownPlaceholder ? (
              <mark
                key={idx}
                title="Unknown placeholder: absent from local entity registry (G5)"
                className="mx-0.5 inline-flex items-baseline gap-1 rounded border border-amber-400/60 bg-amber-500/20 px-1 py-0.5 font-mono text-xs text-amber-200"
              >
                {seg.text}
                <span className="font-sans text-[10px] font-semibold uppercase text-amber-300">
                  unknown
                </span>
              </mark>
            ) : (
              <span key={idx}>{seg.text}</span>
            )
          )}
        </p>
        {result.answer.unknownPlaceholders.length > 0 && (
          <div className="mt-3 rounded border border-amber-500/40 bg-amber-950/30 p-2.5 text-amber-200">
            Unknown placeholder(s) returned by model and kept un-hydrated locally (G5):{' '}
            <span className="font-mono">
              {result.answer.unknownPlaceholders.map((p) => p.placeholder).join(', ')}
            </span>
          </div>
        )}
      </div>
      {showTrace && (
        <TracePanel
          inference={result.result}
          previousInference={previousInference}
          citationCount={citationCount}
          redactedCount={result.log.redactedCount}
          isOffline={isOffline}
        />
      )}
    </div>
  );
}
