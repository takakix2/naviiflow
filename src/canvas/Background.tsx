/** @jsxImportSource @solidjs/web */
// The canvas background pattern. Adapted from React Flow's <Background>
// (@xyflow/react), MIT License, Copyright (c) 2019-2025 webkid GmbH
// (licenses/xyflow-LICENSE).

import { Show } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { useFlowInternals } from './context';

export const BackgroundVariant = { Lines: 'lines', Dots: 'dots', Cross: 'cross' } as const;
export type BackgroundVariant = (typeof BackgroundVariant)[keyof typeof BackgroundVariant];

const DEFAULT_SIZE: Record<BackgroundVariant, number> = { dots: 1, lines: 1, cross: 6 };

export interface BackgroundProps {
  /** Needed only when one canvas has several backgrounds. */
  id?: string;
  /** Default 'dots'. */
  variant?: BackgroundVariant;
  /** Distance between dots / lines, in world units. Default 20. */
  gap?: number | [number, number];
  /** Dot diameter / cross size, in world units. Defaults 1 (dots, lines) and 6 (cross). */
  size?: number;
  /** Default 1. */
  lineWidth?: number;
  offset?: number | [number, number];
  color?: string;
  bgColor?: string;
  class?: string;
  patternClass?: string;
  style?: JSX.CSSProperties;
}

let backgroundSeq = 0;

/** Dots, lines or crosses under the graph that pan and zoom with it. Render it as a child of `<FlowCanvas>`. */
export function Background(props: BackgroundProps) {
  const flow = useFlowInternals();
  const seq = ++backgroundSeq;
  const patternId = () => `naviiflow-pattern-${seq}${props.id ?? ''}`;

  const variant = () => props.variant ?? 'dots';
  const zoom = () => flow.store.viewport().zoom;
  const gap = (): [number, number] => {
    const g = props.gap ?? 20;
    return Array.isArray(g) ? g : [g, g];
  };
  const scaledGap = (): [number, number] => [gap()[0] * zoom() || 1, gap()[1] * zoom() || 1];
  const scaledSize = () => (props.size ?? DEFAULT_SIZE[variant()]) * zoom();
  const patternDimensions = (): [number, number] => (variant() === 'cross' ? [scaledSize(), scaledSize()] : scaledGap());
  const scaledOffset = (): [number, number] => {
    const o = props.offset ?? 0;
    const [ox, oy] = Array.isArray(o) ? o : [o, o];
    return [ox * zoom() + patternDimensions()[0] / 2, oy * zoom() + patternDimensions()[1] / 2];
  };

  return (
    <svg
      class={`naviiflow-background ${props.class ?? ''}`}
      style={{
        ...props.style,
        ...(props.bgColor ? { '--naviiflow-background-color': props.bgColor } : {}),
        ...(props.color ? { '--naviiflow-background-pattern-color': props.color } : {}),
      }}
    >
      <pattern
        id={patternId()}
        x={flow.store.viewport().x % scaledGap()[0]}
        y={flow.store.viewport().y % scaledGap()[1]}
        width={scaledGap()[0]}
        height={scaledGap()[1]}
        patternUnits="userSpaceOnUse"
        patternTransform={`translate(-${scaledOffset()[0]},-${scaledOffset()[1]})`}
      >
        <Show
          when={variant() === 'dots'}
          fallback={
            <path
              class={`naviiflow-background-pattern ${variant()} ${props.patternClass ?? ''}`}
              stroke-width={props.lineWidth ?? 1}
              d={`M${patternDimensions()[0] / 2} 0 V${patternDimensions()[1]} M0 ${patternDimensions()[1] / 2} H${patternDimensions()[0]}`}
            />
          }
        >
          <circle
            class={`naviiflow-background-pattern dots ${props.patternClass ?? ''}`}
            cx={scaledSize() / 2}
            cy={scaledSize() / 2}
            r={scaledSize() / 2}
          />
        </Show>
      </pattern>
      <rect x="0" y="0" width="100%" height="100%" fill={`url(#${patternId()})`} />
    </svg>
  );
}
