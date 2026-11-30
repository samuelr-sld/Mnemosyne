import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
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
  Button,
  Chip,
  Details,
  MOTION_DURATIONS,
  prefersReducedMotion,
  staggerStyle,
} from '../../components/ui';
import { ConstellationLegend } from './ConstellationLegend';
import {
  captureHomePositions,
  createCursorRepelForce,
  CURSOR_REHEAT_COOLDOWN_MS,
  CURSOR_REPEL_RADIUS_PX,
  hasDisplacedNodes,
  hasNodeNearPointer,
  wrapForceForCursorMode,
  type D3ForceLike,
  type PhysicsNode,
  type Point2D,
} from './cursorPhysics';
import { drawConstellationNode, readCanvasPalette } from './drawNode';
import {
  clampPanCenter,
  clampZoom,
  classifyConstellationNode,
  classifyPrivacyRing,
  cloneGraphForForce,
  computeConstellationFitView,
  CONSTELLATION_FIT_MIN_ZOOM,
  CONSTELLATION_FIT_PADDING_PX,
  CONSTELLATION_GROUP_LABEL,
  getNodeNeighbors,
  groupTopics,
  PRIVACY_RING_LABEL,
  summarizeGraph,
  TOPIC_COLOR_COUNT,
  truncateNodeLabel,
  type PrivacyRing,
} from './constellationHelpers';
import { takeMoveOrigin } from './sharedMove';

const ForceGraph2D = lazy(() => import('react-force-graph-2d'));

// The map fills the screen below the shell header and Brain's title row, and never drops under 360px.
const CANVAS_HEIGHT_CLASS = 'h-[max(360px,calc(100dvh-15rem))]';
const LEGEND_INSET_PX = 300; // room kept free for the open legend when fitting the graph
const FOCUS_ZOOM = 2;
const MAX_ZOOM = 6;
// How far past a limit a zoom may stretch before it springs back, and how long it must be still first.
const ZOOM_STRETCH = 1.25;
const ZOOM_SETTLE_MS = 120;
// Above this, only topic names, hover, selected and cited notes are labelled, so labels do not pile up.
const LABEL_ALL_LIMIT = 8;

type ForceNode = NodeObject;
type ForceLink = LinkObject;

interface NodePrivacy {
  ring: PrivacyRing;
  flagged: boolean;
}

export interface ConstellationViewProps {
  refreshKey: number;
  highlightedMemoryIds?: readonly string[];
  /** Multi-select for Synthesize / Safe Copy. Without a change handler the map is single-select. */
  selectedMemoryIds?: readonly string[];
  onSelectedMemoryIdsChange?: (ids: string[]) => void;
  /** Brings the Synthesize bar below the map into view. */
  onSynthesize?: () => void;
  /** Opens the note in Brain's side panel. */
  onOpenMemory?: (memoryId: string) => void;
  /** Deep link: centre on this memory once, then call onFocusConsumed. */
  focusMemoryId?: string | null;
  onFocusConsumed?: () => void;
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
  selectedMemoryIds = [],
  onSelectedMemoryIdsChange,
  onSynthesize,
  onOpenMemory,
  focusMemoryId = null,
  onFocusConsumed,
  onInspectMemory,
  onNavigate,
}: ConstellationViewProps) {
  const { graph, memory } = useServices();
  const [data, setData] = useState<Graph | null>(null);
  const [privacyById, setPrivacyById] = useState<ReadonlyMap<string, NodePrivacy>>(new Map());
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeNodeId, setActiveNodeId] = useState<string | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [staleFocus, setStaleFocus] = useState(false);
  const [arc, setArc] = useState<{ id: string; from: { x: number; y: number } } | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [canvasWidth, setCanvasWidth] = useState(640);
  const [canvasHeight, setCanvasHeight] = useState(460);
  // The legend floats over the map, so it starts closed where it would cover the notes.
  const [legendStartsOpen] = useState(() => window.innerWidth >= 1100);

  const mountedRef = useRef(true);
  const buildSeqRef = useRef(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const fgRef = useRef<ForceGraphMethods<ForceNode, ForceLink> | undefined>(undefined);
  const settledRef = useRef(false);
  const spacedForcesRef = useRef<unknown>(null);
  const didInitialViewRef = useRef(false);
  const pointerGraphRef = useRef<Point2D | null>(null);
  const homePositionsRef = useRef<Map<string, Point2D>>(new Map());
  const cursorOnlyRef = useRef(false);
  const engineRunningRef = useRef(true);
  const draggingNodeRef = useRef(false);
  const pointerDownRef = useRef(false);
  const hoveredNodeIdRef = useRef<string | null>(null);
  const reducedMotionRef = useRef(prefersReducedMotion());
  const lastCursorReheatRef = useRef(0);
  const origLinkForceRef = useRef<D3ForceLike | undefined>(undefined);
  const origChargeForceRef = useRef<D3ForceLike | undefined>(undefined);
  const wrappedForceGraphRef = useRef<ForceGraphMethods<ForceNode, ForceLink> | undefined>(undefined);

  useEffect(() => {
    hoveredNodeIdRef.current = hoveredNodeId;
  }, [hoveredNodeId]);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') {
      return;
    }
    const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
    const syncReducedMotion = () => {
      reducedMotionRef.current = mql.matches;
      if (mql.matches) {
        pointerGraphRef.current = null;
      }
    };
    syncReducedMotion();
    mql.addEventListener('change', syncReducedMotion);
    return () => mql.removeEventListener('change', syncReducedMotion);
  }, []);

  const cursorForce = useMemo(
    () =>
      createCursorRepelForce({
        getPointer: () => pointerGraphRef.current,
        getZoom: () => fgRef.current?.zoom() ?? 1,
        isEnabled: () =>
          !reducedMotionRef.current &&
          settledRef.current &&
          !draggingNodeRef.current &&
          !pointerDownRef.current,
        getHoveredId: () => hoveredNodeIdRef.current,
        homePositions: homePositionsRef.current,
      }),
    []
  );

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
      // A failed read leaves the ring 'unknown': the map never claims "Nothing to review" without checking.
      const flagged = await memory
        .list()
        .then((items) => new Set(items.filter((m) => m.injectionFlag).map((m) => m.id)))
        .catch(() => null);
      const entries = await Promise.all(
        built.nodes.map(async (node): Promise<[string, NodePrivacy]> => {
          let ring: PrivacyRing = 'unknown';
          try {
            const [detections, suggestions] = await Promise.all([
              memory.detections(node.id),
              memory.suggestions(node.id),
            ]);
            ring = classifyPrivacyRing(detections, suggestions);
          } catch {
            // keep 'unknown'
          }
          return [node.id, { ring: flagged ? ring : 'unknown', flagged: flagged?.has(node.id) ?? false }];
        })
      );
      if (!mountedRef.current || seq !== buildSeqRef.current) {
        return;
      }
      settledRef.current = false;
      setPrivacyById(new Map(entries));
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
  }, [graph, memory]);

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
      const { width, height } = el.getBoundingClientRect();
      if (width > 0) {
        setCanvasWidth(Math.floor(width));
      }
      if (height > 0) {
        setCanvasHeight(Math.floor(height));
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

  const selectedSet = useMemo(() => new Set(selectedMemoryIds), [selectedMemoryIds]);

  const nodeById = useMemo(
    () => new Map(data ? data.nodes.map((n) => [n.id, n]) : []),
    [data]
  );

  const topics = useMemo(() => groupTopics(data ?? { nodes: [], links: [] }), [data]);
  const hubNames = useMemo(
    () => new Set(topics.groups.filter((g) => g.index < TOPIC_COLOR_COUNT).map((g) => g.name)),
    [topics]
  );
  const forceData = useMemo(() => {
    if (!data) {
      return { nodes: [], links: [] };
    }
    const clone = cloneGraphForForce(data);
    // Later nodes paint on top, so the topic-name labels go last.
    clone.nodes.sort((x, y) => Number(hubNames.has(x.label)) - Number(hubNames.has(y.label)));
    return clone;
  }, [data, hubNames]);

  const [palette, setPalette] = useState(() => readCanvasPalette(document.documentElement));
  const [themeVersion, setThemeVersion] = useState(0);
  useEffect(() => {
    const observer = new MutationObserver(() => setThemeVersion((v) => v + 1));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);
  // Read from the map's own element: App.tsx's old form sits in a dark panel and resolves the dark tokens.
  useLayoutEffect(() => {
    setPalette(readCanvasPalette(containerRef.current ?? document.documentElement));
  }, [data, themeVersion]);

  const activeNode = activeNodeId ? (nodeById.get(activeNodeId) ?? null) : null;

  const activeNeighbors = useMemo(
    () => (data && activeNode ? getNodeNeighbors(data, activeNode.id) : []),
    [data, activeNode]
  );

  const fitConstellationView = useCallback(
    (durationMs: number) => {
      const fg = fgRef.current;
      if (!fg) {
        return;
      }
      const bbox = fg.getGraphBbox();
      const inset = legendStartsOpen && canvasWidth >= 800 ? LEGEND_INSET_PX : 0;
      // The height trim keeps nodes and labels clear of the floating toolbar and note list.
      const fit = computeConstellationFitView(bbox, canvasWidth - inset, canvasHeight - 120);
      if (fit) {
        // Shift the graph right of the legend.
        fg.centerAt(fit.centerX - inset / 2 / fit.zoom, fit.centerY, durationMs);
        fg.zoom(fit.zoom, durationMs);
        return;
      }
      fg.zoomToFit(durationMs, CONSTELLATION_FIT_PADDING_PX);
    },
    [canvasHeight, canvasWidth, legendStartsOpen]
  );

  /** Centres the deep-linked node once the layout has positions. Returns true when nothing is left pending. */
  const applyPendingFocus = useCallback(() => {
    if (!focusMemoryId || !data) {
      return false;
    }
    if (!nodeById.has(focusMemoryId)) {
      setStaleFocus(true);
      setAnnouncement('This note is no longer saved.');
      fitConstellationView(0);
      onFocusConsumed?.();
      return true;
    }
    const target = (forceData.nodes as ForceNode[]).find((n) => n.id === focusMemoryId);
    const fg = fgRef.current;
    if (!fg || target?.x === undefined || target.y === undefined) {
      return false;
    }
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const duration = reducedMotion ? 0 : 400;
    fg.centerAt(target.x, target.y, duration);
    fg.zoom(FOCUS_ZOOM, duration);
    setStaleFocus(false);
    const from = takeMoveOrigin();
    setArc(from ? { id: focusMemoryId, from } : null);
    setActiveNodeId(focusMemoryId);
    setAnnouncement('Showing ' + nodeById.get(focusMemoryId)!.label + ' on the map.');
    onFocusConsumed?.();
    return true;
  }, [data, fitConstellationView, focusMemoryId, forceData, nodeById, onFocusConsumed]);

  useEffect(() => {
    if (settledRef.current) {
      applyPendingFocus();
    }
  }, [applyPendingFocus]);

  /** The map follows the pointer while held. Released past the notes, it springs back to them. */
  function springBack(start: { x: number; y: number }, end: { x: number; y: number }) {
    const fg = fgRef.current;
    if (!fg || Math.hypot(end.x - start.x, end.y - start.y) < 4) {
      return;
    }
    const back = clampPanCenter(fg.screen2GraphCoords(canvasWidth / 2, canvasHeight / 2), fg.getGraphBbox());
    if (back) {
      fg.centerAt(back.x, back.y, prefersReducedMotion() ? 0 : MOTION_DURATIONS.base);
    }
  }

  // Restarted by every zoom step, so it fires only once the wheel or the spring itself has stopped.
  const zoomTimerRef = useRef(0);
  useEffect(() => () => window.clearTimeout(zoomTimerRef.current), []);
  function springZoomBack() {
    window.clearTimeout(zoomTimerRef.current);
    zoomTimerRef.current = window.setTimeout(() => {
      const fg = fgRef.current;
      const target = fg ? clampZoom(fg.zoom(), CONSTELLATION_FIT_MIN_ZOOM, MAX_ZOOM) : null;
      if (fg && target !== null) {
        fg.zoom(target, prefersReducedMotion() ? 0 : MOTION_DURATIONS.base);
      }
    }, ZOOM_SETTLE_MS);
  }

  /** Nodes keep a fixed screen size, so the layout needs more room than the library default. Once per graph. */
  function spreadNodes() {
    const fg = fgRef.current;
    if (!fg) {
      return;
    }
    if (wrappedForceGraphRef.current !== fg) {
      const rawLink = fg.d3Force('link') as D3ForceLike | undefined;
      const rawCharge = fg.d3Force('charge') as D3ForceLike | undefined;
      origLinkForceRef.current = rawLink;
      origChargeForceRef.current = rawCharge;
      if (rawLink) {
        fg.d3Force('link', wrapForceForCursorMode(rawLink, () => cursorOnlyRef.current));
      }
      if (rawCharge) {
        fg.d3Force('charge', wrapForceForCursorMode(rawCharge, () => cursorOnlyRef.current));
      }
      fg.d3Force('cursor', cursorForce);
      wrappedForceGraphRef.current = fg;
    }
    if (spacedForcesRef.current === forceData) {
      return;
    }
    spacedForcesRef.current = forceData;
    homePositionsRef.current.clear();
    cursorOnlyRef.current = false;
    settledRef.current = false;
    engineRunningRef.current = true;
    origLinkForceRef.current?.distance?.(90);
    // The range limit stops unconnected clusters pushing each other apart, which would shrink every cluster on fit.
    origChargeForceRef.current?.strength?.(-400)?.distanceMax?.(160);
    fg.d3ReheatSimulation();
  }

  const reheatForCursor = useCallback(() => {
    const fg = fgRef.current;
    if (!fg || reducedMotionRef.current || !settledRef.current || draggingNodeRef.current) {
      return;
    }
    const now = performance.now();
    if (engineRunningRef.current && now - lastCursorReheatRef.current < CURSOR_REHEAT_COOLDOWN_MS) {
      return;
    }
    lastCursorReheatRef.current = now;
    cursorOnlyRef.current = true;
    engineRunningRef.current = true;
    fg.d3ReheatSimulation();
  }, []);

  /** Only the first settle frames the graph, so a rebuild or a drag never pulls the camera back. */
  function handleEngineStop() {
    engineRunningRef.current = false;
    settledRef.current = true;
    if (!cursorOnlyRef.current) {
      captureHomePositions(forceData.nodes as PhysicsNode[], homePositionsRef.current);
    }
    if (focusMemoryId) {
      if (applyPendingFocus()) {
        didInitialViewRef.current = true;
      }
    } else if (!didInitialViewRef.current) {
      didInitialViewRef.current = true;
      fitConstellationView(250);
    }
  }

  function toggleSelected(id: string) {
    onSelectedMemoryIdsChange?.(
      selectedSet.has(id)
        ? selectedMemoryIds.filter((item) => item !== id)
        : [...selectedMemoryIds, id]
    );
  }

  function openNode(id: string) {
    setStaleFocus(false);
    setActiveNodeId(id);
    onOpenMemory?.(id);
  }

  const drawNode = useCallback(
    (node: ForceNode, ctx: CanvasRenderingContext2D, globalScale: number) => {
      const id = String(node.id ?? '');
      const meta = nodeById.get(id);
      if (!meta) {
        return;
      }
      const privacy = privacyById.get(id);
      const cited = activeHighlightedSet.has(id);
      const selected = selectedSet.has(id);
      const active = id === activeNodeId;
      const hovered = id === hoveredNodeId;
      drawConstellationNode(ctx, palette, {
        x: node.x ?? 0,
        y: node.y ?? 0,
        scale: globalScale,
        topic: topics.topicById.get(id) ?? TOPIC_COLOR_COUNT,
        source: classifyConstellationNode(meta),
        ring: privacy?.ring ?? 'unknown',
        flagged: privacy?.flagged ?? false,
        basicPrivacy: meta.protection === 'rules_only',
        cited,
        selected,
        active,
        hovered,
        label:
          data!.nodes.length <= LABEL_ALL_LIMIT ||
          cited ||
          selected ||
          active ||
          hovered ||
          hubNames.has(meta.label)
            ? truncateNodeLabel(meta.label)
            : null,
        strongLabel: hubNames.has(meta.label) || active || cited,
      });
    },
    [
      activeHighlightedSet,
      activeNodeId,
      data,
      hoveredNodeId,
      hubNames,
      nodeById,
      palette,
      privacyById,
      selectedSet,
      topics,
    ]
  );

  const paintPointerArea = useCallback(
    (node: ForceNode, color: string, ctx: CanvasRenderingContext2D, globalScale: number) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      // 22 screen px radius keeps the hit target at 44px.
      ctx.arc(node.x ?? 0, node.y ?? 0, 22 / (globalScale || 1), 0, Math.PI * 2);
      ctx.fill();
    },
    []
  );

  const linkTouches = useCallback(
    (link: ForceLink) => {
      const src = linkEndpointId(link.source);
      const tgt = linkEndpointId(link.target);
      return (
        activeHighlightedSet.has(src) ||
        activeHighlightedSet.has(tgt) ||
        src === activeNodeId ||
        tgt === activeNodeId
      );
    },
    [activeHighlightedSet, activeNodeId]
  );

  const linkColor = useCallback(
    (link: ForceLink) => (linkTouches(link) ? palette.edgeActive : palette.edge),
    [linkTouches, palette]
  );

  const linkWidth = useCallback((link: ForceLink) => (linkTouches(link) ? 1.8 : 1), [linkTouches]);

  const activePrivacy = activeNode ? privacyById.get(activeNode.id) : undefined;

  return (
    // Without onOpenMemory this is App.tsx's old form, framed in a fixed dark panel.
    <div data-theme={onOpenMemory ? undefined : 'dark'} className="space-y-3 tabular-nums">
      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>

      {staleFocus && (
        <p role="alert" className="px-4 pt-3 text-sm text-[var(--color-warning)]">
          This note is no longer saved.
        </p>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="m-3 space-y-2 rounded-[var(--radius-md)] border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] p-3.5 text-sm text-[var(--color-danger)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>The map could not be built.</span>
            <Button variant="secondary" size="sm" onClick={() => void loadGraph()}>
              Try again
            </Button>
          </div>
          <Details summary="Details">
            <p className="break-all font-mono">{errorMessage}</p>
          </Details>
        </div>
      )}

      {isLoading && !data ? (
        <div role="status" className="p-8 text-center text-sm text-[var(--color-text-muted)]">
          Building your map on this device...
        </div>
      ) : data && data.nodes.length === 0 ? (
        <div className="space-y-3 p-8 text-center">
          <p className="font-serif-display text-lg font-semibold text-[var(--color-text)]">
            No memories to map yet
          </p>
          <p className="mx-auto max-w-md text-sm text-[var(--color-text-muted)]">
            Save at least two notes, files, or links to see how they connect.
          </p>
          {onNavigate && (
            <Button variant="primary" size="sm" onClick={() => onNavigate('capture')}>
              Capture a memory
            </Button>
          )}
        </div>
      ) : (
        data && (
          <>
            {/* No box of its own: the graph is drawn on whatever is behind it. The controls float over it. */}
            <div className="relative">
              <div
                ref={containerRef}
                onPointerDownCapture={(e) => {
                  pointerDownRef.current = true;
                  const start = { x: e.clientX, y: e.clientY };
                  // On window: a drag is often released over the legend or note list, outside the canvas.
                  window.addEventListener(
                    'pointerup',
                    (up) => {
                      pointerDownRef.current = false;
                      springBack(start, { x: up.clientX, y: up.clientY });
                    },
                    { once: true }
                  );
                }}
                onPointerMove={(e) => {
                  if (
                    reducedMotionRef.current ||
                    draggingNodeRef.current ||
                    pointerDownRef.current ||
                    !settledRef.current
                  ) {
                    return;
                  }
                  const fg = fgRef.current;
                  const el = containerRef.current;
                  if (!fg || !el) {
                    return;
                  }
                  const rect = el.getBoundingClientRect();
                  const pt = fg.screen2GraphCoords(e.clientX - rect.left, e.clientY - rect.top);
                  pointerGraphRef.current = pt;
                  const scale = fg.zoom() || 1;
                  if (hasNodeNearPointer(forceData.nodes as PhysicsNode[], pt, CURSOR_REPEL_RADIUS_PX / scale)) {
                    reheatForCursor();
                  }
                }}
                onPointerLeave={() => {
                  pointerGraphRef.current = null;
                  if (
                    !reducedMotionRef.current &&
                    settledRef.current &&
                    !engineRunningRef.current &&
                    hasDisplacedNodes(forceData.nodes as PhysicsNode[], homePositionsRef.current)
                  ) {
                    reheatForCursor();
                  }
                }}
                className={CANVAS_HEIGHT_CLASS + ' overflow-hidden'}
              >
                <Suspense
                  fallback={
                    <div className="flex h-full items-center justify-center text-sm text-[var(--color-text-muted)]">
                      Loading the map...
                    </div>
                  }
                >
                  <ForceGraph2D
                    ref={fgRef}
                    graphData={forceData}
                    width={canvasWidth}
                    height={canvasHeight}
                    minZoom={CONSTELLATION_FIT_MIN_ZOOM / ZOOM_STRETCH}
                    maxZoom={MAX_ZOOM * ZOOM_STRETCH}
                    onZoomEnd={springZoomBack}
                    backgroundColor="rgba(0,0,0,0)"
                    nodeId="id"
                    nodeLabel={(node) => nodeById.get(String(node.id ?? ''))?.label ?? ''}
                    nodeCanvasObject={drawNode}
                    nodePointerAreaPaint={paintPointerArea}
                    linkColor={linkColor}
                    linkWidth={linkWidth}
                    cooldownTicks={120}
                    onEngineTick={() => {
                      engineRunningRef.current = true;
                      spreadNodes();
                    }}
                    onEngineStop={handleEngineStop}
                    onNodeDrag={() => {
                      draggingNodeRef.current = true;
                      cursorOnlyRef.current = false;
                      engineRunningRef.current = true;
                      pointerGraphRef.current = null;
                    }}
                    onNodeDragEnd={(node) => {
                      draggingNodeRef.current = false;
                      if (
                        node.id !== undefined &&
                        node.x !== undefined &&
                        node.y !== undefined &&
                        Number.isFinite(node.x) &&
                        Number.isFinite(node.y)
                      ) {
                        homePositionsRef.current.set(String(node.id), { x: node.x, y: node.y });
                      }
                    }}
                    onNodeClick={(node, event) => {
                      if (node.id === undefined) {
                        return;
                      }
                      const id = String(node.id);
                      if (
                        onSelectedMemoryIdsChange &&
                        (selectMode || event.shiftKey || event.ctrlKey || event.metaKey)
                      ) {
                        toggleSelected(id);
                      } else {
                        openNode(id);
                      }
                    }}
                    onNodeHover={(node) => {
                      setHoveredNodeId(node && node.id !== undefined ? String(node.id) : null);
                    }}
                  />
                </Suspense>
              </div>

              <div className="pointer-events-none absolute inset-0 flex flex-col justify-between gap-3 p-3">
                <div className="flex min-h-0 flex-1 flex-wrap items-start justify-between gap-2">
            <div className="pointer-events-auto ml-auto flex flex-wrap items-center justify-end gap-2">
              {onSelectedMemoryIdsChange && (
                <Button
                  variant={selectMode ? 'primary' : 'secondary'}
                  size="sm"
                  aria-pressed={selectMode}
                  title="Shift or Ctrl and click also selects"
                  onClick={() => setSelectMode((prev) => !prev)}
                >
                  Select notes
                </Button>
              )}
              {onSynthesize && selectedMemoryIds.length > 0 && (
                <Button variant="secondary" size="sm" onClick={onSynthesize}>
                  Synthesize or Safe Copy ({selectedMemoryIds.length})
                </Button>
              )}
              <Button variant="secondary" size="sm" onClick={() => void loadGraph()}>
                Refresh
              </Button>
              <Button variant="secondary" size="sm" onClick={() => fitConstellationView(300)}>
                Fit view
              </Button>
            </div>

            {activeNode && (
              <section
                key={activeNode.id}
                ref={(el) => {
                  // Measured once, before the first frame: later renders would read the moving card.
                  if (el && arc?.id === activeNode.id && !el.style.getPropertyValue('--arc-x')) {
                    const box = el.getBoundingClientRect();
                    el.style.setProperty('--arc-x', arc.from.x - box.x + 'px');
                    el.style.setProperty('--arc-y', arc.from.y - box.y + 'px');
                  }
                }}
                aria-label="Selected Constellation node"
                className={
                  (arc?.id === activeNode.id ? 'animate-arc-enter' : 'animate-popover origin-trigger-top-left') +
                  ' pointer-events-auto order-first max-h-[55%] w-full max-w-xs space-y-2 overflow-y-auto rounded-[var(--radius-lg)] border border-[var(--color-border-accent)] bg-[var(--color-surface-elevated)] p-3.5'
                }
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h3 className="min-w-0 break-words text-sm font-semibold text-[var(--color-text)]">
                    {activeNode.label}
                  </h3>
                  {!onOpenMemory && onInspectMemory && (
                    <Button variant="secondary" size="sm" onClick={() => onInspectMemory(activeNode.id)}>
                      Open note
                    </Button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Chip tone="neutral">{PRIVACY_RING_LABEL[activePrivacy?.ring ?? 'unknown']}</Chip>
                  <Chip tone="neutral">
                    {CONSTELLATION_GROUP_LABEL[classifyConstellationNode(activeNode)]}
                  </Chip>
                  {activeNode.protection === 'rules_only' && <Chip tone="warning">Basic privacy</Chip>}
                  {activePrivacy?.flagged && <Chip tone="danger">Flagged</Chip>}
                  {activeHighlightedSet.has(activeNode.id) && (
                    <Chip tone="accent">Cited in last answer</Chip>
                  )}
                </div>
                <Details summary="Details">
                  <p className="break-all font-mono">
                    {activeNode.id} | {activeNode.type} | {activeNode.channel} |{' '}
                    {activeNode.protection}
                  </p>
                  <p className="mt-2 font-semibold">Closest notes ({activeNeighbors.length})</p>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {activeNeighbors.map((neighbor) => (
                      <Button key={neighbor.id} variant="secondary" size="sm" onClick={() => openNode(neighbor.id)}>
                        {truncateNodeLabel(neighbor.label, 32)}
                      </Button>
                    ))}
                  </div>
                </Details>
              </section>
            )}

                </div>

                <div className="flex items-end justify-between gap-2">
                  <div className="pointer-events-auto max-h-[45dvh] w-full min-w-0 max-w-[290px] overflow-y-auto">
                    <ConstellationLegend groups={topics.groups} defaultCollapsed={!legendStartsOpen} />
                  </div>
            {/* Keyboard and screen reader equivalent of the canvas. */}
            <Details
              className="pointer-events-auto w-full min-w-0 max-w-sm !bg-[var(--color-surface-elevated)]"
              summary={'All notes (' + data.nodes.length + ')'}
              badge={summary.highlightedCount > 0 ? <Chip tone="accent">{summary.highlightedCount} cited</Chip> : undefined}
            >
              <ul aria-label="Constellation node directory" className="max-h-64 space-y-1 overflow-y-auto">
                {data.nodes.map((node, rowIndex) => {
                  const privacy = privacyById.get(node.id);
                  const topic = topics.groups.find((g) => g.index === topics.topicById.get(node.id));
                  return (
                    <li key={node.id} className="stagger-row flex items-center gap-2" style={staggerStyle(rowIndex)}>
                      {onSelectedMemoryIdsChange && (
                        <input
                          type="checkbox"
                          className="focus-ring h-4 w-4 shrink-0"
                          aria-label={'Select ' + node.label}
                          checked={selectedSet.has(node.id)}
                          onChange={() => toggleSelected(node.id)}
                        />
                      )}
                      <button
                        type="button"
                        aria-current={node.id === activeNodeId ? 'true' : undefined}
                        onClick={() => openNode(node.id)}
                        className={
                          'focus-ring flex min-h-[40px] min-w-0 flex-1 cursor-pointer flex-wrap items-center justify-between gap-x-3 rounded-[var(--radius-sm)] px-2 py-1 text-left hover:bg-[var(--color-surface-hover)]' +
                          (node.id === activeNodeId ? ' bg-[var(--color-accent-tint)] font-semibold' : '')
                        }
                      >
                        <span className="min-w-0 truncate text-sm text-[var(--color-text)]">{node.label}</span>
                        <span className="text-xs">
                          {[
                            topic && 'Topic: ' + topic.name,
                            PRIVACY_RING_LABEL[privacy?.ring ?? 'unknown'],
                            privacy?.flagged && 'Flagged',
                            activeHighlightedSet.has(node.id) && 'Cited',
                          ]
                            .filter(Boolean)
                            .join(', ')}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            {summary.nodeCount === 1 ? (
              <p className="mt-2">
                Save one more memory to see how notes connect.
              </p>
            ) : (
              summary.isolatedCount > 0 && (
                <p className="mt-2">
                  {summary.isolatedCount} note{summary.isolatedCount === 1 ? ' is' : 's are'} not
                  connected yet.
                </p>
              )
            )}

              <p className="mt-2">
                {summary.nodeCount} nodes, {summary.linkCount} links
              </p>
            </Details>
                </div>
              </div>
            </div>
          </>
        )
      )}
    </div>
  );
}
