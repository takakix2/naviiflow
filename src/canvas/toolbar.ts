// Placement of a node toolbar in screen space.
// Adapted from xyflow's getNodeToolbarTransform (@xyflow/system 0.0.84), MIT
// License, Copyright (c) 2019-2025 webkid GmbH (licenses/xyflow-LICENSE).

import { Rect } from './selection';
import { Position, Viewport } from './types';

export type ToolbarAlign = 'start' | 'center' | 'end';

/**
 * CSS transform that puts a toolbar `offset` screen pixels outside the side
 * `position` of `nodeRect` (world units), aligned along that side.
 */
export function getNodeToolbarTransform(
  nodeRect: Rect,
  viewport: Viewport,
  position: Position,
  offset: number,
  align: ToolbarAlign,
): string {
  const alignmentOffset = align === 'start' ? 0 : align === 'end' ? 1 : 0.5;
  let pos = [
    (nodeRect.x + nodeRect.width * alignmentOffset) * viewport.zoom + viewport.x,
    nodeRect.y * viewport.zoom + viewport.y - offset,
  ];
  // then shift by the toolbar's own size, in %
  let shift = [-100 * alignmentOffset, -100];
  switch (position) {
    case 'right':
      pos = [
        (nodeRect.x + nodeRect.width) * viewport.zoom + viewport.x + offset,
        (nodeRect.y + nodeRect.height * alignmentOffset) * viewport.zoom + viewport.y,
      ];
      shift = [0, -100 * alignmentOffset];
      break;
    case 'bottom':
      pos[1] = (nodeRect.y + nodeRect.height) * viewport.zoom + viewport.y + offset;
      shift[1] = 0;
      break;
    case 'left':
      pos = [
        nodeRect.x * viewport.zoom + viewport.x - offset,
        (nodeRect.y + nodeRect.height * alignmentOffset) * viewport.zoom + viewport.y,
      ];
      shift = [-100, -100 * alignmentOffset];
      break;
  }
  return `translate(${pos[0]}px, ${pos[1]}px) translate(${shift[0]}%, ${shift[1]}%)`;
}

/** Smallest rectangle holding all of `rects`. */
export function boundsOf(rects: readonly Rect[]): Rect | null {
  if (rects.length === 0) return null;
  let x1 = Infinity;
  let y1 = Infinity;
  let x2 = -Infinity;
  let y2 = -Infinity;
  for (const r of rects) {
    x1 = Math.min(x1, r.x);
    y1 = Math.min(y1, r.y);
    x2 = Math.max(x2, r.x + r.width);
    y2 = Math.max(y2, r.y + r.height);
  }
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}
