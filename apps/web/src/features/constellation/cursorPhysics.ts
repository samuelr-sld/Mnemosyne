import type { NodeObject } from 'react-force-graph-2d';

export const CURSOR_REPEL_RADIUS_PX = 72;
export const CURSOR_CORE_DEADZONE_PX = 18;
export const CURSOR_REPEL_STRENGTH_PX = 2.4;
export const CURSOR_MAX_DISPLACEMENT_PX = 22;
export const CURSOR_HOME_SPRING_K = 0.1;
export const CURSOR_REHEAT_COOLDOWN_MS = 400;
export const CURSOR_HOME_EPSILON = 0.05;

export interface D3ForceLike {
  (alpha: number): void;
  initialize?: (...args: unknown[]) => void;
  distance?: (d: number) => D3ForceLike;
  strength?: (s: number) => D3ForceLike;
  distanceMax?: (m: number) => D3ForceLike;
  id?: (fn: (d: unknown) => unknown) => D3ForceLike;
  links?: (links: unknown[]) => D3ForceLike;
}

/**
 * Wrap a d3-force (`link` or `charge`) so it skips full-graph layout forces during cursor-only
 * reheats while preserving all chained configuration methods (`.id`, `.links`, `.distance`, etc.).
 */
export function wrapForceForCursorMode<T extends D3ForceLike>(
  orig: T,
  isCursorOnly: () => boolean
): T {
  const wrapped = ((alpha: number) => {
    if (isCursorOnly()) {
      return;
    }
    orig(alpha);
  }) as T;
  Object.assign(wrapped, orig);
  return wrapped;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface PhysicsNode extends NodeObject {
  id?: string | number;
  x?: number;
  y?: number;
  vx?: number;
  vy?: number;
  fx?: number;
  fy?: number;
}

export interface CursorForceState {
  getPointer: () => Point2D | null;
  getZoom: () => number;
  isEnabled: () => boolean;
  getHoveredId: () => string | null;
  homePositions: Map<string, Point2D>;
}

export interface CursorForceFn {
  (alpha: number): void;
  initialize: (nodes: PhysicsNode[]) => void;
}

/**
 * Compute a smooth cursor repulsion velocity impulse in graph coordinates.
 * Nodes inside `innerGraph` (click/hover core) receive zero push so targeting stays steady.
 */
export function computeCursorRepelImpulse(
  dx: number,
  dy: number,
  radiusGraph: number,
  innerGraph: number,
  strengthGraph: number
): { vx: number; vy: number } {
  const distSq = dx * dx + dy * dy;
  if (distSq >= radiusGraph * radiusGraph || distSq <= 1e-8) {
    return { vx: 0, vy: 0 };
  }
  const dist = Math.sqrt(distSq);
  if (dist <= innerGraph) {
    return { vx: 0, vy: 0 };
  }
  const u = Math.min(1, (dist - innerGraph) / Math.max(1e-4, innerGraph * 0.75));
  const innerRamp = u * u * (3 - 2 * u);
  const outerFalloff = (1 - dist / radiusGraph) ** 2;
  const mag = strengthGraph * outerFalloff * innerRamp * 2.2;
  return {
    vx: (dx / dist) * mag,
    vy: (dy / dist) * mag,
  };
}

/** Fast squared-distance check for whether any unpinned node is within cursor influence. */
export function hasNodeNearPointer(
  nodes: readonly PhysicsNode[],
  pointer: Point2D,
  radiusGraph: number
): boolean {
  const radiusSq = radiusGraph * radiusGraph;
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (node.x === undefined || node.y === undefined || !Number.isFinite(node.x) || !Number.isFinite(node.y)) {
      continue;
    }
    const dx = node.x - pointer.x;
    const dy = node.y - pointer.y;
    if (dx * dx + dy * dy < radiusSq) {
      return true;
    }
  }
  return false;
}

/** Record settled node positions so cursor repulsion gently springs back to them. */
export function captureHomePositions(
  nodes: readonly PhysicsNode[],
  targetMap: Map<string, Point2D>
): void {
  targetMap.clear();
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (
      node.id !== undefined &&
      node.x !== undefined &&
      node.y !== undefined &&
      Number.isFinite(node.x) &&
      Number.isFinite(node.y)
    ) {
      targetMap.set(String(node.id), { x: node.x, y: node.y });
    }
  }
}

/** Return true if any node is still meaningfully offset from its captured home position. */
export function hasDisplacedNodes(
  nodes: readonly PhysicsNode[],
  homeMap: ReadonlyMap<string, Point2D>,
  epsilon = CURSOR_HOME_EPSILON
): boolean {
  const epsSq = epsilon * epsilon;
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (node.id === undefined || node.x === undefined || node.y === undefined) {
      continue;
    }
    const home = homeMap.get(String(node.id));
    if (!home) {
      continue;
    }
    const dx = node.x - home.x;
    const dy = node.y - home.y;
    if (dx * dx + dy * dy > epsSq) {
      return true;
    }
  }
  return false;
}

/**
 * Custom d3-force that gently nudges nearby nodes away from the pointer and springs them
 * back toward their settled positions without fighting drag, hover, or reduced motion.
 */
export function createCursorRepelForce(state: CursorForceState): CursorForceFn {
  let simNodes: PhysicsNode[] = [];

  const force: CursorForceFn = (_alpha: number) => {
    if (!state.isEnabled() || simNodes.length === 0) {
      return;
    }
    const rawZoom = state.getZoom();
    const scale = Number.isFinite(rawZoom) && rawZoom > 0 ? rawZoom : 1;
    const radiusGraph = CURSOR_REPEL_RADIUS_PX / scale;
    const radiusSq = radiusGraph * radiusGraph;
    const innerGraph = CURSOR_CORE_DEADZONE_PX / scale;
    const strengthGraph = CURSOR_REPEL_STRENGTH_PX / scale;
    const maxDispGraph = CURSOR_MAX_DISPLACEMENT_PX / scale;

    const pointer = state.getPointer();
    const hoveredId = state.getHoveredId();

    for (let i = 0; i < simNodes.length; i++) {
      const node = simNodes[i];
      if (node.fx !== undefined && node.fx !== null) {
        continue;
      }
      if (node.fy !== undefined && node.fy !== null) {
        continue;
      }
      const nx = node.x;
      const ny = node.y;
      if (nx === undefined || ny === undefined || !Number.isFinite(nx) || !Number.isFinite(ny)) {
        continue;
      }
      const id = node.id !== undefined ? String(node.id) : '';
      const home = id ? state.homePositions.get(id) : undefined;

      if (home) {
        const homeDx = home.x - nx;
        const homeDy = home.y - ny;
        if (Math.abs(homeDx) > CURSOR_HOME_EPSILON || Math.abs(homeDy) > CURSOR_HOME_EPSILON) {
          node.vx = (node.vx ?? 0) + homeDx * CURSOR_HOME_SPRING_K;
          node.vy = (node.vy ?? 0) + homeDy * CURSOR_HOME_SPRING_K;
        }
      }

      if (pointer && id !== hoveredId) {
        const dx = nx - pointer.x;
        const dy = ny - pointer.y;
        if (dx * dx + dy * dy < radiusSq) {
          const impulse = computeCursorRepelImpulse(dx, dy, radiusGraph, innerGraph, strengthGraph);
          if (impulse.vx !== 0 || impulse.vy !== 0) {
            let damp = 1;
            if (home) {
              const dispDist = Math.hypot(nx - home.x, ny - home.y);
              damp = Math.max(0, 1 - dispDist / maxDispGraph);
            }
            node.vx = (node.vx ?? 0) + impulse.vx * damp;
            node.vy = (node.vy ?? 0) + impulse.vy * damp;
          }
        }
      }
    }
  };

  force.initialize = (nodes: PhysicsNode[]) => {
    simNodes = nodes;
  };

  return force;
}
