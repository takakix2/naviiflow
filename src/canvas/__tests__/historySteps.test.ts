// @vitest-environment happy-dom
import { createRoot } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHistory, type HistoryOptions } from '../history';
import { createFlowStore } from '../store';
import type { FlowNode } from '../types';

const node = (id: string, x = 0): FlowNode => ({ id, type: 'test', position: { x, y: 0 }, width: 100, height: 40, data: {} });

/** Steps that only note what they are asked, as an app's own (a shared document's undo) would be driven. */
function fakeSteps(store: ReturnType<typeof createFlowStore>) {
  const calls: string[] = [];
  const listeners = new Set<() => void>();
  let can = false;
  return {
    calls,
    setCanUndo: (v: boolean) => {
      can = v;
      for (const l of listeners) l();
    },
    steps: {
      commit: () => void calls.push('commit'),
      // Putting a state back changes the graph: that change must not become a step of its own.
      undo: () => {
        calls.push('undo');
        store.updateNodeData('a', { back: true });
      },
      redo: () => void calls.push('redo'),
      canUndo: () => can,
      canRedo: () => false,
      onChange: (l: () => void) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
    },
  };
}

function setup(options: HistoryOptions = {}) {
  const store = createFlowStore({ nodes: [node('a')], edges: [] });
  const fake = fakeSteps(store);
  let dispose!: () => void;
  const history = createRoot((d) => {
    dispose = d;
    return createHistory(store, { steps: fake.steps, ...options });
  });
  return { store, fake, history, dispose };
}

describe('createHistory with steps kept by the app', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('ends steps on them (after the settle, and before an undo); what an undo changes is not a step', () => {
    const { store, fake, history, dispose } = setup({ keyboard: false });
    store.addNode(node('b', 50));
    vi.advanceTimersByTime(300);
    expect(fake.calls).toEqual(['commit']);
    history.undo();
    vi.advanceTimersByTime(300);
    expect(fake.calls).toEqual(['commit', 'commit', 'undo']);
    fake.setCanUndo(true);
    expect(history.canUndo()).toBe(true); // follows their onChange
    dispose();
  });

  it('leaves a key the app says to leave alone', () => {
    let dialogOpen = true;
    const { fake, dispose } = setup({ ignoreKey: () => dialogOpen });
    const press = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, cancelable: true }));
    press();
    expect(fake.calls).not.toContain('undo');
    dialogOpen = false;
    press();
    expect(fake.calls).toContain('undo');
    dispose();
  });
});
