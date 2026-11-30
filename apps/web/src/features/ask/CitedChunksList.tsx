import { useState } from 'react';
import type { Citation, MemoryItem } from '@hybrid/contracts';
import type { AppRoute } from '../../app/router';
import { Button, Details, SourceCard, staggerStyle } from '../../components/ui';
import { setMoveOrigin } from '../constellation/sharedMove';
import { enrichCitations, truncateChunkText } from './askHelpers';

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
  const enriched = enrichCitations(citations, memoryById);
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
        <ul className="stagger-details space-y-2">
          {enriched.map((item, index) => (
            <li key={item.citation.memoryId + ':' + item.citation.chunkIndex + ':' + index}>
              <p className="break-all font-mono">
                [{index + 1}] {item.citation.memoryId} | {item.chunkLabel} | score {item.scoreLabel}
                {item.memory ? ' | ' + item.memory.provenance.channel + ' | ' + item.memory.protection : ''}
              </p>
              <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap font-mono text-[var(--color-text)]">
                {item.citation.text}
              </pre>
            </li>
          ))}
          {restoredMemoryIds.map((id) => (
            <li key={id} className="break-all font-mono">
              {id}
            </li>
          ))}
        </ul>
        <p className="mt-2">Passages are your original text, shown on this device only.</p>
      </Details>
    </div>
  );
}
