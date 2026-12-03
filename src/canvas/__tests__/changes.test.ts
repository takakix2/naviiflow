import { describe, expect, it } from 'vitest';
import { applyEdgeChanges, applyNodeChanges, EdgeChange, NodeChange, SelectionState } from '../changes';
import { createFlowStore } from '../store';
import { FlowEdge, FlowNode } from '../types';

const node = (id: string, x = 0): FlowNode => ({ id, type: 't', position: { x, y: 0 }, data: { v: id } });
const edge = (id: string, source: string, target: string): FlowEdge => ({ id, source, target });

describe('applyNodeChanges (pure)', () => {
  it('applies each kind of change and keeps untouched items identical', () => {
    const a = node('a');
    const b = node('b');
    const out = applyNodeChanges(
      [
        { type: 'position', id: 'a', position: { x: 5, y: 6 }, dragging: true },
        { type: 'dimensions', id: 'a', dimensions: { width: 10, height: 20 } },
        { type: 'select', id: 'a', selected: true },
        { type: 'add', item: node('c') },
        { type: 'add', item: node('first'), index: 0 },
        { type: 'replace', id: 'c', item: { ...node('c'), data: { v: 'new' } } },
      ],
      [a, b],
    );
    expect(out.map((n) => n.id)).toEqual(['first', 'a', 'b', 'c']);
    expect(out[1]).toMatchObject({ position: { x: 5, y: 6 }, measured: { width: 10, height: 20 }, selected: true });
    expect(out[2]).toBe(b);
    expect(out[3].data).toEqual({ v: 'new' });
    expect(a.position).toEqual({ x: 0, y: 0 });
  });

  it('removes and ignores ids it does not know', () => {
    const list = [node('a'), node('b')];
    const out = applyNodeChanges(
      [
        { type: 'remove', id: 'a' },
        { type: 'select', id: 'zzz', selected: true },
        { type: 'position', id: 'zzz', position: { x: 1, y: 1 } },
      ],
      list,
    );
    expect(out).toEqual([list[1]]);
  });
});

describe('applyEdgeChanges (pure)', () => {
  it('selects, adds, replaces and removes', () => {
    const out = applyEdgeChanges(
      [
        { type: 'select', id: 'e1', selected: true },
        { type: 'add', item: edge('e2', 'b', 'c') },
        { type: 'replace', id: 'e2', item: { ...edge('e2', 'b', 'c'), label: 'x' } },
        { type: 'remove', id: 'e0' },
      ],
      [edge('e0', 'a', 'b'), edge('e1', 'a', 'c')],
    );
    expect(out).toEqual([
      { ...edge('e1', 'a', 'c'), selected: true },
      { ...edge('e2', 'b', 'c'), label: 'x' },
    ]);
  });
});

describe('FlowStore changes and listeners', () => {
  function setup() {
    const store = createFlowStore({
      nodes: [node('a'), node('b'), node('c')],
      edges: [edge('ab', 'a', 'b'), edge('bc', 'b', 'c')],
    });
    const nodeEvents: NodeChange[][] = [];
    const edgeEvents: EdgeChange[][] = [];
    const selections: SelectionState[] = [];
    const unsubscribe = store.subscribe({
      nodes: (c) => nodeEvents.push(c),
      edges: (c) => edgeEvents.push(c),
      selection: (s) => selections.push(s),
    });
    return { store, nodeEvents, edgeEvents, selections, unsubscribe };
  }

  it('ends in the same state as the pure functions for the same changes', () => {
    const { store } = setup();
    const before = store.toObject();
    const nodeChanges: NodeChange[] = [
      { type: 'position', id: 'b', position: { x: 40, y: 2 } },
      { type: 'dimensions', id: 'b', dimensions: { width: 3, height: 4 } },
      { type: 'select', id: 'c', selected: true },
      { type: 'add', item: node('d'), index: 1 },
      { type: 'replace', id: 'a', item: { ...node('a'), data: { v: 'A' } } },
    ];
    const edgeChanges: EdgeChange[] = [
      { type: 'select', id: 'ab', selected: true },
      { type: 'add', item: edge('cd', 'c', 'd') },
      { type: 'remove', id: 'bc' },
    ];
    store.applyNodeChanges(nodeChanges);
    store.applyEdgeChanges(edgeChanges);
    expect(store.toObject().nodes).toEqual(applyNodeChanges(nodeChanges, before.nodes));
    expect(store.toObject().edges).toEqual(applyEdgeChanges(edgeChanges, before.edges));
  });

  it('reports only what actually changed', () => {
    const { store, nodeEvents, edgeEvents, selections } = setup();
    store.applyNodeChanges([
      { type: 'select', id: 'a', selected: false }, // already unselected
      { type: 'position', id: 'nope', position: { x: 1, y: 1 } }, // unknown
    ]);
    expect(store.addEdge(edge('ab2', 'a', 'b'))).toBe(false); // same connection as ab
    expect(nodeEvents).toEqual([]);
    expect(edgeEvents).toEqual([]);
    expect(selections).toEqual([]);
  });

  it('removing a selected node reports the node, its edges and the selection once', () => {
    const { store, nodeEvents, edgeEvents, selections } = setup();
    store.setSelection({ nodes: ['b'] });
    nodeEvents.length = 0;
    selections.length = 0;

    store.deleteSelected();
    expect(nodeEvents).toEqual([[{ type: 'remove', id: 'b' }]]);
    expect(edgeEvents).toEqual([
      [
        { type: 'remove', id: 'ab' },
        { type: 'remove', id: 'bc' },
      ],
    ]);
    expect(selections).toEqual([{ nodes: [], edges: [] }]);
  });

  it('reports data edits from node components as a replace', () => {
    const { store, nodeEvents } = setup();
    store.updateNodeData('a', { v: 'typed' });
    expect(nodeEvents).toHaveLength(1);
    const [change] = nodeEvents[0];
    expect(change.type).toBe('replace');
    expect(change.type === 'replace' && change.item.data).toEqual({ v: 'typed' });
  });

  it('updateEdge merges fields and reports a replace', () => {
    const { store, edgeEvents } = setup();
    store.updateEdge('ab', { type: 'straight', markerEnd: { type: 'arrow' } });
    expect(store.getEdge('ab')).toMatchObject({ source: 'a', target: 'b', type: 'straight', markerEnd: { type: 'arrow' } });
    expect(edgeEvents).toEqual([
      [{ type: 'replace', id: 'ab', item: { ...edge('ab', 'a', 'b'), type: 'straight', markerEnd: { type: 'arrow' } } }],
    ]);
    store.updateEdge('nope', { type: 'straight' });
    expect(edgeEvents).toHaveLength(1);
  });

  it('hands listeners detached copies', () => {
    const { store, nodeEvents, selections } = setup();
    store.updateNodeData('a', { v: 'x' });
    const change = nodeEvents[0][0];
    if (change.type === 'replace') change.item.data.v = 'mutated by listener';
    store.setSelection({ nodes: ['a'] });
    selections[0].nodes[0].position.x = 999;
    expect(store.getNode('a')?.data.v).toBe('x');
    expect(store.getNode('a')?.position.x).toBe(0);
    expect(selections[0].nodes[0].selected).toBe(true);
  });

  it('does not report replaceGraph, and stops after unsubscribe', () => {
    const { store, nodeEvents, edgeEvents, selections, unsubscribe } = setup();
    store.replaceGraph({ nodes: [{ ...node('z'), selected: true }], edges: [] });
    expect([nodeEvents, edgeEvents, selections]).toEqual([[], [], []]);
    expect(store.selectedNodeIds()).toEqual(['z']);

    unsubscribe();
    store.moveNode('z', { x: 1, y: 1 });
    expect(nodeEvents).toEqual([]);
  });
});

describe('setNodes / setEdges (React Flow style: hand over the whole list)', () => {
  function setup() {
    const store = createFlowStore({
      nodes: [node('a'), node('b'), node('c')],
      edges: [edge('ab', 'a', 'b'), edge('bc', 'b', 'c')],
    });
    const nodeEvents: NodeChange[][] = [];
    const edgeEvents: EdgeChange[][] = [];
    const selections: SelectionState[] = [];
    store.subscribe({
      nodes: (c) => nodeEvents.push(c),
      edges: (c) => edgeEvents.push(c),
      selection: (s) => selections.push(s),
    });
    return { store, nodeEvents, edgeEvents, selections };
  }

  it('applies edits, additions, removals and selection from the list, reporting only what changed', () => {
    const { store, nodeEvents, edgeEvents, selections } = setup();
    const before = store.toObject().nodes;
    store.setNodes((nodes) => [{ ...nodes[0], position: { x: 9, y: 9 } }, { ...nodes[1], selected: true }, node('d')]);
    expect(store.nodeIds()).toEqual(['a', 'b', 'd']);
    expect(store.getNode('a')?.position).toEqual({ x: 9, y: 9 });
    expect(store.selectedNodeIds()).toEqual(['b']);
    expect(store.edges.map((e) => e.id)).toEqual(['ab']); // bc went with c
    expect(nodeEvents).toHaveLength(1);
    expect(nodeEvents[0].map((c) => `${c.type}:${'id' in c ? c.id : c.item.id}`)).toEqual(['remove:c', 'replace:a', 'select:b', 'add:d']);
    expect(edgeEvents).toEqual([[{ type: 'remove', id: 'bc' }]]);
    expect(selections).toHaveLength(1);
    // the reported changes reproduce the result on the old array
    expect(applyNodeChanges(nodeEvents[0], before).map((n) => n.id)).toEqual(['a', 'b', 'd']);
  });

  it('a pure reorder is reported as remove + add with index, which reproduces the order', () => {
    const { store, nodeEvents } = setup();
    const before = store.toObject().nodes;
    store.setNodes((nodes) => [nodes[2], nodes[0], nodes[1]]);
    expect(store.nodeIds()).toEqual(['c', 'a', 'b']);
    expect(applyNodeChanges(nodeEvents[0], before).map((n) => n.id)).toEqual(['c', 'a', 'b']);
  });

  it('handing back the same list (even with keys in another order) reports nothing', () => {
    const { store, nodeEvents, edgeEvents } = setup();
    store.setNodes((nodes) => nodes.map((n) => ({ data: n.data, position: n.position, type: n.type, id: n.id })));
    store.setEdges((edges) => edges.map((e) => ({ ...e })));
    expect(nodeEvents).toEqual([]);
    expect(edgeEvents).toEqual([]);
  });

  it('setEdges edits, selects and reorders edges', () => {
    const { store, edgeEvents } = setup();
    const before = store.toObject().edges;
    store.setEdges((edges) => [{ ...edges[1], selected: true, type: 'step' }, edges[0]]);
    expect(store.edges.map((e) => e.id)).toEqual(['bc', 'ab']);
    expect(store.getEdge('bc')?.type).toBe('step');
    expect(store.selectedEdgeIds()).toEqual(['bc']);
    expect(applyEdgeChanges(edgeEvents[0], before).map((e) => `${e.id}${e.selected ? '*' : ''}`)).toEqual(['bc*', 'ab']);
  });
});
