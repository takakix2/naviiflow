import { describe, expect, it } from 'vitest';
import { minimapMaskPath, minimapPixelScale, minimapView, minimapWheelFactor, viewportRect } from '../minimapGeometry';

describe('minimap geometry', () => {
  it('turns the viewport into the visible world rectangle', () => {
    expect(viewportRect({ x: -100, y: 50, zoom: 2 }, { width: 800, height: 600 })).toEqual({
      x: 50,
      y: -25,
      width: 400,
      height: 300,
    });
  });

  it('fits wide content to the width and centres it vertically (React Flow formula)', () => {
    // 400 x 50 into 200 x 150: viewScale = max(2, 1/3) = 2, padding 5 px = 10 world units
    const v = minimapView({ x: 0, y: 0, width: 400, height: 50 }, { width: 200, height: 150 }, 5);
    expect(v).toEqual({ x: -10, y: -135, width: 420, height: 320, viewScale: 2, offset: 10 });
    expect(minimapPixelScale(v, { width: 200, height: 150 })).toBeCloseTo(2.1333, 4);
  });

  it('fits tall content to the height and centres it horizontally', () => {
    const v = minimapView({ x: 10, y: 20, width: 100, height: 300 }, { width: 200, height: 150 }, 0);
    expect(v).toEqual({ x: -140, y: 20, width: 400, height: 300, viewScale: 2, offset: 0 });
  });

  it('cuts the visible area out of the mask', () => {
    const v = minimapView({ x: 0, y: 0, width: 200, height: 150 }, { width: 200, height: 150 }, 0);
    expect(minimapMaskPath(v, { x: 10, y: 20, width: 30, height: 40 })).toBe('M0,0h200v150h-200zM10,20h30v40h-30z');
  });

  it('zooms by 2^(-deltaY · k · zoomStep), ten times faster for a Mac pinch', () => {
    expect(minimapWheelFactor({ deltaY: -100, deltaMode: 0, ctrlKey: false }, 1, false)).toBeCloseTo(Math.pow(2, 0.2), 10);
    expect(minimapWheelFactor({ deltaY: -1, deltaMode: 1, ctrlKey: false }, 2, false)).toBeCloseTo(Math.pow(2, 0.1), 10);
    expect(minimapWheelFactor({ deltaY: -10, deltaMode: 0, ctrlKey: true }, 1, true)).toBeCloseTo(Math.pow(2, 0.2), 10);
  });
});
