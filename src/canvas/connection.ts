import { ActiveHandle, Connection, ConnectionMode, FlowEdge } from './types';

export function isSameHandle(a: ActiveHandle, b: ActiveHandle): boolean {
  return a.nodeId === b.nodeId && a.handleId === b.handleId && a.type === b.type;
}

/**
 * Turn "dragged from `from`, dropped on `to`" into a directed connection, or
 * `null` when the two handles cannot meet under `mode`. User validation
 * (`isValidConnection`) runs on top of this.
 */
export function resolveConnection(from: ActiveHandle, to: ActiveHandle, mode: ConnectionMode): Connection | null {
  if (isSameHandle(from, to)) return null;

  if (mode === 'strict') {
    if (from.type === to.type) return null;
    const source = from.type === 'source' ? from : to;
    const target = from.type === 'source' ? to : from;
    return toConnection(source, target);
  }

  return toConnection(from, to);
}

function toConnection(source: ActiveHandle, target: ActiveHandle): Connection {
  return {
    source: source.nodeId,
    sourceHandle: source.handleId,
    target: target.nodeId,
    targetHandle: target.handleId,
  };
}

/** Same id scheme as React Flow's `addEdge`, so ids stay stable across engines. */
export function edgeIdFor(c: Connection): string {
  return `xy-edge__${c.source}${c.sourceHandle ?? ''}-${c.target}${c.targetHandle ?? ''}`;
}

export function isSameConnection(edge: FlowEdge, c: Connection): boolean {
  return (
    edge.source === c.source &&
    edge.target === c.target &&
    (edge.sourceHandle ?? null) === c.sourceHandle &&
    (edge.targetHandle ?? null) === c.targetHandle
  );
}

/**
 * A new array with the edge added, unless the same connection is already
 * there (React Flow's `addEdge`, for apps that keep their own edge arrays).
 * An edge without an id gets one from `edgeIdFor`.
 */
/**
 * The edges with `oldEdge` moved to `connection` (React Flow's `reconnectEdge`). Its id becomes the
 * one a new edge would get unless `shouldReplaceId` is false. Unchanged when another edge already
 * makes that connection, or `oldEdge` is not in the list.
 */
export function reconnectEdge(
  oldEdge: FlowEdge,
  connection: Connection,
  edges: readonly FlowEdge[],
  options: { shouldReplaceId?: boolean } = {},
): FlowEdge[] {
  if (!edges.some((e) => e.id === oldEdge.id)) return [...edges];
  if (edges.some((e) => e.id !== oldEdge.id && isSameConnection(e, connection))) return [...edges];
  const id = options.shouldReplaceId === false ? oldEdge.id : edgeIdFor(connection);
  return edges.map((e) => (e.id === oldEdge.id ? { ...e, ...connection, id } : e));
}

export function addEdge(edge: FlowEdge | Connection, edges: readonly FlowEdge[]): FlowEdge[] {
  const connection: Connection = {
    source: edge.source,
    sourceHandle: edge.sourceHandle ?? null,
    target: edge.target,
    targetHandle: edge.targetHandle ?? null,
  };
  if (edges.some((e) => isSameConnection(e, connection))) return [...edges];
  const id = 'id' in edge && edge.id ? edge.id : edgeIdFor(connection);
  return [...edges, { ...edge, id } as FlowEdge];
}
