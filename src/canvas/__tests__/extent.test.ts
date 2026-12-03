import { describe, expect, it } from 'vitest';
import { clampGroupMove, constrainViewport, CoordinateExtent } from '../extent';
import { FlowNode } from '../types';

const box = (id: string, x: number, y: number, extent?: CoordinateExtent): FlowNode => ({
  id,
  position: { x, y },
  width: 100,
  height: 50,
  data: {},
  ...(extent ? { extent } : {}),
});

describe('extents', () => {
  const world: CoordinateExtent = [
    [0, 0],
    [1000, 1000],
  ];

  it('constrainViewport leaves a view inside the extent alone, and pushes one that shows past it back', () => {
    const inside = { x: -100, y: -100, zoom: 1 };
    expect(constrainViewport(inside, 400, 300, world)).toBe(inside);
    // Showing world x from -50: moved so the left edge is the extent's.
    expect(constrainViewport({ x: 50, y: -100, zoom: 1 }, 400, 300, world)).toEqual({ x: 0, y: -100, zoom: 1 });
    // Past the right / bottom edge.
    expect(constrainViewport({ x: -700, y: -800, zoom: 1 }, 400, 300, world)).toEqual({ x: -600, y: -700, zoom: 1 });
    // At zoom 2 the extent spans 2000 screen px.
    expect(constrainViewport({ x: -1700, y: 0, zoom: 2 }, 400, 300, world)).toEqual({ x: -1600, y: 0, zoom: 2 });
  });

  it('centres an extent smaller than the screen', () => {
    // 1000 world px at zoom 0.2 = 200 screen px in a 400 px screen: 100 px each side.
    expect(constrainViewport({ x: 0, y: 0, zoom: 0.2 }, 400, 300, world)).toEqual({ x: 100, y: 50, zoom: 0.2 });
  });

  it("clampGroupMove stops the group as one at the border, and a node's own extent wins", () => {
    const group = [
      { node: box('a', 0, 0), from: { x: 0, y: 0 } },
      { node: box('b', 800, 0), from: { x: 800, y: 0 } },
    ];
    // b can go 100 more to the right before its right side (800 + 100 + 100) hits 1000.
    expect(clampGroupMove(group, 500, 0, world)).toEqual({ x: 100, y: 0 });
    expect(clampGroupMove(group, -50, 30, world)).toEqual({ x: 0, y: 30 });
    expect(clampGroupMove(group, 500, 0, undefined)).toEqual({ x: 500, y: 0 });
    const own = [
      {
        node: box('c', 0, 0, [
          [0, 0],
          [200, 200],
        ]),
        from: { x: 0, y: 0 },
      },
    ];
    expect(clampGroupMove(own, 500, 500, world)).toEqual({ x: 100, y: 150 });
  });
});
