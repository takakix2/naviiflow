/** @jsxImportSource @solidjs/web */
import { Handle } from './Handle';
import { NodeProps } from './types';

/**
 * Used for `type: 'default'` and for any type missing from `nodeTypes`
 * (React Flow does the same): shows `data.label`, takes edges in at the top
 * and sends them out at the bottom.
 */
export function DefaultNode(props: NodeProps) {
  return (
    <div class={`naviiflow-default-node ${props.selected ? 'naviiflow-default-node-selected' : ''}`}>
      <Handle type="target" position="top" />
      <div class="naviiflow-default-node-label">{String(props.data.label ?? props.id)}</div>
      <Handle type="source" position="bottom" />
    </div>
  );
}

/**
 * Used for `type: 'group'` (React Flow's): a plain box to hold child nodes (`parentId`), with no
 * handles. Give it a size (`width` / `height` or `style`).
 */
export function GroupNode(props: NodeProps) {
  return <div class={`naviiflow-group-node ${props.selected ? 'naviiflow-group-node-selected' : ''}`} />;
}
