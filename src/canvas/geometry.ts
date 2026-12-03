import { FlowNode, HandleBounds, HandleType, Point, Position, Size, Viewport } from './types';

export function screenToWorld(screen: Point, containerRect: DOMRect, vp: Viewport): Point {
  return {
    x: (screen.x - containerRect.left - vp.x) / vp.zoom,
    y: (screen.y - containerRect.top - vp.y) / vp.zoom,
  };
}

export function zoomAtPoint(
  vp: Viewport,
  cursorScreen: Point,
  containerRect: DOMRect,
  zoomFactor: number,
  minZoom = 0.1,
  maxZoom = 4.0,
): Viewport {
  const nextZoom = Math.min(Math.max(vp.zoom * zoomFactor, minZoom), maxZoom);
  const worldBefore = screenToWorld(cursorScreen, containerRect, vp);

  return {
    zoom: nextZoom,
    x: cursorScreen.x - containerRect.left - worldBefore.x * nextZoom,
    y: cursorScreen.y - containerRect.top - worldBefore.y * nextZoom,
  };
}

function numericStyle(node: FlowNode, key: 'width' | 'height'): number | undefined {
  const v = node.style?.[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

/** Size the node was given (`width` / `height`, else a numeric `style`). Undefined = size to content. */
export function declaredSize(node: FlowNode): Partial<Size> {
  return {
    width: node.width ?? numericStyle(node, 'width'),
    height: node.height ?? numericStyle(node, 'height'),
  };
}

/** Size used for geometry: what the DOM measured, else what was declared, else 0. */
export function nodeSize(node: FlowNode): Size {
  const declared = declaredSize(node);
  return {
    width: node.measured?.width ?? declared.width ?? 0,
    height: node.measured?.height ?? declared.height ?? 0,
  };
}

export const OPPOSITE_POSITION: Record<Position, Position> = {
  left: 'right',
  right: 'left',
  top: 'bottom',
  bottom: 'top',
};

export interface EdgeEnd {
  point: Point;
  position: Position;
}

/**
 * The point on a handle an edge attaches to: its centre. React Flow uses the
 * middle of the handle's outer side instead; with handles centred on the node
 * border and hidden (as diagram apps often do) that leaves a visible gap between the
 * edge and the node, so naviiflow deliberately differs here. Saved data is
 * unaffected.
 */
export function handleAnchor(b: HandleBounds): Point {
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

/**
 * Pick the handle an edge end refers to. Without an id, an end takes a handle
 * of its own type — the one without an id first, else the first of that type
 * (React Flow looks only among the source handles for a source end) — and
 * only then any handle, which loose mode needs (every handle may be a source).
 */
export function findHandle(
  bounds: readonly HandleBounds[],
  handleId: string | null | undefined,
  wanted: HandleType,
): HandleBounds | undefined {
  if (handleId != null) return bounds.find((b) => b.id === handleId);
  return (
    bounds.find((b) => b.id === null && b.type === wanted) ??
    bounds.find((b) => b.type === wanted) ??
    bounds.find((b) => b.id === null) ??
    bounds[0]
  );
}

/**
 * Where an edge meets a node. Before the handle has been measured (or when the
 * node has no such handle) the edge goes to the node's middle, leaving on the
 * `fallback` side, so edges still draw.
 */
export function getEdgeEnd(
  node: FlowNode,
  bounds: readonly HandleBounds[],
  handleId: string | null | undefined,
  wanted: HandleType,
  fallback: Position,
): EdgeEnd {
  const handle = findHandle(bounds, handleId, wanted);
  if (!handle) {
    const size = nodeSize(node);
    return {
      point: { x: node.position.x + size.width / 2, y: node.position.y + size.height / 2 },
      position: fallback,
    };
  }
  const local = handleAnchor(handle);
  return {
    point: { x: node.position.x + local.x, y: node.position.y + local.y },
    position: handle.position,
  };
}
