import { createEffect, createRoot, flush } from 'solid-js';
import { describe, expect, it, vi } from 'vitest';
import { NodeChange } from '../changes';
import { createFlowStore } from '../store';
import { FlowEdge, FlowNode, FlowSnapshot } from '../types';

function makeNode(id: string, data: Record<string, unknown> = {}): FlowNode {
  return { id, type: 'test', position: { x: 10, y: 20 }, width: 100, height: 60, data };
}

function makeEdge(id: string, source: string, target: string): FlowEdge {
  return { id, source, sourceHandle: 'out', target, targetHandle: 'in' };
}

/**
 * Shaped like a graph a React Flow v12 app saved (`toObject()`): handles
 * are not stored, sizes live in `style` or top-level, edges carry markers and
 * styles the core does not interpret.
 */
function savedReactFlowSnapshot(): FlowSnapshot {
  return {
    nodes: [
      {
        id: 'shape-1',
        type: 'shape',
        position: { x: 120, y: 80 },
        data: { shape: 'rect', color: 'blue', text: '' },
        style: { width: 180, height: 90 },
        width: 180,
        height: 90,
      },
      {
        id: 'text-1',
        type: 'text',
        position: { x: 420.5, y: -36 },
        data: { text: 'こんにちは\n二行目' },
      },
    ],
    edges: [
      {
        id: 'xy-edge__shape-1right-text-1left',
        source: 'shape-1',
        target: 'text-1',
        sourceHandle: 'right',
        targetHandle: 'left',
        type: 'smoothstep',
        label: 'へ',
        style: { stroke: 'var(--nc-red)', strokeWidth: 2, strokeDasharray: '6 4' },
        markerEnd: { type: 'arrowclosed', width: 18, height: 18, color: 'red' },
      },
    ],
    viewport: { x: -40, y: 12.5, zoom: 0.8 },
  };
}

describe('createFlowStore', () => {
  it('moves nodes and updates data cleanly', () => {
    const store = createFlowStore({ nodes: [makeNode('n1', { value: 1 })], edges: [] });
    store.moveNode('n1', { x: 120, y: 240 });
    expect(store.getNode('n1')?.position).toEqual({ x: 120, y: 240 });

    store.updateNodeData('n1', { value: 99 });
    expect(store.getNode('n1')?.data.value).toBe(99);
  });

  it('does not mutate the objects it was given', () => {
    const input = savedReactFlowSnapshot();
    const before = structuredClone(input);
    const store = createFlowStore(input);
    store.moveNode('shape-1', { x: 0, y: 0 });
    store.updateNodeData('text-1', { text: 'changed' });
    expect(input).toEqual(before);
  });

  it('round-trips a snapshot saved by a React Flow app unchanged', () => {
    const snapshot = savedReactFlowSnapshot();
    const store = createFlowStore(snapshot);
    expect(store.toObject()).toEqual(snapshot);

    const other = createFlowStore();
    other.replaceGraph(snapshot);
    expect(other.toObject()).toEqual(snapshot);
  });

  it('keeps node order (later nodes draw on top)', () => {
    const store = createFlowStore({ nodes: [makeNode('c'), makeNode('a'), makeNode('b')], edges: [] });
    expect(store.toObject().nodes.map((n) => n.id)).toEqual(['c', 'a', 'b']);
  });

  it('reads `selected` into the selection and writes it back, several at once', () => {
    const store = createFlowStore({
      nodes: [{ ...makeNode('a'), selected: true }, makeNode('b'), { ...makeNode('c'), selected: true }],
      edges: [{ ...makeEdge('e1', 'a', 'b'), selected: true }],
    });
    expect(store.selectedNodeIds()).toEqual(['a', 'c']);
    expect(store.selectedEdgeIds()).toEqual(['e1']);
    expect(store.getNode('a')?.selected).toBeUndefined();

    store.setSelection({ nodes: ['b', 'c'] });
    const out = store.toObject();
    expect(out.nodes.map((n) => n.selected)).toEqual([undefined, true, true]);
    expect('selected' in out.nodes[0]).toBe(false);
    expect(out.edges[0].selected).toBeUndefined();
  });

  it('toggles selection and deletes everything selected', () => {
    const store = createFlowStore({
      nodes: [makeNode('a'), makeNode('b'), makeNode('c')],
      edges: [makeEdge('ab', 'a', 'b'), makeEdge('bc', 'b', 'c')],
    });
    store.setSelection({ nodes: ['a'] });
    store.toggleNodeSelected('c');
    store.toggleEdgeSelected('bc');
    expect(store.selectedNodeIds()).toEqual(['a', 'c']);
    store.toggleNodeSelected('a');
    expect(store.selectedNodeIds()).toEqual(['c']);

    store.deleteSelected();
    expect(store.nodeIds()).toEqual(['a', 'b']);
    expect(store.edges.map((e) => e.id)).toEqual(['ab']);
    expect(store.selectedNodeIds()).toEqual([]);
    expect(store.selectedEdgeIds()).toEqual([]);
  });

  it('returns a detached copy from toObject', () => {
    const store = createFlowStore({ nodes: [makeNode('n1', { value: 1 })], edges: [] });
    const out = store.toObject();
    out.nodes[0].data.value = 2;
    out.nodes[0].position.x = 999;
    expect(store.getNode('n1')?.data.value).toBe(1);
    expect(store.getNode('n1')?.position.x).toBe(10);
  });

  it('records measured size only when it changes', () => {
    const store = createFlowStore({ nodes: [makeNode('n1')], edges: [] });
    store.setNodeMeasured('n1', { width: 101, height: 61 });
    expect(store.getNode('n1')?.measured).toEqual({ width: 101, height: 61 });
    const ref = store.getNode('n1')?.measured;
    store.setNodeMeasured('n1', { width: 101, height: 61 });
    expect(store.getNode('n1')?.measured).toBe(ref);
  });

  it('refuses duplicate edges by id or by connection', () => {
    const store = createFlowStore({
      nodes: [makeNode('a'), makeNode('b'), makeNode('c')],
      edges: [makeEdge('e1', 'a', 'b')],
    });
    expect(store.addEdge(makeEdge('e1', 'a', 'c'))).toBe(false);
    expect(store.addEdge(makeEdge('e2', 'a', 'b'))).toBe(false);
    expect(store.addEdge(makeEdge('e3', 'c', 'b'))).toBe(true);
    expect(store.edges.map((e) => e.id)).toEqual(['e1', 'e3']);
  });

  it('removes connected edges and clears selection when removing a node', () => {
    const store = createFlowStore({ nodes: [makeNode('a'), makeNode('b')], edges: [makeEdge('e1', 'a', 'b')] });
    store.setSelection({ nodes: ['a'], edges: ['e1'] });
    expect(store.isNodeSelected('a')).toBe(true);

    store.removeNode('a');
    expect(store.getNode('a')).toBeUndefined();
    expect(store.nodeCount()).toBe(1);
    expect(store.edges).toHaveLength(0);
    expect(store.selectedNodeIds()).toEqual([]);
    expect(store.selectedEdgeIds()).toEqual([]);
    expect(store.isNodeSelected('a')).toBe(false);
  });

  it('fully reconciles nodes without leaking stale data properties on replaceGraph', () => {
    const store = createFlowStore({
      nodes: [makeNode('n1', { staleLabel: 'OLD', value: 1 }), makeNode('n2')],
      edges: [],
    });
    store.replaceGraph({ nodes: [makeNode('n1', { fresh: true })], edges: [] });

    expect(store.nodeCount()).toBe(1);
    expect(store.getNode('n2')).toBeUndefined();
    expect(store.getNode('n1')?.data).toEqual({ fresh: true });
    expect('staleLabel' in (store.getNode('n1')?.data ?? {})).toBe(false);
  });

  it('keeps the viewport when the snapshot has none', () => {
    const store = createFlowStore({ nodes: [], edges: [], viewport: { x: 5, y: 6, zoom: 2 } });
    store.replaceGraph({ nodes: [], edges: [] });
    expect(store.viewport()).toEqual({ x: 5, y: 6, zoom: 2 });
  });

  describe('updateNodeData', () => {
    it('wakes only what reads a key that changed', () => {
      const store = createFlowStore({ nodes: [makeNode('n1', { a: 1, b: 1, nested: { x: 1 } })], edges: [] });
      const runs = { a: 0, b: 0, x: 0 };
      // Counted in the compute phase: it re-runs exactly when a value it read changed.
      const dispose = createRoot((dispose) => {
        const watch = (key: 'a' | 'b' | 'x', read: () => unknown) =>
          createEffect(
            () => {
              runs[key]++;
              return read();
            },
            () => {},
          );
        watch('a', () => store.getNode('n1')?.data.a);
        watch('b', () => store.getNode('n1')?.data.b);
        watch('x', () => (store.getNode('n1')?.data.nested as { x: number }).x);
        return dispose;
      });
      flush();
      expect(runs).toEqual({ a: 1, b: 1, x: 1 });

      // Writes come from outside any owner, as from an event handler.
      store.updateNodeData('n1', { a: 1, b: 2, nested: { x: 1 } });
      expect(runs).toEqual({ a: 1, b: 2, x: 1 });
      store.updateNodeData('n1', { nested: { x: 2 } });
      expect(runs).toEqual({ a: 1, b: 2, x: 2 });
      expect(store.getNode('n1')?.data).toEqual({ a: 1, b: 2, nested: { x: 2 } });
      dispose();
    });

    it('keeps no reference to the objects it was given', () => {
      const store = createFlowStore({ nodes: [makeNode('n1')], edges: [] });
      const patch = { style: { color: 'red' } };
      store.updateNodeData('n1', patch);
      patch.style.color = 'blue';
      expect(store.getNode('n1')?.data.style).toEqual({ color: 'red' });
    });

    it('replace drops the keys it does not name, and reports one replace of the whole node', () => {
      const store = createFlowStore({ nodes: [makeNode('n1', { a: 1, b: 2 })], edges: [] });
      const events: NodeChange[][] = [];
      store.subscribe({ nodes: (cs) => events.push(cs) });
      store.updateNodeData('n1', { b: 3 }, { replace: true });
      expect(store.getNode('n1')?.data).toEqual({ b: 3 });
      expect(events).toEqual([[{ type: 'replace', id: 'n1', item: makeNode('n1', { b: 3 }) }]]);
      // Still reported when nothing changed, as React Flow reports every updateNodeData.
      store.updateNodeData('n1', { b: 3 });
      expect(events).toHaveLength(2);
    });

    it('copies the node for listeners only when one listens for nodes', () => {
      const store = createFlowStore({ nodes: [makeNode('n1', { a: 1 })], edges: [] });
      const clone = vi.spyOn(globalThis, 'structuredClone');
      store.subscribe({ selection: () => {} });
      store.updateNodeData('n1', { a: 2 });
      expect(clone).not.toHaveBeenCalled();
      const events: NodeChange[][] = [];
      store.subscribe({ nodes: (cs) => events.push(cs) });
      store.updateNodeData('n1', { a: 3 });
      expect(clone).toHaveBeenCalled();
      expect(events).toHaveLength(1);
      clone.mockRestore();
    });

    it('batch applies its writes once at the end, and still reports each change', () => {
      const store = createFlowStore({ nodes: [makeNode('n1', { v: 0 }), makeNode('n2', { v: 0 })], edges: [] });
      const events: NodeChange[][] = [];
      store.subscribe({ nodes: (cs) => events.push(cs) });
      let runs = 0;
      const dispose = createRoot((dispose) => {
        createEffect(
          () => {
            runs++;
            return [store.getNode('n1')?.data.v, store.getNode('n2')?.data.v];
          },
          () => {},
        );
        return dispose;
      });
      flush();
      const seenInside = store.batch(() => {
        store.updateNodeData('n1', { v: 1 });
        store.updateNodeData('n2', { v: 2 });
        return store.getNode('n1')?.data.v;
      });
      expect(seenInside).toBe(0); // inside: the state from before the batch
      expect(store.getNode('n1')?.data.v).toBe(1); // after: applied
      expect(store.getNode('n2')?.data.v).toBe(2);
      expect(runs).toBe(2); // one re-run for both writes
      // Told after the writes are applied: the copies carry the new data.
      expect(events.map((cs) => cs.map((c) => (c.type === 'replace' ? [c.id, c.item.data.v] : c.type)))).toEqual([
        [['n1', 1]],
        [['n2', 2]],
      ]);
      dispose();
    });

    it('in a batch, listeners are told the selection as it is after the batch', () => {
      const store = createFlowStore({ nodes: [makeNode('n1'), makeNode('n2')], edges: [] });
      const told: string[][] = [];
      store.subscribe({ selection: (sel) => told.push(sel.nodes.map((n) => n.id)) });
      store.batch(() => {
        store.setSelection({ nodes: ['n1'] });
        store.toggleNodeSelected('n2');
      });
      expect(store.selectedNodeIds()).toEqual(['n1', 'n2']);
      expect(told.at(-1)).toEqual(['n1', 'n2']);
    });

    it('fills in data on a node that has none', () => {
      const bare = { id: 'n1', position: { x: 0, y: 0 } } as unknown as FlowNode;
      const store = createFlowStore({ nodes: [bare], edges: [] });
      store.updateNodeData('n1', { a: 1 });
      expect(store.getNode('n1')?.data).toEqual({ a: 1 });
    });
  });
});

describe('what is handed in may hold the store’s own values', () => {
  it('setNodes / setEdges with items read from the store and spread', () => {
    const store = createFlowStore({ nodes: [makeNode('a', { label: 'A' }), makeNode('b')], edges: [makeEdge('ab', 'a', 'b')] });
    store.setNodes(store.nodes().map((n) => ({ ...n, measured: { width: 100, height: 60 } })));
    store.setEdges(store.edges.map((e) => ({ ...e, animated: true })));
    expect(store.getNode('a')).toMatchObject({ data: { label: 'A' }, measured: { width: 100, height: 60 } });
    expect(store.getEdge('ab')?.animated).toBe(true);
  });

  it('addNode / updateNodeData / updateNode with a value read from the store; later writes do not reach back', () => {
    const store = createFlowStore({ nodes: [makeNode('a', { label: 'A', tags: ['x'] })], edges: [] });
    const a = store.getNode('a')!;
    store.addNode({ ...a, id: 'copy' });
    store.updateNodeData('copy', { tags: a.data.tags });
    store.updateNodeData('a', { tags: ['y'] });
    expect(store.getNode('copy')?.data).toEqual({ label: 'A', tags: ['x'] });
  });
});
