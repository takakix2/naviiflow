import { describe, expect, it } from 'vitest';
import { pinchViewport } from '../viewport';

describe('pinchViewport', () => {
  const start = { x: 0, y: 0, zoom: 1 };

  it('zooms with the distance between the fingers, keeping the point between them in place', () => {
    const vp = pinchViewport(start, { x: 300, y: 300 }, { x: 400, y: 300 }, { x: 250, y: 300 }, { x: 450, y: 300 }, 0.1, 4);
    expect(vp).toEqual({ x: -350, y: -300, zoom: 2 });
  });

  it('pans when both fingers move together', () => {
    const vp = pinchViewport(start, { x: 100, y: 100 }, { x: 200, y: 100 }, { x: 130, y: 150 }, { x: 230, y: 150 }, 0.1, 4);
    expect(vp).toEqual({ x: 30, y: 50, zoom: 1 });
  });

  it('stays within the zoom limits, still keeping the midpoint under the fingers', () => {
    const vp = pinchViewport(start, { x: 100, y: 0 }, { x: 110, y: 0 }, { x: 0, y: 0 }, { x: 210, y: 0 }, 0.5, 2);
    expect(vp.zoom).toBe(2);
    // World point 105 (the first midpoint) is now at the new midpoint, 105.
    expect(105 * vp.zoom + vp.x).toBe(105);
  });

  it('keeps the zoom when the fingers started on the same spot', () => {
    expect(pinchViewport(start, { x: 5, y: 5 }, { x: 5, y: 5 }, { x: 0, y: 0 }, { x: 20, y: 0 }, 0.1, 4).zoom).toBe(1);
  });
});
