import { describe, expect, it } from 'vitest';
import { getNodesBounds, intersectingNodes, rectIntersects } from '../bounds';
import { createFlowInstance } from '../instance';
import { createFlowStore } from '../store';
import { FlowNode } from '../types';

const box = (id: string, x: number, y: number, width = 100, height = 50): FlowNode => ({
  id,
  position: { x, y },
  width,
  height,
  data: {},
});

describe('bounds and intersections', () => {
  it('getNodesBounds spans the nodes; no nodes is all zero', () => {
    expect(getNodesBounds([box('a', 0, 0), box('b', 200, 100, 50, 50)])).toEqual({ x: 0, y: 0, width: 250, height: 150 });
    expect(getNodesBounds([])).toEqual({ x: 0, y: 0, width: 0, height: 0 });
  });

  it('partially: any overlap (touching does not count); fully: entirely inside', () => {
    const area = { x: 0, y: 0, width: 100, height: 100 };
    expect(rectIntersects({ x: 90, y: 90, width: 20, height: 20 }, area)).toBe(true);
    expect(rectIntersects({ x: 100, y: 0, width: 20, height: 20 }, area)).toBe(false);
    expect(rectIntersects({ x: 90, y: 90, width: 20, height: 20 }, area, false)).toBe(false);
    expect(rectIntersects({ x: 10, y: 10, width: 20, height: 20 }, area, false)).toBe(true);
  });

  it('intersectingNodes leaves out the node itself', () => {
    const nodes = [box('a', 0, 0), box('b', 50, 25), box('c', 500, 0)];
    expect(intersectingNodes(nodes, { x: 0, y: 0, width: 100, height: 50 }, true, 'a').map((n) => n.id)).toEqual(['b']);
  });

  it('the instance answers by node id or rectangle, and measures bounds by id or object', () => {
    const store = createFlowStore({ nodes: [box('a', 0, 0), box('b', 50, 25), box('c', 500, 0)], edges: [] });
    const instance = createFlowInstance({
      store,
      containerRect: () => ({ left: 0, top: 0, width: 800, height: 600 }) as DOMRect,
      canvasSize: () => ({ width: 800, height: 600 }),
      zoomLimits: () => [0.5, 2],
    });
    expect(instance.getIntersectingNodes({ id: 'a' }).map((n) => n.id)).toEqual(['b']);
    expect(instance.getIntersectingNodes({ x: 400, y: 0, width: 300, height: 100 }).map((n) => n.id)).toEqual(['c']);
    expect(instance.getIntersectingNodes({ id: 'nope' })).toEqual([]);
    expect(instance.isNodeIntersecting({ id: 'b' }, { x: 0, y: 0, width: 60, height: 30 })).toBe(true);
    expect(instance.isNodeIntersecting({ id: 'b' }, { x: 0, y: 0, width: 60, height: 30 }, false)).toBe(false);
    expect(instance.getNodesBounds(['a', { id: 'c' }])).toEqual({ x: 0, y: 0, width: 600, height: 50 });
    // Detached copies: changing one does not change the store.
    instance.getIntersectingNodes({ id: 'a' })[0].position.x = 999;
    expect(store.getNode('b')?.position.x).toBe(50);
  });
});
