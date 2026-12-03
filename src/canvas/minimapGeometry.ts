// Minimap geometry. The viewBox and mask follow React Flow's MiniMap
// (@xyflow/react), MIT License, Copyright (c) 2019-2025 webkid GmbH
// (licenses/xyflow-LICENSE).

import { Rect } from './selection';
import { Size, Viewport } from './types';

/** The part of the world the canvas shows, in world coordinates. */
export function viewportRect(vp: Viewport, canvas: Size): Rect {
  return { x: -vp.x / vp.zoom, y: -vp.y / vp.zoom, width: canvas.width / vp.zoom, height: canvas.height / vp.zoom };
}

export interface MinimapView extends Rect {
  /** World units per minimap pixel, before the padding (React Flow's viewScale). */
  viewScale: number;
  /** Padding around the content, in world units. */
  offset: number;
}

/**
 * The minimap's viewBox: `bounds` (nodes and the visible area together)
 * scaled to fit `element` keeping its shape, centred, with `offsetScale`
 * minimap pixels of padding.
 */
export function minimapView(bounds: Rect, element: Size, offsetScale: number): MinimapView {
  const scaledWidth = bounds.width / element.width;
  const scaledHeight = bounds.height / element.height;
  const viewScale = Math.max(scaledWidth, scaledHeight);
  const viewWidth = viewScale * element.width;
  const viewHeight = viewScale * element.height;
  const offset = offsetScale * viewScale;
  return {
    x: bounds.x - (viewWidth - bounds.width) / 2 - offset,
    y: bounds.y - (viewHeight - bounds.height) / 2 - offset,
    width: viewWidth + offset * 2,
    height: viewHeight + offset * 2,
    viewScale,
    offset,
  };
}

/**
 * World units per screen pixel of the rendered minimap. The viewBox keeps the
 * element's shape, so one ratio holds for both axes; it includes the padding,
 * which React Flow's pan handler leaves out (that makes the box lag the
 * pointer by a few percent there).
 */
export function minimapPixelScale(view: MinimapView, element: Size): number {
  return Math.max(view.width / element.width, view.height / element.height);
}

/** The whole minimap with the visible area cut out (fill-rule evenodd). */
export function minimapMaskPath(view: MinimapView, visible: Rect): string {
  const o = view.offset;
  return (
    `M${view.x - o},${view.y - o}h${view.width + o * 2}v${view.height + o * 2}h${-view.width - o * 2}z` +
    `M${visible.x},${visible.y}h${visible.width}v${visible.height}h${-visible.width}z`
  );
}

/** How much one wheel event zooms (React Flow's minimap: 2^(-deltaY · k · zoomStep)). */
export function minimapWheelFactor(e: { deltaY: number; deltaMode: number; ctrlKey: boolean }, zoomStep: number, isMac: boolean): number {
  const k = e.deltaMode === 1 ? 0.05 : e.deltaMode ? 1 : 0.002;
  const pinch = e.ctrlKey && isMac ? 10 : 1;
  return Math.pow(2, -e.deltaY * k * zoomStep * pinch);
}
