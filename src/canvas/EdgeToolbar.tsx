/** @jsxImportSource @solidjs/web */
import { ParentProps, Show } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { Portal } from '@solidjs/web';
import { useFlowInternals } from './context';

export interface EdgeToolbarProps {
  /** The edge it belongs to (its selection shows it by default). */
  edgeId: string;
  /** Where it sits, in flow coordinates (typically the label point from a path function). */
  x: number;
  y: number;
  /** Default: shown while the edge is selected (React Flow's rule). */
  isVisible?: boolean;
  /** Which side of the toolbar sits on (x, y). Default center, center. */
  alignX?: 'left' | 'center' | 'right';
  alignY?: 'top' | 'center' | 'bottom';
  class?: string;
  style?: JSX.CSSProperties;
}

const SHIFT = { left: 0, top: 0, center: -50, right: -100, bottom: -100 } as const;

/**
 * A toolbar at a point on an edge, drawn in screen space so it keeps its size at any zoom (React
 * Flow's `<EdgeToolbar>`). Render it from an edge component. Presses inside it do not pan or
 * clear the selection.
 */
export function EdgeToolbar(props: ParentProps<EdgeToolbarProps>) {
  const flow = useFlowInternals();
  const visible = () => props.isVisible ?? flow.store.isEdgeSelected(props.edgeId);
  const transform = () => {
    const vp = flow.store.viewport();
    const x = props.x * vp.zoom + vp.x;
    const y = props.y * vp.zoom + vp.y;
    return `translate(${x}px, ${y}px) translate(${SHIFT[props.alignX ?? 'center']}%, ${SHIFT[props.alignY ?? 'center']}%)`;
  };
  return (
    <Show when={visible() && flow.nodeToolbarLayer()}>
      {(layer) => (
        <Portal mount={layer()}>
          <div
            class={`naviiflow-edge-toolbar ${props.class ?? ''}`}
            data-toolbar-for-edge={props.edgeId}
            style={{ ...props.style, transform: transform() }}
          >
            {props.children}
          </div>
        </Portal>
      )}
    </Show>
  );
}
