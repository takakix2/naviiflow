/** @jsxImportSource @solidjs/web */
import { createEffect, createMemo, createSignal, dynamicComponent, For, onCleanup, onSettled, Show, snapshot } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { EdgeChange, NodeChange, SelectionState } from './changes';
import { BUILTIN_EDGE_TYPES } from './builtinEdges';
import { ConnectionLine, ConnectionLineComponentProps, ConnectionLineType } from './ConnectionLine';
import { edgeIdFor, isSameHandle, resolveConnection } from './connection';
import { FlowContext, FlowInternals, NodeIdContext } from './context';
import { DefaultNode, GroupNode } from './DefaultNode';
import { ARROW_DIRECTIONS, AriaLabelConfig, DEFAULT_ARIA_LABELS } from './a11y';
import { createNodeGeometry, NodeOrigin, SELECTED_Z } from './nodeGeometry';
import { declaredSize, EdgeEnd, findHandle, getEdgeEnd, nodeSize, screenToWorld, zoomAtPoint } from './geometry';
import { createMarkerRegistry } from './markers';
import { createFlowInstance, Deletion, FitViewOptions, OnBeforeDelete, NaviiFlowInstance } from './instance';
import { measureHandles } from './measure';
import { clampZoom, pinchViewport, zoomAround } from './viewport';
import { edgeBox, keptArea, overlaps } from './cull';
import { getNodesBounds } from './bounds';
import { boundsOf } from './toolbar';
import { clampGroupMove, constrainViewport, CoordinateExtent } from './extent';
import { edgesBetween, nodeRect, nodesInRect, Rect, rectFromPoints, SelectionMode } from './selection';
import { SnapGrid, snapDrag } from './snap';
import { FlowStore } from './store';
import {
  ActiveHandle,
  Connection,
  ConnectionMode,
  EdgeComponent,
  EdgeProps,
  EdgeTypes,
  FlowEdge,
  FlowNode,
  HandleStatus,
  HandleType,
  NodeComponent,
  NodeProps,
  NodeTypes,
  Point,
  Viewport,
} from './types';
import './canvas.css';

interface FlowCanvasProps {
  store: FlowStore;
  /** Component per node `type`. Unknown types render as `default` (React Flow does the same). */
  nodeTypes?: NodeTypes;
  /**
   * Component per edge `type`, on top of the built-in ones (`default` bezier,
   * `simplebezier`, `straight`, `step`, `smoothstep`). Unknown types render as `default`.
   */
  edgeTypes?: EdgeTypes;
  /** Arrowhead colour when a marker gives none. Default: the theme's edge colour. */
  defaultMarkerColor?: string;
  /** 'light' (default, as React Flow), 'dark', or 'system' to follow the OS. */
  colorMode?: 'light' | 'dark' | 'system';
  class?: string;
  style?: JSX.CSSProperties;
  /** Defaults to 'strict', as in React Flow. */
  connectionMode?: ConnectionMode;
  /**
   * With this, the ends of an edge can be dragged to another handle (React Flow's): called with the
   * edge and the connection it would make. The app updates the edge (see `reconnectEdge`).
   */
  onReconnect?: (oldEdge: FlowEdge, connection: Connection) => void;
  onReconnectStart?: (event: PointerEvent, edge: FlowEdge, handleType: HandleType) => void;
  /** The end was let go; `connected` says whether onReconnect was called. */
  onReconnectEnd?: (event: Event, edge: FlowEdge, handleType: HandleType, result: { connected: boolean }) => void;
  /** Radius around each end that picks it up, in world pixels. Default 10 (React Flow's). */
  reconnectRadius?: number;
  /** False: no edge can be reconnected (an edge's own `reconnectable` wins). Default true. */
  edgesReconnectable?: boolean;
  /**
   * With `onReconnect`: a press on an input (target) handle that an edge comes into picks that
   * edge's end up, as data-flow editors (ComfyUI) do, instead of starting a new line there. Let go
   * on another handle and the edge moves there (`onReconnect`); elsewhere `onReconnectEnd` says
   * it did not connect (the app may take the edge off). With several edges in the handle, the
   * last one added. With Shift held, a press on an output (source) handle picks up all its edges'
   * source ends (ComfyUI's): let go on another output and each moves there (an `onReconnect` each,
   * only when every one fits); elsewhere an `onReconnectEnd` each. Not in React Flow, whose ends
   * are picked up only by the edge's own grip (under the handle, so out of reach where they
   * meet). Default false.
   */
  reconnectFromHandle?: boolean;
  /** The line drawn while connecting: its shape, style, or a component that draws it (React Flow's). */
  connectionLineType?: ConnectionLineType;
  connectionLineStyle?: JSX.CSSProperties;
  connectionLineComponent?: (props: ConnectionLineComponentProps) => JSX.Element;
  /** Given to every edge the canvas adds for a connection (when there is no onConnect). React Flow's. */
  defaultEdgeOptions?: Partial<Omit<FlowEdge, 'id' | 'source' | 'target' | 'sourceHandle' | 'targetHandle'>>;
  /** Return false to refuse a connection. Also drives the handle highlight while dragging. */
  isValidConnection?: (connection: Connection) => boolean;
  /** Called with a valid connection. Defaults to adding an edge to the store. */
  onConnect?: (connection: Connection) => void;
  /**
   * Releasing a connection within this many screen pixels of a handle connects
   * to the nearest valid one. Default 20 (React Flow's).
   */
  connectionRadius?: number;
  /**
   * Told about every change to the store's nodes / edges after it was applied
   * (from the canvas, from node components, from the app). Not for
   * `replaceGraph`. Unlike React Flow, the changes are already applied: the app
   * does not apply them and cannot rewrite them.
   */
  onNodesChange?: (changes: NodeChange[]) => void;
  onEdgesChange?: (changes: EdgeChange[]) => void;
  /** The selected nodes and edges, whenever that set changes. */
  onSelectionChange?: (selection: SelectionState) => void;
  /**
   * A node drag began moving / ended. `node` is the one under the pointer,
   * `nodes` every node that moved with it (the selection). Handy for grouping
   * a drag into one undo step.
   */
  onNodeDragStart?: (event: MouseEvent, node: FlowNode, nodes: FlowNode[]) => void;
  /**
   * Each step of a node drag, after the nodes moved. Same arguments as `onNodeDragStart`; during
   * an auto-pan the event is the last pointer move.
   */
  onNodeDrag?: (event: MouseEvent, node: FlowNode, nodes: FlowNode[]) => void;
  onNodeDragStop?: (event: MouseEvent, node: FlowNode, nodes: FlowNode[]) => void;
  /** Dragging the box left around a box-selection (React Flow's `onSelectionDrag*`). */
  onSelectionDragStart?: (event: MouseEvent, nodes: FlowNode[]) => void;
  onSelectionDrag?: (event: MouseEvent, nodes: FlowNode[]) => void;
  onSelectionDragStop?: (event: MouseEvent, nodes: FlowNode[]) => void;
  /**
   * The person started moving the view / moved it (pan, wheel, pinch, minimap). Not called when the
   * app sets the viewport. React Flow's arguments; the event is null for moves without one.
   */
  onMoveStart?: (event: Event | null, viewport: Viewport) => void;
  onMove?: (event: Event | null, viewport: Viewport) => void;
  /**
   * The person finished panning or zooming. Not called when the app sets the viewport. The event
   * is null when the move ended without one (a wheel's quiet spell, an auto-pan).
   */
  onMoveEnd?: (event: Event | null, viewport: Viewport) => void;
  /** A click (not the end of a drag, pan or box) on a node, an edge, or empty space. */
  onNodeClick?: (event: MouseEvent, node: FlowNode) => void;
  onEdgeClick?: (event: MouseEvent, edge: FlowEdge) => void;
  onPaneClick?: (event: MouseEvent) => void;
  onNodeMouseEnter?: (event: MouseEvent, node: FlowNode) => void;
  onNodeMouseMove?: (event: MouseEvent, node: FlowNode) => void;
  onEdgeMouseMove?: (event: MouseEvent, edge: FlowEdge) => void;
  /** The pointer came onto / moved over / left the canvas (nodes and edges included, as React Flow's pane). */
  onPaneMouseEnter?: (event: MouseEvent) => void;
  onPaneMouseMove?: (event: MouseEvent) => void;
  onPaneMouseLeave?: (event: MouseEvent) => void;
  /** A wheel over the canvas (not over a toolbar, a label, a panel or a nowheel element). */
  onPaneScroll?: (event: WheelEvent) => void;
  /** A selection box was started / ended (the press, the release; React Flow's). */
  onSelectionStart?: (event: PointerEvent) => void;
  onSelectionEnd?: (event: Event) => void;
  /**
   * A problem with the app's data, with React Flow's code where it has one: '003' unknown node
   * type, '011' unknown edge type, '008' an edge's handle not found; 'naviiflow-parent-missing' a
   * missing parent node. Default: a console warning.
   */
  onError?: (code: string, message: string) => void;
  onNodeMouseLeave?: (event: MouseEvent, node: FlowNode) => void;
  onEdgeMouseEnter?: (event: MouseEvent, edge: FlowEdge) => void;
  onEdgeMouseLeave?: (event: MouseEvent, edge: FlowEdge) => void;
  /** A line started from a handle. */
  onConnectStart?: (event: PointerEvent, from: { nodeId: string; handleId: string | null; handleType: HandleType }) => void;
  /** The line was let go; `connected` says whether it made a connection. */
  onConnectEnd?: (event: Event, result: { connected: boolean }) => void;
  /** Click a handle, then another, to connect them (React Flow's). Default true. */
  connectOnClick?: boolean;
  /** The first handle of a click connection was clicked / the second one (or the same) ended it. */
  onClickConnectStart?: (event: MouseEvent, from: { nodeId: string; handleId: string | null; handleType: HandleType }) => void;
  onClickConnectEnd?: (event: MouseEvent, result: { connected: boolean }) => void;
  /** How far (screen px) the pointer moves before a node drag starts (React Flow's). Default 1. */
  nodeDragThreshold?: number;
  /** How far (screen px) a press on empty space may move and still be a click, not a pan (React Flow's). Default 0. */
  paneClickDistance?: number;
  /** Pressing a node selects it (React Flow's). Default true; false: only a click (no drag) selects. */
  selectNodesOnDrag?: boolean;
  /**
   * The key held to add to the selection (React Flow's): a key name, several, or null for none.
   * Default: Ctrl or ⌘.
   */
  multiSelectionKeyCode?: string | string[] | null;
  /** Class names that keep a press from dragging a node / the wheel from zooming / a press from panning. Default nodrag, nowheel, nopan. */
  noDragClassName?: string;
  noWheelClassName?: string;
  noPanClassName?: string;
  /**
   * Asked before nodes or edges are deleted (the delete key, `deleteElements`). The edges include
   * those attached to deleted nodes. Return false to keep everything, or the elements to delete.
   */
  onBeforeDelete?: OnBeforeDelete;
  /** Told what was deleted (React Flow's `onDelete` / `onNodesDelete` / `onEdgesDelete`). */
  onDelete?: (deleted: Deletion) => void;
  onNodesDelete?: (nodes: FlowNode[]) => void;
  onEdgesDelete?: (edges: FlowEdge[]) => void;
  /** Drawn over the canvas, inside it (e.g. `<MiniMap>`, `<Panel>`), as with React Flow's children. */
  children?: JSX.Element;
  onNodeDoubleClick?: (event: MouseEvent, node: FlowNode) => void;
  onEdgeDoubleClick?: (event: MouseEvent, edge: FlowEdge) => void;
  /** Right-click on a node that is not part of a multi-selection. */
  onNodeContextMenu?: (event: MouseEvent, node: FlowNode) => void;
  /** Right-click on one of several selected nodes (React Flow fires this on its selection box). */
  onSelectionContextMenu?: (event: MouseEvent, nodes: FlowNode[]) => void;
  onEdgeContextMenu?: (event: MouseEvent, edge: FlowEdge) => void;
  /** Right-click on empty space. */
  onPaneContextMenu?: (event: MouseEvent) => void;
  /** Called once mounted with the canvas's helpers (what `useNaviiFlow()` returns inside it). */
  onInit?: (instance: NaviiFlowInstance) => void;

  // ── How dragging and the wheel behave (names and defaults from React Flow) ──
  /** Left-drag on empty space draws a selection box instead of panning. Default false. */
  selectionOnDrag?: boolean;
  /** Holding this key makes a left-drag on empty space draw a selection box. Default 'Shift'; null turns it off. */
  selectionKeyCode?: string | null;
  /** 'full' (default): nodes entirely inside the box. 'partial': nodes the box touches. */
  selectionMode?: SelectionMode;
  /**
   * A node's own selection mode (undefined: `selectionMode`). ComfyUI's box takes a node it touches
   * but a group only when wholly inside: `(n) => (n.type === 'group' ? 'full' : undefined)`.
   */
  nodeSelectionMode?: (node: FlowNode) => SelectionMode | undefined;
  /**
   * The key(s) held to make a selection box add what it takes to what was selected (null: none).
   * Default: the multi-selection key (`multiSelectionKeyCode`, and `multiSelectionActive`). Without
   * it, the box replaces the selection. Read while the box is drawn and when it is let go, as
   * ComfyUI reads its keys (Shift there; Ctrl + box replaces).
   */
  selectionBoxAddKeyCode?: string | string[] | null;
  /**
   * The key(s) held to make a selection box take what it covers out of the selection (ComfyUI's
   * Alt). Wins over the add key. Default none.
   */
  selectionBoxRemoveKeyCode?: string | string[] | null;
  /** Mouse buttons that pan when dragging empty space: true = left and middle (default), false = none, or a list (0 left, 1 middle, 2 right). */
  panOnDrag?: boolean | number[];
  /** Holding this key makes a left-drag pan, whatever else is set. Default 'Space'; null turns it off. */
  panActivationKeyCode?: string | null;
  /** The wheel (two-finger scroll) pans; Ctrl/⌘ + wheel (and trackpad pinch) zooms. Default false: the wheel zooms. */
  panOnScroll?: boolean;
  /** Fit the view to the nodes once they are first measured (React Flow's), with these options. */
  fitView?: boolean;
  fitViewOptions?: FitViewOptions;
  /** The view to start from, set once when the canvas mounts (React Flow's). */
  defaultViewport?: Viewport;
  /**
   * A controlled view (React Flow's): while this is given, the canvas shows it, and pans, zooms and
   * the instance's moves are reported through onViewportChange instead of applied; pass the new
   * viewport back to move.
   */
  viewport?: Viewport;
  /** Every viewport change the canvas makes (a person's or the instance's), controlled or not. */
  onViewportChange?: (viewport: Viewport) => void;
  /**
   * Held, the wheel zooms even with panOnScroll (React Flow's). Default: Ctrl or ⌘. null: no key
   * (a trackpad pinch, which arrives as Ctrl + wheel, still zooms).
   */
  zoomActivationKeyCode?: string | null;
  /** False: a wheel the canvas does not use (no pan, no zoom) scrolls the page. Default true (React Flow's). */
  preventScrolling?: boolean;
  /** A selected node is drawn over the others (its stacking order +1000, React Flow's). Default true. */
  elevateNodesOnSelect?: boolean;
  /** A selected edge, or one at a selected node, is drawn over its ends (React Flow's). Default false. */
  elevateEdgesOnSelect?: boolean;
  /** Tab reaches nodes / edges (React Flow's). Default true. A node's or edge's own `focusable` wins. */
  nodesFocusable?: boolean;
  edgesFocusable?: boolean;
  /** When Tab brings a node outside the view into focus, the view moves to it. Default true (React Flow's). */
  autoPanOnNodeFocus?: boolean;
  /** Screen-reader wording, to translate or reword (React Flow's keys). */
  ariaLabelConfig?: Partial<AriaLabelConfig>;
  /** Which point of a node its `position` names, for every node without its own `origin`. Default [0, 0] (top-left). */
  nodeOrigin?: NodeOrigin;
  /**
   * Where nodes may be dragged (and moved by the arrow keys): [[left, top], [right, bottom]] in world
   * coordinates. A node's own `extent` wins. A group keeps its shape at the border. React Flow's.
   */
  nodeExtent?: CoordinateExtent;
  /** The view never shows world outside this area (pan, wheel, pinch, minimap, fitView). React Flow's. */
  translateExtent?: CoordinateExtent;
  /**
   * Near the canvas's edge (40 px) during a node drag / while drawing a line, the view moves toward
   * that edge, faster the closer the pointer (React Flow's). Default true; speed in px per frame, 15.
   */
  autoPanOnNodeDrag?: boolean;
  autoPanOnConnect?: boolean;
  autoPanSpeed?: number;
  /** Which way panOnScroll moves: 'free' (default), 'vertical' or 'horizontal' (React Flow's). */
  panOnScrollMode?: 'free' | 'vertical' | 'horizontal';
  /**
   * Arrow keys move the selected nodes (5 px, Shift 20 px, or a grid step when snapping), and Enter /
   * Space select the focused node or edge, Escape lets go, as in React Flow. True turns these off.
   * Default false.
   */
  disableKeyboardA11y?: boolean;
  /** Without panOnScroll, the plain wheel zooms. Default true. Ctrl/⌘ + wheel always zooms. */
  zoomOnScroll?: boolean;
  /** Two fingers on a touch screen zoom (and pan). Default true (React Flow's). */
  zoomOnPinch?: boolean;
  /**
   * Dragged nodes and resized sides land on a grid of `snapGrid` (default [15, 15], React Flow's).
   * A selection moves by the step that puts the grabbed node on the grid, so it keeps its shape.
   */
  snapToGrid?: boolean;
  snapGrid?: SnapGrid;
  /**
   * What a person may do with the elements (React Flow's names and defaults, all true). Off, the
   * canvas still pans and zooms: a page that only shows a graph. A node's own `draggable` /
   * `selectable` / `connectable` (an edge's `selectable`) wins over these.
   */
  nodesDraggable?: boolean;
  nodesConnectable?: boolean;
  elementsSelectable?: boolean;
  /** A double click on empty space zooms in there (Shift: out). Default true (React Flow's). */
  zoomOnDoubleClick?: boolean;
  /**
   * Hide nodes and edges well outside the screen (`visibility: hidden`, class `naviiflow-culled`): the
   * browser skips painting them, which helps large graphs on slow devices. They stay mounted and
   * measured. Never hidden: what is selected, being dragged, holds focus, has not been measured, or
   * is `cullable: false`. Default false. Code that copies the canvas's DOM (an image export, say)
   * should drop `naviiflow-culled` from the copy.
   */
  hideOffscreenElements?: boolean;
  /**
   * The key(s) that delete what is selected; null for none. Default Delete and Backspace (React Flow
   * has Backspace alone; here Delete as well, the key PC keyboards use for it). Nodes and edges with
   * `deletable: false` stay.
   */
  deleteKeyCode?: string | string[] | null;
  /**
   * Act as if the multi-selection key (Ctrl / ⌘) were held: a press on a node or edge adds it to the
   * selection or takes it out, and a selection box adds to what is selected. A click on empty space
   * still clears, as with the key. For touch screens, which have no key to hold (React Flow keeps
   * the same flag, multiSelectionActive, in its store while the key is down). Default false.
   */
  multiSelectionActive?: boolean;
  /** Zoom limits for the wheel, the minimap and the viewport helpers. Defaults 0.5 and 2 (React Flow's). */
  minZoom?: number;
  maxZoom?: number;
}

/** Ctrl / ⌘ adds to or removes from the selection (React Flow's default multi-selection key). */
const isMultiSelect = (e: Modifiers) => e.ctrlKey || e.metaKey;
/** The event a drag callback gets: the one at hand, or a bare pointerup when the drag ended without one. */
const asMouseEvent = (e?: Event | null): MouseEvent => (e instanceof MouseEvent ? e : new MouseEvent('pointerup'));

/**
 * Layers the app draws into (edge toolbars and labels, node toolbars). Solid's
 * Portal hands their events to the component that rendered them — the node
 * or the edge — so every press handler has to ignore what comes from here.
 */
const OVERLAYS = '.naviiflow-edge-labels, .naviiflow-viewport-portal, .naviiflow-node-toolbars, .naviiflow-panel';
const fromOverlay = (e: Event) => !!(e.target as Element | null)?.closest?.(OVERLAYS);

/**
 * React Flow's opt-out classes, for things inside nodes and panels:
 * `nodrag` — pressing here does not start dragging the node (text fields, buttons);
 * `nopan` — pressing here does not start panning or a selection box;
 * `nowheel` — the wheel here is left to the element (scrolling a list), not the canvas.
 */
const within = (e: Event, cls: string) => !!(e.target as Element | null)?.closest?.(`.${cls}`);

/** Wheel zoom has no "end" event: this much quiet counts as the end. */
const WHEEL_END_MS = 150;
/** Gives each canvas its own ids for the screen-reader descriptions. */
let canvasA11ySeq = 0;
/** Within this many px of the canvas's edge, a drag or a line pans the view (React Flow's). */
const AUTO_PAN_DISTANCE = 40;

/** One axis of React Flow's auto-pan: 0 away from the edges, up to ±1 at the edge (and past it). */
function autoPanAxis(value: number, size: number): number {
  const min = AUTO_PAN_DISTANCE;
  const max = size - AUTO_PAN_DISTANCE;
  const clamp = (v: number) => Math.min(Math.max(v, 1), min);
  if (value < min) return clamp(Math.abs(value - min)) / min;
  if (value > max) return -clamp(Math.abs(value - max)) / min;
  return 0;
}

/** How far to move the view this frame for a pointer at `local` (canvas pixels). */
export function autoPanVelocity(local: Point, width: number, height: number, speed: number): [number, number] {
  // Not laid out (or too small to have edges): nothing to pan toward.
  if (width <= 2 * AUTO_PAN_DISTANCE || height <= 2 * AUTO_PAN_DISTANCE) return [0, 0];
  return [autoPanAxis(local.x, width) * speed, autoPanAxis(local.y, height) * speed];
}
const ARROW_STEPS: Record<string, [number, number]> = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
};

/** The modifier keys an event says are down (a pointer's or a key's). */
type Modifiers = Pick<MouseEvent, 'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey'>;

/** Whether `code` (a React Flow style key name: 'Shift', 'Space', 'Meta', 'a'...) is held. */
function isKeyHeld(code: string | null | undefined, e: Modifiers, held: ReadonlySet<string>): boolean {
  if (!code) return false;
  switch (code) {
    case 'Shift':
      return e.shiftKey;
    case 'Control':
      return e.ctrlKey;
    case 'Meta':
      return e.metaKey;
    case 'Alt':
      return e.altKey;
    default:
      return held.has(code);
  }
}

/** Names a key goes by, so 'Space' matches both `code === 'Space'` and `key === ' '`. */
function keyNames(e: KeyboardEvent): string[] {
  return e.key === ' ' ? [e.code, 'Space', ' '] : [e.code, e.key];
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
}

type DragMode =
  | {
      type: 'pan';
      startClientX: number;
      startClientY: number;
      startVpX: number;
      startVpY: number;
      moved: boolean;
      /** Left click without Ctrl/⌘: clears the selection if it ends without moving. */
      clearOnClick: boolean;
    }
  | {
      type: 'node';
      nodeId: string;
      /** Every node that moves, with where it started. */
      start: Map<string, Point>;
      startCursor: Point;
      /** Where the press was, on screen (for nodeDragThreshold). */
      startClient: Point;
      moved: boolean;
      /** Started on the box around a selection: reported as a selection drag (React Flow's). */
      selection?: boolean;
    }
  | {
      type: 'box';
      startWorld: Point;
      startLocal: Point;
      /** What was selected when the box started: what the add and remove keys change. */
      before: { nodes: string[]; edges: string[] };
      /** Where the pointer last was (client): the box is taken again there when a key changes. */
      at: Point;
      moved: boolean;
    }
  | {
      type: 'pinch';
      /** The two touch pointers, and where they were (client pixels) when the pinch began. */
      ids: [number, number];
      start: [Point, Point];
      startVp: Viewport;
      moved: boolean;
    }
  | null;

/**
 * The canvas for one store. Handing it another store builds the canvas anew for that store: its
 * measurements, listeners and instance all belong to the store they were made for (node elements
 * with the same ids would otherwise be reused and never measured for the new store). `onInit` is
 * called again with the new instance.
 */
export function FlowCanvas(props: FlowCanvasProps) {
  return (
    <Show when={props.store} keyed>
      {(store: FlowStore) => <CanvasForStore {...props} store={store} />}
    </Show>
  );
}

function CanvasForStore(props: FlowCanvasProps) {
  let containerRef!: HTMLDivElement;

  const [draggingHandle, setDraggingHandle] = createSignal<ActiveHandle | null>(null);
  const [dragCursorWorld, setDragCursorWorld] = createSignal<Point>({ x: 0, y: 0 });
  const [closestHandle, setClosestHandle] = createSignal<ActiveHandle | null>(null, {
    equals: (a, b) => (a && b ? isSameHandle(a, b) : a === b),
  });
  const [isPanning, setIsPanning] = createSignal(false);
  const [isWheeling, setIsWheeling] = createSignal(false);
  const [isAnimating, setIsAnimating] = createSignal(false);
  const [draggingNodeIds, setDraggingNodeIds] = createSignal<ReadonlySet<string>>(new Set());
  /** Selection box in container pixels, while one is being drawn. */
  const [box, setBox] = createSignal<{ x: number; y: number; width: number; height: number } | null>(null);
  const [panKeyHeld, setPanKeyHeld] = createSignal(false);
  const [edgeLabelLayer, setEdgeLabelLayer] = createSignal<HTMLElement>();
  const [nodeToolbarLayer, setNodeToolbarLayer] = createSignal<HTMLElement>();
  const [viewportPortalLayer, setViewportPortalLayer] = createSignal<HTMLElement>();
  const [canvasSize, setCanvasSize] = createSignal({ width: 0, height: 0 });
  const markers = createMarkerRegistry(() => props.defaultMarkerColor ?? 'var(--naviiflow-edge)');

  const query = typeof matchMedia === 'undefined' ? null : matchMedia('(prefers-color-scheme: dark)');
  // Seeded, not written: Solid 2 rejects writes in a component body.
  const [systemDark, setSystemDark] = createSignal(query?.matches ?? false);
  if (query) {
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    query.addEventListener?.('change', onChange);
    onCleanup(() => query.removeEventListener?.('change', onChange));
  }
  const dark = () => (props.colorMode === 'system' ? systemDark() : props.colorMode === 'dark');
  const heldKeys = new Set<string>();

  let dragMode: DragMode = null;
  /** Touch pointers on the canvas now (client pixels), for the pinch. */
  const touches = new Map<number, Point>();

  const mode = () => props.connectionMode ?? 'strict';
  /**
   * The edge layer covers the part of the world on screen (WebKit only hit-tests inside an SVG's
   * own box). While the viewport is actively panning, wheeling, or animating, the box stays frozen
   * so the browser can composite `.naviiflow-world` on the GPU without relaying out the SVG every frame,
   * then snaps to the new screen bounds as soon as the motion settles.
   */
  const edgeLayer = createMemo<{ x: number; y: number; width: number; height: number }>((prev) => {
    if ((isPanning() || isWheeling() || isAnimating()) && prev) return prev;
    const { x, y, zoom } = props.store.viewport();
    const { width, height } = canvasSize();
    return { x: -x / zoom, y: -y / zoom, width: Math.max(1, width / zoom), height: Math.max(1, height / zoom) };
  });
  /**
   * The world area kept visible by `hideOffscreenElements`; null when nothing is hidden. Frozen while
   * the view is being panned, wheeled or animated (as the edge layer is): flipping many elements at
   * once makes the browser recompute styles mid-gesture, so they flip once the motion settles. The
   * margin covers moves within it; a zoom out past it shows the hidden part only after the gesture.
   */
  const kept = createMemo<Rect | null>((prev = null) => {
    if (!props.hideOffscreenElements) return null;
    if (prev && (isPanning() || isWheeling() || isAnimating())) return prev;
    const { width, height } = canvasSize();
    if (width === 0 || height === 0) return null;
    const { x, y, zoom } = props.store.viewport();
    return keptArea({ x: -x / zoom, y: -y / zoom, width: width / zoom, height: height / zoom }, prev);
  });
  /** The node that holds focus (a text field being typed in), which is never hidden. */
  const [focusedNodeId, setFocusedNodeId] = createSignal<string | null>(null);
  const nodeCulled = (node: FlowNode): boolean => {
    const area = kept();
    if (!area || node.cullable === false || !node.measured) return false;
    if (props.store.isNodeSelected(node.id) || draggingNodeIds().has(node.id) || focusedNodeId() === node.id) return false;
    return !overlaps(area, nodeRect(geometry.absoluteNode(node.id) ?? node));
  };
  const edgeCulled = (edge: FlowEdge, ends: { start: EdgeEnd; end: EdgeEnd }): boolean => {
    const area = kept();
    if (!area || edge.cullable === false || props.store.isEdgeSelected(edge.id)) return false;
    return !overlaps(area, edgeBox(ends.start.point, ends.end.point));
  };
  /** Ctrl / ⌘ held, or multiSelectionActive on. (The wheel's pinch test keeps reading the key itself.) */
  const multi = (e: Modifiers) => {
    if (props.multiSelectionActive) return true;
    const code = props.multiSelectionKeyCode;
    if (code === undefined) return isMultiSelect(e);
    return anyHeld(code, e);
  };
  const anyHeld = (code: string | string[] | null | undefined, e: Modifiers) =>
    (Array.isArray(code) ? code : [code]).some((c) => isKeyHeld(c, e, heldKeys));
  /** What a selection box does with the keys `e` says are down. */
  const boxMode = (e: Modifiers): 'add' | 'remove' | 'replace' => {
    if (anyHeld(props.selectionBoxRemoveKeyCode, e)) return 'remove';
    const add = props.selectionBoxAddKeyCode;
    if (add === undefined ? multi(e) : props.multiSelectionActive || anyHeld(add, e)) return 'add';
    return 'replace';
  };
  const zoomLimits = (): [number, number] => [props.minZoom ?? 0.5, props.maxZoom ?? 2];
  const snapGrid = (): SnapGrid | null => (props.snapToGrid ? (props.snapGrid ?? [15, 15]) : null);
  /** `<Controls>`' lock: off, nothing can be dragged, connected or selected (an element's own setting still wins). */
  const [locked, setLocked] = createSignal(false);
  const draggableDefault = () => !locked() && (props.nodesDraggable ?? true);
  const selectableDefault = () => !locked() && (props.elementsSelectable ?? true);
  const connectableDefault = () => !locked() && (props.nodesConnectable ?? true);
  const canDrag = (node: FlowNode | undefined) => !!node && (node.draggable ?? draggableDefault());
  const canSelectNode = (node: FlowNode | undefined) => !!node && (node.selectable ?? selectableDefault());
  const canSelectEdge = (edge: FlowEdge | undefined) => !!edge && (edge.selectable ?? selectableDefault());
  const canConnect = (nodeId: string) => props.store.getNode(nodeId)?.connectable ?? connectableDefault();
  /** Whether a person can change the graph (React Flow's `isInteractive`). */
  const interactive = () => draggableDefault() || selectableDefault() || connectableDefault();
  const deleteKeys = (): string[] => (props.deleteKeyCode === null ? [] : [props.deleteKeyCode ?? ['Delete', 'Backspace']].flat());
  /** Where nodes really are (parents, origins): what everything that draws or measures them reads. */
  /** A problem with the app's data (React Flow's codes where it has one): onError, else a console warning. */
  const reportError = (code: string, message: string) => {
    if (props.onError) props.onError(code, message);
    else console.warn(`naviiflow: ${message}`);
  };
  const geometry = createNodeGeometry(
    props.store,
    () => props.nodeOrigin ?? [0, 0],
    () => props.elevateNodesOnSelect ?? true,
    reportError,
  );

  /** The viewport kept inside `translateExtent` (when given), for the canvas's size now. */
  const constrainVp = (vp: Viewport): Viewport => {
    const extent = props.translateExtent;
    if (!extent || !containerRef) return vp;
    return constrainViewport(vp, containerRef.clientWidth, containerRef.clientHeight, extent);
  };
  /**
   * Every viewport change the canvas makes ends here: applied, or with a controlled `viewport` only
   * reported (the app passes it back). Either way onViewportChange hears it.
   */
  const writeViewport = (vp: Viewport) => {
    if (props.viewport === undefined) props.store.setViewport(vp);
    props.onViewportChange?.({ ...vp });
  };
  /** Every viewport change the person makes goes through here (so it stays inside translateExtent). */
  const setUserViewport = (next: Viewport | ((prev: Viewport) => Viewport)) => {
    const vp = typeof next === 'function' ? next(props.store.viewport()) : next;
    writeViewport(constrainVp(vp));
  };

  const instance = createFlowInstance({
    store: props.store,
    containerRect: () => containerRef.getBoundingClientRect(),
    // Read from the DOM, not the signal: the instance is called imperatively (onInit, a button), and
    // a size written in the same tick (onSettled) is not visible through the signal until the flush.
    canvasSize: () => (containerRef ? { width: containerRef.clientWidth, height: containerRef.clientHeight } : canvasSize()),
    zoomLimits,
    constrainViewport: (vp) => constrainVp(vp),
    writeViewport,
    geometry,
    onAnimating: setIsAnimating,
    onBeforeDelete: () => props.onBeforeDelete,
    onDeleted: (deleted) => {
      if (deleted.nodes.length) props.onNodesDelete?.(deleted.nodes);
      if (deleted.edges.length) props.onEdgesDelete?.(deleted.edges);
      props.onDelete?.(deleted);
    },
  });

  const nodeElements = new Map<string, HTMLElement>();

  const measureNode = (id: string) => {
    const el = nodeElements.get(id);
    if (!el) return;
    // offsetWidth/Height are layout sizes: the world's zoom transform does not affect them.
    props.store.setNodeMeasured(id, { width: el.offsetWidth, height: el.offsetHeight });
    props.store.setHandleBounds(id, measureHandles(el, props.store.viewport().zoom));
  };

  // One observer for every node: a size change can move handles placed in %.
  const resizeObserver =
    typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver((entries) => {
          props.store.batch(() => {
            for (const entry of entries) {
              const id = (entry.target as HTMLElement).dataset.nodeId;
              if (id) measureNode(id);
            }
          });
        });

  // Handles ask to be measured when they appear or go away; do it once per
  // node after layout.
  const pendingMeasure = new Set<string>();
  let measureFrame = 0;
  const scheduleMeasure = (nodeId: string) => {
    pendingMeasure.add(nodeId);
    if (measureFrame) return;
    measureFrame = requestAnimationFrame(() => {
      measureFrame = 0;
      const ids = [...pendingMeasure];
      pendingMeasure.clear();
      props.store.batch(() => ids.forEach(measureNode));
    });
  };

  /** A move by the person is under way (onMoveStart was called and onMoveEnd not yet). */
  let moving = false;
  const userMoved = (event: Event | null) => {
    if (!moving) {
      moving = true;
      props.onMoveStart?.(event, { ...props.store.viewport() });
    }
    props.onMove?.(event, { ...props.store.viewport() });
  };
  const moveEnded = (event: Event | null = null) => {
    moving = false;
    props.onMoveEnd?.(event, { ...props.store.viewport() });
  };

  let wheelEndTimer: ReturnType<typeof setTimeout> | undefined;
  /** Wheel-like moves have no end event: report the end after a quiet spell. */
  const scheduleMoveEnd = (event: Event | null = null) => {
    setIsWheeling(true);
    userMoved(event);
    if (wheelEndTimer) clearTimeout(wheelEndTimer);
    wheelEndTimer = setTimeout(() => {
      wheelEndTimer = undefined;
      setIsWheeling(false);
      moveEnded();
    }, WHEEL_END_MS);
  };

  const containerObserver =
    typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(() => setCanvasSize({ width: containerRef.clientWidth, height: containerRef.clientHeight }));
  onSettled(() => {
    setCanvasSize({ width: containerRef.clientWidth, height: containerRef.clientHeight });
    containerObserver?.observe(containerRef);
  });

  onCleanup(() => {
    resizeObserver?.disconnect();
    containerObserver?.disconnect();
    if (measureFrame) cancelAnimationFrame(measureFrame);
    if (wheelEndTimer) clearTimeout(wheelEndTimer);
  });

  // Report store changes through the props for as long as the canvas is shown. Getters, so
  // the canvas listens only for what a prop asks for: the store skips copying for nobody.
  const unsubscribe = props.store.subscribe({
    get nodes() {
      const on = props.onNodesChange;
      return on && ((changes: NodeChange[]) => on(changes));
    },
    get edges() {
      const on = props.onEdgesChange;
      return on && ((changes: EdgeChange[]) => on(changes));
    },
    get selection() {
      const on = props.onSelectionChange;
      return on && ((selection: SelectionState) => on(selection));
    },
  });
  onCleanup(unsubscribe);

  const plainNode = (id: string): FlowNode | undefined => {
    const node = props.store.getNode(id);
    return node ? structuredClone(snapshot(node)) : undefined;
  };
  const plainNodes = (ids: string[]): FlowNode[] => ids.map(plainNode).filter((n): n is FlowNode => n !== undefined);
  const plainEdge = (id: string): FlowEdge | undefined => {
    const edge = props.store.getEdge(id);
    return edge ? structuredClone(snapshot(edge)) : undefined;
  };

  // ── The box around a box-selection (React Flow's NodesSelection) ──
  const [selectionBoxShown, setSelectionBoxShown] = createSignal(false);
  /** Where the box is, in world coordinates; null when hidden (or when the selection emptied). */
  const selectionBounds = createMemo(() => {
    if (!selectionBoxShown()) return null;
    const nodes = props.store.selectedNodeIds().flatMap((id) => {
      const n = geometry.absoluteNode(id);
      return n && !n.hidden ? [n] : [];
    });
    return nodes.length > 0 ? getNodesBounds(nodes) : null;
  });
  /** Pressing the box drags every selected node that may move, as one. */
  const handleSelectionBoxPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const ids = withoutNested(props.store.selectedNodeIds().filter((id) => canDrag(props.store.getNode(id))));
    if (ids.length === 0) return;
    const rect = containerRef.getBoundingClientRect();
    const start = new Map(ids.map((id) => [id, { ...props.store.getNode(id)!.position }]));
    dragMode = {
      type: 'node',
      nodeId: ids[0],
      start,
      startCursor: screenToWorld({ x: e.clientX, y: e.clientY }, rect, props.store.viewport()),
      startClient: { x: e.clientX, y: e.clientY },
      moved: false,
      selection: true,
    };
  };
  const handleSelectionBoxContextMenu = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    props.onSelectionContextMenu?.(e, plainNodes(props.store.selectedNodeIds()));
  };

  // ── Keyboard and screen readers (React Flow's) ──
  const a11yId = `sf${++canvasA11ySeq}`;
  const ariaLabel = <K extends keyof AriaLabelConfig>(key: K): AriaLabelConfig[K] =>
    (props.ariaLabelConfig?.[key] ?? DEFAULT_ARIA_LABELS[key]) as AriaLabelConfig[K];
  /** Told to screen readers as it changes (a node moved with the arrow keys). */
  const [liveMessage, setLiveMessage] = createSignal('');
  const nodeFocusable = (node: FlowNode) => node.focusable ?? props.nodesFocusable ?? true;
  const edgeFocusable = (edge: FlowEdge) => edge.focusable ?? props.edgesFocusable ?? true;
  /** Enter / Space select what has focus (Ctrl / ⌘ adds), Escape lets it go. */
  const selectionKey = (e: KeyboardEvent): 'select' | 'release' | null => {
    if (props.disableKeyboardA11y || e.target !== e.currentTarget) return null;
    if (e.key === 'Enter' || e.key === ' ') return 'select';
    if (e.key === 'Escape') return 'release';
    return null;
  };
  const handleNodeKeyDown = (e: KeyboardEvent, nodeId: string) => {
    const action = selectionKey(e);
    if (!action || !canSelectNode(props.store.getNode(nodeId))) return;
    e.preventDefault();
    if (action === 'release') {
      if (props.store.isNodeSelected(nodeId)) props.store.toggleNodeSelected(nodeId);
    } else if (e.ctrlKey || e.metaKey || props.multiSelectionActive) {
      if (!props.store.isNodeSelected(nodeId)) props.store.toggleNodeSelected(nodeId);
    } else {
      props.store.setSelection({ nodes: [nodeId] });
    }
  };
  const handleEdgeKeyDown = (e: KeyboardEvent, edgeId: string) => {
    const action = selectionKey(e);
    if (!action || !canSelectEdge(props.store.getEdge(edgeId))) return;
    e.preventDefault();
    if (action === 'release') {
      if (props.store.isEdgeSelected(edgeId)) props.store.toggleEdgeSelected(edgeId);
    } else if (e.ctrlKey || e.metaKey || props.multiSelectionActive) {
      if (!props.store.isEdgeSelected(edgeId)) props.store.toggleEdgeSelected(edgeId);
    } else {
      props.store.setSelection({ edges: [edgeId] });
    }
  };
  const focusFromKeyboard = (el: Element) => {
    try {
      return el.matches(':focus-visible');
    } catch {
      return true; // a browser without :focus-visible
    }
  };
  /** A node reached with Tab while off screen: bring it into view, at the same zoom. */
  const handleNodeFocus = (e: FocusEvent, nodeId: string) => {
    if (!(props.autoPanOnNodeFocus ?? true) || e.target !== e.currentTarget) return;
    // Only focus from the keyboard (Tab), not a press with the pointer (React Flow's rule).
    if (!focusFromKeyboard(e.currentTarget as Element)) return;
    const node = geometry.absoluteNode(nodeId);
    if (!node) return;
    const r = nodeRect(node);
    const { x, y, zoom } = props.store.viewport();
    const { width, height } = { width: containerRef.clientWidth, height: containerRef.clientHeight };
    const inView = { x: -x / zoom, y: -y / zoom, width: width / zoom, height: height / zoom };
    const inside =
      r.x >= inView.x && r.y >= inView.y && r.x + r.width <= inView.x + inView.width && r.y + r.height <= inView.y + inView.height;
    if (!inside && width > 0 && height > 0) void instance.setCenter(r.x + r.width / 2, r.y + r.height / 2, { zoom });
  };

  const handleNodeContextMenu = (e: MouseEvent, nodeId: string) => {
    if (fromOverlay(e)) return;
    e.stopPropagation();
    const selected = props.store.selectedNodeIds();
    if (selected.length > 1 && selected.includes(nodeId)) {
      props.onSelectionContextMenu?.(e, plainNodes(selected));
    } else {
      const node = plainNode(nodeId);
      if (node) props.onNodeContextMenu?.(e, node);
    }
  };

  const handleEdgeContextMenu = (e: MouseEvent, edgeId: string) => {
    if (fromOverlay(e)) return;
    e.stopPropagation();
    const edge = plainEdge(edgeId);
    if (edge) props.onEdgeContextMenu?.(e, edge);
  };

  const connectionFor = (target: ActiveHandle): Connection | null => {
    const from = draggingHandle();
    if (!from) return null;
    if (reconnecting) return reconnectionsTo(reconnecting, target)?.[0] ?? null;
    const connection = resolveConnection(from, target, mode());
    if (!connection) return null;
    if (props.isValidConnection && !props.isValidConnection(connection)) return null;
    return connection;
  };

  const handleStatus = (self: ActiveHandle): HandleStatus => {
    const from = draggingHandle();
    if (!from) return 'idle';
    if (isSameHandle(from, self)) return 'idle';
    return connectionFor(self) ? 'valid' : 'invalid';
  };

  /** The valid handle nearest `world` within connectionRadius screen pixels, if any. */
  const findClosestHandle = (world: Point): ActiveHandle | null => {
    const from = draggingHandle();
    if (!from) return null;
    const zoom = props.store.viewport().zoom;
    const radius = props.connectionRadius ?? 20;
    let best: ActiveHandle | null = null;
    let bestDistance = Infinity;
    for (const id of props.store.nodeIds()) {
      const node = props.store.getNode(id);
      if (!node || node.hidden) continue;
      const at = geometry.absolutePosition(id)!;
      for (const b of props.store.getHandleBounds(id)) {
        if (b.connectable === false || !canConnect(id)) continue;

        const cx = at.x + b.x + b.width / 2;
        const cy = at.y + b.y + b.height / 2;
        const distance = Math.hypot(cx - world.x, cy - world.y) * zoom;
        if (distance > radius || distance >= bestDistance) continue;
        const candidate: ActiveHandle = { nodeId: id, handleId: b.id, type: b.type, position: b.position };
        if (isSameHandle(candidate, from) || !connectionFor(candidate)) continue;
        best = candidate;
        bestDistance = distance;
      }
    }
    return best;
  };

  let capturedPointerId: number | null = null;
  /**
   * Capture the pointer once a pan, node drag, or selection box actually starts moving so the
   * browser skips per-frame hit-testing over hundreds of nodes and SVG edge strokes. Waiting until
   * first motion keeps plain clicks, double-clicks, and handle drops on their original targets.
   */
  const capturePointer = (pointerId: number) => {
    if (capturedPointerId !== null) return;
    try {
      containerRef.setPointerCapture?.(pointerId);
      capturedPointerId = pointerId;
    } catch {
      // Synthetic pointer events in unit tests do not register an active pointer id.
    }
  };
  const releasePointer = () => {
    if (capturedPointerId === null) return;
    const id = capturedPointerId;
    capturedPointerId = null;
    try {
      containerRef.releasePointerCapture?.(id);
    } catch {
      // Already released on pointerup.
    }
  };

  /**
   * Whether the gesture that just ended moved something (a drag, pan, box, line): the click the
   * browser sends after it is not a click on a node, an edge or empty space.
   */
  let gestureMoved = false;

  const resetInteraction = (e?: Event) => {
    releasePointer();
    stopAutoPan();
    // A connection released near (not on) a handle: connect to the nearest one.
    const nearest = closestHandle();
    if (draggingHandle() && nearest) handleDrop(nearest);
    setClosestHandle(null);
    if (connecting) {
      const result = connecting;
      connecting = null;
      gestureMoved = true;
      props.onConnectEnd?.(e ?? new Event('pointerup'), result);
    }
    if (reconnecting) {
      const r = reconnecting;
      reconnecting = null;
      gestureMoved = true;
      setDraggingHandle(null);
      setAlsoFixed([]);
      for (const edge of r.edges) props.onReconnectEnd?.(e ?? new Event('pointerup'), edge, r.end, { connected: r.connected });
    }
    const ended = dragMode;
    if (ended?.moved) gestureMoved = true;
    // The keys as the box is let go decide what it does (ComfyUI's).
    if (ended?.type === 'box' && ended.moved && e instanceof MouseEvent) selectInBox(ended, e);
    const pendingSelect = selectOnClick;
    selectOnClick = null;
    if (pendingSelect && !ended?.moved) pendingSelect();
    dragMode = null;
    setIsPanning(false);
    setBox(null);
    if (draggingNodeIds().size) setDraggingNodeIds(new Set<string>());
    if (draggingHandle()) setDraggingHandle(null);

    if (ended?.type === 'node' && ended.moved) {
      // Same as React Flow: a last position change per node says the drag is over.
      const ids = [...ended.start.keys()].filter((id) => props.store.getNode(id));
      props.store.applyNodeChanges(
        ids.map((id) => ({ type: 'position', id, position: { ...props.store.getNode(id)!.position }, dragging: false })),
      );
      const plain = plainNode(ended.nodeId);
      const ev = asMouseEvent(e);
      if (ended.selection) props.onSelectionDragStop?.(ev, plainNodes(ids));
      else if (plain) props.onNodeDragStop?.(ev, plain, plainNodes(ids));
    } else if (ended?.type === 'pan') {
      if (ended.moved) moveEnded(e ?? null);
      // A click on empty space (no drag) clears the selection, as in React Flow.
      else if (ended.clearOnClick) props.store.clearSelection();
    } else if (ended?.type === 'pinch') {
      if (ended.moved) moveEnded(e ?? null);
    }
    if (ended?.type === 'box') props.onSelectionEnd?.(e ?? new Event('pointerup'));
    if (ended?.type === 'box' && ended.moved) {
      // A box that selected nodes leaves a box around them, to drag or right-click (React Flow's).
      if (props.store.selectedNodeIds().length > 0) setSelectionBoxShown(true);
    } else if (ended?.type === 'box' && !ended.moved) {
      // Pressed and let go without drawing a box: a click on empty space, which clears (even with
      // Ctrl held or multiSelectionActive on, as React Flow's pane click does).
      props.store.clearSelection();
    }
  };

  const handleWheel = (e: WheelEvent) => {
    if (fromOverlay(e) || within(e, props.noWheelClassName ?? 'nowheel')) return;
    props.onPaneScroll?.(e);
    const rect = containerRef.getBoundingClientRect();
    const unit = e.deltaMode === 1 ? 16 : 1;
    const deltaX = e.deltaX * unit;
    const deltaY = e.deltaY * unit;
    // Ctrl + wheel is also what a trackpad pinch sends: it always zooms. So does the zoom key.
    const zoomKey = props.zoomActivationKeyCode;
    const pinch = e.ctrlKey || (zoomKey === undefined ? e.metaKey : isKeyHeld(zoomKey, e, heldKeys));
    const uses = (props.panOnScroll && !pinch) || pinch || (props.zoomOnScroll ?? true);
    if (!uses) {
      // Not for the canvas: the page may scroll (preventScrolling false) or not.
      if (props.preventScrolling ?? true) e.preventDefault();
      return;
    }
    e.preventDefault();
    instance.stopAnimation();
    if (props.panOnScroll && !pinch) {
      // Shift + a plain mouse wheel scrolls sideways.
      let dx = e.shiftKey && deltaX === 0 ? deltaY : deltaX;
      let dy = e.shiftKey && deltaX === 0 ? 0 : deltaY;
      if (props.panOnScrollMode === 'vertical') dx = 0;
      else if (props.panOnScrollMode === 'horizontal') [dx, dy] = [dx || dy, 0];
      setUserViewport((vp) => ({ ...vp, x: vp.x - dx, y: vp.y - dy }));
    } else {
      const factor = Math.exp(-deltaY * 0.0015);
      const [min, max] = zoomLimits();
      setUserViewport((vp) => zoomAtPoint(vp, { x: e.clientX, y: e.clientY }, rect, factor, min, max));
    }
    scheduleMoveEnd(e);
  };

  const panButtons = (): number[] => {
    const p = props.panOnDrag ?? true;
    return p === true ? [0, 1] : p === false ? [] : p;
  };

  const panKeyCode = () => (props.panActivationKeyCode === undefined ? 'Space' : props.panActivationKeyCode);
  const selectionKeyCode = () => (props.selectionKeyCode === undefined ? 'Shift' : props.selectionKeyCode);

  const startPan = (e: PointerEvent, clearOnClick: boolean) => {
    instance.stopAnimation();
    const vp = props.store.viewport();
    dragMode = {
      type: 'pan',
      startClientX: e.clientX,
      startClientY: e.clientY,
      startVpX: vp.x,
      startVpY: vp.y,
      moved: false,
      clearOnClick,
    };
    setIsPanning(true);
  };

  const startBox = (e: PointerEvent) => {
    // A new box replaces the one around the last box-selection (a pan keeps it, as in React Flow).
    setSelectionBoxShown(false);
    const rect = containerRef.getBoundingClientRect();
    dragMode = {
      type: 'box',
      startWorld: screenToWorld({ x: e.clientX, y: e.clientY }, rect, props.store.viewport()),
      startLocal: { x: e.clientX - rect.left, y: e.clientY - rect.top },
      before: { nodes: props.store.selectedNodeIds(), edges: props.store.selectedEdgeIds() },
      at: { x: e.clientX, y: e.clientY },
      moved: false,
    };
    props.onSelectionStart?.(e);
  };

  // Which gesture a press on empty space starts (same priority as React Flow):
  // the pan key, then a selection box, then the pan buttons.
  const handleCanvasPointerDown = (e: PointerEvent) => {
    // Toolbars and labels are the app's to handle.
    if (fromOverlay(e) || within(e, props.noPanClassName ?? 'nopan')) return;
    if (dragMode?.type === 'pinch') return;
    if (e.button === 1) e.preventDefault(); // no autoscroll
    if (e.button === 0 && isKeyHeld(panKeyCode(), e, heldKeys)) return startPan(e, false);
    if (e.button === 0 && (props.selectionOnDrag || isKeyHeld(selectionKeyCode(), e, heldKeys))) return startBox(e);
    if (panButtons().includes(e.button)) return startPan(e, e.button === 0);
    // A left click that neither pans nor selects (panOnDrag without the left button) still clears.
    if (e.button === 0) props.store.clearSelection();
  };

  /** selectNodesOnDrag false: what a node press selects, if it ends without dragging. */
  let selectOnClick: (() => void) | null = null;
  const handleNodePointerDown = (e: PointerEvent, node: FlowNode) => {
    if (e.button !== 0 || fromOverlay(e)) return;
    e.stopPropagation();
    setSelectionBoxShown(false);
    // The second finger of a pinch: neither selects nor drags.
    if (dragMode?.type === 'pinch') return;
    // Pan key held: the press pans even over a node (Figma does the same).
    if (isKeyHeld(panKeyCode(), e, heldKeys)) return startPan(e, false);
    if (canSelectNode(node)) {
      const select = () => {
        if (multi(e)) props.store.toggleNodeSelected(node.id);
        // Clicking a node that is already selected keeps the selection (so the
        // group can be dragged); otherwise it becomes the only one.
        else if (!props.store.isNodeSelected(node.id)) props.store.setSelection({ nodes: [node.id] });
      };
      // selectNodesOnDrag false: the press selects only if it ends without a drag (a click).
      if (props.selectNodesOnDrag ?? true) select();
      else selectOnClick = select;
    }
    // A text field or button marked nodrag: selected, but the press is its own.
    if (within(e, props.noDragClassName ?? 'nodrag')) return;
    // With a drag handle, only a press inside it drags (elsewhere the node is just selected).
    if (node.dragHandle && !(e.target as Element | null)?.closest?.(node.dragHandle)) return;
    // A node that cannot move is part of the background: the press pans, as it would on empty
    // space (React Flow's). Without it a view-only canvas full of big nodes could not be moved.
    if (!canDrag(node)) {
      if (panButtons().includes(0) && !props.selectionOnDrag) startPan(e, false);
      return;
    }

    const rect = containerRef.getBoundingClientRect();
    const cursorWorld = screenToWorld({ x: e.clientX, y: e.clientY }, rect, props.store.viewport());
    // A selected node drags the whole selection; an unselected one (e.g. just
    // Ctrl-clicked off) moves alone.
    const ids = props.store.isNodeSelected(node.id)
      ? withoutNested(props.store.selectedNodeIds().filter((id) => canDrag(props.store.getNode(id))))
      : [node.id];
    const start = new Map<string, Point>();
    for (const id of ids) {
      const n = props.store.getNode(id);
      if (n) start.set(id, { ...n.position });
    }
    dragMode = {
      type: 'node',
      nodeId: node.id,
      start,
      startCursor: cursorWorld,
      startClient: { x: e.clientX, y: e.clientY },
      moved: false,
    };
  };

  /**
   * Edge ends being dragged to another handle (from onReconnectStart to onReconnectEnd): one edge's
   * end, or (`reconnectFromHandle` with Shift on an output) the source ends of all its edges.
   */
  let reconnecting: { edges: FlowEdge[]; end: HandleType; connected: boolean } | null = null;
  /** With several edges picked up, the fixed ends after the first (`draggingHandle`): a line from each. */
  const [alsoFixed, setAlsoFixed] = createSignal<ActiveHandle[]>([]);

  /** The connection an edge would make with its moved end on `target`; null when the mode forbids it. */
  const reconnectionTo = (edge: FlowEdge, end: HandleType, target: ActiveHandle): Connection | null => {
    if (mode() === 'strict' && target.type !== end) return null;
    return end === 'source'
      ? { source: target.nodeId, sourceHandle: target.handleId, target: edge.target, targetHandle: edge.targetHandle ?? null }
      : { source: edge.source, sourceHandle: edge.sourceHandle ?? null, target: target.nodeId, targetHandle: target.handleId };
  };

  /** The connections the picked-up edges would make on `target`: null unless every one of them can. */
  const reconnectionsTo = (r: { edges: FlowEdge[]; end: HandleType }, target: ActiveHandle): Connection[] | null => {
    const out: Connection[] = [];
    for (const edge of r.edges) {
      const c = reconnectionTo(edge, r.end, target);
      if (!c || (props.isValidConnection && !props.isValidConnection(c))) return null;
      out.push(c);
    }
    return out.length ? out : null;
  };

  /** Which ends of the edge can be picked up (none without onReconnect). */
  const reconnectableEnds = (edge: FlowEdge): HandleType[] => {
    if (!props.onReconnect) return [];
    const own = edge.reconnectable ?? props.edgesReconnectable ?? true;
    if (own === false) return [];
    return own === true ? ['source', 'target'] : [own];
  };

  /**
   * Pick up one end of edges (one edge, or all the edges of an output): a line is drawn to the
   * pointer from each other end, which stays.
   */
  const startReconnect = (e: PointerEvent, edgeIds: string[], end: HandleType) => {
    const picked = edgeIds.flatMap((id) => {
      const edge = plainEdge(id);
      const ends = edge && edgeEnds(edge);
      if (!edge || !ends) return [];
      const fixed: ActiveHandle =
        end === 'source'
          ? { nodeId: edge.target, handleId: edge.targetHandle ?? null, type: 'target', position: ends.end.position }
          : { nodeId: edge.source, handleId: edge.sourceHandle ?? null, type: 'source', position: ends.start.position };
      return [{ edge, fixed }];
    });
    if (!picked.length) return;
    const rect = containerRef.getBoundingClientRect();
    reconnecting = { edges: picked.map((p) => p.edge), end, connected: false };
    setDraggingHandle(picked[0]!.fixed);
    setAlsoFixed(picked.slice(1).map((p) => p.fixed));
    setDragCursorWorld(screenToWorld({ x: e.clientX, y: e.clientY }, rect, props.store.viewport()));
    for (const p of picked) props.onReconnectStart?.(e, p.edge, end);
  };

  /**
   * `reconnectFromHandle`: the edge in an input handle, picked up by a press on the handle; with
   * Shift on an output, all the edges from it (their source ends).
   */
  const pickUpEdge = (active: ActiveHandle, e: PointerEvent): boolean => {
    if (!props.reconnectFromHandle || dragMode?.type === 'pinch') return false;
    if (active.type === 'source') {
      if (!e.shiftKey) return false;
      const fromHandle = props.store.edges.filter(
        (edge) =>
          edge.source === active.nodeId && (edge.sourceHandle ?? null) === active.handleId && reconnectableEnds(edge).includes('source'),
      );
      if (!fromHandle.length) return false;
      startReconnect(
        e,
        fromHandle.map((edge) => edge.id),
        'source',
      );
      return true;
    }
    const inHandle = props.store.edges.filter((edge) => edge.target === active.nodeId && (edge.targetHandle ?? null) === active.handleId);
    const edge = inHandle.reverse().find((edge) => reconnectableEnds(edge).includes('target'));
    if (!edge) return false;
    startReconnect(e, [edge.id], 'target');
    return true;
  };

  /** A line is being drawn (from onConnectStart to onConnectEnd), and whether it connected. */
  let connecting: { connected: boolean } | null = null;
  const handleStartConnect = (active: ActiveHandle, e: PointerEvent) => {
    if (dragMode?.type === 'pinch') return;
    const rect = containerRef.getBoundingClientRect();
    setDraggingHandle(active);
    connecting = { connected: false };
    props.onConnectStart?.(e, { nodeId: active.nodeId, handleId: active.handleId, handleType: active.type });
    setDragCursorWorld(screenToWorld({ x: e.clientX, y: e.clientY }, rect, props.store.viewport()));
  };

  const handleDrop = (target: ActiveHandle): boolean => {
    const connection = connectionFor(target);
    setDraggingHandle(null);
    setClosestHandle(null);
    if (!connection) return false;
    if (reconnecting) {
      const r = reconnecting;
      const connections = reconnectionsTo(r, target) ?? [];
      r.connected = true;
      setAlsoFixed([]);
      r.edges.forEach((edge, k) => props.onReconnect?.(edge, connections[k]!));
      return true;
    }
    if (props.onConnect) {
      props.onConnect(connection);
    } else {
      props.store.addEdge({ ...props.defaultEdgeOptions, id: edgeIdFor(connection), ...connection });
    }
    if (connecting) connecting.connected = true;
    return true;
  };

  // ── Click to connect (connectOnClick): the first handle clicked waits for the second ──
  const [clickConnectFrom, setClickConnectFrom] = createSignal<ActiveHandle | null>(null);
  const handleClickConnect = (self: ActiveHandle, e: MouseEvent, canStart: boolean, canEnd: boolean) => {
    if (!(props.connectOnClick ?? true)) return;
    const from = clickConnectFrom();
    if (!from) {
      if (!canStart) return;
      setClickConnectFrom(self);
      props.onClickConnectStart?.(e, { nodeId: self.nodeId, handleId: self.handleId, handleType: self.type });
      return;
    }
    setClickConnectFrom(null);
    let connection = canEnd && !isSameHandle(from, self) ? resolveConnection(from, self, mode()) : null;
    if (connection && props.isValidConnection && !props.isValidConnection(connection)) connection = null;
    if (connection) {
      if (props.onConnect) props.onConnect(connection);
      else props.store.addEdge({ ...props.defaultEdgeOptions, id: edgeIdFor(connection), ...connection });
    }
    props.onClickConnectEnd?.(e, { connected: !!connection });
  };

  /**
   * A second finger comes down: whatever the first one started (a pan, a node drag, a line) ends
   * where it is, and the two fingers zoom from here. Runs in the capture phase, before the node or
   * handle under the finger sees the press.
   */
  const handleTouchDown = (e: PointerEvent) => {
    // Any press starts a new gesture: until it moves, the click that ends it is a click.
    gestureMoved = false;
    if (e.pointerType !== 'touch' || fromOverlay(e)) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size !== 2 || !(props.zoomOnPinch ?? true)) return;
    // End the one-finger gesture without what a lone tap would do (clear the selection, connect).
    if (dragMode?.type === 'pan') dragMode.clearOnClick = false;
    if (dragMode?.type === 'box') {
      dragMode = null;
      props.onSelectionEnd?.(e);
    }
    if (draggingHandle()) setDraggingHandle(null);
    setClosestHandle(null);
    resetInteraction();
    instance.stopAnimation();
    const [[idA, a], [idB, b]] = [...touches.entries()];
    dragMode = { type: 'pinch', ids: [idA, idB], start: [a, b], startVp: { ...props.store.viewport() }, moved: false };
    setIsPanning(true);
  };

  /** A finger lifts (capture phase: a handle that takes the drop stops the event before the window). */
  const handleTouchUp = (e: PointerEvent) => {
    touches.delete(e.pointerId);
  };

  /** Where the pointer last was during a node drag or a connection (for the auto-pan), and its event. */
  let lastPointer: Point | null = null;
  let lastPointerEvent: PointerEvent | null = null;

  /** Move the dragged nodes so the grabbed point is under the pointer at (clientX, clientY). */
  const dragNodesTo = (current: Extract<DragMode, { type: 'node' }>, clientX: number, clientY: number, event: MouseEvent) => {
    const rect = containerRef.getBoundingClientRect();
    const cursorWorld = screenToWorld({ x: clientX, y: clientY }, rect, props.store.viewport());
    const ids = [...current.start.keys()];
    let dx = cursorWorld.x - current.startCursor.x;
    let dy = cursorWorld.y - current.startCursor.y;
    const grid = snapGrid();
    const grabbed = current.start.get(current.nodeId);
    if (grid && grabbed) {
      // The grid is in world coordinates: snap where the grabbed node is drawn.
      const offset = worldOffset(current.nodeId);
      ({ x: dx, y: dy } = snapDrag({ x: grabbed.x + offset.x, y: grabbed.y + offset.y }, dx, dy, grid));
    }
    ({ x: dx, y: dy } = clampMove(current.start, dx, dy));
    const moved = new Map(
      ids.map((id) => {
        const from = current.start.get(id)!;
        return [id, { x: from.x + dx, y: from.y + dy }];
      }),
    );
    const grow = expandParents(current, moved);
    props.store.applyNodeChanges([
      ...grow,
      ...ids.map((id): NodeChange => ({ type: 'position', id, position: moved.get(id)!, dragging: true })),
    ]);
    if (current.selection) {
      props.onSelectionDrag?.(event, plainNodes(ids));
    } else if (props.onNodeDrag) {
      const plain = plainNode(current.nodeId);
      if (plain) props.onNodeDrag(event, plain, plainNodes(ids));
    }
  };

  /** The line being drawn follows the pointer at (clientX, clientY). */
  const connectTo = (clientX: number, clientY: number) => {
    const rect = containerRef.getBoundingClientRect();
    const world = screenToWorld({ x: clientX, y: clientY }, rect, props.store.viewport());
    setDragCursorWorld(world);
    setClosestHandle(findClosestHandle(world));
  };

  // ── Auto-pan: near the edge during a node drag or a connection, the view follows (React Flow's) ──
  let autoPanFrame = 0;
  let autoPanMoved = false;
  const startAutoPan = () => {
    if (autoPanFrame || typeof requestAnimationFrame === 'undefined') return;
    const step = () => {
      autoPanFrame = 0;
      const current = dragMode;
      const connectingNow = draggingHandle() !== null;
      const dragging = current?.type === 'node' && current.moved;
      if (!lastPointer || (!dragging && !connectingNow)) return;
      const rect = containerRef.getBoundingClientRect();
      const [mx, my] = autoPanVelocity(
        { x: lastPointer.x - rect.left, y: lastPointer.y - rect.top },
        rect.width,
        rect.height,
        props.autoPanSpeed ?? 15,
      );
      if (mx !== 0 || my !== 0) {
        setUserViewport((vp) => ({ ...vp, x: vp.x + mx, y: vp.y + my }));
        autoPanMoved = true;
        userMoved(null);
        if (dragging) dragNodesTo(current, lastPointer.x, lastPointer.y, lastPointerEvent ?? asMouseEvent());
        else connectTo(lastPointer.x, lastPointer.y);
      }
      autoPanFrame = requestAnimationFrame(step);
    };
    autoPanFrame = requestAnimationFrame(step);
  };
  const stopAutoPan = () => {
    if (autoPanFrame) cancelAnimationFrame(autoPanFrame);
    autoPanFrame = 0;
    lastPointer = null;
    lastPointerEvent = null;
    if (autoPanMoved) {
      autoPanMoved = false;
      moveEnded();
    }
  };
  onCleanup(stopAutoPan);

  const handleWindowPointerMove = (e: PointerEvent) => {
    if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (dragMode?.type === 'pinch') {
      const pinch = dragMode;
      const a = touches.get(pinch.ids[0]);
      const b = touches.get(pinch.ids[1]);
      if (!a || !b) return;
      const rect = containerRef.getBoundingClientRect();
      const local = (p: Point) => ({ x: p.x - rect.left, y: p.y - rect.top });
      const [min, max] = zoomLimits();
      pinch.moved = true;
      setUserViewport(pinchViewport(pinch.startVp, local(pinch.start[0]), local(pinch.start[1]), local(a), local(b), min, max));
      userMoved(e);
      return;
    }
    if (draggingHandle()) {
      lastPointer = { x: e.clientX, y: e.clientY };
      connectTo(e.clientX, e.clientY);
      if (props.autoPanOnConnect ?? true) startAutoPan();
      return;
    }

    const current = dragMode;
    if (!current) return;

    if (current.type === 'pan') {
      const dx = e.clientX - current.startClientX;
      const dy = e.clientY - current.startClientY;
      // Within paneClickDistance the press is still a click.
      if (!current.moved && Math.hypot(dx, dy) <= (props.paneClickDistance ?? 0)) return;
      if (!current.moved) {
        current.moved = true;
        capturePointer(e.pointerId);
      }
      setUserViewport((vp) => ({
        ...vp,
        x: current.startVpX + dx,
        y: current.startVpY + dy,
      }));
      userMoved(e);
    } else if (current.type === 'node') {
      const ids = [...current.start.keys()];
      const far = Math.hypot(e.clientX - current.startClient.x, e.clientY - current.startClient.y);
      if (!current.moved && far <= (props.nodeDragThreshold ?? 1)) return;
      if (!current.moved) {
        current.moved = true;
        capturePointer(e.pointerId);
        setDraggingNodeIds(new Set(ids));
        const plain = plainNode(current.nodeId);
        if (current.selection) props.onSelectionDragStart?.(e, plainNodes(ids));
        else if (plain) props.onNodeDragStart?.(e, plain, plainNodes(ids));
      }
      lastPointer = { x: e.clientX, y: e.clientY };
      lastPointerEvent = e;
      dragNodesTo(current, e.clientX, e.clientY, e);
      if (props.autoPanOnNodeDrag ?? true) startAutoPan();
    } else {
      const rect = containerRef.getBoundingClientRect();
      const local = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      if (!current.moved) {
        current.moved = true;
        capturePointer(e.pointerId);
      }
      const r = rectFromPoints(current.startLocal, local);
      setBox(r);
      current.at = { x: e.clientX, y: e.clientY };
      selectInBox(current, e);
    }
  };

  /** The selection a box from its start to where the pointer is makes, with the keys `keys` says are down. */
  const selectInBox = (current: Extract<NonNullable<typeof dragMode>, { type: 'box' }>, keys: Modifiers) => {
    const rect = containerRef.getBoundingClientRect();
    const world = rectFromPoints(current.startWorld, screenToWorld(current.at, rect, props.store.viewport()));
    const hit = nodesInRect(geometry.absoluteNodes(), world, props.selectionMode ?? 'full', props.nodeSelectionMode).filter((id) =>
      canSelectNode(props.store.getNode(id)),
    );
    const mode = boxMode(keys);
    if (mode === 'remove') {
      const out = new Set(hit);
      props.store.setSelection({
        nodes: current.before.nodes.filter((id) => !out.has(id)),
        edges: current.before.edges.filter((id) => {
          const edge = props.store.getEdge(id);
          return !!edge && !out.has(edge.source) && !out.has(edge.target);
        }),
      });
      return;
    }
    const base = mode === 'add' ? current.before : { nodes: [], edges: [] };
    const nodeIds = [...new Set([...base.nodes, ...hit])];
    const between = edgesBetween(props.store.edges, new Set(nodeIds)).filter((id) => canSelectEdge(props.store.getEdge(id)));
    const edgeIds = [...new Set([...base.edges, ...between])];
    props.store.setSelection({ nodes: nodeIds, edges: edgeIds });
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    if (isTyping(e.target)) return;
    for (const name of keyNames(e)) heldKeys.add(name);
    // A key pressed while a box is drawn: it selects as the keys now say.
    if (dragMode?.type === 'box' && dragMode.moved) selectInBox(dragMode, e);
    const panKey = panKeyCode();
    if (panKey && keyNames(e).includes(panKey)) {
      setPanKeyHeld(true);
      // Keep Space from scrolling the page, but not from pressing a focused button.
      if (e.target === document.body || containerRef.contains(e.target as Node)) e.preventDefault();
    }
    const arrow = ARROW_STEPS[e.key];
    if (arrow && !props.disableKeyboardA11y) moveSelectedByKey(e, arrow);
    if (deleteKeys().includes(e.key)) {
      const nodes = props.store.selectedNodeIds().filter((id) => props.store.getNode(id)?.deletable !== false);
      const edges = props.store.selectedEdgeIds().filter((id) => props.store.getEdge(id)?.deletable !== false);
      if (nodes.length > 0 || edges.length > 0) {
        void instance.deleteElements({ nodes: nodes.map((id) => ({ id })), edges: edges.map((id) => ({ id })) });
      }
    }
  };

  /** A move of these nodes (from their start) limited so each stays inside its extent. */
  const clampMove = (start: Map<string, Point>, dx: number, dy: number): Point => {
    // Nothing to keep inside: the common case, and it runs on every frame of a drag.
    if (!props.nodeExtent && ![...start.keys()].some((id) => props.store.getNode(id)?.extent)) return { x: dx, y: dy };
    // In world coordinates: where each node started on screen, and its extent there.
    const group = [...start].flatMap(([id, from]) => {
      const node = props.store.getNode(id);
      if (!node) return [];
      const offset = worldOffset(id);
      const extent = worldExtent(node);
      const at = { x: from.x + offset.x, y: from.y + offset.y };
      return [{ node: { ...node, position: at, extent }, from: at }];
    });
    return clampGroupMove(group, dx, dy, props.nodeExtent);
  };

  /** What to add to a node's `position` to get its world top-left (its parents, its origin). */
  const worldOffset = (id: string): Point => {
    const node = props.store.getNode(id);
    const at = geometry.absolutePosition(id);
    return node && at ? { x: at.x - node.position.x, y: at.y - node.position.y } : { x: 0, y: 0 };
  };

  /** A node's own extent in world coordinates: 'parent' is its parent's box, an array is relative to its parent. */
  const worldExtent = (node: FlowNode): CoordinateExtent | undefined => {
    if (node.extent === 'parent') {
      // expandParent: the parent follows instead (React Flow's).
      const parent = !node.expandParent && node.parentId ? geometry.absoluteNode(node.parentId) : undefined;
      if (!parent) return undefined;
      const r = nodeRect(parent);
      return [
        [r.x, r.y],
        [r.x + r.width, r.y + r.height],
      ];
    }
    if (!Array.isArray(node.extent)) return undefined;
    const p = node.parentId ? geometry.absolutePosition(node.parentId) : null;
    if (!p) return node.extent;
    const [[x0, y0], [x1, y1]] = node.extent;
    return [
      [x0 + p.x, y0 + p.y],
      [x1 + p.x, y1 + p.y],
    ];
  };

  /** Leave out nodes inside another node of the list: they move with it (React Flow's). */
  const withoutNested = (ids: string[]) => ids.filter((id) => !ids.some((other) => other !== id && geometry.isAncestor(other, id)));

  /**
   * expandParent: children dragged past their parent's edge make it grow to hold them (React
   * Flow's rule). Growing left or up moves the parent, so its other children, and where the
   * dragged ones started, shift the other way to stay put on screen.
   */
  const expandParents = (current: Extract<DragMode, { type: 'node' }>, moved: Map<string, Point>): NodeChange[] => {
    const byParent = new Map<string, Rect[]>();
    for (const [id, position] of moved) {
      const node = props.store.getNode(id);
      if (!node?.expandParent || !node.parentId || !props.store.getNode(node.parentId)) continue;
      const offset = worldOffset(id);
      const size = nodeSize(node);
      const rects = byParent.get(node.parentId) ?? [];
      rects.push({ x: position.x + offset.x, y: position.y + offset.y, width: size.width, height: size.height });
      byParent.set(node.parentId, rects);
    }
    const changes: NodeChange[] = [];
    for (const [parentId, rects] of byParent) {
      const parent = props.store.getNode(parentId)!;
      const parentRect = nodeRect(geometry.absoluteNode(parentId)!);
      const grown = boundsOf([parentRect, ...rects])!;
      const xChange = Math.max(0, parentRect.x - grown.x);
      const yChange = Math.max(0, parentRect.y - grown.y);
      const width = Math.max(parentRect.width, grown.width);
      const height = Math.max(parentRect.height, grown.height);
      if (xChange === 0 && yChange === 0 && width === parentRect.width && height === parentRect.height) continue;
      if (xChange || yChange) {
        changes.push({ type: 'position', id: parentId, position: { x: parent.position.x - xChange, y: parent.position.y - yChange } });
        for (const childId of props.store.nodeIds()) {
          const child = props.store.getNode(childId);
          if (child?.parentId !== parentId) continue;
          const start = current.start.get(childId);
          if (start) {
            // A dragged child: its next positions count from a start that moved with the parent.
            current.start.set(childId, { x: start.x + xChange, y: start.y + yChange });
            const p = moved.get(childId)!;
            moved.set(childId, { x: p.x + xChange, y: p.y + yChange });
          } else {
            changes.push({ type: 'position', id: childId, position: { x: child.position.x + xChange, y: child.position.y + yChange } });
          }
        }
      }
      changes.push({ type: 'dimensions', id: parentId, setAttributes: true, dimensions: { width, height } });
    }
    return changes;
  };

  /** Arrow keys: the selected nodes that may move, by 5 px (Shift: 20), or by a grid step when snapping. */
  const moveSelectedByKey = (e: KeyboardEvent, [ux, uy]: [number, number]) => {
    const ids = withoutNested(props.store.selectedNodeIds().filter((id) => canDrag(props.store.getNode(id))));
    if (ids.length === 0) return;
    e.preventDefault();
    const grid = snapGrid();
    const factor = e.shiftKey ? 4 : 1;
    const from = new Map(ids.map((id) => [id, { ...props.store.getNode(id)!.position }]));
    const { x: dx, y: dy } = clampMove(from, ux * (grid ? grid[0] : 5) * factor, uy * (grid ? grid[1] : 5) * factor);
    props.store.applyNodeChanges(
      ids.map((id) => {
        const p = from.get(id)!;
        return { type: 'position', id, position: { x: p.x + dx, y: p.y + dy }, dragging: false };
      }),
    );
    const moved = props.store.getNode(ids[0])!.position;
    setLiveMessage(ariaLabel('node.a11yDescription.ariaLiveMessage')({ direction: ARROW_DIRECTIONS[e.key], x: moved.x, y: moved.y }));
  };

  /** A double click on empty space zooms in by 2 around the pointer (Shift: out), as React Flow does. */
  const handlePaneDoubleClick = (e: MouseEvent) => {
    if (!(props.zoomOnDoubleClick ?? true) || fromOverlay(e)) return;
    const target = e.target as Element | null;
    if (target?.closest?.('.naviiflow-node, .naviiflow-edge')) return;
    const rect = containerRef.getBoundingClientRect();
    const vp = props.store.viewport();
    const [min, max] = zoomLimits();
    const zoom = clampZoom(vp.zoom * (e.shiftKey ? 0.5 : 2), min, max);
    if (zoom === vp.zoom) return;
    void instance.setViewport(zoomAround(vp, zoom, e.clientX - rect.left, e.clientY - rect.top), { duration: 200 });
  };

  const handleKeyUp = (e: KeyboardEvent) => {
    for (const name of keyNames(e)) heldKeys.delete(name);
    const panKey = panKeyCode();
    if (panKey && keyNames(e).includes(panKey)) setPanKeyHeld(false);
    // A key let go while a box is drawn: it selects as the keys now say.
    if (dragMode?.type === 'box' && dragMode.moved) selectInBox(dragMode, e);
  };

  const forgetKeys = () => {
    heldKeys.clear();
    setPanKeyHeld(false);
  };

  onSettled(() => {
    containerRef.addEventListener('pointerdown', handleTouchDown, true);
    window.addEventListener('pointerup', handleTouchUp, true);
    window.addEventListener('pointercancel', handleTouchUp, true);
    window.addEventListener('pointermove', handleWindowPointerMove);
    window.addEventListener('pointerup', resetInteraction);
    window.addEventListener('pointercancel', resetInteraction);
    window.addEventListener('blur', resetInteraction);
    window.addEventListener('blur', forgetKeys);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
  });

  onCleanup(() => {
    containerRef.removeEventListener('pointerdown', handleTouchDown, true);
    window.removeEventListener('pointerup', handleTouchUp, true);
    window.removeEventListener('pointercancel', handleTouchUp, true);
    window.removeEventListener('pointermove', handleWindowPointerMove);
    window.removeEventListener('pointerup', resetInteraction);
    window.removeEventListener('pointercancel', resetInteraction);
    window.removeEventListener('blur', resetInteraction);
    window.removeEventListener('blur', forgetKeys);
    window.removeEventListener('keydown', handleKeyDown);
    window.removeEventListener('keyup', handleKeyUp);
  });

  const internals: FlowInternals = {
    store: props.store,
    connectionMode: mode,
    draggingHandle,
    closestHandle,
    handleStatus,
    startConnect: handleStartConnect,
    pickUpEdge,
    drop: handleDrop,
    clickConnectFrom,
    clickConnect: handleClickConnect,
    scheduleMeasure,
    markers,
    edgeLabelLayer,
    viewportPortalLayer,
    nodeToolbarLayer,
    canvasSize,
    scheduleMoveEnd,
    zoomLimits,
    snapGrid,
    canConnect,
    setViewport: setUserViewport,
    geometry,
    interactive,
    setInteractive: (on: boolean) => setLocked(!on),
    ariaLabel,
    instance,
  };

  // A controlled view: show what the app passes (it gets each change through onViewportChange).
  createEffect(
    () => props.viewport,
    (vp) => {
      if (vp) props.store.setViewport({ ...vp });
    },
  );

  // defaultViewport, then fitView once the nodes are first measured (React Flow's order).
  let fittedOnce = false;
  onSettled(() => {
    if (props.defaultViewport && props.viewport === undefined) props.store.setViewport({ ...props.defaultViewport });
  });
  createEffect(
    () => {
      if (!props.fitView || fittedOnce) return false;
      const nodes = props.store.nodes();
      return nodes.length > 0 && nodes.every((n) => n.hidden || ((n.measured?.width ?? 0) > 0 && (n.measured?.height ?? 0) > 0));
    },
    (ready) => {
      if (!ready || fittedOnce) return;
      fittedOnce = true;
      // After this flush, not inside it: moving the view writes the store, and a write from an
      // effect's callback cannot flush (Solid warns FLUSH_IN_EFFECT_CALLBACK).
      const options = props.fitViewOptions;
      queueMicrotask(() => void instance.fitView(options));
    },
  );

  onSettled(() => {
    props.onInit?.(instance);
  });
  onCleanup(() => instance.stopAnimation());

  const warnedTypes = new Set<string>();
  /** The node, unless it is hidden (hidden nodes are not drawn at all). */
  const shownNode = (id: string): FlowNode | undefined => {
    const node = props.store.getNode(id);
    return node && !node.hidden ? node : undefined;
  };

  const componentFor = (type: string): NodeComponent => {
    const found = props.nodeTypes?.[type];
    if (found) return found;
    if (type === 'group') return GroupNode;
    if (type !== 'default' && !warnedTypes.has(type)) {
      warnedTypes.add(type);
      reportError('003', `no component for node type "${type}"; using "default"`);
    }
    return DefaultNode;
  };

  // Getters, so the component reads the current value each time (Solid props).
  const nodePropsFor = (nodeId: string, node: () => FlowNode): NodeProps => ({
    id: nodeId,
    get type() {
      return node().type ?? 'default';
    },
    get data() {
      return node().data;
    },
    get selected() {
      return props.store.isNodeSelected(nodeId);
    },
    get dragging() {
      return draggingNodeIds().has(nodeId);
    },
    get width() {
      return node().width;
    },
    get height() {
      return node().height;
    },
  });

  const warnedEdgeTypes = new Set<string>();
  const edgeComponentFor = (type: string): EdgeComponent => {
    const found = props.edgeTypes?.[type] ?? BUILTIN_EDGE_TYPES[type];
    if (found) return found;
    if (!warnedEdgeTypes.has(type)) {
      warnedEdgeTypes.add(type);
      reportError('011', `no component for edge type "${type}"; using "default"`);
    }
    return props.edgeTypes?.default ?? BUILTIN_EDGE_TYPES.default;
  };

  /** Where an edge's two ends are, or null while a node is missing. */
  /**
   * An edge whose handle cannot be found on a node that has been measured is
   * not drawn, as React Flow does (its error 008), with one warning per edge
   * end. Until a node's handles have been measured they are unknown, so the
   * edge goes to the node's middle for the moment.
   */
  const warnedMissing = new Set<string>();
  const handleMissing = (edge: FlowEdge, node: FlowNode, end: 'source' | 'target'): boolean => {
    if (!props.store.hasHandleBounds(node.id)) return false;
    const id = end === 'source' ? edge.sourceHandle : edge.targetHandle;
    if (findHandle(props.store.getHandleBounds(node.id), id, end)) return false;
    const key = `${edge.id}:${end}`;
    if (!warnedMissing.has(key)) {
      warnedMissing.add(key);
      reportError('008', `edge "${edge.id}" not drawn: node "${node.id}" has no ${end} handle "${id ?? '(unnamed)'}"`);
    }
    return true;
  };

  const edgeEnds = (edge: FlowEdge): { start: EdgeEnd; end: EdgeEnd } | null => {
    if (edge.hidden) return null;
    const source = geometry.absoluteNode(edge.source);
    const target = geometry.absoluteNode(edge.target);
    if (!source || !target || source.hidden || target.hidden) return null;
    if (handleMissing(edge, source, 'source') || handleMissing(edge, target, 'target')) return null;
    return {
      start: getEdgeEnd(source, props.store.getHandleBounds(source.id), edge.sourceHandle, 'source', 'right'),
      end: getEdgeEnd(target, props.store.getHandleBounds(target.id), edge.targetHandle, 'target', 'left'),
    };
  };

  // Getters, as for nodes.
  const edgePropsFor = (edge: FlowEdge, ends: () => { start: EdgeEnd; end: EdgeEnd }): EdgeProps => ({
    id: edge.id,
    get type() {
      return edge.type ?? 'default';
    },
    get source() {
      return edge.source;
    },
    get target() {
      return edge.target;
    },
    get sourceHandleId() {
      return edge.sourceHandle ?? null;
    },
    get targetHandleId() {
      return edge.targetHandle ?? null;
    },
    get sourceX() {
      return ends().start.point.x;
    },
    get sourceY() {
      return ends().start.point.y;
    },
    get sourcePosition() {
      return ends().start.position;
    },
    get targetX() {
      return ends().end.point.x;
    },
    get targetY() {
      return ends().end.point.y;
    },
    get targetPosition() {
      return ends().end.position;
    },
    get selected() {
      return props.store.isEdgeSelected(edge.id);
    },
    get data() {
      return edge.data;
    },
    get label() {
      return edge.label;
    },
    get style() {
      return edge.style;
    },
    get markerStart() {
      return edge.markerStart;
    },
    get markerEnd() {
      return edge.markerEnd;
    },
    get interactionWidth() {
      return edge.interactionWidth;
    },
  });

  const sizeStyle = (node: FlowNode): JSX.CSSProperties => {
    const size = declaredSize(node);
    return {
      ...(size.width !== undefined ? { width: `${size.width}px` } : {}),
      ...(size.height !== undefined ? { height: `${size.height}px` } : {}),
    };
  };

  /** One edge, drawn in whichever layer its stacking order puts it. */
  const renderEdge = (edge: FlowEdge) => {
    const ends = createMemo(() => edgeEnds(edge));
    const EdgeComponent = dynamicComponent(() => edgeComponentFor(edge.type ?? 'default'));
    const culled = createMemo(() => {
      const e = ends();
      return e ? edgeCulled(edge, e) : false;
    });
    return (
      <Show when={ends()}>
        {(e) => (
          <g
            class={`naviiflow-edge ${props.store.isEdgeSelected(edge.id) ? 'naviiflow-edge-selected' : ''} ${edge.animated ? 'naviiflow-edge-animated' : ''} ${culled() ? 'naviiflow-culled' : ''} ${edge.className ?? ''}`}
            data-edge-id={edge.id}
            onDblClick={(ev) => {
              if (fromOverlay(ev)) return;
              const plain = plainEdge(edge.id);
              if (plain) props.onEdgeDoubleClick?.(ev, plain);
            }}
            onContextMenu={(ev) => handleEdgeContextMenu(ev, edge.id)}
            tabindex={edgeFocusable(edge) ? 0 : undefined}
            role={edge.ariaRole ?? (edgeFocusable(edge) ? 'group' : undefined)}
            aria-roledescription="edge"
            aria-label={edge.ariaLabel ?? `Edge from ${edge.source} to ${edge.target}`}
            aria-describedby={`${a11yId}-edge-desc`}
            onKeyDown={(ev) => handleEdgeKeyDown(ev, edge.id)}
            onClick={(ev) => {
              if (gestureMoved || fromOverlay(ev) || !props.onEdgeClick) return;
              const plain = plainEdge(edge.id);
              if (plain) props.onEdgeClick(ev, plain);
            }}
            onMouseEnter={(ev) => {
              const plain = props.onEdgeMouseEnter && plainEdge(edge.id);
              if (plain) props.onEdgeMouseEnter!(ev, plain);
            }}
            onMouseMove={(ev) => {
              const plain = props.onEdgeMouseMove && plainEdge(edge.id);
              if (plain) props.onEdgeMouseMove!(ev, plain);
            }}
            onMouseLeave={(ev) => {
              const plain = props.onEdgeMouseLeave && plainEdge(edge.id);
              if (plain) props.onEdgeMouseLeave!(ev, plain);
            }}
            onPointerDown={(ev) => {
              if (ev.button !== 0 || fromOverlay(ev)) return;
              ev.stopPropagation();
              if (!canSelectEdge(edge)) return;
              if (multi(ev)) props.store.toggleEdgeSelected(edge.id);
              else props.store.setSelection({ edges: [edge.id] });
            }}
          >
            <EdgeComponent {...edgePropsFor(edge, e)} />
            <For each={reconnectableEnds(edge)}>
              {(end) => (
                <circle
                  class={`naviiflow-edge-reconnect naviiflow-edge-reconnect-${end}`}
                  cx={(end === 'source' ? e().start : e().end).point.x}
                  cy={(end === 'source' ? e().start : e().end).point.y}
                  r={props.reconnectRadius ?? 10}
                  onPointerDown={(ev) => {
                    if (ev.button !== 0 || fromOverlay(ev)) return;
                    ev.stopPropagation();
                    startReconnect(ev, [edge.id], end);
                  }}
                />
              )}
            </For>
          </g>
        )}
      </Show>
    );
  };

  /**
   * An edge's stacking order: its own zIndex; else, for an edge to a node with a parent, its
   * higher end's (React Flow's), so it is drawn above those nodes; else 0 (below every node).
   */
  const edgeZ = (edge: FlowEdge): number => {
    const source = props.store.getNode(edge.source);
    const target = props.store.getNode(edge.target);
    const base =
      edge.zIndex !== undefined
        ? edge.zIndex
        : !source?.parentId && !target?.parentId
          ? 0
          : Math.max(geometry.nodeZ(edge.source), geometry.nodeZ(edge.target));
    // elevateEdgesOnSelect: an edge that is selected, or touches a selected node, comes over its
    // ends (React Flow's rule).
    if (!props.elevateEdgesOnSelect) return base;
    const lit = props.store.isEdgeSelected(edge.id) || props.store.isNodeSelected(edge.source) || props.store.isNodeSelected(edge.target);
    return lit ? (edge.zIndex ?? 0) + Math.max(geometry.nodeZ(edge.source), geometry.nodeZ(edge.target), SELECTED_Z) : base;
  };
  const edgesAtZ = (z: number) => props.store.edges.filter((e) => (edgeZ(e) > 0 ? edgeZ(e) : 0) === z);
  /** The stacking orders above 0 that some edge has: one layer each, over the nodes. */
  const edgeLevels = createMemo(() => [...new Set(props.store.edges.map(edgeZ).filter((z) => z > 0))].sort((a, b) => a - b));

  return (
    <FlowContext value={internals}>
      <div
        ref={containerRef}
        class={`naviiflow-container ${dark() ? 'naviiflow-dark' : 'naviiflow-light'} ${props.selectionOnDrag ? 'naviiflow-selection-on-drag' : ''} ${panKeyHeld() ? 'naviiflow-pan-ready' : ''} ${isPanning() ? 'naviiflow-panning' : ''} ${props.class ?? ''}`}
        style={props.style}
        onWheel={handleWheel}
        onPointerDown={handleCanvasPointerDown}
        onDblClick={handlePaneDoubleClick}
        onMouseEnter={(e) => props.onPaneMouseEnter?.(e)}
        onMouseMove={(e) => props.onPaneMouseMove?.(e)}
        onMouseLeave={(e) => props.onPaneMouseLeave?.(e)}
        onContextMenu={(e) => {
          if (!fromOverlay(e)) props.onPaneContextMenu?.(e);
        }}
        onClick={(e) => {
          if (gestureMoved || fromOverlay(e) || (e.target as Element).closest?.('.naviiflow-node, .naviiflow-edge')) return;
          props.onPaneClick?.(e);
        }}
        onFocusIn={(e) => setFocusedNodeId((e.target as Element).closest?.<HTMLElement>('[data-node-id]')?.dataset.nodeId ?? null)}
        onFocusOut={() => setFocusedNodeId(null)}
        // Focusing a node or edge makes the browser scroll this box to show it, which would move
        // everything off the coordinates the canvas works in: the box never scrolls (the view pans).
        onScroll={(e) => {
          if (e.currentTarget.scrollLeft !== 0 || e.currentTarget.scrollTop !== 0) e.currentTarget.scrollTo(0, 0);
        }}
      >
        <div id={`${a11yId}-node-desc`} class="naviiflow-a11y-hidden">
          {props.disableKeyboardA11y ? ariaLabel('node.a11yDescription.keyboardDisabled') : ariaLabel('node.a11yDescription.default')}
        </div>
        <div id={`${a11yId}-edge-desc`} class="naviiflow-a11y-hidden">
          {ariaLabel('edge.a11yDescription.default')}
        </div>
        <div class="naviiflow-a11y-hidden naviiflow-a11y-live" aria-live="assertive" aria-atomic="true">
          {liveMessage()}
        </div>
        <div
          class="naviiflow-world"
          style={{
            transform: `translate(${props.store.viewport().x}px, ${props.store.viewport().y}px) scale(${props.store.viewport().zoom})`,
          }}
        >
          <svg
            class="naviiflow-edge-layer"
            style={{ left: `${edgeLayer().x}px`, top: `${edgeLayer().y}px` }}
            width={edgeLayer().width}
            height={edgeLayer().height}
            viewBox={`${edgeLayer().x} ${edgeLayer().y} ${edgeLayer().width} ${edgeLayer().height}`}
          >
            <defs>{markers.Defs()}</defs>
            <For each={edgesAtZ(0)}>{renderEdge}</For>

            <Show when={draggingHandle()}>
              {(from) => (
                <ConnectionLine
                  from={from()}
                  to={closestHandle()}
                  cursorWorld={dragCursorWorld()}
                  getNode={geometry.absoluteNode}
                  getHandleBounds={props.store.getHandleBounds}
                  type={props.connectionLineType}
                  style={props.connectionLineStyle}
                  component={props.connectionLineComponent}
                />
              )}
            </Show>
            {/* The other edges picked up from an output (Shift): a line from each of their inputs. */}
            <For each={alsoFixed()}>
              {(from) => (
                <ConnectionLine
                  from={from}
                  to={closestHandle()}
                  cursorWorld={dragCursorWorld()}
                  getNode={geometry.absoluteNode}
                  getHandleBounds={props.store.getHandleBounds}
                  type={props.connectionLineType}
                  style={props.connectionLineStyle}
                  component={props.connectionLineComponent}
                />
              )}
            </For>
          </svg>

          <For each={props.store.nodeIds()}>
            {(nodeId) => (
              <Show when={shownNode(nodeId)}>
                {(node) => {
                  // A memo so the class string is rebuilt only when this node flips, not each time the kept area moves.
                  const culled = createMemo(() => nodeCulled(node()));
                  // Where it is drawn and its stacking order, each worked out once per change.
                  const drawnAt = createMemo(() => geometry.absolutePosition(nodeId) ?? node().position);
                  const stacked = createMemo(() => geometry.nodeZ(nodeId));
                  const NodeComponent = dynamicComponent(() => componentFor(node().type ?? 'default'));
                  // Cleanup is registered here: Solid 2 does not allow onCleanup inside a ref callback.
                  let nodeEl: HTMLElement | undefined;
                  onCleanup(() => {
                    if (!nodeEl) return;
                    resizeObserver?.unobserve(nodeEl);
                    if (nodeElements.get(nodeId) === nodeEl) nodeElements.delete(nodeId);
                  });
                  return (
                    <div
                      ref={(el) => {
                        nodeEl = el;
                        el.dataset.nodeId = nodeId;
                        nodeElements.set(nodeId, el);
                        resizeObserver?.observe(el);
                        // Measure once even without a ResizeObserver or any handle asking.
                        scheduleMeasure(nodeId);
                      }}
                      class={`naviiflow-node ${props.store.isNodeSelected(nodeId) ? 'naviiflow-node-selected' : ''} ${culled() ? 'naviiflow-culled' : ''} ${node().className ?? ''}`}
                      style={{
                        transform: `translate(${drawnAt().x}px, ${drawnAt().y}px)`,
                        ...(stacked() !== 0 ? { 'z-index': String(stacked()) } : {}),
                        ...sizeStyle(node()),
                      }}
                      onPointerDown={(e) => handleNodePointerDown(e, node())}
                      onDblClick={(e) => {
                        if (fromOverlay(e)) return;
                        const plain = plainNode(nodeId);
                        if (plain) props.onNodeDoubleClick?.(e, plain);
                      }}
                      onContextMenu={(e) => handleNodeContextMenu(e, nodeId)}
                      tabindex={nodeFocusable(node()) ? 0 : undefined}
                      role={node().ariaRole ?? (nodeFocusable(node()) ? 'group' : undefined)}
                      aria-roledescription="node"
                      aria-label={node().ariaLabel}
                      aria-describedby={`${a11yId}-node-desc`}
                      onKeyDown={(e) => handleNodeKeyDown(e, nodeId)}
                      onFocus={(e) => handleNodeFocus(e, nodeId)}
                      onClick={(e) => {
                        if (gestureMoved || fromOverlay(e) || !props.onNodeClick) return;
                        const plain = plainNode(nodeId);
                        if (plain) props.onNodeClick(e, plain);
                      }}
                      onMouseEnter={(e) => {
                        const plain = props.onNodeMouseEnter && plainNode(nodeId);
                        if (plain) props.onNodeMouseEnter!(e, plain);
                      }}
                      onMouseMove={(e) => {
                        const plain = props.onNodeMouseMove && plainNode(nodeId);
                        if (plain) props.onNodeMouseMove!(e, plain);
                      }}
                      onMouseLeave={(e) => {
                        const plain = props.onNodeMouseLeave && plainNode(nodeId);
                        if (plain) props.onNodeMouseLeave!(e, plain);
                      }}
                    >
                      <NodeIdContext value={nodeId}>
                        <NodeComponent {...nodePropsFor(nodeId, node)} />
                      </NodeIdContext>
                    </div>
                  );
                }}
              </Show>
            )}
          </For>

          <For each={edgeLevels()}>
            {(z) => (
              <svg
                class="naviiflow-edge-layer naviiflow-edge-layer-above"
                data-z={z}
                style={{ left: `${edgeLayer().x}px`, top: `${edgeLayer().y}px`, 'z-index': String(z) }}
                width={edgeLayer().width}
                height={edgeLayer().height}
                viewBox={`${edgeLayer().x} ${edgeLayer().y} ${edgeLayer().width} ${edgeLayer().height}`}
              >
                <For each={edgesAtZ(z)}>{renderEdge}</For>
              </svg>
            )}
          </For>

          <Show when={selectionBounds()}>
            {(b) => (
              <div
                class="naviiflow-nodes-selection"
                style={{
                  transform: `translate(${b().x}px, ${b().y}px)`,
                  width: `${b().width}px`,
                  height: `${b().height}px`,
                }}
                onPointerDown={handleSelectionBoxPointerDown}
                onContextMenu={handleSelectionBoxContextMenu}
              />
            )}
          </Show>

          <div class="naviiflow-edge-labels" ref={setEdgeLabelLayer} />
          <div class="naviiflow-viewport-portal" ref={setViewportPortalLayer} />
        </div>

        <div class="naviiflow-node-toolbars" ref={setNodeToolbarLayer} />

        {props.children}

        <Show when={box()}>
          {(r) => (
            <div
              class="naviiflow-selection-box"
              style={{
                transform: `translate(${r().x}px, ${r().y}px)`,
                width: `${r().width}px`,
                height: `${r().height}px`,
              }}
            />
          )}
        </Show>
      </div>
    </FlowContext>
  );
}
