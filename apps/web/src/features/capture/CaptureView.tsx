import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import type { CaptureInput, CaptureStage, Detection, MemoryItem, PrivacyReview } from '@hybrid/contracts';
import { PRIVACY_CLAIM } from '../../app/branding';
import { formatDownloadPercent, type OnDeviceAIState } from '../../app/onDeviceAI';
import type { AppRoute } from '../../app/router';
import { useServices } from '../../app/services';
import {
  Button,
  Card,
  Chip,
  CloseIcon,
  CodeIcon,
  Details,
  FileTextIcon,
  LinkIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  ShieldIcon,
  formatSourceTypeLabel,
  staggerStyle,
} from '../../components/ui';
import {
  applyCaptureProgress,
  buildPrivacyAnswers,
  CAPTURE_STAGE_META,
  CAPTURE_STAGES,
  classifyCaptureFile,
  completeCapturePipeline,
  createInitialPipelineState,
  createInitialPrivacyChoices,
  failCapturePipeline,
  FILE_INPUT_ACCEPT,
  formatAutoHiddenNote,
  formatFileSize,
  formatPrivacyChoiceValue,
  getCaptureButtonLabels,
  getCaptureStageDisplay,
  isCaptureInProgress,
  isCapturePipelineFailed,
  PRIVACY_CHOICE_KIND_LABEL,
  segmentRawTextWithDetections,
  setAllPrivacyChoices,
  stageProgressPercent,
  togglePrivacyChoice,
  validateCaptureUrl,
  warnBeforeUnload,
  type CapturePipelineState,
  type CaptureStageStatus,
  type CaptureSubmitSource,
} from './captureHelpers';

export interface CaptureViewProps {
  onNavigate?: (route: AppRoute) => void;
  onDeviceAI?: OnDeviceAIState;
  onInspectMemory?: (memoryId: string) => void;
  initialChannel?: CaptureSubmitSource;
  onClose?: () => void;
}

interface StagedFile {
  file: File;
  type: 'pdf' | 'text_file';
}

const PLAIN_STAGE_LABELS: Record<CaptureStage, string> = {
  parse: 'Reading',
  rules: 'Privacy check',
  nano: 'Smart review',
  embed: 'Indexing',
  store: 'Saving',
};

const STAGE_BADGE_TONES: Record<CaptureStageStatus, 'neutral' | 'accent' | 'success' | 'warning' | 'danger'> = {
  pending: 'neutral',
  active: 'accent',
  done: 'success',
  skipped: 'warning',
  error: 'danger',
};

const STAGE_BADGE_LABELS: Record<CaptureStageStatus, string> = {
  pending: 'Waiting',
  active: 'Running',
  done: 'Done',
  skipped: 'Skipped',
  error: 'Failed',
};

export function CaptureView({
  onNavigate,
  onDeviceAI,
  onInspectMemory,
  initialChannel = 'text',
  onClose,
}: CaptureViewProps) {
  const { memory } = useServices();

  const [activeChannel, setActiveChannel] = useState<CaptureSubmitSource>(initialChannel);

  const [textKind, setTextKind] = useState<'note' | 'code'>('note');
  const [textTitle, setTextTitle] = useState('');
  const [textBody, setTextBody] = useState('');

  const [stagedFile, setStagedFile] = useState<StagedFile | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [fileNotice, setFileNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [linkUrl, setLinkUrl] = useState('');
  const [linkTitle, setLinkTitle] = useState('');
  const [linkNote, setLinkNote] = useState('');

  const [submittingSource, setSubmittingSource] = useState<CaptureSubmitSource | null>(null);
  const isSubmitting = submittingSource !== null;
  const [activeLabel, setActiveLabel] = useState<string | null>(null);
  const [pipeline, setPipeline] = useState<CapturePipelineState | null>(null);
  const [savedItem, setSavedItem] = useState<MemoryItem | null>(null);
  const [savedDetections, setSavedDetections] = useState<Detection[]>([]);
  const [pendingPrivacy, setPendingPrivacy] = useState<{
    memoryId: string;
    review: PrivacyReview;
  } | null>(null);
  const [privacyChoices, setPrivacyChoices] = useState<Record<string, boolean>>({});
  const [isSavingPrivacy, setIsSavingPrivacy] = useState(false);
  const [privacyError, setPrivacyError] = useState<string | null>(null);
  const [autoHiddenCount, setAutoHiddenCount] = useState(0);
  const [privacySavedNote, setPrivacySavedNote] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const captureSeqRef = useRef(0);
  const firstChoiceChipRef = useRef<HTMLButtonElement | null>(null);
  const captureInProgress = isCaptureInProgress(pipeline);

  useEffect(() => {
    setActiveChannel(initialChannel);
  }, [initialChannel]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!captureInProgress) {
      return undefined;
    }
    window.addEventListener('beforeunload', warnBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', warnBeforeUnload);
    };
  }, [captureInProgress]);

  // On Home the card opens at the bottom of a scrolling column, under the composer's edge.
  const rootRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    rootRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, []);

  const pendingMemoryId = pendingPrivacy?.memoryId ?? null;
  useEffect(() => {
    const chip = firstChoiceChipRef.current;
    if (pendingMemoryId && chip) {
      // Focusing alone scrolls only the chip into view and leaves Save off screen.
      chip.focus({ preventScroll: true });
      chip.closest('section')?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [pendingMemoryId]);

  const savedId = savedItem?.id ?? null;
  useEffect(() => {
    if (!savedId) {
      return undefined;
    }
    let active = true;
    const unsubscribe = memory.subscribe(() => {
      void Promise.all([memory.get(savedId), memory.detections(savedId)])
        .then(([latest, hits]) => {
          if (!active || !mountedRef.current) {
            return;
          }
          if (!latest) {
            setSavedItem(null);
            setSavedDetections([]);
            return;
          }
          setSavedItem(latest);
          setSavedDetections(hits);
        })
        .catch(() => {
          // Keep initial capture result visible if a refresh call rejects.
        });
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [memory, savedId]);

  const rawSegments = useMemo(
    () => (savedItem ? segmentRawTextWithDetections(savedItem.rawText, savedDetections) : []),
    [savedItem, savedDetections]
  );

  async function runCapture(
    source: CaptureSubmitSource,
    input: CaptureInput,
    label: string,
    onSuccess: () => void
  ) {
    if (submittingSource !== null) {
      return;
    }

    const seq = ++captureSeqRef.current;
    setSubmittingSource(source);
    setActiveLabel(label);
    setErrorMessage(null);
    setPendingPrivacy(null);
    setPrivacyChoices({});
    setPrivacyError(null);
    setAutoHiddenCount(0);
    setPrivacySavedNote(null);
    setPipeline(createInitialPipelineState());

    try {
      const result = await memory.add(input, (progress) => {
        if (!mountedRef.current || seq !== captureSeqRef.current) {
          return;
        }
        setPipeline((prev) =>
          applyCaptureProgress(prev ?? createInitialPipelineState(), progress)
        );
      });

      if (!mountedRef.current || seq !== captureSeqRef.current) {
        return;
      }

      setPipeline((prev) =>
        completeCapturePipeline(
          prev ?? createInitialPipelineState(),
          result.protection,
          result.nano
        )
      );
      setSavedItem(result);
      setSavedDetections([]);
      onSuccess();

      const review = memory.privacyReview
        ? await memory.privacyReview(result.id).catch(() => null)
        : null;
      if (!mountedRef.current || seq !== captureSeqRef.current) {
        return;
      }

      if (review && review.findings.length > 0) {
        setPendingPrivacy({ memoryId: result.id, review });
        setPrivacyChoices(createInitialPrivacyChoices(review.findings));
        setAutoHiddenCount(0);
      } else if (review && review.hiddenAutomatically > 0) {
        setPendingPrivacy(null);
        setAutoHiddenCount(review.hiddenAutomatically);
      } else {
        setPendingPrivacy(null);
        setAutoHiddenCount(0);
      }

      try {
        const hits = await memory.detections(result.id);
        if (mountedRef.current && seq === captureSeqRef.current) {
          setSavedDetections(hits);
        }
      } catch {
        // Keep the saved memory visible even if detection lookup fails.
      }
    } catch (err) {
      if (!mountedRef.current || seq !== captureSeqRef.current) {
        return;
      }
      setPipeline((prev) => failCapturePipeline(prev ?? createInitialPipelineState()));
      setErrorMessage(err instanceof Error ? err.message : 'Capture failed.');
    } finally {
      if (mountedRef.current && seq === captureSeqRef.current) {
        setSubmittingSource(null);
      }
    }
  }

  async function handleSavePrivacyChoices() {
    if (isSavingPrivacy || !pendingPrivacy) {
      return;
    }
    const { memoryId, review } = pendingPrivacy;
    const answers = buildPrivacyAnswers(review.findings, privacyChoices);
    setIsSavingPrivacy(true);
    setPrivacyError(null);
    try {
      await memory.answerPrivacy?.(memoryId, answers);
      const [latest, hits] = await Promise.all([memory.get(memoryId), memory.detections(memoryId)]);
      if (!mountedRef.current) {
        return;
      }
      if (latest) {
        setSavedItem(latest);
      }
      setSavedDetections(hits);
      const hiddenCount = answers.filter((a) => a.hide).length + review.hiddenAutomatically;
      const keptCount = answers.filter((a) => !a.hide).length;
      if (hiddenCount > 0 && keptCount > 0) {
        setPrivacySavedNote(
          hiddenCount + ' hidden, ' + keptCount + ' kept on this note.'
        );
      } else if (hiddenCount > 0) {
        setPrivacySavedNote(
          hiddenCount + (hiddenCount === 1 ? ' item hidden.' : ' items hidden.')
        );
      } else {
        setPrivacySavedNote('Saved with your choices.');
      }
      setAutoHiddenCount(0);
      setPendingPrivacy(null);
    } catch (err) {
      if (mountedRef.current) {
        setPrivacyError(err instanceof Error ? err.message : 'Could not save privacy choices.');
      }
    } finally {
      if (mountedRef.current) {
        setIsSavingPrivacy(false);
      }
    }
  }

  function submitTextCapture() {
    if (!textBody.trim()) {
      setErrorMessage('Enter or paste text before saving.');
      return;
    }
    const label = textKind === 'code' ? 'Code snippet' : 'Note';
    void runCapture(
      'text',
      {
        type: textKind,
        title: textTitle.trim() || undefined,
        text: textBody,
      },
      textTitle.trim() || label,
      () => {
        setTextTitle('');
        setTextBody('');
      }
    );
  }

  function handleTextSubmit(e: FormEvent) {
    e.preventDefault();
    submitTextCapture();
  }

  function handleTextKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !isSubmitting && textBody.trim()) {
      e.preventDefault();
      submitTextCapture();
    }
  }

  function stageFiles(files: FileList | null) {
    if (!files || files.length === 0) {
      return;
    }

    const candidate = files[0];
    if (files.length > 1) {
      setFileNotice('Multiple files selected. Staging one file at a time: ' + candidate.name + '.');
    } else {
      setFileNotice(null);
    }

    const classified = classifyCaptureFile(candidate);
    if (!classified.ok) {
      setStagedFile(null);
      setErrorMessage(classified.error);
      return;
    }

    setErrorMessage(null);
    setStagedFile({ file: candidate, type: classified.type });
  }

  function handleDragEnter(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    if (!isSubmitting) {
      setIsDragging(true);
    }
  }

  function handleDragOver(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    if (!isSubmitting && !isDragging) {
      setIsDragging(true);
    }
  }

  function handleDragLeave(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setIsDragging(false);
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (!isSubmitting) {
      stageFiles(e.dataTransfer.files);
    }
  }

  function handleFileSubmit() {
    if (!stagedFile) {
      setErrorMessage('Drop or select a PDF or plain-text file first.');
      return;
    }
    const current = stagedFile;
    void runCapture('file', { type: current.type, file: current.file }, current.file.name, () => {
      setStagedFile(null);
      setFileNotice(null);
    });
  }

  function handleLinkSubmit(e: FormEvent) {
    e.preventDefault();
    const validated = validateCaptureUrl(linkUrl);
    if (!validated.ok) {
      setErrorMessage(validated.error);
      return;
    }
    const cleanTitle = linkTitle.trim() || undefined;
    const cleanNote = linkNote.trim() || undefined;
    void runCapture(
      'link',
      {
        type: 'link',
        url: validated.url,
        title: cleanTitle,
        note: cleanNote,
      },
      cleanTitle || validated.url,
      () => {
        setLinkUrl('');
        setLinkTitle('');
        setLinkNote('');
      }
    );
  }

  const pipelineFailed = isCapturePipelineFailed(pipeline);
  const pipelineStoredRulesOnly =
    !isSubmitting && !pipelineFailed && pipeline?.nano.status === 'error';
  const buttonLabels = getCaptureButtonLabels(
    submittingSource,
    textKind,
    stagedFile?.type ?? null
  );
  const submitTextButtonLabel =
    submittingSource === 'text' ? 'Checking privacy...' : buttonLabels.textLabel;
  const downloadPercent =
    onDeviceAI && onDeviceAI.downloadFraction !== null
      ? formatDownloadPercent(onDeviceAI.downloadFraction)
      : null;

  return (
    <div ref={rootRef} className="animate-enter space-y-4">
      <Card as="section" variant="featured" padding="md" className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-serif-display text-lg font-semibold text-[var(--color-text)]">
              Add to memory
            </h2>
            <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
              Save a note, file, or link on your device. {PRIVACY_CLAIM}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="tablist"
              aria-label="Capture source"
              className="inline-flex rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeChannel === 'text'}
                onClick={() => setActiveChannel('text')}
                className={[
                  'focus-ring pressable inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors',
                  activeChannel === 'text'
                    ? 'bg-[var(--color-primary-strong)] text-[var(--color-on-primary)]'
                    : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]',
                ].join(' ')}
              >
                <CodeIcon size={13} />
                <span>Note or code</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeChannel === 'file'}
                onClick={() => setActiveChannel('file')}
                className={[
                  'focus-ring pressable inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors',
                  activeChannel === 'file'
                    ? 'bg-[var(--color-primary-strong)] text-[var(--color-on-primary)]'
                    : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]',
                ].join(' ')}
              >
                <FileTextIcon size={13} />
                <span>File / PDF</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeChannel === 'link'}
                onClick={() => setActiveChannel('link')}
                className={[
                  'focus-ring pressable inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors',
                  activeChannel === 'link'
                    ? 'bg-[var(--color-primary-strong)] text-[var(--color-on-primary)]'
                    : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]',
                ].join(' ')}
              >
                <LinkIcon size={13} />
                <span>Link</span>
              </button>
            </div>

            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close capture card"
                className="focus-ring pressable inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[var(--color-text-muted)] hover:bg-[var(--color-surface)] hover:text-[var(--color-text)]"
              >
                <CloseIcon size={16} />
              </button>
            )}
          </div>
        </div>

        {onDeviceAI?.status === null && (
          <div
            role="status"
            className="rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-xs text-[var(--color-text-muted)]"
          >
            Checking on-device privacy mode...
          </div>
        )}

        {onDeviceAI?.status === 'unavailable' && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] px-3 py-2 text-xs text-[var(--color-warning)]">
            <span>
              <strong>Basic privacy active.</strong> Automatic rules scrub secrets, contacts, IDs,
              and addresses locally; review names or project codenames in Brain before sharing.
            </span>
            {onNavigate && (
              <Button variant="secondary" size="sm" onClick={() => onNavigate('ask')}>
                Ask
              </Button>
            )}
          </div>
        )}

        {onDeviceAI?.status === 'needs_download' && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] px-3 py-2 text-xs text-[var(--color-warning)]">
            <span>
              <strong>Basic privacy active.</strong> Automatic rules scrub secrets and contacts;
              enable private AI for smart name and address review on your device.
            </span>
            <Button
              variant="primary"
              size="sm"
              disabled={onDeviceAI.isEnabling}
              onClick={() => void onDeviceAI.enableLocal()}
            >
              {onDeviceAI.isEnabling ? 'Enabling...' : 'Enable private AI'}
            </Button>
          </div>
        )}

        {onDeviceAI?.status === 'downloading' && (
          <div className="space-y-2 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-accent-tint)] px-3 py-2 text-xs text-[var(--color-text)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong>Setting up private AI...</strong> Captures save with automatic privacy rules
                in the meantime.
              </span>
              {downloadPercent !== null && (
                <span className="font-mono text-[11px] font-semibold text-[var(--color-primary-strong)]">
                  {downloadPercent}%
                </span>
              )}
            </div>
            {downloadPercent !== null && (
              <div
                role="progressbar"
                aria-label="On-device model download progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={downloadPercent}
                className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-border)]"
              >
                <div
                  className="h-full bg-[var(--color-primary-strong)] transition-all"
                  style={{ width: downloadPercent + '%' }}
                />
              </div>
            )}
          </div>
        )}

        {activeChannel === 'text' && (
          <section key="text" aria-label="Paste or type capture" className="animate-enter space-y-3 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-[var(--color-text-muted)]">
                Paste notes, code, logs, or .env templates for local privacy scrubbing.
              </p>
              <div className="inline-flex rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] p-0.5">
                {(['note', 'code'] as const).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => setTextKind(kind)}
                    className={[
                      'focus-ring pressable cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition-colors',
                      textKind === kind
                        ? 'bg-[var(--color-primary-strong)] text-[var(--color-on-primary)]'
                        : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]',
                    ].join(' ')}
                  >
                    {kind === 'note' ? 'Note' : 'Code'}
                  </button>
                ))}
              </div>
            </div>

            <form onSubmit={handleTextSubmit} className="space-y-3">
              <label className="block space-y-1 text-xs">
                <span className="font-medium text-[var(--color-text)]">Title (optional)</span>
                <input
                  type="text"
                  disabled={isSubmitting}
                  value={textTitle}
                  onChange={(e) => setTextTitle(e.target.value)}
                  placeholder={
                    textKind === 'code' ? 'e.g. Local worker .env' : 'e.g. Sprint sync notes'
                  }
                  className="focus-ring w-full rounded-[var(--radius-md)] border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-3 py-2 text-sm text-[var(--color-text)] placeholder:text-[var(--color-text-muted)] disabled:opacity-60"
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className="font-medium text-[var(--color-text)]">
                  {textKind === 'code' ? 'Code, .env, or logs' : 'Note content'}
                </span>
                <textarea
                  rows={6}
                  disabled={isSubmitting}
                  value={textBody}
                  onChange={(e) => setTextBody(e.target.value)}
                  onKeyDown={handleTextKeyDown}
                  placeholder={
                    textKind === 'code'
                      ? 'Paste code, logs, or .env variables...'
                      : 'Type or paste a note...'
                  }
                  className={[
                    'focus-ring w-full rounded-[var(--radius-md)] border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-3 py-2 text-[var(--color-text)] placeholder:text-[var(--color-text-muted)] disabled:opacity-60',
                    textKind === 'code' ? 'font-mono text-xs' : 'text-sm',
                  ].join(' ')}
                />
              </label>

              {/* Sticky: on a short window the form is taller than the Home column, and the button must stay reachable. */}
              <div className="sticky -bottom-6 flex flex-wrap items-center justify-between gap-2 bg-[var(--color-surface-elevated)] py-2">
                <span className="tabular-nums text-[11px] text-[var(--color-text-muted)]">
                  Ctrl+Enter to save · {textBody.length} chars
                </span>
                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  disabled={isSubmitting || !textBody.trim()}
                >
                  {submitTextButtonLabel}
                </Button>
              </div>
            </form>
          </section>
        )}

        {activeChannel === 'file' && (
          <section key="file" aria-label="Drop a file capture" className="animate-enter space-y-3 pt-1">
            <p className="text-xs text-[var(--color-text-muted)]">
              PDFs and plain-text or code files (.txt, .md, .env, .json, .ts, .js) are read on your
              device with zero network requests.
            </p>

            <div
              onDragEnter={handleDragEnter}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={[
                'rounded-[var(--radius-lg)] border-2 border-dashed p-6 text-center transition-colors',
                isDragging
                  ? 'border-[var(--color-border-accent)] bg-[var(--color-accent-tint)]'
                  : 'border-[var(--color-border-strong)] bg-[var(--color-bg)]',
              ].join(' ')}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept={FILE_INPUT_ACCEPT}
                disabled={isSubmitting}
                onChange={(e) => {
                  stageFiles(e.target.files);
                  e.target.value = '';
                }}
                className="sr-only"
              />
              <p className="text-sm font-medium text-[var(--color-text)]">
                {isDragging ? 'Drop file to stage' : 'Drag and drop a PDF or text file here'}
              </p>
              <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                Single file per capture. Everything stays on your device.
              </p>
              <div className="mt-3">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={isSubmitting}
                  onClick={() => fileInputRef.current?.click()}
                >
                  Browse files
                </Button>
              </div>
            </div>

            {fileNotice && <p className="text-xs text-[var(--color-warning)]">{fileNotice}</p>}

            {stagedFile && (
              <Card variant="subtle" padding="sm" className="animate-clip-reveal space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate font-medium text-[var(--color-text)]">
                      {stagedFile.file.name}
                    </div>
                    <div className="text-[11px] text-[var(--color-text-muted)]">
                      {formatFileSize(stagedFile.file.size)}
                    </div>
                  </div>
                  <Chip tone="accent" size="sm">
                    {stagedFile.type === 'pdf' ? 'PDF' : 'Text file'}
                  </Chip>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={isSubmitting}
                    onClick={handleFileSubmit}
                  >
                    {buttonLabels.fileLabel}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={isSubmitting}
                    onClick={() => {
                      setStagedFile(null);
                      setFileNotice(null);
                    }}
                  >
                    Clear
                  </Button>
                </div>
              </Card>
            )}
          </section>
        )}

        {activeChannel === 'link' && (
          <section key="link" aria-label="Save a link capture" className="animate-enter space-y-3 pt-1">
            <p className="text-xs text-[var(--color-text-muted)]">
              Saved as URL, title, and note only. The app never fetches links.
            </p>

            <form onSubmit={handleLinkSubmit} className="space-y-3">
              <label className="block space-y-1 text-xs">
                <span className="font-medium text-[var(--color-text)]">URL</span>
                <input
                  type="url"
                  disabled={isSubmitting}
                  value={linkUrl}
                  onChange={(e) => setLinkUrl(e.target.value)}
                  placeholder="https://example.com/docs"
                  className="focus-ring w-full rounded-[var(--radius-md)] border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-3 py-2 text-sm text-[var(--color-text)] placeholder:text-[var(--color-text-muted)] disabled:opacity-60"
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className="font-medium text-[var(--color-text)]">Title (optional)</span>
                <input
                  type="text"
                  disabled={isSubmitting}
                  value={linkTitle}
                  onChange={(e) => setLinkTitle(e.target.value)}
                  placeholder="e.g. Firebase AI Logic docs"
                  className="focus-ring w-full rounded-[var(--radius-md)] border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-3 py-2 text-sm text-[var(--color-text)] placeholder:text-[var(--color-text-muted)] disabled:opacity-60"
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className="font-medium text-[var(--color-text)]">Note (optional)</span>
                <textarea
                  rows={2}
                  disabled={isSubmitting}
                  value={linkNote}
                  onChange={(e) => setLinkNote(e.target.value)}
                  placeholder="Context for why this link matters..."
                  className="focus-ring w-full rounded-[var(--radius-md)] border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-3 py-2 text-xs text-[var(--color-text)] placeholder:text-[var(--color-text-muted)] disabled:opacity-60"
                />
              </label>

              <Button
                type="submit"
                variant="primary"
                size="md"
                disabled={isSubmitting || !linkUrl.trim()}
              >
                {buttonLabels.linkLabel}
              </Button>
            </form>
          </section>
        )}
      </Card>

      {pendingPrivacy && (
        <Card
          as="section"
          variant="elevated"
          padding="md"
          aria-label="Hide these before saving?"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              setPendingPrivacy(null);
            }
          }}
          className="animate-enter space-y-3"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[var(--color-text)]">
                Hide these before saving?
              </h3>
              {pendingPrivacy.review.hiddenAutomatically > 0 && (
                <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                  {formatAutoHiddenNote(pendingPrivacy.review.hiddenAutomatically)}.
                </p>
              )}
            </div>
            <button
              type="button"
              aria-label="Dismiss privacy question"
              title="Close (Esc)"
              onClick={() => setPendingPrivacy(null)}
              className="focus-ring pressable -mr-1 -mt-1 inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-surface)] hover:text-[var(--color-text)]"
            >
              <CloseIcon size={15} />
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            {pendingPrivacy.review.findings.map((finding, index) => {
              const isHidden = privacyChoices[finding.text] ?? finding.suggestion === 'hide';
              const kindLabel = PRIVACY_CHOICE_KIND_LABEL[finding.kind];
              return (
                <button
                  key={finding.text}
                  ref={index === 0 ? firstChoiceChipRef : undefined}
                  type="button"
                  aria-pressed={isHidden}
                  aria-label={finding.text + ', ' + kindLabel + ', ' + (isHidden ? 'hide' : 'keep')}
                  title={finding.text}
                  disabled={isSavingPrivacy}
                  onClick={() =>
                    setPrivacyChoices((prev) => togglePrivacyChoice(prev, finding.text))
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleSavePrivacyChoices();
                    }
                  }}
                  className={[
                    'focus-ring pressable inline-flex max-w-full cursor-pointer flex-wrap items-center gap-x-1.5 gap-y-0.5 rounded-full border px-3 py-1.5 text-left text-xs font-medium transition-colors',
                    isHidden
                      ? 'border-[var(--color-primary-strong)] bg-[var(--color-primary-strong)] text-[var(--color-on-primary)]'
                      : 'border-[var(--color-border-strong)] bg-[var(--color-bg)] text-[var(--color-text-muted)] line-through hover:text-[var(--color-text)]',
                  ].join(' ')}
                >
                  <span aria-hidden="true">{isHidden ? '\u2713' : '\u25CB'}</span>
                  <span className="break-all">{formatPrivacyChoiceValue(finding.text, finding.kind)}</span>
                  <span className="shrink-0 opacity-75">
                    {'\u00B7 ' + kindLabel}
                  </span>
                </button>
              );
            })}
          </div>

          {privacyError && (
            <p role="alert" className="text-xs text-[var(--color-danger)]">
              {privacyError}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <Button
              variant="primary"
              size="sm"
              loading={isSavingPrivacy}
              onClick={() => void handleSavePrivacyChoices()}
            >
              Save
            </Button>
            <div className="flex items-center gap-1.5 text-xs text-[var(--color-text-muted)]">
              <button
                type="button"
                disabled={
                  isSavingPrivacy ||
                  pendingPrivacy.review.findings.every(
                    (f) => (privacyChoices[f.text] ?? f.suggestion === 'hide') === true
                  )
                }
                onClick={() =>
                  setPrivacyChoices(setAllPrivacyChoices(pendingPrivacy.review.findings, true))
                }
                className="focus-ring cursor-pointer rounded-[var(--radius-sm)] px-1.5 py-0.5 underline underline-offset-2 hover:text-[var(--color-text)] disabled:cursor-not-allowed disabled:opacity-50 disabled:no-underline"
              >
                Hide all
              </button>
              <span aria-hidden="true">/</span>
              <button
                type="button"
                disabled={
                  isSavingPrivacy ||
                  pendingPrivacy.review.findings.every(
                    (f) => (privacyChoices[f.text] ?? f.suggestion === 'hide') === false
                  )
                }
                onClick={() =>
                  setPrivacyChoices(setAllPrivacyChoices(pendingPrivacy.review.findings, false))
                }
                className="focus-ring cursor-pointer rounded-[var(--radius-sm)] px-1.5 py-0.5 underline underline-offset-2 hover:text-[var(--color-text)] disabled:cursor-not-allowed disabled:opacity-50 disabled:no-underline"
              >
                Keep all
              </button>
            </div>
          </div>
        </Card>
      )}

      {pipeline && !pendingPrivacy && (
        <Card
          as="section"
          variant="default"
          padding="md"
          aria-label="Capture pipeline progress"
          aria-live="polite"
          className="animate-clip-reveal space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold text-[var(--color-text)]">
              Saving to your memory{activeLabel ? ': ' + activeLabel : ''}
            </div>
            <Chip
              tone={
                isSubmitting
                  ? 'accent'
                  : pipelineFailed
                    ? 'danger'
                    : pipelineStoredRulesOnly
                      ? 'warning'
                      : 'success'
              }
              size="sm"
            >
              {isSubmitting
                ? 'In progress'
                : pipelineFailed
                  ? 'Could not save'
                  : pipelineStoredRulesOnly
                    ? 'Saved with basic privacy'
                    : 'Saved'}
            </Chip>
          </div>

          <ol className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            {CAPTURE_STAGES.map((stage, index) => {
              const stageState = pipeline[stage];
              const percent =
                stageState.status === 'active'
                  ? stageProgressPercent(stageState.done, stageState.total)
                  : null;
              return (
                <li
                  key={stage}
                  style={staggerStyle(index, 'row')}
                  className="stagger-row rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-bg)] p-2.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="tabular-nums font-medium text-[var(--color-text)]">
                      {index + 1}. {PLAIN_STAGE_LABELS[stage]}
                    </span>
                    <Chip tone={STAGE_BADGE_TONES[stageState.status]} size="sm" className="shrink-0">
                      {STAGE_BADGE_LABELS[stageState.status]}
                    </Chip>
                  </div>
                  {percent !== null && (
                    <div
                      role="progressbar"
                      aria-label={CAPTURE_STAGE_META[stage].label + ' stage progress'}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={percent}
                      className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-border)]"
                    >
                      <div
                        className="h-full bg-[var(--color-primary-strong)] transition-all"
                        style={{ width: percent + '%' }}
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ol>

          <Details summary="Details">
            <ul className="space-y-1 font-mono text-[11px]">
              {CAPTURE_STAGES.map((stage) => {
                const { detail, secondaryError } = getCaptureStageDisplay(
                  stage,
                  pipeline[stage],
                  savedItem
                );
                return (
                  <li key={stage} className="space-y-0.5">
                    <div>
                      <span className="text-[var(--color-text)]">
                        {CAPTURE_STAGE_META[stage].label}:
                      </span>{' '}
                      {detail}
                    </div>
                    {secondaryError && (
                      <div className="break-words text-[var(--color-danger)]">{secondaryError}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          </Details>
        </Card>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="space-y-2 rounded-[var(--radius-md)] border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] p-4 text-xs text-[var(--color-danger)]"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="space-y-1">
              <p className="font-semibold">Could not save this item.</p>
              <p className="text-[var(--color-text)]">
                Nothing was sent to the cloud. Fix the issue or try saving again.
              </p>
            </div>
            <Button variant="secondary" size="sm" onClick={() => setErrorMessage(null)}>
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

      {savedItem && !pendingPrivacy && (
        <Card
          as="section"
          variant="elevated"
          padding="md"
          aria-label="Captured memory result"
          className="animate-enter animate-success-pulse stagger-details space-y-3 text-xs"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="font-serif-display text-base font-semibold text-[var(--color-text)]">
                {savedItem.title}
              </h3>
              <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                Saved as {formatSourceTypeLabel(savedItem.type)}
              </p>
              {(autoHiddenCount > 0 || privacySavedNote) && (
                <p role="status" className="mt-1 text-xs font-medium text-[var(--color-success)]">
                  {privacySavedNote ?? formatAutoHiddenNote(autoHiddenCount)}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Chip
                tone={savedItem.protection === 'full' ? 'success' : 'warning'}
                size="sm"
                icon={
                  savedItem.protection === 'full' ? (
                    <ShieldCheckIcon size={12} />
                  ) : (
                    <ShieldIcon size={12} />
                  )
                }
              >
                {savedItem.protection === 'full' ? 'Full privacy' : 'Basic privacy'}
              </Chip>
              <Chip tone="neutral" size="sm" className="tabular-nums">
                {savedDetections.length === 0
                  ? 'Nothing hidden'
                  : `${savedDetections.length} private ${savedDetections.length === 1 ? 'item' : 'items'} hidden`}
              </Chip>
              {savedItem.injectionFlag && (
                <Chip tone="danger" size="sm" icon={<ShieldAlertIcon size={12} />}>
                  Flagged
                </Chip>
              )}
              {(onInspectMemory || onNavigate) && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    onInspectMemory ? onInspectMemory(savedItem.id) : onNavigate?.('vault')
                  }
                >
                  Open in Brain
                </Button>
              )}
              {onNavigate && (
                <Button variant="primary" size="sm" onClick={() => onNavigate('ask')}>
                  Ask about your notes
                </Button>
              )}
            </div>
          </div>

          {savedItem.injectionFlag && (
            <div className="rounded-[var(--radius-sm)] border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] p-3 text-[var(--color-danger)]">
              Suspicious instructions detected. Stored on your device and excluded from answers
              until reviewed and cleared in Brain.
            </div>
          )}

          {(savedItem.summary || savedItem.tags.length > 0) && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)]/70 px-3 py-2 text-[var(--color-text)]">
              <span>{savedItem.summary}</span>
              {savedItem.tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {savedItem.tags.map((tag) => (
                    <Chip key={tag} tone="neutral" size="sm">
                      #{tag}
                    </Chip>
                  ))}
                </div>
              )}
            </div>
          )}

          <Details summary="Details">
            <div className="space-y-3">
              <div className="font-mono text-[11px] text-[var(--color-text-muted)]">
                {savedItem.id} | {savedItem.type} | channel: {savedItem.provenance.channel} |
                protection: {savedItem.protection}
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                <div className="space-y-1">
                  <div className="text-[11px] font-semibold tracking-wide text-[var(--color-text-muted)] uppercase">
                    Raw text (device only)
                  </div>
                  <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-bg)] p-3 font-mono text-xs text-[var(--color-text)]">
                    {rawSegments.length === 0
                      ? '(empty)'
                      : rawSegments.map((segment, idx) =>
                          segment.detection ? (
                            <mark
                              key={idx}
                              title={`${segment.detection.placeholder} (${segment.detection.category}, ${segment.detection.tier}, ${segment.detection.source})`}
                              className={
                                segment.detection.tier === 'hard'
                                  ? 'rounded bg-[var(--color-danger-bg)] px-0.5 text-[var(--color-danger)] ring-1 ring-[var(--color-danger-border)]'
                                  : 'rounded bg-[var(--color-soft-bg)] px-0.5 text-[var(--color-soft)] ring-1 ring-[var(--color-soft-border)]'
                              }
                            >
                              {segment.text}
                            </mark>
                          ) : (
                            <span key={idx}>{segment.text}</span>
                          )
                        )}
                  </pre>
                </div>

                <div className="space-y-1">
                  <div className="text-[11px] font-semibold tracking-wide text-[var(--color-text-muted)] uppercase">
                    Protected copy (cloud-eligible)
                  </div>
                  <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-bg)] p-3 font-mono text-xs text-[var(--color-success)]">
                    {savedItem.sanitizedText || '(empty)'}
                  </pre>
                </div>
              </div>

              {savedDetections.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {savedDetections.map((d, idx) => (
                    <span
                      key={idx}
                      className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-bg)] px-2 py-1 font-mono text-[11px] text-[var(--color-text)]"
                    >
                      <span className="font-semibold text-[var(--color-primary-strong)]">
                        {d.placeholder}
                      </span>
                      <span className="text-[var(--color-text-muted)]">{d.category}</span>
                      <Chip tone={d.tier === 'hard' ? 'danger' : 'soft'} size="sm">
                        {d.tier}
                      </Chip>
                      <span className="text-[var(--color-text-muted)]">{d.source}</span>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </Details>
        </Card>
      )}
    </div>
  );
}
