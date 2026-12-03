/** @jsxImportSource @solidjs/web */
import { ParentProps, Show } from 'solid-js';
import { Portal } from '@solidjs/web';
import { useFlowInternals } from './context';

/**
 * Renders its children inside the view, in world coordinates, above the nodes (React Flow's
 * `<ViewportPortal>`): they pan and zoom with the canvas. Position them absolutely with
 * `transform: translate(x, y)`. The layer ignores the pointer; give interactive children
 * `pointer-events: all`.
 */
export function ViewportPortal(props: ParentProps) {
  const flow = useFlowInternals();
  return <Show when={flow.viewportPortalLayer()}>{(layer) => <Portal mount={layer()}>{props.children}</Portal>}</Show>;
}
