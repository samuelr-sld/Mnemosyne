import { describe, expect, it } from 'vitest';
import type { Graph, GraphNode } from '@hybrid/contracts';
import {
  classifyConstellationNode,
  cloneGraphForForce,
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
