import { describe, expect, it } from 'vitest';
import { resizeRect } from '../resize';
import { snapDrag, snapResize } from '../snap';

describe('snapDrag', () => {
  it('moves the grabbed node so its corner lands on the grid', () => {
    // From (5, 3), dragged by (20, 30): would be at (25, 33), snaps to (32, 32) on a 16 grid.
    expect(snapDrag({ x: 5, y: 3 }, 20, 30, [16, 16])).toEqual({ x: 27, y: 29 });
  });

  it('uses each axis its own spacing', () => {
    expect(snapDrag({ x: 0, y: 0 }, 13, 13, [10, 20])).toEqual({ x: 10, y: 20 });
  });

  it('does not move until the nearest grid point changes', () => {
    expect(snapDrag({ x: 0, y: 0 }, 7, -7, [16, 16])).toEqual({ x: 0, y: 0 });
  });
});

describe('snapResize', () => {
  const start = { x: 10, y: 10, width: 100, height: 50 };
  const limits = { minWidth: 10, minHeight: 10, maxWidth: Infinity, maxHeight: Infinity, keepAspectRatio: false };

  it('puts the dragged right and bottom sides on the grid, the others stay', () => {
    const d = snapResize(start, 'bottom-right', 25, 3, [16, 16]);
    // Right side 110 + 25 = 135 -> 128; bottom 60 + 3 = 63 -> 64.
    expect(resizeRect(start, 'bottom-right', d.x, d.y, limits)).toEqual({ x: 10, y: 10, width: 118, height: 54 });
  });

  it('puts the dragged left side on the grid and keeps the right side where it was', () => {
    const d = snapResize(start, 'left', -5, 40, [16, 16]);
    // Left side 10 - 5 = 5 -> 0; a line on the left does not move vertically.
    expect(d.y).toBe(40);
    expect(resizeRect(start, 'left', d.x, d.y, limits)).toEqual({ x: 0, y: 10, width: 110, height: 50 });
  });
});
