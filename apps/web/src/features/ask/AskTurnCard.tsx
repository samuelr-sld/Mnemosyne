import { useState } from 'react';
import type { AskAnswer, Citation, EgressResult, MemoryItem } from '@hybrid/contracts';
import type { AppRoute } from '../../app/router';
import { EgressResultView } from '../../components/EgressGatePreview';
import { SafeMarkdown } from '../../components/SafeMarkdown';
import { Button, Chip } from '../../components/ui';
import { formatRanLine, type AskFallbackReason } from '../trace/traceHelpers';
import { TracePanel } from '../trace/TracePanel';
import type { ImproveWithCloudState } from './askHelpers';
import { CitedChunksList } from './CitedChunksList';

export interface AskTurn {
  id: string;
  turnNumber: number;
  question: string;
  askedAt: number | null;
  localAnswer: AskAnswer | null;
  /** Set when the question was meant for the cloud and was answered on the device. Not saved with the chat. */
  fallback?: AskFallbackReason;
  restoredAnswerText: string | null;
  restoredCitationIds: string[];
  restoredSource: 'ON_DEVICE' | 'IN_CLOUD' | null;
  restoredFlagged?: boolean;
  hasFlaggedMemory?: boolean;
  answeredFromChat?: boolean;
  cloudCitations: Citation[];
  cloudResult: EgressResult | null;
}

export function QuestionBubble({ question }: { question: string }) {
  return (
    <p className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap break-words rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-2.5 text-sm text-[var(--color-text)]">
      {question}
    </p>
  );
}

interface AskTurnCardProps {
  turn: AskTurn;
  memoryById: ReadonlyMap<string, MemoryItem>;
  memoriesLoaded: boolean;
  isOffline: boolean;
  improveState: ImproveWithCloudState;
  onImprove: () => void;
  onNavigate: (route: AppRoute) => void;
  onOpenMemory?: (memoryId: string) => void;
}

export function AskTurnCard({
  turn,
  memoryById,
  memoriesLoaded,
  isOffline,
  improveState,
  onImprove,
  onNavigate,
  onOpenMemory,
}: AskTurnCardProps) {
  // Only a turn that has just arrived animates; reopened chats do not.
  const [isFresh] = useState(() => turn.askedAt !== null && Date.now() - turn.askedAt < 1000);
  const citations = turn.localAnswer?.citations ?? turn.cloudCitations;
  const citedCount = citations.length || turn.restoredCitationIds.length;
  const hasRestoredAnswer = !turn.localAnswer && turn.restoredAnswerText !== null;
  const reasonId = 'ask-improve-offline-' + turn.id;
  const traceId = 'ask-trace-' + turn.id;
  const [showTrace, setShowTrace] = useState(false);
  // A reopened chat has no trace to show: only where it ran is saved.
  const hasTrace = Boolean(turn.localAnswer || turn.cloudResult);
  const ranLine = turn.cloudResult
    ? formatRanLine(turn.cloudResult.result)
    : formatRanLine(turn.localAnswer?.inference ?? null, turn.restoredSource, turn.fallback ?? null);

  return (
    <article aria-label={'Ask turn ' + turn.turnNumber} className="space-y-3 tabular-nums">
      <QuestionBubble question={turn.question} />

      <div className="max-w-[92%] space-y-2">
        <div className="state-overlap">
          {isFresh && (
            <p
              aria-hidden="true"
              className="animate-crossfade-exit pointer-events-none self-start text-sm text-[var(--color-text-muted)]"
            >
              Answering...
            </p>
          )}
          <div className={'space-y-3' + (isFresh ? ' animate-clip-reveal' : '')}>
            {turn.restoredFlagged && <Chip tone="danger">Used a flagged note</Chip>}

            {turn.localAnswer && (
              <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-[var(--color-text)]">
                {turn.localAnswer.answer}
              </p>
            )}
            {hasRestoredAnswer && (
              <SafeMarkdown
                text={turn.restoredAnswerText!}
                className="space-y-2 text-sm leading-relaxed text-[var(--color-text)]"
              />
            )}
            {turn.cloudResult && (
              <EgressResultView result={turn.cloudResult} isOffline={isOffline} showTrace={false} />
            )}

            {citedCount > 0 || !turn.answeredFromChat ? (
              (citedCount > 0 || turn.localAnswer) && (
                <CitedChunksList
                  citations={citations}
                  restoredMemoryIds={citations.length === 0 ? turn.restoredCitationIds : []}
                  memoryById={memoryById}
                  memoriesLoaded={memoriesLoaded}
                  onNavigate={onNavigate}
                  onOpenMemory={onOpenMemory}
                />
              )
            ) : (
              <p className="text-xs text-[var(--color-text-muted)]">
                No notes cited
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-x-3 text-xs text-[var(--color-text-muted)]">
            <p>{ranLine}</p>
            {hasTrace && (
              <button
                type="button"
                aria-expanded={showTrace}
                aria-controls={showTrace ? traceId : undefined}
                onClick={() => setShowTrace((open) => !open)}
                className="focus-ring min-h-[24px] cursor-pointer rounded-[var(--radius-sm)] underline underline-offset-2 hover:text-[var(--color-text)]"
              >
                {showTrace ? 'Hide trace' : 'Show trace'}
              </button>
            )}
          </div>
          <Button
            variant="secondary"
            size="sm"
            disabled={improveState.disabled}
            title={improveState.reason ?? undefined}
            aria-describedby={improveState.reason ? reasonId : undefined}
            onClick={onImprove}
          >
            {turn.cloudResult
              ? 'Re-run with cloud'
              : turn.localAnswer || (hasRestoredAnswer && turn.restoredSource !== 'IN_CLOUD')
                ? 'Improve with cloud'
                : 'Ask cloud again'}
          </Button>
        </div>
        {improveState.reason && (
          <p id={reasonId} className="text-right text-xs text-[var(--color-warning)]">
            {improveState.reason}
          </p>
        )}

        {showTrace && hasTrace && (
          <div id={traceId} className="animate-clip-reveal space-y-2">
            {turn.cloudResult ? (
              <>
                <TracePanel
                  title={turn.localAnswer || hasRestoredAnswer ? 'Trace: on device, then cloud' : 'Cloud Ask trace'}
                  inference={turn.cloudResult.result}
                  previousInference={turn.localAnswer?.inference ?? null}
                  citationCount={citedCount}
                  redactedCount={turn.cloudResult.log.redactedCount}
                  isOffline={isOffline}
                />
                <section aria-label="Exact outbound payload" className="space-y-1.5">
                  <h4 className="text-xs font-medium text-[var(--color-text)]">Exactly what was sent</h4>
                  <pre
                    tabIndex={0}
                    className="focus-ring max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-bg)] p-3 font-mono text-xs text-[var(--color-text)]"
                  >
                    {turn.cloudResult.log.payload}
                  </pre>
                </section>
              </>
            ) : (
              turn.localAnswer && (
                <TracePanel
                  title="On-device trace"
                  inference={turn.localAnswer.inference}
                  citationCount={turn.localAnswer.citations.length}
                  isOffline={isOffline}
                />
              )
            )}
          </div>
        )}
      </div>
    </article>
  );
}
