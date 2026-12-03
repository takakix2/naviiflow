import { FlowEdge, FlowNode } from './types';

/** The nodes with an edge into `node` (React Flow's `getIncomers`). */
export function getIncomers<N extends { id: string }>(node: { id: string }, nodes: readonly N[], edges: readonly FlowEdge[]): N[] {
  const from = new Set(edges.filter((e) => e.target === node.id).map((e) => e.source));
  return nodes.filter((n) => from.has(n.id));
}

/** The nodes `node` has an edge out to (React Flow's `getOutgoers`). */
export function getOutgoers<N extends { id: string }>(node: { id: string }, nodes: readonly N[], edges: readonly FlowEdge[]): N[] {
  const to = new Set(edges.filter((e) => e.source === node.id).map((e) => e.target));
  return nodes.filter((n) => to.has(n.id));
}

/** The edges that touch any of these nodes (React Flow's `getConnectedEdges`). */
export function getConnectedEdges<E extends FlowEdge>(nodes: readonly { id: string }[], edges: readonly E[]): E[] {
  const ids = new Set(nodes.map((n) => n.id));
  return edges.filter((e) => ids.has(e.source) || ids.has(e.target));
}

/** One edge at a node, seen from it (React Flow's `NodeConnection`). */
export interface NodeConnection {
  source: string;
  target: string;
  sourceHandle: string | null;
  targetHandle: string | null;
  edgeId: string;
}

/**
 * The edges at a node, optionally only those on one side (`handleType`: it is the edge's source or
 * target there) and one handle, as React Flow's `useNodeConnections` returns them.
 */
export function nodeConnections(
  edges: readonly FlowEdge[],
  nodeId: string,
  handleType?: 'source' | 'target',
  handleId?: string | null,
): NodeConnection[] {
  return edges
    .filter((e) => {
      const asSource = e.source === nodeId && (handleId === undefined || (e.sourceHandle ?? null) === handleId);
      const asTarget = e.target === nodeId && (handleId === undefined || (e.targetHandle ?? null) === handleId);
      return handleType === 'source' ? asSource : handleType === 'target' ? asTarget : asSource || asTarget;
    })
    .map((e) => ({
      source: e.source,
      target: e.target,
      sourceHandle: e.sourceHandle ?? null,
      targetHandle: e.targetHandle ?? null,
      edgeId: e.id,
    }));
}

/** A node's data with its id and type (what React Flow's `useNodesData` returns). */
export interface NodeData<T = Record<string, unknown>> {
  id: string;
  type: string | undefined;
  data: T;
}

export const nodeDataOf = (node: FlowNode): NodeData => ({ id: node.id, type: node.type, data: node.data });
