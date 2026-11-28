import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import type { CaptureInput, Detection, MemoryItem } from '@hybrid/contracts';
import { PRIVACY_CLAIM } from '../../app/branding';
import {
  formatDownloadPercent,
  getOnDeviceAIStatusCopy,
  type OnDeviceAIState,
} from '../../app/onDeviceAI';
import type { AppRoute } from '../../app/router';
import { useServices } from '../../app/services';
import {
  applyCaptureProgress,
  CAPTURE_STAGE_META,
  CAPTURE_STAGES,
  classifyCaptureFile,
  completeCapturePipeline,
  createInitialPipelineState,
  failCapturePipeline,
  FILE_INPUT_ACCEPT,
  formatFileSize,
  getCaptureButtonLabels,
  getCaptureStageDisplay,
  isCaptureInProgress,
  isCapturePipelineFailed,
  segmentRawTextWithDetections,
  stageProgressPercent,
  validateCaptureUrl,
  warnBeforeUnload,
  type CapturePipelineState,
  type CaptureStageStatus,
  type CaptureSubmitSource,
} from './captureHelpers';

interface CaptureViewProps {
  onNavigate?: (route: AppRoute) => void;
  onDeviceAI?: OnDeviceAIState;
  onInspectMemory?: (memoryId: string) => void;
}

interface StagedFile {
  file: File;
  type: 'pdf' | 'text_file';
}

const STAGE_BADGE_CLASSES: Record<CaptureStageStatus, string> = {
  pending: 'bg-slate-800 text-slate-400',
  active: 'bg-sky-500/20 text-sky-300',
  done: 'bg-emerald-500/20 text-emerald-300',
  skipped: 'bg-amber-500/20 text-amber-300',
  error: 'bg-rose-500/20 text-rose-300',
};

const STAGE_BADGE_LABELS: Record<CaptureStageStatus, string> = {
  pending: 'Pending',
  active: 'Running',
  done: 'Done',
  skipped: 'Skipped',
  error: 'Failed',
};

const STAGE_CARD_CLASSES: Record<CaptureStageStatus, string> = {
  pending: 'border-slate-800 bg-slate-950/60',
  active: 'border-sky-500/50 bg-sky-950/25',
  done: 'border-emerald-500/40 bg-emerald-950/20',
  skipped: 'border-amber-500/30 bg-amber-950/15',
  error: 'border-rose-500/50 bg-rose-950/25',
};

export function CaptureView({ onNavigate, onDeviceAI, onInspectMemory }: CaptureViewProps) {
  const { memory } = useServices();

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
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const captureSeqRef = useRef(0);
  const captureInProgress = isCaptureInProgress(pipeline);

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

  function submitTextCapture() {
    if (!textBody.trim()) {
      setErrorMessage('Enter or paste text before capturing.');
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
  const statusCopy = onDeviceAI
    ? getOnDeviceAIStatusCopy(onDeviceAI.status, onDeviceAI.downloadFraction)
    : null;
  const downloadPercent =
    onDeviceAI && onDeviceAI.downloadFraction !== null
      ? formatDownloadPercent(onDeviceAI.downloadFraction)
      : null;

  return (
    <div className="space-y-6">
      <section className="space-y-3 rounded-lg border border-slate-800 bg-slate-900/70 p-5">
        <div>
          <h2 className="text-base font-semibold text-slate-100">Capture Memory</h2>
          <p className="mt-1 text-xs text-slate-400">
            Notes, code, files, and links pass through the local Shield before storage.{' '}
            {PRIVACY_CLAIM}
          </p>
        </div>

        {onDeviceAI?.status === null && (
          <div
            role="status"
            className="rounded border border-slate-700 bg-slate-950/70 px-3 py-2 text-xs text-slate-300"
          >
            Checking on-device Gemini Nano availability...
          </div>
        )}

        {onDeviceAI?.status === 'ready' && statusCopy && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-emerald-500/40 bg-emerald-950/25 px-3 py-2 text-xs text-emerald-200">
            <span>
              <strong>{statusCopy.chipLabel}</strong>. Local rules and on-device Gemini Nano run
              before storage.
            </span>
          </div>
        )}

        {onDeviceAI?.status === 'unavailable' && statusCopy && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-amber-500/40 bg-amber-950/30 px-3 py-2 text-xs text-amber-200">
            <span>
              <strong>{statusCopy.chipLabel}</strong>. Local rules scrub secrets, contacts, IDs,
              cards, and IPs with zero network calls; review unstructured names in Vault or the
              Egress Gate.
            </span>
            {onNavigate && statusCopy.showAskWithCloudAction && (
              <button
                type="button"
                onClick={() => onNavigate('ask')}
                className="shrink-0 rounded border border-amber-400/50 bg-amber-900/40 px-2.5 py-1 text-[11px] font-medium text-amber-100 hover:bg-amber-800/50"
              >
                Ask with cloud
              </button>
            )}
          </div>
        )}

        {onDeviceAI?.status === 'needs_download' && statusCopy && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-sky-500/40 bg-sky-950/25 px-3 py-2 text-xs text-sky-200">
            <span>
              <strong>{statusCopy.chipLabel}</strong>. Local rules scrub secrets, contacts, IDs,
              cards, and IPs before storage; enable on-device AI to add the Gemini Nano pass.
            </span>
            {statusCopy.showEnableButton && (
              <button
                type="button"
                disabled={onDeviceAI.isEnabling}
                onClick={() => void onDeviceAI.enableLocal()}
                className="shrink-0 rounded bg-sky-500 px-2.5 py-1 text-[11px] font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
              >
                Enable on-device AI
              </button>
            )}
          </div>
        )}

        {onDeviceAI?.status === 'downloading' && statusCopy && (
          <div className="space-y-2 rounded border border-sky-500/40 bg-sky-950/25 px-3 py-2 text-xs text-sky-200">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong>{statusCopy.chipLabel}</strong>. Captures use local rules while the
                on-device model downloads.
              </span>
              {statusCopy.progressLabel && (
                <span className="font-mono text-[11px] text-sky-300">
                  {statusCopy.progressLabel}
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
                className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800"
              >
                <div
                  className="h-full bg-sky-400 transition-all"
                  style={{ width: downloadPercent + '%' }}
                />
              </div>
            )}
          </div>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-12">
        <section
          aria-label="Paste or type capture"
          className="rounded-lg border border-slate-800 bg-slate-900/70 p-5 lg:col-span-7"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">Paste or type</h3>
              <p className="text-xs text-slate-400">
                Paste code, logs, .env templates, or notes for local Shield scrubbing.
              </p>
            </div>
            <div className="flex gap-1 rounded-md border border-slate-800 bg-slate-950 p-1">
              {(['note', 'code'] as const).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setTextKind(kind)}
                  className={
                    textKind === kind
                      ? 'rounded bg-sky-500/20 px-3 py-1 text-xs font-semibold text-sky-300 ring-1 ring-sky-500/40'
                      : 'rounded px-3 py-1 text-xs text-slate-400 hover:text-slate-200'
                  }
                >
                  {kind === 'note' ? 'Note' : 'Code'}
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={handleTextSubmit} className="mt-4 space-y-3">
            <label className="block space-y-1 text-xs">
              <span className="text-slate-300">Title (optional)</span>
              <input
                type="text"
                disabled={isSubmitting}
                value={textTitle}
                onChange={(e) => setTextTitle(e.target.value)}
                placeholder={
                  textKind === 'code' ? 'e.g. Local worker .env' : 'e.g. Sprint sync notes'
                }
                className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 disabled:opacity-60"
              />
            </label>

            <label className="block space-y-1 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-300">
                  {textKind === 'code' ? 'Code, .env, or logs' : 'Note content'}
                </span>
                <span className="font-mono text-[11px] text-slate-500">
                  {textBody.length} chars
                </span>
              </div>
              <textarea
                rows={9}
                disabled={isSubmitting}
                value={textBody}
                onChange={(e) => setTextBody(e.target.value)}
                onKeyDown={handleTextKeyDown}
                placeholder={
                  textKind === 'code'
                    ? 'Paste code, logs, or .env variables...'
                    : 'Type or paste a note...'
                }
                className={
                  textKind === 'code'
                    ? 'w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-500 disabled:opacity-60'
                    : 'w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 disabled:opacity-60'
                }
              />
            </label>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-[11px] text-slate-500">Ctrl+Enter to capture</span>
              <button
                type="submit"
                disabled={isSubmitting || !textBody.trim()}
                className="rounded-md bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {buttonLabels.textLabel}
              </button>
            </div>
          </form>
        </section>

        <div className="space-y-6 lg:col-span-5">
          <section
            aria-label="Drop a file capture"
            className="rounded-lg border border-slate-800 bg-slate-900/70 p-5"
          >
            <h3 className="text-sm font-semibold text-slate-100">Drop a file</h3>
            <p className="mt-1 text-xs text-slate-400">
              PDFs and plain-text or code files (.txt, .md, .env, .json, .ts, .js) are parsed
              locally on your device.
            </p>

            <div
              onDragEnter={handleDragEnter}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={
                isDragging
                  ? 'mt-4 rounded-lg border-2 border-dashed border-sky-400 bg-sky-500/10 p-5 text-center transition-colors'
                  : 'mt-4 rounded-lg border-2 border-dashed border-slate-700 bg-slate-950/70 p-5 text-center transition-colors'
              }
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
              <p className="text-xs font-medium text-slate-200">
                {isDragging ? 'Drop file to stage' : 'Drag and drop a PDF or text file here'}
              </p>
              <p className="mt-1 text-[11px] text-slate-400">
                Single file per capture. Zero network requests.
              </p>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => fileInputRef.current?.click()}
                className="mt-3 rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
              >
                Browse files
              </button>
            </div>

            {fileNotice && (
              <p className="mt-2 text-xs text-amber-300">{fileNotice}</p>
            )}

            {stagedFile && (
              <div className="mt-3 space-y-3 rounded-md border border-slate-800 bg-slate-950 p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate font-medium text-slate-100">
                      {stagedFile.file.name}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {formatFileSize(stagedFile.file.size)}
                    </div>
                  </div>
                  <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-sky-300">
                    {stagedFile.type === 'pdf' ? 'PDF' : 'Text file'}
                  </span>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={handleFileSubmit}
                    className="rounded-md bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-40"
                  >
                    {buttonLabels.fileLabel}
                  </button>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => {
                      setStagedFile(null);
                      setFileNotice(null);
                    }}
                    className="rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800 disabled:opacity-40"
                  >
                    Clear
                  </button>
                </div>
              </div>
            )}
          </section>

          <section
            aria-label="Save a link capture"
            className="rounded-lg border border-slate-800 bg-slate-900/70 p-5"
          >
            <h3 className="text-sm font-semibold text-slate-100">Save a link</h3>
            <p className="mt-1 text-xs text-slate-400">
              Saved as URL, title, and note only. The app never fetches links.
            </p>

            <form onSubmit={handleLinkSubmit} className="mt-3 space-y-3">
              <label className="block space-y-1 text-xs">
                <span className="text-slate-300">URL</span>
                <input
                  type="url"
                  disabled={isSubmitting}
                  value={linkUrl}
                  onChange={(e) => setLinkUrl(e.target.value)}
                  placeholder="https://example.com/docs"
                  className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 disabled:opacity-60"
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className="text-slate-300">Title (optional)</span>
                <input
                  type="text"
                  disabled={isSubmitting}
                  value={linkTitle}
                  onChange={(e) => setLinkTitle(e.target.value)}
                  placeholder="e.g. Firebase AI Logic docs"
                  className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 disabled:opacity-60"
                />
              </label>

              <label className="block space-y-1 text-xs">
                <span className="text-slate-300">Note (optional)</span>
                <textarea
                  rows={2}
                  disabled={isSubmitting}
                  value={linkNote}
                  onChange={(e) => setLinkNote(e.target.value)}
                  placeholder="Context for why this link matters..."
                  className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 disabled:opacity-60"
                />
              </label>

              <button
                type="submit"
                disabled={isSubmitting || !linkUrl.trim()}
                className="rounded-md bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {buttonLabels.linkLabel}
              </button>
            </form>
          </section>
        </div>
      </div>

      {pipeline && (
        <section
          aria-label="Capture pipeline progress"
          aria-live="polite"
          className="space-y-3 rounded-lg border border-slate-800 bg-slate-900/70 p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold text-slate-200">
              Capture Pipeline{activeLabel ? ': ' + activeLabel : ''}
            </div>
            <span
              className={
                isSubmitting
                  ? 'rounded-full bg-sky-500/20 px-2.5 py-0.5 text-[11px] font-medium text-sky-300'
                  : pipelineFailed
                    ? 'rounded-full bg-rose-500/20 px-2.5 py-0.5 text-[11px] font-medium text-rose-300'
                    : pipelineStoredRulesOnly
                      ? 'rounded-full bg-amber-500/20 px-2.5 py-0.5 text-[11px] font-medium text-amber-300'
                      : 'rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300'
              }
            >
              {isSubmitting
                ? 'Running'
                : pipelineFailed
                  ? 'Failed'
                  : pipelineStoredRulesOnly
                    ? 'Stored rules only'
                    : 'Complete'}
            </span>
          </div>

          <ol className="grid gap-2 sm:grid-cols-5">
            {CAPTURE_STAGES.map((stage, index) => {
              const stageState = pipeline[stage];
              const meta = CAPTURE_STAGE_META[stage];
              const percent =
                stageState.status === 'active'
                  ? stageProgressPercent(stageState.done, stageState.total)
                  : null;
              const { detail, secondaryError } = getCaptureStageDisplay(
                stage,
                stageState,
                savedItem
              );

              return (
                <li
                  key={stage}
                  className={'rounded border p-2.5 text-xs ' + STAGE_CARD_CLASSES[stageState.status]}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-semibold text-slate-200">
                      {index + 1}. {meta.label}
                    </span>
                    <span
                      className={
                        'rounded px-1.5 py-0.5 text-[10px] font-medium ' +
                        STAGE_BADGE_CLASSES[stageState.status]
                      }
                    >
                      {STAGE_BADGE_LABELS[stageState.status]}
                    </span>
                  </div>
                  <div className="mt-1.5 text-[11px] text-slate-400">{detail}</div>
                  {secondaryError && (
                    <div className="mt-1 break-words font-mono text-[10px] text-rose-200/80">
                      {secondaryError}
                    </div>
                  )}
                  {percent !== null && (
                    <div
                      role="progressbar"
                      aria-label={meta.label + ' stage progress'}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={percent}
                      className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800"
                    >
                      <div
                        className="h-full bg-sky-400 transition-all"
                        style={{ width: percent + '%' }}
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-rose-500/40 bg-rose-950/30 p-4 text-xs text-rose-200"
        >
          <div className="space-y-1">
            <p>
              <strong>Capture error:</strong> {errorMessage}
            </p>
            <p className="text-rose-200/80">
              Nothing was sent to the cloud. Fix the issue above or try capturing again.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="shrink-0 rounded border border-rose-400/50 bg-rose-900/40 px-2.5 py-1 text-[11px] font-medium text-rose-100 hover:bg-rose-800/50"
          >
            Dismiss
          </button>
        </div>
      )}

      {savedItem && (
        <section
          aria-label="Captured memory result"
          className="space-y-4 rounded-lg border border-emerald-500/40 bg-slate-900/80 p-5 text-xs"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">{savedItem.title}</h3>
              <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                {savedItem.id} | {savedItem.type} | channel: {savedItem.provenance.channel}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span
                className={
                  savedItem.protection === 'full'
                    ? 'rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 font-medium text-emerald-300'
                    : 'rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 font-medium text-amber-300'
                }
              >
                {savedItem.protection === 'full' ? 'full' : 'rules_only'}
              </span>
              <span className="rounded-full border border-slate-700 bg-slate-800 px-2.5 py-0.5 text-slate-200">
                {savedDetections.length} detection{savedDetections.length === 1 ? '' : 's'}
              </span>
              {savedItem.injectionFlag && (
                <span className="rounded-full border border-rose-500/40 bg-rose-500/15 px-2.5 py-0.5 font-medium text-rose-300">
                  Flagged
                </span>
              )}
              {(onInspectMemory || onNavigate) && (
                <button
                  type="button"
                  onClick={() =>
                    onInspectMemory ? onInspectMemory(savedItem.id) : onNavigate?.('vault')
                  }
                  className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700"
                >
                  Open in Vault
                </button>
              )}
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('ask')}
                  className="rounded-md border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 text-xs font-medium text-sky-300 hover:bg-sky-500/25"
                >
                  Ask about your notes
                </button>
              )}
            </div>
          </div>

          {savedItem.injectionFlag && (
            <div className="rounded border border-rose-500/40 bg-rose-950/30 p-3 text-rose-200">
              Instruction-override pattern detected. Stored locally and excluded from Ask retrieval
              until reviewed and cleared in the Vault.
            </div>
          )}

          {(savedItem.summary || savedItem.tags.length > 0) && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800 bg-slate-950/70 px-3 py-2 text-slate-300">
              <span>{savedItem.summary}</span>
              {savedItem.tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {savedItem.tags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-slate-300"
                    >
                      #{tag}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-1">
              <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                Raw Text (local only)
              </div>
              <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded border border-slate-800 bg-slate-950 p-3 font-mono text-xs text-slate-200">
                {rawSegments.length === 0
                  ? '(empty)'
                  : rawSegments.map((segment, idx) =>
                      segment.detection ? (
                        <mark
                          key={idx}
                          title={
                            segment.detection.placeholder +
                            ' (' +
                            segment.detection.category +
                            ', ' +
                            segment.detection.tier +
                            ', ' +
                            segment.detection.source +
                            ')'
                          }
                          className={
                            segment.detection.tier === 'hard'
                              ? 'rounded bg-rose-500/30 px-0.5 text-rose-100 ring-1 ring-rose-500/50'
                              : 'rounded bg-purple-500/30 px-0.5 text-purple-100 ring-1 ring-purple-500/50'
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
              <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                Sanitized Copy (cloud-eligible)
              </div>
              <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded border border-slate-800 bg-slate-950 p-3 font-mono text-xs text-emerald-200">
                {savedItem.sanitizedText || '(empty)'}
              </pre>
            </div>
          </div>

          {savedDetections.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {savedDetections.map((d, idx) => (
                <span
                  key={idx}
                  className="inline-flex items-center gap-1.5 rounded border border-slate-800 bg-slate-950 px-2 py-1 font-mono text-[11px] text-slate-300"
                >
                  <span className="text-sky-300">{d.placeholder}</span>
                  <span className="text-slate-400">{d.category}</span>
                  <span className={d.tier === 'hard' ? 'text-rose-300' : 'text-purple-300'}>
                    {d.tier}
                  </span>
                  <span className="text-slate-500">{d.source}</span>
                </span>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
