import { describe, expect, it } from 'vitest';
import type { Graph, GraphNode } from '@hybrid/contracts';
import {
  clampPanCenter,
  clampZoom,
  classifyConstellationNode,
  classifyPrivacyRing,
  groupTopics,
  isEdgeHighlighted,
  TOPIC_COLOR_COUNT,
  cloneGraphForForce,
  computeConstellationFitView,
  computeLabelFontSize,
  CONSTELLATION_FIT_MAX_ZOOM,
  CONSTELLATION_FIT_MIN_ZOOM,
  CONSTELLATION_FIT_PADDING_PX,
  CONSTELLATION_LABEL_SCREEN_PX,
  filterCitedHighlightIds,
  getNodeNeighbors,
  summarizeGraph,
  truncateNodeLabel,
} from './constellationHelpers';
import { drawConstellationNode, getNodeRadiusPx, type CanvasPalette, type DrawNodeInput } from './drawNode';
import {
  captureHomePositions,
  computeCursorRepelImpulse,
  createCursorRepelForce,
  CURSOR_CORE_DEADZONE_PX,
  CURSOR_REPEL_RADIUS_PX,
  CURSOR_REPEL_STRENGTH_PX,
  hasDisplacedNodes,
  hasNodeNearPointer,
  wrapForceForCursorMode,
  type D3ForceLike,
  type PhysicsNode,
  type Point2D,
} from './cursorPhysics';
import { isLegendPopoverOpen } from './ConstellationLegend';

const SAMPLE_NODES: GraphNode[] = [
  { id: 'mem-1', label: 'Typed note [API_KEY_1]', type: 'note', channel: 'app', protection: 'full' },
  { id: 'mem-2', label: 'Code snippet', type: 'code', channel: 'app', protection: 'rules_only' },
  { id: 'mem-3', label: 'Architecture PDF', type: 'pdf', channel: 'app', protection: 'full' },
  { id: 'mem-4', label: 'Env text file', type: 'text_file', channel: 'app', protection: 'rules_only' },
  { id: 'mem-5', label: 'Docs link', type: 'link', channel: 'app', protection: 'full' },
  {
    id: 'mem-6',
    label: 'Selection clip',
    type: 'selection',
    channel: 'extension',
    protection: 'full',
  },
  {
    id: 'mem-7',
    label: 'Web page clip',
    type: 'web_page',
    channel: 'extension',
    protection: 'rules_only',
  },
];

describe('classifyConstellationNode (P3-FE-01)', () => {
  it('maps all 7 MemoryTypes and both channels into spec 8.2 color groups', () => {
    expect(classifyConstellationNode(SAMPLE_NODES[0])).toBe('typed');
    expect(classifyConstellationNode(SAMPLE_NODES[1])).toBe('typed');
    expect(classifyConstellationNode(SAMPLE_NODES[2])).toBe('file');
    expect(classifyConstellationNode(SAMPLE_NODES[3])).toBe('file');
    expect(classifyConstellationNode(SAMPLE_NODES[4])).toBe('link');
    expect(classifyConstellationNode(SAMPLE_NODES[5])).toBe('extension');
    expect(classifyConstellationNode(SAMPLE_NODES[6])).toBe('extension');
    expect(classifyConstellationNode({ type: 'note', channel: 'extension' })).toBe('extension');
  });
});

describe('cloneGraphForForce, getNodeNeighbors, and summarizeGraph', () => {
  const sampleGraph: Graph = {
    nodes: SAMPLE_NODES.slice(0, 5),
    links: [
      { source: 'mem-1', target: 'mem-2' },
      { source: 'mem-3', target: 'mem-1' },
      { source: 'mem-2', target: 'mem-3' },
      { source: 'mem-3', target: 'mem-1' }, // duplicate direction/pair guard
    ],
  };

  it('deep-clones nodes and links so force-graph mutations do not affect the source Graph', () => {
    const cloned = cloneGraphForForce(sampleGraph);
    expect(cloned).toEqual(sampleGraph);

    (cloned.links[0] as unknown as { source: unknown }).source = cloned.nodes[0];
    cloned.nodes[0].label = 'Mutated';

    expect(sampleGraph.links[0].source).toBe('mem-1');
    expect(sampleGraph.nodes[0].label).toBe('Typed note [API_KEY_1]');
  });

  it('resolves undirected neighbors from both source and target and returns [] for isolated nodes', () => {
    expect(getNodeNeighbors(sampleGraph, 'mem-1').map((n) => n.id)).toEqual(['mem-2', 'mem-3']);
    expect(getNodeNeighbors(sampleGraph, 'mem-2').map((n) => n.id)).toEqual(['mem-1', 'mem-3']);
    expect(getNodeNeighbors(sampleGraph, 'mem-4')).toEqual([]);
  });

  it('summarizes counts, rules_only nodes, isolated nodes, and valid Last-Ask highlights', () => {
    const summary = summarizeGraph(sampleGraph, ['mem-3', 'mem-missing', 'mem-3', 'mem-1']);
    expect(summary).toEqual({
      nodeCount: 5,
      linkCount: 4,
      isolatedCount: 2,
      rulesOnlyCount: 2,
      highlightedCount: 2,
      activeHighlightedIds: ['mem-3', 'mem-1'],
    });
  });
});

describe('truncateNodeLabel', () => {
  it('collapses whitespace and truncates long sanitized labels cleanly', () => {
    expect(truncateNodeLabel('  Short   label ', 20)).toBe('Short label');
    expect(truncateNodeLabel('Very long sanitized title for [EMAIL_1] node', 24)).toBe(
      'Very long sanitized t...'
    );
  });
});

describe('computeConstellationFitView and computeLabelFontSize (S2)', () => {
  it('caps zoom at 2x for 1 node and keeps label screen size fixed', () => {
    const fit = computeConstellationFitView({ x: [-4, 4], y: [-4, 4] }, 640, 460);
    expect(fit).toEqual({
      centerX: 0,
      centerY: 0,
      zoom: CONSTELLATION_FIT_MAX_ZOOM,
    });
    expect(fit!.zoom).toBe(2);
    expect(computeLabelFontSize(fit!.zoom) * fit!.zoom).toBeCloseTo(
      CONSTELLATION_LABEL_SCREEN_PX,
      6
    );
  });

  it('caps zoom with padding for 2 close nodes and fits 2 wide nodes inside the viewport', () => {
    const twoClose = computeConstellationFitView({ x: [-19, 19], y: [-4, 4] }, 640, 460);
    expect(twoClose).not.toBeNull();
    expect(twoClose!.zoom).toBe(CONSTELLATION_FIT_MAX_ZOOM);
    expect(38 * twoClose!.zoom).toBeLessThanOrEqual(640 - CONSTELLATION_FIT_PADDING_PX * 2);
    expect(computeLabelFontSize(twoClose!.zoom) * twoClose!.zoom).toBeCloseTo(
      CONSTELLATION_LABEL_SCREEN_PX,
      6
    );

    const twoWide = computeConstellationFitView({ x: [-220, 220], y: [-10, 10] }, 640, 460);
    expect(twoWide).not.toBeNull();
    expect(twoWide!.zoom).toBeCloseTo((640 - CONSTELLATION_FIT_PADDING_PX * 2) / 440, 6);
    expect(twoWide!.zoom).toBeLessThan(CONSTELLATION_FIT_MAX_ZOOM);
    expect(computeLabelFontSize(twoWide!.zoom) * twoWide!.zoom).toBeCloseTo(
      CONSTELLATION_LABEL_SCREEN_PX,
      6
    );
  });

  it('fits 20-node compact and wide clusters inside padded bounds and clamps to minZoom', () => {
    const compact20 = computeConstellationFitView({ x: [-180, 180], y: [-140, 140] }, 640, 460);
    expect(compact20).not.toBeNull();
    expect(compact20!.zoom).toBeGreaterThanOrEqual(CONSTELLATION_FIT_MIN_ZOOM);
    expect(compact20!.zoom).toBeLessThanOrEqual(CONSTELLATION_FIT_MAX_ZOOM);
    expect(360 * compact20!.zoom).toBeLessThanOrEqual(640 - CONSTELLATION_FIT_PADDING_PX * 2 + 1e-6);
    expect(280 * compact20!.zoom).toBeLessThanOrEqual(460 - CONSTELLATION_FIT_PADDING_PX * 2 + 1e-6);

    const wide20 = computeConstellationFitView({ x: [-420, 420], y: [-320, 320] }, 640, 460);
    expect(wide20).not.toBeNull();
    expect(wide20!.zoom).toBeCloseTo((460 - CONSTELLATION_FIT_PADDING_PX * 2) / 640, 6);
    expect(wide20!.zoom).toBeGreaterThan(CONSTELLATION_FIT_MIN_ZOOM);

    const extremeWide = computeConstellationFitView({ x: [-4000, 4000], y: [-3000, 3000] }, 640, 460);
    expect(extremeWide?.zoom).toBe(CONSTELLATION_FIT_MIN_ZOOM);

    for (const scale of [0.25, 0.5, 1, 2, 6]) {
      expect(computeLabelFontSize(scale) * scale).toBeCloseTo(CONSTELLATION_LABEL_SCREEN_PX, 6);
    }
  });

  it('handles missing or invalid bounding boxes and canvas dimensions safely', () => {
    expect(computeConstellationFitView(null, 640, 460)).toBeNull();
    expect(computeConstellationFitView({ x: [0, 10], y: [0, 10] }, 0, 460)).toBeNull();
    expect(computeConstellationFitView({ x: [Number.NaN, 10], y: [0, 10] }, 640, 460)).toBeNull();
    expect(computeLabelFontSize(0)).toBe(CONSTELLATION_LABEL_SCREEN_PX);
    expect(computeLabelFontSize(Number.NaN)).toBe(CONSTELLATION_LABEL_SCREEN_PX);
  });
});

describe('classifyPrivacyRing', () => {
  const pending = { status: 'pending' as const };
  it('puts secrets above suggestions', () => {
    expect(classifyPrivacyRing([{ category: 'api_key' }], [pending])).toBe('secret');
    for (const category of ['payment_card', 'tin', 'philsys', 'id_number', 'env_secret']) {
      expect(classifyPrivacyRing([{ category }], [])).toBe('secret');
    }
  });
  it('leaves emails and phones out of "Has secrets"', () => {
    expect(classifyPrivacyRing([{ category: 'email' }, { category: 'phone' }], [])).toBe('none');
  });
  it('counts only pending suggestions', () => {
    expect(classifyPrivacyRing([], [pending])).toBe('suggestion');
    expect(classifyPrivacyRing([], [{ status: 'dismissed' }, { status: 'accepted' }])).toBe('none');
  });
});

describe('groupTopics', () => {
  const node = (id: string) => ({ id, label: 'Label ' + id, type: 'note' as const, channel: 'app' as const, protection: 'full' as const });
  const link = (source: string, target: string) => ({ source, target });
  const graph = {
    nodes: ['a', 'b', 'c', 'd', 'e', 'f', 'z'].map(node),
    links: [link('a', 'b'), link('b', 'c'), link('a', 'c'), link('d', 'e'), link('e', 'f'), link('d', 'f')],
  };
  it('separates unconnected clusters, and an unlinked note is Other', () => {
    const { topicById, groups } = groupTopics(graph);
    expect(new Set(['a', 'b', 'c'].map((id) => topicById.get(id))).size).toBe(1);
    expect(topicById.get('a')).not.toBe(topicById.get('d'));
    expect(topicById.get('z')).toBe(TOPIC_COLOR_COUNT);
    expect(groups.map((g) => g.name)).toEqual(['Label a', 'Label d', 'Other']);
  });
  it('is stable when node and link order change', () => {
    const shuffled = { nodes: [...graph.nodes].reverse(), links: [...graph.links].reverse() };
    expect([...groupTopics(shuffled).topicById].sort()).toEqual([...groupTopics(graph).topicById].sort());
  });
  it('handles an empty graph and ignores links to missing nodes', () => {
    expect(groupTopics({ nodes: [], links: [] }).groups).toEqual([]);
    expect(groupTopics({ nodes: [node('a')], links: [link('a', 'gone')] }).topicById.get('a')).toBe(TOPIC_COLOR_COUNT);
  });
});

describe('clampPanCenter', () => {
  const bbox = { x: [0, 100] as [number, number], y: [0, 50] as [number, number] };

  it('leaves a centre over the notes alone', () => {
    expect(clampPanCenter({ x: 50, y: 25 }, bbox)).toBeNull();
    expect(clampPanCenter({ x: 0, y: 50 }, bbox)).toBeNull();
  });

  it('pulls a centre panned past the bounds back to the edge', () => {
    expect(clampPanCenter({ x: 500, y: -200 }, bbox)).toEqual({ x: 100, y: 0 });
  });

  it('does nothing without a graph', () => {
    expect(clampPanCenter({ x: 500, y: 0 }, null)).toBeNull();
  });
});

describe('clampZoom', () => {
  it('leaves a zoom within the limits alone', () => {
    expect(clampZoom(0.25, 0.25, 6)).toBeNull();
    expect(clampZoom(2, 0.25, 6)).toBeNull();
  });

  it('pulls a stretched zoom back to the limit it passed', () => {
    expect(clampZoom(7.5, 0.25, 6)).toBe(6);
    expect(clampZoom(0.2, 0.25, 6)).toBe(0.25);
  });
});

describe('drawConstellationNode (ring-free polish)', () => {
  const palette: CanvasPalette = {
    bg: '#FCFBF7',
    edge: '#8C8577',
    edgeActive: '#85621F',
    label: '#1A1814',
    selected: '#1A1814',
    cited: '#85621F',
    topics: ['#2F6690', '#2F7A57', '#66701F', '#B05A36', '#387278', '#6E6A61'],
    ring: { secret: '#A32A29', suggestion: '#85621F' },
  };

  function makeMockCtx() {
    const fills: Array<{ alpha: number; fillStyle: string; radii: number[] }> = [];
    const circleStrokes: number[] = [];
    const setLineDashCalls: number[][] = [];
    const arcRadii: number[] = [];
    let currentArcRadii: number[] = [];
    let currentAlpha = 1;
    let currentFillStyle = '';

    const ctx = {
      save: () => {},
      restore: () => {},
      beginPath: () => {
        currentArcRadii = [];
      },
      closePath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      rect: () => {},
      translate: () => {},
      scale: () => {},
      arc: (_x: number, _y: number, r: number) => {
        currentArcRadii.push(r);
        arcRadii.push(r);
      },
      fill: () => {
        fills.push({ alpha: currentAlpha, fillStyle: currentFillStyle, radii: [...currentArcRadii] });
      },
      stroke: (path?: unknown) => {
        if (path === undefined) {
          circleStrokes.push(...currentArcRadii);
        }
      },
      setLineDash: (segments: number[]) => {
        setLineDashCalls.push(segments);
      },
      fillText: () => {},
      get globalAlpha() {
        return currentAlpha;
      },
      set globalAlpha(v: number) {
        currentAlpha = v;
      },
      get fillStyle() {
        return currentFillStyle;
      },
      set fillStyle(v: string) {
        currentFillStyle = v;
      },
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      strokeStyle: '#000',
      font: '',
      textAlign: 'start',
      textBaseline: 'alphabetic',
    } as unknown as CanvasRenderingContext2D;

    return { ctx, fills, circleStrokes, setLineDashCalls, arcRadii };
  }

  const baseInput: DrawNodeInput = {
    x: 100,
    y: 100,
    scale: 1,
    topic: 0,
    source: 'typed',
    ring: 'none',
    flagged: false,
    basicPrivacy: false,
    cited: false,
    selected: false,
    active: false,
    hovered: false,
    label: 'Test note',
    strongLabel: false,
  };

  it('draws zero outer ring strokes or dashed strokes across all node states', () => {
    const states: Partial<DrawNodeInput>[] = [
      { ring: 'none' },
      { ring: 'secret' },
      { ring: 'suggestion' },
      { ring: 'unknown' },
      { cited: true, ring: 'secret' },
      { selected: true, active: true, hovered: true, flagged: true, basicPrivacy: true },
    ];
    for (const patch of states) {
      const mock = makeMockCtx();
      drawConstellationNode(mock.ctx, palette, { ...baseInput, ...patch });
      expect(mock.circleStrokes).toEqual([]);
      expect(mock.setLineDashCalls).toEqual([]);
    }
  });

  it('increases node radius for hovered, selected/cited, and active states', () => {
    const rDefault = getNodeRadiusPx(baseInput);
    const rHovered = getNodeRadiusPx({ ...baseInput, hovered: true });
    const rSelected = getNodeRadiusPx({ ...baseInput, selected: true });
    const rCited = getNodeRadiusPx({ ...baseInput, cited: true });
    const rActive = getNodeRadiusPx({ ...baseInput, active: true });
    const rActiveSelected = getNodeRadiusPx({ ...baseInput, active: true, selected: true });

    expect(rDefault).toBe(11);
    expect(rHovered).toBeGreaterThan(rDefault);
    expect(rSelected).toBeGreaterThan(rHovered);
    expect(rCited).toBe(rSelected);
    expect(rActive).toBeGreaterThan(rSelected);
    expect(rActiveSelected).toBeGreaterThan(rActive);
  });

  it('draws translucent glow layers only for cited/selected/active/hovered and never for privacy rings', () => {
    const clean = makeMockCtx();
    drawConstellationNode(clean.ctx, palette, baseInput);
    expect(clean.fills).toHaveLength(1);
    expect(clean.fills[0].alpha).toBe(1);
    expect(clean.fills[0].fillStyle).toBe(palette.topics[0]);

    const cited = makeMockCtx();
    drawConstellationNode(cited.ctx, palette, { ...baseInput, cited: true });
    expect(cited.fills.filter((f) => f.alpha < 1 && f.fillStyle === palette.cited)).toHaveLength(2);

    const secret = makeMockCtx();
    drawConstellationNode(secret.ctx, palette, { ...baseInput, ring: 'secret' });
    expect(secret.fills.filter((f) => f.alpha < 1)).toHaveLength(0);
    expect(secret.fills.some((f) => f.fillStyle === palette.ring.secret && f.alpha === 1)).toBe(true);

    const suggestion = makeMockCtx();
    drawConstellationNode(suggestion.ctx, palette, { ...baseInput, ring: 'suggestion' });
    expect(suggestion.fills.filter((f) => f.alpha < 1)).toHaveLength(0);
    expect(suggestion.fills.some((f) => f.fillStyle === palette.ring.suggestion && f.alpha === 1)).toBe(true);

    const selected = makeMockCtx();
    drawConstellationNode(selected.ctx, palette, { ...baseInput, selected: true });
    expect(selected.fills.filter((f) => f.alpha < 1 && f.fillStyle === palette.selected)).toHaveLength(2);
  });
});

describe('cursorPhysics', () => {
  it('pushes nodes gently within radius, skips inside core deadzone, and stops past radius', () => {
    const insideDeadzone = computeCursorRepelImpulse(
      10,
      0,
      CURSOR_REPEL_RADIUS_PX,
      CURSOR_CORE_DEADZONE_PX,
      CURSOR_REPEL_STRENGTH_PX
    );
    expect(insideDeadzone).toEqual({ vx: 0, vy: 0 });

    const inRing = computeCursorRepelImpulse(
      40,
      0,
      CURSOR_REPEL_RADIUS_PX,
      CURSOR_CORE_DEADZONE_PX,
      CURSOR_REPEL_STRENGTH_PX
    );
    expect(inRing.vx).toBeGreaterThan(0);
    expect(inRing.vy).toBe(0);

    const beyond = computeCursorRepelImpulse(
      CURSOR_REPEL_RADIUS_PX + 1,
      0,
      CURSOR_REPEL_RADIUS_PX,
      CURSOR_CORE_DEADZONE_PX,
      CURSOR_REPEL_STRENGTH_PX
    );
    expect(beyond).toEqual({ vx: 0, vy: 0 });
  });

  it('skips hovered node, respects isEnabled=false (reduced motion), and springs back on leave', () => {
    let pointer: Point2D | null = { x: 0, y: 0 };
    let enabled = false;
    let hoveredId: string | null = 'hovered';
    const homePositions = new Map<string, Point2D>([
      ['near', { x: 40, y: 0 }],
      ['hovered', { x: 35, y: 0 }],
      ['far', { x: 200, y: 0 }],
    ]);
    const nodes: PhysicsNode[] = [
      { id: 'near', x: 40, y: 0, vx: 0, vy: 0 },
      { id: 'hovered', x: 35, y: 0, vx: 0, vy: 0 },
      { id: 'far', x: 200, y: 0, vx: 0, vy: 0 },
    ];
    const force = createCursorRepelForce({
      getPointer: () => pointer,
      getZoom: () => 1,
      isEnabled: () => enabled,
      getHoveredId: () => hoveredId,
      homePositions,
    });
    force.initialize(nodes);

    // Disabled (e.g. prefers-reduced-motion): zero impulse.
    force(1);
    expect(nodes[0].vx).toBe(0);
    expect(nodes[1].vx).toBe(0);

    // Enabled: pushes 'near' away from pointer, leaves 'hovered' and 'far' untouched.
    enabled = true;
    force(1);
    expect(nodes[0].vx).toBeGreaterThan(0);
    expect(nodes[1].vx).toBe(0);
    expect(nodes[2].vx).toBe(0);

    // Simulate displacement then pointer leaving: home spring pulls 'near' back toward x=40.
    nodes[0].x = 55;
    nodes[0].vx = 0;
    pointer = null;
    hoveredId = null;
    expect(hasDisplacedNodes(nodes, homePositions)).toBe(true);
    force(1);
    expect(nodes[0].vx).toBeLessThan(0);
  });

  it('captures home positions, detects nearby nodes without sqrt, and handles 250 nodes smoothly', () => {
    const nodes: PhysicsNode[] = Array.from({ length: 250 }, (_, i) => ({
      id: 'n-' + i,
      x: (i % 25) * 30,
      y: Math.floor(i / 25) * 30,
      vx: 0,
      vy: 0,
    }));
    const homes = new Map<string, Point2D>();
    captureHomePositions(nodes, homes);
    expect(homes.size).toBe(250);
    expect(hasNodeNearPointer(nodes, { x: 100, y: 100 }, CURSOR_REPEL_RADIUS_PX)).toBe(true);
    expect(hasNodeNearPointer(nodes, { x: -500, y: -500 }, CURSOR_REPEL_RADIUS_PX)).toBe(false);

    const force = createCursorRepelForce({
      getPointer: () => ({ x: 100, y: 100 }),
      getZoom: () => 1,
      isEnabled: () => true,
      getHoveredId: () => null,
      homePositions: homes,
    });
    force.initialize(nodes);
    force(1);
    const movedCount = nodes.filter((n) => (n.vx ?? 0) !== 0 || (n.vy ?? 0) !== 0).length;
    expect(movedCount).toBeGreaterThan(0);
    expect(movedCount).toBeLessThan(30);
  });

  it('wrapForceForCursorMode preserves d3-force methods and skips force ticks during cursor-only mode', () => {
    const calls: number[] = [];
    const initCalls: number[] = [];
    const idCalls: unknown[] = [];
    const linkCalls: unknown[] = [];
    const distanceCalls: number[] = [];

    const orig = ((alpha: number) => {
      calls.push(alpha);
    }) as D3ForceLike;
    orig.initialize = (...args: unknown[]) => {
      initCalls.push(args.length);
    };
    orig.id = (fn: (d: unknown) => unknown) => {
      idCalls.push(fn({ id: 'a' }));
      return orig;
    };
    orig.links = (links: unknown[]) => {
      linkCalls.push(links.length);
      return orig;
    };
    orig.distance = (d: number) => {
      distanceCalls.push(d);
      return orig;
    };

    let cursorOnly = false;
    const wrapped = wrapForceForCursorMode(orig, () => cursorOnly);

    wrapped.initialize?.([], () => 0.5);
    wrapped.id?.((d) => (d as { id: string }).id).links?.([1, 2, 3]);
    wrapped.distance?.(90);

    expect(initCalls).toEqual([2]);
    expect(idCalls).toEqual(['a']);
    expect(linkCalls).toEqual([3]);
    expect(distanceCalls).toEqual([90]);

    wrapped(0.75);
    expect(calls).toEqual([0.75]);

    cursorOnly = true;
    wrapped(0.5);
    expect(calls).toEqual([0.75]);
  });
});

describe('ConstellationLegend popover visibility', () => {
  it('opens on hover, focus, or tap, and closes when dismissed by Escape', () => {
    expect(
      isLegendPopoverOpen({ hovered: false, focused: false, tappedOpen: false, dismissedByEsc: false })
    ).toBe(false);
    expect(
      isLegendPopoverOpen({ hovered: true, focused: false, tappedOpen: false, dismissedByEsc: false })
    ).toBe(true);
    expect(
      isLegendPopoverOpen({ hovered: false, focused: true, tappedOpen: false, dismissedByEsc: false })
    ).toBe(true);
    expect(
      isLegendPopoverOpen({ hovered: false, focused: false, tappedOpen: true, dismissedByEsc: false })
    ).toBe(true);
    expect(
      isLegendPopoverOpen({ hovered: true, focused: true, tappedOpen: true, dismissedByEsc: true })
    ).toBe(false);
  });
});

describe('filterCitedHighlightIds', () => {
  it('keeps partial citations and clears whole-vault summarize-all citations', () => {
    const nodes = ['m1', 'm2', 'm3', 'm4', 'm-flagged'];
    const flagged = new Set(['m-flagged']);

    expect(filterCitedHighlightIds(nodes, flagged, [])).toEqual([]);
    expect(filterCitedHighlightIds(nodes, flagged, ['m2', 'm4', 'm2', 'missing'])).toEqual(['m2', 'm4']);
    expect(filterCitedHighlightIds(nodes, flagged, ['m1', 'm2', 'm3', 'm4'])).toEqual([]);
    expect(filterCitedHighlightIds(['only-one'], new Set(), ['only-one'])).toEqual(['only-one']);
  });
});

describe('isEdgeHighlighted', () => {
  const ids = Array.from({ length: 12 }, (_, i) => 'n' + i);
  const edges = ids.flatMap((a, i) => ids.slice(i + 1).map((b) => [a, b] as const));
  const lit = (active: string | null, cited: string[]) =>
    edges.filter(([a, b]) => isEdgeHighlighted(a, b, active, new Set(cited), ids.length));

  it('lights only the clicked node edges, even when 11 of 12 notes are cited', () => {
    const result = lit('n3', ids.slice(0, 11));
    expect(result).toHaveLength(11);
    expect(result.every((edge) => edge.includes('n3'))).toBe(true);
  });

  it('lights cited edges only for a small cited set with no node clicked', () => {
    expect(lit(null, ids.slice(0, 11))).toEqual([]);
    expect(lit(null, ids.slice(0, 6))).toEqual([]);
    expect(lit(null, ['n0'])).toHaveLength(11);
    expect(lit(null, ids.slice(0, 5)).length).toBeGreaterThan(0);
  });
});
