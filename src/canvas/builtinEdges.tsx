/** @jsxImportSource @solidjs/web */
import { createMemo } from 'solid-js';
import { BaseEdge } from './BaseEdge';
import { getBezierPath, getSimpleBezierPath, getSmoothStepPath, getStraightPath, PathParams, PathResult } from './paths';
import { EdgeComponent, EdgeProps, EdgeTypes } from './types';

function edgeFrom(compute: (p: PathParams) => PathResult): EdgeComponent {
  return (props: EdgeProps) => {
    const result = createMemo(() =>
      compute({
        sourceX: props.sourceX,
        sourceY: props.sourceY,
        sourcePosition: props.sourcePosition,
        targetX: props.targetX,
        targetY: props.targetY,
        targetPosition: props.targetPosition,
      }),
    );
    return (
      <BaseEdge
        path={result()[0]}
        labelX={result()[1]}
        labelY={result()[2]}
        label={props.label}
        style={props.style}
        markerStart={props.markerStart}
        markerEnd={props.markerEnd}
        interactionWidth={props.interactionWidth}
      />
    );
  };
}

export const BezierEdge = edgeFrom(getBezierPath);
export const SimpleBezierEdge = edgeFrom(getSimpleBezierPath);
export const StraightEdge = edgeFrom(getStraightPath);
export const SmoothStepEdge = edgeFrom((p) => getSmoothStepPath(p));
export const StepEdge = edgeFrom((p) => getSmoothStepPath({ ...p, borderRadius: 0 }));

/** The edge types React Flow ships, under the same names. `default` is the bezier. */
export const BUILTIN_EDGE_TYPES: EdgeTypes = {
  default: BezierEdge,
  simplebezier: SimpleBezierEdge,
  straight: StraightEdge,
  step: StepEdge,
  smoothstep: SmoothStepEdge,
};
