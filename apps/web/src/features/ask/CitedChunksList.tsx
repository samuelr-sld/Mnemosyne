import { useState } from 'react';
import type { Citation, MemoryItem } from '@hybrid/contracts';
import type { AppRoute } from '../../app/router';
import { enrichCitations } from './askHelpers';

export interface CitedChunksListProps {
  citations: readonly Citation[];
  memoryById: ReadonlyMap<string, MemoryItem>;
  answeredFromChat?: boolean;
  onNavigate?: (route: AppRoute) => void;
  onInspectMemory?: (memoryId: string) => void;
}

export function CitedChunksList({
  citations,
  memoryById,
  answeredFromChat = false,
  onNavigate,
  onInspectMemory,
}: CitedChunksListProps) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const enriched = enrichCitations(citations, memoryById);

  function toggleExpanded(key: string) {
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  if (citations.length === 0 && answeredFromChat) {
    return (
      <div className="mt-3 rounded border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs text-slate-300">
        Answered from this chat (no notes cited)
      </div>
    );
  }

  return (
    <div className="mt-4 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
          Cited Chunks ({citations.length})
        </h4>
        <span className="rounded-full border border-slate-700 bg-slate-800/80 px-2 py-0.5 text-[11px] text-slate-300">
          Local raw chunks (on-device only)
        </span>
      </div>

      {citations.length === 0 ? (
        <div className="space-y-2 rounded border border-slate-800 bg-slate-950 p-3 text-xs text-slate-300">
          <p>
            No local chunks matched above the retrieval threshold. Flagged memories (
            <span className="font-mono text-rose-300">injectionFlag</span>) are excluded from Ask
            retrieval until cleared in the Vault.
          </p>
          {onNavigate && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onNavigate('capture')}
                className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-700"
              >
                Open Capture
              </button>
              <button
                type="button"
                onClick={() => onNavigate('vault')}
                className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-700"
              >
                Open Vault
              </button>
            </div>
          )}
        </div>
      ) : (
        <ul className="space-y-2">
          {enriched.map((item, index) => {
            const key = item.citation.memoryId + ':' + item.citation.chunkIndex + ':' + index;
            const isExpanded = Boolean(expanded[key]);
            const displayedText = isExpanded ? item.citation.text : item.previewText;

            return (
              <li
                key={key}
                className="rounded border border-slate-800 bg-slate-950 p-3 text-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] font-semibold text-sky-300">
                        [{index + 1}]
                      </span>
                      <span className="font-semibold text-slate-100">{item.title}</span>
                      <span className="font-mono text-[11px] text-slate-400">
                        {item.citation.memoryId} ({item.chunkLabel})
                      </span>
                    </div>

                    {item.memory && (
                      <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-slate-400">
                        <span>{item.memory.type}</span>
                        <span>|</span>
                        <span>{item.memory.provenance.channel}</span>
                        <span
                          className={
                            item.memory.protection === 'full'
                              ? 'rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-300'
                              : 'rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-300'
                          }
                        >
                          {item.memory.protection}
                        </span>
                      </div>
                    )}
                  </div>

                  <span className="shrink-0 rounded-full border border-slate-700 bg-slate-800 px-2.5 py-0.5 font-mono text-[11px] text-slate-200">
                    score {item.scoreLabel}
                  </span>
                </div>

                <pre className="mt-2 whitespace-pre-wrap rounded border border-slate-800/80 bg-slate-900/60 p-2.5 font-mono text-xs text-slate-200">
                  {displayedText}
                </pre>

                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="min-w-0 flex-1 truncate font-mono text-slate-400">
                    {item.memory?.provenance.siteUrl
                      ? 'source: ' + item.memory.provenance.siteUrl
                      : ''}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {item.isTruncated && (
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        onClick={() => toggleExpanded(key)}
                        className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] text-slate-200 hover:bg-slate-700"
                      >
                        {isExpanded ? 'Collapse chunk' : 'Show full chunk'}
                      </button>
                    )}
                    {(onInspectMemory || onNavigate) && (
                      <button
                        type="button"
                        onClick={() =>
                          onInspectMemory
                            ? onInspectMemory(item.citation.memoryId)
                            : onNavigate?.('vault')
                        }
                        className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] text-sky-300 hover:bg-slate-800"
                      >
                        Inspect in Vault
                      </button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
