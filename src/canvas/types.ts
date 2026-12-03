import type { JSX } from '@solidjs/web';

// Core data shapes. Field names follow React Flow (@xyflow/react v12) so that a
// snapshot saved by a React Flow app can be loaded and written back unchanged.
// Nothing here knows what a node means — that lives in `data` and in `type`.

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Viewport {
  x: number;
  y: number;
  zoom: number;
}

/** Side of a node a handle sits on. Same values as React Flow's `Position` (`Position.Top` is 'top'). */
export const Position = { Top: 'top', Right: 'right', Bottom: 'bottom', Left: 'left' } as const;
export type Position = (typeof Position)[keyof typeof Position];

export type HandleType = 'source' | 'target';

/**
 * A connection point on a node. Mirrors React Flow v12's `node.handles`.
 * `data` is free-form so that layers on top (e.g. dataflow port types) can
 * attach their own meaning without the core knowing about it.
 */
export interface HandleSpec {
  id: string;
  type: HandleType;
  position: Position;
  data?: Record<string, unknown>;
}

export interface FlowNode<TData extends Record<string, unknown> = Record<string, unknown>> {
  id: string;
  type?: string;
  position: Point;
  data: TData;
  width?: number;
  height?: number;
  /** Size measured from the DOM (React Flow v12 keeps it here too). */
  measured?: Partial<Size>;
  selected?: boolean;
  /** This node alone, over the canvas's `nodesDraggable` / `elementsSelectable` / `nodesConnectable` (React Flow's). */
  draggable?: boolean;
  selectable?: boolean;
  connectable?: boolean;
  /** False: the delete key leaves it (React Flow's). */
  deletable?: boolean;
  /** A CSS selector: the node drags only when pressed inside a matching element (React Flow's). */
  dragHandle?: string;
  /**
   * Where this node may be dragged (React Flow's): [[left, top], [right, bottom]] (relative to its
   * parent when it has one, else world coordinates), or 'parent': inside its parent. Over the
   * canvas's `nodeExtent`.
   */
  extent?: [[number, number], [number, number]] | 'parent';
  /**
   * The node this one belongs to (React Flow's sub flows): `position` is then relative to the
   * parent's top-left, and the node moves with it. The DOM is not nested.
   */
  parentId?: string;
  /** Dragged outside its parent, the parent grows to keep it inside (React Flow's). */
  expandParent?: boolean;
  /** Not drawn, nor its edges (React Flow's). */
  hidden?: boolean;
  /** Stacking order among nodes; a child is always above its parent (React Flow's). */
  zIndex?: number;
  /** Which point of the node `position` names: [0, 0] top-left (default), [0.5, 0.5] centre. Over the canvas's `nodeOrigin`. */
  origin?: [number, number];
  /** Tab can reach it (React Flow's); over the canvas's `nodesFocusable` / `edgesFocusable`. */
  focusable?: boolean;
  /** What a screen reader calls it. */
  ariaLabel?: string;
  /** Its ARIA role. Default 'group' when it can be focused. */
  ariaRole?: JSX.HTMLAttributes<HTMLElement>['role'];
  /** False: never hidden by `hideOffscreenElements` (for content that must keep showing, such as video). */
  cullable?: boolean;
  style?: Record<string, unknown>;
  className?: string;
  handles?: HandleSpec[];
}

/** Arrowhead shapes, as React Flow's `MarkerType`. */
export const MarkerType = { Arrow: 'arrow', ArrowClosed: 'arrowclosed' } as const;
export type MarkerType = (typeof MarkerType)[keyof typeof MarkerType];

/** An arrowhead (React Flow's `EdgeMarker`). */
export interface EdgeMarker {
  type: 'arrow' | 'arrowclosed' | (string & {});
  color?: string;
  width?: number;
  height?: number;
  strokeWidth?: number;
  markerUnits?: string;
  orient?: string;
}

export interface FlowEdge<TData extends Record<string, unknown> = Record<string, unknown>> {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
  type?: string;
  label?: string;
  style?: Record<string, unknown>;
  className?: string;
  /** A marker, or the id of an SVG `<marker>` the app defines itself. */
  markerStart?: EdgeMarker | string;
  markerEnd?: EdgeMarker | string;
  selected?: boolean;
  /** This edge alone, over the canvas's `elementsSelectable`; false `deletable` keeps it from the delete key (React Flow's). */
  selectable?: boolean;
  deletable?: boolean;
  /** Tab can reach it (React Flow's); over the canvas's `nodesFocusable` / `edgesFocusable`. */
  focusable?: boolean;
  /** What a screen reader calls it. */
  ariaLabel?: string;
  /** Its ARIA role. Default 'group' when it can be focused. */
  ariaRole?: JSX.HTMLAttributes<HTMLElement>['role'];
  /** False: never hidden by `hideOffscreenElements`. */
  cullable?: boolean;
  /** Dashes run along the line (React Flow's). */
  animated?: boolean;
  /** Not drawn (React Flow's). */
  hidden?: boolean;
  /**
   * Stacking order: 0 (default) draws below the nodes; above 0, among them. An edge to a node with a
   * parent is drawn just above its higher end (React Flow's).
   */
  zIndex?: number;
  /** Which ends may be dragged to another handle when the canvas has `onReconnect`: true (both, the default), one end, or false. */
  reconnectable?: boolean | HandleType;
  /** Width of the invisible band that picks the edge up (React Flow's). Default 20. */
  interactionWidth?: number;
  data?: TData;
}

/** What `onConnect` / `isValidConnection` receive (React Flow's `Connection`). */
export interface Connection {
  source: string;
  sourceHandle: string | null;
  target: string;
  targetHandle: string | null;
}

/** Saved form of a graph (React Flow's `toObject()` result). */
export interface FlowSnapshot {
  nodes: FlowNode[];
  edges: FlowEdge[];
  viewport?: Viewport;
}

/**
 * `strict`: a source handle can only meet a target handle.
 * `loose`: any handle can meet any other handle; the drag start is the source.
 */
export const ConnectionMode = { Strict: 'strict', Loose: 'loose' } as const;
export type ConnectionMode = (typeof ConnectionMode)[keyof typeof ConnectionMode];

/** The handle a connection drag started from, or one it is hovering over. */
export interface ActiveHandle {
  nodeId: string;
  /** `null` for a handle rendered without an id (React Flow allows that). */
  handleId: string | null;
  type: HandleType;
  position: Position;
}

export type HandleStatus = 'idle' | 'valid' | 'invalid';

/**
 * Where a rendered handle sits, relative to its node's top-left corner, in
 * world units. Measured from the DOM; kept inside the store and never written
 * by `toObject()` (React Flow's `internals.handleBounds`).
 */
export interface HandleBounds {
  id: string | null;
  type: HandleType;
  position: Position;
  x: number;
  y: number;
  width: number;
  height: number;
  /** false for a handle rendered with isConnectable={false}. */
  connectable?: boolean;
}

/**
 * Props a node component receives (React Flow's `NodeProps`, trimmed).
 * ⚠️ Solid: read them as `props.data` inside JSX or an effect. Destructuring
 * (`({ data }) => ...`) reads once and never sees updates.
 */
export interface NodeProps<TData extends Record<string, unknown> = Record<string, unknown>> {
  id: string;
  type: string;
  data: TData;
  selected: boolean;
  dragging: boolean;
  width?: number;
  height?: number;
}

export type NodeComponent = (props: NodeProps<any>) => JSX.Element;

export type NodeTypes = Record<string, NodeComponent>;

/**
 * Props an edge component receives (React Flow's `EdgeProps`, trimmed): where
 * the two ends are, which side each one leaves from, and the edge's own fields.
 * ⚠️ Read them as `props.sourceX` etc.; do not destructure (Solid).
 */
export interface EdgeProps<TData extends Record<string, unknown> = Record<string, unknown>> {
  id: string;
  type: string;
  source: string;
  target: string;
  sourceHandleId: string | null;
  targetHandleId: string | null;
  sourceX: number;
  sourceY: number;
  sourcePosition: Position;
  targetX: number;
  targetY: number;
  targetPosition: Position;
  selected: boolean;
  data?: TData;
  label?: string;
  style?: Record<string, unknown>;
  markerStart?: EdgeMarker | string;
  markerEnd?: EdgeMarker | string;
  /** The edge's `interactionWidth`; pass it on to `BaseEdge`. */
  interactionWidth?: number;
}

export type EdgeComponent = (props: EdgeProps<any>) => JSX.Element;

export type EdgeTypes = Record<string, EdgeComponent>;
