import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { Detection, MemoryItem, Suggestion } from '@hybrid/contracts';
import { useServices } from '../../app/services';
import {
  Button,
  Card,
  Chip,
  Details,
  ShieldAlertIcon,
  ShieldCheckIcon,
  ShieldIcon,
  formatSourceTypeLabel,
  staggerStyle,
} from '../../components/ui';
import {
  buildVaultDiff,
  extractSuggestionText,
  partitionSuggestions,
} from './vaultDiff';

export interface VaultDetailPanelProps {
  memoryId: string;
  refreshKey: number;
  onDeleted?: (memoryId: string) => void;
  onActionNotice?: (message: string) => void;
}

function formatTimestamp(ms: number): string {
  return new Date(ms).toLocaleString();
}

function formatCategoryLabel(category: string): string {
  switch (category) {
    case 'person_name':
      return 'Name';
    case 'address':
      return 'Address';
    case 'account_id':
      return 'Account ID';
    case 'project_codename':
      return 'Project name';
    default:
      return category.replaceAll('_', ' ');
  }
}

export function VaultDetailPanel({
  memoryId,
  refreshKey,
  onDeleted,
  onActionNotice,
}: VaultDetailPanelProps) {
  const { memory } = useServices();

  const [item, setItem] = useState<MemoryItem | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [detections, setDetections] = useState<Detection[]>([]);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [isLoadingDetections, setIsLoadingDetections] = useState(false);

  const [activeDetectionIndex, setActiveDetectionIndex] = useState<number | null>(null);
  const [reviewingSuggestionStart, setReviewingSuggestionStart] = useState<number | null>(null);
  const [reviewingFlag, setReviewingFlag] = useState(false);
  const [flagAckChecked, setFlagAckChecked] = useState(false);
  const [isClearingFlag, setIsClearingFlag] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const [localNotice, setLocalNotice] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setActiveDetectionIndex(null);
    setReviewingSuggestionStart(null);
    setReviewingFlag(false);
    setFlagAckChecked(false);
    setConfirmRemove(false);
    setLocalNotice(null);
    setErrorMessage(null);
  }, [memoryId]);

  const loadMemoryDetail = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setIsLoadingDetections(true);
    try {
      const [found, hits, nextSuggestions] = await Promise.all([
        memory.get(memoryId),
        memory.detections(memoryId),
        memory.suggestions(memoryId),
      ]);
      if (!mountedRef.current || seq !== loadSeqRef.current) {
        return;
      }
      setItem(found ?? null);
      setDetections(found ? hits : []);
      setSuggestions(found ? nextSuggestions : []);
      setErrorMessage(null);
    } catch (err) {
      if (!mountedRef.current || seq !== loadSeqRef.current) {
        return;
      }
      setErrorMessage(err instanceof Error ? err.message : 'Failed to load memory details.');
    } finally {
      if (mountedRef.current && seq === loadSeqRef.current) {
        setIsLoading(false);
        setIsLoadingDetections(false);
      }
    }
  }, [memory, memoryId]);

  useEffect(() => {
    setIsLoading(true);
    void loadMemoryDetail();
    return memory.subscribe(() => {
      void loadMemoryDetail();
    });
  }, [loadMemoryDetail, memory, refreshKey]);

  const diff = useMemo(() => {
    if (!item) {
      return null;
    }
    return buildVaultDiff(item.rawText, item.sanitizedText, detections);
  }, [detections, item]);

  const suggestionGroups = useMemo(() => partitionSuggestions(suggestions), [suggestions]);

  async function handleReviewSuggestion(
    start: number,
    action: 'accept' | 'dismiss',
    snippet: string
  ) {
    if (!item || reviewingSuggestionStart !== null) {
      return;
    }
    setErrorMessage(null);
    setLocalNotice(null);
    setReviewingSuggestionStart(start);
    try {
      await memory.reviewSuggestion(item.id, start, action);
      if (!mountedRef.current) {
        return;
      }
      if (action === 'accept') {
        setActiveDetectionIndex(null);
      }
      const message =
        action === 'accept'
          ? 'Hid "' + snippet + '" in your protected copy.'
          : 'Left "' + snippet + '" visible.';
      setLocalNotice(message);
      onActionNotice?.(message);
      await loadMemoryDetail();
    } catch (err) {
      if (mountedRef.current) {
        setErrorMessage(err instanceof Error ? err.message : 'Failed to review suggestion.');
      }
    } finally {
      if (mountedRef.current) {
        setReviewingSuggestionStart(null);
      }
    }
  }

  async function handleClearFlag() {
    if (!item || !flagAckChecked || isClearingFlag) {
      return;
    }
    setErrorMessage(null);
    setLocalNotice(null);
    setIsClearingFlag(true);
    try {
      await memory.clearInjectionFlag(item.id);
      if (!mountedRef.current) {
        return;
      }
      setReviewingFlag(false);
      setFlagAckChecked(false);
      const message = 'Flag cleared. This memory can now be used in answers.';
      setLocalNotice(message);
      onActionNotice?.(message);
      await loadMemoryDetail();
    } catch (err) {
      if (mountedRef.current) {
        setErrorMessage(err instanceof Error ? err.message : 'Failed to clear flag.');
      }
    } finally {
      if (mountedRef.current) {
        setIsClearingFlag(false);
      }
    }
  }

  async function handleRemove() {
    if (!item || isRemoving) {
      return;
    }
    setErrorMessage(null);
    setLocalNotice(null);
    setIsRemoving(true);
    try {
      const removedId = item.id;
      await memory.remove(removedId);
      if (!mountedRef.current) {
        return;
      }
      setConfirmRemove(false);
      onActionNotice?.('Removed "' + item.title + '".');
      onDeleted?.(removedId);
    } catch (err) {
      if (mountedRef.current) {
        setErrorMessage(err instanceof Error ? err.message : 'Failed to remove memory.');
      }
    } finally {
      if (mountedRef.current) {
        setIsRemoving(false);
      }
    }
  }

  function toggleDetectionHighlight(index: number) {
    setActiveDetectionIndex((prev) => (prev === index ? null : index));
  }

  function handleMarkKeyDown(e: KeyboardEvent<HTMLElement>, index: number) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      toggleDetectionHighlight(index);
    }
  }

  if (isLoading) {
    return (
      <Card variant="default" padding="md" role="status" className="text-xs text-[var(--color-text-muted)]">
        Loading memory details...
      </Card>
    );
  }

  if (!item || !diff) {
    return (
      <Card variant="default" padding="md" className="space-y-2 text-xs">
        <p className="font-medium text-[var(--color-text)]">This memory is no longer saved.</p>
        <p className="text-[var(--color-text-muted)]">
          Select another note from Brain or save a new one from Home.
        </p>
      </Card>
    );
  }

  return (
    <div
      key={item.id}
      aria-label="Selected memory inspector"
      className="animate-enter stagger-details space-y-4"
    >
      {localNotice && (
        <div
          role="status"
          className="animate-enter animate-success-pulse rounded-[var(--radius-md)] border border-[var(--color-success-border)] bg-[var(--color-success-bg)] px-3.5 py-2.5 text-xs font-medium text-[var(--color-success)]"
        >
          {localNotice}
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="space-y-2 rounded-[var(--radius-md)] border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] p-3.5 text-xs text-[var(--color-danger)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium">Could not update this memory.</span>
            <div className="flex shrink-0 gap-2">
              <Button variant="secondary" size="sm" onClick={() => void loadMemoryDetail()}>
                Retry
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setErrorMessage(null)}>
                Dismiss
              </Button>
            </div>
          </div>
          <Details summary="Details" className="bg-[var(--color-bg)]">
            <p className="font-mono text-[11px] break-all text-[var(--color-text)]">
              {errorMessage}
            </p>
          </Details>
        </div>
      )}

      <Card variant="elevated" padding="md" className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h3 className="font-serif-display text-lg font-semibold text-[var(--color-text)]">
              {item.title}
            </h3>
            <p className="text-xs text-[var(--color-text-muted)]">
              {formatSourceTypeLabel(item.type)} · Saved {formatTimestamp(item.provenance.capturedAt)}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Chip
              tone={item.protection === 'full' ? 'success' : 'warning'}
              size="sm"
              icon={
                item.protection === 'full' ? (
                  <ShieldCheckIcon size={12} />
                ) : (
                  <ShieldIcon size={12} />
                )
              }
            >
              {item.protection === 'full' ? 'Full privacy' : 'Basic privacy'}
            </Chip>
            {item.injectionFlag && (
              <Chip tone="danger" size="sm" icon={<ShieldAlertIcon size={12} />}>
                Flagged
              </Chip>
            )}
          </div>
        </div>

        {(item.summary || item.tags.length > 0) && (
          <div className="space-y-2 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)]/65 p-3 text-xs">
            {item.summary && <p className="leading-relaxed text-[var(--color-text)]">{item.summary}</p>}
            {item.tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {item.tags.map((tag) => (
                  <Chip key={tag} tone="neutral" size="sm">
                    #{tag}
                  </Chip>
                ))}
              </div>
            )}
          </div>
        )}

        {item.protection === 'rules_only' && (
          <div className="rounded-[var(--radius-md)] border border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] px-3 py-2.5 text-xs text-[var(--color-warning)]">
            Protected with automatic privacy rules only. Smart review for names or addresses did not
            run on this memory.
          </div>
        )}

        {item.injectionFlag && (
          <div className="space-y-3 rounded-[var(--radius-md)] border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] p-3.5 text-xs">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-1">
                <p className="font-semibold text-[var(--color-danger)]">
                  Flagged for suspicious instructions
                </p>
                <p className="text-[var(--color-text)]">
                  Excluded from answers until you inspect the original text and clear the flag.
                </p>
              </div>
              {!reviewingFlag && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setReviewingFlag(true);
                    setFlagAckChecked(false);
                  }}
                >
                  Review and Clear Flag
                </Button>
              )}
            </div>

            {reviewingFlag && (
              <div className="animate-clip-reveal space-y-2.5 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface-elevated)] p-3">
                <p className="text-[var(--color-text-muted)]">
                  Open Details below to inspect the original text before allowing this note in
                  answers.
                </p>
                <label className="flex cursor-pointer items-start gap-2 text-[var(--color-text)]">
                  <input
                    type="checkbox"
                    checked={flagAckChecked}
                    onChange={(e) => setFlagAckChecked(e.target.checked)}
                    className="mt-0.5 accent-[var(--color-primary-strong)]"
                  />
                  <span>I have reviewed this memory and want to include it in answers.</span>
                </label>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={!flagAckChecked || isClearingFlag}
                    onClick={() => void handleClearFlag()}
                  >
                    {isClearingFlag ? 'Clearing flag...' : 'Clear flag'}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={isClearingFlag}
                    onClick={() => {
                      setReviewingFlag(false);
                      setFlagAckChecked(false);
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border)] pt-3">
          <span className="tabular-nums text-xs text-[var(--color-text-muted)]">
            {diff.detections.length === 0
              ? 'No automatic redactions'
              : `${diff.detections.length} private ${diff.detections.length === 1 ? 'item' : 'items'} hidden`}
          </span>

          {confirmRemove ? (
            <div className="flex items-center gap-2">
              <Button
                variant="danger"
                size="sm"
                disabled={isRemoving}
                onClick={() => void handleRemove()}
              >
                {isRemoving ? 'Removing...' : 'Confirm remove'}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={isRemoving}
                onClick={() => setConfirmRemove(false)}
              >
                Cancel
              </Button>
            </div>
          ) : (
            <Button variant="danger" size="sm" onClick={() => setConfirmRemove(true)}>
              Remove
            </Button>
          )}
        </div>
      </Card>

      {suggestions.length > 0 && (
        <Card
          as="section"
          variant="featured"
          padding="md"
          aria-label="Possible private info"
          className="space-y-3 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-[var(--color-text)]">
              Possible private info
            </h4>
            <Chip
              tone={suggestionGroups.pending.length > 0 ? 'soft' : 'neutral'}
              size="sm"
              className="tabular-nums"
            >
              {suggestionGroups.pending.length} to review
            </Chip>
          </div>

          <p className="text-[var(--color-text-muted)]">
            Accepting replaces the text with a safe placeholder before anything leaves your device.
            Dismissing leaves it as written.
          </p>

          {suggestionGroups.pending.length === 0 ? (
            <p className="text-[var(--color-text-muted)]">All possible private info reviewed.</p>
          ) : (
            <ul className="space-y-2">
              {suggestionGroups.pending.map((s, index) => {
                const snippet = extractSuggestionText(item.rawText, s);
                const isReviewingThis = reviewingSuggestionStart === s.start;
                return (
                  <li
                    key={s.start + '-' + s.end}
                    style={staggerStyle(index, 'row')}
                    className="stagger-row flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--color-soft-border)] bg-[var(--color-bg)] px-3 py-2"
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="font-medium text-[var(--color-text)]">
                        &quot;{snippet}&quot;
                      </span>
                      <Chip tone="soft" size="sm">
                        {formatCategoryLabel(s.category)}
                      </Chip>
                    </div>

                    <div className="flex shrink-0 gap-1.5">
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={reviewingSuggestionStart !== null}
                        onClick={() => void handleReviewSuggestion(s.start, 'accept', snippet)}
                      >
                        {isReviewingThis ? 'Saving...' : 'Accept'}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={reviewingSuggestionStart !== null}
                        onClick={() => void handleReviewSuggestion(s.start, 'dismiss', snippet)}
                      >
                        Dismiss
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {(suggestionGroups.accepted.length > 0 || suggestionGroups.dismissed.length > 0) && (
            <Details summary="Reviewed items">
              <ul className="space-y-1 font-mono text-[11px]">
                {[...suggestionGroups.accepted, ...suggestionGroups.dismissed]
                  .sort((a, b) => a.start - b.start)
                  .map((s) => (
                    <li
                      key={s.start + '-' + s.end}
                      className="flex flex-wrap items-center justify-between gap-2"
                    >
                      <span className="text-[var(--color-text)]">
                        &quot;{extractSuggestionText(item.rawText, s)}&quot; ({s.category}, [
                        {s.start}..{s.end}])
                      </span>
                      <Chip tone={s.status === 'accepted' ? 'success' : 'neutral'} size="sm">
                        {s.status}
                      </Chip>
                    </li>
                  ))}
              </ul>
            </Details>
          )}
        </Card>
      )}

      <Details
        summary="Details"
        badge={
          <Chip tone="neutral" size="sm">
            Original vs protected
          </Chip>
        }
      >
        <div className="space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
              <span>
                {diff.hardCount} hard, {diff.softCount} soft | {diff.rulesCount} rules,{' '}
                {diff.nanoCount} nano
              </span>
              {diff.detections.length > 0 && (
                <Chip tone={diff.exactAlignment ? 'success' : 'warning'} size="sm">
                  {diff.exactAlignment ? 'UTF-16 offsets aligned' : 'Fallback alignment'}
                </Chip>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3 text-[11px]">
              <span className="inline-flex items-center gap-1 text-[var(--color-danger)]">
                <span className="h-2 w-2 rounded-xs bg-[var(--color-danger)]" />
                Hard tier
              </span>
              <span className="inline-flex items-center gap-1 text-[var(--color-soft)]">
                <span className="h-2 w-2 rounded-xs bg-[var(--color-soft)]" />
                Soft tier
              </span>
              <span className="inline-flex items-center gap-1 text-[var(--color-success)]">
                <span className="h-2 w-2 rounded-xs bg-[var(--color-success)]" />
                Placeholder
              </span>
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold tracking-wide text-[var(--color-text-muted)] uppercase">
                Raw text (device only)
              </div>
              <pre
                aria-label="Raw text with Shield offset highlights"
                className="max-h-64 overflow-auto whitespace-pre-wrap rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-bg)] p-3 font-mono text-xs text-[var(--color-text)]"
              >
                {diff.rawSegments.length === 0
                  ? '(empty)'
                  : diff.rawSegments.map((segment, idx) => {
                      if (!segment.detection || segment.detectionIndex === null) {
                        return <span key={idx}>{segment.text}</span>;
                      }
                      const d = segment.detection;
                      const detIndex = segment.detectionIndex;
                      const isActive = activeDetectionIndex === detIndex;
                      const baseClass =
                        d.tier === 'hard'
                          ? 'cursor-pointer rounded bg-[var(--color-danger-bg)] px-0.5 text-[var(--color-danger)] ring-1 ring-[var(--color-danger-border)]'
                          : 'cursor-pointer rounded bg-[var(--color-soft-bg)] px-0.5 text-[var(--color-soft)] ring-1 ring-[var(--color-soft-border)]';
                      return (
                        <mark
                          key={idx}
                          role="button"
                          tabIndex={0}
                          aria-pressed={isActive}
                          title={`${d.placeholder} (${d.category}, ${d.tier}, ${d.source}, [${d.start}..${d.end}])`}
                          onClick={() => toggleDetectionHighlight(detIndex)}
                          onKeyDown={(e) => handleMarkKeyDown(e, detIndex)}
                          className={
                            isActive ? `${baseClass} ring-2 ring-[var(--color-focus-ring)]` : baseClass
                          }
                        >
                          {segment.text}
                        </mark>
                      );
                    })}
              </pre>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold tracking-wide text-[var(--color-text-muted)] uppercase">
                Protected copy (cloud-eligible)
              </div>
              <pre
                aria-label="Sanitized copy with placeholder highlights"
                className="max-h-64 overflow-auto whitespace-pre-wrap rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-bg)] p-3 font-mono text-xs text-[var(--color-text)]"
              >
                {diff.sanitizedSegments.length === 0
                  ? '(empty)'
                  : diff.sanitizedSegments.map((segment, idx) => {
                      if (!segment.detection || segment.detectionIndex === null) {
                        return <span key={idx}>{segment.text}</span>;
                      }
                      const d = segment.detection;
                      const detIndex = segment.detectionIndex;
                      const isActive = activeDetectionIndex === detIndex;
                      const baseClass =
                        'cursor-pointer rounded bg-[var(--color-success-bg)] px-0.5 text-[var(--color-success)] ring-1 ring-[var(--color-success-border)]';
                      return (
                        <mark
                          key={idx}
                          role="button"
                          tabIndex={0}
                          aria-pressed={isActive}
                          title={`${d.placeholder} replacing [${d.start}..${d.end}] (${d.category}, ${d.tier}, ${d.source})`}
                          onClick={() => toggleDetectionHighlight(detIndex)}
                          onKeyDown={(e) => handleMarkKeyDown(e, detIndex)}
                          className={
                            isActive ? `${baseClass} ring-2 ring-[var(--color-focus-ring)]` : baseClass
                          }
                        >
                          {segment.text}
                        </mark>
                      );
                    })}
              </pre>
            </div>
          </div>

          <div className="space-y-2 border-t border-[var(--color-border)] pt-3">
            <div className="flex items-center justify-between text-xs font-medium text-[var(--color-text)]">
              <span>Detections ({diff.detections.length})</span>
              {activeDetectionIndex !== null && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setActiveDetectionIndex(null)}
                >
                  Clear highlight
                </Button>
              )}
            </div>

            {isLoadingDetections ? (
              <p className="text-xs text-[var(--color-text-muted)]">Loading detections...</p>
            ) : diff.detections.length === 0 ? (
              <p className="text-xs text-[var(--color-text-muted)]">
                No entities detected in this memory.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {diff.detections.map((d, idx) => {
                  const isActive = activeDetectionIndex === idx;
                  return (
                    <li key={idx}>
                      <button
                        type="button"
                        aria-pressed={isActive}
                        onClick={() => toggleDetectionHighlight(idx)}
                        className={[
                          'focus-ring flex w-full cursor-pointer flex-wrap items-center gap-2 rounded-[var(--radius-sm)] border px-3 py-1.5 text-left font-mono text-xs transition-colors',
                          isActive
                            ? 'border-[var(--color-border-accent)] bg-[var(--color-accent-tint)]'
                            : 'border-[var(--color-border)] bg-[var(--color-bg)] hover:bg-[var(--color-surface)]',
                        ].join(' ')}
                      >
                        <span className="text-[var(--color-text-muted)]">#{idx + 1}</span>
                        <span className="font-semibold text-[var(--color-primary-strong)]">
                          {d.placeholder}
                        </span>
                        <span className="text-[var(--color-text-muted)]">
                          [{d.start}..{d.end}]
                        </span>
                        <span className="text-[var(--color-text)]">
                          &quot;{item.rawText.slice(d.start, d.end)}&quot;
                        </span>
                        <span className="text-[var(--color-text-muted)]">{d.category}</span>
                        <Chip tone={d.tier === 'hard' ? 'danger' : 'soft'} size="sm">
                          {d.tier}
                        </Chip>
                        <span className="text-[var(--color-text-muted)]">via {d.source}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="space-y-1 border-t border-[var(--color-border)] pt-2 font-mono text-[11px] text-[var(--color-text-muted)]">
            <div>
              id: <span className="text-[var(--color-text)]">{item.id}</span> | type:{' '}
              <span className="text-[var(--color-text)]">{item.type}</span> | channel:{' '}
              <span className="text-[var(--color-text)]">{item.provenance.channel}</span> |
              protection: <span className="text-[var(--color-text)]">{item.protection}</span>
            </div>
            {item.provenance.siteUrl && (
              <div className="truncate">
                source: <span className="text-[var(--color-text)]">{item.provenance.siteUrl}</span>
              </div>
            )}
          </div>
        </div>
      </Details>
    </div>
  );
}
