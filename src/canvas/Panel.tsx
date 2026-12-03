/** @jsxImportSource @solidjs/web */
import { ParentProps } from 'solid-js';
import type { JSX } from '@solidjs/web';

export type PanelPosition =
  'top-left' | 'top-center' | 'top-right' | 'bottom-left' | 'bottom-center' | 'bottom-right' | 'center-left' | 'center-right';

export interface PanelProps {
  /** Default 'top-left' (React Flow's default). */
  position?: PanelPosition;
  class?: string;
  style?: JSX.CSSProperties;
  role?: JSX.HTMLAttributes<HTMLElement>['role'];
  'aria-label'?: string;
}

/**
 * A box pinned to a corner or side of the canvas (React Flow's `<Panel>`).
 * Render it as a child of `<FlowCanvas>`. Presses and the wheel inside it do
 * not pan, zoom or change the selection.
 */
export function Panel(props: ParentProps<PanelProps>) {
  return (
    <div
      class={`naviiflow-panel naviiflow-panel-${props.position ?? 'top-left'} ${props.class ?? ''}`}
      style={props.style}
      role={props.role}
      aria-label={props['aria-label']}
    >
      {props.children}
    </div>
  );
}
