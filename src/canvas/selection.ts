import { nodeSize } from './geometry';
import { FlowEdge, FlowNode, Point } from './types';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 'full': the node lies entirely inside the box. 'partial': the box touches the node. As React Flow's `SelectionMode`. */
export const SelectionMode = { Full: 'full', Partial: 'partial' } as const;
export type SelectionMode = (typeof SelectionMode)[keyof typeof SelectionMode];

/** The rectangle spanned by two corners, whichever way the box was dragged. */
export function rectFromPoints(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  };
}

export function nodeRect(node: FlowNode): Rect {
  const size = nodeSize(node);
  return { x: node.position.x, y: node.position.y, width: size.width, height: size.height };
}

function contains(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

/** Touching counts (shared edges overlap with zero area). */
function intersects(a: Rect, b: Rect): boolean {
  return a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;
}

/**
 * Ids of the nodes the box selects, in node order. Rect is in world coordinates. `modeOf` gives a
 * node a mode of its own (undefined: `mode`).
 */
export function nodesInRect(
  nodes: readonly FlowNode[],
  rect: Rect,
  mode: SelectionMode,
  modeOf?: (node: FlowNode) => SelectionMode | undefined,
): string[] {
  return nodes.filter((n) => ((modeOf?.(n) ?? mode) === 'full' ? contains : intersects)(rect, nodeRect(n))).map((n) => n.id);
}

/** Edges whose two ends are both among `nodeIds` — the edges a box selection picks up. */
export function edgesBetween(edges: readonly FlowEdge[], nodeIds: ReadonlySet<string>): string[] {
  return edges.filter((e) => nodeIds.has(e.source) && nodeIds.has(e.target)).map((e) => e.id);
}
