import { createSignal, flush, onCleanup, type Accessor } from 'solid-js';
import type { FlowStore } from './store';

/**
 * Undo / redo over a store. Not part of React Flow (whose Pro examples build it in the app):
 * the canvas reports every change, so the steps can be cut here and kept as plain strings.
 *
 * A step is what the graph looks like once changes stop for `settleMs` (a drag or a run of
 * typing is one step), never in the middle of a node drag. `checkpoint()` ends a step at once,
 * for an action that should be its own step.
 */

/** A stack of states as strings: it does not know what the change was. */
export class HistoryStack {
  private past: string[] = [];
  private future: string[] = [];

  constructor(
    private current: string,
    private readonly limit = 100,
  ) {}

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  /** Record a new state; nothing when it equals the current one (a selection, a re-measure). */
  record(next: string): boolean {
    if (next === this.current) return false;
    this.past.push(this.current);
    if (this.past.length > this.limit) this.past.shift();
    this.current = next;
    this.future = [];
    return true;
  }

  /** Take `state` as the current one without a step (what a restore really left, as recorded). */
  rebase(state: string): void {
    this.current = state;
  }

  /** The state before the current one, or null. */
  undo(): string | null {
    const previous = this.past.pop();
    if (previous === undefined) return null;
    this.future.push(this.current);
    this.current = previous;
    return previous;
  }

  redo(): string | null {
    const next = this.future.pop();
    if (next === undefined) return null;
    this.past.push(this.current);
    this.current = next;
    return next;
  }
}

/**
 * Where the steps are kept, apart from where they end (`createHistory` decides that). The default
 * keeps each state as a string (`HistoryOptions.snapshot`) and puts it back whole (`restore`); an
 * app can keep them elsewhere, for example on a shared document whose own undo takes back only
 * what this screen wrote (Yjs's `UndoManager`).
 */
export interface HistorySteps {
  /** A step ended: what changed since the last one becomes a step (nothing, when nothing did). */
  commit(): void;
  undo(): void;
  redo(): void;
  canUndo(): boolean;
  canRedo(): boolean;
  /** Called when `canUndo` / `canRedo` may have changed. Returns the unsubscribe. */
  onChange(listener: () => void): () => void;
}

export interface HistoryOptions {
  /**
   * What a step records, as a string: equal strings are the same state. Default: the nodes and
   * edges of `store.toObject()` without what is not content (selection, measured sizes, drag state).
   */
  snapshot?: () => string;
  /** Put a recorded state back. Default: `setNodes` / `setEdges` from the default snapshot. */
  restore?: (state: string) => void;
  /** Where the steps are kept (then `snapshot`, `restore` and `limit` are not used). */
  steps?: HistorySteps;
  /** How long changes must stop to end a step. Default 300 ms. */
  settleMs?: number;
  /** How many steps are kept. Default 100. */
  limit?: number;
  /** Ctrl/⌘+Z undoes, Ctrl/⌘+Shift+Z and Ctrl+Y redo (not inside a text field). Default true. */
  keyboard?: boolean;
  /**
   * A key the app also leaves alone (a dialog of its own is open, say), besides a key typed in a
   * text field.
   */
  ignoreKey?: (event: KeyboardEvent) => boolean;
}

export interface HistoryControls {
  undo: () => void;
  redo: () => void;
  canUndo: Accessor<boolean>;
  canRedo: Accessor<boolean>;
  /** End the step now instead of waiting (before and after an action that is one step). */
  checkpoint: () => void;
}

const NOT_CONTENT_NODE = ['selected', 'measured', 'dragging', 'resizing'] as const;

function defaultSnapshot(store: FlowStore): string {
  const { nodes, edges } = store.toObject();
  return JSON.stringify({
    nodes: nodes.map((n) => {
      const copy: Record<string, unknown> = { ...n };
      for (const k of NOT_CONTENT_NODE) delete copy[k];
      return copy;
    }),
    edges: edges.map(({ selected: _selected, ...e }) => e),
  });
}

function defaultRestore(store: FlowStore, state: string) {
  const { nodes, edges } = JSON.parse(state) as ReturnType<FlowStore['toObject']>;
  // A node still on screen keeps its measured size: its element does not change size, so it
  // would not be measured again.
  store.setNodes(
    nodes.map((n) => {
      const measured = store.getNode(n.id)?.measured;
      return measured ? { ...n, measured: { ...measured } } : n;
    }),
  );
  store.setEdges(edges);
}

/** A key press in a text field belongs to the field (its own undo). */
const inTextField = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

/**
 * The default `HistorySteps`: each state a string in a `HistoryStack`, put back whole. A node
 * still on screen keeps its measured size through the default restore.
 */
export function stringSteps(store: FlowStore, options: Pick<HistoryOptions, 'snapshot' | 'restore' | 'limit'> = {}): HistorySteps {
  const snapshot = options.snapshot ?? (() => defaultSnapshot(store));
  const restore = options.restore ?? ((state: string) => defaultRestore(store, state));
  const stack = new HistoryStack(snapshot(), options.limit ?? 100);
  const listeners = new Set<() => void>();
  const changed = () => {
    for (const listener of listeners) listener();
  };
  const step = (to: string | null) => {
    if (to === null) return;
    restore(to);
    // The store may write the state back a little differently (defaults filled in): take what it
    // holds now as the current state, or the next change would see a step and drop the redo.
    stack.rebase(snapshot());
    changed();
  };
  return {
    commit: () => {
      if (stack.record(snapshot())) changed();
    },
    undo: () => step(stack.undo()),
    redo: () => step(stack.redo()),
    canUndo: () => stack.canUndo,
    canRedo: () => stack.canRedo,
    onChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/**
 * Undo / redo for `store`. Call it under a Solid owner (a component, or `createRoot`): it
 * subscribes to the store and, by default, listens for the keys, until the owner goes.
 */
export function createHistory(store: FlowStore, options: HistoryOptions = {}): HistoryControls {
  const steps = options.steps ?? stringSteps(store, options);
  const [canUndo, setCanUndo] = createSignal(steps.canUndo());
  const [canRedo, setCanRedo] = createSignal(steps.canRedo());
  const sync = () => {
    setCanUndo(steps.canUndo());
    setCanRedo(steps.canRedo());
    // As the store does: a read right after (a button's state) sees the new value.
    try {
      flush();
    } catch (err) {
      if (!(err instanceof Error && /not reentrant/.test(err.message))) throw err;
    }
  };
  onCleanup(steps.onChange(sync));

  let settle: ReturnType<typeof setTimeout> | undefined;
  /** A drag stopped half-way is not the end of a step. */
  let dragging = false;
  /** While a state is being put back, the changes it reports are not a new step. */
  let restoring = false;

  const cancelSettle = () => {
    if (settle !== undefined) clearTimeout(settle);
    settle = undefined;
  };
  const schedule = () => {
    if (restoring) return;
    cancelSettle();
    settle = setTimeout(() => {
      settle = undefined;
      if (!dragging) steps.commit();
    }, options.settleMs ?? 300);
  };

  onCleanup(
    store.subscribe({
      nodes: (changes) => {
        for (const c of changes) if (c.type === 'position' && c.dragging !== undefined) dragging = c.dragging;
        schedule();
      },
      edges: () => schedule(),
    }),
  );

  const checkpoint = () => {
    cancelSettle();
    steps.commit();
  };
  const putBack = (move: () => void) => {
    checkpoint(); // what was changed since the last step is a step of its own
    restoring = true;
    try {
      move();
    } finally {
      restoring = false;
    }
  };
  const undo = () => putBack(() => steps.undo());
  const redo = () => putBack(() => steps.redo());

  if (options.keyboard ?? true) {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.defaultPrevented || inTextField(e.target)) return;
      if (options.ignoreKey?.(e)) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if ((key === 'z' && e.shiftKey) || (key === 'y' && !e.shiftKey)) {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    onCleanup(() => window.removeEventListener('keydown', onKeyDown));
  }
  onCleanup(cancelSettle);

  return { undo, redo, canUndo, canRedo, checkpoint };
}
