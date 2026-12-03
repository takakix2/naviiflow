// Change objects, shaped like React Flow v12's NodeChange / EdgeChange.
// Every mutation of a FlowStore is expressed as one of these and reported to
// listeners after it has been applied.

import { FlowEdge, FlowNode, Point, Size } from './types';

export type NodeChange =
  | { type: 'position'; id: string; position?: Point; dragging?: boolean }
  | {
      type: 'dimensions';
      id: string;
      dimensions?: Size;
      /** Set while a NodeResizer drag is going on; false on its last change. */
      resizing?: boolean;
      /** Also write the node's `width` / `height` (a resize, not just a measurement). */
      setAttributes?: boolean | 'width' | 'height';
    }
  | { type: 'select'; id: string; selected: boolean }
  | { type: 'remove'; id: string }
  | { type: 'add'; item: FlowNode; index?: number }
  | { type: 'replace'; id: string; item: FlowNode };

export type EdgeChange =
  | { type: 'select'; id: string; selected: boolean }
  | { type: 'remove'; id: string }
  | { type: 'add'; item: FlowEdge; index?: number }
  | { type: 'replace'; id: string; item: FlowEdge };

export interface SelectionState {
  nodes: FlowNode[];
  edges: FlowEdge[];
}

function applyCommon<T extends { id: string; selected?: boolean }>(
  changes: readonly (EdgeChange | NodeChange)[],
  list: readonly T[],
  update: (item: T, change: NodeChange | EdgeChange) => T,
): T[] {
  let out = [...list];
  for (const change of changes) {
    switch (change.type) {
      case 'add': {
        const item = change.item as unknown as T;
        if (change.index === undefined) out.push(item);
        else out.splice(change.index, 0, item);
        break;
      }
      case 'remove':
        out = out.filter((item) => item.id !== change.id);
        break;
      case 'replace': {
        const i = out.findIndex((item) => item.id === change.id);
        if (i !== -1) out[i] = change.item as unknown as T;
        break;
      }
      default: {
        const i = out.findIndex((item) => item.id === change.id);
        if (i !== -1) out[i] = update(out[i], change);
      }
    }
  }
  return out;
}

/**
 * Apply node changes to a plain array and return a new one (React Flow's
 * `applyNodeChanges`). Items that do not change keep their identity. Useful
 * for apps that keep their own copy of the graph.
 */
export function applyNodeChanges(changes: readonly NodeChange[], nodes: readonly FlowNode[]): FlowNode[] {
  return applyCommon(changes, nodes, (node, change) => {
    switch (change.type) {
      case 'position':
        return change.position ? { ...node, position: { ...change.position } } : node;
      case 'dimensions': {
        if (!change.dimensions) return node;
        const next = { ...node, measured: { ...change.dimensions } };
        if (change.setAttributes === true || change.setAttributes === 'width') next.width = change.dimensions.width;
        if (change.setAttributes === true || change.setAttributes === 'height') next.height = change.dimensions.height;
        return next;
      }
      case 'select':
        return { ...node, selected: change.selected };
      default:
        return node;
    }
  });
}

/** Apply edge changes to a plain array and return a new one (React Flow's `applyEdgeChanges`). */
export function applyEdgeChanges(changes: readonly EdgeChange[], edges: readonly FlowEdge[]): FlowEdge[] {
  return applyCommon(changes, edges, (edge, change) => (change.type === 'select' ? { ...edge, selected: change.selected } : edge));
}
