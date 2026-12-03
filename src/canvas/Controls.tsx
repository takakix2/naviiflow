/** @jsxImportSource @solidjs/web */
import { ParentProps, Show } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { useFlowInternals } from './context';
import { FitViewOptions } from './instance';
import { Panel, PanelPosition } from './Panel';

export interface ControlsProps {
  /** Zoom in / out buttons. Default true. */
  showZoom?: boolean;
  /** Fit-the-view button. Default true. */
  showFitView?: boolean;
  /** Lock button (dragging, connecting and selecting on / off). Default true. */
  showInteractive?: boolean;
  fitViewOptions?: FitViewOptions;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onFitView?: () => void;
  onInteractiveChange?: (interactive: boolean) => void;
  /** Default 'bottom-left' (React Flow's). */
  position?: PanelPosition;
  /** Default 'vertical'. */
  orientation?: 'vertical' | 'horizontal';
  class?: string;
  style?: JSX.CSSProperties;
}

/** A button in `<Controls>` (React Flow's `<ControlButton>`): put your own after the built-in ones. */
export function ControlButton(props: ParentProps<JSX.ButtonHTMLAttributes<HTMLButtonElement>>) {
  return (
    <button type="button" {...props} class={`naviiflow-controls-button ${props.class ?? ''}`}>
      {props.children}
    </button>
  );
}

const Icon = (props: { d: string }) => (
  <svg
    viewBox="0 0 24 24"
    width="14"
    height="14"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d={props.d} />
  </svg>
);

/**
 * Zoom in / out, fit the view and lock buttons in a corner of the canvas (React Flow's
 * `<Controls>`). Render it as a child of `<FlowCanvas>`; children are added after the buttons.
 */
export function Controls(props: ParentProps<ControlsProps>) {
  const flow = useFlowInternals();
  const zoom = () => flow.store.viewport().zoom;
  return (
    <Panel
      position={props.position ?? 'bottom-left'}
      class={`naviiflow-controls naviiflow-controls-${props.orientation ?? 'vertical'} ${props.class ?? ''}`}
      style={props.style}
      role="toolbar"
      aria-label={flow.ariaLabel('controls.ariaLabel')}
    >
      <Show when={props.showZoom ?? true}>
        <ControlButton
          class="naviiflow-controls-zoomin"
          title={flow.ariaLabel('controls.zoomIn.ariaLabel')}
          aria-label={flow.ariaLabel('controls.zoomIn.ariaLabel')}
          disabled={zoom() >= flow.zoomLimits()[1]}
          onClick={() => {
            void flow.instance.zoomIn();
            props.onZoomIn?.();
          }}
        >
          <Icon d="M12 5v14M5 12h14" />
        </ControlButton>
        <ControlButton
          class="naviiflow-controls-zoomout"
          title={flow.ariaLabel('controls.zoomOut.ariaLabel')}
          aria-label={flow.ariaLabel('controls.zoomOut.ariaLabel')}
          disabled={zoom() <= flow.zoomLimits()[0]}
          onClick={() => {
            void flow.instance.zoomOut();
            props.onZoomOut?.();
          }}
        >
          <Icon d="M5 12h14" />
        </ControlButton>
      </Show>
      <Show when={props.showFitView ?? true}>
        <ControlButton
          class="naviiflow-controls-fitview"
          title={flow.ariaLabel('controls.fitView.ariaLabel')}
          aria-label={flow.ariaLabel('controls.fitView.ariaLabel')}
          onClick={() => {
            void flow.instance.fitView(props.fitViewOptions);
            props.onFitView?.();
          }}
        >
          <Icon d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
        </ControlButton>
      </Show>
      <Show when={props.showInteractive ?? true}>
        <ControlButton
          class="naviiflow-controls-interactive"
          title={flow.ariaLabel('controls.interactive.ariaLabel')}
          aria-label={flow.ariaLabel('controls.interactive.ariaLabel')}
          aria-pressed={flow.interactive() ? 'false' : 'true'}
          onClick={() => {
            const next = !flow.interactive();
            flow.setInteractive(next);
            props.onInteractiveChange?.(next);
          }}
        >
          <Show when={flow.interactive()} fallback={<Icon d="M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3" />}>
            <Icon d="M6 11h12v9H6zM8 11V8a4 4 0 0 1 7.5-2" />
          </Show>
        </ControlButton>
      </Show>
      {props.children}
    </Panel>
  );
}
