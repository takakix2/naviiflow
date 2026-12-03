/** @jsxImportSource @solidjs/web */
import { createMemo, onCleanup, onSettled } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { useFlowInternals, useNodeId } from './context';
import { ActiveHandle, HandleType, Position } from './types';

export interface HandleProps {
  type: HandleType;
  position: Position;
  /** Needed when a node has more than one handle of the same type. */
  id?: string;
  /** false: cannot start or receive a connection; existing edges stay attached. */
  isConnectable?: boolean;
  /** false: a connection cannot start here (it can still end here). Default true (React Flow's). */
  isConnectableStart?: boolean;
  /** false: a connection cannot end here (it can still start here). Default true (React Flow's). */
  isConnectableEnd?: boolean;
  class?: string;
  style?: JSX.CSSProperties;
  title?: string;
}

/**
 * A connection point, placed by CSS: the middle of its side by default, moved
 * with `style` / `class`. The canvas measures where it ended up and attaches
 * edges there (React Flow's `<Handle>`).
 */
export function Handle(props: HandleProps) {
  const flow = useFlowInternals();
  const nodeId = useNodeId();

  const self = (): ActiveHandle => ({
    nodeId,
    handleId: props.id ?? null,
    type: props.type,
    position: props.position,
  });

  const connectable = () => props.isConnectable !== false && flow.canConnect(nodeId);

  const canStart = () => connectable() && props.isConnectableStart !== false;
  const canEnd = () => connectable() && props.isConnectableEnd !== false;
  const status = createMemo(() => (canEnd() ? flow.handleStatus(self()) : 'idle'));
  const clickStart = () => {
    const f = flow.clickConnectFrom();
    return !!f && f.nodeId === nodeId && f.handleId === (props.id ?? null) && f.type === props.type;
  };
  /** The handle a release would connect to (within connectionRadius of the pointer). */
  const isClosest = () => {
    const c = flow.closestHandle();
    return !!c && c.nodeId === nodeId && c.handleId === (props.id ?? null) && c.type === props.type;
  };

  onSettled(() => {
    flow.scheduleMeasure(nodeId);
  });
  onCleanup(() => flow.scheduleMeasure(nodeId));

  const handlePointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    // Keep the node from starting a drag even when this handle is inert.
    e.stopPropagation();
    // No setPointerCapture: it would keep pointerup from reaching the drop target.
    // An edge already in this (input) handle may be picked up, even where no line can start.
    if (connectable() && flow.pickUpEdge(self(), e)) return;
    if (!canStart()) return;
    flow.startConnect(self(), e);
  };

  const handlePointerUp = (e: PointerEvent) => {
    // Consume the event only when a connection was made; otherwise let the
    // window-level pointerup cancel the drag.
    if (status() === 'valid' && flow.drop(self())) e.stopPropagation();
  };

  const handleClick = (e: MouseEvent) => {
    if (!connectable()) return;
    flow.clickConnect(self(), e, canStart(), canEnd());
  };

  return (
    <div
      class={`naviiflow-handle naviiflow-handle-${props.type} naviiflow-handle-${props.position} naviiflow-handle-status-${status()} ${connectable() ? '' : 'naviiflow-handle-not-connectable'} ${isClosest() ? 'naviiflow-handle-closest' : ''} ${clickStart() ? 'naviiflow-handle-click-connecting' : ''} ${props.class ?? ''}`}
      data-handle-id={props.id}
      data-handle-type={props.type}
      data-handle-position={props.position}
      data-handle-connectable={canEnd() ? undefined : 'false'}
      title={props.title}
      style={props.style}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onClick={handleClick}
    />
  );
}
