import { describe, expect, it } from 'vitest';
import { NodeChange, EdgeChange } from '../changes';
import { addEdge } from '../connection';
import { createFlowInstance } from '../instance';
import { createFlowStore } from '../store';
import { FlowNode } from '../types';
import { easeCubicInOut, getViewportForBounds, interpolateViewport, zoomAround } from '../viewport';

describe('viewport helpers', () => {
  it('getViewportForBounds centres the bounds with padding, within the limits', () => {
    // 400 x 200 bounds into 800 x 600 with 0.1 padding: min(800/440, 600/220) = 1.818…
    const vp = getViewportForBounds({ x: 0, y: 0, width: 400, height: 200 }, 800, 600, 0.5, 2, 0.1);
    expect(vp.zoom).toBeCloseTo(800 / 440, 6);
    expect(vp.x).toBeCloseTo(400 - 200 * vp.zoom, 6);
    expect(vp.y).toBeCloseTo(300 - 100 * vp.zoom, 6);
    expect(getViewportForBounds({ x: 0, y: 0, width: 10, height: 10 }, 800, 600, 0.5, 2, 0.1).zoom).toBe(2);
    expect(getViewportForBounds({ x: 5, y: 5, width: 0, height: 0 }, 800, 600, 0.5, 2, 0.1)).toEqual({ x: 395, y: 295, zoom: 1 });
  });

  it('zoomAround keeps the given canvas point still', () => {
    const vp = zoomAround({ x: 10, y: 20, zoom: 1 }, 2, 100, 100);
    // world point under (100, 100) was (90, 80); it must still be there
    expect((100 - vp.x) / vp.zoom).toBeCloseTo(90, 10);
    expect((100 - vp.y) / vp.zoom).toBeCloseTo(80, 10);
  });

  it('interpolateViewport starts and ends on the two viewports, zoom in log space', () => {
    const a = { x: 0, y: 0, zoom: 1 };
    const b = { x: -300, y: 100, zoom: 4 };
    const at = (t: number) => interpolateViewport(a, b, t, 800, 600);
    expect(at(0).zoom).toBeCloseTo(1, 10);
    expect(at(1).zoom).toBeCloseTo(4, 10);
    expect(at(1).x).toBeCloseTo(-300, 8);
    expect(at(0.5).zoom).toBeCloseTo(2, 10);
    expect(easeCubicInOut(0)).toBe(0);
    expect(easeCubicInOut(1)).toBe(1);
    expect(easeCubicInOut(0.5)).toBe(0.5);
  });
});

describe('addEdge (pure)', () => {
  it('adds a new connection with a React Flow id and skips a duplicate', () => {
    const one = addEdge({ source: 'a', sourceHandle: 'out', target: 'b', targetHandle: 'in' }, []);
    expect(one).toEqual([{ id: 'xy-edge__aout-bin', source: 'a', sourceHandle: 'out', target: 'b', targetHandle: 'in' }]);
    expect(addEdge({ id: 'other', source: 'a', sourceHandle: 'out', target: 'b', targetHandle: 'in' }, one)).toHaveLength(1);
    expect(addEdge({ id: 'mine', source: 'b', target: 'a' }, one).at(-1)?.id).toBe('mine');
  });
});

describe('NaviiFlowInstance', () => {
  const node = (id: string, x: number, y: number): FlowNode => ({
    id,
    position: { x, y },
    width: 100,
    height: 50,
    data: { label: id, n: 1 },
  });

  function setup() {
    const store = createFlowStore({
      nodes: [node('a', 0, 0), node('b', 300, 150)],
      edges: [{ id: 'ab', source: 'a', target: 'b' }],
    });
    const nodeEvents: NodeChange[][] = [];
    const edgeEvents: EdgeChange[][] = [];
    store.subscribe({ nodes: (c) => nodeEvents.push(c), edges: (c) => edgeEvents.push(c) });
    const instance = createFlowInstance({
      store,
      containerRect: () => ({ left: 10, top: 20 }) as DOMRect,
      canvasSize: () => ({ width: 800, height: 600 }),
      zoomLimits: () => [0.5, 2],
    });
    return { store, instance, nodeEvents, edgeEvents };
  }

  it('converts between screen and world coordinates', () => {
    const { store, instance } = setup();
    store.setViewport({ x: 100, y: 50, zoom: 2 });
    expect(instance.screenToFlowPosition({ x: 310, y: 170 })).toEqual({ x: 100, y: 50 });
    expect(instance.flowToScreenPosition({ x: 100, y: 50 })).toEqual({ x: 310, y: 170 });
  });

  it('zoomIn / zoomOut / zoomTo zoom around the canvas centre within the limits', async () => {
    const { store, instance } = setup();
    await instance.zoomIn();
    expect(store.viewport().zoom).toBeCloseTo(1.2, 10);
    // the centre (400, 300) stays on world (400, 300)
    expect((400 - store.viewport().x) / store.viewport().zoom).toBeCloseTo(400, 8);
    await instance.zoomTo(10);
    expect(store.viewport().zoom).toBe(2);
    await instance.zoomOut();
    expect(store.viewport().zoom).toBeCloseTo(2 / 1.2, 10);
    await instance.zoomTo(0.01);
    expect(store.viewport().zoom).toBe(0.5);
  });

  it('fitView shows all nodes (or the given ones) and resolves false with nothing to fit', async () => {
    const { store, instance } = setup();
    expect(await instance.fitView()).toBe(true);
    // bounds 0..400 x 0..200
    expect(store.viewport()).toEqual(getViewportForBounds({ x: 0, y: 0, width: 400, height: 200 }, 800, 600, 0.5, 2, 0.1));
    await instance.fitView({ nodes: [{ id: 'b' }], maxZoom: 1.5 });
    expect(store.viewport()).toEqual(getViewportForBounds({ x: 300, y: 150, width: 100, height: 50 }, 800, 600, 0.5, 1.5, 0.1));
    store.replaceGraph({ nodes: [], edges: [] });
    expect(await instance.fitView()).toBe(false);
  });

  it('setCenter puts a world point in the middle', async () => {
    const { store, instance } = setup();
    await instance.setCenter(100, 50, { zoom: 2 });
    expect(store.viewport()).toEqual({ x: 200, y: 200, zoom: 2 });
  });

  it('updateNode merges, replaces, or takes a function; updateNodeData merges into data', () => {
    const { store, instance, nodeEvents } = setup();
    instance.updateNode('a', { style: { width: 300 } });
    expect(store.getNode('a')).toMatchObject({ position: { x: 0, y: 0 }, style: { width: 300 } });
    instance.updateNode('a', (n) => ({ position: { x: n.position.x + 5, y: 0 } }));
    expect(store.getNode('a')?.position).toEqual({ x: 5, y: 0 });
    instance.updateNodeData('a', { n: 2 });
    expect(store.getNode('a')?.data).toEqual({ label: 'a', n: 2 });
    instance.updateNodeData('a', (d) => ({ n: (d.n as number) + 1 }));
    expect(store.getNode('a')?.data).toEqual({ label: 'a', n: 3 });
    instance.updateNodeData('a', { only: true }, { replace: true });
    expect(store.getNode('a')?.data).toEqual({ only: true });
    expect(nodeEvents.every((cs) => cs.every((c) => c.type === 'replace'))).toBe(true);
  });

  it('deleteElements removes nodes with their edges in one change and returns them', async () => {
    const { store, instance, nodeEvents, edgeEvents } = setup();
    const { deletedNodes, deletedEdges } = await instance.deleteElements({ nodes: [{ id: 'a' }] });
    expect(deletedNodes.map((n) => n.id)).toEqual(['a']);
    expect(deletedEdges.map((e) => e.id)).toEqual(['ab']);
    expect(store.nodeIds()).toEqual(['b']);
    expect(nodeEvents).toHaveLength(1);
    expect(edgeEvents).toHaveLength(1);
  });

  it('getNodes hands out copies; addNodes / addEdges add', () => {
    const { store, instance } = setup();
    instance.getNodes()[0].position.x = 999;
    expect(store.getNode('a')?.position.x).toBe(0);
    instance.addNodes([node('c', 0, 0)]);
    instance.addEdges({ id: 'bc', source: 'b', target: 'c' });
    expect(store.nodeIds()).toEqual(['a', 'b', 'c']);
    expect(store.edges.map((e) => e.id)).toEqual(['ab', 'bc']);
  });
});
