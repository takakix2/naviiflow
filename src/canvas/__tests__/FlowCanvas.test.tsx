/** @jsxImportSource @solidjs/web */
// @vitest-environment happy-dom
// happy-dom gives a DOM without layout: elements exist and events fire, but
// every rect is 0×0. Positions are checked in a real browser instead.

import { createEffect, createSignal, flush } from 'solid-js';
import { render as renderNow } from '@solidjs/web';

/** As a browser would: the first render, then the settle (onSettled) before any event. */
const render: typeof renderNow = (code, element) => {
  const dispose = renderNow(code, element);
  flush();
  return dispose;
};
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  useConnection,
  useEdges,
  useFlow,
  useInternalNode,
  useKeyPress,
  useNaviiFlow,
  useNodeConnections,
  useNodeId,
  useNodes,
  useNodesData,
  useNodesInitialized,
  useOnSelectionChange,
  useStore,
  useUpdateNodeInternals,
  useViewport,
} from '../context';
import { Background } from '../Background';
import { reconnectEdge } from '../connection';
import { CoordinateExtent } from '../extent';
import { NodeChange } from '../changes';
import { NaviiFlowInstance } from '../instance';
import { EdgeLabelRenderer } from '../EdgeLabelRenderer';
import { autoPanVelocity, FlowCanvas } from '../FlowCanvas';
import { Handle } from '../Handle';
import { NodeResizeControl, NodeResizer } from '../NodeResizer';
import { ViewportPortal } from '../ViewportPortal';
import { ControlButton, Controls } from '../Controls';
import type { ConnectionLineComponentProps } from '../ConnectionLine';
import { NodeToolbar } from '../NodeToolbar';
import { MiniMap, type MiniMapNodeProps } from '../MiniMap';
import { createFlowStore, FlowStore } from '../store';
import { Connection, EdgeProps, EdgeTypes, FlowEdge, FlowSnapshot, NodeProps, NodeTypes } from '../types';

function LabelNode(props: NodeProps<{ label?: string }>) {
  const connection = useConnection();
  return (
    <div class="label-node" data-dragging-connection={String(connection().inProgress)}>
      <span class="label">{props.data.label}</span>
      <span class="selected">{String(props.selected)}</span>
      <Handle type="target" position="left" id="in" />
      <Handle type="source" position="right" id="out" />
      <Handle type="source" position="top" id="inert" isConnectable={false} />
    </div>
  );
}

function RenameButtonNode(props: NodeProps<{ label?: string }>) {
  const flow = useFlow();
  return (
    <button class="rename" onClick={() => flow.updateNodeData(props.id, { label: 'renamed' })}>
      {props.data.label}
    </button>
  );
}

const NODE_TYPES: NodeTypes = { label: LabelNode, rename: RenameButtonNode };

// A browser runs a microtask checkpoint after each event, where Solid 2 applies the writes a
// handler made; a test dispatching events back to back has none. Flushing after each dispatched
// UI event gives the next line the state the event left, as in a browser. happy-dom defines
// dispatchEvent on its own prototypes (not EventTarget's), so the owning ones are patched, and
// restored after the file.
const patched: [object, EventTarget['dispatchEvent']][] = [];
beforeAll(() => {
  for (const target of [window, document, document.body] as object[]) {
    let proto: object | null = target;
    while (proto && !Object.prototype.hasOwnProperty.call(proto, 'dispatchEvent')) proto = Object.getPrototypeOf(proto);
    if (!proto || patched.some(([p]) => p === proto)) continue;
    const owner = proto as { dispatchEvent: EventTarget['dispatchEvent'] };
    const real = owner.dispatchEvent;
    patched.push([owner, real]);
    owner.dispatchEvent = function (this: EventTarget, event: Event) {
      const result = real.call(this, event);
      if (event instanceof UIEvent) flush();
      return result;
    };
  }
});
afterAll(() => {
  for (const [proto, real] of patched) (proto as { dispatchEvent: unknown }).dispatchEvent = real;
});

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

function mount(snapshot: FlowSnapshot, opts: { connectionMode?: 'strict' | 'loose' } = {}) {
  const root = document.createElement('div');
  document.body.appendChild(root);
  let store!: FlowStore;
  dispose = render(() => {
    store = createFlowStore(snapshot);
    return <FlowCanvas store={store} nodeTypes={NODE_TYPES} connectionMode={opts.connectionMode} />;
  }, root);
  return { root, store };
}

const nextFrame = () => new Promise((r) => setTimeout(r, 40));

function handle(root: HTMLElement, nodeId: string, handleId: string): HTMLElement {
  const el = root.querySelector<HTMLElement>(`.naviiflow-node[data-node-id="${nodeId}"] [data-handle-id="${handleId}"]`);
  if (!el) throw new Error(`no handle ${nodeId}.${handleId}`);
  return el;
}

function pointer(el: EventTarget, type: string) {
  el.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, clientX: 0, clientY: 0 }));
}

const node = (id: string, type: string, label = id) => ({
  id,
  type,
  position: { x: 0, y: 0 },
  data: { label },
});

describe('FlowCanvas with nodeTypes', () => {
  it('renders each node with the component for its type', () => {
    const { root } = mount({ nodes: [node('a', 'label', 'Alpha')], edges: [] });
    expect(root.querySelector('.naviiflow-node[data-node-id="a"] .label')?.textContent).toBe('Alpha');
  });

  it('falls back to the default node for unknown types and warns once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { root } = mount({
      nodes: [node('a', 'nope', 'A'), node('b', 'nope', 'B'), { id: 'c', position: { x: 0, y: 0 }, data: { label: 'C' } }],
      edges: [],
    });
    const defaults = root.querySelectorAll('.naviiflow-default-node');
    expect(defaults).toHaveLength(3);
    expect(defaults[0].textContent).toBe('A');
    // default node: unnamed target on top, unnamed source at the bottom
    const handles = defaults[0].querySelectorAll<HTMLElement>('[data-handle-type]');
    expect([...handles].map((h) => `${h.dataset.handleType}@${h.dataset.handlePosition}`)).toEqual(['target@top', 'source@bottom']);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('passes live props: data and selection updates reach the component', () => {
    const { root, store } = mount({ nodes: [node('a', 'rename', 'before')], edges: [] });
    const button = root.querySelector<HTMLButtonElement>('.rename')!;
    button.click();
    expect(button.textContent).toBe('renamed');
    expect(store.getNode('a')?.data.label).toBe('renamed');

    const { root: root2, store: store2 } = mount({ nodes: [node('x', 'label')], edges: [] });
    expect(root2.querySelector('.selected')?.textContent).toBe('false');
    store2.setSelection({ nodes: ['x'] });
    expect(root2.querySelector('.selected')?.textContent).toBe('true');
  });

  it('connects by dragging from a source handle onto a target handle', () => {
    const { root, store } = mount({ nodes: [node('a', 'label'), node('b', 'label')], edges: [] });
    pointer(handle(root, 'a', 'out'), 'pointerdown');
    expect(root.querySelector('.naviiflow-edge-draft')).not.toBeNull();
    expect(root.querySelector('[data-node-id="b"] .label-node')?.getAttribute('data-dragging-connection')).toBe('true');
    expect(handle(root, 'b', 'in').classList.contains('naviiflow-handle-status-valid')).toBe(true);
    expect(handle(root, 'b', 'out').classList.contains('naviiflow-handle-status-invalid')).toBe(true);

    pointer(handle(root, 'b', 'in'), 'pointerup');
    pointer(window, 'pointerup');
    expect(store.edges.map((e) => [e.id, e.source, e.sourceHandle, e.target, e.targetHandle])).toEqual([
      ['xy-edge__aout-bin', 'a', 'out', 'b', 'in'],
    ]);
    expect(root.querySelector('.naviiflow-edge-draft')).toBeNull();
  });

  it('never starts or receives a connection on a handle with isConnectable={false}', () => {
    const { root, store } = mount({ nodes: [node('a', 'label'), node('b', 'label')], edges: [] }, { connectionMode: 'loose' });
    const inert = handle(root, 'b', 'inert');
    expect(inert.classList.contains('naviiflow-handle-not-connectable')).toBe(true);

    pointer(handle(root, 'a', 'out'), 'pointerdown');
    expect(inert.classList.contains('naviiflow-handle-status-idle')).toBe(true);
    pointer(inert, 'pointerup');
    pointer(window, 'pointerup');
    expect(store.edges).toHaveLength(0);

    pointer(handle(root, 'a', 'inert'), 'pointerdown');
    expect(root.querySelector('.naviiflow-edge-draft')).toBeNull();
  });

  it('measures the handles each node renders, without putting them in toObject()', async () => {
    const { store } = mount({ nodes: [node('a', 'label')], edges: [] });
    await nextFrame();
    expect(store.getHandleBounds('a').map((b) => `${b.id}:${b.type}@${b.position}`)).toEqual([
      'in:target@left',
      'out:source@right',
      'inert:source@top',
    ]);
    expect(Object.keys(store.toObject().nodes[0])).not.toContain('handleBounds');
  });
});

describe('FlowCanvas events', () => {
  function mountWithEvents(snapshot: FlowSnapshot) {
    const root = document.createElement('div');
    document.body.appendChild(root);
    const log: string[] = [];
    let store!: FlowStore;
    dispose = render(() => {
      store = createFlowStore(snapshot);
      return (
        <FlowCanvas
          store={store}
          nodeTypes={NODE_TYPES}
          onNodesChange={(cs) =>
            cs.forEach((c) =>
              log.push(
                `nodes:${c.type}${c.type === 'position' ? `:${c.dragging}` : ''}${c.type === 'select' ? `:${c.id}=${c.selected}` : ''}`,
              ),
            )
          }
          onEdgesChange={(cs) => cs.forEach((c) => log.push(`edges:${c.type}`))}
          onSelectionChange={(s) => log.push(`selection:${s.nodes.map((n) => n.id).join(',')}|${s.edges.map((e) => e.id).join(',')}`)}
          onNodeDragStart={(_e, n) => log.push(`dragStart:${n.id}`)}
          onNodeDragStop={(_e, n) => log.push(`dragStop:${n.id}`)}
          onMoveEnd={() => log.push('moveEnd')}
        />
      );
    }, root);
    const at = (el: EventTarget, type: string, init: PointerEventInit = {}) =>
      el.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, ...init }));
    const nodeEl = (id: string) => root.querySelector<HTMLElement>(`.naviiflow-node[data-node-id="${id}"] .label`)!;
    return { root, store, log, at, nodeEl };
  }

  const graph = (): FlowSnapshot => ({
    nodes: [node('a', 'label'), node('b', 'label')],
    edges: [{ id: 'ab', source: 'a', sourceHandle: 'out', target: 'b', targetHandle: 'in' }],
  });

  it('reports a drag as dragging position changes, then a final one, with start/stop once', () => {
    const { log, at, nodeEl, store } = mountWithEvents(graph());
    at(nodeEl('a'), 'pointerdown', { clientX: 10, clientY: 10 });
    at(window, 'pointermove', { clientX: 20, clientY: 15 });
    at(window, 'pointermove', { clientX: 30, clientY: 20 });
    at(window, 'pointerup', { clientX: 30, clientY: 20 });
    expect(log).toEqual([
      'nodes:select:a=true',
      'selection:a|',
      'dragStart:a',
      'nodes:position:true',
      'nodes:position:true',
      'nodes:position:false',
      'dragStop:a',
    ]);
    expect(store.getNode('a')?.position).toEqual({ x: 20, y: 10 });
  });

  it('a click without moving does not count as a drag', () => {
    const { log, at, nodeEl } = mountWithEvents(graph());
    at(nodeEl('a'), 'pointerdown');
    at(window, 'pointerup');
    expect(log).toEqual(['nodes:select:a=true', 'selection:a|']);
  });

  it('Ctrl/⌘ + click adds to and removes from the selection', () => {
    const { log, at, nodeEl, store } = mountWithEvents(graph());
    at(nodeEl('a'), 'pointerdown');
    at(window, 'pointerup');
    at(nodeEl('b'), 'pointerdown', { ctrlKey: true });
    at(window, 'pointerup');
    expect(store.selectedNodeIds()).toEqual(['a', 'b']);
    at(nodeEl('a'), 'pointerdown', { metaKey: true });
    at(window, 'pointerup');
    expect(store.selectedNodeIds()).toEqual(['b']);
    expect(log.filter((l) => l.startsWith('selection'))).toEqual(['selection:a|', 'selection:a,b|', 'selection:b|']);
  });

  it('Delete removes the selection and reports nodes, attached edges and selection', () => {
    const { log, at, nodeEl, store } = mountWithEvents(graph());
    at(nodeEl('a'), 'pointerdown');
    at(window, 'pointerup');
    log.length = 0;
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
    expect(log).toEqual(['nodes:remove', 'edges:remove', 'selection:|']);
    expect(store.nodeIds()).toEqual(['b']);
  });

  it('reports a new connection as an edge add', () => {
    const { log, root, at } = mountWithEvents({ nodes: [node('a', 'label'), node('b', 'label')], edges: [] });
    at(handle(root, 'a', 'out'), 'pointerdown');
    at(handle(root, 'b', 'in'), 'pointerup');
    at(window, 'pointerup');
    expect(log).toEqual(['edges:add']);
  });

  it('calls onMoveEnd after the person pans, not for a click or for replaceGraph', () => {
    const { log, at, root, store } = mountWithEvents(graph());
    const pane = root.querySelector('.naviiflow-container')!;
    at(pane, 'pointerdown');
    at(window, 'pointerup');
    expect(log).not.toContain('moveEnd');

    at(pane, 'pointerdown', { clientX: 0, clientY: 0 });
    at(window, 'pointermove', { clientX: 30, clientY: 5 });
    at(window, 'pointerup');
    expect(log.filter((l) => l === 'moveEnd')).toHaveLength(1);

    store.replaceGraph({ ...graph(), viewport: { x: 1, y: 2, zoom: 0.5 } });
    expect(log.filter((l) => l === 'moveEnd')).toHaveLength(1);
  });

  it('clicking empty space clears the selection', () => {
    const { log, at, nodeEl, root, store } = mountWithEvents(graph());
    at(nodeEl('a'), 'pointerdown');
    at(window, 'pointerup');
    at(root.querySelector('.naviiflow-container')!, 'pointerdown');
    at(window, 'pointerup');
    expect(store.selectedNodeIds()).toEqual([]);
    expect(log.at(-1)).toBe('selection:|');
  });
});

describe('FlowCanvas selection box and panning', () => {
  type Opts = Partial<{
    selectionOnDrag: boolean;
    selectionMode: 'full' | 'partial';
    panOnDrag: boolean | number[];
    panOnScroll: boolean;
    zoomOnPinch: boolean;
    multiSelectionActive: boolean;
    multiSelectionKeyCode: string | string[];
    selectionBoxAddKeyCode: string;
    selectionBoxRemoveKeyCode: string;
  }>;

  // Sized nodes: happy-dom has no layout, so hit tests rely on width/height.
  // a: 0..100 x 0..50   b: 200..300 x 0..50   c: 0..100 x 200..250
  const sized = (id: string, x: number, y: number) => ({
    id,
    type: 'label',
    position: { x, y },
    width: 100,
    height: 50,
    data: { label: id },
  });
  const graph = (): FlowSnapshot => ({
    nodes: [sized('a', 0, 0), sized('b', 200, 0), sized('c', 0, 200)],
    edges: [
      { id: 'ab', source: 'a', sourceHandle: 'out', target: 'b', targetHandle: 'in' },
      { id: 'ac', source: 'a', sourceHandle: 'out', target: 'c', targetHandle: 'in' },
    ],
  });

  function mountWith(opts: Opts) {
    const root = document.createElement('div');
    document.body.appendChild(root);
    const drags: string[] = [];
    const positions: string[] = [];
    let store!: FlowStore;
    dispose = render(() => {
      store = createFlowStore(graph());
      return (
        <FlowCanvas
          store={store}
          nodeTypes={NODE_TYPES}
          {...opts}
          onNodesChange={(cs) => cs.forEach((c) => c.type === 'position' && positions.push(`${c.id}:${c.dragging}`))}
          onNodeDragStart={(e, n, all) => drags.push(`start:${e.type}:${n.id}:${all.map((x) => x.id).join(',')}`)}
          onNodeDragStop={(e, n, all) => drags.push(`stop:${e.type}:${n.id}:${all.map((x) => x.id).join(',')}`)}
        />
      );
    }, root);
    const pane = root.querySelector<HTMLElement>('.naviiflow-container')!;
    const at = (el: EventTarget, type: string, init: PointerEventInit = {}) =>
      el.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, ...init }));
    const drag = (from: [number, number], to: [number, number], init: PointerEventInit = {}) => {
      at(pane, 'pointerdown', { clientX: from[0], clientY: from[1], ...init });
      at(window, 'pointermove', { clientX: to[0], clientY: to[1], ...init });
      at(window, 'pointerup', { clientX: to[0], clientY: to[1], ...init });
    };
    const key = (type: 'keydown' | 'keyup', k: string, code: string) =>
      document.body.dispatchEvent(new KeyboardEvent(type, { key: k, code, bubbles: true }));
    return { root, store, pane, at, drag, key, drags, positions };
  }

  it('selectionOnDrag: dragging empty space selects nodes inside the box and edges between them', () => {
    const { store, drag, root } = mountWith({ selectionOnDrag: true });
    let boxSeen = false;
    const pane = root.querySelector('.naviiflow-container')!;
    pane.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: -10, clientY: -10 }));
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 310, clientY: 60 }));
    boxSeen = root.querySelector('.naviiflow-selection-box') !== null;
    window.dispatchEvent(new PointerEvent('pointerup', {}));
    expect(boxSeen).toBe(true);
    expect(root.querySelector('.naviiflow-selection-box')).toBeNull();
    expect(store.selectedNodeIds()).toEqual(['a', 'b']);
    expect(store.selectedEdgeIds()).toEqual(['ab']);
    expect(store.viewport()).toEqual({ x: 0, y: 0, zoom: 1 });

    // dragged the other way, 'full' leaves out the half-covered c
    drag([110, 230], [-10, -10]);
    expect(store.selectedNodeIds()).toEqual(['a']);
  });

  it("selectionMode 'partial' takes what the box touches; Ctrl adds to the selection", () => {
    const { store, drag } = mountWith({ selectionOnDrag: true, selectionMode: 'partial' });
    drag([90, 40], [95, 45]);
    expect(store.selectedNodeIds()).toEqual(['a']);
    drag([50, 240], [60, 260], { ctrlKey: true });
    expect(store.selectedNodeIds()).toEqual(['a', 'c']);
    expect(store.selectedEdgeIds()).toEqual(['ac']);
    // a plain click on empty space clears
    drag([500, 500], [500, 500]);
    expect(store.selectedNodeIds()).toEqual([]);
  });

  it('the box keys as ComfyUI has them: Shift adds, Alt takes out, Ctrl replaces; read when let go', () => {
    const { store, drag, at, pane, key } = mountWith({
      selectionOnDrag: true,
      selectionMode: 'partial',
      multiSelectionKeyCode: ['Shift', 'Control', 'Meta'],
      selectionBoxAddKeyCode: 'Shift',
      selectionBoxRemoveKeyCode: 'Alt',
    });
    drag([90, 40], [95, 45]);
    expect(store.selectedNodeIds()).toEqual(['a']);
    drag([50, 240], [60, 260], { shiftKey: true });
    expect(store.selectedNodeIds()).toEqual(['a', 'c']);
    expect(store.selectedEdgeIds()).toEqual(['ac']);
    // Alt takes what the box covers out, with the edges to it.
    drag([50, 240], [60, 260], { altKey: true });
    expect(store.selectedNodeIds()).toEqual(['a']);
    expect(store.selectedEdgeIds()).toEqual([]);
    // Ctrl, an add key for clicks, makes a box replace.
    drag([210, 10], [220, 20], { ctrlKey: true });
    expect(store.selectedNodeIds()).toEqual(['b']);
    // Shift pressed after the box started, and held as it is let go: it adds.
    at(pane, 'pointerdown', { clientX: 50, clientY: 240 });
    at(window, 'pointermove', { clientX: 60, clientY: 260 });
    expect(store.selectedNodeIds()).toEqual(['c']);
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', code: 'ShiftLeft', shiftKey: true, bubbles: true }));
    expect([...store.selectedNodeIds()].sort()).toEqual(['b', 'c']);
    at(window, 'pointerup', { clientX: 60, clientY: 260, shiftKey: true });
    expect([...store.selectedNodeIds()].sort()).toEqual(['b', 'c']);
    key('keyup', 'Shift', 'ShiftLeft');
    expect([...store.selectedNodeIds()].sort()).toEqual(['b', 'c']);
  });

  it('by default the left drag pans, and Shift + drag draws a box', () => {
    const { store, drag } = mountWith({});
    drag([0, 0], [40, 30]);
    expect(store.viewport()).toEqual({ x: 40, y: 30, zoom: 1 });
    expect(store.selectedNodeIds()).toEqual([]);
    // The view is panned by (40, 30), so screen boxes map to world boxes 40/30 to the left/up.
    drag([50, 50], [150, 100], { shiftKey: true }); // world 10..110 x 20..70: a only half inside
    expect(store.selectedNodeIds()).toEqual([]);
    expect(store.viewport()).toEqual({ x: 40, y: 30, zoom: 1 });
    drag([30, 20], [150, 100], { shiftKey: true }); // world -10..110 x -10..70: a inside
    expect(store.selectedNodeIds()).toEqual(['a']);
  });

  it('Space + drag pans even when the left drag selects, and over a node too', () => {
    const { store, drag, key, at, root } = mountWith({ selectionOnDrag: true });
    key('keydown', ' ', 'Space');
    expect(root.querySelector('.naviiflow-container')!.classList.contains('naviiflow-pan-ready')).toBe(true);
    drag([500, 500], [520, 510]);
    expect(store.viewport()).toEqual({ x: 20, y: 10, zoom: 1 });
    const nodeLabel = root.querySelector('[data-node-id="a"] .label')!;
    at(nodeLabel, 'pointerdown', { clientX: 30, clientY: 20 });
    at(window, 'pointermove', { clientX: 40, clientY: 20 });
    at(window, 'pointerup', {});
    expect(store.viewport()).toEqual({ x: 30, y: 10, zoom: 1 });
    expect(store.getNode('a')?.position).toEqual({ x: 0, y: 0 });
    expect(store.selectedNodeIds()).toEqual([]);
    key('keyup', ' ', 'Space');
    expect(root.querySelector('.naviiflow-container')!.classList.contains('naviiflow-pan-ready')).toBe(false);
    drag([500, 500], [520, 510]);
    expect(store.viewport()).toEqual({ x: 30, y: 10, zoom: 1 });
  });

  it('panOnDrag=[1]: only the middle button pans', () => {
    const { store, drag } = mountWith({ panOnDrag: [1] });
    drag([0, 0], [40, 30]);
    expect(store.viewport()).toEqual({ x: 0, y: 0, zoom: 1 });
    drag([0, 0], [40, 30], { button: 1 });
    expect(store.viewport()).toEqual({ x: 40, y: 30, zoom: 1 });
  });

  // happy-dom's WheelEvent drops shiftKey / ctrlKey from the init dict (📏 checked), so set them after.
  const wheel = (init: { deltaX?: number; deltaY?: number; shiftKey?: boolean; ctrlKey?: boolean }) => {
    const e = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaX: init.deltaX, deltaY: init.deltaY });
    Object.defineProperty(e, 'shiftKey', { value: !!init.shiftKey });
    Object.defineProperty(e, 'ctrlKey', { value: !!init.ctrlKey });
    return e;
  };

  it('panOnScroll: the wheel pans, Ctrl + wheel zooms', () => {
    const { store, pane } = mountWith({ panOnScroll: true });
    pane.dispatchEvent(wheel({ deltaX: 10, deltaY: 20 }));
    expect(store.viewport()).toEqual({ x: -10, y: -20, zoom: 1 });
    pane.dispatchEvent(wheel({ deltaY: 40, shiftKey: true }));
    expect(store.viewport()).toEqual({ x: -50, y: -20, zoom: 1 });
    pane.dispatchEvent(wheel({ deltaY: -100, ctrlKey: true }));
    expect(store.viewport().zoom).toBeGreaterThan(1);
  });

  it('without panOnScroll the wheel zooms', () => {
    const { store, pane } = mountWith({});
    pane.dispatchEvent(wheel({ deltaY: -100 }));
    expect(store.viewport().zoom).toBeGreaterThan(1);
  });

  it('dragging a selected node moves the whole selection', () => {
    const { store, at, root, positions, drags } = mountWith({ selectionOnDrag: true });
    store.setSelection({ nodes: ['a', 'c'] });
    const label = root.querySelector('[data-node-id="a"] .label')!;
    at(label, 'pointerdown', { clientX: 10, clientY: 10 });
    at(window, 'pointermove', { clientX: 30, clientY: 15 });
    at(window, 'pointerup', {});
    expect(store.getNode('a')?.position).toEqual({ x: 20, y: 5 });
    expect(store.getNode('c')?.position).toEqual({ x: 20, y: 205 });
    expect(store.getNode('b')?.position).toEqual({ x: 200, y: 0 });
    expect(positions).toEqual(['a:true', 'c:true', 'a:false', 'c:false']);
    expect(drags).toEqual(['start:pointermove:a:a,c', 'stop:pointerup:a:a,c']);
  });

  it('an unselected node drags alone and becomes the selection', () => {
    const { store, at, root } = mountWith({ selectionOnDrag: true });
    store.setSelection({ nodes: ['a', 'c'] });
    const label = root.querySelector('[data-node-id="b"] .label')!;
    at(label, 'pointerdown', { clientX: 210, clientY: 10 });
    at(window, 'pointermove', { clientX: 220, clientY: 10 });
    at(window, 'pointerup', {});
    expect(store.selectedNodeIds()).toEqual(['b']);
    expect(store.getNode('b')?.position).toEqual({ x: 210, y: 0 });
    expect(store.getNode('a')?.position).toEqual({ x: 0, y: 0 });
  });

  describe('multiSelectionActive (a touch screen has no Ctrl to hold)', () => {
    const tap = (at: (el: EventTarget, type: string, init?: PointerEventInit) => boolean, el: Element) => {
      at(el, 'pointerdown');
      at(window, 'pointerup');
    };

    it('a press on a node adds it or takes it out; a click on empty space clears (as React Flow)', () => {
      const { root, at, pane, store } = mountWith({ multiSelectionActive: true });
      const node = (id: string) => root.querySelector(`[data-node-id="${id}"]`)!;
      tap(at, node('a'));
      tap(at, node('b'));
      expect(store.selectedNodeIds()).toEqual(['a', 'b']);
      tap(at, node('a'));
      expect(store.selectedNodeIds()).toEqual(['b']);
      at(pane, 'pointerdown', { clientX: 500, clientY: 500 });
      at(window, 'pointerup', { clientX: 500, clientY: 500 });
      expect(store.selectedNodeIds()).toEqual([]);
    });

    it('with box selection, a tap on empty space (no box drawn) clears too', () => {
      const { root, at, pane, store } = mountWith({ multiSelectionActive: true, selectionOnDrag: true });
      tap(at, root.querySelector('[data-node-id="a"]')!);
      tap(at, root.querySelector('[data-node-id="b"]')!);
      at(pane, 'pointerdown', { clientX: 500, clientY: 500 });
      at(window, 'pointerup', { clientX: 500, clientY: 500 });
      expect(store.selectedNodeIds()).toEqual([]);
    });

    it('Ctrl + click on empty space clears, as without Ctrl', () => {
      const { root, at, pane, store } = mountWith({});
      at(root.querySelector('[data-node-id="a"]')!, 'pointerdown', { ctrlKey: true });
      at(window, 'pointerup');
      at(pane, 'pointerdown', { clientX: 500, clientY: 500, ctrlKey: true });
      at(window, 'pointerup', { clientX: 500, clientY: 500 });
      expect(store.selectedNodeIds()).toEqual([]);
    });

    it('a selection box adds to what is already selected', () => {
      const { root, at, drag, store } = mountWith({ multiSelectionActive: true, selectionOnDrag: true });
      tap(at, root.querySelector('[data-node-id="c"]')!);
      drag([-10, -10], [310, 60]);
      expect([...store.selectedNodeIds()].sort()).toEqual(['a', 'b', 'c']);
    });

    it('a press on an edge adds it or takes it out', () => {
      const { root, at, store } = mountWith({ multiSelectionActive: true });
      const hit = (id: string) => root.querySelector(`[data-edge-id="${id}"] .naviiflow-edge-hit`)!;
      tap(at, hit('ab'));
      tap(at, hit('ac'));
      expect([...store.selectedEdgeIds()].sort()).toEqual(['ab', 'ac']);
      tap(at, hit('ab'));
      expect(store.selectedEdgeIds()).toEqual(['ac']);
    });

    it('clears on a click on empty space when the left button neither pans nor selects', () => {
      const { root, at, pane, store } = mountWith({ multiSelectionActive: true, panOnDrag: [1] });
      tap(at, root.querySelector('[data-node-id="a"]')!);
      at(pane, 'pointerdown', { clientX: 500, clientY: 500 });
      at(window, 'pointerup', { clientX: 500, clientY: 500 });
      expect(store.selectedNodeIds()).toEqual([]);
    });

    it('off (the default), a press replaces the selection', () => {
      const { root, at, store } = mountWith({});
      tap(at, root.querySelector('[data-node-id="a"]')!);
      tap(at, root.querySelector('[data-node-id="b"]')!);
      expect(store.selectedNodeIds()).toEqual(['b']);
    });
  });

  describe('two-finger pinch', () => {
    const touch = (id: number, x: number, y: number): PointerEventInit => ({
      pointerId: id,
      pointerType: 'touch',
      clientX: x,
      clientY: y,
    });

    it('zooms around the point between the fingers, and keeps the selection', () => {
      const { pane, at, store } = mountWith({});
      store.setSelection({ nodes: ['b'] });
      at(pane, 'pointerdown', touch(1, 300, 300));
      at(pane, 'pointerdown', touch(2, 400, 300));
      at(window, 'pointermove', touch(1, 250, 300));
      at(window, 'pointermove', touch(2, 450, 300));
      expect(store.viewport()).toEqual({ x: -350, y: -300, zoom: 2 });
      at(window, 'pointerup', touch(1, 250, 300));
      // The finger left behind does nothing until it lifts.
      at(window, 'pointermove', touch(2, 500, 400));
      at(window, 'pointerup', touch(2, 500, 400));
      expect(store.viewport()).toEqual({ x: -350, y: -300, zoom: 2 });
      expect(store.selectedNodeIds()).toEqual(['b']);
    });

    it('ends a node drag where it is when the second finger comes down, and does not select under it', () => {
      const { root, at, store, drags, positions } = mountWith({});
      const node = (id: string) => root.querySelector<HTMLElement>(`[data-node-id="${id}"]`)!;
      at(node('a'), 'pointerdown', touch(1, 10, 10));
      at(window, 'pointermove', touch(1, 40, 10));
      expect(store.getNode('a')!.position).toEqual({ x: 30, y: 0 });
      at(node('c'), 'pointerdown', touch(2, 10, 210));
      expect(drags).toEqual(['start:pointermove:a:a', 'stop:pointerup:a:a']);
      expect(positions.at(-1)).toBe('a:false');
      expect(store.selectedNodeIds()).toEqual(['a']);
      at(window, 'pointermove', touch(2, 10, 410));
      expect(store.getNode('a')!.position).toEqual({ x: 30, y: 0 });
      expect(store.viewport().zoom).not.toBe(1);
    });

    it('pinches again after the fingers lift (a lifted finger is forgotten)', () => {
      const { pane, at, store } = mountWith({});
      const pinchOut = (a: number, b: number) => {
        at(pane, 'pointerdown', touch(a, 300, 300));
        at(pane, 'pointerdown', touch(b, 400, 300));
        at(window, 'pointermove', touch(a, 275, 300));
        at(window, 'pointermove', touch(b, 425, 300));
        at(window, 'pointerup', touch(a, 275, 300));
        at(window, 'pointerup', touch(b, 425, 300));
      };
      pinchOut(1, 2);
      expect(store.viewport().zoom).toBe(1.5);
      pinchOut(3, 4);
      expect(store.viewport().zoom).toBeCloseTo(2);
    });

    it('is off with zoomOnPinch={false}: the second finger is ignored', () => {
      const { pane, at, store } = mountWith({ zoomOnPinch: false });
      at(pane, 'pointerdown', touch(1, 300, 300));
      at(pane, 'pointerdown', touch(2, 400, 300));
      at(window, 'pointermove', touch(2, 500, 300));
      expect(store.viewport().zoom).toBe(1);
    });
  });
});

describe('FlowCanvas edges', () => {
  function ProbeEdge(props: EdgeProps) {
    const viewport = useViewport();
    return (
      <>
        <path
          class="probe"
          data-from={`${props.sourceX},${props.sourceY},${props.sourcePosition}`}
          data-to={`${props.targetX},${props.targetY},${props.targetPosition}`}
          data-selected={String(props.selected)}
          data-label={props.label}
        />
        <EdgeLabelRenderer>
          <button class="edge-toolbar" data-zoom={String(viewport().zoom)}>
            {props.id}
          </button>
        </EdgeLabelRenderer>
      </>
    );
  }
  const EDGE_TYPES: EdgeTypes = { probe: ProbeEdge };

  const at = (id: string, x: number, y: number) => ({
    id,
    type: 'label',
    position: { x, y },
    width: 100,
    height: 50,
    data: { label: id },
  });

  function mountEdges(snapshot: FlowSnapshot) {
    const root = document.createElement('div');
    document.body.appendChild(root);
    let store!: FlowStore;
    dispose = render(() => {
      store = createFlowStore(snapshot);
      return <FlowCanvas store={store} nodeTypes={NODE_TYPES} edgeTypes={EDGE_TYPES} />;
    }, root);
    return { root, store };
  }

  it('renders edgeTypes components with the edge ends and props', async () => {
    const { root } = mountEdges({
      nodes: [at('a', 0, 0), at('b', 300, 40)],
      edges: [{ id: 'ab', type: 'probe', source: 'a', sourceHandle: 'out', target: 'b', targetHandle: 'in', label: 'to b' }],
    });
    // Before measuring, ends sit in the node middles; happy-dom measures every
    // handle as a 0×0 rect at the node's corner.
    const probe = root.querySelector('.probe')!;
    expect(probe.getAttribute('data-from')).toBe('50,25,right');
    expect(probe.getAttribute('data-label')).toBe('to b');
    await nextFrame();
    expect(probe.getAttribute('data-from')).toBe('0,0,right');
    expect(probe.getAttribute('data-to')).toBe('300,40,left');
  });

  it('draws the built-in types and falls back to default for unknown ones', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { root } = mountEdges({
      nodes: [at('a', 0, 0), at('b', 300, 0)],
      edges: [
        { id: 'straight', type: 'straight', source: 'a', target: 'b' },
        { id: 'mystery', type: 'zigzag', source: 'a', target: 'b' },
        { id: 'plain', source: 'a', target: 'b' },
      ],
    });
    const d = (id: string) => root.querySelector(`[data-edge-id="${id}"] .naviiflow-edge-path`)!.getAttribute('d')!;
    expect(d('straight')).toMatch(/^M [\d.]+,[\d.]+L /);
    expect(d('mystery')).toMatch(/^M[\d.]+,[\d.]+ C/);
    expect(d('mystery')).toBe(d('plain'));
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('sizes the edge layer to the world on screen (WebKit only hit-tests inside an SVG box)', () => {
    const { root, store } = mountEdges({
      nodes: [at('a', 0, 0), at('b', 300, 0)],
      edges: [{ id: 'ab', source: 'a', target: 'b' }],
    });
    const layer = () => root.querySelector<SVGSVGElement>('svg.naviiflow-edge-layer')!;
    store.setViewport({ x: -100, y: -50, zoom: 2 });
    expect(layer().getAttribute('viewBox')).toMatch(/^50 25 /);
    expect(layer().style.left).toBe('50px');
    expect(layer().style.top).toBe('25px');
  });

  it('freezes the edge layer box while panning and snaps it once panning ends', () => {
    const { root } = mountEdges({
      nodes: [at('a', 0, 0), at('b', 300, 0)],
      edges: [{ id: 'ab', source: 'a', target: 'b' }],
    });
    const pane = root.querySelector<HTMLElement>('.naviiflow-container')!;
    const layer = () => root.querySelector<SVGSVGElement>('svg.naviiflow-edge-layer')!;
    expect(layer().style.left).toBe('0px');

    pane.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 200, clientY: 200 }));
    window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 120, clientY: 160 }));
    // Still frozen at the pre-pan box so the browser can composite .naviiflow-world without relaying out the SVG
    expect(layer().style.left).toBe('0px');
    expect(layer().style.top).toBe('0px');

    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: 120, clientY: 160 }));
    expect(layer().style.left).toBe('80px');
    expect(layer().style.top).toBe('40px');
  });

  it('selects an edge when its hit path is pressed', () => {
    const { root, store } = mountEdges({
      nodes: [at('a', 0, 0), at('b', 300, 0)],
      edges: [{ id: 'ab', source: 'a', target: 'b' }],
    });
    root
      .querySelector('[data-edge-id="ab"] .naviiflow-edge-hit')!
      .dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
    expect(store.selectedEdgeIds()).toEqual(['ab']);
    expect(root.querySelector('[data-edge-id="ab"]')!.classList.contains('naviiflow-edge-selected')).toBe(true);
  });

  it("takes the pick-up band's width from the edge's interactionWidth (default 20)", () => {
    const { root, store } = mountEdges({
      nodes: [at('a', 0, 0), at('b', 300, 0)],
      edges: [
        { id: 'ab', source: 'a', target: 'b', interactionWidth: 30 },
        { id: 'ba', source: 'b', target: 'a' },
      ],
    });
    const width = (id: string) =>
      (root.querySelector(`[data-edge-id="${id}"] .naviiflow-edge-hit`) as SVGElement | null)?.style.strokeWidth;
    expect(width('ab')).toBe('30px');
    expect(width('ba')).toBe('20px');
    store.applyEdgeChanges([{ type: 'replace', id: 'ab', item: { id: 'ab', source: 'a', target: 'b', interactionWidth: 0 } }]);
    expect(root.querySelector('[data-edge-id="ab"] .naviiflow-edge-hit')).toBeNull();
  });

  it('shares one <marker> per shape and colour, recreates the path when it changes, and drops unused ones', () => {
    const red = { type: 'arrowclosed', color: 'red' };
    const { root, store } = mountEdges({
      nodes: [at('a', 0, 0), at('b', 300, 0), at('c', 0, 300)],
      edges: [
        { id: 'ab', source: 'a', target: 'b', markerEnd: red },
        { id: 'ac', source: 'a', target: 'c', markerEnd: red },
        { id: 'bc', source: 'b', target: 'c', markerEnd: { type: 'arrow', color: 'blue' }, markerStart: 'custom-id' },
      ],
    });
    const markers = () => [...root.querySelectorAll('defs marker')].map((m) => m.id);
    const pathOf = (id: string) => root.querySelector(`[data-edge-id="${id}"] .naviiflow-edge-path`)!;
    expect(markers()).toHaveLength(2);
    expect(pathOf('ab').getAttribute('marker-end')).toBe(`url(#${markers()[0]})`);
    expect(pathOf('ab').getAttribute('marker-end')).toBe(pathOf('ac').getAttribute('marker-end'));
    expect(pathOf('bc').getAttribute('marker-start')).toBe('url(#custom-id)');

    const before = pathOf('bc');
    store.applyEdgeChanges([{ type: 'replace', id: 'bc', item: { id: 'bc', source: 'b', target: 'c', markerEnd: red } }]);
    expect(markers()).toHaveLength(1);
    expect(pathOf('bc')).not.toBe(before);
    expect(pathOf('bc').getAttribute('marker-end')).toBe(pathOf('ab').getAttribute('marker-end'));

    store.applyEdgeChanges([
      { type: 'remove', id: 'ab' },
      { type: 'remove', id: 'ac' },
    ]);
    expect(markers()).toHaveLength(1);
    store.removeEdge('bc');
    expect(markers()).toHaveLength(0);
  });

  it('applies the saved React-style edge style', () => {
    const { root } = mountEdges({
      nodes: [at('a', 0, 0), at('b', 300, 0)],
      edges: [{ id: 'ab', source: 'a', target: 'b', style: { stroke: 'red', strokeWidth: 3, strokeDasharray: '6 4' } }],
    });
    const style = root.querySelector('[data-edge-id="ab"] .naviiflow-edge-path')!.getAttribute('style')!;
    expect(style).toContain('stroke: red');
    expect(style).toContain('stroke-width: 3px');
    expect(style).toContain('stroke-dasharray: 6 4');
  });

  it('EdgeLabelRenderer puts HTML in the layer over the edges; pressing it is not a press on the edge or pane', () => {
    const { root, store } = mountEdges({
      nodes: [at('a', 0, 0), at('b', 300, 0)],
      edges: [{ id: 'ab', type: 'probe', source: 'a', target: 'b' }],
    });
    const button = root.querySelector('.naviiflow-edge-labels .edge-toolbar') as HTMLElement;
    expect(button).not.toBeNull();
    expect(button.dataset.zoom).toBe('1');
    // Solid's Portal hands the event to the edge that rendered it: starting with
    // nothing selected shows whether the edge's press handler ran.
    button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
    window.dispatchEvent(new PointerEvent('pointerup', {}));
    expect(store.selectedEdgeIds()).toEqual([]);

    store.setSelection({ nodes: ['a'] });
    button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
    window.dispatchEvent(new PointerEvent('pointerup', {}));
    expect(store.selectedNodeIds()).toEqual(['a']);
  });
});

describe('NodeResizer and NodeToolbar', () => {
  function BoxNode(props: NodeProps<{ label?: string }>) {
    return (
      <div class="box">
        <NodeResizer isVisible={props.selected} minWidth={20} minHeight={20} />
        <NodeToolbar>
          <button class="tb">{props.id}</button>
        </NodeToolbar>
        {props.data.label}
      </div>
    );
  }
  const TYPES: NodeTypes = { box: BoxNode };
  const box = (id: string, x: number, y: number) => ({
    id,
    type: 'box',
    position: { x, y },
    width: 100,
    height: 50,
    data: { label: id },
  });

  function mountBoxes(viewport = { x: 0, y: 0, zoom: 1 }) {
    const root = document.createElement('div');
    document.body.appendChild(root);
    const changes: string[] = [];
    const drags: string[] = [];
    let store!: FlowStore;
    dispose = render(() => {
      store = createFlowStore({ nodes: [box('a', 0, 0), box('b', 300, 0)], edges: [], viewport });
      return (
        <FlowCanvas
          store={store}
          nodeTypes={TYPES}
          onNodesChange={(cs) =>
            cs.forEach((c) => {
              if (c.type === 'dimensions' && c.resizing !== undefined)
                changes.push(`dim:${c.id}:${c.dimensions?.width}x${c.dimensions?.height}:${c.resizing}:${c.setAttributes ?? '-'}`);
              if (c.type === 'position') changes.push(`pos:${c.id}:${c.position?.x},${c.position?.y}`);
            })
          }
          onNodeDragStart={(_e, n) => drags.push(n.id)}
        />
      );
    }, root);
    const control = (nodeId: string, which: string) =>
      root.querySelector<HTMLElement>(`[data-node-id="${nodeId}"] [data-resize="${which}"]`);
    const drag = (el: Element, dx: number, dy: number) => {
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 0, clientY: 0 }));
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: dx, clientY: dy }));
      window.dispatchEvent(new PointerEvent('pointerup', { clientX: dx, clientY: dy }));
    };
    return { root, store, changes, drags, control, drag };
  }

  it('shows the lines and corner handles only while the node is selected', () => {
    const { root, store, control } = mountBoxes();
    expect(control('a', 'bottom-right')).toBeNull();
    store.setSelection({ nodes: ['a'] });
    expect(root.querySelectorAll('[data-node-id="a"] [data-resize]')).toHaveLength(8);
  });

  it('a corner resizes both ways and reports resizing changes; the node does not drag', () => {
    const { store, control, drag, changes, drags } = mountBoxes();
    store.setSelection({ nodes: ['a'] });
    drag(control('a', 'bottom-right')!, 30, 20);
    expect(store.getNode('a')).toMatchObject({ position: { x: 0, y: 0 }, width: 130, height: 70 });
    expect(changes).toEqual(['dim:a:130x70:true:true', 'dim:a:130x70:false:-']);
    expect(drags).toEqual([]);
    expect(store.selectedNodeIds()).toEqual(['a']);
  });

  it('the top-left corner moves the node and keeps the bottom-right corner in place', () => {
    const { store, control, drag, changes } = mountBoxes();
    store.setSelection({ nodes: ['a'] });
    drag(control('a', 'top-left')!, 10, 5);
    expect(store.getNode('a')).toMatchObject({ position: { x: 10, y: 5 }, width: 90, height: 45 });
    expect(changes[0]).toBe('pos:a:10,5');
  });

  it('a side line changes one dimension and says so in setAttributes', () => {
    const { store, control, drag, changes } = mountBoxes();
    store.setSelection({ nodes: ['a'] });
    drag(control('a', 'right')!, 25, 40);
    expect(store.getNode('a')).toMatchObject({ width: 125, height: 50 });
    expect(changes[0]).toBe('dim:a:125x50:true:width');
  });

  it('drags in screen pixels are divided by the zoom', () => {
    const { store, control, drag } = mountBoxes({ x: 0, y: 0, zoom: 2 });
    store.setSelection({ nodes: ['a'] });
    drag(control('a', 'bottom-right')!, 20, 20);
    expect(store.getNode('a')).toMatchObject({ width: 110, height: 60 });
  });

  it('NodeToolbar shows while its node is the only one selected', () => {
    const { root, store } = mountBoxes();
    const toolbars = () => [...root.querySelectorAll('.naviiflow-node-toolbars .naviiflow-node-toolbar')].map((t) => t.textContent);
    expect(toolbars()).toEqual([]);
    store.setSelection({ nodes: ['a'] });
    expect(toolbars()).toEqual(['a']);
    const t = root.querySelector<HTMLElement>('.naviiflow-node-toolbar')!;
    expect(t.style.transform).toBe('translate(50px, -10px) translate(-50%, -100%)');
    store.setSelection({ nodes: ['a', 'b'] });
    expect(toolbars()).toEqual([]);
  });

  it('pressing the toolbar does not drag or re-select the node', () => {
    const { root, store, drags } = mountBoxes();
    store.setSelection({ nodes: ['a'] });
    const button = root.querySelector('.naviiflow-node-toolbar .tb')!;
    button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 0, clientY: 0 }));
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 40, clientY: 40 }));
    window.dispatchEvent(new PointerEvent('pointerup', {}));
    expect(store.getNode('a')?.position).toEqual({ x: 0, y: 0 });
    expect(drags).toEqual([]);
    expect(store.selectedNodeIds()).toEqual(['a']);
  });
});

describe('MiniMap', () => {
  const sized = (id: string, x: number, y: number) => ({
    id,
    type: 'label',
    position: { x, y },
    width: 100,
    height: 50,
    data: { label: id },
  });

  function mountMap(opts: { pannable?: boolean; zoomable?: boolean } = {}) {
    const root = document.createElement('div');
    document.body.appendChild(root);
    const clicks: string[] = [];
    let store!: FlowStore;
    dispose = render(() => {
      store = createFlowStore({ nodes: [sized('a', 0, 0), sized('b', 300, 0)], edges: [] });
      return (
        <FlowCanvas store={store} nodeTypes={NODE_TYPES}>
          <MiniMap
            {...opts}
            nodeColor={(n) => (n.id === 'a' ? 'red' : 'blue')}
            maskColor="rgba(0,0,0,0.5)"
            onNodeClick={(_e, n) => clicks.push(n.id)}
          />
        </FlowCanvas>
      );
    }, root);
    const svg = root.querySelector('.naviiflow-minimap-svg')!;
    return { root, store, svg, clicks };
  }

  const wheel = (deltaY: number, clientX: number, clientY: number) =>
    new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY, clientX, clientY });

  it('draws a rectangle per node, coloured by the function, marking the selected one', () => {
    const { root, store } = mountMap();
    const rects = () => [...root.querySelectorAll<SVGRectElement>('.naviiflow-minimap-node')];
    expect(rects().map((r) => [r.getAttribute('data-node-id'), r.getAttribute('x'), r.getAttribute('width'), r.style.fill])).toEqual([
      ['a', '0', '100', 'red'],
      ['b', '300', '100', 'blue'],
    ]);
    store.setSelection({ nodes: ['b'] });
    expect(rects()[1].classList.contains('selected')).toBe(true);
    store.moveNode('a', { x: 40, y: 10 });
    expect(rects()[0].getAttribute('x')).toBe('40');
    expect(root.querySelector('.naviiflow-minimap-mask')!.getAttribute('d')).toMatch(/zM0,0h0v0h0z$/);
    // The visible area as its own rectangle, following the view (the canvas has no size here).
    const area = () => ['x', 'y', 'width', 'height'].map((a) => root.querySelector('.naviiflow-minimap-viewport')!.getAttribute(a));
    expect(area()).toEqual(['0', '0', '0', '0']);
    store.setViewport({ x: -100, y: 50, zoom: 2 });
    expect(area()).toEqual(['50', '-25', '0', '0']);
  });

  it('showEdges: a line per edge between its handles (none by default); nodes behind the edges under them', () => {
    const root = document.createElement('div');
    document.body.appendChild(root);
    let store!: FlowStore;
    const graph = (): FlowSnapshot => ({
      nodes: [{ ...sized('g', -50, -50), zIndex: -1 }, sized('a', 0, 0), sized('b', 300, 0)],
      edges: [
        { id: 'ab', source: 'a', sourceHandle: 'out', target: 'b', targetHandle: 'in' },
        { id: 'hid', source: 'a', sourceHandle: 'out', target: 'b', targetHandle: 'in', hidden: true },
      ],
    });
    const [edges, setEdges] = createSignal(false);
    dispose = render(() => {
      store = createFlowStore(graph());
      return (
        <FlowCanvas store={store} nodeTypes={NODE_TYPES}>
          <MiniMap showEdges={edges()} edgeColor="lime" edgeStrokeWidth={2} />
        </FlowCanvas>
      );
    }, root);
    const order = () =>
      [...root.querySelectorAll('.naviiflow-minimap-node, .naviiflow-minimap-edge')].map(
        (e) => e.getAttribute('data-node-id') ?? `edge:${e.getAttribute('data-edge-id')}`,
      );
    // Off (the default): no edges, the nodes in their order.
    expect(order()).toEqual(['g', 'a', 'b']);
    setEdges(true);
    flush();
    // On: the node behind the edges first, then the edge (not the hidden one), then the others.
    expect(order()).toEqual(['g', 'edge:ab', 'a', 'b']);
    const edge = root.querySelector<SVGGElement>('.naviiflow-minimap-edge')!;
    expect(edge.style.stroke).toBe('lime');
    expect(edge.querySelectorAll('circle')).toHaveLength(2);
    const line = edge.querySelector('line')!;
    // From a's side to b's: the line follows the nodes.
    expect(Number(line.getAttribute('x1'))).toBeLessThan(Number(line.getAttribute('x2')));
    store.moveNode('b', { x: 600, y: 0 });
    flush();
    expect(Number(root.querySelector('.naviiflow-minimap-edge line')!.getAttribute('x2'))).toBeGreaterThanOrEqual(600);
  });

  it('pannable: dragging moves the view the same world distance as the pointer', () => {
    const { store, svg } = mountMap({ pannable: true });
    svg.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 0, clientY: 0 }));
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 10, clientY: 0 }));
    window.dispatchEvent(new PointerEvent('pointerup', {}));
    // content 400 x 50 in 200 x 150 with 5 px padding: 2.1333 world units per minimap pixel
    expect(store.viewport().x).toBeCloseTo(-21.333, 2);
    expect(store.viewport().y).toBe(0);
  });

  it('not pannable: dragging the minimap moves nothing (not even the canvas behind it)', () => {
    const { store, svg } = mountMap();
    store.setSelection({ nodes: ['a'] });
    svg.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 0, clientY: 0 }));
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 40, clientY: 30 }));
    window.dispatchEvent(new PointerEvent('pointerup', {}));
    expect(store.viewport()).toEqual({ x: 0, y: 0, zoom: 1 });
    expect(store.selectedNodeIds()).toEqual(['a']);
  });

  it('zoomable: the wheel zooms around the canvas centre and the canvas does not zoom too', () => {
    const { store, svg } = mountMap({ zoomable: true });
    svg.dispatchEvent(wheel(-100, 120, 80));
    // canvas is 0 x 0 in happy-dom, so the centre is (0, 0) and x / y stay 0;
    // the canvas's own wheel handler would have zoomed again around (120, 80).
    expect(store.viewport().zoom).toBeCloseTo(Math.pow(2, 0.2), 10);
    expect(store.viewport().x).toBeCloseTo(0, 10);
    expect(store.viewport().y).toBeCloseTo(0, 10);
  });

  it('not zoomable: the wheel over the minimap does nothing', () => {
    const { store, svg } = mountMap();
    svg.dispatchEvent(wheel(-100, 120, 80));
    expect(store.viewport()).toEqual({ x: 0, y: 0, zoom: 1 });
  });

  it('onNodeClick hands over a copy of the node', () => {
    const { root, clicks } = mountMap();
    root.querySelector('.naviiflow-minimap-node[data-node-id="b"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(clicks).toEqual(['b']);
  });
});

describe('canvas options, events and hooks an app built on React Flow relies on', () => {
  const sized = (id: string, x: number, y: number) => ({
    id,
    type: 'label',
    position: { x, y },
    width: 100,
    height: 50,
    data: { label: id },
  });
  const wheelEvent = (deltaY: number, ctrlKey = false) => {
    const e = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY });
    Object.defineProperty(e, 'ctrlKey', { value: ctrlKey });
    return e;
  };

  function mountWith(props: Record<string, unknown>, children?: () => unknown) {
    const root = document.createElement('div');
    document.body.appendChild(root);
    let store!: FlowStore;
    let instance!: NaviiFlowInstance;
    dispose = render(() => {
      store = createFlowStore({
        nodes: [sized('a', 0, 0), sized('b', 300, 0), sized('c', 0, 300)],
        edges: [{ id: 'ab', source: 'a', sourceHandle: 'out', target: 'b', targetHandle: 'in' }],
      });
      return (
        <FlowCanvas store={store} nodeTypes={NODE_TYPES} onInit={(i) => (instance = i)} {...props}>
          {children?.() as never}
        </FlowCanvas>
      );
    }, root);
    return { root, store, instance: () => instance, pane: root.querySelector('.naviiflow-container')! };
  }

  it('zoomOnScroll={false}: the plain wheel does nothing, Ctrl + wheel (pinch) still zooms', () => {
    const { store, pane } = mountWith({ zoomOnScroll: false });
    pane.dispatchEvent(wheelEvent(-100));
    expect(store.viewport().zoom).toBe(1);
    pane.dispatchEvent(wheelEvent(-100, true));
    expect(store.viewport().zoom).toBeGreaterThan(1);
  });

  it('minZoom / maxZoom bound the wheel (defaults 0.5 and 2)', () => {
    const { store, pane } = mountWith({});
    for (let i = 0; i < 50; i++) pane.dispatchEvent(wheelEvent(-200));
    expect(store.viewport().zoom).toBe(2);
    const other = mountWith({ minZoom: 0.1 });
    for (let i = 0; i < 80; i++) other.pane.dispatchEvent(wheelEvent(200));
    expect(other.store.viewport().zoom).toBeCloseTo(0.1, 10);
  });

  it('onInit hands over the instance; viewport moves with a duration animate and settle', async () => {
    const { store, instance } = mountWith({});
    expect(instance()).toBeDefined();
    const done = instance().setViewport({ x: 100, y: 0, zoom: 1 }, { duration: 60 });
    await new Promise((r) => setTimeout(r, 20));
    expect(store.viewport().x).toBeGreaterThan(0);
    expect(store.viewport().x).toBeLessThan(100);
    expect(await done).toBe(true);
    expect(store.viewport()).toEqual({ x: 100, y: 0, zoom: 1 });
  });

  it('a person grabbing the canvas stops an animation (it settles false)', async () => {
    const { instance, pane } = mountWith({});
    const done = instance().setViewport({ x: 500, y: 0, zoom: 1 }, { duration: 500 });
    await new Promise((r) => setTimeout(r, 20));
    pane.dispatchEvent(wheelEvent(-10));
    expect(await done).toBe(false);
  });

  it('connectionRadius: releasing near a handle connects to it; too far, or an inert one, does not', async () => {
    const { store, root } = mountWith({ connectionRadius: 40, connectionMode: 'loose' });
    await new Promise((r) => setTimeout(r, 40)); // handles measured (0×0 at each node corner in happy-dom)
    const from = root.querySelector('[data-node-id="a"] [data-handle-id="out"]')!;
    const release = (x: number, y: number) => {
      from.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 0, clientY: 0 }));
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y }));
      const closest = root.querySelector('.naviiflow-handle-closest');
      window.dispatchEvent(new PointerEvent('pointerup', { clientX: x, clientY: y }));
      return closest;
    };
    // c's handles sit at (0, 300); 30 px away
    const closest = release(20, 280);
    expect(closest?.closest('[data-node-id]')?.getAttribute('data-node-id')).toBe('c');
    expect(store.edges.map((e) => `${e.source}->${e.target}:${e.targetHandle}`)).toContain('a->c:in');
    const count = store.edges.length;
    release(60, 260); // ~72 px away from c's handles: too far
    expect(store.edges.length).toBe(count);
  });

  it('connectionRadius never picks a handle with isConnectable={false}, even the nearest one', async () => {
    function InertOnly() {
      return (
        <div>
          <Handle type="source" position="top" id="inert" isConnectable={false} />
        </div>
      );
    }
    const { store, root } = mountWith({
      connectionRadius: 40,
      connectionMode: 'loose',
      nodeTypes: { ...NODE_TYPES, inert: InertOnly },
    });
    store.addNode({ id: 'x', type: 'inert', position: { x: 600, y: 600 }, width: 10, height: 10, data: {} });
    await new Promise((r) => setTimeout(r, 40));
    const from = root.querySelector('[data-node-id="a"] [data-handle-id="out"]')!;
    from.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 0, clientY: 0 }));
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 605, clientY: 600 }));
    expect(root.querySelector('.naviiflow-handle-closest')).toBeNull();
    window.dispatchEvent(new PointerEvent('pointerup', { clientX: 605, clientY: 600 }));
    expect(store.edges.some((e) => e.target === 'x')).toBe(false);
  });

  it('double-click and right-click events reach the app with copies of what was hit', () => {
    const log: string[] = [];
    const { root, store } = mountWith({
      onNodeDoubleClick: (_e: MouseEvent, n: { id: string }) => log.push(`dbl-node:${n.id}`),
      onEdgeDoubleClick: (_e: MouseEvent, ed: { id: string }) => log.push(`dbl-edge:${ed.id}`),
      onNodeContextMenu: (_e: MouseEvent, n: { id: string }) => log.push(`menu-node:${n.id}`),
      onSelectionContextMenu: (_e: MouseEvent, ns: { id: string }[]) => log.push(`menu-selection:${ns.map((n) => n.id).join(',')}`),
      onEdgeContextMenu: (_e: MouseEvent, ed: { id: string }) => log.push(`menu-edge:${ed.id}`),
      onPaneContextMenu: () => log.push('menu-pane'),
    });
    const nodeA = root.querySelector('[data-node-id="a"] .label')!;
    const edge = root.querySelector('[data-edge-id="ab"] .naviiflow-edge-hit')!;
    nodeA.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    edge.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    nodeA.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
    store.setSelection({ nodes: ['a', 'b'] });
    nodeA.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
    edge.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
    root.querySelector('.naviiflow-container')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
    expect(log).toEqual(['dbl-node:a', 'dbl-edge:ab', 'menu-node:a', 'menu-selection:a,b', 'menu-edge:ab', 'menu-pane']);
  });

  it('useNodesInitialized turns true once every node is measured; useUpdateNodeInternals re-measures', async () => {
    let initialized!: () => boolean;
    let update!: (ids: string | string[]) => void;
    function Probe() {
      initialized = useNodesInitialized();
      update = useUpdateNodeInternals();
      return null;
    }
    const { store } = mountWith({}, () => <Probe />);
    // happy-dom measures every element as 0 × 0, so nothing counts as measured yet
    expect(initialized()).toBe(false);
    for (const id of ['a', 'b', 'c']) store.setNodeMeasured(id, { width: 100, height: 50 });
    expect(initialized()).toBe(true);
    store.setHandleBounds('a', []);
    update('a');
    await new Promise((r) => setTimeout(r, 40));
    expect(store.getHandleBounds('a').length).toBeGreaterThan(0);
  });

  it('Background draws its pattern scaled by the zoom', () => {
    const { root, store } = mountWith({}, () => <Background gap={20} size={2} color="red" />);
    const circle = () => root.querySelector('.naviiflow-background circle')!;
    expect(circle().getAttribute('r')).toBe('1');
    expect(root.querySelector<SVGElement>('.naviiflow-background')!.style.getPropertyValue('--naviiflow-background-pattern-color')).toBe(
      'red',
    );
    store.setViewport({ x: 0, y: 0, zoom: 2 });
    expect(circle().getAttribute('r')).toBe('2');
    expect(root.querySelector('.naviiflow-background pattern')!.getAttribute('width')).toBe('40');
    expect(root.querySelector('.naviiflow-grid')).toBeNull();
  });

  it('colorMode picks the theme class; class and style pass through', () => {
    const light = mountWith({});
    expect(light.pane.classList.contains('naviiflow-light')).toBe(true);
    const darkOne = mountWith({ colorMode: 'dark', class: 'mine', style: { 'background-color': 'pink' } });
    expect(darkOne.pane.classList.contains('naviiflow-dark')).toBe(true);
    expect(darkOne.pane.classList.contains('mine')).toBe(true);
    expect((darkOne.pane as HTMLElement).style.backgroundColor).toBe('pink');
  });
});

describe('nodrag / nopan / nowheel', () => {
  function FieldNode(props: NodeProps<{ label?: string }>) {
    return (
      <div class="field-node">
        <span class="grip">{props.id}</span>
        <textarea class="nodrag nowheel" />
      </div>
    );
  }
  function mountField() {
    const root = document.createElement('div');
    document.body.appendChild(root);
    let store!: FlowStore;
    dispose = render(() => {
      store = createFlowStore({ nodes: [{ id: 'a', type: 'field', position: { x: 0, y: 0 }, data: {} }], edges: [] });
      return (
        <FlowCanvas store={store} nodeTypes={{ field: FieldNode }}>
          <div class="panel-like nopan">panel</div>
        </FlowCanvas>
      );
    }, root);
    return { root, store };
  }
  const dragFrom = (el: Element) => {
    el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 0, clientY: 0 }));
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 40, clientY: 30 }));
    window.dispatchEvent(new PointerEvent('pointerup', {}));
  };

  it('nodrag: pressing a text field selects the node but does not drag it', () => {
    const { root, store } = mountField();
    dragFrom(root.querySelector('textarea')!);
    expect(store.selectedNodeIds()).toEqual(['a']);
    expect(store.getNode('a')?.position).toEqual({ x: 0, y: 0 });
    dragFrom(root.querySelector('.grip')!);
    expect(store.getNode('a')?.position).toEqual({ x: 40, y: 30 });
  });

  it('nopan: pressing there neither pans nor clears the selection', () => {
    const { root, store } = mountField();
    store.setSelection({ nodes: ['a'] });
    dragFrom(root.querySelector('.panel-like')!);
    expect(store.viewport()).toEqual({ x: 0, y: 0, zoom: 1 });
    expect(store.selectedNodeIds()).toEqual(['a']);
  });

  it('nowheel: the wheel over the element is not taken by the canvas', () => {
    const { root, store } = mountField();
    const e = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -100 });
    root.querySelector('textarea')!.dispatchEvent(e);
    expect(store.viewport().zoom).toBe(1);
    expect(e.defaultPrevented).toBe(false);
  });
});

describe('edges to handles that do not exist', () => {
  function Bare() {
    return <div class="bare">no handles</div>;
  }
  it('are not drawn once the node is measured (as React Flow), with one warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const root = document.createElement('div');
    document.body.appendChild(root);
    let store!: FlowStore;
    dispose = render(() => {
      store = createFlowStore({
        nodes: [
          { id: 'a', type: 'label', position: { x: 0, y: 0 }, width: 100, height: 50, data: {} },
          { id: 'n', type: 'bare', position: { x: 300, y: 0 }, width: 100, height: 50, data: {} },
        ],
        edges: [
          { id: 'ok', source: 'a', sourceHandle: 'out', target: 'a', targetHandle: 'in' },
          { id: 'to-bare', source: 'a', sourceHandle: 'out', target: 'n', targetHandle: 'left' },
          { id: 'wrong-id', source: 'a', sourceHandle: 'nope', target: 'a', targetHandle: 'in' },
        ],
      });
      return <FlowCanvas store={store} nodeTypes={{ ...NODE_TYPES, bare: Bare }} />;
    }, root);
    // before the handles are measured: drawn provisionally
    expect(root.querySelectorAll('.naviiflow-edge')).toHaveLength(3);
    await nextFrame();
    expect([...root.querySelectorAll('.naviiflow-edge')].map((e) => e.getAttribute('data-edge-id'))).toEqual(['ok']);
    // still in the data
    expect(store.edges.map((e) => e.id)).toEqual(['ok', 'to-bare', 'wrong-id']);
    store.moveNode('a', { x: 5, y: 5 });
    expect(warn.mock.calls.filter((c) => String(c[0]).includes('not drawn'))).toHaveLength(2);
  });
});

describe('snapToGrid', () => {
  function BoxNode(props: NodeProps<{ label?: string }>) {
    return (
      <div class="box">
        <NodeResizer isVisible={props.selected} minWidth={20} minHeight={20} />
        {props.data.label}
      </div>
    );
  }
  const TYPES: NodeTypes = { box: BoxNode };
  const box = (id: string, x: number, y: number) => ({ id, type: 'box', position: { x, y }, width: 100, height: 50, data: { label: id } });

  function mountSnapping(snap: boolean) {
    const root = document.createElement('div');
    document.body.appendChild(root);
    let store!: FlowStore;
    dispose = render(() => {
      store = createFlowStore({ nodes: [box('a', 0, 0), box('b', 300, 5)], edges: [] });
      return <FlowCanvas store={store} nodeTypes={TYPES} snapToGrid={snap} snapGrid={[16, 16]} />;
    }, root);
    const press = (el: Element, dx: number, dy: number) => {
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 0, clientY: 0 }));
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: dx, clientY: dy }));
      window.dispatchEvent(new PointerEvent('pointerup', { clientX: dx, clientY: dy }));
    };
    const nodeEl = (id: string) => root.querySelector(`.naviiflow-node[data-node-id="${id}"] .box`)!;
    return { root, store, press, nodeEl };
  }

  it('a drag puts the grabbed node on the grid and moves the selection by the same step', () => {
    const { store, press, nodeEl } = mountSnapping(true);
    store.setSelection({ nodes: ['a', 'b'] });
    press(nodeEl('a'), 21, 7);
    expect(store.getNode('a')?.position).toEqual({ x: 16, y: 0 });
    // b was off the grid (y 5) and keeps its place in the group.
    expect(store.getNode('b')?.position).toEqual({ x: 316, y: 5 });
  });

  it('without snapToGrid the drag follows the pointer', () => {
    const { store, press, nodeEl } = mountSnapping(false);
    press(nodeEl('a'), 21, 7);
    expect(store.getNode('a')?.position).toEqual({ x: 21, y: 7 });
  });

  it('a resize puts the dragged sides on the grid', () => {
    const { root, store, press } = mountSnapping(true);
    store.setSelection({ nodes: ['a'] });
    const corner = root.querySelector('[data-node-id="a"] [data-resize="bottom-right"]')!;
    press(corner, 25, 3);
    // Right side 100 + 25 = 125 -> 128, bottom 50 + 3 = 53 -> 48.
    expect(store.getNode('a')).toMatchObject({ position: { x: 0, y: 0 }, width: 128, height: 48 });
  });
});

describe('what a person may do (nodesDraggable / nodesConnectable / elementsSelectable / deleteKeyCode / zoomOnDoubleClick)', () => {
  type Opts = Partial<{
    nodesDraggable: boolean;
    nodesConnectable: boolean;
    elementsSelectable: boolean;
    deleteKeyCode: string | string[] | null;
    zoomOnDoubleClick: boolean;
    panOnDrag: boolean | number[];
    selectionOnDrag: boolean;
  }>;
  function mountWith(snapshot: FlowSnapshot, opts: Opts) {
    const root = document.createElement('div');
    document.body.appendChild(root);
    let store!: FlowStore;
    dispose = render(() => {
      store = createFlowStore(snapshot);
      return <FlowCanvas store={store} nodeTypes={NODE_TYPES} {...opts} />;
    }, root);
    const at = (el: EventTarget, type: string, init: PointerEventInit = {}) =>
      el.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, ...init }));
    const drag = (id: string, dx: number, dy: number) => {
      const el = root.querySelector(`.naviiflow-node[data-node-id="${id}"] .label`)!;
      at(el, 'pointerdown', { clientX: 0, clientY: 0 });
      at(window, 'pointermove', { clientX: dx, clientY: dy });
      at(window, 'pointerup', { clientX: dx, clientY: dy });
    };
    const key = (k: string) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k }));
    return { root, store, drag, key, at };
  }
  const two = (): FlowSnapshot => ({ nodes: [node('a', 'label'), { ...node('b', 'label'), position: { x: 300, y: 0 } }], edges: [] });

  it('nodesDraggable={false}: a press still selects, but nothing moves', () => {
    const { store, drag } = mountWith(two(), { nodesDraggable: false });
    drag('a', 40, 20);
    expect(store.getNode('a')?.position).toEqual({ x: 0, y: 0 });
    expect(store.selectedNodeIds()).toEqual(['a']);
  });

  it('a press on a node that cannot move pans the view, as on empty space', () => {
    const { store, drag } = mountWith(two(), { nodesDraggable: false, elementsSelectable: false });
    drag('a', 40, 20);
    expect(store.getNode('a')?.position).toEqual({ x: 0, y: 0 });
    expect(store.viewport()).toMatchObject({ x: 40, y: 20 });
  });

  it('…but not when the left button does not pan, or a left drag draws a selection box', () => {
    for (const opts of [{ panOnDrag: [1] }, { panOnDrag: false }, { selectionOnDrag: true }]) {
      const { store, drag } = mountWith(two(), { nodesDraggable: false, ...opts });
      drag('a', 40, 20);
      expect(store.viewport(), JSON.stringify(opts)).toMatchObject({ x: 0, y: 0 });
      dispose?.();
      dispose = undefined;
    }
  });

  it("a node's own draggable wins over the canvas's", () => {
    const snapshot = two();
    snapshot.nodes[0] = { ...snapshot.nodes[0], draggable: true };
    const { store, drag } = mountWith(snapshot, { nodesDraggable: false });
    drag('a', 40, 20);
    expect(store.getNode('a')?.position).toEqual({ x: 40, y: 20 });
  });

  it('dragging a selection leaves its draggable: false nodes where they are', () => {
    const snapshot = two();
    snapshot.nodes[1] = { ...snapshot.nodes[1], draggable: false };
    const { store, drag } = mountWith(snapshot, {});
    store.setSelection({ nodes: ['a', 'b'] });
    drag('a', 40, 20);
    expect(store.getNode('a')?.position).toEqual({ x: 40, y: 20 });
    expect(store.getNode('b')?.position).toEqual({ x: 300, y: 0 });
  });

  it('elementsSelectable={false}: a press selects nothing (a drag still moves, as in React Flow)', () => {
    const { store, drag } = mountWith(two(), { elementsSelectable: false });
    drag('a', 10, 0);
    expect(store.selectedNodeIds()).toEqual([]);
    expect(store.getNode('a')?.position).toEqual({ x: 10, y: 0 });
  });

  it('nodesConnectable={false}: no handle starts or takes a line', () => {
    const { root, store } = mountWith(two(), { nodesConnectable: false });
    const out = handle(root, 'a', 'out');
    expect(out.classList.contains('naviiflow-handle-not-connectable')).toBe(true);
    pointer(out, 'pointerdown');
    expect(root.querySelector('.naviiflow-edge-draft')).toBeNull();
    pointer(handle(root, 'b', 'in'), 'pointerup');
    pointer(window, 'pointerup');
    expect(store.edges).toHaveLength(0);
  });

  it('deleteKeyCode={null} deletes nothing; deletable: false stays with the default keys', () => {
    const { store, key } = mountWith(two(), { deleteKeyCode: null });
    store.setSelection({ nodes: ['a'] });
    key('Delete');
    key('Backspace');
    expect(store.getNode('a')).toBeDefined();

    dispose?.();
    const snapshot = two();
    snapshot.nodes[0] = { ...snapshot.nodes[0], deletable: false };
    const second = mountWith(snapshot, {});
    second.store.setSelection({ nodes: ['a', 'b'] });
    second.key('Delete');
    expect(second.store.getNode('a')).toBeDefined();
    expect(second.store.getNode('b')).toBeUndefined();
  });

  it('a double click on empty space zooms in (by 2, Shift out), unless zoomOnDoubleClick={false}', async () => {
    const { root, store } = mountWith(two(), {});
    const pane = root.querySelector('.naviiflow-container')!;
    pane.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 100, clientY: 100 }));
    await new Promise((r) => setTimeout(r, 400));
    expect(store.viewport().zoom).toBe(2);

    dispose?.();
    const off = mountWith(two(), { zoomOnDoubleClick: false });
    off.root.querySelector('.naviiflow-container')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 400));
    expect(off.store.viewport().zoom).toBe(1);
  });
});

describe('listening to the store', () => {
  it('copies nothing for onNodesChange when no onNodesChange is given', () => {
    const { store } = mount({ nodes: [node('a', 'label')], edges: [] });
    const clone = vi.spyOn(globalThis, 'structuredClone');
    store.updateNodeData('a', { label: 'b' });
    expect(clone).not.toHaveBeenCalled();
    expect(store.getNode('a')?.data.label).toBe('b');
  });

  it('reports to onNodesChange when it is given', () => {
    const root = document.createElement('div');
    document.body.appendChild(root);
    let store!: FlowStore;
    const seen: NodeChange[][] = [];
    dispose = render(() => {
      store = createFlowStore({ nodes: [node('a', 'label')], edges: [] });
      return <FlowCanvas store={store} nodeTypes={NODE_TYPES} onNodesChange={(cs) => seen.push(cs)} />;
    }, root);
    store.updateNodeData('a', { label: 'b' });
    expect(seen).toEqual([[expect.objectContaining({ type: 'replace', id: 'a' })]]);
  });
});

describe('hideOffscreenElements', () => {
  const at = (id: string, x: number, y: number, extra: Record<string, unknown> = {}) => ({
    id,
    type: 'label',
    position: { x, y },
    width: 100,
    height: 50,
    data: { label: id },
    ...extra,
  });
  const link = (id: string, source: string, target: string) => ({ id, source, sourceHandle: 'out', target, targetHandle: 'in' });

  function mountCulling(on: boolean | undefined) {
    // happy-dom has no layout: give the canvas an 800 × 600 screen.
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
    const root = document.createElement('div');
    document.body.appendChild(root);
    let store!: FlowStore;
    dispose = render(() => {
      store = createFlowStore({
        nodes: [
          at('near', 0, 0),
          at('far', 5000, 0),
          at('far2', 5300, 0),
          at('farSelected', 5000, 200, { selected: true }),
          at('farPinned', 5000, 400, { cullable: false }),
        ],
        edges: [link('nearFar', 'near', 'far'), link('farFar', 'far', 'far2')],
        viewport: { x: 0, y: 0, zoom: 1 },
      });
      return <FlowCanvas store={store} nodeTypes={NODE_TYPES} hideOffscreenElements={on} />;
    }, root);
    const culled = () =>
      [...root.querySelectorAll<HTMLElement | SVGElement>('.naviiflow-culled')].map((el) => el.dataset.nodeId ?? el.dataset.edgeId).sort();
    return { root, store, culled };
  }

  it('hides what lies outside the screen and its margin, but not what is selected or cullable: false', async () => {
    const { culled } = mountCulling(true);
    await nextFrame();
    // nearFar spans the screen, so it stays; farFar lies wholly outside.
    expect(culled()).toEqual(['far', 'far2', 'farFar']);
  });

  it('hides nothing by default', async () => {
    const { culled } = mountCulling(undefined);
    await nextFrame();
    expect(culled()).toEqual([]);
  });

  it('follows the screen once it leaves the margin', async () => {
    const { store, culled } = mountCulling(true);
    await nextFrame();
    store.setViewport({ x: -300, y: 0, zoom: 1 }); // still inside the margin
    expect(culled()).toEqual(['far', 'far2', 'farFar']);
    store.setViewport({ x: -4800, y: 0, zoom: 1 }); // now around the far nodes
    expect(culled()).toEqual(['near']);
  });

  it('keeps what it hides while the view is being dragged, and catches up on release', async () => {
    const { root, culled } = mountCulling(true);
    await nextFrame();
    const pane = root.querySelector<HTMLElement>('.naviiflow-container')!;
    const at = (el: EventTarget, type: string, x: number) =>
      el.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, clientX: x, clientY: 0 }));
    at(pane, 'pointerdown', 0);
    at(window, 'pointermove', -4800); // the screen is now around the far nodes
    expect(culled()).toEqual(['far', 'far2', 'farFar']);
    at(window, 'pointerup', -4800);
    expect(culled()).toEqual(['near']);
  });

  it('never hides a selected edge', async () => {
    const { store, culled } = mountCulling(true);
    await nextFrame();
    // Selecting only the edge also unselects farSelected, which is then hidden like the others.
    store.setSelection({ edges: ['farFar'] });
    expect(culled()).toEqual(['far', 'far2', 'farSelected']);
  });

  it('never hides the node that holds focus', async () => {
    const { root, culled } = mountCulling(true);
    await nextFrame();
    const inside = root.querySelector('.naviiflow-node[data-node-id="far"] .label')!;
    inside.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(culled()).toEqual(['far2', 'farFar']);
    inside.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(culled()).toEqual(['far', 'far2', 'farFar']);
  });
});

describe('handing the canvas another store', () => {
  it('measures, listens and gives an instance for the new store (same node ids)', async () => {
    const graph = (): FlowSnapshot => ({
      nodes: [node('a', 'label'), { ...node('b', 'label'), position: { x: 300, y: 0 } }],
      edges: [{ id: 'ab', source: 'a', sourceHandle: 'out', target: 'b', targetHandle: 'in' }],
    });
    const first = createFlowStore(graph());
    const [store, setStore] = createSignal(first);
    const instances: NaviiFlowInstance[] = [];
    const changes: string[] = [];
    const root = document.createElement('div');
    document.body.appendChild(root);
    dispose = render(
      () => (
        <FlowCanvas
          store={store()}
          nodeTypes={NODE_TYPES}
          onInit={(i) => instances.push(i)}
          onNodesChange={(cs) => cs.forEach((c) => changes.push(`${c.type}:${c.type === 'add' ? c.item.id : c.id}`))}
        />
      ),
      root,
    );
    await nextFrame();
    expect(first.hasHandleBounds('a')).toBe(true);

    const second = createFlowStore(graph());
    setStore(second);
    flush();
    await nextFrame();
    // Measured for the new store, not left with no handles (edges drawn from guessed ends).
    expect(second.hasHandleBounds('a')).toBe(true);
    expect(second.hasHandleBounds('b')).toBe(true);
    // onInit again, with an instance that works on the new store.
    expect(instances).toHaveLength(2);
    instances[1].setNodes((ns) => ns.map((n) => (n.id === 'a' ? { ...n, position: { x: 5, y: 5 } } : n)));
    expect(second.getNode('a')?.position).toEqual({ x: 5, y: 5 });
    expect(first.getNode('a')?.position).toEqual({ x: 0, y: 0 });
    // Changes to the new store are reported; the old one is no longer listened to.
    changes.length = 0;
    second.moveNode('b', { x: 1, y: 1 });
    first.moveNode('b', { x: 2, y: 2 });
    expect(changes).toEqual(['position:b']);
  });
});

describe('events', () => {
  const at = (id: string, x: number, y: number) => ({ ...node(id, 'label'), position: { x, y } });
  function mountEvents(extra: Record<string, unknown> = {}) {
    const root = document.createElement('div');
    document.body.appendChild(root);
    const log: string[] = [];
    let store!: FlowStore;
    let instance!: NaviiFlowInstance;
    dispose = render(() => {
      store = createFlowStore({
        nodes: [at('a', 0, 0), at('b', 300, 0), at('c', 600, 0)],
        edges: [
          { id: 'ab', source: 'a', sourceHandle: 'out', target: 'b', targetHandle: 'in' },
          { id: 'bc', source: 'b', sourceHandle: 'out', target: 'c', targetHandle: 'in' },
        ],
      });
      return (
        <FlowCanvas
          store={store}
          nodeTypes={NODE_TYPES}
          onInit={(i) => (instance = i)}
          onNodeClick={(_e, n) => log.push(`nodeClick:${n.id}`)}
          onEdgeClick={(_e, ed) => log.push(`edgeClick:${ed.id}`)}
          onPaneClick={() => log.push('paneClick')}
          onNodeDrag={(e, n, all) => log.push(`drag:${e.type}:${n.id}:${all.map((x) => x.id).join(',')}`)}
          onMoveStart={(e, vp) => log.push(`moveStart:${e?.type}:${vp.x}`)}
          onMove={(e, vp) => log.push(`move:${e?.type}:${vp.x}`)}
          onMoveEnd={(e, vp) => log.push(`moveEnd:${e?.type ?? null}:${vp.x}`)}
          onNodeMouseEnter={(_e, n) => log.push(`enter:${n.id}`)}
          onNodeMouseLeave={(_e, n) => log.push(`leave:${n.id}`)}
          onEdgeMouseEnter={(_e, ed) => log.push(`enterEdge:${ed.id}`)}
          onEdgeMouseLeave={(_e, ed) => log.push(`leaveEdge:${ed.id}`)}
          onConnectStart={(_e, f) => log.push(`connectStart:${f.nodeId}.${f.handleId}:${f.handleType}`)}
          onConnectEnd={(_e, r) => log.push(`connectEnd:${r.connected}`)}
          onDelete={(d) => log.push(`delete:${d.nodes.map((n) => n.id).join(',')}|${d.edges.map((ed) => ed.id).join(',')}`)}
          onNodesDelete={(ns) => log.push(`nodesDelete:${ns.map((n) => n.id).join(',')}`)}
          onEdgesDelete={(es) => log.push(`edgesDelete:${es.map((ed) => ed.id).join(',')}`)}
          {...extra}
        />
      );
    }, root);
    const pane = root.querySelector<HTMLElement>('.naviiflow-container')!;
    const nodeEl = (id: string) => root.querySelector<HTMLElement>(`.naviiflow-node[data-node-id="${id}"]`)!;
    const edgeEl = (id: string) => root.querySelector<SVGElement>(`.naviiflow-edge[data-edge-id="${id}"]`)!;
    const press = (el: EventTarget, x = 0, y = 0) =>
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: x, clientY: y, pointerType: 'mouse' }));
    const moveTo = (x: number, y: number) =>
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, pointerType: 'mouse' }));
    const release = (x = 0, y = 0) => window.dispatchEvent(new PointerEvent('pointerup', { clientX: x, clientY: y, pointerType: 'mouse' }));
    const click = (el: EventTarget) => el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    return { root, store, log, pane, nodeEl, edgeEl, press, moveTo, release, click, instance: () => instance };
  }

  it('clicks on a node, an edge and empty space, but not the click that ends a drag or a pan', () => {
    const { log, pane, nodeEl, edgeEl, press, moveTo, release, click } = mountEvents();
    press(nodeEl('a'));
    release();
    click(nodeEl('a'));
    press(edgeEl('ab'));
    release();
    click(edgeEl('ab'));
    press(pane, 900, 900);
    release(900, 900);
    click(pane);
    expect(log.filter((l) => l.includes('Click'))).toEqual(['nodeClick:a', 'edgeClick:ab', 'paneClick']);

    log.length = 0;
    press(nodeEl('a'));
    moveTo(30, 0);
    release(30, 0);
    click(nodeEl('a'));
    press(pane, 900, 900);
    moveTo(950, 900);
    release(950, 900);
    click(pane);
    expect(log.filter((l) => l.includes('Click'))).toEqual([]);
  });

  it('onNodeDrag on each step of a drag, with the nodes that move together', () => {
    const { store, log, nodeEl, press, moveTo, release } = mountEvents();
    store.setSelection({ nodes: ['a', 'b'] });
    press(nodeEl('a'));
    moveTo(10, 0);
    moveTo(20, 0);
    release(20, 0);
    expect(log.filter((l) => l.startsWith('drag:'))).toEqual(['drag:pointermove:a:a,b', 'drag:pointermove:a:a,b']);
  });

  it('onMoveStart once, onMove on each step and onMoveEnd when a pan ends; nothing when the app moves the view', () => {
    const { store, log, pane, press, moveTo, release } = mountEvents();
    press(pane, 900, 900);
    moveTo(910, 900);
    moveTo(920, 900);
    release(920, 900);
    expect(log.filter((l) => l.startsWith('move'))).toEqual([
      'moveStart:pointermove:10',
      'move:pointermove:10',
      'move:pointermove:20',
      'moveEnd:pointerup:20',
    ]);
    log.length = 0;
    store.setViewport({ x: 5, y: 5, zoom: 1 });
    expect(log.filter((l) => l.startsWith('move'))).toEqual([]);
  });

  it('onMoveStart / onMove for the wheel, and onMoveEnd after a quiet spell', async () => {
    const { log, pane } = mountEvents();
    pane.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -100, clientX: 10, clientY: 10 }));
    pane.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -100, clientX: 10, clientY: 10 }));
    expect(log.filter((l) => l.startsWith('move')).map((l) => l.split(':').slice(0, 2).join(':'))).toEqual([
      'moveStart:wheel',
      'move:wheel',
      'move:wheel',
    ]);
    await new Promise((r) => setTimeout(r, 250));
    expect(log.filter((l) => l.startsWith('moveEnd')).map((l) => l.split(':')[1])).toEqual(['null']); // no event ends a wheel
  });

  it('onConnectStart / onConnectEnd, saying whether the line connected', () => {
    const { root, log, release } = mountEvents();
    const handleOf = (id: string, h: string) => root.querySelector(`[data-node-id="${id}"] [data-handle-id="${h}"]`)!;
    pointer(handleOf('a', 'out'), 'pointerdown');
    pointer(handleOf('c', 'in'), 'pointerup');
    release();
    pointer(handleOf('a', 'out'), 'pointerdown');
    release(5000, 5000);
    expect(log.filter((l) => l.startsWith('connect'))).toEqual([
      'connectStart:a.out:source',
      'connectEnd:true',
      'connectStart:a.out:source',
      'connectEnd:false',
    ]);
  });

  it('mouse enter / leave on nodes and edges', () => {
    const { log, nodeEl, edgeEl } = mountEvents();
    nodeEl('a').dispatchEvent(new MouseEvent('mouseenter'));
    nodeEl('a').dispatchEvent(new MouseEvent('mouseleave'));
    edgeEl('ab').dispatchEvent(new MouseEvent('mouseenter'));
    edgeEl('ab').dispatchEvent(new MouseEvent('mouseleave'));
    expect(log.filter((l) => /^(enter|leave)/.test(l))).toEqual(['enter:a', 'leave:a', 'enterEdge:ab', 'leaveEdge:ab']);
  });

  it('the delete key asks onBeforeDelete with the attached edges, then reports what went', async () => {
    const asked: string[] = [];
    const { store, log } = mountEvents({
      onBeforeDelete: (d: { nodes: { id: string }[]; edges: { id: string }[] }) => {
        asked.push(`${d.nodes.map((n) => n.id).join(',')}|${d.edges.map((e) => e.id).join(',')}`);
        return true;
      },
    });
    store.setSelection({ nodes: ['b'] });
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
    await Promise.resolve();
    expect(asked).toEqual(['b|ab,bc']);
    expect(store.nodeIds()).toEqual(['a', 'c']);
    expect(log.filter((l) => l.includes('elete'))).toEqual(['nodesDelete:b', 'edgesDelete:ab,bc', 'delete:b|ab,bc']);
  });

  it('onBeforeDelete can refuse, or narrow what goes (also for deleteElements, also when async)', async () => {
    let answer: unknown = false;
    const { store, log, instance } = mountEvents({ onBeforeDelete: () => answer });
    await instance().deleteElements({ nodes: [{ id: 'b' }] });
    expect(store.nodeIds()).toEqual(['a', 'b', 'c']);
    expect(log.filter((l) => l.includes('elete'))).toEqual([]);

    answer = Promise.resolve({ nodes: [], edges: [{ ...store.getEdge('ab')! }] });
    const result = await instance().deleteElements({ nodes: [{ id: 'b' }] });
    expect(store.nodeIds()).toEqual(['a', 'b', 'c']);
    expect(store.edges.map((e) => e.id)).toEqual(['bc']);
    expect(result.deletedEdges.map((e) => e.id)).toEqual(['ab']);
    expect(log.filter((l) => l.includes('elete'))).toEqual(['edgesDelete:ab', 'delete:|ab']);
  });
});

describe('hooks', () => {
  it('useNodes / useEdges / useStore follow the store, useOnSelectionChange and useKeyPress report', () => {
    const seen: Record<string, unknown> = {};
    const selections: string[][] = [];
    function Probe() {
      const nodes = useNodes();
      const edges = useEdges();
      const count = useStore((s) => s.nodeCount());
      const shift = useKeyPress(['Shift', 'Meta']);
      useOnSelectionChange({ onChange: (sel) => selections.push(sel.nodes.map((n) => n.id)) });
      return (
        <i
          class="probe"
          data-nodes={nodes()
            .map((n) => `${n.id}${n.selected ? '*' : ''}`)
            .join(',')}
          data-edges={edges()
            .map((e) => `${e.id}${e.selected ? '*' : ''}`)
            .join(',')}
          data-count={String(count())}
          data-shift={String(shift())}
        />
      );
    }
    const root = document.createElement('div');
    document.body.appendChild(root);
    let store!: FlowStore;
    dispose = render(() => {
      store = createFlowStore({
        nodes: [node('a', 'label'), node('b', 'label')],
        edges: [{ id: 'ab', source: 'a', sourceHandle: 'out', target: 'b', targetHandle: 'in' }],
      });
      return (
        <FlowCanvas store={store} nodeTypes={NODE_TYPES}>
          <Probe />
        </FlowCanvas>
      );
    }, root);
    const probe = () => {
      const el = root.querySelector<HTMLElement>('.probe')!;
      return { nodes: el.dataset.nodes, edges: el.dataset.edges, count: el.dataset.count, shift: el.dataset.shift };
    };
    seen.start = probe();
    store.setSelection({ nodes: ['b'], edges: ['ab'] });
    store.addNode({ id: 'c', type: 'label', position: { x: 0, y: 0 }, data: {} });
    flush();
    seen.after = probe();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', bubbles: true }));
    seen.down = probe().shift;
    document.body.dispatchEvent(new KeyboardEvent('keyup', { key: 'Shift', bubbles: true }));
    seen.up = probe().shift;
    expect(seen).toEqual({
      start: { nodes: 'a,b', edges: 'ab', count: '2', shift: 'false' },
      after: { nodes: 'a,b*,c', edges: 'ab*', count: '3', shift: 'false' },
      down: 'true',
      up: 'false',
    });
    expect(selections).toEqual([['b']]);
  });
});

describe('operations: keys, drag handle, scroll mode', () => {
  function mountOps(props: Record<string, unknown> = {}, nodes = [{ ...node('a', 'label'), position: { x: 0, y: 0 } }]) {
    const root = document.createElement('div');
    document.body.appendChild(root);
    let store!: FlowStore;
    dispose = render(() => {
      store = createFlowStore({ nodes, edges: [], viewport: { x: 0, y: 0, zoom: 1 } });
      return <FlowCanvas store={store} nodeTypes={NODE_TYPES} {...props} />;
    }, root);
    const key = (k: string, shiftKey = false) =>
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: k, shiftKey, bubbles: true }));
    return { root, store, key };
  }

  it('arrow keys move the selected nodes by 5 px, Shift by 20, a grid step when snapping; off with disableKeyboardA11y', () => {
    const { store, key } = mountOps();
    key('ArrowRight');
    expect(store.getNode('a')?.position).toEqual({ x: 0, y: 0 }); // nothing selected
    store.setSelection({ nodes: ['a'] });
    key('ArrowRight');
    key('ArrowDown', true);
    expect(store.getNode('a')?.position).toEqual({ x: 5, y: 20 });

    const snapping = mountOps({ snapToGrid: true, snapGrid: [16, 16] });
    snapping.store.setSelection({ nodes: ['a'] });
    snapping.key('ArrowLeft');
    expect(snapping.store.getNode('a')?.position).toEqual({ x: -16, y: 0 });

    const off = mountOps({ disableKeyboardA11y: true });
    off.store.setSelection({ nodes: ['a'] });
    off.key('ArrowRight');
    expect(off.store.getNode('a')?.position).toEqual({ x: 0, y: 0 });
  });

  it('with a dragHandle, only a press inside it drags the node', () => {
    const { root, store } = mountOps({}, [{ ...node('a', 'label'), position: { x: 0, y: 0 }, dragHandle: '.label' } as never]);
    const drag = (el: Element) => {
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 0, clientY: 0, pointerType: 'mouse' }));
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: 30, clientY: 10, pointerType: 'mouse' }));
      window.dispatchEvent(new PointerEvent('pointerup', { clientX: 30, clientY: 10, pointerType: 'mouse' }));
    };
    drag(root.querySelector('[data-node-id="a"] .selected')!);
    expect(store.getNode('a')?.position).toEqual({ x: 0, y: 0 });
    expect(store.selectedNodeIds()).toEqual(['a']); // still selected by the press
    drag(root.querySelector('[data-node-id="a"] .label')!);
    expect(store.getNode('a')?.position).toEqual({ x: 30, y: 10 });
  });

  it('panOnScrollMode keeps scrolling to one axis', () => {
    const wheel = (pane: Element, deltaX: number, deltaY: number) =>
      pane.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaX, deltaY }));
    const vertical = mountOps({ panOnScroll: true, panOnScrollMode: 'vertical' });
    wheel(vertical.root.querySelector('.naviiflow-container')!, 10, 20);
    expect(vertical.store.viewport()).toEqual({ x: 0, y: -20, zoom: 1 });
    const horizontal = mountOps({ panOnScroll: true, panOnScrollMode: 'horizontal' });
    wheel(horizontal.root.querySelector('.naviiflow-container')!, 0, 20); // a plain mouse wheel scrolls sideways
    expect(horizontal.store.viewport()).toEqual({ x: -20, y: 0, zoom: 1 });
    const free = mountOps({ panOnScroll: true });
    wheel(free.root.querySelector('.naviiflow-container')!, 10, 20);
    expect(free.store.viewport()).toEqual({ x: -10, y: -20, zoom: 1 });
  });
});

describe('operations: extents', () => {
  function mountExtent(props: Record<string, unknown>) {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
    const root = document.createElement('div');
    document.body.appendChild(root);
    let store!: FlowStore;
    let instance!: NaviiFlowInstance;
    dispose = render(() => {
      store = createFlowStore({
        nodes: [{ ...node('a', 'label'), position: { x: 0, y: 0 }, width: 100, height: 50 }],
        edges: [],
        viewport: { x: 0, y: 0, zoom: 1 },
      });
      return <FlowCanvas store={store} nodeTypes={NODE_TYPES} onInit={(i) => (instance = i)} {...props} />;
    }, root);
    const pane = root.querySelector<HTMLElement>('.naviiflow-container')!;
    const drag = (el: Element, toX: number, toY: number) => {
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 0, clientY: 0, pointerType: 'mouse' }));
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: toX, clientY: toY, pointerType: 'mouse' }));
      window.dispatchEvent(new PointerEvent('pointerup', { clientX: toX, clientY: toY, pointerType: 'mouse' }));
    };
    return { root, store, pane, drag, instance: () => instance };
  }
  const box: CoordinateExtent = [
    [0, 0],
    [300, 200],
  ];

  it('nodeExtent stops a dragged node at the border, and the arrow keys too', () => {
    const { root, store, drag } = mountExtent({ nodeExtent: box });
    drag(root.querySelector('[data-node-id="a"] .label')!, 500, -40);
    expect(store.getNode('a')?.position).toEqual({ x: 200, y: 0 });
    store.setSelection({ nodes: ['a'] });
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true, bubbles: true }));
    for (let i = 0; i < 10; i++)
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true, bubbles: true }));
    expect(store.getNode('a')?.position).toEqual({ x: 200, y: 150 });
  });

  it('translateExtent keeps a pan and the instance inside the area', async () => {
    const world: CoordinateExtent = [
      [0, 0],
      [1000, 1000],
    ];
    const { store, pane, drag, instance } = mountExtent({ translateExtent: world, minZoom: 0.1 });
    drag(pane, 300, 300); // would show world from (-300, -300)
    expect(store.viewport()).toEqual({ x: 0, y: 0, zoom: 1 });
    await instance().setViewport({ x: -5000, y: 0, zoom: 1 });
    expect(store.viewport()).toEqual({ x: -600, y: 0, zoom: 1 });
  });
});

describe('operations: auto-pan', () => {
  it('autoPanVelocity: nothing in the middle, up to the speed at the edge, nothing when not laid out', () => {
    expect(autoPanVelocity({ x: 200, y: 150 }, 400, 300, 15)).toEqual([0, 0]);
    expect(autoPanVelocity({ x: 0, y: 150 }, 400, 300, 15)).toEqual([15, 0]);
    expect(autoPanVelocity({ x: 380, y: 290 }, 400, 300, 15)).toEqual([-7.5, -11.25]);
    expect(autoPanVelocity({ x: 0, y: 0 }, 0, 0, 15)).toEqual([0, 0]);
  });

  function mountPan(props: Record<string, unknown> = {}) {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 400,
      bottom: 300,
      width: 400,
      height: 300,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect);
    const root = document.createElement('div');
    document.body.appendChild(root);
    let store!: FlowStore;
    dispose = render(() => {
      store = createFlowStore({
        nodes: [
          { ...node('a', 'label'), position: { x: 100, y: 100 } },
          { ...node('b', 'label'), position: { x: 100, y: 200 } },
        ],
        edges: [],
        viewport: { x: 0, y: 0, zoom: 1 },
      });
      return <FlowCanvas store={store} nodeTypes={NODE_TYPES} {...props} />;
    }, root);
    return { root, store };
  }
  const frames = () => new Promise((r) => setTimeout(r, 120));
  const at = (el: EventTarget, type: string, x: number, y: number) =>
    el.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y, pointerType: 'mouse' }));

  it('a node dragged to the edge pans the view and stays under the pointer; it stops on release', async () => {
    const ends: number[] = [];
    const { root, store } = mountPan({ onMoveEnd: (_e: Event | null, vp: { x: number }) => ends.push(vp.x) });
    at(root.querySelector('[data-node-id="a"] .label')!, 'pointerdown', 110, 110);
    at(window, 'pointermove', 395, 110);
    await frames();
    const vp = store.viewport();
    expect(vp.x).toBeLessThan(0);
    // The grabbed point (10, 10 into the node) is still under the pointer.
    expect(store.getNode('a')!.position.x + vp.x).toBeCloseTo(385, 6);
    at(window, 'pointerup', 395, 110);
    const stopped = store.viewport().x;
    await frames();
    expect(store.viewport().x).toBe(stopped);
    // The auto-pan was a move by the person: it ends with onMoveEnd, once.
    expect(ends).toEqual([stopped]);
  });

  it('the drag callbacks get the events themselves: the move, the last move while auto-panning, the release', async () => {
    const got: { name: string; e: Event | null }[] = [];
    const { root } = mountPan({
      onNodeDragStart: (e: Event) => got.push({ name: 'start', e }),
      onNodeDrag: (e: Event) => got.push({ name: 'drag', e }),
      onNodeDragStop: (e: Event) => got.push({ name: 'stop', e }),
      onMoveEnd: (e: Event | null) => got.push({ name: 'moveEnd', e }),
    });
    at(root.querySelector('[data-node-id="a"] .label')!, 'pointerdown', 110, 110);
    const move = new PointerEvent('pointermove', { bubbles: true, clientX: 395, clientY: 110, pointerType: 'mouse' });
    window.dispatchEvent(move);
    await frames();
    const up = new PointerEvent('pointerup', { bubbles: true, clientX: 395, clientY: 110, pointerType: 'mouse' });
    window.dispatchEvent(up);
    const drags = got.filter((g) => g.name === 'drag');
    expect(drags.length).toBeGreaterThan(1); // the move, then auto-pan steps
    expect(drags.every((g) => g.e === move)).toBe(true);
    expect(got.find((g) => g.name === 'start')!.e).toBe(move);
    expect(got.find((g) => g.name === 'stop')!.e).toBe(up);
    expect(got.find((g) => g.name === 'moveEnd')!.e).toBeNull(); // the auto-pan's end has no event of its own
  });

  it('a line drawn to the edge pans the view; autoPanOnNodeDrag false keeps a drag still', async () => {
    const { root, store } = mountPan();
    at(root.querySelector('[data-node-id="a"] [data-handle-id="out"]')!, 'pointerdown', 110, 110);
    at(window, 'pointermove', 5, 150);
    await frames();
    expect(store.viewport().x).toBeGreaterThan(0);
    at(window, 'pointerup', 5, 150);

    const off = mountPan({ autoPanOnNodeDrag: false });
    at(off.root.querySelector('[data-node-id="b"] .label')!, 'pointerdown', 110, 210);
    at(window, 'pointermove', 395, 210);
    await frames();
    expect(off.store.viewport().x).toBe(0);
    at(window, 'pointerup', 395, 210);
  });
});

describe('operations: reconnect', () => {
  function mountReconnect(props: Record<string, unknown>, edgeExtra: Record<string, unknown> = {}, moreEdges: FlowEdge[] = []) {
    const root = document.createElement('div');
    document.body.appendChild(root);
    const log: string[] = [];
    let store!: FlowStore;
    dispose = render(() => {
      store = createFlowStore({
        nodes: [node('a', 'label'), node('b', 'label'), node('c', 'label')],
        edges: [{ id: 'ab', source: 'a', sourceHandle: 'out', target: 'b', targetHandle: 'in', ...edgeExtra }, ...moreEdges],
      });
      return (
        <FlowCanvas
          store={store}
          nodeTypes={NODE_TYPES}
          onConnectStart={() => log.push('connectStart')}
          onReconnectStart={(_e, edge, end) => log.push(`start:${edge.id}:${end}`)}
          onReconnectEnd={(_e, edge, end, r) => log.push(`end:${edge.id}:${end}:${r.connected}`)}
          {...props}
        />
      );
    }, root);
    const anchors = () => [...root.querySelectorAll('.naviiflow-edge-reconnect')].map((c) => c.getAttribute('class')!.split('-').pop());
    const anchor = (end: string) => root.querySelector(`.naviiflow-edge-reconnect-${end}`)!;
    const handleOf = (id: string, h: string) => root.querySelector(`[data-node-id="${id}"] [data-handle-id="${h}"]`)!;
    return { root, store, log, anchors, anchor, handleOf };
  }

  it('shows pick-up areas only with onReconnect, and only on the ends that may move', () => {
    expect(mountReconnect({}).anchors()).toEqual([]);
    expect(mountReconnect({ onReconnect: () => {} }).anchors()).toEqual(['source', 'target']);
    expect(mountReconnect({ onReconnect: () => {} }, { reconnectable: 'target' }).anchors()).toEqual(['target']);
    expect(mountReconnect({ onReconnect: () => {}, edgesReconnectable: false }).anchors()).toEqual([]);
    expect(mountReconnect({ onReconnect: () => {}, edgesReconnectable: false }, { reconnectable: true }).anchors()).toEqual([
      'source',
      'target',
    ]);
  });

  it('dragging the target end onto another handle calls onReconnect; the app moves the edge', () => {
    const calls: string[] = [];
    const { store, log, anchor, handleOf } = mountReconnect({
      onReconnect: (old: FlowEdge, c: Connection) => {
        calls.push(`${old.id}->${c.source}.${c.sourceHandle}:${c.target}.${c.targetHandle}`);
        store.setEdges((es) => reconnectEdge(old, c, es));
      },
    });
    pointer(anchor('target'), 'pointerdown');
    pointer(handleOf('c', 'in'), 'pointerup');
    pointer(window, 'pointerup');
    expect(calls).toEqual(['ab->a.out:c.in']);
    expect(store.edges.map((e) => `${e.source}->${e.target}`)).toEqual(['a->c']);
    expect(log).toEqual(['start:ab:target', 'end:ab:target:true']);
  });

  it('in strict mode the moved source end only lands on a source handle; a miss reconnects nothing', () => {
    const calls: string[] = [];
    const { log, anchor, handleOf } = mountReconnect({
      onReconnect: (_old: FlowEdge, c: Connection) => calls.push(`${c.source}:${c.target}`),
    });
    pointer(anchor('source'), 'pointerdown');
    pointer(handleOf('c', 'in'), 'pointerup'); // a target handle: refused
    pointer(window, 'pointerup');
    pointer(anchor('source'), 'pointerdown');
    pointer(handleOf('c', 'out'), 'pointerup');
    pointer(window, 'pointerup');
    expect(calls).toEqual(['c:b']);
    expect(log).toEqual(['start:ab:source', 'end:ab:source:false', 'start:ab:source', 'end:ab:source:true']);
  });

  it('reconnectFromHandle: a press on an input with an edge in it picks that edge up; let go on another input moves it', () => {
    const calls: string[] = [];
    const { log, handleOf } = mountReconnect({
      reconnectFromHandle: true,
      onReconnect: (old: FlowEdge, c: Connection) => calls.push(`${old.id}->${c.source}.${c.sourceHandle}:${c.target}.${c.targetHandle}`),
    });
    pointer(handleOf('b', 'in'), 'pointerdown');
    pointer(handleOf('c', 'in'), 'pointerup');
    pointer(window, 'pointerup');
    expect(calls).toEqual(['ab->a.out:c.in']);
    expect(log).toEqual(['start:ab:target', 'end:ab:target:true']); // no new line was started
  });

  it('reconnectFromHandle: let go away from any handle, it says the edge did not connect (the app may take it off)', () => {
    const { log, handleOf } = mountReconnect({ reconnectFromHandle: true, onReconnect: () => {} });
    pointer(handleOf('b', 'in'), 'pointerdown');
    pointer(window, 'pointerup');
    expect(log).toEqual(['start:ab:target', 'end:ab:target:false']);
  });

  it('reconnectFromHandle with Shift on an output: all its edges are picked up, and moved to the output let go on', () => {
    const calls: string[] = [];
    const ac: FlowEdge = { id: 'ac', source: 'a', sourceHandle: 'out', target: 'c', targetHandle: 'in' };
    const { log, handleOf } = mountReconnect(
      {
        reconnectFromHandle: true,
        onReconnect: (old: FlowEdge, c: Connection) => calls.push(`${old.id}->${c.source}.${c.sourceHandle}:${c.target}.${c.targetHandle}`),
      },
      {},
      [ac],
    );
    handleOf('a', 'out').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, shiftKey: true }));
    pointer(handleOf('b', 'out'), 'pointerup');
    pointer(window, 'pointerup');
    expect(calls).toEqual(['ab->b.out:b.in', 'ac->b.out:c.in']);
    expect(log).toEqual(['start:ab:source', 'start:ac:source', 'end:ab:source:true', 'end:ac:source:true']);
  });

  it('with Shift on an output, let go away from any handle: each edge says it did not connect', () => {
    const ac: FlowEdge = { id: 'ac', source: 'a', sourceHandle: 'out', target: 'c', targetHandle: 'in' };
    const { log, handleOf } = mountReconnect({ reconnectFromHandle: true, onReconnect: () => {} }, {}, [ac]);
    handleOf('a', 'out').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, shiftKey: true }));
    pointer(window, 'pointerup');
    expect(log).toEqual(['start:ab:source', 'start:ac:source', 'end:ab:source:false', 'end:ac:source:false']);
  });

  it('without it, or on an input with no edge, or on an output, a press starts a new line as before', () => {
    expect(
      (() => {
        const { log, handleOf } = mountReconnect({ onReconnect: () => {} });
        pointer(handleOf('b', 'in'), 'pointerdown');
        pointer(window, 'pointerup');
        return log;
      })(),
    ).toEqual(['connectStart']);
    const { log, handleOf } = mountReconnect({ reconnectFromHandle: true, onReconnect: () => {} });
    pointer(handleOf('c', 'in'), 'pointerdown');
    pointer(window, 'pointerup');
    pointer(handleOf('a', 'out'), 'pointerdown');
    pointer(window, 'pointerup');
    expect(log).toEqual(['connectStart', 'connectStart']);
  });
});

describe('operations: the box around a box-selection', () => {
  function mountSel() {
    const root = document.createElement('div');
    document.body.appendChild(root);
    const log: string[] = [];
    let store!: FlowStore;
    dispose = render(() => {
      store = createFlowStore({
        nodes: [
          { ...node('a', 'label'), position: { x: 0, y: 0 }, width: 100, height: 50 },
          { ...node('b', 'label'), position: { x: 200, y: 100 }, width: 100, height: 50 },
          { ...node('c', 'label'), position: { x: 600, y: 600 }, width: 100, height: 50 },
        ],
        edges: [],
        viewport: { x: 0, y: 0, zoom: 1 },
      });
      return (
        <FlowCanvas
          store={store}
          nodeTypes={NODE_TYPES}
          selectionOnDrag
          onSelectionDragStart={(e, ns) => log.push(`selStart:${e.type}:${ns.map((n) => n.id).join(',')}`)}
          onSelectionDrag={(e) => log.push(`selDrag:${e.type}`)}
          onSelectionDragStop={(e, ns) => log.push(`selStop:${e.type}:${ns.map((n) => n.id).join(',')}`)}
          onNodeDragStart={() => log.push('nodeStart')}
          onSelectionContextMenu={(_e, ns) => log.push(`menu:${ns.map((n) => n.id).join(',')}`)}
        />
      );
    }, root);
    const pane = root.querySelector<HTMLElement>('.naviiflow-container')!;
    const at = (el: EventTarget, type: string, x: number, y: number) =>
      el.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y, pointerType: 'mouse' }));
    const selectBox = (x1: number, y1: number, x2: number, y2: number) => {
      at(pane, 'pointerdown', x1, y1);
      at(window, 'pointermove', x2, y2);
      at(window, 'pointerup', x2, y2);
    };
    const box = () => root.querySelector<HTMLElement>('.naviiflow-nodes-selection');
    return { root, store, log, pane, at, selectBox, box };
  }

  it('appears around the nodes a box selected; a pan keeps it; a click on empty space or a node takes it away', () => {
    const { root, store, pane, at, selectBox, box } = mountSel();
    selectBox(-10, -10, 400, 300);
    expect(store.selectedNodeIds()).toEqual(['a', 'b']);
    expect(box()?.style.transform).toBe('translate(0px, 0px)');
    expect([box()?.style.width, box()?.style.height]).toEqual(['300px', '150px']);
    // A middle-button pan moves the view and keeps the box.
    pane.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 1, clientX: 900, clientY: 900, pointerType: 'mouse' }));
    at(window, 'pointermove', 950, 900);
    at(window, 'pointerup', 950, 900);
    expect(store.viewport().x).toBe(50);
    expect(box()).not.toBeNull();
    // Pressing a node (here one outside the box) takes it away.
    at(root.querySelector('[data-node-id="c"] .label')!, 'pointerdown', 0, 0);
    at(window, 'pointerup', 0, 0);
    expect(box()).toBeNull();
    selectBox(-10, -10, 400, 300);
    // Drawing a new box (Ctrl: adding to the selection, which keeps a and b): the old box is gone
    // while it is drawn, and a new one comes around the whole selection after.
    const withCtrl = (target: EventTarget, type: string, x: number, y: number) =>
      target.dispatchEvent(
        new PointerEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y, ctrlKey: true, pointerType: 'mouse' }),
      );
    withCtrl(pane, 'pointerdown', 550, 550);
    withCtrl(window, 'pointermove', 800, 800);
    expect(store.selectedNodeIds()).toEqual(['a', 'b', 'c']);
    expect(box()).toBeNull();
    withCtrl(window, 'pointerup', 800, 800);
    expect([box()?.style.width, box()?.style.height]).toEqual(['700px', '650px']);
  });

  it('does not appear for a box that selected nothing, and goes when the selection empties', () => {
    const { store, selectBox, box } = mountSel();
    selectBox(900, 900, 950, 950);
    expect(box()).toBeNull();
    // Nor later, when the app selects something.
    store.setSelection({ nodes: ['a'] });
    expect(box()).toBeNull();
    selectBox(-10, -10, 400, 300);
    expect(box()).not.toBeNull();
    store.clearSelection();
    expect(box()).toBeNull();
  });

  it('dragging it moves the selected nodes as a selection drag; right-click asks for the selection menu', () => {
    const { store, log, at, selectBox, box } = mountSel();
    selectBox(-10, -10, 400, 300);
    at(box()!, 'pointerdown', 50, 50);
    at(window, 'pointermove', 70, 80);
    at(window, 'pointerup', 70, 80);
    expect(store.getNode('a')?.position).toEqual({ x: 20, y: 30 });
    expect(store.getNode('b')?.position).toEqual({ x: 220, y: 130 });
    expect(store.getNode('c')?.position).toEqual({ x: 600, y: 600 });
    expect(log).toEqual(['selStart:pointermove:a,b', 'selDrag:pointermove', 'selStop:pointerup:a,b']);
    // It followed the nodes.
    expect(box()?.style.transform).toBe('translate(20px, 30px)');
    box()!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect(log.at(-1)).toBe('menu:a,b');
  });
});

describe('components', () => {
  function mountE(props: Record<string, unknown> = {}, children?: () => unknown, extra: Partial<FlowSnapshot> = {}) {
    const root = document.createElement('div');
    document.body.appendChild(root);
    let store!: FlowStore;
    dispose = render(() => {
      store = createFlowStore({
        nodes: [
          { ...node('a', 'label'), position: { x: 0, y: 0 }, width: 100, height: 50 },
          { ...node('b', 'label'), position: { x: 300, y: 0 }, width: 100, height: 50 },
        ],
        edges: [],
        viewport: { x: 0, y: 0, zoom: 1 },
        ...extra,
      });
      return (
        <FlowCanvas store={store} nodeTypes={NODE_TYPES} {...props}>
          {children?.() as never}
        </FlowCanvas>
      );
    }, root);
    const handleOf = (id: string, h: string) => root.querySelector(`[data-node-id="${id}"] [data-handle-id="${h}"]`)!;
    return { root, store, handleOf };
  }

  it('animated edges get a class that runs the dashes; defaultEdgeOptions go on edges the canvas adds', () => {
    const { root, store, handleOf } = mountE({ defaultEdgeOptions: { type: 'step', animated: true, data: { by: 'default' } } }, undefined, {
      edges: [{ id: 'x', source: 'b', sourceHandle: 'out', target: 'a', targetHandle: 'in', animated: true }],
    });
    expect(root.querySelector('[data-edge-id="x"]')!.classList.contains('naviiflow-edge-animated')).toBe(true);
    pointer(handleOf('a', 'out'), 'pointerdown');
    pointer(handleOf('b', 'in'), 'pointerup');
    pointer(window, 'pointerup');
    const added = store.edges.find((e) => e.id !== 'x')!;
    expect(added).toMatchObject({ source: 'a', target: 'b', type: 'step', animated: true, data: { by: 'default' } });
    expect(root.querySelector(`[data-edge-id="${added.id}"]`)!.classList.contains('naviiflow-edge-animated')).toBe(true);
  });

  it('ViewportPortal puts its children in the view, and a press there does not pan', () => {
    const { root, store } = mountE({}, () => (
      <ViewportPortal>
        <div class="in-portal" style={{ transform: 'translate(10px, 20px)' }} />
      </ViewportPortal>
    ));
    const el = root.querySelector('.naviiflow-world .naviiflow-viewport-portal .in-portal')!;
    expect(el).not.toBeNull();
    el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 0, clientY: 0, pointerType: 'mouse' }));
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 50, clientY: 0, pointerType: 'mouse' }));
    window.dispatchEvent(new PointerEvent('pointerup', { clientX: 50, clientY: 0, pointerType: 'mouse' }));
    expect(store.viewport().x).toBe(0);
  });

  it('the line drawn while connecting: its shape and style, or a component that draws it', () => {
    const plain = mountE({ connectionLineType: 'straight', connectionLineStyle: { stroke: 'red' } });
    pointer(plain.handleOf('a', 'out'), 'pointerdown');
    const draft = plain.root.querySelector<SVGPathElement>('.naviiflow-edge-draft')!;
    expect(draft.getAttribute('d')).toMatch(/^M[\d.\-, ]+L[\d.\-, ]+$/);
    expect(draft.style.stroke).toBe('red');
    pointer(window, 'pointerup');

    const seen: string[] = [];
    const custom = mountE({
      connectionLineComponent: (p: ConnectionLineComponentProps) => {
        seen.push(`${p.fromNode.id}.${p.fromHandle.handleId}:${p.connectionLineType}:${p.connectionStatus}`);
        return <circle class="my-line" cx={p.toX} cy={p.toY} r="3" />;
      },
    });
    pointer(custom.handleOf('a', 'out'), 'pointerdown');
    expect(custom.root.querySelector('.naviiflow-connection-line .my-line')).not.toBeNull();
    expect(custom.root.querySelector('.naviiflow-edge-draft')).toBeNull();
    expect(seen[0]).toBe('a.out:default:null');
  });

  it('Controls: zoom in / out, fit view, and the lock that stops dragging and selecting', async () => {
    const log: string[] = [];
    const { root, store } = mountE({ minZoom: 0.5, maxZoom: 2 }, () => (
      <Controls onInteractiveChange={(on) => log.push(`interactive:${on}`)}>
        <ControlButton class="mine">x</ControlButton>
      </Controls>
    ));
    const button = (name: string) => root.querySelector<HTMLButtonElement>(`.naviiflow-controls-${name}`)!;
    expect([...root.querySelectorAll('.naviiflow-controls .naviiflow-controls-button')].map((b) => b.classList[1])).toEqual([
      'naviiflow-controls-zoomin',
      'naviiflow-controls-zoomout',
      'naviiflow-controls-fitview',
      'naviiflow-controls-interactive',
      'mine',
    ]);
    button('zoomin').click();
    await new Promise((r) => setTimeout(r, 0));
    expect(store.viewport().zoom).toBeGreaterThan(1);
    store.setViewport({ x: 0, y: 0, zoom: 0.5 });
    expect(button('zoomout').disabled).toBe(true);
    button('fitview').click();
    await new Promise((r) => setTimeout(r, 0));
    expect(store.viewport()).not.toEqual({ x: 0, y: 0, zoom: 0.5 });

    button('interactive').click();
    expect(log).toEqual(['interactive:false']);
    const label = root.querySelector('[data-node-id="a"] .label')!;
    label.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 0, clientY: 0, pointerType: 'mouse' }));
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 30, clientY: 0, pointerType: 'mouse' }));
    window.dispatchEvent(new PointerEvent('pointerup', { clientX: 30, clientY: 0, pointerType: 'mouse' }));
    expect(store.getNode('a')?.position).toEqual({ x: 0, y: 0 });
    expect(store.selectedNodeIds()).toEqual([]);
    button('interactive').click();
    expect(log).toEqual(['interactive:false', 'interactive:true']);
  });

  it('MiniMap nodeComponent draws each node with its rectangle and selection', () => {
    const clicks: string[] = [];
    const { root, store } = mountE({}, () => (
      <MiniMap
        nodeComponent={(p: MiniMapNodeProps) => (
          <circle
            class="mm-node"
            data-id={p.id}
            data-rect={`${p.x},${p.y},${p.width},${p.height}`}
            data-selected={String(p.selected)}
            onClick={p.onClick}
          />
        )}
        onNodeClick={(_e, n) => clicks.push(n.id)}
      />
    ));
    store.setSelection({ nodes: ['b'] });
    const nodes = [...root.querySelectorAll<SVGElement>('.mm-node')];
    expect(nodes.map((n) => `${n.dataset.id}:${n.dataset.rect}:${n.dataset.selected}`)).toEqual([
      'a:0,0,100,50:false',
      'b:300,0,100,50:true',
    ]);
    expect(root.querySelector('.naviiflow-minimap-node')).toBeNull();
    nodes[0].dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(clicks).toEqual(['a']);
  });

  it('NodeResizeControl: one handle (bottom-right by default) or line where you put it', () => {
    function Resizable() {
      return (
        <div class="r">
          <NodeResizeControl minWidth={20} />
          <NodeResizeControl variant="line" position="left" />
        </div>
      );
    }
    const root = document.createElement('div');
    document.body.appendChild(root);
    let store!: FlowStore;
    dispose = render(() => {
      store = createFlowStore({ nodes: [{ id: 'a', type: 'r', position: { x: 0, y: 0 }, width: 100, height: 50, data: {} }], edges: [] });
      return <FlowCanvas store={store} nodeTypes={{ r: Resizable }} />;
    }, root);
    const controls = [...root.querySelectorAll<HTMLElement>('.naviiflow-resize-control')].map(
      (c) => `${c.className.split(' ')[0]}:${c.dataset.resize}`,
    );
    expect(controls).toEqual(['naviiflow-resize-handle:bottom-right', 'naviiflow-resize-line:left']);
    const drag = (el: Element, dx: number, dy: number) => {
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 0, clientY: 0 }));
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: dx, clientY: dy }));
      window.dispatchEvent(new PointerEvent('pointerup', { clientX: dx, clientY: dy }));
    };
    drag(root.querySelector('[data-resize="bottom-right"]')!, 30, 10);
    expect(store.getNode('a')).toMatchObject({ position: { x: 0, y: 0 }, width: 130, height: 60 });
    drag(root.querySelector('[data-resize="left"]')!, 20, 0);
    expect(store.getNode('a')).toMatchObject({ position: { x: 20, y: 0 }, width: 110, height: 60 });
  });
});

describe('keyboard and screen readers', () => {
  function mountA11y(props: Record<string, unknown> = {}, children?: () => unknown) {
    const root = document.createElement('div');
    document.body.appendChild(root);
    let store!: FlowStore;
    dispose = render(() => {
      store = createFlowStore({
        nodes: [
          { ...node('a', 'label'), position: { x: 0, y: 0 }, width: 100, height: 50, ariaLabel: 'Start' } as never,
          { ...node('b', 'label'), position: { x: 300, y: 0 }, width: 100, height: 50 },
          { ...node('off', 'label'), position: { x: 5000, y: 5000 }, width: 100, height: 50, focusable: false } as never,
        ],
        edges: [{ id: 'ab', source: 'a', sourceHandle: 'out', target: 'b', targetHandle: 'in' }],
        viewport: { x: 0, y: 0, zoom: 1 },
      });
      return (
        <FlowCanvas store={store} nodeTypes={NODE_TYPES} {...props}>
          {children?.() as never}
        </FlowCanvas>
      );
    }, root);
    const nodeEl = (id: string) => root.querySelector<HTMLElement>(`.naviiflow-node[data-node-id="${id}"]`)!;
    const edgeEl = (id: string) => root.querySelector<SVGElement>(`.naviiflow-edge[data-edge-id="${id}"]`)!;
    const key = (el: Element, k: string, init: KeyboardEventInit = {}) =>
      el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));
    const described = (el: Element) => root.querySelector(`#${el.getAttribute('aria-describedby')}`)?.textContent;
    return { root, store, nodeEl, edgeEl, key, described };
  }

  it('nodes and edges can be reached with Tab and say what they are', () => {
    const { nodeEl, edgeEl, described } = mountA11y();
    const a = nodeEl('a');
    expect([
      a.getAttribute('tabindex'),
      a.getAttribute('role'),
      a.getAttribute('aria-roledescription'),
      a.getAttribute('aria-label'),
    ]).toEqual(['0', 'group', 'node', 'Start']);
    expect(described(a)).toContain('arrow keys');
    expect(nodeEl('off').getAttribute('tabindex')).toBeNull(); // focusable: false
    const ab = edgeEl('ab');
    expect([ab.getAttribute('tabindex'), ab.getAttribute('aria-roledescription'), ab.getAttribute('aria-label')]).toEqual([
      '0',
      'edge',
      'Edge from a to b',
    ]);
    expect(described(ab)).toContain('select an edge');
  });

  it('nodesFocusable / edgesFocusable false keep them out of the Tab order', () => {
    const { nodeEl, edgeEl } = mountA11y({ nodesFocusable: false, edgesFocusable: false });
    expect(nodeEl('a').getAttribute('tabindex')).toBeNull();
    expect(edgeEl('ab').getAttribute('tabindex')).toBeNull();
  });

  it('Enter / Space select the focused node (Ctrl adds), Escape lets go; Enter selects an edge', () => {
    const { store, nodeEl, edgeEl, key } = mountA11y();
    key(nodeEl('a'), 'Enter');
    expect(store.selectedNodeIds()).toEqual(['a']);
    key(nodeEl('b'), ' ');
    expect(store.selectedNodeIds()).toEqual(['b']);
    key(nodeEl('a'), 'Enter', { ctrlKey: true });
    expect(store.selectedNodeIds()).toEqual(['a', 'b']);
    key(nodeEl('a'), 'Escape');
    expect(store.selectedNodeIds()).toEqual(['b']);
    key(edgeEl('ab'), 'Enter');
    expect([store.selectedNodeIds(), store.selectedEdgeIds()]).toEqual([[], ['ab']]);
    key(edgeEl('ab'), 'Escape');
    expect(store.selectedEdgeIds()).toEqual([]);
  });

  it('a key pressed inside a node (a text field) is its own', () => {
    function Field() {
      return <input class="field" />;
    }
    const root = document.createElement('div');
    document.body.appendChild(root);
    let store!: FlowStore;
    dispose = render(() => {
      store = createFlowStore({ nodes: [{ id: 'f', type: 'field', position: { x: 0, y: 0 }, data: {} }], edges: [] });
      return <FlowCanvas store={store} nodeTypes={{ field: Field }} />;
    }, root);
    root.querySelector('.field')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(store.selectedNodeIds()).toEqual([]);
  });

  it('disableKeyboardA11y: no selecting by key, and the description says so', () => {
    const { store, nodeEl, key, described } = mountA11y({ disableKeyboardA11y: true });
    key(nodeEl('a'), 'Enter');
    expect(store.selectedNodeIds()).toEqual([]);
    expect(described(nodeEl('a'))).toContain('pointer');
  });

  it('moving with the arrow keys is announced; ariaLabelConfig rewords it, and Controls / MiniMap labels', () => {
    const { root, store, nodeEl, key } = mountA11y(
      {
        ariaLabelConfig: {
          'node.a11yDescription.ariaLiveMessage': ({ direction, x, y }: { direction: string; x: number; y: number }) =>
            `${direction} へ移動 (${x}, ${y})`,
          'controls.zoomIn.ariaLabel': '拡大',
          'minimap.ariaLabel': 'ミニマップ',
        },
      },
      () => [<Controls />, <MiniMap />],
    );
    store.setSelection({ nodes: ['a'] });
    key(nodeEl('a'), 'ArrowRight');
    expect(root.querySelector('.naviiflow-a11y-live')!.textContent).toBe('right へ移動 (5, 0)');
    expect(root.querySelector('.naviiflow-controls-zoomin')!.getAttribute('aria-label')).toBe('拡大');
    expect(root.querySelector('.naviiflow-controls-zoomout')!.getAttribute('aria-label')).toBe('Zoom Out');
    expect(root.querySelector('.naviiflow-minimap [aria-label]')!.getAttribute('aria-label')).toBe('ミニマップ');
  });

  it('the canvas box never scrolls (focusing an element would make the browser scroll it)', () => {
    const { root } = mountA11y();
    const box = root.querySelector<HTMLElement>('.naviiflow-container')!;
    box.scrollLeft = 590;
    box.dispatchEvent(new Event('scroll'));
    expect([box.scrollLeft, box.scrollTop]).toEqual([0, 0]);
  });

  it('Tab to a node outside the view brings it into view (autoPanOnNodeFocus)', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
    // happy-dom cannot tell keyboard focus: say which kind each focus is (restored after the test).
    let fromKeyboard = true;
    const matches = Element.prototype.matches;
    vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector: string) {
      return selector === ':focus-visible' ? fromKeyboard : matches.call(this, selector);
    });
    const { store, nodeEl } = mountA11y();
    nodeEl('b').dispatchEvent(new FocusEvent('focus')); // b: 300..400 × 0..50, inside 400 × 300
    expect(store.viewport()).toEqual({ x: 0, y: 0, zoom: 1 });
    store.setViewport({ x: -1000, y: 0, zoom: 1 });
    // Focus from a pointer press: the view stays.
    fromKeyboard = false;
    nodeEl('b').dispatchEvent(new FocusEvent('focus'));
    await new Promise((r) => setTimeout(r, 0));
    expect(store.viewport()).toEqual({ x: -1000, y: 0, zoom: 1 });
    // From Tab: the view comes to it.
    fromKeyboard = true;
    nodeEl('b').dispatchEvent(new FocusEvent('focus'));
    await new Promise((r) => setTimeout(r, 0));
    // b's centre in the middle of the 400 × 300 view (happy-dom may have measured b as 0 × 0 by now).
    const b = store.getNode('b')!;
    const w = b.measured?.width ?? b.width!;
    const h = b.measured?.height ?? b.height!;
    expect(store.viewport()).toEqual({ x: 200 - (300 + w / 2), y: 150 - (0 + h / 2), zoom: 1 });

    const off = mountA11y({ autoPanOnNodeFocus: false });
    off.store.setViewport({ x: -1000, y: 0, zoom: 1 });
    off.nodeEl('b').dispatchEvent(new FocusEvent('focus'));
    expect(off.store.viewport()).toEqual({ x: -1000, y: 0, zoom: 1 });
  });
});

describe('the view', () => {
  function mountView(props: Record<string, unknown> = {}, viewport = { x: 0, y: 0, zoom: 1 }) {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(100);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(50);
    const root = document.createElement('div');
    document.body.appendChild(root);
    let store!: FlowStore;
    let instance!: NaviiFlowInstance;
    dispose = render(() => {
      store = createFlowStore({
        nodes: [
          { ...node('a', 'label'), position: { x: 0, y: 0 } },
          { ...node('b', 'label'), position: { x: 900, y: 600 } },
        ],
        edges: [],
        viewport,
      });
      return <FlowCanvas store={store} nodeTypes={NODE_TYPES} minZoom={0.1} onInit={(i) => (instance = i)} {...props} />;
    }, root);
    const pane = root.querySelector<HTMLElement>('.naviiflow-container')!;
    const pan = (dx: number, dy: number) => {
      pane.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 0, clientY: 0, pointerType: 'mouse' }));
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: dx, clientY: dy, pointerType: 'mouse' }));
      window.dispatchEvent(new PointerEvent('pointerup', { clientX: dx, clientY: dy, pointerType: 'mouse' }));
    };
    const wheel = (init: WheelEventInit) => {
      const e = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 100, ...init });
      // happy-dom does not copy modifier keys onto a WheelEvent.
      for (const k of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey'] as const) Object.defineProperty(e, k, { value: !!init[k] });
      pane.dispatchEvent(e);
      return e;
    };
    return { root, store, pane, pan, wheel, instance: () => instance };
  }
  const settle = () => new Promise((r) => setTimeout(r, 60));

  it('fitView fits the nodes once they are measured, once only', async () => {
    const { store } = mountView({ fitView: true, fitViewOptions: { padding: 0 } });
    await settle();
    // Nodes span (0, 0)..(1000, 650): 400 × 300 fits it at min(0.4, 0.4615…) = 0.4.
    expect(store.viewport().zoom).toBeCloseTo(0.4, 6);
    store.setViewport({ x: 5, y: 5, zoom: 1 });
    store.addNode({ ...node('c', 'label'), position: { x: 2000, y: 0 } });
    await settle();
    expect(store.viewport()).toEqual({ x: 5, y: 5, zoom: 1 });
  });

  describe('no Solid diagnostics for reads and writes meant to happen once', () => {
    const DIAGNOSTIC = /STRICT_READ_UNTRACKED|FLUSH_IN_EFFECT_CALLBACK/;
    const diagnostics = (warn: { mock: { calls: unknown[][] } }): string[] =>
      warn.mock.calls.map((args) => String(args[0])).filter((m) => DIAGNOSTIC.test(m));

    it('the fitView prop', async () => {
      const warn = vi.spyOn(console, 'warn');
      mountView({ fitView: true });
      await settle();
      expect(diagnostics(warn)).toEqual([]);
    });

    it('an app effect calling the instance (a first fitView once the nodes are measured)', async () => {
      function FitOnce() {
        const ready = useNodesInitialized();
        const flow = useNaviiFlow();
        createEffect(ready, (r) => {
          if (r) void flow.fitView();
        });
        return null;
      }
      const warn = vi.spyOn(console, 'warn');
      const { store } = mountView({
        get children() {
          return <FitOnce />;
        },
      });
      await settle();
      expect(store.viewport().zoom).toBeLessThan(1); // it did fit
      // The reads are the instance's own (none warn). The write is the app's: moving the view from
      // an effect's callback is Solid's FLUSH_IN_EFFECT_CALLBACK, whoever writes; the `fitView`
      // prop defers it, and an app can too (queueMicrotask).
      expect(diagnostics(warn).filter((m) => m.includes('STRICT_READ_UNTRACKED'))).toEqual([]);
      expect(diagnostics(warn).filter((m) => m.includes('FLUSH_IN_EFFECT_CALLBACK'))).toHaveLength(1);
    });

    it('a store made in a component body', () => {
      const warn = vi.spyOn(console, 'warn');
      function Owner() {
        const store = createFlowStore({ nodes: [node('a', 'label')], edges: [{ id: 'e', source: 'a', target: 'a' }] });
        return <span>{store.edges.length}</span>;
      }
      const root = document.createElement('div');
      dispose = render(() => <Owner />, root);
      expect(root.textContent).toBe('1');
      expect(diagnostics(warn)).toEqual([]);
    });
  });

  it('onInit may move the view at once (Solid forbids flush() there; the store must not call it)', () => {
    const { store } = mountView({ onInit: (i: NaviiFlowInstance) => void i.setViewport({ x: 7, y: 8, zoom: 1.5 }) });
    flush();
    expect(store.viewport()).toEqual({ x: 7, y: 8, zoom: 1.5 });
  });

  it('defaultViewport is where the view starts', () => {
    const { store } = mountView({ defaultViewport: { x: 30, y: 40, zoom: 2 } });
    expect(store.viewport()).toEqual({ x: 30, y: 40, zoom: 2 });
  });

  it('onViewportChange hears every change the canvas makes', () => {
    const seen: number[] = [];
    const { pan } = mountView({ onViewportChange: (vp: { x: number }) => seen.push(vp.x) });
    pan(20, 0);
    expect(seen).toEqual([20]);
  });

  it('a controlled viewport: the canvas reports, and moves only when the app passes the change back', async () => {
    const [vp, setVp] = createSignal({ x: 0, y: 0, zoom: 1 });
    const asked: { x: number; y: number; zoom: number }[] = [];
    let follow = false;
    const { store, pan, instance } = mountView({
      get viewport() {
        return vp();
      },
      onViewportChange: (next: { x: number; y: number; zoom: number }) => {
        asked.push(next);
        if (follow) setVp(next);
      },
    });
    pan(30, 10);
    expect(asked.at(-1)).toEqual({ x: 30, y: 10, zoom: 1 });
    expect(store.viewport()).toEqual({ x: 0, y: 0, zoom: 1 }); // the app did not pass it back
    await instance().setViewport({ x: -50, y: 0, zoom: 2 });
    expect(asked.at(-1)).toEqual({ x: -50, y: 0, zoom: 2 });
    expect(store.viewport()).toEqual({ x: 0, y: 0, zoom: 1 });
    follow = true;
    pan(30, 10);
    flush();
    expect(store.viewport()).toEqual({ x: 30, y: 10, zoom: 1 });
    setVp({ x: 1, y: 2, zoom: 0.5 });
    flush();
    expect(store.viewport()).toEqual({ x: 1, y: 2, zoom: 0.5 });
  });

  it('zoomActivationKeyCode: held, the wheel zooms over panOnScroll; a trackpad pinch (Ctrl) always does', () => {
    const alt = mountView({ panOnScroll: true, zoomActivationKeyCode: 'Alt' });
    alt.wheel({});
    expect(alt.store.viewport()).toEqual({ x: 0, y: -100, zoom: 1 }); // plain wheel pans
    alt.wheel({ altKey: true });
    expect(alt.store.viewport().zoom).toBeLessThan(1);
    const none = mountView({ panOnScroll: true, zoomActivationKeyCode: null });
    none.wheel({ metaKey: true });
    expect(none.store.viewport().zoom).toBe(1); // ⌘ no longer zooms
    none.wheel({ ctrlKey: true });
    expect(none.store.viewport().zoom).toBeLessThan(1);
  });

  it('preventScrolling false lets a wheel the canvas does not use scroll the page', () => {
    const passes = mountView({ zoomOnScroll: false, preventScrolling: false });
    expect(passes.wheel({}).defaultPrevented).toBe(false);
    const keeps = mountView({ zoomOnScroll: false });
    expect(keeps.wheel({}).defaultPrevented).toBe(true);
    // A wheel the canvas uses is always kept from the page.
    expect(mountView({ preventScrolling: false }).wheel({}).defaultPrevented).toBe(true);
  });
});

describe('hooks', () => {
  it('useNodesData, useInternalNode and useNodeConnections follow the store', () => {
    let connectionsInNode: string[] = [];
    function Inside(props: NodeProps<{ label?: string }>) {
      const conns = useNodeConnections({ handleType: 'target' });
      return (
        <div class="inside" data-conns={(connectionsInNode = conns().map((c) => c.edgeId)).join(',')}>
          <Handle type="target" position="left" id="in" />
          <Handle type="source" position="right" id="out" />
          {props.id}
        </div>
      );
    }
    function Probe() {
      const one = useNodesData('a');
      const many = useNodesData(['a', 'nope', 'b']);
      const internal = useInternalNode('b');
      return (
        <i
          class="probe"
          data-one={JSON.stringify(one())}
          data-many={many()
            .map((d) => d.id)
            .join(',')}
          data-abs={`${internal()?.internals.positionAbsolute.x},${internal()?.internals.positionAbsolute.y}`}
          data-z={String(internal()?.internals.z)}
        />
      );
    }
    const root = document.createElement('div');
    document.body.appendChild(root);
    let store!: FlowStore;
    dispose = render(() => {
      store = createFlowStore({
        nodes: [
          { id: 'a', type: 'inside', position: { x: 100, y: 100 }, data: { v: 1 } },
          { id: 'b', type: 'inside', position: { x: 10, y: 20 }, data: {}, parentId: 'a' },
        ],
        edges: [{ id: 'ab', source: 'a', sourceHandle: 'out', target: 'b', targetHandle: 'in' }],
      });
      return (
        <FlowCanvas store={store} nodeTypes={{ inside: Inside }}>
          <Probe />
        </FlowCanvas>
      );
    }, root);
    const probe = () => root.querySelector<HTMLElement>('.probe')!.dataset;
    expect(JSON.parse(probe().one!)).toEqual({ id: 'a', type: 'inside', data: { v: 1 } });
    expect(probe().many).toBe('a,b');
    expect([probe().abs, probe().z]).toEqual(['110,120', '1']);
    expect(root.querySelector<HTMLElement>('[data-node-id="b"] .inside')!.dataset.conns).toBe('ab');
    store.updateNodeData('a', { v: 2 });
    store.removeEdge('ab');
    flush();
    expect(JSON.parse(probe().one!).data).toEqual({ v: 2 });
    expect(connectionsInNode).toEqual([]);
  });

  it("useNodeId outside a node gives naviiflow's error, not Solid's (contexts default to null)", () => {
    function Bad() {
      useNodeId();
      return null;
    }
    const root = document.createElement('div');
    document.body.appendChild(root);
    expect(() => {
      dispose = render(
        () => (
          <FlowCanvas store={createFlowStore({ nodes: [], edges: [] })}>
            <Bad />
          </FlowCanvas>
        ),
        root,
      );
    }).toThrow(/must be called inside a node component/);
  });

  it('useNodeConnections outside a node needs an id', () => {
    function Bad() {
      useNodeConnections();
      return null;
    }
    const root = document.createElement('div');
    document.body.appendChild(root);
    expect(() => {
      dispose = render(
        () => (
          <FlowCanvas store={createFlowStore({ nodes: [], edges: [] })}>
            <Bad />
          </FlowCanvas>
        ),
        root,
      );
    }).toThrow(/needs an id/);
  });
});

describe('interaction settings', () => {
  function PortNode(props: NodeProps<{ label?: string }>) {
    return (
      <div class="port-node">
        <span class="label">{props.data.label}</span>
        <span class="field nodrag">field</span>
        <span class="field2 my-nodrag">field2</span>
        <Handle type="target" position="left" id="in" />
        <Handle type="source" position="right" id="out" />
        <Handle type="source" position="top" id="no-start" isConnectableStart={false} />
        <Handle type="target" position="bottom" id="no-end" isConnectableEnd={false} />
      </div>
    );
  }
  function mountJ(props: Record<string, unknown> = {}) {
    const root = document.createElement('div');
    document.body.appendChild(root);
    let store!: FlowStore;
    dispose = render(() => {
      store = createFlowStore({
        nodes: [
          { id: 'a', type: 'port', position: { x: 0, y: 0 }, data: { label: 'a' } },
          { id: 'b', type: 'port', position: { x: 300, y: 0 }, data: { label: 'b' } },
        ],
        edges: [],
      });
      return <FlowCanvas store={store} nodeTypes={{ port: PortNode }} {...props} />;
    }, root);
    const at = (el: EventTarget, type: string, init: PointerEventInit = {}) =>
      el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerType: 'mouse', ...init }));
    const press = (el: Element, init: PointerEventInit = {}) => at(el, 'pointerdown', { clientX: 0, clientY: 0, ...init });
    const moveTo = (x: number, init: PointerEventInit = {}) => at(window, 'pointermove', { clientX: x, clientY: 0, ...init });
    const release = (x: number) => at(window, 'pointerup', { clientX: x, clientY: 0 });
    const inNode = (id: string, sel: string) => root.querySelector<HTMLElement>(`.naviiflow-node[data-node-id="${id}"] ${sel}`)!;
    const click = (el: Element) => el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    const pane = root.querySelector<HTMLElement>('.naviiflow-container')!;
    return { root, store, press, moveTo, release, inNode, click, pane };
  }

  it('nodeDragThreshold: the drag starts past it (default 1 px)', () => {
    const { store, press, moveTo, release, inNode } = mountJ();
    press(inNode('a', '.label'));
    moveTo(1);
    expect(store.getNode('a')!.position.x).toBe(0);
    moveTo(6);
    release(6);
    expect(store.getNode('a')!.position.x).toBe(6);
    const far = mountJ({ nodeDragThreshold: 10 });
    far.press(far.inNode('a', '.label'));
    far.moveTo(8);
    far.release(8);
    expect(far.store.getNode('a')!.position.x).toBe(0);
  });

  it('paneClickDistance: a press on empty space that moves less is still a click', () => {
    const clicks: number[] = [];
    const { store, press, moveTo, release, pane, click } = mountJ({ paneClickDistance: 5, onPaneClick: () => clicks.push(1) });
    store.setSelection({ nodes: ['a'] });
    press(pane);
    moveTo(4);
    release(4);
    click(pane);
    expect(store.viewport().x).toBe(0);
    expect([store.selectedNodeIds(), clicks]).toEqual([[], [1]]);
    press(pane);
    moveTo(9);
    release(9);
    expect(store.viewport().x).toBe(9);
  });

  it('selectNodesOnDrag false: dragging moves without selecting; a click still selects', () => {
    const { store, press, moveTo, release, inNode } = mountJ({ selectNodesOnDrag: false });
    press(inNode('a', '.label'));
    moveTo(20);
    release(20);
    expect([store.getNode('a')!.position.x, store.selectedNodeIds()]).toEqual([20, []]);
    press(inNode('a', '.label'));
    release(0);
    expect(store.selectedNodeIds()).toEqual(['a']);
    // The default selects on the press.
    const plain = mountJ();
    plain.press(plain.inNode('b', '.label'));
    expect(plain.store.selectedNodeIds()).toEqual(['b']);
  });

  it('connectOnClick: click one handle, then another, to connect', () => {
    const log: string[] = [];
    const { store, inNode, click } = mountJ({
      onClickConnectStart: (_: MouseEvent, from: { nodeId: string; handleId: string }) => log.push(`start ${from.nodeId}.${from.handleId}`),
      onClickConnectEnd: (_: MouseEvent, r: { connected: boolean }) => log.push(`end ${r.connected}`),
    });
    click(inNode('a', '[data-handle-id="out"]'));
    expect(inNode('a', '[data-handle-id="out"]').classList.contains('naviiflow-handle-click-connecting')).toBe(true);
    click(inNode('b', '[data-handle-id="in"]'));
    expect(store.edges.map((e) => `${e.source}.${e.sourceHandle}>${e.target}.${e.targetHandle}`)).toEqual(['a.out>b.in']);
    expect(inNode('a', '[data-handle-id="out"]').classList.contains('naviiflow-handle-click-connecting')).toBe(false);
    // Two sources (strict mode): not a connection, and the wait ends.
    click(inNode('a', '[data-handle-id="out"]'));
    click(inNode('b', '[data-handle-id="out"]'));
    expect(store.edges).toHaveLength(1);
    expect(log).toEqual(['start a.out', 'end true', 'start a.out', 'end false']);
    const off = mountJ({ connectOnClick: false });
    off.click(off.inNode('a', '[data-handle-id="out"]'));
    off.click(off.inNode('b', '[data-handle-id="in"]'));
    expect(off.store.edges).toEqual([]);
  });

  it('isConnectableStart / isConnectableEnd: one side of a handle only', () => {
    const started: string[] = [];
    const { store, inNode, click, press, root } = mountJ({
      onConnectStart: (_: PointerEvent, from: { handleId: string }) => started.push(from.handleId),
    });
    // Cannot start: neither a click nor a press begins a line there.
    click(inNode('a', '[data-handle-id="no-start"]'));
    expect(root.querySelector('.naviiflow-handle-click-connecting')).toBeNull();
    press(inNode('a', '[data-handle-id="no-start"]'));
    press(inNode('a', '[data-handle-id="out"]'));
    expect(started).toEqual(['out']);
    // Cannot end: a line starts from a source but does not land there.
    click(inNode('a', '[data-handle-id="out"]'));
    click(inNode('b', '[data-handle-id="no-end"]'));
    expect(store.edges).toEqual([]);
    expect(inNode('b', '[data-handle-id="no-end"]').dataset.handleConnectable).toBe('false');
    // It can still start one (a target starts a line in strict mode too).
    click(inNode('b', '[data-handle-id="no-end"]'));
    click(inNode('a', '[data-handle-id="out"]'));
    expect(store.edges.map((e) => `${e.source}>${e.target}.${e.targetHandle}`)).toEqual(['a>b.no-end']);
  });

  it('multiSelectionKeyCode: the key that adds to the selection', () => {
    const { store, press, release, inNode } = mountJ({ multiSelectionKeyCode: 'Shift' });
    press(inNode('a', '.label'));
    release(0);
    press(inNode('b', '.label'), { ctrlKey: true });
    release(0);
    expect(store.selectedNodeIds()).toEqual(['b']);
    press(inNode('a', '.label'), { shiftKey: true });
    release(0);
    expect([...store.selectedNodeIds()].sort()).toEqual(['a', 'b']);
  });

  it('noDragClassName: the class that keeps a press from dragging', () => {
    const { store, press, moveTo, release, inNode } = mountJ({ noDragClassName: 'my-nodrag' });
    press(inNode('a', '.field2'));
    moveTo(20);
    release(20);
    expect(store.getNode('a')!.position.x).toBe(0);
    press(inNode('a', '.field'));
    moveTo(20);
    release(20);
    expect(store.getNode('a')!.position.x).toBe(20); // plain nodrag no longer counts
  });
});

describe('the remaining events', () => {
  function Bare() {
    return <div class="bare">no handles</div>;
  }
  function mountL(props: Record<string, unknown> = {}) {
    const log: string[] = [];
    const root = document.createElement('div');
    document.body.appendChild(root);
    let store!: FlowStore;
    const on = (name: string) => (e: Event, item?: { id: string }) => log.push(item ? `${name} ${item.id}` : `${name} ${e.type}`);
    dispose = render(() => {
      store = createFlowStore({
        nodes: [
          { id: 'a', type: 'label', position: { x: 0, y: 0 }, width: 100, height: 50, data: {} },
          { id: 'b', type: 'label', position: { x: 300, y: 0 }, width: 100, height: 50, data: {} },
        ],
        edges: [{ id: 'ab', source: 'a', sourceHandle: 'out', target: 'b', targetHandle: 'in' }],
      });
      return (
        <FlowCanvas
          store={store}
          nodeTypes={{ ...NODE_TYPES, bare: Bare }}
          onNodeMouseMove={on('node-move')}
          onEdgeMouseMove={on('edge-move')}
          onPaneMouseEnter={on('pane-enter')}
          onPaneMouseMove={on('pane-move')}
          onPaneMouseLeave={on('pane-leave')}
          onPaneScroll={on('scroll')}
          onSelectionStart={on('sel-start')}
          onSelectionEnd={on('sel-end')}
          {...props}
        />
      );
    }, root);
    const pane = root.querySelector<HTMLElement>('.naviiflow-container')!;
    const mouse = (el: Element, type: string) =>
      el.dispatchEvent(new MouseEvent(type, { bubbles: type !== 'mouseenter' && type !== 'mouseleave' }));
    return { root, store, pane, log, mouse };
  }

  it('mouse moves over a node, an edge and the pane; entering and leaving the pane', () => {
    const { root, pane, log, mouse } = mountL();
    mouse(pane, 'mouseenter');
    mouse(root.querySelector('.naviiflow-node[data-node-id="a"]')!, 'mousemove');
    mouse(root.querySelector('.naviiflow-edge[data-edge-id="ab"]')!, 'mousemove');
    mouse(pane, 'mouseleave');
    expect(log).toEqual([
      'pane-enter mouseenter',
      'node-move a',
      'pane-move mousemove',
      'edge-move ab',
      'pane-move mousemove',
      'pane-leave mouseleave',
    ]);
  });

  it('onPaneScroll hears a wheel over the canvas, not over a nowheel element', () => {
    const { root, pane, log } = mountL();
    pane.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 10 }));
    const field = document.createElement('div');
    field.className = 'nowheel';
    root.querySelector('.naviiflow-node[data-node-id="a"]')!.appendChild(field);
    field.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 10 }));
    expect(log).toEqual(['scroll wheel']);
  });

  it('onSelectionStart / onSelectionEnd bracket a selection box, drawn or not', () => {
    const { pane, log } = mountL({ selectionOnDrag: true, panOnDrag: false });
    const at = (t: EventTarget, type: string, x: number) =>
      t.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, clientX: x, clientY: 0, pointerType: 'mouse' }));
    at(pane, 'pointerdown', 0);
    at(window, 'pointermove', 50);
    at(window, 'pointerup', 50);
    at(pane, 'pointerdown', 0);
    at(window, 'pointerup', 0);
    expect(log).toEqual(['sel-start pointerdown', 'sel-end pointerup', 'sel-start pointerdown', 'sel-end pointerup']);
  });

  it('onError takes the warnings, with React Flow codes', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errors: string[] = [];
    const { store } = mountL({ onError: (code: string) => errors.push(code) });
    store.addNode({ id: 'x', type: 'nope', position: { x: 0, y: 600 }, data: {} });
    store.addNode({ id: 'kid', type: 'label', position: { x: 0, y: 0 }, data: {}, parentId: 'gone' });
    store.addEdge({ id: 'odd', source: 'a', target: 'b', type: 'nope' });
    store.addNode({ id: 'n', type: 'bare', position: { x: 300, y: 300 }, width: 100, height: 50, data: {} });
    store.addEdge({ id: 'to-bare', source: 'a', sourceHandle: 'out', target: 'n', targetHandle: 'left' });
    flush();
    await nextFrame();
    store.moveNode('a', { x: 1, y: 1 });
    flush();
    expect([...new Set(errors)].sort()).toEqual(['003', '008', '011', 'naviiflow-parent-missing']);
    expect(warn).not.toHaveBeenCalled();
  });

  it('without onError, a console warning as before', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { store } = mountL();
    store.addNode({ id: 'x', type: 'nope', position: { x: 0, y: 600 }, data: {} });
    flush();
    expect(warn).toHaveBeenCalledWith('naviiflow: no component for node type "nope"; using "default"');
  });
});
