import { snapshot, untrack } from 'solid-js';
import { getNodesBounds, intersectingNodes, rectIntersects } from './bounds';
import { nodeRect, Rect } from './selection';
import { FlowStore } from './store';
import { NodeGeometry } from './nodeGeometry';
import { boundsOf } from './toolbar';
import { FlowEdge, FlowNode, FlowSnapshot, Point, Size, Viewport } from './types';
import { clampZoom, easeCubicInOut, getViewportForBounds, interpolateViewport, zoomAround } from './viewport';

export interface ViewportOptions {
  /** Animate over this many milliseconds. Default 0 (jump). */
  duration?: number;
}

export interface FitViewOptions extends ViewportOptions {
  /** Space around the nodes, as a fraction of their bounds. Default 0.1. */
  padding?: number;
  minZoom?: number;
  maxZoom?: number;
  /** Fit only these nodes. Default: all. */
  nodes?: { id: string }[];
}

type Update<T> = Partial<T> | ((current: T) => Partial<T>);

/**
 * What `useReactFlow()` gives in React Flow, for the canvas it belongs to.
 * Get it with `useNaviiFlow()` inside the canvas, or from `onInit` outside it.
 * Viewport helpers return a promise that settles when the move (and any
 * animation) is done; they never report `onMoveEnd`, which is for the person.
 */
export interface NaviiFlowInstance {
  getViewport: () => Viewport;
  setViewport: (viewport: Viewport, options?: ViewportOptions) => Promise<boolean>;
  getZoom: () => number;
  zoomIn: (options?: ViewportOptions) => Promise<boolean>;
  zoomOut: (options?: ViewportOptions) => Promise<boolean>;
  zoomTo: (zoom: number, options?: ViewportOptions) => Promise<boolean>;
  /** Centre the canvas on a world point (keeping the zoom unless one is given). */
  setCenter: (x: number, y: number, options?: ViewportOptions & { zoom?: number }) => Promise<boolean>;
  /** Show all (or some) nodes. Resolves false when there is nothing to fit. */
  fitView: (options?: FitViewOptions) => Promise<boolean>;
  /** Client (screen) coordinates -> world coordinates. */
  screenToFlowPosition: (point: Point) => Point;
  flowToScreenPosition: (point: Point) => Point;

  getNodes: () => FlowNode[];
  getEdges: () => FlowEdge[];
  getNode: (id: string) => FlowNode | undefined;
  getEdge: (id: string) => FlowEdge | undefined;
  /** Make the nodes exactly this list (React Flow's `setNodes`; see FlowStore.setNodes). */
  setNodes: (nodes: FlowNode[] | ((current: FlowNode[]) => FlowNode[])) => void;
  setEdges: (edges: FlowEdge[] | ((current: FlowEdge[]) => FlowEdge[])) => void;
  addNodes: (nodes: FlowNode | FlowNode[]) => void;
  addEdges: (edges: FlowEdge | FlowEdge[]) => void;
  /** Merge into the node (or replace it with `{ replace: true }`). */
  updateNode: (id: string, update: Update<FlowNode>, options?: { replace?: boolean }) => void;
  /** Merge into `data` (or replace it with `{ replace: true }`). */
  updateNodeData: (id: string, update: Update<Record<string, unknown>>, options?: { replace?: boolean }) => void;
  updateEdge: (id: string, update: Update<FlowEdge>, options?: { replace?: boolean }) => void;
  /** Remove nodes (with their edges) and edges in one change. */
  deleteElements: (elements: {
    nodes?: { id: string }[];
    edges?: { id: string }[];
  }) => Promise<{ deletedNodes: FlowNode[]; deletedEdges: FlowEdge[] }>;
  toObject: () => FlowSnapshot;
  /**
   * Nodes that overlap a node (by id or object: its current rectangle, itself left out) or a
   * rectangle in world coordinates. `partially` false: only nodes lying entirely inside. `nodes`
   * defaults to all of them. React Flow's names and rules.
   */
  getIntersectingNodes: (target: { id: string } | Rect, partially?: boolean, nodes?: FlowNode[]) => FlowNode[];
  isNodeIntersecting: (target: { id: string } | Rect, area: Rect, partially?: boolean) => boolean;
  /**
   * Move a node into another (`parentId`) or out of any (null), keeping it where it is drawn: its
   * position becomes relative to the new parent (React Flow's `changeParent`). Refused for a node
   * that would end up inside itself.
   */
  changeParent: (nodeId: string, parentId: string | null) => void;
  /** The rectangle around these nodes (by id or object), in world coordinates. */
  getNodesBounds: (nodes: (string | { id: string })[]) => Rect;
  /** Apply the writes made in `fn` once at the end (one render for many updates); see `FlowStore.batch`. */
  batch: <T>(fn: () => T) => T;
}

/** What a deletion would remove: the nodes, and the edges named or attached to them. */
export interface Deletion {
  nodes: FlowNode[];
  edges: FlowEdge[];
}

/** React Flow's `onBeforeDelete`: false keeps everything, a `Deletion` replaces what goes. */
export type OnBeforeDelete = (deletion: Deletion) => boolean | Deletion | Promise<boolean | Deletion>;

export interface InstanceDeps {
  store: FlowStore;
  /** Asked before anything is deleted (from `deleteElements` or the delete key). */
  onBeforeDelete?: () => OnBeforeDelete | undefined;
  /** Told what was deleted. */
  onDeleted?: (deleted: Deletion) => void;
  /** The canvas element's rectangle on screen. */
  containerRect: () => DOMRect;
  canvasSize: () => Size;
  zoomLimits: () => [number, number];
  /** Where nodes really are (parents, origins); without it, `position` is taken as the world top-left. */
  geometry?: NodeGeometry;
  /** Where the instance's viewport changes go; default the store (a controlled canvas reports them instead). */
  writeViewport?: (vp: Viewport) => void;
  /** Applied to every viewport the instance sets (the canvas's `translateExtent`). */
  constrainViewport?: (vp: Viewport) => Viewport;
  onAnimating?: (active: boolean) => void;
}

/** Step per zoomIn / zoomOut (React Flow's). */
const ZOOM_STEP = 1.2;

export function createFlowInstance(deps: InstanceDeps): NaviiFlowInstance & { stopAnimation: () => void } {
  const { store } = deps;
  let frame = 0;
  let settle: ((done: boolean) => void) | undefined;

  /** Stop a running animation where it is (a person grabbing the canvas does this). */
  const stopAnimation = () => {
    if (frame) {
      cancelAnimationFrame(frame);
      frame = 0;
      deps.onAnimating?.(false);
    }
    settle?.(false);
    settle = undefined;
  };

  const write = (vp: Viewport) => (deps.writeViewport ? deps.writeViewport(vp) : store.setViewport(vp));
  const moveTo = (wanted: Viewport, options?: ViewportOptions): Promise<boolean> => {
    stopAnimation();
    const target = deps.constrainViewport ? deps.constrainViewport(wanted) : wanted;
    const duration = options?.duration ?? 0;
    if (duration <= 0 || typeof requestAnimationFrame === 'undefined') {
      write(target);
      return Promise.resolve(true);
    }
    const from = store.viewport();
    const { width, height } = deps.canvasSize();
    const started = performance.now();
    deps.onAnimating?.(true);
    return new Promise((resolve) => {
      settle = resolve;
      const step = (now: number) => {
        const t = Math.min(1, (now - started) / duration);
        write(t >= 1 ? target : interpolateViewport(from, target, easeCubicInOut(t), width, height));
        if (t < 1) {
          frame = requestAnimationFrame(step);
        } else {
          frame = 0;
          settle = undefined;
          deps.onAnimating?.(false);
          resolve(true);
        }
      };
      frame = requestAnimationFrame(step);
    });
  };

  const zoomBy = (factor: number, options?: ViewportOptions) => {
    const [min, max] = deps.zoomLimits();
    const vp = store.viewport();
    const { width, height } = deps.canvasSize();
    return moveTo(zoomAround(vp, clampZoom(vp.zoom * factor, min, max), width / 2, height / 2), options);
  };

  const plain = <T>(v: T): T => structuredClone(snapshot(v));
  /** The node where it is drawn (parents and origins applied). */
  const absolute = (id: string): FlowNode | undefined => (deps.geometry ? deps.geometry.absoluteNode(id) : store.getNode(id));
  /** Every drawn node, where it is drawn. */
  const absoluteAll = (): FlowNode[] => (deps.geometry ? deps.geometry.absoluteNodes() : store.nodes().filter((n) => !n.hidden));
  /** A node's current rectangle (by id), or the rectangle given. */
  const areaOf = (target: { id: string } | Rect): Rect | null => {
    if ('id' in target) {
      const node = absolute(target.id);
      return node ? nodeRect(node) : null;
    }
    return target;
  };

  const resolve = <T>(update: Update<T>, current: T): Partial<T> =>
    typeof update === 'function' ? (update as (c: T) => Partial<T>)(current) : update;

  return untrackedMethods({
    stopAnimation,
    getViewport: () => ({ ...store.viewport() }),
    setViewport: (viewport, options) => moveTo({ ...viewport }, options),
    getZoom: () => store.viewport().zoom,
    zoomIn: (options) => zoomBy(ZOOM_STEP, options),
    zoomOut: (options) => zoomBy(1 / ZOOM_STEP, options),
    zoomTo: (zoom, options) => zoomBy(zoom / store.viewport().zoom, options),
    setCenter: (x, y, options) => {
      const [min, max] = deps.zoomLimits();
      const zoom = clampZoom(options?.zoom ?? store.viewport().zoom, min, max);
      const { width, height } = deps.canvasSize();
      return moveTo({ zoom, x: width / 2 - x * zoom, y: height / 2 - y * zoom }, options);
    },
    fitView: (options) => {
      const ids = options?.nodes ? new Set(options.nodes.map((n) => n.id)) : null;
      const rects = absoluteAll()
        .filter((n) => !ids || ids.has(n.id))
        .map(nodeRect);
      const bounds = boundsOf(rects);
      if (!bounds) return Promise.resolve(false);
      const [min, max] = deps.zoomLimits();
      const { width, height } = deps.canvasSize();
      const target = getViewportForBounds(bounds, width, height, options?.minZoom ?? min, options?.maxZoom ?? max, options?.padding ?? 0.1);
      return moveTo(target, options);
    },
    screenToFlowPosition: (point) => {
      const rect = deps.containerRect();
      const vp = store.viewport();
      return { x: (point.x - rect.left - vp.x) / vp.zoom, y: (point.y - rect.top - vp.y) / vp.zoom };
    },
    flowToScreenPosition: (point) => {
      const rect = deps.containerRect();
      const vp = store.viewport();
      return { x: point.x * vp.zoom + vp.x + rect.left, y: point.y * vp.zoom + vp.y + rect.top };
    },

    getNodes: () => store.toObject().nodes,
    getEdges: () => store.toObject().edges,
    getNode: (id) => (store.getNode(id) ? store.toObject().nodes.find((n) => n.id === id) : undefined),
    getEdge: (id) => (store.getEdge(id) ? store.toObject().edges.find((e) => e.id === id) : undefined),
    setNodes: (nodes) => store.setNodes(nodes),
    setEdges: (edges) => store.setEdges(edges),
    addNodes: (nodes) => store.applyNodeChanges((Array.isArray(nodes) ? nodes : [nodes]).map((item) => ({ type: 'add', item }))),
    addEdges: (edges) => store.applyEdgeChanges((Array.isArray(edges) ? edges : [edges]).map((item) => ({ type: 'add', item }))),
    updateNode: (id, update, options) => {
      const node = store.getNode(id);
      if (!node) return;
      const current = plain(node);
      const next = resolve(update, current);
      const item = options?.replace ? ({ ...next, id } as FlowNode) : { ...current, ...next, id };
      store.applyNodeChanges([{ type: 'replace', id, item }]);
    },
    updateNodeData: (id, update, options) => {
      const node = store.getNode(id);
      if (!node) return;
      const next = typeof update === 'function' ? update(plain(node.data)) : update;
      store.updateNodeData(id, next, options);
    },
    updateEdge: (id, update, options) => {
      const edge = store.getEdge(id);
      if (!edge) return;
      const current = plain(edge);
      const next = resolve(update, current);
      const item = options?.replace ? ({ ...next, id } as FlowEdge) : { ...current, ...next, id };
      store.applyEdgeChanges([{ type: 'replace', id, item }]);
    },
    deleteElements: async (elements) => {
      const nodeIds = new Set((elements.nodes ?? []).map((n) => n.id).filter((id) => store.getNode(id)));
      // A parent goes with everything inside it (React Flow's).
      if (deps.geometry) for (const id of [...nodeIds]) for (const child of deps.geometry.descendants(id)) nodeIds.add(child);
      const edgeIds = new Set((elements.edges ?? []).map((e) => e.id).filter((id) => store.getEdge(id)));
      let deletion: Deletion = {
        nodes: [...nodeIds].map((id) => plain(store.getNode(id)!)),
        edges: store.edges.filter((e) => edgeIds.has(e.id) || nodeIds.has(e.source) || nodeIds.has(e.target)).map((e) => plain(e)),
      };
      if (deletion.nodes.length === 0 && deletion.edges.length === 0) return { deletedNodes: [], deletedEdges: [] };
      const ask = deps.onBeforeDelete?.();
      if (ask) {
        const answer = await ask(deletion);
        if (answer === false) return { deletedNodes: [], deletedEdges: [] };
        if (answer !== true) deletion = answer;
      }
      const removed = store.removeElements({
        nodes: deletion.nodes.map((n) => n.id),
        edges: deletion.edges.map((e) => e.id),
      });
      if (removed.nodes.length > 0 || removed.edges.length > 0) deps.onDeleted?.({ nodes: removed.nodes, edges: removed.edges });
      return { deletedNodes: removed.nodes, deletedEdges: removed.edges };
    },
    toObject: () => store.toObject(),
    changeParent: (nodeId, parentId) => {
      const node = store.getNode(nodeId);
      if (!node || parentId === nodeId) return;
      if (parentId !== null && (!store.getNode(parentId) || deps.geometry?.isAncestor(nodeId, parentId))) return;
      // Keep the node where it is drawn: shift its position by how far the parent's top-left moves.
      const parentAt = (id: string | null | undefined) =>
        id ? (deps.geometry?.absolutePosition(id) ?? store.getNode(id)?.position ?? { x: 0, y: 0 }) : { x: 0, y: 0 };
      const from = parentAt(node.parentId);
      const to = parentAt(parentId);
      const { parentId: _old, ...rest } = plain(node);
      const next: FlowNode = { ...rest, position: { x: node.position.x + from.x - to.x, y: node.position.y + from.y - to.y } };
      if (parentId !== null) next.parentId = parentId;
      store.applyNodeChanges([{ type: 'replace', id: nodeId, item: next }]);
    },
    getIntersectingNodes: (target, partially = true, nodes) => {
      const area = areaOf(target);
      if (!area) return [];
      const excludeId = 'id' in target ? target.id : undefined;
      const candidates = nodes ? nodes.map((n) => absolute(n.id) ?? n) : absoluteAll();
      return intersectingNodes(candidates, area, partially, excludeId).map((n) => plain(store.getNode(n.id) ?? n));
    },
    isNodeIntersecting: (target, area, partially = true) => {
      const rect = areaOf(target);
      return !!rect && rectIntersects(rect, area, partially);
    },
    getNodesBounds: (nodes) =>
      getNodesBounds(nodes.map((n) => absolute(typeof n === 'string' ? n : n.id)).filter((n): n is FlowNode => n !== undefined)),
    batch: (fn) => store.batch(fn),
  });
}

/**
 * The instance is for commands (React Flow's `useReactFlow()`): what a method reads is read once,
 * not followed. So calling one from an effect's callback (`onInit`, a first `fitView` once the
 * nodes are measured) is not the untracked read Solid 2 warns about. To follow the nodes in JSX
 * or a memo, read the store or `useNodes()` instead.
 */
function untrackedMethods<T extends object>(api: T): T {
  for (const key of Object.keys(api) as (keyof T)[]) {
    const fn = api[key];
    if (typeof fn === 'function') {
      api[key] = ((...args: unknown[]) => untrack(() => (fn as (...a: unknown[]) => unknown)(...args))) as T[keyof T];
    }
  }
  return api;
}
