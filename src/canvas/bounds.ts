import { nodeRect, Rect } from './selection';
import { boundsOf } from './toolbar';
import { FlowNode } from './types';

/** The rectangle around these nodes in world coordinates (React Flow's `getNodesBounds`). Empty: all zero. */
export function getNodesBounds(nodes: readonly FlowNode[]): Rect {
  return boundsOf(nodes.map(nodeRect)) ?? { x: 0, y: 0, width: 0, height: 0 };
}

function overlapArea(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * Whether a node's rectangle meets `area` (React Flow's rule): with `partially`, any overlap with
 * area (touching edges do not count); without, the node lies entirely inside.
 */
export function rectIntersects(rect: Rect, area: Rect, partially = true): boolean {
  const overlap = overlapArea(rect, area);
  return partially ? overlap > 0 : overlap >= rect.width * rect.height && rect.width * rect.height > 0;
}

/** The nodes that meet `area`, leaving out the one with `excludeId` (React Flow's `getIntersectingNodes`). */
export function intersectingNodes(nodes: readonly FlowNode[], area: Rect, partially = true, excludeId?: string): FlowNode[] {
  return nodes.filter((n) => n.id !== excludeId && rectIntersects(nodeRect(n), area, partially));
}
