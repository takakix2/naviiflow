import { nodeSize } from './geometry';
import { FlowNode, Point, Viewport } from './types';

/** Top-left and bottom-right corners in world coordinates (React Flow's `CoordinateExtent`). */
export type CoordinateExtent = [[number, number], [number, number]];

/**
 * The viewport moved the least so the visible world stays inside `extent` (d3-zoom's
 * `translateExtent`, which React Flow uses). When the extent is smaller than the screen on an
 * axis, the extent is centred on that axis.
 */
export function constrainViewport(vp: Viewport, width: number, height: number, extent: CoordinateExtent): Viewport {
  const [[x0, y0], [x1, y1]] = extent;
  // Visible world: [(0 - vp.x) / zoom, (width - vp.x) / zoom] on x; distances past each side, in screen px.
  const dx0 = -vp.x - x0 * vp.zoom;
  const dx1 = width - vp.x - x1 * vp.zoom;
  const dy0 = -vp.y - y0 * vp.zoom;
  const dy1 = height - vp.y - y1 * vp.zoom;
  const shiftX = dx1 > dx0 ? (dx0 + dx1) / 2 : Math.min(0, dx0) || Math.max(0, dx1);
  const shiftY = dy1 > dy0 ? (dy0 + dy1) / 2 : Math.min(0, dy0) || Math.max(0, dy1);
  if (shiftX === 0 && shiftY === 0) return vp;
  return { x: vp.x + shiftX, y: vp.y + shiftY, zoom: vp.zoom };
}

/**
 * How far a group of nodes may move, from where each started, so every one stays inside its
 * extent (its own `extent` when it is an array, else `nodeExtent`). The group keeps its shape:
 * the move is clamped as one, as React Flow does for a multi-node drag.
 */
export function clampGroupMove(
  nodes: readonly { node: FlowNode; from: Point }[],
  dx: number,
  dy: number,
  nodeExtent: CoordinateExtent | undefined,
): Point {
  let minDx = -Infinity;
  let maxDx = Infinity;
  let minDy = -Infinity;
  let maxDy = Infinity;
  for (const { node, from } of nodes) {
    const extent = Array.isArray(node.extent) ? node.extent : nodeExtent;
    if (!extent) continue;
    const { width, height } = nodeSize(node);
    const [[x0, y0], [x1, y1]] = extent;
    minDx = Math.max(minDx, x0 - from.x);
    maxDx = Math.min(maxDx, x1 - width - from.x);
    minDy = Math.max(minDy, y0 - from.y);
    maxDy = Math.min(maxDy, y1 - height - from.y);
  }
  const clamp = (v: number, lo: number, hi: number) => (lo > hi ? lo : Math.min(Math.max(v, lo), hi));
  return { x: clamp(dx, minDx, maxDx), y: clamp(dy, minDy, maxDy) };
}
