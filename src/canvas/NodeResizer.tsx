/** @jsxImportSource @solidjs/web */
import { For, onCleanup, Show } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { useFlowInternals, useNodeId } from './context';
import { NodeChange } from './changes';
import { nodeSize } from './geometry';
import { RESIZE_CORNERS, RESIZE_LINES, ResizeControl, resizedAttributes, resizeRect } from './resize';
import { snapResize } from './snap';
import { Rect } from './selection';

export interface ResizeParams {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface NodeResizerProps {
  /** Default true. Usually `props.selected`. */
  isVisible?: boolean;
  minWidth?: number;
  minHeight?: number;
  maxWidth?: number;
  maxHeight?: number;
  keepAspectRatio?: boolean;
  /** Colour of the lines and corner handles. */
  color?: string;
  handleClassName?: string;
  handleStyle?: JSX.CSSProperties;
  lineClassName?: string;
  lineStyle?: JSX.CSSProperties;
  /** Keep the handles the same size on screen at any zoom. Default true. */
  autoScale?: boolean;
  onResizeStart?: (event: PointerEvent, params: ResizeParams) => void;
  onResize?: (event: PointerEvent, params: ResizeParams) => void;
  onResizeEnd?: (event: PointerEvent, params: ResizeParams) => void;
}

/** What starts a resize from one control; shared by `<NodeResizer>` and `<NodeResizeControl>`. */
type ResizeLimits = Pick<
  NodeResizerProps,
  'minWidth' | 'minHeight' | 'maxWidth' | 'maxHeight' | 'keepAspectRatio' | 'onResizeStart' | 'onResize' | 'onResizeEnd'
>;

function createResizeStarter(props: ResizeLimits) {
  const flow = useFlowInternals();
  const nodeId = useNodeId();
  let stop: (() => void) | undefined;
  onCleanup(() => stop?.());

  const limits = () => ({
    minWidth: props.minWidth ?? 10,
    minHeight: props.minHeight ?? 10,
    maxWidth: props.maxWidth ?? Number.MAX_VALUE,
    maxHeight: props.maxHeight ?? Number.MAX_VALUE,
    keepAspectRatio: props.keepAspectRatio ?? false,
  });

  const start = (control: ResizeControl, e: PointerEvent) => {
    if (e.button !== 0) return;
    // Not a node drag, not a selection change, not a pan.
    e.stopPropagation();
    e.preventDefault();
    const node = flow.store.getNode(nodeId);
    if (!node) return;
    const size = nodeSize(node);
    const from: Rect = { x: node.position.x, y: node.position.y, width: size.width, height: size.height };
    const startClient = { x: e.clientX, y: e.clientY };
    let current: Rect = from;
    props.onResizeStart?.(e, { ...from });

    const move = (ev: PointerEvent) => {
      const zoom = flow.store.viewport().zoom;
      let dx = (ev.clientX - startClient.x) / zoom;
      let dy = (ev.clientY - startClient.y) / zoom;
      const grid = flow.snapGrid();
      if (grid) ({ x: dx, y: dy } = snapResize(from, control, dx, dy, grid));
      const next = resizeRect(from, control, dx, dy, limits());
      const changes: NodeChange[] = [];
      if (next.x !== current.x || next.y !== current.y) {
        changes.push({ type: 'position', id: nodeId, position: { x: next.x, y: next.y } });
      }
      changes.push({
        type: 'dimensions',
        id: nodeId,
        resizing: true,
        setAttributes: resizedAttributes(control, limits().keepAspectRatio),
        dimensions: { width: next.width, height: next.height },
      });
      current = next;
      flow.store.applyNodeChanges(changes);
      props.onResize?.(ev, { ...next });
    };
    const end = (ev: PointerEvent) => {
      stop?.();
      flow.store.applyNodeChanges([
        { type: 'dimensions', id: nodeId, resizing: false, dimensions: { width: current.width, height: current.height } },
      ]);
      props.onResizeEnd?.(ev, { ...current });
    };
    stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      stop = undefined;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  };
  return start;
}

/**
 * Lines along the four sides and handles at the four corners that resize the
 * node they are rendered in (React Flow's `<NodeResizer>`). While dragging it
 * reports `dimensions` changes with `resizing: true` and `setAttributes`
 * (plus `position` when the top or left side moves), then one with
 * `resizing: false`.
 */
export function NodeResizer(props: NodeResizerProps) {
  const flow = useFlowInternals();
  const start = createResizeStarter(props);
  const handleScale = () => (props.autoScale === false ? 1 : 1 / flow.store.viewport().zoom);

  return (
    <Show when={props.isVisible ?? true}>
      <For each={RESIZE_LINES}>
        {(control) => (
          <div
            class={`naviiflow-resize-line naviiflow-resize-${control} ${props.lineClassName ?? ''}`}
            data-resize={control}
            style={{ ...(props.color ? { 'border-color': props.color } : {}), ...props.lineStyle }}
            onPointerDown={(e) => start(control, e)}
          />
        )}
      </For>
      <For each={RESIZE_CORNERS}>
        {(control) => (
          <div
            class={`naviiflow-resize-handle naviiflow-resize-${control} ${props.handleClassName ?? ''}`}
            data-resize={control}
            style={{
              transform: `translate(-50%, -50%) scale(${handleScale()})`,
              ...(props.color ? { 'border-color': props.color } : {}),
              ...props.handleStyle,
            }}
            onPointerDown={(e) => start(control, e)}
          />
        )}
      </For>
    </Show>
  );
}

export interface NodeResizeControlProps extends ResizeLimits {
  /** A corner for a handle, a side for a line. Default: 'bottom-right' for a handle, 'right' for a line. */
  position?: ResizeControl;
  /** Default 'handle'. */
  variant?: 'handle' | 'line';
  color?: string;
  class?: string;
  style?: JSX.CSSProperties;
  /** Keep a handle the same size on screen at any zoom. Default true. */
  autoScale?: boolean;
  /** Drawn inside the control (an icon, say). */
  children?: JSX.Element;
}

/**
 * One resize control, placed where you choose (React Flow's `<NodeResizeControl>`): a handle at a
 * corner or a line along a side. Render it inside a node component. Same limits and events as
 * `<NodeResizer>`.
 */
export function NodeResizeControl(props: NodeResizeControlProps) {
  const flow = useFlowInternals();
  const start = createResizeStarter(props);
  const variant = () => props.variant ?? 'handle';
  const position = (): ResizeControl => props.position ?? (variant() === 'line' ? 'right' : 'bottom-right');
  const scale = () => (props.autoScale === false || variant() === 'line' ? 1 : 1 / flow.store.viewport().zoom);
  return (
    <div
      class={`${variant() === 'line' ? 'naviiflow-resize-line' : 'naviiflow-resize-handle'} naviiflow-resize-${position()} naviiflow-resize-control ${props.class ?? ''}`}
      data-resize={position()}
      style={{
        ...(variant() === 'handle' ? { transform: `translate(-50%, -50%) scale(${scale()})` } : {}),
        ...(props.color ? { 'border-color': props.color } : {}),
        ...props.style,
      }}
      onPointerDown={(e) => start(position(), e)}
    >
      {props.children}
    </div>
  );
}
