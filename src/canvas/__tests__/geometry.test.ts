import { describe, expect, it } from 'vitest';
import { findHandle, getEdgeEnd, handleAnchor, nodeSize, screenToWorld, zoomAtPoint } from '../geometry';
import { FlowNode, HandleBounds } from '../types';

describe('geometry', () => {
  it('converts screen coordinates to world coordinates', () => {
    const rect = { left: 100, top: 50 } as DOMRect;
    const world = screenToWorld({ x: 300, y: 250 }, rect, { x: 40, y: 20, zoom: 2 });
    expect(world).toEqual({ x: 80, y: 90 });
  });

  it('keeps cursor world coordinate invariant during zoomAtPoint', () => {
    const rect = { left: 0, top: 0 } as DOMRect;
    const cursor = { x: 400, y: 300 };
    const vp1 = { x: 50, y: -30, zoom: 1.5 };
    const worldBefore = screenToWorld(cursor, rect, vp1);
    const vp2 = zoomAtPoint(vp1, cursor, rect, 1.2);
    const worldAfter = screenToWorld(cursor, rect, vp2);

    expect(worldAfter.x).toBeCloseTo(worldBefore.x, 6);
    expect(worldAfter.y).toBeCloseTo(worldBefore.y, 6);
  });

  it('anchors edges at the centre of the handle', () => {
    const b: HandleBounds = { id: 'h', type: 'source', position: 'left', x: 10, y: 20, width: 12, height: 8 };
    expect(handleAnchor(b)).toEqual({ x: 16, y: 24 });
  });

  it('finds a handle by id, else one of the wanted type (unnamed first), else any', () => {
    const bounds: HandleBounds[] = [
      { id: 'in', type: 'target', position: 'left', x: 0, y: 0, width: 1, height: 1 },
      { id: 'out', type: 'source', position: 'right', x: 0, y: 0, width: 1, height: 1 },
    ];
    expect(findHandle(bounds, 'out', 'target')?.id).toBe('out');
    expect(findHandle(bounds, 'missing', 'target')).toBeUndefined();
    expect(findHandle(bounds, null, 'source')?.id).toBe('out');
    expect(findHandle(bounds, undefined, 'target')?.id).toBe('in');
    // Unnamed handles of both types (the default node): each end takes its own type.
    const unnamed: HandleBounds[] = [
      { id: null, type: 'target', position: 'top', x: 0, y: 0, width: 1, height: 1 },
      { id: null, type: 'source', position: 'bottom', x: 0, y: 9, width: 1, height: 1 },
    ];
    expect(findHandle(unnamed, null, 'source')?.position).toBe('bottom');
    expect(findHandle(unnamed, null, 'target')?.position).toBe('top');
    // loose mode: a source-only node can still take an incoming edge
    expect(findHandle([unnamed[1]], null, 'target')?.position).toBe('bottom');
  });

  it('prefers measured size, then width/height, then numeric style', () => {
    const base: FlowNode = { id: 'n', position: { x: 0, y: 0 }, data: {} };
    expect(nodeSize(base)).toEqual({ width: 0, height: 0 });
    expect(nodeSize({ ...base, style: { width: 50, height: '2em' } })).toEqual({ width: 50, height: 0 });
    expect(nodeSize({ ...base, width: 80, height: 40, style: { width: 50 } })).toEqual({ width: 80, height: 40 });
    expect(nodeSize({ ...base, width: 80, height: 40, measured: { width: 81, height: 41 } })).toEqual({
      width: 81,
      height: 41,
    });
  });

  it('places edge ends on measured handles, or the node middle until measured', () => {
    const node: FlowNode = { id: 'n', position: { x: 100, y: 200 }, width: 40, height: 20, data: {} };
    const bounds: HandleBounds[] = [{ id: 'top', type: 'source', position: 'top', x: 14, y: -6, width: 12, height: 12 }];
    expect(getEdgeEnd(node, bounds, 'top', 'source', 'right')).toEqual({
      point: { x: 120, y: 200 },
      position: 'top',
    });
    expect(getEdgeEnd(node, bounds, 'nope', 'source', 'left')).toEqual({
      point: { x: 120, y: 210 },
      position: 'left',
    });
    expect(getEdgeEnd(node, [], 'top', 'source', 'right')).toEqual({
      point: { x: 120, y: 210 },
      position: 'right',
    });
  });
});
