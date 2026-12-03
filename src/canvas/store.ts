import { createMemo, createSignal, createStore, flush, reconcile, snapshot } from 'solid-js';
import { EdgeChange, NodeChange, SelectionState } from './changes';
import { isSameConnection } from './connection';
import { FlowEdge, FlowNode, FlowSnapshot, HandleBounds, Point, Size, Viewport } from './types';

/**
 * Told about every change after it has been applied. `replaceGraph` is the one
 * exception: like React Flow's `setNodes`, it is the app replacing the graph
 * wholesale, and reporting it would make an undo record itself again.
 */
export interface FlowListener {
  nodes?: (changes: NodeChange[]) => void;
  edges?: (changes: EdgeChange[]) => void;
  /** Called when the set of selected nodes / edges changes. */
  selection?: (selection: SelectionState) => void;
}

export interface FlowStore {
  /**
   * Run `fn` and apply its writes once at the end, so many updates make one render. Reads inside
   * see the state from before the batch. Outside a batch every write is visible on the next line.
   */
  batch: <T>(fn: () => T) => T;
  nodeIds: () => string[];
  nodeCount: () => number;
  nodes: () => FlowNode[];
  edges: FlowEdge[];
  viewport: () => Viewport;
  setViewport: (vp: Viewport | ((prev: Viewport) => Viewport)) => void;
  getNode: (id: string) => FlowNode | undefined;
  getEdge: (id: string) => FlowEdge | undefined;

  // Selection (kept apart from the items so a change touches only what flipped)
  isNodeSelected: (id: string) => boolean;
  isEdgeSelected: (id: string) => boolean;
  selectedNodeIds: () => string[];
  selectedEdgeIds: () => string[];
  /** Select exactly these (nodes in node order, edges in edge order). */
  setSelection: (selection: { nodes?: string[]; edges?: string[] }) => void;
  toggleNodeSelected: (id: string) => void;
  toggleEdgeSelected: (id: string) => void;
  clearSelection: () => void;
  /** Remove every selected node and edge, and the edges attached to removed nodes. */
  deleteSelected: () => void;
  /**
   * Make the nodes exactly this list (React Flow's `setNodes`): adds, removes,
   * edits, `selected` and order are all taken from it, and reported as the
   * changes they amount to. Removing a node removes its edges too. An order
   * change is reported as `remove` + `add` (with `index`) of the nodes that moved.
   */
  setNodes: (nodes: FlowNode[] | ((current: FlowNode[]) => FlowNode[])) => void;
  /** Same for edges (React Flow's `setEdges`). */
  setEdges: (edges: FlowEdge[] | ((current: FlowEdge[]) => FlowEdge[])) => void;
  /** Remove these nodes (and their edges) and edges in one change; returns what was removed. */
  removeElements: (ids: { nodes?: string[]; edges?: string[] }) => { nodes: FlowNode[]; edges: FlowEdge[] };

  // Every mutation goes through these
  applyNodeChanges: (changes: NodeChange[]) => void;
  applyEdgeChanges: (changes: EdgeChange[]) => void;

  // Conveniences, each one change
  moveNode: (id: string, position: Point, dragging?: boolean) => void;
  setNodeMeasured: (id: string, size: Size) => void;
  /** Merge into the node's data (or, with `replace`, make the data exactly `patch`); reported as a replace. */
  updateNodeData: (id: string, patch: Record<string, unknown>, options?: { replace?: boolean }) => void;
  addNode: (node: FlowNode) => void;
  removeNode: (id: string) => void;
  /** Adds the edge unless one with the same id or the same connection exists. Returns whether it was added. */
  addEdge: (edge: FlowEdge) => boolean;
  removeEdge: (id: string) => void;
  /** Merge fields into an edge (React Flow's `updateEdge`); reported as a replace. */
  updateEdge: (id: string, patch: Partial<Omit<FlowEdge, 'id'>>) => void;

  /** Measured handles of a node. Internal state: not part of `toObject()`, never reported. */
  getHandleBounds: (id: string) => readonly HandleBounds[];
  /** Whether the node's handles have been measured at least once (zero handles counts). */
  hasHandleBounds: (id: string) => boolean;
  setHandleBounds: (id: string, bounds: HandleBounds[]) => void;

  /** Replaces the whole graph without reporting changes. Viewport is kept when the snapshot has none. */
  replaceGraph: (snapshot: FlowSnapshot) => void;
  /** A detached copy in React Flow's `toObject()` shape. Unknown fields pass through. */
  toObject: () => FlowSnapshot;
  /** Returns the unsubscribe function. */
  subscribe: (listener: FlowListener) => () => void;
}

const DEFAULT_VIEWPORT: Viewport = { x: 0, y: 0, zoom: 1 };
const NO_HANDLES: readonly HandleBounds[] = Object.freeze([]);

function sameBounds(a: readonly HandleBounds[], b: readonly HandleBounds[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((x, i) => {
    const y = b[i];
    return (
      x.id === y.id &&
      x.type === y.type &&
      x.position === y.position &&
      x.x === y.x &&
      x.y === y.y &&
      x.width === y.width &&
      x.height === y.height &&
      x.connectable === y.connectable
    );
  });
}

/**
 * A detached plain copy: of a store value, or of what a caller hands in — which may hold the store's
 * own proxies (a node read from the store and spread: `{ ...store.getNode(id), data }`), which
 * `structuredClone` alone cannot copy (DataCloneError). `snapshot` takes them off first.
 */
const plain = <T>(value: T): T => structuredClone(snapshot(value));

/**
 * Copies one item (the store must not mutate the caller's objects) and pulls
 * `selected` out: selection lives in its own table. `toObject()` writes it back.
 */
function ingestOne<T extends { selected?: boolean }>(item: T): { item: T; selected: boolean | undefined } {
  const { selected, ...rest } = plain(item);
  return { item: rest as T, selected };
}

function ingest<T extends { id: string; selected?: boolean }>(list: readonly T[]): { items: T[]; selectedIds: string[] } {
  const selectedIds: string[] = [];
  const items = list.map((raw) => {
    const { item, selected } = ingestOne(raw);
    if (selected) selectedIds.push(raw.id);
    return item;
  });
  return { items, selectedIds };
}

/** Structural equality of plain data (key order does not matter). */
function sameData(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a).filter((k) => (a as Record<string, unknown>)[k] !== undefined);
  const kb = Object.keys(b).filter((k) => (b as Record<string, unknown>)[k] !== undefined);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => sameData((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** Without `selected` (kept apart from the items). */
const withoutSelected = <T extends { selected?: boolean }>(item: T): Omit<T, 'selected'> => {
  const { selected: _selected, ...rest } = item;
  return rest;
};

/**
 * Moves that turn `from` (ids) into `to`: for each position that holds the
 * wrong id, take the right one out and put it there. Applying them in order
 * with remove / add reproduces `to`.
 */
function orderMoves(from: string[], to: string[]): { id: string; index: number }[] {
  const mirror = [...from];
  const moves: { id: string; index: number }[] = [];
  to.forEach((id, index) => {
    if (mirror[index] === id) return;
    mirror.splice(mirror.indexOf(id), 1);
    mirror.splice(index, 0, id);
    moves.push({ id, index });
  });
  return moves;
}

function toRecord<T extends { id: string }>(list: T[]): Record<string, T> {
  const map: Record<string, T> = {};
  for (const item of list) map[item.id] = item;
  return map;
}

function toFlags(ids: string[]): Record<string, true> {
  const map: Record<string, true> = {};
  for (const id of ids) map[id] = true;
  return map;
}

/** Everything the store holds, in one Solid store so one draft can read what it just wrote. */
interface State {
  nodes: Record<string, FlowNode>;
  /** Order matters: later nodes draw on top (as in React Flow). */
  ids: string[];
  edges: FlowEdge[];
  // Selection is kept apart from the items: reading `selNodes[id]` tracks that one
  // key, so flipping a node's selection re-renders only that node.
  selNodes: Record<string, true>;
  selEdges: Record<string, true>;
  handles: Record<string, HandleBounds[]>;
}

/**
 * Solid's flush, except inside an onSettled callback (an app's onInit, say), where Solid forbids
 * it: writes made there are applied in the continuation of the flush already running.
 */
function flushNow() {
  try {
    flush();
  } catch (err) {
    if (err instanceof Error && /not reentrant/.test(err.message)) return;
    throw err;
  }
}

export function createFlowStore(initial: FlowSnapshot = { nodes: [], edges: [] }): FlowStore {
  const n0 = ingest(initial.nodes);
  const e0 = ingest(initial.edges);

  const [s, setS] = createStore<State>({
    nodes: toRecord(n0.items),
    ids: n0.items.map((n) => n.id),
    edges: e0.items,
    selNodes: toFlags(n0.selectedIds),
    selEdges: toFlags(e0.selectedIds),
    handles: {},
  });
  const [viewport, setViewportSignal] = createSignal<Viewport>(initial.viewport ?? DEFAULT_VIEWPORT);

  /**
   * Every write goes through here. Solid 2 holds writes until the next microtask; the store
   * flushes at once instead, so whoever called it (an event handler, the app, a test) reads the
   * new state on the next line.
   */
  let batchDepth = 0;
  const flushUnlessBatching = () => {
    if (batchDepth === 0) flushNow();
  };
  const write = (fn: (d: State) => void) => {
    setS((d) => {
      fn(d);
    });
    flushUnlessBatching();
  };

  /**
   * Runs `fn` and applies its writes once at the end (one render for many updates). Inside, reads
   * show the state from before the batch, as with any Solid 2 write; listeners still hear each change.
   */
  const batch = <T>(fn: () => T): T => {
    batchDepth++;
    try {
      return fn();
    } finally {
      if (--batchDepth === 0) {
        flushNow();
        // Listeners hear about the batch once its writes are applied, so the copies they get
        // (and the selection they are told about) are the new state, not the one before.
        const queued = pendingNotes.splice(0);
        for (const note of queued) note();
      }
    }
  };
  const pendingNotes: (() => void)[] = [];
  const whenApplied = (note: () => void) => {
    if (batchDepth > 0) pendingNotes.push(note);
    else note();
  };

  const setViewport = (vp: Viewport | ((prev: Viewport) => Viewport)) => {
    setViewportSignal(typeof vp === 'function' ? (prev) => vp(prev) : vp);
    flushUnlessBatching();
  };

  const listeners = new Set<FlowListener>();

  const nodes = createMemo(() => {
    const ids = s.ids;
    const list: FlowNode[] = [];
    for (let i = 0; i < ids.length; i++) {
      const n = s.nodes[ids[i]];
      if (n) list.push(n);
    }
    return list;
  });

  const nodeIds = () => s.ids;
  const nodeCount = () => s.ids.length;
  const getNode = (id: string): FlowNode | undefined => s.nodes[id];
  const getEdge = (id: string): FlowEdge | undefined => s.edges.find((e) => e.id === id);

  const isNodeSelected = (id: string) => s.selNodes[id] === true;
  const isEdgeSelected = (id: string) => s.selEdges[id] === true;
  const selectedNodeIds = () => s.ids.filter((id) => s.selNodes[id]);
  const selectedEdgeIds = () => s.edges.filter((e) => s.selEdges[e.id]).map((e) => e.id);

  /** A detached copy with `selected` written back, as listeners and `toObject()` see it. */
  const plainNode = (id: string): FlowNode => {
    const copy = plain(s.nodes[id]);
    if (s.selNodes[id]) copy.selected = true;
    return copy;
  };
  const plainEdge = (edge: FlowEdge): FlowEdge => {
    const copy = plain(edge);
    if (s.selEdges[edge.id]) copy.selected = true;
    return copy;
  };

  // ── Applying changes ──
  // Inner functions mutate the draft and record what actually happened; `commit`
  // runs them in one write and then tells the listeners.

  interface Applied {
    nodes: NodeChange[];
    edges: EdgeChange[];
    selection: boolean;
  }

  const setNodeSelected = (d: State, id: string, selected: boolean, out: Applied): boolean => {
    if ((d.selNodes[id] === true) === selected) return false;
    if (selected) d.selNodes[id] = true;
    else delete d.selNodes[id];
    out.selection = true;
    return true;
  };

  const setEdgeSelected = (d: State, id: string, selected: boolean, out: Applied): boolean => {
    if ((d.selEdges[id] === true) === selected) return false;
    if (selected) d.selEdges[id] = true;
    else delete d.selEdges[id];
    out.selection = true;
    return true;
  };

  const applyEdgesInner = (d: State, changes: readonly EdgeChange[], out: Applied) => {
    for (const change of changes) {
      switch (change.type) {
        case 'select':
          if (d.edges.some((e) => e.id === change.id) && setEdgeSelected(d, change.id, change.selected, out)) {
            out.edges.push(change);
          }
          break;
        case 'remove': {
          const i = d.edges.findIndex((e) => e.id === change.id);
          if (i === -1) break;
          d.edges.splice(i, 1);
          setEdgeSelected(d, change.id, false, out);
          out.edges.push(change);
          break;
        }
        case 'add': {
          const c = change.item;
          const connection = {
            source: c.source,
            sourceHandle: c.sourceHandle ?? null,
            target: c.target,
            targetHandle: c.targetHandle ?? null,
          };
          if (d.edges.some((e) => e.id === c.id || isSameConnection(e, connection))) break;
          const { item, selected } = ingestOne(c);
          d.edges.splice(change.index ?? d.edges.length, 0, item);
          if (selected) setEdgeSelected(d, c.id, true, out);
          out.edges.push({ ...change, item: plain(c) });
          break;
        }
        case 'replace': {
          const i = d.edges.findIndex((e) => e.id === change.id);
          if (i === -1) break;
          const { item, selected } = ingestOne({ ...change.item, id: change.id });
          reconcile(item)(d.edges[i]);
          if (selected !== undefined) setEdgeSelected(d, change.id, selected, out);
          out.edges.push({ ...change, item: plain(change.item) });
          break;
        }
      }
    }
  };

  const applyNodesInner = (d: State, changes: readonly NodeChange[], out: Applied) => {
    const attachedEdges: EdgeChange[] = [];
    for (const change of changes) {
      switch (change.type) {
        case 'position': {
          const node = d.nodes[change.id];
          if (!node) break;
          if (change.position) node.position = { ...change.position };
          out.nodes.push(change);
          break;
        }
        case 'dimensions': {
          const node = d.nodes[change.id];
          if (!node) break;
          const dim = change.dimensions;
          if (dim) {
            node.measured = { ...dim };
            const set = change.setAttributes;
            if (set === true || set === 'width') node.width = dim.width;
            if (set === true || set === 'height') node.height = dim.height;
          }
          out.nodes.push(change);
          break;
        }
        case 'select':
          if (d.nodes[change.id] && setNodeSelected(d, change.id, change.selected, out)) out.nodes.push(change);
          break;
        case 'remove': {
          const id = change.id;
          if (!d.nodes[id]) break;
          const i = d.ids.indexOf(id);
          if (i !== -1) d.ids.splice(i, 1);
          delete d.nodes[id];
          delete d.handles[id];
          setNodeSelected(d, id, false, out);
          for (const e of d.edges) {
            if (e.source === id || e.target === id) attachedEdges.push({ type: 'remove', id: e.id });
          }
          out.nodes.push(change);
          break;
        }
        case 'add': {
          const id = change.item.id;
          if (d.nodes[id]) break;
          const { item, selected } = ingestOne(change.item);
          d.nodes[id] = item;
          d.ids.splice(change.index ?? d.ids.length, 0, id);
          if (selected) setNodeSelected(d, id, true, out);
          out.nodes.push({ ...change, item: plain(change.item) });
          break;
        }
        case 'replace': {
          if (!d.nodes[change.id]) break;
          const { item, selected } = ingestOne({ ...change.item, id: change.id });
          reconcile(item)(d.nodes[change.id]);
          if (selected !== undefined) setNodeSelected(d, change.id, selected, out);
          out.nodes.push({ ...change, item: plain(change.item) });
          break;
        }
      }
    }
    // Edges attached to removed nodes go too (React Flow does the same when deleting).
    applyEdgesInner(d, attachedEdges, out);
  };

  const notify = (out: Applied) => {
    if (listeners.size === 0) return;
    whenApplied(() => notifyNow(out));
  };
  const notifyNow = (out: Applied) => {
    let selection: SelectionState | undefined;
    for (const l of [...listeners]) {
      if (out.nodes.length) l.nodes?.(out.nodes);
      if (out.edges.length) l.edges?.(out.edges);
      if (out.selection && l.selection) {
        selection ??= {
          nodes: selectedNodeIds().map(plainNode),
          edges: s.edges.filter((e) => s.selEdges[e.id]).map(plainEdge),
        };
        l.selection(selection);
      }
    }
  };

  const commit = (nodeChanges: readonly NodeChange[], edgeChanges: readonly EdgeChange[]): Applied => {
    const out: Applied = { nodes: [], edges: [], selection: false };
    write((d) => {
      applyNodesInner(d, nodeChanges, out);
      applyEdgesInner(d, edgeChanges, out);
    });
    notify(out);
    return out;
  };

  const applyNodeChanges = (changes: NodeChange[]) => void commit(changes, []);
  const applyEdgeChanges = (changes: EdgeChange[]) => void commit([], changes);

  // ── Selection ──

  const setSelection = (selection: { nodes?: string[]; edges?: string[] }) => {
    const wantNodes = new Set(selection.nodes ?? []);
    const wantEdges = new Set(selection.edges ?? []);
    const nodeChanges: NodeChange[] = [];
    for (const id of s.ids) {
      const want = wantNodes.has(id);
      if (isNodeSelected(id) !== want) nodeChanges.push({ type: 'select', id, selected: want });
    }
    const edgeChanges: EdgeChange[] = [];
    for (const e of s.edges) {
      const want = wantEdges.has(e.id);
      if (isEdgeSelected(e.id) !== want) edgeChanges.push({ type: 'select', id: e.id, selected: want });
    }
    commit(nodeChanges, edgeChanges);
  };

  const toggleNodeSelected = (id: string) => applyNodeChanges([{ type: 'select', id, selected: !isNodeSelected(id) }]);
  const toggleEdgeSelected = (id: string) => applyEdgeChanges([{ type: 'select', id, selected: !isEdgeSelected(id) }]);
  const clearSelection = () => setSelection({});

  const deleteSelected = () =>
    commit(
      selectedNodeIds().map((id) => ({ type: 'remove', id })),
      selectedEdgeIds().map((id) => ({ type: 'remove', id })),
    );

  const setNodes = (next: FlowNode[] | ((current: FlowNode[]) => FlowNode[])) => {
    const current = s.ids.filter((id) => s.nodes[id]).map(plainNode);
    const list = typeof next === 'function' ? next(current) : next;
    const wanted = new Set(list.map((n) => n.id));
    const out: Applied = { nodes: [], edges: [], selection: false };
    write((d) => {
      const changes: NodeChange[] = current.filter((n) => !wanted.has(n.id)).map((n) => ({ type: 'remove', id: n.id }));
      list.forEach((item, index) => {
        const was = current.find((n) => n.id === item.id);
        if (!was) {
          changes.push({ type: 'add', item: withoutSelected(item) as FlowNode, index });
        } else if (!sameData(withoutSelected(was), withoutSelected(item))) {
          changes.push({ type: 'replace', id: item.id, item: withoutSelected(item) as FlowNode });
        }
        if (!!was?.selected !== !!item.selected) changes.push({ type: 'select', id: item.id, selected: !!item.selected });
      });
      applyNodesInner(d, changes, out);
      const order = list.map((n) => n.id);
      const moves = orderMoves([...d.ids], order);
      if (moves.length) {
        for (const move of moves) {
          const node = plain(d.nodes[move.id]);
          if (d.selNodes[move.id]) node.selected = true;
          out.nodes.push({ type: 'remove', id: move.id }, { type: 'add', item: node, index: move.index });
        }
        d.ids.splice(0, d.ids.length, ...order);
      }
    });
    notify(out);
  };

  const setEdgeList = (next: FlowEdge[] | ((current: FlowEdge[]) => FlowEdge[])) => {
    const current = s.edges.map(plainEdge);
    const list = typeof next === 'function' ? next(current) : next;
    const wanted = new Set(list.map((e) => e.id));
    const out: Applied = { nodes: [], edges: [], selection: false };
    write((d) => {
      const changes: EdgeChange[] = current.filter((e) => !wanted.has(e.id)).map((e) => ({ type: 'remove', id: e.id }));
      list.forEach((item, index) => {
        const was = current.find((e) => e.id === item.id);
        if (!was) {
          changes.push({ type: 'add', item: withoutSelected(item) as FlowEdge, index });
        } else if (!sameData(withoutSelected(was), withoutSelected(item))) {
          changes.push({ type: 'replace', id: item.id, item: withoutSelected(item) as FlowEdge });
        }
        if (!!was?.selected !== !!item.selected) changes.push({ type: 'select', id: item.id, selected: !!item.selected });
      });
      applyEdgesInner(d, changes, out);
      const order = list.map((e) => e.id);
      const moves = orderMoves(
        d.edges.map((e) => e.id),
        order,
      );
      if (moves.length) {
        for (const move of moves) {
          const edge = plain(d.edges.find((e) => e.id === move.id)!);
          if (d.selEdges[move.id]) edge.selected = true;
          out.edges.push({ type: 'remove', id: move.id }, { type: 'add', item: edge, index: move.index });
        }
        const byId = new Map(d.edges.map((e) => [e.id, plain(e)]));
        reconcile(
          order.map((id) => byId.get(id)!),
          'id',
        )(d.edges);
      }
    });
    notify(out);
  };

  const removeElements = (ids: { nodes?: string[]; edges?: string[] }) => {
    const nodeIdsToGo = (ids.nodes ?? []).filter((id) => s.nodes[id]);
    const goingNodes = new Set(nodeIdsToGo);
    const removedNodes = nodeIdsToGo.map(plainNode);
    const removedEdges = s.edges
      .filter((e) => (ids.edges ?? []).includes(e.id) || goingNodes.has(e.source) || goingNodes.has(e.target))
      .map(plainEdge);
    commit(
      nodeIdsToGo.map((id) => ({ type: 'remove', id })),
      (ids.edges ?? []).map((id) => ({ type: 'remove', id })),
    );
    return { nodes: removedNodes, edges: removedEdges };
  };

  // ── Conveniences ──

  const moveNode = (id: string, position: Point, dragging?: boolean) =>
    applyNodeChanges([
      { type: 'position', id, position: { x: position.x, y: position.y }, ...(dragging === undefined ? {} : { dragging }) },
    ]);

  const setNodeMeasured = (id: string, size: Size) => {
    const node = s.nodes[id];
    if (!node) return;
    if (node.measured?.width === size.width && node.measured?.height === size.height) return;
    applyNodeChanges([{ type: 'dimensions', id, dimensions: { width: size.width, height: size.height } }]);
  };

  /** Whether anyone listens for node changes (a listener may leave `nodes` out). */
  const hearsNodes = (): boolean => {
    for (const l of listeners) if (l.nodes) return true;
    return false;
  };

  // Writes only the keys that differ, so a node re-renders just the parts that read them,
  // and copies the node for listeners only when one listens for nodes. Reported as a
  // `replace` of the whole node, the same change `applyNodeChanges` would report.
  const updateNodeData = (id: string, patch: Record<string, unknown>, options?: { replace?: boolean }) => {
    if (!s.nodes[id]) return;
    write((d) => {
      const node = d.nodes[id];
      const current = node.data as Record<string, unknown> | undefined;
      if (!current) {
        node.data = plain(patch);
        return;
      }
      if (options?.replace) {
        for (const key of Object.keys(current)) if (!(key in patch)) delete current[key];
      }
      for (const key in patch) {
        const value = patch[key];
        if (sameData(current[key], value)) continue;
        // Objects are copied: the store must not hold (or later mutate) the caller's objects.
        if (typeof value === 'object' && value !== null && typeof current[key] === 'object' && current[key] !== null) {
          reconcile(plain(value))(current[key] as object);
        } else {
          current[key] = typeof value === 'object' && value !== null ? plain(value) : value;
        }
      }
    });
    if (!hearsNodes()) return;
    whenApplied(() => {
      if (s.nodes[id]) notifyNow({ nodes: [{ type: 'replace', id, item: plain(s.nodes[id]) }], edges: [], selection: false });
    });
  };

  const addNode = (node: FlowNode) => {
    if (s.nodes[node.id]) applyNodeChanges([{ type: 'replace', id: node.id, item: node }]);
    else applyNodeChanges([{ type: 'add', item: node }]);
  };

  const removeNode = (id: string) => applyNodeChanges([{ type: 'remove', id }]);

  const addEdge = (edge: FlowEdge): boolean => commit([], [{ type: 'add', item: edge }]).edges.length > 0;

  const removeEdge = (id: string) => applyEdgeChanges([{ type: 'remove', id }]);

  const updateEdge = (id: string, patch: Partial<Omit<FlowEdge, 'id'>>) => {
    const edge = getEdge(id);
    if (!edge) return;
    const current = plain(edge);
    applyEdgeChanges([{ type: 'replace', id, item: { ...current, ...patch, id } }]);
  };

  // ── Internal measurements ──

  const getHandleBounds = (id: string): readonly HandleBounds[] => s.handles[id] ?? NO_HANDLES;

  const hasHandleBounds = (id: string) => s.handles[id] !== undefined;

  const setHandleBounds = (id: string, bounds: HandleBounds[]) => {
    if (!s.nodes[id]) return;
    // The first measurement is recorded even when empty: "no handles" is an answer.
    if (s.handles[id] !== undefined && sameBounds(s.handles[id], bounds)) return;
    write((d) => {
      if (d.handles[id]) reconcile(bounds)(d.handles[id]);
      else d.handles[id] = bounds;
    });
  };

  // ── Whole graph ──

  const replaceGraph = (snapshot: FlowSnapshot) => {
    const n = ingest(snapshot.nodes);
    const e = ingest(snapshot.edges);
    write((d) => {
      const keep = new Set(n.items.map((node) => node.id));
      for (const id of Object.keys(d.nodes)) if (!keep.has(id)) delete d.nodes[id];
      for (const node of n.items) {
        if (d.nodes[node.id]) reconcile(node)(d.nodes[node.id]);
        else d.nodes[node.id] = node;
      }
      // Keep measurements of nodes that stay: their components are not
      // re-created, so their handles would not be measured again.
      for (const id of Object.keys(d.handles)) if (!keep.has(id)) delete d.handles[id];
      d.ids.splice(0, d.ids.length, ...n.items.map((node) => node.id));
      reconcile(e.items, 'id')(d.edges);
      reconcile(toFlags(n.selectedIds))(d.selNodes);
      reconcile(toFlags(e.selectedIds))(d.selEdges);
    });
    if (snapshot.viewport) setViewport(snapshot.viewport);
  };

  const toObject = (): FlowSnapshot => ({
    nodes: s.ids.filter((id) => s.nodes[id]).map(plainNode),
    edges: s.edges.map(plainEdge),
    viewport: { ...viewport() },
  });

  const subscribe = (listener: FlowListener) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  return {
    batch,
    nodeIds,
    nodeCount,
    nodes,
    // A getter: reading `s.edges` here would read the store where the store is made (often a
    // component's body), which Solid 2 warns about.
    get edges() {
      return s.edges;
    },
    viewport,
    setViewport,
    getNode,
    getEdge,
    isNodeSelected,
    isEdgeSelected,
    selectedNodeIds,
    selectedEdgeIds,
    setSelection,
    toggleNodeSelected,
    toggleEdgeSelected,
    clearSelection,
    deleteSelected,
    setNodes,
    setEdges: setEdgeList,
    removeElements,
    applyNodeChanges,
    applyEdgeChanges,
    moveNode,
    setNodeMeasured,
    updateNodeData,
    addNode,
    removeNode,
    addEdge,
    removeEdge,
    updateEdge,
    getHandleBounds,
    hasHandleBounds,
    setHandleBounds,
    replaceGraph,
    toObject,
    subscribe,
  };
}
