// Edge path functions with React Flow's names, arguments and return shape
// ([path, labelX, labelY, offsetX, offsetY]), so edge components port over.
//
// Adapted from xyflow (@xyflow/system 0.0.84 / @xyflow/react), MIT License,
// Copyright (c) 2019-2025 webkid GmbH. Full text: licenses/xyflow-LICENSE.

import { Point, Position } from './types';

export type PathResult = [path: string, labelX: number, labelY: number, offsetX: number, offsetY: number];

export interface PathParams {
  sourceX: number;
  sourceY: number;
  sourcePosition?: Position;
  targetX: number;
  targetY: number;
  targetPosition?: Position;
}

export function getBezierEdgeCenter(p: {
  sourceX: number;
  sourceY: number;
  targetX: number;
  targetY: number;
  sourceControlX: number;
  sourceControlY: number;
  targetControlX: number;
  targetControlY: number;
}): [number, number, number, number] {
  // The curve at t = 0.5: not the arc-length middle, but close and cheap.
  const centerX = p.sourceX * 0.125 + p.sourceControlX * 0.375 + p.targetControlX * 0.375 + p.targetX * 0.125;
  const centerY = p.sourceY * 0.125 + p.sourceControlY * 0.375 + p.targetControlY * 0.375 + p.targetY * 0.125;
  return [centerX, centerY, Math.abs(centerX - p.sourceX), Math.abs(centerY - p.sourceY)];
}

/** Middle of a straight line between the two ends (used by straight and simple step edges). */
export function getEdgeCenter(p: { sourceX: number; sourceY: number; targetX: number; targetY: number }): [number, number, number, number] {
  const xOffset = Math.abs(p.targetX - p.sourceX) / 2;
  const centerX = p.targetX < p.sourceX ? p.targetX + xOffset : p.targetX - xOffset;
  const yOffset = Math.abs(p.targetY - p.sourceY) / 2;
  const centerY = p.targetY < p.sourceY ? p.targetY + yOffset : p.targetY - yOffset;
  return [centerX, centerY, xOffset, yOffset];
}

function calculateControlOffset(distance: number, curvature: number): number {
  if (distance >= 0) return 0.5 * distance;
  return curvature * 25 * Math.sqrt(-distance);
}

function getControlWithCurvature(pos: Position, x1: number, y1: number, x2: number, y2: number, c: number): Point {
  switch (pos) {
    case 'left':
      return { x: x1 - calculateControlOffset(x1 - x2, c), y: y1 };
    case 'right':
      return { x: x1 + calculateControlOffset(x2 - x1, c), y: y1 };
    case 'top':
      return { x: x1, y: y1 - calculateControlOffset(y1 - y2, c) };
    case 'bottom':
      return { x: x1, y: y1 + calculateControlOffset(y2 - y1, c) };
  }
}

function cubic(p: PathParams, sc: Point, tc: Point): PathResult {
  const [labelX, labelY, offsetX, offsetY] = getBezierEdgeCenter({
    sourceX: p.sourceX,
    sourceY: p.sourceY,
    targetX: p.targetX,
    targetY: p.targetY,
    sourceControlX: sc.x,
    sourceControlY: sc.y,
    targetControlX: tc.x,
    targetControlY: tc.y,
  });
  return [`M${p.sourceX},${p.sourceY} C${sc.x},${sc.y} ${tc.x},${tc.y} ${p.targetX},${p.targetY}`, labelX, labelY, offsetX, offsetY];
}

/** React Flow's default edge: control points leave along each handle's side, further when the ends face away. */
export function getBezierPath(p: PathParams & { curvature?: number }): PathResult {
  const sp = p.sourcePosition ?? 'bottom';
  const tp = p.targetPosition ?? 'top';
  const c = p.curvature ?? 0.25;
  const sc = getControlWithCurvature(sp, p.sourceX, p.sourceY, p.targetX, p.targetY, c);
  const tc = getControlWithCurvature(tp, p.targetX, p.targetY, p.sourceX, p.sourceY, c);
  return cubic(p, sc, tc);
}

function getControl(pos: Position, x1: number, y1: number, x2: number, y2: number): Point {
  if (pos === 'left' || pos === 'right') return { x: 0.5 * (x1 + x2), y: y1 };
  return { x: x1, y: 0.5 * (y1 + y2) };
}

/** Bezier whose control points sit halfway between the ends (React Flow's `simplebezier`). */
export function getSimpleBezierPath(p: PathParams): PathResult {
  const sp = p.sourcePosition ?? 'bottom';
  const tp = p.targetPosition ?? 'top';
  const sc = getControl(sp, p.sourceX, p.sourceY, p.targetX, p.targetY);
  const tc = getControl(tp, p.targetX, p.targetY, p.sourceX, p.sourceY);
  return cubic(p, sc, tc);
}

export function getStraightPath(p: PathParams): PathResult {
  const [labelX, labelY, offsetX, offsetY] = getEdgeCenter(p);
  return [`M ${p.sourceX},${p.sourceY}L ${p.targetX},${p.targetY}`, labelX, labelY, offsetX, offsetY];
}

// ── Step / smooth step ──

const HANDLE_DIRECTIONS: Record<Position, Point> = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
};

type Axis = 'x' | 'y';

function getDirection(source: Point, sourcePosition: Position, target: Point): Point {
  if (sourcePosition === 'left' || sourcePosition === 'right') {
    return source.x < target.x ? { x: 1, y: 0 } : { x: -1, y: 0 };
  }
  return source.y < target.y ? { x: 0, y: 1 } : { x: 0, y: -1 };
}

const distance = (a: Point, b: Point) => Math.sqrt((b.x - a.x) ** 2 + (b.y - a.y) ** 2);

/** Whether b lies on the straight segment from a to c (b === c included). */
const isBetween = (a: Point, b: Point, c: Point) =>
  (a.x === b.x && b.x === c.x && (b.y - a.y) * (c.y - b.y) >= 0) || (a.y === b.y && b.y === c.y && (b.x - a.x) * (c.x - b.x) >= 0);

/**
 * Corner points of an orthogonal route between two handles. Not a real
 * orthogonal router, but fast and what React Flow uses for step edges.
 */
function getPoints(args: {
  source: Point;
  sourcePosition: Position;
  target: Point;
  targetPosition: Position;
  center: { x?: number; y?: number };
  offset: number;
  stepPosition: number;
}): [Point[], number, number, number, number] {
  const { source, sourcePosition, target, targetPosition, center, offset, stepPosition } = args;
  const sourceDir = HANDLE_DIRECTIONS[sourcePosition];
  const targetDir = HANDLE_DIRECTIONS[targetPosition];
  const sourceGapped = { x: source.x + sourceDir.x * offset, y: source.y + sourceDir.y * offset };
  const targetGapped = { x: target.x + targetDir.x * offset, y: target.y + targetDir.y * offset };
  const dir = getDirection(sourceGapped, sourcePosition, targetGapped);
  const dirAccessor: Axis = dir.x !== 0 ? 'x' : 'y';
  const currDir = dir[dirAccessor];

  let points: Point[] = [];
  let centerX: number;
  let centerY: number;
  const sourceGapOffset = { x: 0, y: 0 };
  const targetGapOffset = { x: 0, y: 0 };
  const [, , defaultOffsetX, defaultOffsetY] = getEdgeCenter({
    sourceX: source.x,
    sourceY: source.y,
    targetX: target.x,
    targetY: target.y,
  });

  if (sourceDir[dirAccessor] * targetDir[dirAccessor] === -1) {
    // Opposite handle sides, the usual case.
    if (dirAccessor === 'x') {
      centerX = center.x ?? sourceGapped.x + (targetGapped.x - sourceGapped.x) * stepPosition;
      centerY = center.y ?? (sourceGapped.y + targetGapped.y) / 2;
    } else {
      centerX = center.x ?? (sourceGapped.x + targetGapped.x) / 2;
      centerY = center.y ?? sourceGapped.y + (targetGapped.y - sourceGapped.y) * stepPosition;
    }
    //    --->
    //    |
    // >---
    const verticalSplit = [
      { x: centerX, y: sourceGapped.y },
      { x: centerX, y: targetGapped.y },
    ];
    //    |
    //  ---
    //  |
    const horizontalSplit = [
      { x: sourceGapped.x, y: centerY },
      { x: targetGapped.x, y: centerY },
    ];
    if (sourceDir[dirAccessor] === currDir) {
      points = dirAccessor === 'x' ? verticalSplit : horizontalSplit;
    } else {
      points = dirAccessor === 'x' ? horizontalSplit : verticalSplit;
    }
  } else {
    // sourceTarget: x from source, y from target; targetSource: the other way round.
    const sourceTarget = [{ x: sourceGapped.x, y: targetGapped.y }];
    const targetSource = [{ x: targetGapped.x, y: sourceGapped.y }];
    if (dirAccessor === 'x') {
      points = sourceDir.x === currDir ? targetSource : sourceTarget;
    } else {
      points = sourceDir.y === currDir ? sourceTarget : targetSource;
    }

    if (sourcePosition === targetPosition) {
      // Same side (e.g. right -> right) closer than the offset: the extra point
      // and the gapped end would overlap, so pull the end in.
      const diff = Math.abs(source[dirAccessor] - target[dirAccessor]);
      if (diff <= offset) {
        const gapOffset = Math.min(offset - 1, offset - diff);
        if (sourceDir[dirAccessor] === currDir) {
          sourceGapOffset[dirAccessor] = (sourceGapped[dirAccessor] > source[dirAccessor] ? -1 : 1) * gapOffset;
        } else {
          targetGapOffset[dirAccessor] = (targetGapped[dirAccessor] > target[dirAccessor] ? -1 : 1) * gapOffset;
        }
      }
    }

    if (sourcePosition !== targetPosition) {
      // Mixed sides like right -> bottom.
      const opposite: Axis = dirAccessor === 'x' ? 'y' : 'x';
      const isSameDir = sourceDir[dirAccessor] === targetDir[opposite];
      const sourceGtTargetOppo = sourceGapped[opposite] > targetGapped[opposite];
      const sourceLtTargetOppo = sourceGapped[opposite] < targetGapped[opposite];
      const flipSourceTarget =
        (sourceDir[dirAccessor] === 1 && ((!isSameDir && sourceGtTargetOppo) || (isSameDir && sourceLtTargetOppo))) ||
        (sourceDir[dirAccessor] !== 1 && ((!isSameDir && sourceLtTargetOppo) || (isSameDir && sourceGtTargetOppo)));
      if (flipSourceTarget) points = dirAccessor === 'x' ? sourceTarget : targetSource;
    }

    const sourceGapPoint = { x: sourceGapped.x + sourceGapOffset.x, y: sourceGapped.y + sourceGapOffset.y };
    const targetGapPoint = { x: targetGapped.x + targetGapOffset.x, y: targetGapped.y + targetGapOffset.y };
    const maxXDistance = Math.max(Math.abs(sourceGapPoint.x - points[0].x), Math.abs(targetGapPoint.x - points[0].x));
    const maxYDistance = Math.max(Math.abs(sourceGapPoint.y - points[0].y), Math.abs(targetGapPoint.y - points[0].y));
    // Put the label on the longest segment.
    if (maxXDistance >= maxYDistance) {
      centerX = (sourceGapPoint.x + targetGapPoint.x) / 2;
      centerY = points[0].y;
    } else {
      centerX = points[0].x;
      centerY = (sourceGapPoint.y + targetGapPoint.y) / 2;
    }
  }

  const gappedSource = { x: sourceGapped.x + sourceGapOffset.x, y: sourceGapped.y + sourceGapOffset.y };
  const gappedTarget = { x: targetGapped.x + targetGapOffset.x, y: targetGapped.y + targetGapOffset.y };
  const pathPoints: Point[] = [];
  for (const point of [source, gappedSource, ...points, gappedTarget, target]) {
    const [a, b] = pathPoints.slice(-2);
    // Drop b when the path runs straight through it, or it would shrink the next corner's bend.
    if (b && isBetween(a, b, point)) pathPoints.pop();
    pathPoints.push(point);
  }
  return [pathPoints, centerX, centerY, defaultOffsetX, defaultOffsetY];
}

function getBend(a: Point, b: Point, c: Point, size: number): string {
  const bendSize = Math.min(distance(a, b) / 2, distance(b, c) / 2, size);
  const { x, y } = b;
  if ((a.x === x && x === c.x) || (a.y === y && y === c.y)) return `L${x} ${y}`;
  if (a.y === y) {
    // first segment is horizontal
    const xDir = a.x < c.x ? -1 : 1;
    const yDir = a.y < c.y ? 1 : -1;
    return `L ${x + bendSize * xDir},${y}Q ${x},${y} ${x},${y + bendSize * yDir}`;
  }
  const xDir = a.x < c.x ? 1 : -1;
  const yDir = a.y < c.y ? -1 : 1;
  return `L ${x},${y + bendSize * yDir}Q ${x},${y} ${x + bendSize * xDir},${y}`;
}

/** Horizontal and vertical segments with rounded corners (`borderRadius` 0 gives React Flow's `step`). */
export function getSmoothStepPath(
  p: PathParams & { borderRadius?: number; centerX?: number; centerY?: number; offset?: number; stepPosition?: number },
): PathResult {
  const [points, labelX, labelY, offsetX, offsetY] = getPoints({
    source: { x: p.sourceX, y: p.sourceY },
    sourcePosition: p.sourcePosition ?? 'bottom',
    target: { x: p.targetX, y: p.targetY },
    targetPosition: p.targetPosition ?? 'top',
    center: { x: p.centerX, y: p.centerY },
    offset: p.offset ?? 20,
    stepPosition: p.stepPosition ?? 0.5,
  });
  const radius = p.borderRadius ?? 5;
  let path = `M${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length - 1; i++) path += getBend(points[i - 1], points[i], points[i + 1], radius);
  path += `L${points[points.length - 1].x} ${points[points.length - 1].y}`;
  return [path, labelX, labelY, offsetX, offsetY];
}
