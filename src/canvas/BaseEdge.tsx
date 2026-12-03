/** @jsxImportSource @solidjs/web */
import { createEffect, createMemo, createSignal, Show } from 'solid-js';
import { useFlowInternals } from './context';
import { useMarkerUrl } from './markers';
import { cssFromReactStyle } from './style';
import { EdgeMarker } from './types';

export interface BaseEdgeProps {
  path: string;
  labelX?: number;
  labelY?: number;
  label?: string;
  markerStart?: EdgeMarker | string;
  markerEnd?: EdgeMarker | string;
  /** React-style object, as saved with the edge (`{ stroke, strokeWidth, strokeDasharray }`). */
  style?: Record<string, unknown>;
  /** Width of the invisible line that catches clicks. Default 20 (React Flow's). */
  interactionWidth?: number;
  class?: string;
}

/**
 * Draws one edge: the visible path, a wide invisible path for clicking, its
 * arrowheads and an optional text label (React Flow's `<BaseEdge>`).
 */
export function BaseEdge(props: BaseEdgeProps) {
  const flow = useFlowInternals();
  const startUrl = useMarkerUrl(flow.markers, () => props.markerStart);
  const endUrl = useMarkerUrl(flow.markers, () => props.markerEnd);
  const css = createMemo(() => cssFromReactStyle(props.style));

  // When an arrowhead changes, the visible path is created anew. WebKit has
  // been seen to keep painting the old marker on an existing path even when
  // its url changes.
  const markerKey = () => `${startUrl() ?? ''}|${endUrl() ?? ''}`;

  // A background behind the label, sized to the text (as React Flow's EdgeText),
  // so the line does not show between the letters.
  let textEl: SVGTextElement | undefined;
  const [labelSize, setLabelSize] = createSignal<{ width: number; height: number } | null>(null);
  createEffect(
    () => props.label,
    () => {
      if (!textEl || typeof textEl.getBBox !== 'function') return;
      const b = textEl.getBBox();
      setLabelSize({ width: b.width, height: b.height });
    },
  );
  const LABEL_PAD = { x: 4, y: 2 };

  const hasLabel = () => props.label !== undefined && props.label !== '' && Number.isFinite(props.labelX) && Number.isFinite(props.labelY);

  return (
    <>
      <Show when={markerKey()} keyed>
        {(_key: string) => (
          <path
            class={`naviiflow-edge-path ${props.class ?? ''}`}
            d={props.path}
            fill="none"
            style={css()}
            marker-start={startUrl()}
            marker-end={endUrl()}
          />
        )}
      </Show>
      <Show when={(props.interactionWidth ?? 20) > 0}>
        <path class="naviiflow-edge-hit" d={props.path} fill="none" style={{ 'stroke-width': `${props.interactionWidth ?? 20}px` }} />
      </Show>
      <Show when={hasLabel()}>
        <Show when={labelSize()}>
          {(size) => (
            <rect
              class="naviiflow-edge-label-bg"
              x={props.labelX! - size().width / 2 - LABEL_PAD.x}
              y={props.labelY! - size().height / 2 - LABEL_PAD.y}
              width={size().width + LABEL_PAD.x * 2}
              height={size().height + LABEL_PAD.y * 2}
              rx="3"
            />
          )}
        </Show>
        <text ref={textEl} class="naviiflow-edge-label" x={props.labelX} y={props.labelY} text-anchor="middle" dominant-baseline="central">
          {props.label}
        </text>
      </Show>
    </>
  );
}
