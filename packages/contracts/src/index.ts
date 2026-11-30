// Shared contracts, frozen at tag v1 (guardrail G8). Changes need a note in docs/contract-changes/ approved by Sam.
// Spec Section 8 (data schema), Section 5.1 Table 6 (extension messages), roadmap Section 4 rule 1.

// String-literal brand, never a unique symbol (roadmap G1). Minted only by mintSanitized() in packages/shield.
export type SanitizedText = string & { readonly __brand: 'sanitized' };

export type MemoryType = 'note' | 'code' | 'pdf' | 'text_file' | 'link' | 'web_page' | 'selection';

export interface Provenance {
  channel: 'app' | 'extension';
  siteUrl?: string; // page the capture came from
  capturedAt: number;
}

// Contract change 003: how the Nano pass of a capture ended. 'skipped': the model was not available, so no chunk ran.
// 'failed': it ran and did not finish. `error` is a short technical reason that may repeat input, so treat it like rawText:
// local only, never in an egress payload, Safe Copy, EgressLog or the console.
export interface NanoReport {
  status: 'done' | 'skipped' | 'failed';
  error?: string; // set when status is 'failed' or 'skipped', at most 200 characters
}

export interface MemoryItem {
  id: string; // UUIDv4
  type: MemoryType;
  title: string;
  rawText: string; // never leaves the device
  sanitizedText: SanitizedText; // the only form eligible for cloud
  protection: 'full' | 'rules_only';
  nano?: NanoReport; // absent on memories stored before contract change 003
  injectionFlag: boolean; // excluded from Ask until cleared
  provenance: Provenance;
  summary: string;
  tags: string[];
  createdAt: number;
}

export interface Chunk {
  id?: number;
  memoryId: string;
  index: number;
  text: string; // ~200-token window, raw
  embedding: Float32Array; // 384-dim, L2-normalized
}

export interface Entity {
  placeholder: string;
  value: string;
  category: string;
}

// The SDK returns lowercase 'on_device' / 'in_cloud' at runtime (Spike 0); hybridRouter.ts normalizes to these.
export type InferenceSource = 'ON_DEVICE' | 'IN_CLOUD';

export interface EgressLog {
  id: string;
  timestamp: number;
  purpose: 'synthesis' | 'tagging' | 'cloud_ask' | 'safe_copy';
  memoryIds: string[];
  payload: SanitizedText; // exact text sent
  redactedCount: number;
  categories: string[];
  requestedMode: string;
  inferenceSource: InferenceSource | null;
}

// Extension only, held in chrome.storage.session.
export interface OutboxItem {
  id: string;
  kind: 'selection' | 'web_page';
  text: string;
  siteUrl: string;
  title: string;
  capturedAt: number;
}

// Invariant 8: every model call returns this.
export interface InferenceResult {
  text: string;
  requestedMode: string;
  inferenceSource: InferenceSource | null;
  latencyMs: number;
}

// Extension message protocol (spec Table 6). There is deliberately no message that reads memories.
export type CaptureMessage = Pick<OutboxItem, 'kind' | 'text' | 'siteUrl' | 'title'> & { type: 'capture' }; // internal to the extension
export interface DrainMessage { type: 'drain' } // web app to extension
export interface AckMessage { type: 'ack'; ids: string[] } // web app to extension
export type ExternalMessage = DrainMessage | AckMessage;

export type ExtensionError = { ok: false; error: string };
export type DrainResponse = { ok: true; items: OutboxItem[] } | ExtensionError;
export type AckResponse = { ok: true; removed: number } | ExtensionError;

// ===== Approved in docs/contract-changes/001-shield-result-and-services.md =====


// ---- Shield ----------------------------------------------------------------------------------

export type DetectionTier = 'hard' | 'soft'; // G4: hard beats soft when spans overlap
export type DetectionSource = 'rules' | 'nano';

// A match in some text. Offsets are UTF-16 code units, start inclusive, end exclusive (String.prototype.slice).
export interface Finding {
  start: number;
  end: number;
  category: string;
  tier: DetectionTier;
  source: DetectionSource;
}

// A finding that was replaced by a registry placeholder. Offsets index into the raw input text.
export interface Detection extends Finding {
  placeholder: string;
}

// Contract change 002: a Nano proposal the user reviews. Offsets index into rawText; the text is rawText.slice(start, end).
export type SuggestionStatus = 'pending' | 'accepted' | 'dismissed';
export interface Suggestion extends Finding {
  status: SuggestionStatus;
}

export interface ShieldResult {
  sanitizedText: SanitizedText;
  protection: 'full' | 'rules_only';
  injectionFlag: boolean;
  detections: Detection[]; // sorted by start, then length descending, after union-span merge (G4)
}

// scanForGuard() in packages/shield returns these; aliasForClipboard(text) returns a plain string.
export interface GuardFinding extends Finding {
  suggestion: string; // e.g. 'Person A' or '[API_KEY_1]'
}

// ---- Shared by the services --------------------------------------------------------------------

export type Unsubscribe = () => void;

// Returned instead of a payload when a request includes memories with injectionFlag === true that the
// caller has not acknowledged (invariant 5). Call again with acknowledgedFlagged to proceed.
export interface FlaggedBlock {
  status: 'blocked';
  flaggedMemoryIds: string[];
}

// Placeholders in a cloud reply, resolved locally from the registry (G5).
export interface RehydratedText {
  text: string;
  unknownPlaceholders: { placeholder: string; start: number; end: number }[]; // offsets into text
}

// ---- MemoryService (Capture, Vault) -----------------------------------------------------------

export type CaptureInput =
  | { type: 'note' | 'code'; title?: string; text: string }
  | { type: 'pdf' | 'text_file'; file: File }
  | { type: 'link'; url: string; title?: string; note?: string }; // saved as given, never fetched

// done/total count chunks during 'nano' and 'embed'; the Nano pass can take minutes on a long document.
export type CaptureStage = 'parse' | 'rules' | 'nano' | 'embed' | 'store';
export interface CaptureProgress {
  stage: CaptureStage;
  done?: number;
  total?: number;
}

// Contract change 010: personal details found in a saved memory, for one "hide these?" question.
export type PrivacyChoiceKind = 'name' | 'email' | 'phone' | 'address' | 'project';
export interface PrivacyChoice {
  text: string; // the raw value, shown locally only
  kind: PrivacyChoiceKind;
  suggestion: 'hide' | 'keep';
}
export interface PrivacyReview {
  hiddenAutomatically: number; // distinct secrets and ids already replaced; never offered as a choice
  findings: PrivacyChoice[]; // not yet answered
}

export interface MemoryService {
  // Resolves once the memory is stored. Title, tags and summary may fill in later (background job, P1-BE-06).
  add(input: CaptureInput, onProgress?: (p: CaptureProgress) => void): Promise<MemoryItem>;
  list(): Promise<MemoryItem[]>; // newest first
  get(id: string): Promise<MemoryItem | undefined>;
  detections(id: string): Promise<Detection[]>; // offsets into rawText, for the Vault diff
  suggestions(id: string): Promise<Suggestion[]>; // Nano proposals not yet redacted (contract change 002), offsets into rawText
  // accept: registers the value, re-redacts and re-mints sanitizedText, adds a detection; dismiss: never offered again.
  reviewSuggestion(id: string, start: number, action: 'accept' | 'dismiss'): Promise<void>;
  clearInjectionFlag(id: string): Promise<void>;
  // Contract change 010. Optional only until the mock has them.
  privacyReview?(id: string): Promise<PrivacyReview>;
  answerPrivacy?(id: string, answers: { text: string; hide: boolean }[]): Promise<void>; // unlisted values stay unanswered
  remove(id: string): Promise<void>; // deletes the memory and its chunks; registry entries stay so placeholders remain stable
  subscribe(listener: () => void): Unsubscribe; // fires after any change, including background jobs
  // Contract changes 006 and 008: rewrites every memory's tags and summary, and a title only where it was cut from the
  // text's first line; resolves with how many memories were rewritten.
  // Optional only until the mock has it.
  regenerateSummaries?(): Promise<number>;
}

// ---- AskService --------------------------------------------------------------------------------

// 'unavailable': this device cannot run Nano. 'needs_download': enableLocal() must be called from a user gesture.
export type LocalStatus = 'unavailable' | 'needs_download' | 'downloading' | 'ready';

export interface Citation {
  memoryId: string;
  chunkIndex: number;
  text: string; // raw chunk, shown locally only
  score: number;
}

export interface AskAnswer {
  answer: string;
  citations: Citation[];
  inference: InferenceResult; // the Trace panel reads this
}

// One earlier exchange of this chat, on-device or cloud (contract change 004). Real values, local only: it leaves only through the gate.
export interface AskExchange {
  question: string;
  answer: string;
  citationIds: string[]; // memory ids of the notes behind the answer, deduplicated
  source: 'ON_DEVICE' | 'IN_CLOUD'; // IN_CLOUD answers are stored restored (placeholders back to real values)
}

// Saved chats (contract change 005). Stored in IndexedDB with real values; never synced or sent, except what the gate sends.
export interface ChatTurn extends AskExchange {
  at: number; // when the question was first answered; "Improve with cloud" keeps it
  flagged?: boolean; // built on an acknowledged flagged memory: shown, never carried to the model (D12)
}

export interface Chat {
  id: string;
  title: string; // the first question, trimmed; no model call
  createdAt: number;
  updatedAt: number;
  turns: ChatTurn[]; // oldest first, every answered ask
}

export type ChatSummary = Omit<Chat, 'turns'> & { turnCount: number };

// Contract change 007: the chat limits in force. Remote Config can change them after startup.
export interface ChatLimits {
  maxChatTurns: number; // turns one chat can hold
  historyTurns: number; // earlier grounded exchanges the model sees
}

export interface AskService {
  localStatus(): Promise<LocalStatus>; // also drives the persistent "Rules only" badge
  enableLocal(onProgress?: (fraction: number) => void): Promise<LocalStatus>; // fraction 0 to 1; user gesture only
  retrieve(question: string): Promise<Citation[]>; // flagged memories excluded
  askLocal(question: string): Promise<AskAnswer>; // ONLY_ON_DEVICE; rejects unless localStatus() is 'ready'
  newConversation(): void; // "New chat": the next answered ask creates a new saved chat, so empty chats never exist
  // The five below and history() are optional only until the mock has them (004, 005).
  history?(): AskExchange[]; // the active chat's last limits().historyTurns grounded exchanges, oldest first, a copy
  listChats?(): Promise<ChatSummary[]>; // most recently updated first
  openChat?(id: string): Promise<Chat>; // makes it the active chat; rejects if it does not exist
  deleteChat?(id: string): Promise<void>; // only the chat, never memories or egress logs; the active one starts a new chat
  activeChatId?(): string | null; // null for a new chat with no answer yet, and after a reload
  turnsLeft?(): number; // at 0, a new ask rejects with an Error named 'ChatFullError' (askLocal, egress.prepare, egress.approve)
  limits?(): ChatLimits; // 007; optional only until the mock has it. Absent means 10 and 3.
  // The cloud answer goes through EgressService, never from here (D17).
}

// ---- EgressService (the gate) ------------------------------------------------------------------

export interface EgressRequest {
  purpose: 'cloud_ask' | 'synthesis';
  prompt: string; // raw question or instruction; the service sanitizes it
  memoryIds: string[]; // their sanitized copies are added; empty for a question-only cloud ask
  acknowledgedFlagged?: string[];
}

// Contract change 002: a soft-tier Nano finding in the outbound payload. Offsets index into `payload`. redacted=false: the
// text is still in the payload, the user may redact it. redacted=true: pre-redacted (account ids); the span is the
// placeholder and `original` is the text to put back if the user dismisses it. Local UI only, never sent.
export interface EgressSuggestion extends Finding {
  redacted: boolean;
  original: string;
}

export interface EgressPreview {
  draftId: string;
  payload: SanitizedText; // exact outbound text, from the last clean mint
  redactedCount: number;
  categoryCounts: Record<string, number>;
  rulesOnlyMemoryIds: string[]; // shown as warnings in the drawer
  unresolved: Finding[]; // re-scan hits in the last edited text; approve is refused while non-empty
  suggestions?: EgressSuggestion[]; // contract change 002; never blocks approve
}

export type EgressPrepared = { status: 'ready'; preview: EgressPreview } | FlaggedBlock;

export interface EgressResult {
  log: EgressLog; // written before the call is made
  result: InferenceResult;
  answer: RehydratedText;
}

export interface EgressService {
  prepare(req: EgressRequest): Promise<EgressPrepared>; // sanitize, combine, final rules pass; warms App Check (G2)
  // Re-scans the edited text. Clean: payload is re-minted from it. Findings: payload stays, unresolved is set.
  edit(draftId: string, text: string): Promise<EgressPreview>;
  approve(draftId: string): Promise<EgressResult>; // rejects while unresolved is non-empty, offline, or on cloud error
  cancel(draftId: string): void;
}

// ---- SynthesizeService (and Safe Copy) ---------------------------------------------------------

export type SafeCopyResult = { status: 'ready'; text: SanitizedText; log: EgressLog } | FlaggedBlock;

export interface SynthesizeService {
  // Same as EgressService.prepare with purpose 'synthesis' and the synthesis system instruction applied.
  prepare(memoryIds: string[], instruction: string, acknowledgedFlagged?: string[]): Promise<EgressPrepared>;
  safeCopy(memoryIds: string[], acknowledgedFlagged?: string[]): Promise<SafeCopyResult>; // logs purpose 'safe_copy'
}

// ---- InboxService ------------------------------------------------------------------------------

export interface InboxStatus {
  installed: boolean; // false hides the inbox
  pending: number;
}

// Contract change 012: an extension capture that is not saved until the user decides.
export interface PendingDecision {
  id: string; // the outbox item id; it becomes the memory id
  title: string; // raw page title, shown locally only
  text: string; // raw capture, shown locally only
  siteUrl: string;
  capturedAt: number;
  findings: PrivacyChoice[]; // may be empty when only `flagged` holds it back
  hiddenAutomatically: number;
  flagged: boolean; // possible prompt injection: saving keeps the flag, so it stays out of Ask until reviewed
}

export interface InboxService {
  // Contract change 012. Optional only until the mock has them.
  pendingDecisions?(): Promise<PendingDecision[]>; // oldest first; the count is its length
  resolve?(id: string, choices: { text: string; hide: boolean }[]): Promise<MemoryItem>; // saves; unlisted findings are hidden
  discard?(id: string): Promise<void>; // drops the capture for good
  subscribe?(listener: () => void): Unsubscribe; // fires when the pending list changes, in any tab
  status(): Promise<InboxStatus>;
  sync(): Promise<MemoryItem[]>; // drain, ingest through the Shield, ack after commit; returns the new memories
  list(): Promise<MemoryItem[]>; // memories whose provenance.channel is 'extension'
}

// ---- GraphService (Constellation) --------------------------------------------------------------

export interface GraphNode {
  id: string;
  label: string; // sanitized title
  type: MemoryType;
  channel: Provenance['channel'];
  protection: MemoryItem['protection'];
}
export interface GraphLink {
  source: string;
  target: string;
}
export interface Graph {
  nodes: GraphNode[];
  links: GraphLink[]; // each node linked to its 3 nearest neighbours by mean chunk vector
}

export interface GraphService {
  build(): Promise<Graph>;
}

// ---- What services/index.ts switches between mock and real ------------------------------------

// Contract change 009: navigator.onLine, plus a short offline window after a cloud call fails at the network level.
export interface NetworkStatus {
  isOffline(): boolean;
  subscribe(listener: () => void): Unsubscribe; // fires when the state changes
}

export interface Services {
  memory: MemoryService;
  ask: AskService;
  egress: EgressService;
  synthesize: SynthesizeService;
  inbox: InboxService;
  graph: GraphService;
  network?: NetworkStatus; // 009; optional only until the mock has it. Absent means navigator.onLine.
}
