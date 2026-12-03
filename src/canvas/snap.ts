import { Rect } from './selection';
import { ResizeControl } from './resize';
import { Point } from './types';

/** Spacing of the grid nodes snap to, in canvas units: [x, y] (React Flow's `snapGrid`). */
export type SnapGrid = [number, number];

// `|| 0`: a small negative value rounds to -0, which equals 0 but is printed and compared as -0.
const snap = (value: number, step: number) => (step > 0 ? Math.round(value / step) * step || 0 : value);

/**
 * The drag movement that puts the grabbed node's top-left corner on the grid. The same movement is
 * given to every node dragged with it, so a selection keeps its arrangement (React Flow snaps each
 * node on its own, which can pull a group out of shape).
 */
export function snapDrag(grabbedStart: Point, dx: number, dy: number, grid: SnapGrid): Point {
  return {
    x: snap(grabbedStart.x + dx, grid[0]) - grabbedStart.x,
    y: snap(grabbedStart.y + dy, grid[1]) - grabbedStart.y,
  };
}

/** The resize movement that puts each side being dragged on the grid (the others do not move). */
export function snapResize(start: Rect, control: ResizeControl, dx: number, dy: number, grid: SnapGrid): Point {
  const left = control === 'left' || control.endsWith('-left');
  const right = control === 'right' || control.endsWith('-right');
  const top = control === 'top' || control.startsWith('top-');
  const bottom = control === 'bottom' || control.startsWith('bottom-');
  const edgeX = left ? start.x : right ? start.x + start.width : null;
  const edgeY = top ? start.y : bottom ? start.y + start.height : null;
  return {
    x: edgeX === null ? dx : snap(edgeX + dx, grid[0]) - edgeX,
    y: edgeY === null ? dy : snap(edgeY + dy, grid[1]) - edgeY,
  };
}
