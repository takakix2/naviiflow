/** @jsxImportSource @solidjs/web */
import { createMemo, dynamicComponent, For, onCleanup, Show, snapshot } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { useFlowInternals } from './context';
import { getEdgeEnd, zoomAtPoint } from './geometry';
import { minimapMaskPath, minimapPixelScale, minimapView, minimapWheelFactor, viewportRect } from './minimapGeometry';
import { Panel, PanelPosition } from './Panel';
import { nodeRect } from './selection';
import { boundsOf } from './toolbar';
import { FlowEdge, FlowNode, Point } from './types';

type NodeValue = string | ((node: FlowNode) => string);

/** What a MiniMap `nodeComponent` gets (React Flow's names; world coordinates). */
export interface MiniMapNodeProps {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  borderRadius: number;
  className: string;
  color?: string;
  strokeColor?: string;
  strokeWidth?: number;
  selected: boolean;
  onClick: (event: MouseEvent) => void;
}

export interface MiniMapProps {
  /** Default 'bottom-right'. */
  position?: PanelPosition;
  /** Size comes from `style.width` / `style.height` (numbers or 'NNpx'); default 200 × 150. */
  style?: JSX.CSSProperties;
  class?: string;
  bgColor?: string;
  nodeColor?: NodeValue;
  nodeStrokeColor?: NodeValue;
  nodeClassName?: NodeValue;
  nodeStrokeWidth?: number;
  /** Default 5. */
  nodeBorderRadius?: number;
  /** Draws each node in place of the default rectangle (React Flow's `nodeComponent`), in world coordinates. */
  nodeComponent?: (props: MiniMapNodeProps) => JSX.Element;
  maskColor?: string;
  maskStrokeColor?: string;
  maskStrokeWidth?: number;
  /** Padding around the content, in minimap pixels. Default 5. */
  offsetScale?: number;
  /** Drag on the minimap to move the view. Default false. */
  pannable?: boolean;
  /** Wheel on the minimap to zoom around the canvas centre. Default false. */
  zoomable?: boolean;
  inversePan?: boolean;
  /** Default 1. */
  zoomStep?: number;
  onClick?: (event: MouseEvent, position: Point) => void;
  onNodeClick?: (event: MouseEvent, node: FlowNode) => void;
  ariaLabel?: string;
  /**
   * Draw the edges: a straight line from each edge's source handle to its target handle, with a dot
   * at each end (ComfyUI's minimap links). Nodes with a negative `zIndex` (behind the edges on the
   * canvas, as groups) are drawn under them, the rest over them. Default false (React Flow's
   * minimap draws no edges).
   */
  showEdges?: boolean;
  /** The edges' colour. Default `--naviiflow-minimap-edge` (a light grey). */
  edgeColor?: string;
  /** The edges' width, in minimap pixels. Default 1. */
  edgeStrokeWidth?: number;
}

const pick = (v: NodeValue | undefined, node: FlowNode) => (typeof v === 'function' ? v(node) : v);

function px(v: unknown, fallback: number): number {
  if (typeof v === 'number') return v;
  if (typeof v === 'string' && /^\d+(\.\d+)?(px)?$/.test(v.trim())) return parseFloat(v);
  return fallback;
}

const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform ?? '');

/**
 * An overview of the whole graph with the visible area outlined (React Flow's
 * `<MiniMap>`). Render it as a child of `<FlowCanvas>`.
 */
export function MiniMap(props: MiniMapProps) {
  const flow = useFlowInternals();
  const CustomNode = dynamicComponent(() => props.nodeComponent);
  let svgEl: SVGSVGElement | undefined;
  let stopPan: (() => void) | undefined;
  onCleanup(() => stopPan?.());

  const size = () => ({ width: px(props.style?.width, 200), height: px(props.style?.height, 150) });
  const visible = () => viewportRect(flow.store.viewport(), flow.canvasSize());
  const nodeBounds = createMemo(() => boundsOf(flow.geometry.absoluteNodes().map(nodeRect)));
  const view = createMemo(() => {
    const nb = nodeBounds();
    const bounds = boundsOf(nb ? [nb, visible()] : [visible()])!;
    return minimapView(bounds, size(), props.offsetScale ?? 5);
  });

  /** Client point -> world point, through the viewBox (centred, aspect kept). */
  const toWorld = (clientX: number, clientY: number): Point => {
    const rect = svgEl!.getBoundingClientRect();
    const v = view();
    const s = minimapPixelScale(v, size());
    return {
      x: v.x + (v.width - s * size().width) / 2 + (clientX - rect.left) * s,
      y: v.y + (v.height - s * size().height) / 2 + (clientY - rect.top) * s,
    };
  };

  let dragged = false;

  const handlePointerDown = (e: PointerEvent) => {
    dragged = false;
    if (!props.pannable || e.button !== 0) return;
    e.preventDefault();
    const start = { x: e.clientX, y: e.clientY };
    const startVp = flow.store.viewport();
    // Fix the scale for the whole drag: the viewBox changes as the view moves.
    const scale = minimapPixelScale(view(), size());
    const sign = props.inversePan ? -1 : 1;
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - start.x) * scale * sign;
      const dy = (ev.clientY - start.y) * scale * sign;
      if (dx !== 0 || dy !== 0) dragged = true;
      // The outlined area follows the pointer: the view moves the same world distance.
      flow.setViewport({ ...startVp, x: startVp.x - dx * startVp.zoom, y: startVp.y - dy * startVp.zoom });
      // Each step is a move by the person; the end comes after a quiet spell, as with the wheel.
      if (dragged) flow.scheduleMoveEnd(ev);
    };
    const end = () => {
      stopPan?.();
    };
    stopPan = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      stopPan = undefined;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  };

  const handleWheel = (e: WheelEvent) => {
    if (!props.zoomable) return;
    e.preventDefault();
    const c = flow.canvasSize();
    const factor = minimapWheelFactor(e, props.zoomStep ?? 1, isMac());
    const [min, max] = flow.zoomLimits();
    flow.setViewport((vp) => zoomAtPoint(vp, { x: c.width / 2, y: c.height / 2 }, { left: 0, top: 0 } as DOMRect, factor, min, max));
    flow.scheduleMoveEnd(e);
  };

  const handleClick = (e: MouseEvent) => {
    if (dragged || !props.onClick || !svgEl) return;
    props.onClick(e, toWorld(e.clientX, e.clientY));
  };

  /** A node's rectangle (or the custom one), as React Flow's minimap draws it. */
  const nodeView = (id: string) => (
    <Show
      when={(() => {
        const n = flow.store.getNode(id);
        return n && !n.hidden ? n : undefined;
      })()}
    >
      {(node) => {
        const r = () => nodeRect(flow.geometry.absoluteNode(id) ?? node());
        const color = () => (props.nodeColor ? pick(props.nodeColor, node()) : undefined);
        const strokeColor = () => (props.nodeStrokeColor ? pick(props.nodeStrokeColor, node()) : undefined);
        const click = (e: MouseEvent) => {
          if (!dragged) props.onNodeClick?.(e, structuredClone(snapshot(node())));
        };
        return (
          <Show
            when={props.nodeComponent}
            fallback={
              <rect
                class={`naviiflow-minimap-node ${flow.store.isNodeSelected(id) ? 'selected' : ''} ${pick(props.nodeClassName, node()) ?? ''}`}
                data-node-id={id}
                x={r().x}
                y={r().y}
                width={r().width}
                height={r().height}
                rx={props.nodeBorderRadius ?? 5}
                ry={props.nodeBorderRadius ?? 5}
                style={{
                  ...(props.nodeColor ? { fill: pick(props.nodeColor, node()) } : {}),
                  ...(props.nodeStrokeColor ? { stroke: pick(props.nodeStrokeColor, node()) } : {}),
                  ...(props.nodeStrokeWidth !== undefined ? { 'stroke-width': String(props.nodeStrokeWidth) } : {}),
                }}
                onClick={click}
              />
            }
          >
            <CustomNode
              id={id}
              x={r().x}
              y={r().y}
              width={r().width}
              height={r().height}
              borderRadius={props.nodeBorderRadius ?? 5}
              className={pick(props.nodeClassName, node()) ?? ''}
              color={color()}
              strokeColor={strokeColor()}
              strokeWidth={props.nodeStrokeWidth}
              selected={flow.store.isNodeSelected(id)}
              onClick={click}
            />
          </Show>
        );
      }}
    </Show>
  );

  /** Behind the edges (only when they are drawn): nodes with a negative zIndex, in their order. */
  const behind = (id: string) => (flow.store.getNode(id)?.zIndex ?? 0) < 0;
  const below = createMemo(() => (props.showEdges ? flow.store.nodeIds().filter(behind) : []));
  const above = createMemo(() => (props.showEdges ? flow.store.nodeIds().filter((id) => !behind(id)) : flow.store.nodeIds()));

  /** An edge as a straight line between its handles, a dot at each end; nothing for one not drawn on the canvas. */
  const edgeView = (edge: FlowEdge) => {
    const ends = createMemo(() => {
      if (edge.hidden) return null;
      const source = flow.geometry.absoluteNode(edge.source);
      const target = flow.geometry.absoluteNode(edge.target);
      if (!source || !target || source.hidden || target.hidden) return null;
      return {
        a: getEdgeEnd(source, flow.store.getHandleBounds(source.id), edge.sourceHandle, 'source', 'right').point,
        b: getEdgeEnd(target, flow.store.getHandleBounds(target.id), edge.targetHandle, 'target', 'left').point,
      };
    });
    // Minimap pixels to world units, as the mask's stroke.
    const width = () => (props.edgeStrokeWidth ?? 1) * view().viewScale;
    return (
      <Show when={ends()}>
        {(e) => (
          <g
            class="naviiflow-minimap-edge"
            data-edge-id={edge.id}
            pointer-events="none"
            style={props.edgeColor ? { stroke: props.edgeColor, fill: props.edgeColor } : {}}
          >
            <line x1={e().a.x} y1={e().a.y} x2={e().b.x} y2={e().b.y} stroke-width={width()} />
            <circle cx={e().a.x} cy={e().a.y} r={width() * 1.5} stroke="none" />
            <circle cx={e().b.x} cy={e().b.y} r={width() * 1.5} stroke="none" />
          </g>
        )}
      </Show>
    );
  };

  return (
    <Panel position={props.position ?? 'bottom-right'} class={`naviiflow-minimap ${props.class ?? ''}`} style={props.style}>
      <svg
        ref={svgEl}
        class="naviiflow-minimap-svg"
        width={size().width}
        height={size().height}
        viewBox={`${view().x} ${view().y} ${view().width} ${view().height}`}
        role="img"
        aria-label={props.ariaLabel ?? flow.ariaLabel('minimap.ariaLabel')}
        style={{ ...(props.bgColor ? { background: props.bgColor } : {}), display: 'block' }}
        onPointerDown={handlePointerDown}
        onWheel={handleWheel}
        onClick={handleClick}
      >
        {/* With the edges, what is behind them on the canvas (a negative zIndex, as groups) first. */}
        <For each={below()}>{(id) => nodeView(id)}</For>
        <Show when={props.showEdges}>
          <For each={flow.store.edges}>{(edge) => edgeView(edge)}</For>
        </Show>
        <For each={above()}>{(id) => nodeView(id)}</For>
        <path
          class="naviiflow-minimap-mask"
          d={minimapMaskPath(view(), visible())}
          fill-rule="evenodd"
          pointer-events="none"
          style={{
            ...(props.maskColor ? { fill: props.maskColor } : {}),
            ...(props.maskStrokeColor ? { stroke: props.maskStrokeColor } : {}),
            ...(props.maskStrokeWidth !== undefined ? { 'stroke-width': String(props.maskStrokeWidth * view().viewScale) } : {}),
          }}
        />
        {/* The visible area itself, over everything: unpainted unless styled (ComfyUI draws it as
            a white frame); its stroke in screen pixels, whatever the minimap's scale. */}
        <rect
          class="naviiflow-minimap-viewport"
          x={visible().x}
          y={visible().y}
          width={visible().width}
          height={visible().height}
          vector-effect="non-scaling-stroke"
          pointer-events="none"
        />
      </svg>
    </Panel>
  );
}
