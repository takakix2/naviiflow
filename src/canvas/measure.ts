import { HandleBounds, HandleType, Position } from './types';

const POSITIONS: readonly Position[] = ['top', 'right', 'bottom', 'left'];

/**
 * Measure every handle inside a node element, relative to the node's top-left
 * corner, in world units. Screen rects include the canvas zoom, so dividing
 * the difference by `zoom` undoes it; this works whatever element the handle
 * is nested in.
 */
export function measureHandles(nodeEl: HTMLElement, zoom: number): HandleBounds[] {
  const nodeRect = nodeEl.getBoundingClientRect();
  const out: HandleBounds[] = [];
  for (const el of nodeEl.querySelectorAll<HTMLElement>('[data-handle-type]')) {
    const type = el.dataset.handleType as HandleType;
    const position = el.dataset.handlePosition as Position;
    if ((type !== 'source' && type !== 'target') || !POSITIONS.includes(position)) continue;
    const r = el.getBoundingClientRect();
    out.push({
      id: el.dataset.handleId ?? null,
      type,
      position,
      x: (r.left - nodeRect.left) / zoom,
      y: (r.top - nodeRect.top) / zoom,
      width: r.width / zoom,
      height: r.height / zoom,
      connectable: el.dataset.handleConnectable !== 'false',
    });
  }
  return out;
}
