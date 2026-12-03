import { describe, expect, it } from 'vitest';
import { getConnectedEdges, getIncomers, getOutgoers, nodeConnections } from '../graph';
import { FlowEdge } from '../types';

const nodes = ['a', 'b', 'c', 'd'].map((id) => ({ id }));
const edges: FlowEdge[] = [
  { id: 'ab', source: 'a', sourceHandle: 'out', target: 'b', targetHandle: 'in' },
  { id: 'ac', source: 'a', sourceHandle: 'out2', target: 'c', targetHandle: 'in' },
  { id: 'cb', source: 'c', target: 'b', targetHandle: 'in2' },
];

describe('graph helpers', () => {
  it('getIncomers / getOutgoers follow the edges, in node order', () => {
    expect(getIncomers({ id: 'b' }, nodes, edges).map((n) => n.id)).toEqual(['a', 'c']);
    expect(getOutgoers({ id: 'a' }, nodes, edges).map((n) => n.id)).toEqual(['b', 'c']);
    expect(getIncomers({ id: 'd' }, nodes, edges)).toEqual([]);
  });

  it('getConnectedEdges: the edges touching any of the nodes', () => {
    expect(getConnectedEdges([{ id: 'c' }], edges).map((e) => e.id)).toEqual(['ac', 'cb']);
    expect(getConnectedEdges([{ id: 'd' }], edges)).toEqual([]);
  });

  it('nodeConnections: by side and by handle', () => {
    expect(nodeConnections(edges, 'b').map((c) => c.edgeId)).toEqual(['ab', 'cb']);
    expect(nodeConnections(edges, 'a', 'source', 'out2')).toEqual([
      { source: 'a', target: 'c', sourceHandle: 'out2', targetHandle: 'in', edgeId: 'ac' },
    ]);
    expect(nodeConnections(edges, 'a', 'target')).toEqual([]);
    expect(nodeConnections(edges, 'b', 'target', 'in2').map((c) => c.edgeId)).toEqual(['cb']);
    expect(nodeConnections(edges, 'c', 'source', null).map((c) => c.edgeId)).toEqual(['cb']); // unnamed handle
  });
});
