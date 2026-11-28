import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  ForceGraphMethods,
  LinkObject,
  NodeObject,
} from 'react-force-graph-2d';
import type { Graph } from '@hybrid/contracts';
import type { AppRoute } from '../../app/router';
import { useServices } from '../../app/services';
import {
  classifyConstellationNode,
  cloneGraphForForce,
  computeConstellationFitView,
  computeLabelFontSize,
  CONSTELLATION_FIT_MIN_ZOOM,
  CONSTELLATION_FIT_PADDING_PX,
  CONSTELLATION_GROUP_ORDER,
  CONSTELLATION_GROUP_STYLE,
  getNodeNeighbors,
  summarizeGraph,
  truncateNodeLabel,
} from './constellationHelpers';

const ForceGraph2D = lazy(() => import('react-force-graph-2d'));

const CANVAS_HEIGHT = 460;

type ForceNode = NodeObject;
type ForceLink = LinkObject;

export interface ConstellationViewProps {
  refreshKey: number;
  highlightedMemoryIds?: readonly string[];
  onInspectMemory?: (memoryId: string) => void;
  onNavigate?: (route: AppRoute) => void;
}

function linkEndpointId(
  endpoint: string | number | ForceNode | undefined
): string {
  if (endpoint !== null && typeof endpoint === 'object') {
    return String(endpoint.id ?? '');
  }
  return endpoint !== undefined ? String(endpoint) : '';
}

export function ConstellationView({
  refreshKey,
  highlightedMemoryIds = [],
  onInspectMemory,
  onNavigate,
}: ConstellationViewProps) {
  const { graph, memory } = useServices();
  const [data, setData] = useState<Graph | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [canvasWidth, setCanvasWidth] = useState(640);

  const mountedRef = useRef(true);
  const buildSeqRef = useRef(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const fgRef = useRef<ForceGraphMethods<ForceNode, ForceLink> | undefined>(undefined);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadGraph = useCallback(async () => {
    const seq = ++buildSeqRef.current;
    setErrorMessage(null);
    try {
      const built = await graph.build();
      if (!mountedRef.current || seq !== buildSeqRef.current) {
        return;
      }
      setData(built);
    } catch (err) {
      if (!mountedRef.current || seq !== buildSeqRef.current) {
        return;
      }
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to build Memory Constellation.'
      );
    } finally {
      if (mountedRef.current && seq === buildSeqRef.current) {
        setIsLoading(false);
      }
    }
  }, [graph]);

  useEffect(() => {
    setIsLoading(true);
    void loadGraph();
    const onFocus = () => {
      void loadGraph();
    };
    window.addEventListener('focus', onFocus);
    const unsubscribe = memory.subscribe(() => {
      void loadGraph();
    });
    return () => {
      window.removeEventListener('focus', onFocus);
      unsubscribe();
    };
  }, [loadGraph, memory, refreshKey]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') {
      return;
    }
    const updateSize = () => {
      const width = Math.floor(el.getBoundingClientRect().width);
      if (width > 0) {
        setCanvasWidth(width);
      }
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [data]);

  const summary = useMemo(
    () =>
      data
        ? summarizeGraph(data, highlightedMemoryIds)
        : {
            nodeCount: 0,
            linkCount: 0,
            isolatedCount: 0,
            rulesOnlyCount: 0,
            highlightedCount: 0,
            activeHighlightedIds: [],
          },
    [data, highlightedMemoryIds]
  );

  const activeHighlightedSet = useMemo(
    () => new Set(summary.activeHighlightedIds),
    [summary.activeHighlightedIds]
  );

  const nodeById = useMemo(
    () => new Map(data ? data.nodes.map((n) => [n.id, n]) : []),
    [data]
  );

  const forceData = useMemo(
    () => (data ? cloneGraphForForce(data) : { nodes: [], links: [] }),
    [data]
  );

  const effectiveSelectedId = useMemo(() => {
    if (!data || data.nodes.length === 0) {
      return null;
    }
    if (selectedNodeId && data.nodes.some((n) => n.id === selectedNodeId)) {
      return selectedNodeId;
    }
    if (summary.activeHighlightedIds.length > 0) {
      return summary.activeHighlightedIds[0];
    }
    return data.nodes[0].id;
  }, [data, selectedNodeId, summary.activeHighlightedIds]);

  const selectedNode = useMemo(
    () => data?.nodes.find((n) => n.id === effectiveSelectedId) ?? null,
    [data, effectiveSelectedId]
  );

  const selectedNeighbors = useMemo(
    () => (data && selectedNode ? getNodeNeighbors(data, selectedNode.id) : []),
    [data, selectedNode]
  );

  const drawNode = useCallback(
    (node: ForceNode, ctx: CanvasRenderingContext2D, globalScale: number) => {
      const id = String(node.id ?? '');
      const meta = nodeById.get(id);
      if (!meta) {
        return;
      }
      const x = node.x ?? 0;
      const y = node.y ?? 0;
      const group = classifyConstellationNode(meta);
      const style = CONSTELLATION_GROUP_STYLE[group];
      const isHighlighted = activeHighlightedSet.has(id);
      const isSelected = id === effectiveSelectedId;
      const isHovered = id === hoveredNodeId;
      const radius = isHighlighted ? 7.5 : isSelected || isHovered ? 6.5 : 5.5;

      ctx.save();

      if (isHighlighted) {
        ctx.beginPath();
        ctx.arc(x, y, radius + 4.5, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(250, 204, 21, 0.24)';
        ctx.fill();
        ctx.lineWidth = 1.75 / Math.max(globalScale, 0.5);
        ctx.strokeStyle = '#facc15';
        ctx.stroke();
      }

      if (isSelected) {
        ctx.beginPath();
        ctx.arc(x, y, radius + 2.5, 0, Math.PI * 2);
        ctx.lineWidth = 1.5 / Math.max(globalScale, 0.5);
        ctx.strokeStyle = '#e0f2fe';
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fillStyle = style.fill;
      ctx.fill();

      const safeScale = Number.isFinite(globalScale) && globalScale > 0 ? globalScale : 1;

      ctx.lineWidth = (meta.protection === 'rules_only' ? 1.8 : 1.1) / Math.max(safeScale, 0.5);
      if (meta.protection === 'rules_only') {
        ctx.setLineDash([3 / safeScale, 3 / safeScale]);
        ctx.strokeStyle = '#fbbf24';
      } else {
        ctx.setLineDash([]);
        ctx.strokeStyle = style.stroke;
      }
      ctx.stroke();
      ctx.setLineDash([]);

      const fontSize = computeLabelFontSize(safeScale);
      ctx.font =
        (isHighlighted || isSelected ? '600 ' : '500 ') +
        fontSize +
        'px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      const label = truncateNodeLabel(meta.label);
      ctx.fillStyle = isHighlighted ? '#fef08a' : isSelected ? '#f8fafc' : '#cbd5e1';
      ctx.fillText(label, x, y + radius + 4 / safeScale);

      ctx.restore();
    },
    [activeHighlightedSet, effectiveSelectedId, hoveredNodeId, nodeById]
  );

  const paintPointerArea = useCallback(
    (node: ForceNode, color: string, ctx: CanvasRenderingContext2D) => {
      const x = node.x ?? 0;
      const y = node.y ?? 0;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, 11, 0, Math.PI * 2);
      ctx.fill();
    },
    []
  );

  const linkColor = useCallback(
    (link: ForceLink) => {
      const src = linkEndpointId(link.source);
      const tgt = linkEndpointId(link.target);
      const touchesHighlight =
        activeHighlightedSet.has(src) || activeHighlightedSet.has(tgt);
      const touchesSelected =
        effectiveSelectedId !== null &&
        (src === effectiveSelectedId || tgt === effectiveSelectedId);
      if (touchesHighlight) {
        return 'rgba(250, 204, 21, 0.8)';
      }
      if (touchesSelected) {
        return 'rgba(56, 189, 248, 0.75)';
      }
      if (activeHighlightedSet.size > 0) {
        return 'rgba(100, 116, 139, 0.25)';
      }
      return 'rgba(148, 163, 184, 0.45)';
    },
    [activeHighlightedSet, effectiveSelectedId]
  );

  const linkWidth = useCallback(
    (link: ForceLink) => {
      const src = linkEndpointId(link.source);
      const tgt = linkEndpointId(link.target);
      if (activeHighlightedSet.has(src) || activeHighlightedSet.has(tgt)) {
        return 2.2;
      }
      if (
        effectiveSelectedId !== null &&
        (src === effectiveSelectedId || tgt === effectiveSelectedId)
      ) {
        return 1.8;
      }
      return 1;
    },
    [activeHighlightedSet, effectiveSelectedId]
  );

  const fitConstellationView = useCallback(
    (durationMs: number) => {
      const fg = fgRef.current;
      if (!fg) {
        return;
      }
      const bbox = fg.getGraphBbox();
      const fit = computeConstellationFitView(bbox, canvasWidth, CANVAS_HEIGHT);
      if (fit) {
        fg.centerAt(fit.centerX, fit.centerY, durationMs);
        fg.zoom(fit.zoom, durationMs);
        return;
      }
      fg.zoomToFit(durationMs, CONSTELLATION_FIT_PADDING_PX);
    },
    [canvasWidth]
  );

  function handleFitView() {
    fitConstellationView(300);
  }

  return (
    <div className="space-y-6">
      <section className="space-y-4 rounded-lg border border-slate-800 bg-slate-900/70 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-100">Memory Constellation</h2>
            <p className="mt-1 text-xs text-slate-400">
              Each memory links to its 3 nearest neighbors by mean chunk embedding. Labels show
              sanitized titles only.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded bg-slate-800 px-2.5 py-1 font-mono text-slate-300">
              {summary.nodeCount} nodes | {summary.linkCount} links
            </span>
            {summary.highlightedCount > 0 ? (
              <span className="rounded-full border border-amber-400/50 bg-amber-400/15 px-2.5 py-1 font-medium text-amber-200">
                Cited in last Ask: {summary.highlightedCount}
              </span>
            ) : (
              summary.nodeCount > 0 &&
              onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('ask')}
                  className="rounded-full border border-slate-700 bg-slate-800 px-2.5 py-1 text-slate-300 hover:bg-slate-700"
                >
                  Ask a question to highlight cited nodes
                </button>
              )
            )}
            <button
              type="button"
              onClick={() => void loadGraph()}
              className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 font-medium text-slate-200 hover:bg-slate-700"
            >
              Refresh
            </button>
            {data && data.nodes.length > 0 && (
              <button
                type="button"
                onClick={handleFitView}
                className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 font-medium text-slate-200 hover:bg-slate-700"
              >
                Fit view
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 rounded border border-slate-800 bg-slate-950/70 px-3 py-2 text-[11px] text-slate-300">
          {CONSTELLATION_GROUP_ORDER.map((group) => {
            const style = CONSTELLATION_GROUP_STYLE[group];
            return (
              <span key={group} className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: style.fill }}
                />
                {style.label}
              </span>
            );
          })}
          <span className="inline-flex items-center gap-1.5 text-amber-200">
            <span
              aria-hidden="true"
              className="h-3 w-3 rounded-full border-2 border-dashed border-amber-400"
            />
            rules_only outline
          </span>
          <span className="inline-flex items-center gap-1.5 text-yellow-200">
            <span
              aria-hidden="true"
              className="h-3 w-3 rounded-full border-2 border-yellow-400 bg-yellow-400/20"
            />
            Cited in last Ask
          </span>
        </div>
      </section>

      {errorMessage && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-500/40 bg-rose-950/30 p-4 text-xs text-rose-200"
        >
          <span>{errorMessage}</span>
          <button
            type="button"
            onClick={() => void loadGraph()}
            className="rounded border border-rose-400/50 bg-rose-900/40 px-3 py-1 font-medium text-rose-100 hover:bg-rose-800/50"
          >
            Retry
          </button>
        </div>
      )}

      {isLoading && !data ? (
        <div
          role="status"
          className="rounded-lg border border-slate-800 bg-slate-900/60 p-8 text-center text-xs text-slate-400"
        >
          Building Memory Constellation from local embeddings...
        </div>
      ) : data && data.nodes.length === 0 ? (
        <div className="space-y-3 rounded-lg border border-slate-800 bg-slate-900/60 p-8 text-center text-xs">
          <p className="text-sm font-medium text-slate-200">No memories to map yet</p>
          <p className="mx-auto max-w-xl text-slate-400">
            Capture at least two notes, code snippets, files, or links locally to see how your
            memories cluster by semantic similarity. Node labels always use sanitized titles only.
          </p>
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('capture')}
              className="rounded-md bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400"
            >
              Capture a memory
            </button>
          )}
        </div>
      ) : (
        data && (
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-8">
              <div
                ref={containerRef}
                className="overflow-hidden rounded-lg border border-slate-800 bg-slate-950"
              >
                <Suspense
                  fallback={
                    <div className="flex h-[460px] items-center justify-center text-xs text-slate-400">
                      Loading Constellation canvas...
                    </div>
                  }
                >
                  <ForceGraph2D
                    ref={fgRef}
                    graphData={forceData}
                    width={canvasWidth}
                    height={CANVAS_HEIGHT}
                    minZoom={CONSTELLATION_FIT_MIN_ZOOM}
                    maxZoom={6}
                    backgroundColor="#020617"
                    nodeId="id"
                    nodeLabel={(node) => {
                      const meta = nodeById.get(String(node.id ?? ''));
                      return meta
                        ? meta.label + ' (' + meta.type + ', ' + meta.protection + ')'
                        : String(node.id ?? '');
                    }}
                    nodeCanvasObject={drawNode}
                    nodePointerAreaPaint={paintPointerArea}
                    linkColor={linkColor}
                    linkWidth={linkWidth}
                    cooldownTicks={120}
                    onEngineStop={() => fitConstellationView(250)}
                    onNodeClick={(node) => {
                      if (node.id !== undefined) {
                        setSelectedNodeId(String(node.id));
                      }
                    }}
                    onNodeHover={(node) => {
                      setHoveredNodeId(node && node.id !== undefined ? String(node.id) : null);
                    }}
                  />
                </Suspense>
              </div>

              {summary.nodeCount === 1 ? (
                <p className="text-[11px] text-slate-400">
                  Capture one more memory to see semantic similarity links between notes.
                </p>
              ) : (
                summary.isolatedCount > 0 && (
                  <p className="text-[11px] text-slate-400">
                    {summary.isolatedCount} node{summary.isolatedCount === 1 ? ' has' : 's have'} no
                    vector links yet (unembedded or BM25 fallback active).
                  </p>
                )
              )}
            </div>

            <aside className="space-y-4 lg:col-span-4">
              {selectedNode && (
                <section
                  aria-label="Selected Constellation node"
                  className="space-y-3 rounded-lg border border-slate-800 bg-slate-900/70 p-4 text-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <h3 className="break-words text-sm font-semibold text-slate-100">
                        {selectedNode.label}
                      </h3>
                      <div className="font-mono text-[11px] text-slate-400">
                        {selectedNode.id} | {selectedNode.type}
                      </div>
                    </div>
                    {onInspectMemory && (
                      <button
                        type="button"
                        onClick={() => onInspectMemory(selectedNode.id)}
                        className="shrink-0 rounded border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 text-[11px] font-medium text-sky-300 hover:bg-sky-500/25"
                      >
                        Inspect in Vault
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5 font-mono text-[10px]">
                    <span
                      className={
                        'rounded border px-2 py-0.5 ' +
                        CONSTELLATION_GROUP_STYLE[classifyConstellationNode(selectedNode)].badgeClass
                      }
                    >
                      {CONSTELLATION_GROUP_STYLE[classifyConstellationNode(selectedNode)].label}
                    </span>
                    <span className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-slate-300">
                      channel: {selectedNode.channel}
                    </span>
                    <span
                      className={
                        selectedNode.protection === 'full'
                          ? 'rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-emerald-300'
                          : 'rounded-full border border-dashed border-amber-400/70 bg-amber-500/15 px-2 py-0.5 text-amber-300'
                      }
                    >
                      {selectedNode.protection}
                    </span>
                    {activeHighlightedSet.has(selectedNode.id) && (
                      <span className="rounded-full border border-amber-400/60 bg-amber-400/20 px-2 py-0.5 text-amber-200">
                        Cited in last Ask
                      </span>
                    )}
                  </div>

                  <div className="space-y-1.5 border-t border-slate-800 pt-2.5">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                      Nearest neighbors ({selectedNeighbors.length})
                    </div>
                    {selectedNeighbors.length === 0 ? (
                      <p className="text-[11px] text-slate-400">
                        {summary.nodeCount === 1
                          ? 'Capture one more memory to see semantic similarity links.'
                          : 'No vector links yet (unembedded or BM25 fallback).'}
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {selectedNeighbors.map((neighbor) => (
                          <button
                            key={neighbor.id}
                            type="button"
                            onClick={() => setSelectedNodeId(neighbor.id)}
                            className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-left text-[11px] text-slate-200 hover:border-sky-500/50 hover:text-sky-200"
                          >
                            {truncateNodeLabel(neighbor.label, 32)}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </section>
              )}

              <section
                aria-label="Constellation node directory"
                className="space-y-2 rounded-lg border border-slate-800 bg-slate-900/70 p-4 text-xs"
              >
                <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                  <span>All nodes ({data.nodes.length})</span>
                  <span>Sanitized labels</span>
                </div>
                <ul className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
                  {data.nodes.map((node) => {
                    const isSelected = node.id === effectiveSelectedId;
                    const isHighlighted = activeHighlightedSet.has(node.id);
                    const groupStyle = CONSTELLATION_GROUP_STYLE[classifyConstellationNode(node)];
                    return (
                      <li key={node.id}>
                        <button
                          type="button"
                          onClick={() => setSelectedNodeId(node.id)}
                          className={
                            isSelected
                              ? 'flex w-full items-center justify-between gap-2 rounded border border-sky-500/60 bg-sky-950/25 px-2.5 py-1.5 text-left'
                              : node.protection === 'rules_only'
                                ? 'flex w-full items-center justify-between gap-2 rounded border border-dashed border-amber-400/50 bg-slate-950/70 px-2.5 py-1.5 text-left hover:border-amber-300/70'
                                : 'flex w-full items-center justify-between gap-2 rounded border border-slate-800 bg-slate-950/70 px-2.5 py-1.5 text-left hover:border-slate-700'
                          }
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <span
                              aria-hidden="true"
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: groupStyle.fill }}
                            />
                            <span className="truncate text-slate-200">{node.label}</span>
                          </span>
                          {isHighlighted && (
                            <span className="shrink-0 rounded bg-amber-400/20 px-1.5 py-0.5 font-mono text-[10px] text-amber-200">
                              cited
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            </aside>
          </div>
        )
      )}
    </div>
  );
}
