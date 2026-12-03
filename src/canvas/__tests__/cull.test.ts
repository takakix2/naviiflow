import { describe, expect, it } from 'vitest';
import { edgeBox, keptArea, overlaps } from '../cull';

const screen = { x: 0, y: 0, width: 800, height: 600 };

describe('keptArea', () => {
  it('is the screen with half a screen of margin on each side', () => {
    expect(keptArea(screen, null)).toEqual({ x: -400, y: -300, width: 1600, height: 1200 });
  });

  it('stays the same object while the screen moves inside it', () => {
    const first = keptArea(screen, null);
    expect(keptArea({ ...screen, x: 350, y: -250 }, first)).toBe(first);
  });

  it('is recomputed once the screen leaves it', () => {
    const first = keptArea(screen, null);
    const moved = keptArea({ ...screen, x: 500 }, first);
    expect(moved).not.toBe(first);
    expect(moved).toEqual({ x: 100, y: -300, width: 1600, height: 1200 });
  });

  it('is recomputed after zooming in far enough that it would hide nothing', () => {
    const first = keptArea(screen, null);
    // A quarter of the size on screen: the old area is 16 times a fresh one.
    const zoomedIn = { x: 300, y: 225, width: 200, height: 150 };
    expect(keptArea(zoomedIn, first)).toEqual({ x: 200, y: 150, width: 400, height: 300 });
    // Twice the zoom keeps it (4 times the area is still within bounds).
    expect(keptArea({ x: 200, y: 150, width: 400, height: 300 }, first)).toBe(first);
  });
});

describe('overlaps', () => {
  it('counts touching as overlapping', () => {
    expect(overlaps({ x: 0, y: 0, width: 10, height: 10 }, { x: 10, y: 10, width: 5, height: 5 })).toBe(true);
    expect(overlaps({ x: 0, y: 0, width: 10, height: 10 }, { x: 11, y: 0, width: 5, height: 5 })).toBe(false);
  });
});

describe('edgeBox', () => {
  it('covers both ends with room for the curve to bulge', () => {
    const box = edgeBox({ x: 0, y: 0 }, { x: 400, y: 100 });
    // pad = 0.25 * (400 + 100) + 50 = 175
    expect(box).toEqual({ x: -175, y: -175, width: 750, height: 450 });
  });

  it('is the same whichever way the edge runs', () => {
    expect(edgeBox({ x: 400, y: 100 }, { x: 0, y: 0 })).toEqual(edgeBox({ x: 0, y: 0 }, { x: 400, y: 100 }));
  });
});
