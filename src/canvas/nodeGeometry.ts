import { nodeSize } from './geometry';
import { FlowStore } from './store';
import { FlowNode, Point } from './types';

/** Which point of a node `position` names: [0, 0] top-left, [0.5, 0.5] centre (React Flow's `NodeOrigin`). */
export type NodeOrigin = [number, number];

/** Deeper than this, a chain of parents is taken to be a loop. */
const MAX_DEPTH = 64;

/**
 * Where nodes really are, for everything that draws or measures them: a node's `position` is
 * relative to its parent's top-left (sub flows) and names the point its `origin` says. Without
 * parents or origins every answer is the node itself, untouched.
 */
export interface NodeGeometry {
  /** Top-left of the node in world coordinates; null for an unknown id. */
  absolutePosition: (id: string) => Point | null;
  /** The node with `position` set to its world top-left (itself when that is already so). */
  absoluteNode: (id: string) => FlowNode | undefined;
  /** Every node that is drawn (not `hidden`), as `absoluteNode`, in node order. */
  absoluteNodes: () => FlowNode[];
  /** Whether `ancestorId` is the node's parent, or its parent's, and so on. */
  isAncestor: (ancestorId: string, id: string) => boolean;
  /** Stacking order: the node's `zIndex` (0), +1000 while selected with elevateOnSelect, and always above its parent. */
  nodeZ: (id: string) => number;
  /** Ids of every node below this one (children, their children, ...). */
  descendants: (id: string) => string[];
}

/** What a selected node adds to its stacking order with `elevateNodesOnSelect` (React Flow's). */
export const SELECTED_Z = 1000;

export function createNodeGeometry(
  store: FlowStore,
  nodeOrigin: () => NodeOrigin,
  elevateOnSelect: () => boolean = () => false,
  /** Where problems are reported: the canvas's onError, else a console warning. */
  report: (code: string, message: string) => void = (_code, message) => console.warn(`naviiflow: ${message}`),
): NodeGeometry {
  const warned = new Set<string>();
  const missingParent = (node: FlowNode) => {
    if (warned.has(node.id)) return;
    warned.add(node.id);
    report('naviiflow-parent-missing', `parent node "${node.parentId}" of node "${node.id}" is missing; drawn at its own position`);
  };

  /** The node's top-left relative to its parent (or the world), its origin applied. */
  const ownTopLeft = (node: FlowNode): Point => {
    const origin = node.origin ?? nodeOrigin();
    if (origin[0] === 0 && origin[1] === 0) return node.position;
    const size = nodeSize(node);
    return { x: node.position.x - size.width * origin[0], y: node.position.y - size.height * origin[1] };
  };

  const absolutePosition = (id: string, depth = 0): Point | null => {
    const node = store.getNode(id);
    if (!node) return null;
    const own = ownTopLeft(node);
    if (!node.parentId) return own;
    const parent = depth < MAX_DEPTH ? absolutePosition(node.parentId, depth + 1) : null;
    if (!parent) {
      missingParent(node);
      return own;
    }
    return { x: parent.x + own.x, y: parent.y + own.y };
  };

  const absoluteNode = (id: string): FlowNode | undefined => {
    const node = store.getNode(id);
    if (!node) return undefined;
    const position = absolutePosition(id)!;
    return position === node.position ? node : { ...node, position };
  };

  const absoluteNodes = () =>
    store.nodeIds().flatMap((id) => {
      const node = store.getNode(id);
      return node && !node.hidden ? [absoluteNode(id)!] : [];
    });

  const isAncestor = (ancestorId: string, id: string): boolean => {
    let current = store.getNode(id)?.parentId;
    for (let depth = 0; current && depth < MAX_DEPTH; depth++) {
      if (current === ancestorId) return true;
      current = store.getNode(current)?.parentId;
    }
    return false;
  };

  const nodeZ = (id: string, depth = 0): number => {
    const node = store.getNode(id);
    if (!node) return 0;
    const own = (node.zIndex ?? 0) + (elevateOnSelect() && store.isNodeSelected(id) ? SELECTED_Z : 0);
    if (!node.parentId || depth >= MAX_DEPTH || !store.getNode(node.parentId)) return own;
    return Math.max(own, nodeZ(node.parentId, depth + 1) + 1);
  };

  const descendants = (id: string): string[] => {
    const out: string[] = [];
    const queue = [id];
    for (let i = 0; i < queue.length && i < 100000; i++) {
      for (const childId of store.nodeIds()) {
        if (store.getNode(childId)?.parentId === queue[i] && !out.includes(childId) && childId !== id) {
          out.push(childId);
          queue.push(childId);
        }
      }
    }
    return out;
  };

  return {
    absolutePosition: (id) => absolutePosition(id),
    absoluteNode,
    absoluteNodes,
    isAncestor,
    nodeZ: (id) => nodeZ(id),
    descendants,
  };
}
