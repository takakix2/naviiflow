import { Accessor, createMemo, createSignal, createContext, onCleanup, useContext } from 'solid-js';
import { SelectionState } from './changes';
import { NaviiFlowInstance } from './instance';
import { MarkerRegistry } from './markers';
import { AriaLabelConfig } from './a11y';
import { NodeGeometry } from './nodeGeometry';
import { FlowStore } from './store';
import { SnapGrid } from './snap';
import { ActiveHandle, ConnectionMode, FlowEdge, FlowNode, HandleBounds, HandleStatus, Point, Size, Viewport } from './types';
import { NodeConnection, nodeConnections, NodeData, nodeDataOf } from './graph';

/** What `<FlowCanvas>` shares with the components inside it. Not public API. */
export interface FlowInternals {
  store: FlowStore;
  connectionMode: Accessor<ConnectionMode>;
  draggingHandle: Accessor<ActiveHandle | null>;
  /** While connecting: the valid handle nearest the pointer within connectionRadius. */
  closestHandle: Accessor<ActiveHandle | null>;
  handleStatus: (self: ActiveHandle) => HandleStatus;
  startConnect: (from: ActiveHandle, e: PointerEvent) => void;
  /**
   * A press on a handle with an edge in it (`reconnectFromHandle`): that edge's end is picked up
   * instead of a new line starting. Returns whether it was.
   */
  pickUpEdge: (from: ActiveHandle, e: PointerEvent) => boolean;
  /** Completes the drag on `target`. Returns whether a connection was made. */
  drop: (target: ActiveHandle) => boolean;
  /** The handle a click connection started from (connectOnClick), waiting for the second click. */
  clickConnectFrom: Accessor<ActiveHandle | null>;
  clickConnect: (self: ActiveHandle, e: MouseEvent, canStart: boolean, canEnd: boolean) => void;
  /** Ask for the node's handles to be measured again (after the next layout). */
  scheduleMeasure: (nodeId: string) => void;
  markers: MarkerRegistry;
  /** HTML layer over the edges, in world coordinates (target of `<EdgeLabelRenderer>`). */
  edgeLabelLayer: Accessor<HTMLElement | undefined>;
  /** HTML layer above the nodes, in world coordinates (target of `<ViewportPortal>`). */
  viewportPortalLayer: Accessor<HTMLElement | undefined>;
  /** HTML layer in screen coordinates (target of `<NodeToolbar>`). */
  nodeToolbarLayer: Accessor<HTMLElement | undefined>;
  /** Size of the canvas element in screen pixels. */
  canvasSize: Accessor<Size>;
  /** A move by the person happened (wheel-like: the end is reported after a quiet spell). */
  scheduleMoveEnd: (event?: Event | null) => void;
  /** [minZoom, maxZoom] of the canvas. */
  zoomLimits: Accessor<[number, number]>;
  /** The grid drags and resizes land on, or null when the canvas does not snap. */
  snapGrid: Accessor<SnapGrid | null>;
  /** Where nodes really are (parents, origins). */
  geometry: NodeGeometry;
  /** The canvas's screen-reader wording (its ariaLabelConfig over the English defaults). */
  ariaLabel: <K extends keyof AriaLabelConfig>(key: K) => AriaLabelConfig[K];
  /** Whether nodes can be dragged / connected / selected now (`<Controls>`' lock). */
  interactive: Accessor<boolean>;
  setInteractive: (on: boolean) => void;
  /** Set the viewport for the person (kept inside the canvas's translateExtent). */
  setViewport: (next: Viewport | ((prev: Viewport) => Viewport)) => void;
  /** Whether lines may start or end at this node's handles (its `connectable`, else `nodesConnectable`). */
  canConnect: (nodeId: string) => boolean;
  instance: NaviiFlowInstance & { stopAnimation: () => void };
}

// `null` when not provided: Solid 2's useContext throws for a context with no default, which would
// skip the clearer errors below (and halt the reactive system).
export const FlowContext = createContext<FlowInternals | null>(null);
export const NodeIdContext = createContext<string | null>(null);

export function useFlowInternals(): FlowInternals {
  const ctx = useContext(FlowContext);
  if (!ctx) throw new Error('naviiflow: this component must be rendered inside <FlowCanvas>');
  return ctx;
}

/** The store of the surrounding canvas. */
export function useFlow(): FlowStore {
  return useFlowInternals().store;
}

/** The canvas's helpers: viewport, coordinates, node / edge edits (React Flow's `useReactFlow()`). */
export function useNaviiFlow(): NaviiFlowInstance {
  return useFlowInternals().instance;
}

/** Id of the node being rendered (React Flow's `useNodeId()`). */
export function useNodeId(): string {
  const id = useContext(NodeIdContext);
  if (id === null) throw new Error('naviiflow: useNodeId() must be called inside a node component');
  return id;
}

export interface ConnectionState {
  inProgress: boolean;
  from: ActiveHandle | null;
}

/** Whether a connection is being dragged, and from where (React Flow's `useConnection()`). */
export function useConnection(): Accessor<ConnectionState> {
  const { draggingHandle } = useFlowInternals();
  return () => {
    const from = draggingHandle();
    return { inProgress: from !== null, from };
  };
}

/** The current pan and zoom (React Flow's `useViewport()`; here an accessor). */
export function useViewport(): Accessor<Viewport> {
  return useFlowInternals().store.viewport;
}

/**
 * True once there are nodes and every one of them has been measured
 * (React Flow's `useNodesInitialized()`). A good moment for a first `fitView`.
 */
export function useNodesInitialized(): Accessor<boolean> {
  const { store } = useFlowInternals();
  return () => {
    const nodes = store.nodes();
    return nodes.length > 0 && nodes.every((n) => (n.measured?.width ?? 0) > 0 && (n.measured?.height ?? 0) > 0);
  };
}

/**
 * Ask for nodes' handles to be measured again, e.g. after their content moved
 * them without resizing the node (React Flow's `useUpdateNodeInternals()`).
 */
export function useUpdateNodeInternals(): (ids: string | string[]) => void {
  const { scheduleMeasure } = useFlowInternals();
  return (ids) => (Array.isArray(ids) ? ids : [ids]).forEach(scheduleMeasure);
}

/**
 * The nodes, with `selected` set on the selected ones (React Flow's `useNodes()`; here an
 * accessor). Re-runs what reads it on any change to any node: for one node, read `useFlow().getNode`.
 */
export function useNodes(): Accessor<FlowNode[]> {
  const { store } = useFlowInternals();
  return createMemo(() => store.nodes().map((n) => (store.isNodeSelected(n.id) ? { ...n, selected: true } : n)));
}

/** The edges, with `selected` set on the selected ones (React Flow's `useEdges()`; here an accessor). */
export function useEdges(): Accessor<FlowEdge[]> {
  const { store } = useFlowInternals();
  return createMemo(() => store.edges.map((e) => (store.isEdgeSelected(e.id) ? { ...e, selected: true } : e)));
}

/**
 * A value derived from the store, recomputed when what it read changes (React Flow's
 * `useStore(selector)`; the selector gets naviiflow's store, not React Flow's internal state).
 */
export function useStore<T>(selector: (store: FlowStore) => T): Accessor<T> {
  const { store } = useFlowInternals();
  return createMemo(() => selector(store));
}

/** Called whenever the selection changes, for as long as the calling component lives (React Flow's). */
export function useOnSelectionChange(options: { onChange: (selection: SelectionState) => void }): void {
  const { store } = useFlowInternals();
  onCleanup(store.subscribe({ selection: (selection) => options.onChange(selection) }));
}

/**
 * Whether a key is held (React Flow's `useKeyPress`; here an accessor). Matches `KeyboardEvent.key`
 * or `.code`; an array means any of them. Works outside a canvas too. Let go when the window loses focus.
 */
export function useKeyPress(keyCode: string | string[] | null): Accessor<boolean> {
  const codes = keyCode === null ? [] : Array.isArray(keyCode) ? keyCode : [keyCode];
  const held = new Set<string>();
  const [pressed, setPressed] = createSignal(false);
  const matches = (e: KeyboardEvent) => codes.find((c) => c === e.key || c === e.code);
  const down = (e: KeyboardEvent) => {
    const code = matches(e);
    if (!code) return;
    held.add(code);
    setPressed(true);
  };
  const up = (e: KeyboardEvent) => {
    const code = matches(e);
    if (!code) return;
    held.delete(code);
    setPressed(held.size > 0);
  };
  const reset = () => {
    held.clear();
    setPressed(false);
  };
  if (typeof window !== 'undefined' && codes.length > 0) {
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', reset);
    onCleanup(() => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', reset);
    });
  }
  return pressed;
}

/**
 * The data (with id and type) of one node, or of several (React Flow's `useNodesData`; here an
 * accessor). Re-runs only when those nodes' data, type or presence change.
 */
export function useNodesData(id: string): Accessor<NodeData | null>;
export function useNodesData(ids: string[]): Accessor<NodeData[]>;
export function useNodesData(idOrIds: string | string[]): Accessor<NodeData | null> | Accessor<NodeData[]> {
  const { store } = useFlowInternals();
  if (Array.isArray(idOrIds)) {
    return createMemo(() =>
      idOrIds.flatMap((id) => {
        const node = store.getNode(id);
        return node ? [nodeDataOf(node)] : [];
      }),
    );
  }
  return createMemo(() => {
    const node = store.getNode(idOrIds);
    return node ? nodeDataOf(node) : null;
  });
}

/** A node as the canvas sees it (React Flow's `InternalNode`): where it is drawn, its stacking order, its handles. */
export interface InternalNode extends FlowNode {
  internals: {
    /** Top-left in world coordinates (parents and origin applied). */
    positionAbsolute: Point;
    z: number;
    handleBounds: { source: HandleBounds[]; target: HandleBounds[] };
  };
}

/** The node with what the canvas worked out about it (React Flow's `useInternalNode`; here an accessor). */
export function useInternalNode(id: string): Accessor<InternalNode | undefined> {
  const { store, geometry } = useFlowInternals();
  return createMemo(() => {
    const node = store.getNode(id);
    if (!node) return undefined;
    const bounds = store.getHandleBounds(id);
    return {
      ...node,
      internals: {
        positionAbsolute: geometry.absolutePosition(id) ?? node.position,
        z: geometry.nodeZ(id),
        handleBounds: {
          source: bounds.filter((b) => b.type === 'source'),
          target: bounds.filter((b) => b.type === 'target'),
        },
      },
    };
  });
}

/**
 * The edges at a node (React Flow's `useNodeConnections`; here an accessor): `id` defaults to the
 * node being rendered; `handleType` keeps one side, `handleId` one handle.
 */
export function useNodeConnections(
  params: { id?: string; handleType?: 'source' | 'target'; handleId?: string | null } = {},
): Accessor<NodeConnection[]> {
  const { store } = useFlowInternals();
  const contextId = useContext(NodeIdContext);
  const id = params.id ?? contextId;
  if (id === null) throw new Error('naviiflow: useNodeConnections() needs an id outside a node component');
  return createMemo(() => nodeConnections(store.edges, id, params.handleType, params.handleId));
}
