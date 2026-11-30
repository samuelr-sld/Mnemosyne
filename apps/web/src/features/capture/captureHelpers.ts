import type {
  CaptureProgress,
  CaptureStage,
  Detection,
  MemoryItem,
  NanoReport,
  PrivacyChoice,
  PrivacyChoiceKind,
} from '@hybrid/contracts';

export const CAPTURE_STAGES: readonly CaptureStage[] = ['parse', 'rules', 'nano', 'embed', 'store'];

export const CAPTURE_STAGE_META: Record<CaptureStage, { label: string; activeText: string }> = {
  parse: { label: 'Parse', activeText: 'Reading input locally...' },
  rules: { label: 'Rules', activeText: 'Scanning for secrets and PII...' },
  nano: { label: 'Nano', activeText: 'Running on-device entity pass...' },
  embed: { label: 'Embed', activeText: 'Generating local embeddings...' },
  store: { label: 'Store', activeText: 'Resolving placeholders and saving...' },
};

export type CaptureStageStatus = 'pending' | 'active' | 'done' | 'skipped' | 'error';

export type CaptureSubmitSource = 'text' | 'file' | 'link';

export interface CaptureButtonLabels {
  textLabel: string;
  fileLabel: string;
  linkLabel: string;
}

/** Return per-form submit button labels so only the active capture channel shows a busy label. */
export function getCaptureButtonLabels(
  submittingSource: CaptureSubmitSource | null,
  textKind: 'note' | 'code',
  fileType: 'pdf' | 'text_file' | null
): CaptureButtonLabels {
  return {
    textLabel:
      submittingSource === 'text'
        ? 'Running Shield...'
        : textKind === 'code'
          ? 'Capture code'
          : 'Capture note',
    fileLabel:
      submittingSource === 'file'
        ? 'Capturing file...'
        : fileType === 'pdf'
          ? 'Capture PDF'
          : 'Capture text file',
    linkLabel: submittingSource === 'link' ? 'Saving link...' : 'Save link',
  };
}

export interface CaptureStageState {
  stage: CaptureStage;
  status: CaptureStageStatus;
  done?: number;
  total?: number;
  nanoStatus?: NanoReport['status'];
  errorDetail?: string;
}

export type CapturePipelineState = Record<CaptureStage, CaptureStageState>;

/** Create an initial pipeline state with all five stages pending. */
export function createInitialPipelineState(): CapturePipelineState {
  return {
    parse: { stage: 'parse', status: 'pending' },
    rules: { stage: 'rules', status: 'pending' },
    nano: { stage: 'nano', status: 'pending' },
    embed: { stage: 'embed', status: 'pending' },
    store: { stage: 'store', status: 'pending' },
  };
}

/** Advance pipeline state from an incoming CaptureProgress event. */
export function applyCaptureProgress(
  state: CapturePipelineState,
  event: CaptureProgress
): CapturePipelineState {
  const idx = CAPTURE_STAGES.indexOf(event.stage);
  if (idx === -1) {
    return state;
  }

  const next: CapturePipelineState = { ...state };
  for (let i = 0; i < idx; i++) {
    const priorStage = CAPTURE_STAGES[i];
    const prior = state[priorStage];
    if (prior.status === 'active') {
      next[priorStage] = { ...prior, status: 'done' };
    } else if (prior.status === 'pending') {
      next[priorStage] = { ...prior, status: 'skipped' };
    }
  }

  const hasChunkCounts =
    typeof event.done === 'number' &&
    Number.isFinite(event.done) &&
    event.done >= 0 &&
    typeof event.total === 'number' &&
    Number.isFinite(event.total) &&
    event.total >= 0;

  next[event.stage] = hasChunkCounts
    ? { stage: event.stage, status: 'active', done: event.done, total: event.total }
    : { stage: event.stage, status: 'active' };

  return next;
}

/** Mark active stages done and any remaining pending stages skipped once add() resolves. */
export function completeCapturePipeline(
  state: CapturePipelineState,
  protection?: MemoryItem['protection'],
  nano?: NanoReport
): CapturePipelineState {
  const next: CapturePipelineState = { ...state };
  for (const stage of CAPTURE_STAGES) {
    const current = state[stage];
    if (current.status === 'active') {
      next[stage] = { ...current, status: 'done' };
    } else if (current.status === 'pending') {
      next[stage] = { ...current, status: 'skipped' };
    }
  }
  if (nano) {
    if (nano.status === 'done') {
      next.nano = {
        ...next.nano,
        stage: 'nano',
        status: 'done',
        nanoStatus: 'done',
        errorDetail: undefined,
      };
    } else if (nano.status === 'skipped') {
      next.nano = { stage: 'nano', status: 'skipped', nanoStatus: 'skipped' };
    } else {
      next.nano = {
        ...next.nano,
        stage: 'nano',
        status: 'error',
        nanoStatus: 'failed',
        errorDetail: nano.error?.trim() || undefined,
      };
    }
    return next;
  }
  if (protection === 'rules_only' && next.nano.status !== 'error') {
    next.nano = { stage: 'nano', status: 'skipped' };
  }
  return next;
}

/** Return true when the capture pipeline aborted with an error before storing the memory. */
export function isCapturePipelineFailed(pipeline: CapturePipelineState | null): boolean {
  return (
    pipeline !== null &&
    pipeline.store.status !== 'done' &&
    CAPTURE_STAGES.some((stage) => pipeline[stage].status === 'error')
  );
}

/**
 * Return true while a capture pipeline has started and at least one stage is
 * still pending or active (and the pipeline has not aborted with an error).
 */
export function isCaptureInProgress(pipeline: CapturePipelineState | null): boolean {
  if (pipeline === null || isCapturePipelineFailed(pipeline)) {
    return false;
  }
  return CAPTURE_STAGES.some((stage) => {
    const status = pipeline[stage].status;
    return status === 'pending' || status === 'active';
  });
}

/** Standard beforeunload handler that prompts before reloading or closing the tab. */
export function warnBeforeUnload(
  event: Pick<BeforeUnloadEvent, 'preventDefault' | 'returnValue'>
): void {
  event.preventDefault();
  event.returnValue = '';
}

/** Compute stage card detail label and optional local-only secondary error text. */
export function getCaptureStageDisplay(
  stage: CaptureStage,
  stageState: CaptureStageState,
  savedItem: Pick<MemoryItem, 'protection' | 'nano'> | null
): { detail: string; secondaryError: string | null } {
  const isTerminalNano =
    stage === 'nano' && stageState.status !== 'active' && stageState.status !== 'pending';
  const nanoStatus = isTerminalNano ? (stageState.nanoStatus ?? savedItem?.nano?.status) : undefined;

  if (nanoStatus === 'done') {
    return { detail: 'Done', secondaryError: null };
  }
  if (nanoStatus === 'skipped') {
    return { detail: 'Skipped (on-device AI not ready)', secondaryError: null };
  }
  if (nanoStatus === 'failed') {
    const rawError = stageState.errorDetail ?? savedItem?.nano?.error;
    return {
      detail: 'Failed, stored rules only',
      secondaryError: rawError?.trim() || null,
    };
  }

  if (stageState.status === 'active') {
    return {
      detail:
        stageState.done !== undefined && stageState.total !== undefined
          ? stageState.done + ' / ' + stageState.total + ' chunks'
          : CAPTURE_STAGE_META[stage].activeText,
      secondaryError: null,
    };
  }
  if (stageState.status === 'done') {
    return {
      detail:
        stageState.total !== undefined
          ? stageState.total + ' / ' + stageState.total + ' chunks'
          : 'Complete',
      secondaryError: null,
    };
  }
  if (stageState.status === 'skipped') {
    return {
      detail:
        stage === 'nano' && savedItem?.protection === 'rules_only'
          ? 'Skipped (rules_only)'
          : 'Skipped',
      secondaryError: null,
    };
  }
  if (stageState.status === 'error') {
    return { detail: 'Failed', secondaryError: null };
  }
  return { detail: 'Waiting', secondaryError: null };
}

/** Mark the active stage (or 'parse' if none started) as failed when add() rejects. */
export function failCapturePipeline(state: CapturePipelineState): CapturePipelineState {
  const activeStage = CAPTURE_STAGES.find((stage) => state[stage].status === 'active') ?? 'parse';
  return {
    ...state,
    [activeStage]: { ...state[activeStage], status: 'error' },
  };
}

/** Compute an integer 0..100 completion percentage when finite chunk counts exist. */
export function stageProgressPercent(done?: number, total?: number): number | null {
  if (
    typeof done !== 'number' ||
    typeof total !== 'number' ||
    !Number.isFinite(done) ||
    !Number.isFinite(total) ||
    total <= 0
  ) {
    return null;
  }
  return Math.round(Math.min(1, Math.max(0, done / total)) * 100);
}

export const FILE_INPUT_ACCEPT =
  '.pdf,application/pdf,.txt,.md,.markdown,.env,.json,.ts,.tsx,.js,.jsx,.mjs,.cjs,.py,.yml,.yaml,.toml,.ini,.cfg,.conf,.csv,.log,.sql,.sh,.ps1,.xml,.html,.css,.scss,.go,.rs,.java,.c,.cpp,.h';

const BINARY_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.bmp',
  '.ico',
  '.avif',
  '.mp3',
  '.mp4',
  '.wav',
  '.mov',
  '.webm',
  '.zip',
  '.tar',
  '.gz',
  '.7z',
  '.rar',
  '.exe',
  '.dll',
  '.bin',
  '.wasm',
  '.dmg',
  '.iso',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
]);

const TEXT_MIME_TYPES = new Set([
  'application/json',
  'application/xml',
  'application/javascript',
  'application/x-javascript',
  'application/typescript',
  'application/x-yaml',
  'application/yaml',
]);

const TEXT_BASENAMES = new Set([
  'dockerfile',
  'makefile',
  'readme',
  'license',
  '.gitignore',
  '.dockerignore',
  '.env',
]);

const TEXT_EXTENSIONS = new Set([
  '.txt',
  '.md',
  '.markdown',
  '.json',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.py',
  '.yml',
  '.yaml',
  '.toml',
  '.ini',
  '.cfg',
  '.conf',
  '.csv',
  '.log',
  '.sql',
  '.sh',
  '.bash',
  '.zsh',
  '.ps1',
  '.xml',
  '.html',
  '.htm',
  '.css',
  '.scss',
  '.go',
  '.rs',
  '.java',
  '.c',
  '.cpp',
  '.h',
  '.hpp',
  '.rb',
  '.php',
  '.kt',
  '.swift',
  '.env',
]);

function getLowerExtension(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot).toLowerCase() : '';
}

/** Validate and classify a dropped or selected file into 'pdf' or 'text_file'. */
export function classifyCaptureFile(
  file: File
): { ok: true; type: 'pdf' | 'text_file' } | { ok: false; error: string } {
  if (file.size === 0) {
    return { ok: false, error: 'Selected file is empty.' };
  }

  const mime = file.type.toLowerCase();
  const lowerName = file.name.toLowerCase();
  const ext = getLowerExtension(lowerName);

  if (mime === 'application/pdf' || ext === '.pdf') {
    return { ok: true, type: 'pdf' };
  }

  if (
    mime.startsWith('image/') ||
    mime.startsWith('audio/') ||
    mime.startsWith('video/') ||
    BINARY_EXTENSIONS.has(ext)
  ) {
    return { ok: false, error: 'Unsupported file type. Drop a PDF or plain-text/code file.' };
  }

  if (
    mime.startsWith('text/') ||
    TEXT_MIME_TYPES.has(mime) ||
    TEXT_BASENAMES.has(lowerName) ||
    lowerName.startsWith('.env.') ||
    TEXT_EXTENSIONS.has(ext)
  ) {
    return { ok: true, type: 'text_file' };
  }

  return {
    ok: false,
    error: 'Unsupported file type. Drop a PDF or plain-text/code file (.txt, .md, .env, .json, .ts, .js).',
  };
}

/** Format byte size into a compact human-readable string. */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) {
    return bytes + ' B';
  }
  if (bytes < 1024 * 1024) {
    return (bytes / 1024).toFixed(1) + ' KB';
  }
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

/** Validate a link URL without fetching it (only http and https schemes accepted). */
export function validateCaptureUrl(
  raw: string
): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: 'Enter a URL to save a link.' };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, error: 'Enter a valid http:// or https:// URL.' };
    }
    return { ok: true, url: trimmed };
  } catch {
    return { ok: false, error: 'Enter a valid http:// or https:// URL.' };
  }
}

export interface TextSegment {
  text: string;
  detection: Detection | null;
}

/** Split rawText into plain and highlighted segments aligned to UTF-16 Detection offsets. */
export function segmentRawTextWithDetections(
  rawText: string,
  detections: Detection[]
): TextSegment[] {
  if (detections.length === 0) {
    return rawText.length > 0 ? [{ text: rawText, detection: null }] : [];
  }

  const sorted = [...detections].sort(
    (a, b) => a.start - b.start || b.end - b.start - (a.end - a.start)
  );
  const segments: TextSegment[] = [];
  let cursor = 0;

  for (const detection of sorted) {
    const start = Math.max(cursor, Math.min(detection.start, rawText.length));
    const end = Math.max(start, Math.min(detection.end, rawText.length));

    if (start > cursor) {
      segments.push({ text: rawText.slice(cursor, start), detection: null });
      cursor = start;
    }
    if (end > start) {
      segments.push({ text: rawText.slice(start, end), detection });
      cursor = end;
    }
  }

  if (cursor < rawText.length) {
    segments.push({ text: rawText.slice(cursor), detection: null });
  }

  return segments;
}

export const PRIVACY_CHOICE_KIND_LABEL: Record<PrivacyChoiceKind, string> = {
  name: 'name',
  email: 'email',
  phone: 'phone',
  address: 'address',
  project: 'project',
};

/** Normalize and truncate a personal value so mobile chips stay compact. */
export function formatPrivacyChoiceValue(text: string, kind: PrivacyChoiceKind): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (kind === 'phone' && clean.length > 7) {
    return clean.slice(0, 4) + '\u2026';
  }
  if (clean.length > 24) {
    return clean.slice(0, 23) + '\u2026';
  }
  return clean;
}

/** One-line note for secrets and IDs hidden silently on save. */
export function formatAutoHiddenNote(hiddenAutomatically: number): string | null {
  if (hiddenAutomatically <= 0) {
    return null;
  }
  return hiddenAutomatically === 1
    ? '1 secret hidden automatically'
    : hiddenAutomatically + ' secrets hidden automatically';
}

/** Build the default Hide/Keep map for save-time privacy chips. */
export function createInitialPrivacyChoices(
  findings: readonly PrivacyChoice[]
): Record<string, boolean> {
  const choices: Record<string, boolean> = {};
  for (const finding of findings) {
    choices[finding.text] = finding.suggestion === 'hide';
  }
  return choices;
}

/** Toggle one item in the Hide/Keep map. */
export function togglePrivacyChoice(
  choices: Readonly<Record<string, boolean>>,
  text: string
): Record<string, boolean> {
  return {
    ...choices,
    [text]: !(choices[text] ?? true),
  };
}

/** Set every open privacy finding to Hide or Keep. */
export function setAllPrivacyChoices(
  findings: readonly PrivacyChoice[],
  hide: boolean
): Record<string, boolean> {
  const choices: Record<string, boolean> = {};
  for (const finding of findings) {
    choices[finding.text] = hide;
  }
  return choices;
}

/** Convert UI choice map into the MemoryService.answerPrivacy payload. */
export function buildPrivacyAnswers(
  findings: readonly PrivacyChoice[],
  choices: Readonly<Record<string, boolean>>
): { text: string; hide: boolean }[] {
  return findings.map((finding) => ({
    text: finding.text,
    hide: choices[finding.text] ?? finding.suggestion === 'hide',
  }));
}
