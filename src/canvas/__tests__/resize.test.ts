import { describe, expect, it } from 'vitest';
import { applyNodeChanges } from '../changes';
import { resizedAttributes, resizeRect, ResizeLimits } from '../resize';
import { boundsOf, getNodeToolbarTransform } from '../toolbar';

const start = { x: 100, y: 100, width: 200, height: 100 };
const free: ResizeLimits = {
  minWidth: 10,
  minHeight: 10,
  maxWidth: Number.MAX_VALUE,
  maxHeight: Number.MAX_VALUE,
  keepAspectRatio: false,
};

describe('resizeRect', () => {
  it.each([
    ['bottom-right', 20, 10, { x: 100, y: 100, width: 220, height: 110 }],
    ['top-left', 20, 10, { x: 120, y: 110, width: 180, height: 90 }],
    ['top-right', 20, 10, { x: 100, y: 110, width: 220, height: 90 }],
    ['bottom-left', 20, 10, { x: 120, y: 100, width: 180, height: 110 }],
    ['right', 20, 10, { x: 100, y: 100, width: 220, height: 100 }],
    ['left', 20, 10, { x: 120, y: 100, width: 180, height: 100 }],
    ['top', 20, 10, { x: 100, y: 110, width: 200, height: 90 }],
    ['bottom', 20, 10, { x: 100, y: 100, width: 200, height: 110 }],
  ] as const)('%s moves only its own sides', (control, dx, dy, expected) => {
    expect(resizeRect(start, control, dx, dy, free)).toEqual(expected);
  });

  it('stops at the minimum without moving the opposite side', () => {
    const r = resizeRect(start, 'top-left', 500, 500, { ...free, minWidth: 50, minHeight: 40 });
    expect(r).toEqual({ x: 250, y: 160, width: 50, height: 40 });
    expect(r.x + r.width).toBe(start.x + start.width);
    expect(r.y + r.height).toBe(start.y + start.height);
  });

  it('stops at the maximum', () => {
    expect(resizeRect(start, 'bottom-right', 1000, 1000, { ...free, maxWidth: 250, maxHeight: 120 })).toEqual({
      x: 100,
      y: 100,
      width: 250,
      height: 120,
    });
  });

  it('keepAspectRatio: a corner follows the larger change, a line drags the other side along', () => {
    const keep = { ...free, keepAspectRatio: true };
    expect(resizeRect(start, 'bottom-right', 100, 10, keep)).toEqual({ x: 100, y: 100, width: 300, height: 150 });
    expect(resizeRect(start, 'top-left', 0, -50, keep)).toEqual({ x: 0, y: 50, width: 300, height: 150 });
    expect(resizeRect(start, 'right', -100, 0, keep)).toEqual({ x: 100, y: 100, width: 100, height: 50 });
    expect(resizeRect(start, 'top', 0, -100, keep)).toEqual({ x: 100, y: 0, width: 400, height: 200 });
  });

  it('keepAspectRatio respects both minimums', () => {
    const r = resizeRect(start, 'bottom-right', -1000, -1000, { ...free, keepAspectRatio: true, minWidth: 20, minHeight: 30 });
    expect(r).toEqual({ x: 100, y: 100, width: 60, height: 30 });
  });

  it('says which attributes a control writes', () => {
    expect(resizedAttributes('right', false)).toBe('width');
    expect(resizedAttributes('top', false)).toBe('height');
    expect(resizedAttributes('top-left', false)).toBe(true);
    expect(resizedAttributes('right', true)).toBe(true);
  });
});

describe('dimensions changes with setAttributes', () => {
  it('write width / height as well as measured', () => {
    const node = { id: 'n', position: { x: 0, y: 0 }, width: 10, height: 20, data: {} };
    expect(
      applyNodeChanges([{ type: 'dimensions', id: 'n', dimensions: { width: 50, height: 60 }, setAttributes: 'width' }], [node])[0],
    ).toMatchObject({ width: 50, height: 20, measured: { width: 50, height: 60 } });
    expect(
      applyNodeChanges([{ type: 'dimensions', id: 'n', dimensions: { width: 50, height: 60 }, setAttributes: true }], [node])[0],
    ).toMatchObject({ width: 50, height: 60 });
    expect(applyNodeChanges([{ type: 'dimensions', id: 'n', dimensions: { width: 50, height: 60 } }], [node])[0]).toMatchObject({
      width: 10,
      height: 20,
    });
  });
});

describe('getNodeToolbarTransform', () => {
  const rect = { x: 100, y: 50, width: 200, height: 80 };
  const vp = { x: 10, y: 20, zoom: 2 };
  it.each([
    ['top', 'center', 'translate(410px, 110px) translate(-50%, -100%)'],
    ['top', 'start', 'translate(210px, 110px) translate(0%, -100%)'],
    ['bottom', 'end', 'translate(610px, 290px) translate(-100%, 0%)'],
    ['right', 'center', 'translate(620px, 200px) translate(0%, -50%)'],
    ['left', 'start', 'translate(200px, 120px) translate(-100%, 0%)'],
  ] as const)('%s / %s', (position, align, expected) => {
    expect(getNodeToolbarTransform(rect, vp, position, 10, align)).toBe(expected);
  });

  it('boundsOf covers several nodes', () => {
    expect(
      boundsOf([
        { x: 0, y: 0, width: 10, height: 10 },
        { x: 50, y: -20, width: 10, height: 10 },
      ]),
    ).toEqual({ x: 0, y: -20, width: 60, height: 30 });
    expect(boundsOf([])).toBeNull();
  });
});
