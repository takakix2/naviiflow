// Public entry point. Names follow React Flow (@xyflow/react) where the
// concept is the same, so code and saved graphs carry over.

// ── Canvas and parts ──
export { FlowCanvas, FlowCanvas as NaviiFlow } from './canvas/FlowCanvas';
export { DESKTOP_NAVIGATION } from './canvas/navigation';
export { Handle, type HandleProps } from './canvas/Handle';
export { DefaultNode } from './canvas/DefaultNode';
export { BaseEdge, type BaseEdgeProps } from './canvas/BaseEdge';
export { BezierEdge, SimpleBezierEdge, StraightEdge, StepEdge, SmoothStepEdge, BUILTIN_EDGE_TYPES } from './canvas/builtinEdges';
export { EdgeLabelRenderer } from './canvas/EdgeLabelRenderer';
export { ViewportPortal } from './canvas/ViewportPortal';
export type { AriaLabelConfig } from './canvas/a11y';
export { Controls, ControlButton, type ControlsProps } from './canvas/Controls';
export type { ConnectionLineComponentProps, ConnectionLineType } from './canvas/ConnectionLine';
export {
  NodeResizer,
  NodeResizeControl,
  type NodeResizerProps,
  type NodeResizeControlProps,
  type ResizeParams,
} from './canvas/NodeResizer';
export { NodeToolbar, type NodeToolbarProps } from './canvas/NodeToolbar';
export { EdgeToolbar, type EdgeToolbarProps } from './canvas/EdgeToolbar';
export { MiniMap, type MiniMapProps, type MiniMapNodeProps } from './canvas/MiniMap';
export { Panel, type PanelPosition, type PanelProps } from './canvas/Panel';
export { ContextMenu, type ContextMenuAction, type ContextMenuEntry, type ContextMenuProps } from './canvas/ContextMenu';
export { Background, BackgroundVariant, type BackgroundProps } from './canvas/Background';

// ── Hooks (inside the canvas) ──
export {
  useNaviiFlow,
  useFlow,
  useViewport,
  useConnection,
  useNodeId,
  useNodesInitialized,
  useUpdateNodeInternals,
  useNodes,
  useEdges,
  useStore,
  useOnSelectionChange,
  useKeyPress,
  useNodesData,
  useInternalNode,
  useNodeConnections,
  type ConnectionState,
  type InternalNode,
} from './canvas/context';
export { getIncomers, getOutgoers, getConnectedEdges, type NodeConnection, type NodeData } from './canvas/graph';
export { getNodesBounds } from './canvas/bounds';
export { constrainViewport, type CoordinateExtent } from './canvas/extent';
export type { Deletion, OnBeforeDelete, NaviiFlowInstance, FitViewOptions, ViewportOptions } from './canvas/instance';
export type { SnapGrid } from './canvas/snap';

// ── State ──
export { createFlowStore, type FlowStore, type FlowListener } from './canvas/store';
export { createHistory, HistoryStack, stringSteps, type HistoryControls, type HistoryOptions, type HistorySteps } from './canvas/history';
export { applyNodeChanges, applyEdgeChanges, type NodeChange, type EdgeChange, type SelectionState } from './canvas/changes';
export { addEdge, edgeIdFor, reconnectEdge } from './canvas/connection';

// ── Edge paths ──
export {
  getBezierPath,
  getSimpleBezierPath,
  getStraightPath,
  getSmoothStepPath,
  getBezierEdgeCenter,
  getEdgeCenter,
  type PathParams,
  type PathResult,
} from './canvas/paths';
export { getViewportForBounds } from './canvas/viewport';

// ── Types and constants ──
export {
  Position,
  MarkerType,
  ConnectionMode,
  type FlowNode,
  type FlowEdge,
  type FlowSnapshot,
  type Connection,
  type EdgeMarker,
  type HandleType,
  type NodeProps,
  type EdgeProps,
  type NodeTypes,
  type EdgeTypes,
  type NodeComponent,
  type EdgeComponent,
  type Point,
  type Size,
  type Viewport,
} from './canvas/types';
export { SelectionMode } from './canvas/selection';

// React Flow's type names, for code moving over.
export type { FlowNode as Node, FlowEdge as Edge, Point as XYPosition } from './canvas/types';
