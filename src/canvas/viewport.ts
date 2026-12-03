import { Rect } from './selection';
import { Viewport } from './types';

export const clampZoom = (zoom: number, min: number, max: number) => Math.min(Math.max(zoom, min), max);

/**
 * The viewport that shows `bounds` centred in a `width` × `height` canvas,
 * leaving `padding` (a fraction of the bounds) around it, within the zoom
 * limits. Same rule as React Flow's `getViewportForBounds`.
 */
export function getViewportForBounds(
  bounds: Rect,
  width: number,
  height: number,
  minZoom: number,
  maxZoom: number,
  padding: number,
): Viewport {
  const xZoom = bounds.width > 0 ? width / (bounds.width * (1 + padding)) : Infinity;
  const yZoom = bounds.height > 0 ? height / (bounds.height * (1 + padding)) : Infinity;
  const raw = Math.min(xZoom, yZoom);
  const zoom = clampZoom(Number.isFinite(raw) ? raw : 1, minZoom, maxZoom);
  const centerX = bounds.x + bounds.width / 2;
  const centerY = bounds.y + bounds.height / 2;
  return { x: width / 2 - centerX * zoom, y: height / 2 - centerY * zoom, zoom };
}

/** Zoom to `zoom` keeping the canvas point (cx, cy) — in canvas pixels — where it is. */
export function zoomAround(vp: Viewport, zoom: number, cx: number, cy: number): Viewport {
  const worldX = (cx - vp.x) / vp.zoom;
  const worldY = (cy - vp.y) / vp.zoom;
  return { zoom, x: cx - worldX * zoom, y: cy - worldY * zoom };
}

/**
 * Viewport for a two-finger pinch. `a0` / `b0` are where the fingers went down (canvas pixels) with
 * the viewport `start`; `a` / `b` are where they are now. The world point under the first midpoint
 * stays under the current midpoint, so the fingers zoom and pan at once; the zoom follows the
 * distance between them, within the limits.
 */
export function pinchViewport(
  start: Viewport,
  a0: { x: number; y: number },
  b0: { x: number; y: number },
  a: { x: number; y: number },
  b: { x: number; y: number },
  min: number,
  max: number,
): Viewport {
  const d0 = Math.hypot(b0.x - a0.x, b0.y - a0.y);
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  const zoom = d0 > 0 ? clampZoom((start.zoom * d) / d0, min, max) : start.zoom;
  const m0 = { x: (a0.x + b0.x) / 2, y: (a0.y + b0.y) / 2 };
  const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const worldX = (m0.x - start.x) / start.zoom;
  const worldY = (m0.y - start.y) / start.zoom;
  return { zoom, x: m.x - worldX * zoom, y: m.y - worldY * zoom };
}

export const easeCubicInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/**
 * Viewport part-way from `a` to `b`. The zoom is interpolated in log space
 * and the pan so that the world point in the middle of the canvas moves in a
 * straight line, which keeps a zoom-and-pan from swinging sideways.
 */
export function interpolateViewport(a: Viewport, b: Viewport, t: number, width: number, height: number): Viewport {
  const zoom = Math.exp(Math.log(a.zoom) + (Math.log(b.zoom) - Math.log(a.zoom)) * t);
  const ca = { x: (width / 2 - a.x) / a.zoom, y: (height / 2 - a.y) / a.zoom };
  const cb = { x: (width / 2 - b.x) / b.zoom, y: (height / 2 - b.y) / b.zoom };
  const cx = ca.x + (cb.x - ca.x) * t;
  const cy = ca.y + (cb.y - ca.y) * t;
  return { zoom, x: width / 2 - cx * zoom, y: height / 2 - cy * zoom };
}
