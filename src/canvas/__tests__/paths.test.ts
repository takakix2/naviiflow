import { describe, expect, it } from 'vitest';
import { getBezierPath, getSimpleBezierPath, getSmoothStepPath, getStraightPath } from '../paths';
import { Position } from '../types';

/** All coordinate pairs in a path string, in order. */
function points(path: string): [number, number][] {
  const nums = path.match(/-?\d+(\.\d+)?/g)!.map(Number);
  const out: [number, number][] = [];
  for (let i = 0; i < nums.length; i += 2) out.push([nums[i], nums[i + 1]]);
  return out;
}

/** Every step from one point to the next is horizontal or vertical. */
function isOrthogonal(path: string): boolean {
  const p = points(path);
  return p.every((pt, i) => i === 0 || pt[0] === p[i - 1][0] || pt[1] === p[i - 1][1]);
}

const ends = (sx: number, sy: number, sp: Position, tx: number, ty: number, tp: Position) => ({
  sourceX: sx,
  sourceY: sy,
  sourcePosition: sp,
  targetX: tx,
  targetY: ty,
  targetPosition: tp,
});

describe('getBezierPath (React Flow default)', () => {
  it('pulls control points half the distance when the ends face each other', () => {
    expect(getBezierPath(ends(0, 0, 'right', 100, 0, 'left')).slice(0, 3)).toEqual(['M0,0 C50,0 50,0 100,0', 50, 0]);
  });

  it('curves outward by curvature × 25 × √distance when they face away', () => {
    // 0.25 * 25 * sqrt(100) = 62.5
    const [path, labelX] = getBezierPath(ends(100, 0, 'right', 0, 0, 'left'));
    expect(path).toBe('M100,0 C162.5,0 -62.5,0 0,0');
    expect(labelX).toBe(50);
  });

  it('defaults to leaving at the bottom and entering at the top', () => {
    expect(getBezierPath({ sourceX: 0, sourceY: 0, targetX: 0, targetY: 100 })[0]).toBe('M0,0 C0,50 0,50 0,100');
  });
});

describe('getSimpleBezierPath', () => {
  it('puts both control points halfway', () => {
    expect(getSimpleBezierPath(ends(0, 0, 'right', 100, 50, 'left')).slice(0, 3)).toEqual(['M0,0 C50,0 50,50 100,50', 50, 25]);
  });
});

describe('getStraightPath', () => {
  it('draws a line with the label in the middle', () => {
    expect(getStraightPath(ends(0, 0, 'right', 100, 50, 'left')).slice(0, 3)).toEqual(['M 0,0L 100,50', 50, 25]);
  });
});

describe('getSmoothStepPath', () => {
  it('step (radius 0): right -> left goes across, down, across', () => {
    const [path, labelX, labelY] = getSmoothStepPath({ ...ends(0, 0, 'right', 100, 50, 'left'), borderRadius: 0 });
    expect(isOrthogonal(path)).toBe(true);
    const p = points(path);
    expect(p[0]).toEqual([0, 0]);
    expect(p.at(-1)).toEqual([100, 50]);
    // the vertical run sits halfway between the gapped ends (20 and 80)
    expect(p.some(([x, y]) => x === 50 && y === 0)).toBe(true);
    expect(p.some(([x, y]) => x === 50 && y === 50)).toBe(true);
    expect([labelX, labelY]).toEqual([50, 25]);
  });

  it('rounds the corners by borderRadius', () => {
    const [path] = getSmoothStepPath(ends(0, 0, 'right', 100, 50, 'left'));
    expect(path).toContain('L 45,0Q 50,0 50,5');
  });

  it.each([
    ['facing away', ends(100, 0, 'right', 0, 0, 'left')],
    ['right -> top', ends(0, 0, 'right', 100, 100, 'top')],
    ['bottom -> left, target above', ends(0, 100, 'bottom', 100, 0, 'left')],
    ['same side, close', ends(0, 0, 'right', 10, 50, 'right')],
    ['same side, far', ends(0, 0, 'top', 200, 30, 'top')],
  ] as const)('%s: only horizontal and vertical runs, from end to end', (_name, e) => {
    const [path] = getSmoothStepPath({ ...e, borderRadius: 0 });
    expect(isOrthogonal(path)).toBe(true);
    const p = points(path);
    expect(p[0]).toEqual([e.sourceX, e.sourceY]);
    expect(p.at(-1)).toEqual([e.targetX, e.targetY]);
  });

  it('leaves the source along its side by the offset before turning', () => {
    const [path] = getSmoothStepPath({ ...ends(100, 0, 'right', 0, 0, 'left'), borderRadius: 0, offset: 20 });
    expect(points(path)[1]).toEqual([120, 0]);
  });
});
