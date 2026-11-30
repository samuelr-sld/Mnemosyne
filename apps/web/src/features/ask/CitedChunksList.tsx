import { useState } from 'react';
import type { Citation, MemoryItem } from '@hybrid/contracts';
import type { AppRoute } from '../../app/router';
import {
  Button,
  Details,
  formatSourceTypeLabel,
  SourceCard,
  staggerStyle,
} from '../../components/ui';
import { setMoveOrigin } from '../constellation/sharedMove';
import {
  enrichCitations,
  formatSourceDetailMeta,
  getCitedNoteTitle,
  needsSourcePassageExpand,
  truncateChunkText,
} from './askHelpers';

export interface CitedChunksListProps {
  citations: readonly Citation[];
  /** A reopened chat stores only the cited memory ids. */
  restoredMemoryIds?: readonly string[];
  memoryById: ReadonlyMap<string, MemoryItem>;
  memoriesLoaded: boolean;
  onNavigate?: (route: AppRoute) => void;
  onOpenMemory?: (memoryId: string) => void;
}

// The same gold edge marks the cited note's node in Brain.
const CITED_EDGE = 'border-l-2 !border-l-[var(--color-border-accent)]';

/** "From second brain": one card per cited note. The whole card is the deep link into Brain. */
export function CitedChunksList({
  citations,
  restoredMemoryIds = [],
  memoryById,
  memoriesLoaded,
  onNavigate,
  onOpenMemory,
}: CitedChunksListProps) {
  const [showFull, setShowFull] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [expandedPassages, setExpandedPassages] = useState<Record<string, boolean>>({});
  const enriched = enrichCitations(citations, memoryById);
  const citedIdSet = new Set(citations.map((c) => c.memoryId));
  const restoredOnlyIds = [...new Set(restoredMemoryIds)].filter((id) => !citedIdSet.has(id));
  const memoryIds = [...new Set([...citations.map((c) => c.memoryId), ...restoredMemoryIds])];

  if (memoryIds.length === 0) {
    return (
      <div className="space-y-2 text-xs text-[var(--color-text-muted)]">
        <p>No saved note matched this question. Flagged notes are left out until you review them.</p>
        {onNavigate && (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => onNavigate('capture')}>
              Open Capture
            </Button>
            <Button variant="secondary" size="sm" onClick={() => onNavigate('vault')}>
              Open Brain list
            </Button>
          </div>
        )}
      </div>
    );
  }

  function card(memoryId: string, primary: boolean) {
    const memory = memoryById.get(memoryId);
    const passage = enriched.find((item) => item.citation.memoryId === memoryId);
    if (!memory) {
      return (
        <SourceCard
          title={memoriesLoaded ? 'Deleted note' : 'Loading note...'}
          snippet={passage?.previewText ?? ''}
          sourceLabel={memoriesLoaded ? 'No longer saved' : ''}
        />
      );
    }
    const snippet = passage
      ? primary && showFull
        ? passage.citation.text
        : passage.previewText
      : truncateChunkText(memory.summary || memory.sanitizedText).previewText;
    return (
      <SourceCard
        title={memory.title}
        snippet={snippet}
        sourceLabel={memory.provenance.siteUrl || 'Saved on this device'}
        sourceType={memory.type}
        protection={memory.protection === 'rules_only' ? 'rules_only' : undefined}
        flagged={memory.injectionFlag}
        onClick={onOpenMemory ? () => onOpenMemory(memoryId) : undefined}
        className={CITED_EDGE + (primary && showFull ? ' [&_p:nth-of-type(2)]:line-clamp-none' : '')}
      />
    );
  }

  const [firstId, ...restIds] = memoryIds;
  const firstPassage = enriched.find((item) => item.citation.memoryId === firstId);

  function renderTitleHeader(memoryId: string) {
    const mem = memoryById.get(memoryId);
    const title = getCitedNoteTitle(mem, memoriesLoaded);
    const meta = mem
      ? formatSourceDetailMeta(formatSourceTypeLabel(mem.type), mem.protection)
      : memoriesLoaded
        ? 'No longer saved'
        : '';

    return (
      <div
        className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5"
        onClickCapture={(e) => setMoveOrigin(e.currentTarget)}
      >
        {mem && onOpenMemory ? (
          <button
            type="button"
            onClick={() => onOpenMemory(memoryId)}
            className="focus-ring cursor-pointer rounded-[var(--radius-sm)] text-left text-xs font-medium text-[var(--color-text)] underline-offset-2 hover:text-[var(--color-primary-strong)] hover:underline"
          >
            {title}
          </button>
        ) : (
          <span className="text-xs font-medium text-[var(--color-text)]">{title}</span>
        )}
        {meta && <span className="text-[11px] text-[var(--color-text-muted)]">{meta}</span>}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div onClickCapture={(e) => setMoveOrigin(e.currentTarget)}>{card(firstId, true)}</div>
      {firstPassage?.isTruncated && memoryById.has(firstId) && (
        <Button variant="ghost" size="sm" aria-expanded={showFull} onClick={() => setShowFull((v) => !v)}>
          {showFull ? 'Show less' : 'Show full passage'}
        </Button>
      )}
      {restIds.length > 0 && (
        <>
          <Button variant="ghost" size="sm" aria-expanded={showAll} onClick={() => setShowAll((v) => !v)}>
            {showAll ? 'Hide other sources' : 'Show ' + restIds.length + ' more source' + (restIds.length === 1 ? '' : 's')}
          </Button>
          {showAll &&
            restIds.map((id, index) => (
              <div
                key={id}
                className="stagger-row"
                style={staggerStyle(index)}
                onClickCapture={(e) => setMoveOrigin(e.currentTarget)}
              >
                {card(id, false)}
              </div>
            ))}
        </>
      )}
      <Details summary="Source details">
        <ul className="stagger-details space-y-3">
          {enriched.map((item, index) => {
            const key = item.citation.memoryId + ':' + item.citation.chunkIndex + ':' + index;
            const isExpanded = Boolean(expandedPassages[key]);
            const canExpand = needsSourcePassageExpand(item.citation.text);

            return (
              <li key={key} className="space-y-1">
                {renderTitleHeader(item.citation.memoryId)}
                <p
                  className={[
                    'whitespace-pre-wrap text-xs leading-relaxed text-[var(--color-text-muted)]',
                    isExpanded ? '' : 'line-clamp-4',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                >
                  {item.citation.text}
                </p>
                {canExpand && (
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() =>
                      setExpandedPassages((prev) => ({ ...prev, [key]: !prev[key] }))
                    }
                    className="focus-ring cursor-pointer rounded-[var(--radius-sm)] text-[11px] font-medium text-[var(--color-primary-strong)] underline-offset-2 hover:underline"
                  >
                    {isExpanded ? 'Show less' : 'Show more'}
                  </button>
                )}
              </li>
            );
          })}
          {restoredOnlyIds.map((id) => (
            <li key={id}>{renderTitleHeader(id)}</li>
          ))}
        </ul>
        <p className="mt-2">Passages are your original text, shown on this device only.</p>
      </Details>
    </div>
  );
}
