/** @jsxImportSource @solidjs/web */
import { createMemo, ParentProps, Show, useContext } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { Portal } from '@solidjs/web';
import { NodeIdContext, useFlowInternals } from './context';
import { nodeRect } from './selection';
import { boundsOf, getNodeToolbarTransform, ToolbarAlign } from './toolbar';
import { FlowNode, Position } from './types';

export interface NodeToolbarProps {
  /** The node(s) to sit next to. Defaults to the node it is rendered in. */
  nodeId?: string | string[];
  /** Default: shown while this node is the only one selected (React Flow's rule). */
  isVisible?: boolean;
  position?: Position;
  /** Screen pixels between the node and the toolbar. Default 10. */
  offset?: number;
  align?: ToolbarAlign;
  class?: string;
  style?: JSX.CSSProperties;
}

/**
 * A toolbar beside a node, drawn in screen space so it keeps its size at any
 * zoom (React Flow's `<NodeToolbar>`). Presses inside it do not pan or clear
 * the selection.
 */
export function NodeToolbar(props: ParentProps<NodeToolbarProps>) {
  const flow = useFlowInternals();
  const contextNodeId = useContext(NodeIdContext);

  const ids = () => {
    const id = props.nodeId ?? contextNodeId;
    return id == null ? [] : Array.isArray(id) ? id : [id];
  };

  const nodes = createMemo(() =>
    ids()
      .map((id) => flow.geometry.absoluteNode(id))
      .filter((n): n is FlowNode => !!n),
  );

  const visible = () => {
    if (props.isVisible !== undefined) return props.isVisible;
    const list = ids();
    return list.length === 1 && flow.store.isNodeSelected(list[0]) && flow.store.selectedNodeIds().length === 1;
  };

  const transform = () => {
    const rect = boundsOf(nodes().map(nodeRect));
    if (!rect) return undefined;
    return getNodeToolbarTransform(rect, flow.store.viewport(), props.position ?? 'top', props.offset ?? 10, props.align ?? 'center');
  };

  return (
    <Show when={visible() && nodes().length > 0 && flow.nodeToolbarLayer()}>
      {(layer) => (
        <Portal mount={layer()}>
          <div
            class={`naviiflow-node-toolbar ${props.class ?? ''}`}
            data-toolbar-for={ids().join(' ')}
            style={{ ...props.style, transform: transform() }}
          >
            {props.children}
          </div>
        </Portal>
      )}
    </Show>
  );
}
