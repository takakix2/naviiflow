import { Rect } from './selection';

/** A corner grabs both sides it touches; a line grabs one side. */
export type ResizeControl = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'top' | 'right' | 'bottom' | 'left';

export const RESIZE_CORNERS: readonly ResizeControl[] = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
export const RESIZE_LINES: readonly ResizeControl[] = ['top', 'right', 'bottom', 'left'];

export interface ResizeLimits {
  minWidth: number;
  minHeight: number;
  maxWidth: number;
  maxHeight: number;
  keepAspectRatio: boolean;
}

/** Which of `width` / `height` a control changes (React Flow's `setAttributes`). */
export function resizedAttributes(control: ResizeControl, keepAspectRatio: boolean): true | 'width' | 'height' {
  if (keepAspectRatio) return true;
  if (control === 'left' || control === 'right') return 'width';
  if (control === 'top' || control === 'bottom') return 'height';
  return true;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/**
 * The node's new rectangle after dragging `control` by (dx, dy) world units
 * from `start`. The side opposite the control stays put, including when a
 * limit stops the resize.
 */
export function resizeRect(start: Rect, control: ResizeControl, dx: number, dy: number, limits: ResizeLimits): Rect {
  const left = control === 'left' || control.endsWith('-left');
  const right = control === 'right' || control.endsWith('-right');
  const top = control === 'top' || control.startsWith('top-');
  const bottom = control === 'bottom' || control.startsWith('bottom-');

  let width = start.width + (right ? dx : left ? -dx : 0);
  let height = start.height + (bottom ? dy : top ? -dy : 0);

  if (limits.keepAspectRatio && start.width > 0 && start.height > 0) {
    const horizontalOnly = (left || right) && !(top || bottom);
    const verticalOnly = (top || bottom) && !(left || right);
    const sw = width / start.width;
    const sh = height / start.height;
    // A line drives the scale from its own axis; a corner from whichever moved more.
    let scale = horizontalOnly ? sw : verticalOnly ? sh : Math.abs(sw - 1) >= Math.abs(sh - 1) ? sw : sh;
    const minScale = Math.max(limits.minWidth / start.width, limits.minHeight / start.height);
    const maxScale = Math.min(limits.maxWidth / start.width, limits.maxHeight / start.height);
    scale = clamp(scale, minScale, Math.max(minScale, maxScale));
    width = start.width * scale;
    height = start.height * scale;
  } else {
    width = clamp(width, limits.minWidth, Math.max(limits.minWidth, limits.maxWidth));
    height = clamp(height, limits.minHeight, Math.max(limits.minHeight, limits.maxHeight));
  }

  return {
    x: left ? start.x + start.width - width : start.x,
    y: top ? start.y + start.height - height : start.y,
    width,
    height,
  };
}
