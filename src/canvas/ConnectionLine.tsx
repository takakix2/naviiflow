/** @jsxImportSource @solidjs/web */
import { createMemo, dynamicComponent, Show } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { getEdgeEnd, OPPOSITE_POSITION } from './geometry';
import { getBezierPath, getSimpleBezierPath, getSmoothStepPath, getStraightPath, PathParams } from './paths';
import { ActiveHandle, FlowNode, HandleBounds, Point, Position } from './types';

/** The shape of the line drawn while connecting (React Flow's `ConnectionLineType`). */
export type ConnectionLineType = 'default' | 'straight' | 'step' | 'smoothstep' | 'simplebezier';

/** What a `connectionLineComponent` gets (React Flow's names; positions in world coordinates). */
export interface ConnectionLineComponentProps {
  fromX: number;
  fromY: number;
  fromPosition: Position;
  toX: number;
  toY: number;
  toPosition: Position;
  fromNode: FlowNode;
  fromHandle: ActiveHandle;
  /** The handle the line would connect to on release, if any. */
  toNode: FlowNode | null;
  toHandle: ActiveHandle | null;
  /** 'valid' while over (or near) a handle it can connect to, else null. */
  connectionStatus: 'valid' | null;
  connectionLineType: ConnectionLineType;
  connectionLineStyle?: JSX.CSSProperties;
}

interface ConnectionLineProps {
  from: ActiveHandle;
  /** When the pointer is within connectionRadius of a handle, the line snaps to it. */
  to?: ActiveHandle | null;
  cursorWorld: Point;
  getNode: (id: string) => FlowNode | undefined;
  getHandleBounds: (id: string) => readonly HandleBounds[];
  type?: ConnectionLineType;
  style?: JSX.CSSProperties;
  component?: (props: ConnectionLineComponentProps) => JSX.Element;
}

const PATHS: Record<ConnectionLineType, (p: PathParams) => string> = {
  default: (p) => getBezierPath(p)[0],
  simplebezier: (p) => getSimpleBezierPath(p)[0],
  straight: (p) => getStraightPath(p)[0],
  step: (p) => getSmoothStepPath({ ...p, borderRadius: 0 })[0],
  smoothstep: (p) => getSmoothStepPath(p)[0],
};

/** The line that follows the cursor while a connection is being dragged. */
export function ConnectionLine(props: ConnectionLineProps) {
  const geometry = createMemo(() => {
    const fromNode = props.getNode(props.from.nodeId);
    if (!fromNode) return null;
    const start = getEdgeEnd(fromNode, props.getHandleBounds(fromNode.id), props.from.handleId, props.from.type, props.from.position);
    const toNode = props.to ? (props.getNode(props.to.nodeId) ?? null) : null;
    const end =
      props.to && toNode
        ? getEdgeEnd(toNode, props.getHandleBounds(toNode.id), props.to.handleId, props.to.type, props.to.position)
        : { point: props.cursorWorld, position: OPPOSITE_POSITION[start.position] };
    return { fromNode, toNode, start, end };
  });
  const type = () => props.type ?? 'default';
  const Custom = dynamicComponent(() => props.component);

  return (
    <Show when={geometry()}>
      {(g) => (
        <Show
          when={props.component}
          fallback={
            <path
              class="naviiflow-edge-draft"
              style={props.style}
              d={PATHS[type()]({
                sourceX: g().start.point.x,
                sourceY: g().start.point.y,
                sourcePosition: g().start.position,
                targetX: g().end.point.x,
                targetY: g().end.point.y,
                targetPosition: g().end.position,
              })}
            />
          }
        >
          <g class="naviiflow-connection-line">
            <Custom
              fromX={g().start.point.x}
              fromY={g().start.point.y}
              fromPosition={g().start.position}
              toX={g().end.point.x}
              toY={g().end.point.y}
              toPosition={g().end.position}
              fromNode={g().fromNode}
              fromHandle={props.from}
              toNode={g().toNode}
              toHandle={props.to ?? null}
              connectionStatus={props.to ? 'valid' : null}
              connectionLineType={type()}
              connectionLineStyle={props.style}
            />
          </g>
        </Show>
      )}
    </Show>
  );
}
