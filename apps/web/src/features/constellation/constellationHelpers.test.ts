import { describe, expect, it } from 'vitest';
import type { Graph, GraphNode } from '@hybrid/contracts';
import {
  clampPanCenter,
  clampZoom,
  classifyConstellationNode,
  classifyPrivacyRing,
  groupTopics,
  TOPIC_COLOR_COUNT,
  cloneGraphForForce,
  computeConstellationFitView,
  computeLabelFontSize,
  CONSTELLATION_FIT_MAX_ZOOM,
  CONSTELLATION_FIT_MIN_ZOOM,
  CONSTELLATION_FIT_PADDING_PX,
  CONSTELLATION_LABEL_SCREEN_PX,
  getNodeNeighbors,
  summarizeGraph,
  truncateNodeLabel,
} from './constellationHelpers';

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
