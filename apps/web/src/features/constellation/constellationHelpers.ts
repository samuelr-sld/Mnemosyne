import type { Detection, Graph, GraphLink, GraphNode, Suggestion } from '@hybrid/contracts';

export type ConstellationNodeGroup = 'typed' | 'file' | 'link' | 'extension';

export const CONSTELLATION_GROUP_ORDER: readonly ConstellationNodeGroup[] = [
  'typed',
  'file',
  'link',
  'extension',
];

export const CONSTELLATION_GROUP_LABEL: Record<ConstellationNodeGroup, string> = {
  typed: 'Typed or code',
  file: 'File',
  link: 'Saved link',
  extension: 'Extension capture',
};

/** Classify a memory node into its spec 8.2 source/channel color group. */
export function classifyConstellationNode(
  node: Pick<GraphNode, 'type' | 'channel'>
): ConstellationNodeGroup {
  if (node.channel === 'extension' || node.type === 'selection' || node.type === 'web_page') {
    return 'extension';
  }
  if (node.type === 'pdf' || node.type === 'text_file') {
    return 'file';
  }
  if (node.type === 'link') {
    return 'link';
  }
  return 'typed';
}

/**
 * Deep-copy nodes and links before passing to react-force-graph-2d,
 * which mutates link source/target strings into node object references.
 */
export function cloneGraphForForce(graph: Graph): {
  nodes: GraphNode[];
  links: GraphLink[];
} {
  return {
    nodes: graph.nodes.map((node) => ({ ...node })),
    links: graph.links.map((link) => ({ source: link.source, target: link.target })),
  };
}

/** Return unique neighbor nodes for `nodeId` from an undirected graph, checking both ends of each link. */
export function getNodeNeighbors(graph: Graph, nodeId: string): GraphNode[] {
  const neighborIds = new Set<string>();
  for (const link of graph.links) {
    if (link.source === nodeId && link.target !== nodeId) {
      neighborIds.add(link.target);
    } else if (link.target === nodeId && link.source !== nodeId) {
      neighborIds.add(link.source);
    }
  }
  return graph.nodes.filter((node) => neighborIds.has(node.id));
}

export interface GraphSummary {
  nodeCount: number;
  linkCount: number;
  isolatedCount: number;
  rulesOnlyCount: number;
  highlightedCount: number;
  activeHighlightedIds: string[];
}

/** Summarize node/link counts, rules_only count, isolated nodes, and valid Last-Ask highlights. */
export function summarizeGraph(graph: Graph, highlightedIds: readonly string[]): GraphSummary {
  const nodeIds = new Set(graph.nodes.map((n) => n.id));
  const linkedIds = new Set<string>();
  for (const link of graph.links) {
    linkedIds.add(link.source);
    linkedIds.add(link.target);
  }

  let isolatedCount = 0;
  let rulesOnlyCount = 0;
  for (const node of graph.nodes) {
    if (!linkedIds.has(node.id)) {
      isolatedCount++;
    }
    if (node.protection === 'rules_only') {
      rulesOnlyCount++;
    }
  }

  const seenHighlight = new Set<string>();
  const activeHighlightedIds: string[] = [];
  for (const id of highlightedIds) {
    if (nodeIds.has(id) && !seenHighlight.has(id)) {
      seenHighlight.add(id);
      activeHighlightedIds.push(id);
    }
  }

  return {
    nodeCount: graph.nodes.length,
    linkCount: graph.links.length,
    isolatedCount,
    rulesOnlyCount,
    highlightedCount: activeHighlightedIds.length,
    activeHighlightedIds,
  };
}

/** Truncate a sanitized node label cleanly onto a single line for canvas rendering. */
export function truncateNodeLabel(label: string, maxLen = 28): string {
  const collapsed = label.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= maxLen) {
    return collapsed;
  }
  if (maxLen <= 3) {
    return collapsed.slice(0, Math.max(0, maxLen));
  }
  return collapsed.slice(0, maxLen - 3).trimEnd() + '...';
}

export const CONSTELLATION_FIT_PADDING_PX = 56;
export const CONSTELLATION_FIT_MAX_ZOOM = 2;
export const CONSTELLATION_FIT_MIN_ZOOM = 0.25;
export const CONSTELLATION_LABEL_SCREEN_PX = 12;

export interface GraphBbox {
  x: [number, number];
  y: [number, number];
}

export interface ConstellationFitView {
  centerX: number;
  centerY: number;
  zoom: number;
}

/**
 * Compute camera center and bounded zoom to fit the graph bounding box inside
 * the canvas with padding, capping zoom so 1 or 2 nodes do not fill the viewport.
 */
export function computeConstellationFitView(
  bbox: GraphBbox | null | undefined,
  width: number,
  height: number,
  options?: {
    padding?: number;
    minZoom?: number;
    maxZoom?: number;
  }
): ConstellationFitView | null {
  if (!bbox || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return null;
  }
  const [minX, maxX] = bbox.x;
  const [minY, maxY] = bbox.y;
  if (
    !Number.isFinite(minX) ||
    !Number.isFinite(maxX) ||
    !Number.isFinite(minY) ||
    !Number.isFinite(maxY)
  ) {
    return null;
  }
  const padding = Math.max(0, options?.padding ?? CONSTELLATION_FIT_PADDING_PX);
  const minZoom = options?.minZoom ?? CONSTELLATION_FIT_MIN_ZOOM;
  const maxZoom = options?.maxZoom ?? CONSTELLATION_FIT_MAX_ZOOM;
  const safePaddingX = Math.min(padding, Math.max(0, (width - 1) / 2));
  const safePaddingY = Math.min(padding, Math.max(0, (height - 1) / 2));
  const availW = Math.max(1, width - safePaddingX * 2);
  const availH = Math.max(1, height - safePaddingY * 2);
  const spanX = Math.max(1e-6, Math.abs(maxX - minX));
  const spanY = Math.max(1e-6, Math.abs(maxY - minY));
  const rawZoom = Math.min(availW / spanX, availH / spanY);
  const zoom = Math.max(minZoom, Math.min(maxZoom, rawZoom));
  return {
    centerX: (minX + maxX) / 2,
    centerY: (minY + maxY) / 2,
    zoom,
  };
}

/**
 * Where a released pan should spring back to, or null when the view centre is still over the notes.
 */
export function clampPanCenter(
  center: { x: number; y: number },
  bbox: GraphBbox | null | undefined
): { x: number; y: number } | null {
  if (!bbox) {
    return null;
  }
  const x = Math.min(bbox.x[1], Math.max(bbox.x[0], center.x));
  const y = Math.min(bbox.y[1], Math.max(bbox.y[0], center.y));
  return x === center.x && y === center.y ? null : { x, y };
}

/** Where a zoom stretched past a limit should spring back to, or null when it is within the limits. */
export function clampZoom(zoom: number, min: number, max: number): number | null {
  const clamped = Math.min(max, Math.max(min, zoom));
  return clamped === zoom ? null : clamped;
}

/** Return the canvas font size in graph coordinates so labels render at a fixed screen pixel size. */
export function computeLabelFontSize(
  globalScale: number,
  screenPx = CONSTELLATION_LABEL_SCREEN_PX
): number {
  const safeScale = Number.isFinite(globalScale) && globalScale > 0 ? globalScale : 1;
  return screenPx / safeScale;
}

/** "Has secrets" categories as approved by Sam on 2026-11-28. Emails and phones stay out. */
export const SECRET_CATEGORIES: ReadonlySet<string> = new Set([
  'api_key',
  'token',
  'private_key',
  'connection_string',
  'env_secret',
  'payment_card',
  'tin',
  'philsys',
  'id_number',
]);

/** 'unknown': the privacy reads failed, so the map must not claim there is nothing to review. */
export type PrivacyRing = 'secret' | 'suggestion' | 'none' | 'unknown';

export const PRIVACY_RING_LABEL: Record<PrivacyRing, string> = {
  secret: 'Has secrets',
  suggestion: 'Possible private info',
  none: 'Nothing to review',
  unknown: 'Not checked',
};

export function classifyPrivacyRing(
  detections: readonly Pick<Detection, 'category'>[],
  suggestions: readonly Pick<Suggestion, 'status'>[]
): PrivacyRing {
  if (detections.some((d) => SECRET_CATEGORIES.has(d.category))) {
    return 'secret';
  }
  return suggestions.some((s) => s.status === 'pending') ? 'suggestion' : 'none';
}

export const TOPIC_COLOR_COUNT = 5; // FE-1 has five cluster colours for both themes

export interface TopicGroup {
  index: number; // 0 to TOPIC_COLOR_COUNT - 1; TOPIC_COLOR_COUNT is "Other"
  name: string; // the sanitized label of the group's most linked node
}

export interface TopicGrouping {
  topicById: Map<string, number>;
  groups: TopicGroup[];
}

/**
 * Display-only topic clusters from the similarity links (label propagation). Deterministic: nodes are visited in
 * id order and ties keep the current label, else take the smallest. Names come from GraphNode.label only.
 */
export function groupTopics(graph: Graph): TopicGrouping {
  const ids = graph.nodes.map((n) => n.id).sort();
  const neighbors = new Map<string, string[]>(ids.map((id) => [id, []]));
  for (const { source, target } of graph.links) {
    if (source !== target && neighbors.has(source) && neighbors.has(target)) {
      neighbors.get(source)!.push(target);
      neighbors.get(target)!.push(source);
    }
  }
  const labelOfNode = new Map(ids.map((id) => [id, id]));
  for (let round = 0; round < 10; round++) {
    let changed = false;
    for (const id of ids) {
      const counts = new Map<string, number>();
      for (const other of neighbors.get(id)!) {
        const label = labelOfNode.get(other)!;
        counts.set(label, (counts.get(label) ?? 0) + 1);
      }
      if (counts.size === 0) {
        continue;
      }
      const top = Math.max(...counts.values());
      if (counts.get(labelOfNode.get(id)!) === top) {
        continue;
      }
      labelOfNode.set(id, [...counts.keys()].filter((k) => counts.get(k) === top).sort()[0]);
      changed = true;
    }
    if (!changed) {
      break;
    }
  }

  const members = new Map<string, string[]>();
  for (const id of ids) {
    const key = labelOfNode.get(id)!;
    members.set(key, [...(members.get(key) ?? []), id]);
  }
  const ranked = [...members.values()].sort((a, b) => b.length - a.length || a[0].localeCompare(b[0]));
  const nameById = new Map(graph.nodes.map((n) => [n.id, n.label]));
  const topicById = new Map<string, number>();
  const groups: TopicGroup[] = [];
  ranked.forEach((group, rank) => {
    // A note with no links is not a topic of its own.
    const index = rank < TOPIC_COLOR_COUNT && group.length > 1 ? rank : TOPIC_COLOR_COUNT;
    for (const id of group) {
      topicById.set(id, index);
    }
    if (index < TOPIC_COLOR_COUNT) {
      const hub = [...group].sort(
        (a, b) => neighbors.get(b)!.length - neighbors.get(a)!.length || a.localeCompare(b)
      )[0];
      groups.push({ index, name: nameById.get(hub)! });
    }
  });
  if ([...topicById.values()].includes(TOPIC_COLOR_COUNT)) {
    groups.push({ index: TOPIC_COLOR_COUNT, name: 'Other' });
  }
  return { topicById, groups };
}

/**
 * Filter Ask citation highlights for the map. A whole-vault answer cites every unflagged note,
 * so drop the highlight then instead of lighting up the entire graph.
 */
export function filterCitedHighlightIds(
  nodeIds: readonly string[],
  flaggedIds: ReadonlySet<string>,
  highlightedIds: readonly string[]
): string[] {
  if (highlightedIds.length === 0 || nodeIds.length === 0) {
    return [];
  }
  const nodeSet = new Set(nodeIds);
  const matched: string[] = [];
  const seen = new Set<string>();
  for (const id of highlightedIds) {
    if (nodeSet.has(id) && !seen.has(id)) {
      seen.add(id);
      matched.push(id);
    }
  }
  if (matched.length === 0) {
    return [];
  }
  let unflaggedCount = 0;
  for (const id of nodeIds) {
    if (!flaggedIds.has(id)) {
      unflaggedCount += 1;
    }
  }
  if (unflaggedCount >= 2 && matched.length >= unflaggedCount) {
    return [];
  }
  return matched;
}

/**
 * Whether a map edge is drawn highlighted. With a note clicked, only its own edges are. Otherwise the cited notes'
 * edges are, but only for a small cited set: a large one would light nearly the whole map.
 */
export function isEdgeHighlighted(
  source: string,
  target: string,
  activeNodeId: string | null,
  citedIds: ReadonlySet<string>,
  nodeCount: number
): boolean {
  if (activeNodeId !== null) {
    return source === activeNodeId || target === activeNodeId;
  }
  const isSmallSet = citedIds.size <= 5 || citedIds.size < nodeCount / 2;
  return isSmallSet && (citedIds.has(source) || citedIds.has(target));
}
