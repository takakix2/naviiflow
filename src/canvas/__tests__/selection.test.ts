import { describe, expect, it } from 'vitest';
import { edgesBetween, nodesInRect, rectFromPoints } from '../selection';
import { FlowEdge, FlowNode } from '../types';

const node = (id: string, x: number, y: number, w = 100, h = 50): FlowNode => ({
  id,
  position: { x, y },
  width: w,
  height: h,
  data: {},
});

describe('rectFromPoints', () => {
  it('normalises a box dragged in any direction', () => {
    expect(rectFromPoints({ x: 50, y: 40 }, { x: 10, y: 0 })).toEqual({ x: 10, y: 0, width: 40, height: 40 });
  });
});

describe('nodesInRect', () => {
  // a: 0..100 x 0..50, b: 200..300 x 0..50
  const nodes = [node('a', 0, 0), node('b', 200, 0)];

  it("'full' needs the whole node inside", () => {
    expect(nodesInRect(nodes, { x: -10, y: -10, width: 120, height: 70 }, 'full')).toEqual(['a']);
    expect(nodesInRect(nodes, { x: 10, y: -10, width: 300, height: 70 }, 'full')).toEqual(['b']);
  });

  it("'partial' takes any node the box touches, including a shared edge", () => {
    expect(nodesInRect(nodes, { x: 90, y: 40, width: 120, height: 5 }, 'partial')).toEqual(['a', 'b']);
    expect(nodesInRect(nodes, { x: 100, y: 0, width: 50, height: 10 }, 'partial')).toEqual(['a']);
    expect(nodesInRect(nodes, { x: 101, y: 0, width: 50, height: 10 }, 'partial')).toEqual([]);
  });

  it('a node of its own mode: a group taken only when wholly inside, as ComfyUI', () => {
    const group: FlowNode = { ...node('g', -20, -20, 400, 120), type: 'group' };
    const modeOf = (n: FlowNode) => (n.type === 'group' ? ('full' as const) : undefined);
    // Touches a, b and the group: the group is left out.
    expect(nodesInRect([group, ...nodes], { x: 90, y: 40, width: 120, height: 5 }, 'partial', modeOf)).toEqual(['a', 'b']);
    // Around the whole group: it too.
    expect(nodesInRect([group, ...nodes], { x: -30, y: -30, width: 420, height: 140 }, 'partial', modeOf)).toEqual(['g', 'a', 'b']);
  });

  it('uses the measured size first and treats an unmeasured, unsized node as a point', () => {
    const measured: FlowNode = { ...node('m', 0, 0, 10, 10), measured: { width: 400, height: 10 } };
    expect(nodesInRect([measured], { x: 300, y: 0, width: 10, height: 10 }, 'partial')).toEqual(['m']);
    const point: FlowNode = { id: 'p', position: { x: 5, y: 5 }, data: {} };
    expect(nodesInRect([point], { x: 0, y: 0, width: 10, height: 10 }, 'full')).toEqual(['p']);
    expect(nodesInRect([point], { x: 6, y: 0, width: 10, height: 10 }, 'partial')).toEqual([]);
  });
});

describe('edgesBetween', () => {
  it('takes edges whose two ends are both selected', () => {
    const edges: FlowEdge[] = [
      { id: 'ab', source: 'a', target: 'b' },
      { id: 'bc', source: 'b', target: 'c' },
      { id: 'aa', source: 'a', target: 'a' },
    ];
    expect(edgesBetween(edges, new Set(['a', 'b']))).toEqual(['ab', 'aa']);
  });
});
