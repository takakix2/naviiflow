/** @jsxImportSource @solidjs/web */
import { ParentProps, Show } from 'solid-js';
import { Portal } from '@solidjs/web';
import { useFlowInternals } from './context';

/**
 * Renders HTML over the edges, in world coordinates (React Flow's
 * `<EdgeLabelRenderer>`): position children absolutely at the edge's
 * labelX / labelY. The layer ignores the pointer; give interactive children
 * `pointer-events: all`. Presses inside it do not pan or clear the selection.
 */
export function EdgeLabelRenderer(props: ParentProps) {
  const flow = useFlowInternals();
  return <Show when={flow.edgeLabelLayer()}>{(layer) => <Portal mount={layer()}>{props.children}</Portal>}</Show>;
}
