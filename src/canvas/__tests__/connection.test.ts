import { describe, expect, it } from 'vitest';
import { edgeIdFor, resolveConnection, reconnectEdge } from '../connection';
import { ActiveHandle, HandleType } from '../types';

const h = (nodeId: string, handleId: string, type: HandleType): ActiveHandle => ({
  nodeId,
  handleId,
  type,
  position: type === 'source' ? 'right' : 'left',
});

describe('resolveConnection', () => {
  it('strict: orients source to target whichever end the drag started from', () => {
    const expected = { source: 'a', sourceHandle: 'out', target: 'b', targetHandle: 'in' };
    expect(resolveConnection(h('a', 'out', 'source'), h('b', 'in', 'target'), 'strict')).toEqual(expected);
    expect(resolveConnection(h('b', 'in', 'target'), h('a', 'out', 'source'), 'strict')).toEqual(expected);
  });

  it('strict: refuses two handles of the same type', () => {
    expect(resolveConnection(h('a', 'out', 'source'), h('b', 'out', 'source'), 'strict')).toBeNull();
    expect(resolveConnection(h('a', 'in', 'target'), h('b', 'in', 'target'), 'strict')).toBeNull();
  });

  it('loose: any two handles meet, and the drag start is the source', () => {
    expect(resolveConnection(h('a', 'top', 'source'), h('b', 'left', 'source'), 'loose')).toEqual({
      source: 'a',
      sourceHandle: 'top',
      target: 'b',
      targetHandle: 'left',
    });
  });

  it('treats handles without an id as null on both ends', () => {
    const a: ActiveHandle = { nodeId: 'a', handleId: null, type: 'source', position: 'bottom' };
    const b: ActiveHandle = { nodeId: 'b', handleId: null, type: 'target', position: 'top' };
    expect(resolveConnection(b, a, 'strict')).toEqual({
      source: 'a',
      sourceHandle: null,
      target: 'b',
      targetHandle: null,
    });
  });

  it('never connects a handle to itself, but allows another handle on the same node', () => {
    expect(resolveConnection(h('a', 'top', 'source'), h('a', 'top', 'source'), 'loose')).toBeNull();
    expect(resolveConnection(h('a', 'top', 'source'), h('a', 'left', 'source'), 'loose')).not.toBeNull();
  });
});

describe('edgeIdFor', () => {
  it('uses the React Flow id scheme', () => {
    expect(edgeIdFor({ source: 'a', sourceHandle: 'out', target: 'b', targetHandle: 'in' })).toBe('xy-edge__aout-bin');
    expect(edgeIdFor({ source: 'a', sourceHandle: null, target: 'b', targetHandle: null })).toBe('xy-edge__a-b');
  });
});

describe('reconnectEdge', () => {
  const ab = { id: 'ab', source: 'a', sourceHandle: 'out', target: 'b', targetHandle: 'in', type: 'step' };
  const cb = { id: 'cb', source: 'c', sourceHandle: 'out', target: 'b', targetHandle: 'in' };
  const toC = { source: 'a', sourceHandle: 'out', target: 'c', targetHandle: 'in' };

  it('moves the edge to the new connection, with the id a new edge would get, keeping its other fields', () => {
    expect(reconnectEdge(ab, toC, [ab, cb])).toEqual([{ ...ab, ...toC, id: 'xy-edge__aout-cin' }, cb]);
    expect(reconnectEdge(ab, toC, [ab, cb], { shouldReplaceId: false })[0].id).toBe('ab');
  });

  it('changes nothing when another edge already makes that connection, or the edge is not there', () => {
    const fromC = { source: 'c', sourceHandle: 'out', target: 'b', targetHandle: 'in' };
    expect(reconnectEdge(ab, fromC, [ab, cb])).toEqual([ab, cb]);
    expect(reconnectEdge(ab, toC, [cb])).toEqual([cb]);
  });
});
