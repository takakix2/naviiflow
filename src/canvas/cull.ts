import type { Point } from './types';
import type { Rect } from './selection';

/**
 * Hiding what is off screen (`hideOffscreenElements`). The world area kept visible is the screen
 * plus a margin, and it is only recomputed once the screen leaves it: a pan or a wheel inside the
 * margin re-tests nothing, so the culling costs nothing per frame of motion.
 */

/** Margin on each side, as a share of the screen's width / height. */
export const CULL_MARGIN = 0.5;

/**
 * Once the kept area has grown this many times larger than a fresh one would be (after zooming in),
 * it is recomputed so the culling keeps hiding something.
 */
const MAX_AREA_RATIO = 4;

function expand(rect: Rect, margin: number): Rect {
  const dx = rect.width * margin;
  const dy = rect.height * margin;
  return { x: rect.x - dx, y: rect.y - dy, width: rect.width + 2 * dx, height: rect.height + 2 * dy };
}

function contains(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

/**
 * The world area to keep visible for this screen (world coordinates). Returns `prev` itself while
 * the screen is still inside it and it has not become far too large, so a memo can tell nothing moved.
 */
export function keptArea(screen: Rect, prev: Rect | null, margin = CULL_MARGIN): Rect {
  const fresh = expand(screen, margin);
  if (prev && contains(prev, screen) && prev.width * prev.height <= fresh.width * fresh.height * MAX_AREA_RATIO) {
    return prev;
  }
  return fresh;
}

/** Touching counts. */
export function overlaps(a: Rect, b: Rect): boolean {
  return a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;
}

/**
 * A box that holds an edge drawn between two points. Curves bulge past their ends (a bezier's
 * control points sit out from each handle), so the box is padded by a share of the span.
 */
export function edgeBox(start: Point, end: Point): Rect {
  const pad = 0.25 * (Math.abs(end.x - start.x) + Math.abs(end.y - start.y)) + 50;
  const x = Math.min(start.x, end.x) - pad;
  const y = Math.min(start.y, end.y) - pad;
  return {
    x,
    y,
    width: Math.abs(end.x - start.x) + 2 * pad,
    height: Math.abs(end.y - start.y) + 2 * pad,
  };
}
