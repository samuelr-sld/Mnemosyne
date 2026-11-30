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
import type { Graph, MemoryItem } from '@hybrid/contracts';
import type { AppRoute } from '../../app/router';
import { useServices } from '../../app/services';
import {
  Button,
  CheckSquareIcon,
  Chip,
  CloseIcon,
  Details,
  MaximizeIcon,
  MOTION_DURATIONS,
  prefersReducedMotion,
  RefreshIcon,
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
  filterCitedHighlightIds,
  getNodeNeighbors,
  groupTopics,
  PRIVACY_RING_LABEL,
  summarizeGraph,
  TOPIC_COLOR_COUNT,
  truncateNodeLabel,
  type PrivacyRing,
} from './constellationHelpers';

const ForceGraph2D = lazy(() => import('react-force-graph-2d'));

// The map fills the screen below the shell header and Brain's title row, and never drops under 360px.
const CANVAS_HEIGHT_CLASS = 'h-[max(360px,calc(100dvh-15rem))]';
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
  /** Renders full-bleed inside Brain without the standalone dark wrapper. */
  embedded?: boolean;
  /** Legacy callback when embedded without dedicated preview card. */
  onOpenMemory?: (memoryId: string) => void;
  /** Deep link: centre on this memory once, then call onFocusConsumed. */
  focusMemoryId?: string | null;
  onFocusConsumed?: () => void;
  onInspectMemory?: (memoryId: string) => void;
  onAskAboutMemory?: (title: string) => void;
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
  embedded = false,
  onOpenMemory,
  focusMemoryId = null,
  onFocusConsumed,
  onInspectMemory,
  onAskAboutMemory,
  onNavigate,
}: ConstellationViewProps) {
  const { graph, memory } = useServices();
  const isEmbedded = Boolean(embedded || onOpenMemory);
  const [data, setData] = useState<Graph | null>(null);
  const [memoryById, setMemoryById] = useState<ReadonlyMap<string, MemoryItem>>(new Map());
  const [privacyById, setPrivacyById] = useState<ReadonlyMap<string, NodePrivacy>>(new Map());
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeNodeId, setActiveNodeId] = useState<string | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [staleFocus, setStaleFocus] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const [canvasWidth, setCanvasWidth] = useState(640);
  const [canvasHeight, setCanvasHeight] = useState(460);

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
  const didDragCanvasRef = useRef(false);
  const hoveredNodeIdRef = useRef<string | null>(null);
  const reducedMotionRef = useRef(prefersReducedMotion());
  const lastCursorReheatRef = useRef(0);
  const origLinkForceRef = useRef<D3ForceLike | undefined>(undefined);
  const origChargeForceRef = useRef<D3ForceLike | undefined>(undefined);
  const wrappedForceGraphRef = useRef<ForceGraphMethods<ForceNode, ForceLink> | undefined>(undefined);

  const dismissActiveNode = useCallback(() => {
    setActiveNodeId(null);
  }, []);

  useEffect(() => {
    if (activeNodeId === null) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        dismissActiveNode();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeNodeId, dismissActiveNode]);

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
      const items = await memory.list().catch(() => null);
      const flagged = items ? new Set(items.filter((m) => m.injectionFlag).map((m) => m.id)) : null;
      const itemsMap = items ? new Map(items.map((m) => [m.id, m])) : new Map<string, MemoryItem>();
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
      setMemoryById(itemsMap);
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

  const effectiveHighlightedIds = useMemo(() => {
    if (!data) {
      return [];
    }
    const flaggedIds = new Set<string>();
    for (const [id, info] of privacyById) {
      if (info.flagged) {
        flaggedIds.add(id);
      }
    }
    return filterCitedHighlightIds(
      data.nodes.map((n) => n.id),
      flaggedIds,
      highlightedMemoryIds
    );
  }, [data, highlightedMemoryIds, privacyById]);

  const summary = useMemo(
    () =>
      data
        ? summarizeGraph(data, effectiveHighlightedIds)
        : {
            nodeCount: 0,
            linkCount: 0,
            isolatedCount: 0,
            rulesOnlyCount: 0,
            highlightedCount: 0,
            activeHighlightedIds: [],
          },
    [data, effectiveHighlightedIds]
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
      // The height trim keeps nodes and labels clear of the floating toolbar and note list.
      const fit = computeConstellationFitView(bbox, canvasWidth, canvasHeight - 120);
      if (fit) {
        fg.centerAt(fit.centerX, fit.centerY, durationMs);
        fg.zoom(fit.zoom, durationMs);
        return;
      }
      fg.zoomToFit(durationMs, CONSTELLATION_FIT_PADDING_PX);
    },
    [canvasHeight, canvasWidth]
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
  const activeMemory = activeNode ? memoryById.get(activeNode.id) : undefined;
  const activeSummary = activeMemory?.summary?.trim() || '';

  return (
    // Without embedded this is App.tsx's old form, framed in a fixed dark panel.
    <div
      data-theme={isEmbedded ? undefined : 'dark'}
      className={
        isEmbedded
          ? 'flex h-full min-h-[360px] flex-col space-y-3 tabular-nums'
          : 'space-y-3 tabular-nums'
      }
    >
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
            <div className={isEmbedded ? 'relative min-h-[360px] flex-1' : 'relative'}>
              <div
                ref={containerRef}
                onPointerDownCapture={(e) => {
                  pointerDownRef.current = true;
                  didDragCanvasRef.current = false;
                  const start = { x: e.clientX, y: e.clientY };
                  // On window: a drag is often released over the legend or card, outside the canvas.
                  window.addEventListener(
                    'pointerup',
                    (up) => {
                      pointerDownRef.current = false;
                      didDragCanvasRef.current = Math.hypot(up.clientX - start.x, up.clientY - start.y) >= 4;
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
                className={(isEmbedded ? 'h-full min-h-[360px]' : CANVAS_HEIGHT_CLASS) + ' overflow-hidden'}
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
                    onBackgroundClick={() => {
                      if (!didDragCanvasRef.current) {
                        dismissActiveNode();
                      }
                    }}
                  />
                </Suspense>
              </div>

              <div className="pointer-events-none absolute inset-0 flex flex-col justify-between gap-3 p-3">
                <div className="flex min-h-0 flex-1 flex-col items-end gap-2">
                  <div className="pointer-events-auto flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                    {onSynthesize && selectedMemoryIds.length > 0 && (
                      <Button variant="secondary" size="sm" onClick={onSynthesize}>
                        Synthesize or Safe Copy ({selectedMemoryIds.length})
                      </Button>
                    )}
                    {onSelectedMemoryIdsChange && (
                      <button
                        type="button"
                        aria-label="Select notes"
                        aria-pressed={selectMode}
                        title="Select notes (Shift or Ctrl + click also selects)"
                        onClick={() => setSelectMode((prev) => !prev)}
                        className={
                          'focus-ring pressable inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-transparent transition-colors ' +
                          (selectMode
                            ? 'bg-[var(--color-primary-strong)] text-[var(--color-on-primary)] hover:bg-[var(--color-primary-strong-hover)]'
                            : 'bg-transparent text-[var(--color-text-muted)] hover:bg-[var(--color-surface)]/80 hover:text-[var(--color-text)]')
                        }
                      >
                        <CheckSquareIcon size={16} />
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label="Refresh"
                      title="Refresh"
                      onClick={() => void loadGraph()}
                      className="focus-ring pressable inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-transparent bg-transparent text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-surface)]/80 hover:text-[var(--color-text)]"
                    >
                      <RefreshIcon size={16} />
                    </button>
                    <button
                      type="button"
                      aria-label="Fit view"
                      title="Fit view"
                      onClick={() => fitConstellationView(300)}
                      className="focus-ring pressable inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-transparent bg-transparent text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-surface)]/80 hover:text-[var(--color-text)]"
                    >
                      <MaximizeIcon size={16} />
                    </button>
                  </div>

                  {activeNode && (
                    <section
                      key={activeNode.id}
                      aria-label="Selected memory"
                      className="animate-popover origin-trigger-top-right pointer-events-auto flex max-h-[calc(100%-3.25rem)] w-full max-w-[320px] flex-col overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface-elevated)]/95 shadow-[var(--shadow-card)] backdrop-blur-sm"
                    >
                      <div className="min-h-0 space-y-2.5 overflow-y-auto p-3.5">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="min-w-0 flex-1 break-words text-sm font-semibold text-[var(--color-text)]">
                            {activeMemory?.title || activeNode.label}
                          </h3>
                          <button
                            type="button"
                            aria-label="Close note preview"
                            title="Close (Esc)"
                            onClick={dismissActiveNode}
                            className="focus-ring pressable -mr-1 -mt-1 inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-surface)] hover:text-[var(--color-text)]"
                          >
                            <CloseIcon size={15} />
                          </button>
                        </div>
                        {activeSummary && (
                          <p className="line-clamp-3 text-xs leading-relaxed text-[var(--color-text-muted)]">
                            {activeSummary}
                          </p>
                        )}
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
                        {(onInspectMemory || onAskAboutMemory) && (
                          <div className="flex flex-wrap items-center gap-2 pt-0.5">
                            {onInspectMemory && (
                              <Button variant="primary" size="sm" onClick={() => onInspectMemory(activeNode.id)}>
                                Open note
                              </Button>
                            )}
                            {onAskAboutMemory && (
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => onAskAboutMemory(activeMemory?.title || activeNode.label)}
                              >
                                Ask about it
                              </Button>
                            )}
                          </div>
                        )}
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
                      </div>
                    </section>
                  )}
                </div>

                <div className="flex shrink-0 items-end justify-between gap-2">
                  <div className="pointer-events-auto shrink-0">
                    <ConstellationLegend groups={topics.groups} />
                  </div>
                </div>
              </div>
            </div>
          </>
        )
      )}
    </div>
  );
}
