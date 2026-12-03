import { createRoot } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHistory, HistoryStack } from '../history';
import { createFlowStore } from '../store';
import { FlowNode } from '../types';

const node = (id: string, x = 0): FlowNode => ({ id, type: 'test', position: { x, y: 0 }, width: 100, height: 40, data: {} });

describe('HistoryStack', () => {
  it('records, undoes and redoes; an equal state is not a step; a new step drops the redo', () => {
    const h = new HistoryStack('a');
    expect(h.record('a')).toBe(false);
    h.record('b');
    h.record('c');
    expect(h.undo()).toBe('b');
    expect(h.undo()).toBe('a');
    expect(h.undo()).toBeNull();
    expect(h.redo()).toBe('b');
    h.record('x');
    expect(h.canRedo).toBe(false);
  });

  it('keeps at most `limit` steps', () => {
    const h = new HistoryStack('0', 2);
    for (const s of ['1', '2', '3']) h.record(s);
    expect([h.undo(), h.undo(), h.undo()]).toEqual(['2', '1', null]);
  });
});

describe('createHistory', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const setup = () => {
    const store = createFlowStore({ nodes: [node('a')], edges: [] });
    let dispose!: () => void;
    const history = createRoot((d) => {
      dispose = d;
      return createHistory(store, { keyboard: false });
    });
    return { store, history, dispose };
  };
  const xs = (store: ReturnType<typeof createFlowStore>) => store.nodes().map((n) => `${n.id}@${n.position.x}`);

  it('a change becomes a step once changes stop; undo and redo put the graph back', () => {
    const { store, history, dispose } = setup();
    store.addNode(node('b', 50));
    expect(history.canUndo()).toBe(false); // not settled yet
    vi.advanceTimersByTime(300);
    expect(history.canUndo()).toBe(true);
    history.undo();
    expect(xs(store)).toEqual(['a@0']);
    expect(history.canRedo()).toBe(true);
    history.redo();
    expect(xs(store)).toEqual(['a@0', 'b@50']);
    dispose();
  });

  it('changes close together are one step', () => {
    const { store, history, dispose } = setup();
    store.applyNodeChanges([{ type: 'position', id: 'a', position: { x: 10, y: 0 } }]);
    vi.advanceTimersByTime(100);
    store.applyNodeChanges([{ type: 'position', id: 'a', position: { x: 20, y: 0 } }]);
    vi.advanceTimersByTime(300);
    history.undo();
    expect(xs(store)).toEqual(['a@0']);
    expect(history.canUndo()).toBe(false);
    dispose();
  });

  it('never ends a step in the middle of a drag', () => {
    const { store, history, dispose } = setup();
    store.applyNodeChanges([{ type: 'position', id: 'a', position: { x: 10, y: 0 }, dragging: true }]);
    vi.advanceTimersByTime(1000);
    expect(history.canUndo()).toBe(false);
    store.applyNodeChanges([{ type: 'position', id: 'a', position: { x: 30, y: 0 }, dragging: false }]);
    vi.advanceTimersByTime(300);
    history.undo();
    expect(xs(store)).toEqual(['a@0']);
    dispose();
  });

  it('a selection alone is not a step', () => {
    const { store, history, dispose } = setup();
    store.applyNodeChanges([{ type: 'select', id: 'a', selected: true }]);
    vi.advanceTimersByTime(300);
    expect(history.canUndo()).toBe(false);
    dispose();
  });

  it('undo right after a change (before it settles) undoes that change; redo is kept after', () => {
    const { store, history, dispose } = setup();
    store.addNode(node('b', 50));
    history.undo();
    expect(xs(store)).toEqual(['a@0']);
    vi.advanceTimersByTime(1000); // what the restore reported is not a new step
    expect(history.canRedo()).toBe(true);
    dispose();
  });

  it('a node still there keeps its measured size through an undo', () => {
    const { store, history, dispose } = setup();
    store.setNodeMeasured('a', { width: 120, height: 60 });
    store.addNode(node('b', 50));
    history.undo();
    expect(store.getNode('a')!.measured).toEqual({ width: 120, height: 60 });
    dispose();
  });

  it('restore and snapshot can be the app’s own', () => {
    const store = createFlowStore({ nodes: [node('a')], edges: [] });
    const restored: string[] = [];
    let dispose!: () => void;
    const history = createRoot((d) => {
      dispose = d;
      return createHistory(store, {
        keyboard: false,
        snapshot: () =>
          store
            .nodes()
            .map((n) => n.id)
            .join(','),
        restore: (s) => restored.push(s),
      });
    });
    store.addNode(node('b'));
    history.checkpoint();
    history.undo();
    expect(restored).toEqual(['a']);
    dispose();
  });
});
