/** @jsxImportSource @solidjs/web */
// @vitest-environment happy-dom
import { createSignal, flush } from 'solid-js';
import { render as renderNow } from '@solidjs/web';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FlowCanvas } from '../FlowCanvas';
import { Handle } from '../Handle';
import { EdgeToolbar } from '../EdgeToolbar';
import { NaviiFlowInstance } from '../instance';
import { createNodeGeometry } from '../nodeGeometry';
import { createFlowStore, FlowStore } from '../store';
import { EdgeProps, EdgeTypes, FlowEdge, FlowNode, FlowSnapshot, NodeProps, NodeTypes } from '../types';

// The sub-flow rules come from React Flow (parentId, extent: 'parent', expandParent, zIndex,
// hidden, nodeOrigin, type 'group', deleting a parent, changeParent).

const render: typeof renderNow = (code, element) => {
  const d = renderNow(code, element);
  flush();
  return d;
};

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

function Box(props: NodeProps<{ label?: string }>) {
  return (
    <div class="box">
      <Handle type="target" position="left" id="in" />
      <span class="label">{props.data.label ?? props.id}</span>
      <Handle type="source" position="right" id="out" />
    </div>
  );
}
const seenEdges = new Map<string, { sx: number; sy: number; tx: number; ty: number }>();
function Probe(props: EdgeProps) {
  seenEdges.set(props.id, { sx: props.sourceX, sy: props.sourceY, tx: props.targetX, ty: props.targetY });
  return <path class="probe-edge" d="" />;
}
const TYPES: NodeTypes = { box: Box };
const EDGES: EdgeTypes = { probe: Probe };

const n = (id: string, x: number, y: number, extra: Partial<FlowNode> = {}): FlowNode => ({
  id,
  type: 'box',
  position: { x, y },
  width: 100,
  height: 50,
  data: {},
  ...extra,
});

/** A group at (100, 100), 300 × 200, with two children, and one node outside. */
const graph = (extra: Partial<FlowSnapshot> = {}): FlowSnapshot => ({
  nodes: [
    n('g', 100, 100, { type: 'group', width: 300, height: 200 }),
    n('c1', 10, 10, { parentId: 'g' }),
    n('c2', 150, 100, { parentId: 'g' }),
    n('out', 600, 100),
  ],
  edges: [],
  viewport: { x: 0, y: 0, zoom: 1 },
  ...extra,
});

function mount(snapshot: FlowSnapshot, props: Record<string, unknown> = {}) {
  const root = document.createElement('div');
  document.body.appendChild(root);
  let store!: FlowStore;
  let instance!: NaviiFlowInstance;
  dispose = render(() => {
    store = createFlowStore(snapshot);
    return <FlowCanvas store={store} nodeTypes={TYPES} edgeTypes={EDGES} onInit={(i) => (instance = i)} {...props} />;
  }, root);
  const nodeEl = (id: string) => root.querySelector<HTMLElement>(`.naviiflow-node[data-node-id="${id}"]`);
  const at = (id: string) => nodeEl(id)!.style.transform;
  const press = (el: EventTarget, x: number, y: number, init: PointerEventInit = {}) =>
    el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: x, clientY: y, pointerType: 'mouse', ...init }));
  const moveTo = (x: number, y: number) =>
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, pointerType: 'mouse' }));
  const release = (x: number, y: number) =>
    window.dispatchEvent(new PointerEvent('pointerup', { clientX: x, clientY: y, pointerType: 'mouse' }));
  const drag = (id: string, dx: number, dy: number) => {
    press(nodeEl(id)!.querySelector('.label') ?? nodeEl(id)!, 0, 0);
    moveTo(dx, dy);
    release(dx, dy);
  };
  return { root, store, instance: () => instance, nodeEl, at, press, moveTo, release, drag };
}

describe('node geometry (parents, origins)', () => {
  it('a child is drawn at its parent plus its own position, through any depth', () => {
    const store = createFlowStore({
      nodes: [n('a', 100, 100), n('b', 10, 20, { parentId: 'a' }), n('c', 1, 2, { parentId: 'b' }), n('free', 5, 5)],
      edges: [],
    });
    const g = createNodeGeometry(store, () => [0, 0]);
    expect(g.absolutePosition('c')).toEqual({ x: 111, y: 122 });
    // Without a parent or an origin, the node itself (not a copy).
    expect(g.absoluteNode('free')).toBe(store.getNode('free'));
    expect(g.isAncestor('a', 'c')).toBe(true);
    expect(g.isAncestor('c', 'a')).toBe(false);
    expect(g.descendants('a').sort()).toEqual(['b', 'c']);
    // A child is above its parent, whatever its own zIndex.
    expect([g.nodeZ('a'), g.nodeZ('b'), g.nodeZ('c')]).toEqual([0, 1, 2]);
  });

  it('origins shift the drawn top-left; a missing parent or a loop leaves the node where it says', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const store = createFlowStore({
      nodes: [
        n('centred', 100, 100, { origin: [0.5, 0.5] }),
        n('orphan', 5, 5, { parentId: 'nope' }),
        n('x', 1, 1, { parentId: 'y' }),
        n('y', 2, 2, { parentId: 'x' }),
      ],
      edges: [],
    });
    const g = createNodeGeometry(store, () => [0, 0]);
    expect(g.absolutePosition('centred')).toEqual({ x: 50, y: 75 });
    expect(createNodeGeometry(store, () => [1, 1]).absolutePosition('orphan')).toEqual({ x: -95, y: -45 });
    expect(g.absolutePosition('orphan')).toEqual({ x: 5, y: 5 });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('"nope"'));
    expect(Number.isFinite(g.absolutePosition('x')!.x)).toBe(true); // a loop ends
  });
});

describe('sub flows on the canvas', () => {
  it('draws children inside their parent, and they move with it', () => {
    const { at, store, drag } = mount(graph());
    expect(at('c1')).toBe('translate(110px, 110px)');
    drag('g', 50, 20);
    expect(store.getNode('g')?.position).toEqual({ x: 150, y: 120 });
    expect(store.getNode('c1')?.position).toEqual({ x: 10, y: 10 }); // relative: unchanged
    expect(at('c1')).toBe('translate(160px, 130px)');
  });

  it('a group renders the built-in group node; children stack above it', () => {
    const { root, nodeEl } = mount(graph());
    expect(nodeEl('g')!.querySelector('.naviiflow-group-node')).not.toBeNull();
    expect(nodeEl('g')!.querySelector('.naviiflow-handle')).toBeNull();
    expect(nodeEl('c1')!.style.zIndex).toBe('1');
    expect(nodeEl('g')!.style.zIndex).toBe('');
    expect(root.querySelectorAll('.naviiflow-node').length).toBe(4);
  });

  it('dragging a selected parent with a selected child moves the child once', () => {
    const { store, drag } = mount(graph());
    store.setSelection({ nodes: ['g', 'c1'] });
    drag('g', 30, 0);
    expect(store.getNode('g')?.position).toEqual({ x: 130, y: 100 });
    expect(store.getNode('c1')?.position).toEqual({ x: 10, y: 10 });
  });

  it("extent 'parent' keeps a child inside its parent; an array extent is relative to the parent", () => {
    const s = graph();
    s.nodes[1] = { ...s.nodes[1], extent: 'parent' };
    s.nodes[2] = {
      ...s.nodes[2],
      extent: [
        [0, 0],
        [200, 160],
      ],
    };
    const { store, drag } = mount(s);
    drag('c1', 1000, -1000);
    // Parent box: x 100..400, y 100..300; c1 is 100 × 50.
    expect(store.getNode('c1')?.position).toEqual({ x: 200, y: 0 });
    drag('c2', 1000, 1000);
    expect(store.getNode('c2')?.position).toEqual({ x: 100, y: 110 });
  });

  it('expandParent: the parent grows to hold a child dragged out, and the other children stay put on screen', () => {
    const s = graph();
    s.nodes[1] = { ...s.nodes[1], expandParent: true };
    const { store, drag, at } = mount(s);
    drag('c1', -60, 250); // c1 to world (50, 360): left of and below the group
    const g = store.getNode('g')!;
    expect(g.position).toEqual({ x: 50, y: 100 });
    expect([g.width, g.height]).toEqual([350, 310]);
    expect(at('c1')).toBe('translate(50px, 360px)');
    expect(at('c2')).toBe('translate(250px, 200px)'); // where it was
  });

  it('deleting a parent deletes everything inside it, and their edges; onBeforeDelete is asked with all of it', async () => {
    const asked: string[] = [];
    const s = graph({
      edges: [
        { id: 'c1-out', source: 'c1', sourceHandle: 'out', target: 'out', targetHandle: 'in' },
        { id: 'c1-c2', source: 'c1', sourceHandle: 'out', target: 'c2', targetHandle: 'in' },
      ],
    });
    const { store } = mount(s, {
      onBeforeDelete: (d: { nodes: FlowNode[]; edges: FlowEdge[] }) => {
        asked.push(`${d.nodes.map((x) => x.id).sort()}|${d.edges.map((x) => x.id).sort()}`);
        return true;
      },
    });
    store.setSelection({ nodes: ['g'] });
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
    await Promise.resolve();
    expect(asked).toEqual(['c1,c2,g|c1-c2,c1-out']);
    expect(store.nodeIds()).toEqual(['out']);
    expect(store.edges).toEqual([]);
  });

  it('changeParent keeps the node where it is drawn, and refuses a loop', () => {
    const { store, instance, at } = mount(graph());
    instance().changeParent('out', 'g');
    expect(store.getNode('out')).toMatchObject({ parentId: 'g', position: { x: 500, y: 0 } });
    expect(at('out')).toBe('translate(600px, 100px)');
    instance().changeParent('c1', null);
    expect(store.getNode('c1')?.parentId).toBeUndefined();
    expect(store.getNode('c1')?.position).toEqual({ x: 110, y: 110 });
    instance().changeParent('g', 'c2'); // g would end up inside itself
    expect(store.getNode('g')?.parentId).toBeUndefined();
  });

  it('a box selects children by where they are drawn', () => {
    const { root, store, press, moveTo, release } = mount(graph(), { selectionOnDrag: true });
    const pane = root.querySelector('.naviiflow-container')!;
    press(pane, 105, 105);
    moveTo(215, 165); // covers c1 (110..210 × 110..160) only
    release(215, 165);
    expect(store.selectedNodeIds()).toEqual(['c1']);
  });

  it('edges run from where the nodes are drawn; one to a child is drawn above the nodes', async () => {
    seenEdges.clear();
    const s = graph({
      edges: [
        { id: 'top', type: 'probe', source: 'out', sourceHandle: 'out', target: 'c1', targetHandle: 'in' },
        { id: 'from-child', type: 'probe', source: 'c2', sourceHandle: 'out', target: 'out', targetHandle: 'in' },
        { id: 'flat', type: 'probe', source: 'out', sourceHandle: 'out', target: 'g', targetHandle: null },
      ],
    });
    s.nodes[0] = { ...s.nodes[0], type: 'box' }; // give the group handles for the flat edge
    const { root } = mount(s);
    await new Promise((r) => setTimeout(r, 40));
    // happy-dom measures no handles, so the end is c1's centre: drawn at (110, 110) + (50, 25).
    // Drawn from its own (relative) position it would be (60, 35).
    expect([seenEdges.get('top')!.tx, seenEdges.get('top')!.ty]).toEqual([160, 135]);
    // And from a child: c2 is drawn at (250, 200).
    expect([seenEdges.get('from-child')!.sx, seenEdges.get('from-child')!.sy]).toEqual([300, 225]);
    expect(root.querySelector('.naviiflow-edge-layer-above [data-edge-id="top"]')).not.toBeNull();
    expect(root.querySelector('.naviiflow-edge-layer-above')!.getAttribute('data-z')).toBe('1');
    expect(root.querySelector('.naviiflow-edge-layer:not(.naviiflow-edge-layer-above) [data-edge-id="flat"]')).not.toBeNull();
  });

  it('hidden nodes and edges are not drawn, nor the edges of hidden nodes; zIndex orders nodes', () => {
    const s = graph({
      edges: [
        { id: 'to-hidden', source: 'out', sourceHandle: 'out', target: 'c2', targetHandle: 'in' },
        { id: 'hidden', source: 'out', sourceHandle: 'out', target: 'c1', targetHandle: 'in', hidden: true },
      ],
    });
    s.nodes[2] = { ...s.nodes[2], hidden: true };
    s.nodes[3] = { ...s.nodes[3], zIndex: 5 };
    const { root, nodeEl } = mount(s);
    expect(nodeEl('c2')).toBeNull();
    expect(root.querySelector('[data-edge-id="to-hidden"]')).toBeNull();
    expect(root.querySelector('[data-edge-id="hidden"]')).toBeNull();
    expect(nodeEl('out')!.style.zIndex).toBe('5');
  });

  it('nodeOrigin [0.5, 0.5]: position names the centre', () => {
    const { at } = mount({ nodes: [n('a', 100, 100)], edges: [] }, { nodeOrigin: [0.5, 0.5] });
    expect(at('a')).toBe('translate(50px, 75px)');
  });

  it('keeps parentId and the other fields through toObject (React Flow data round-trips)', () => {
    const s = graph();
    s.nodes[1] = { ...s.nodes[1], extent: 'parent', expandParent: true, zIndex: 3, origin: [0.5, 0.5], hidden: false };
    const store = createFlowStore(s);
    expect(store.toObject().nodes[1]).toEqual(s.nodes[1]);
  });

  it('a node handed another parent at run time redraws there', () => {
    const [snap] = createSignal(graph());
    const { store, at } = mount(snap());
    store.applyNodeChanges([{ type: 'replace', id: 'c1', item: { ...store.toObject().nodes[1], parentId: undefined } as FlowNode }]);
    expect(at('c1')).toBe('translate(10px, 10px)');
  });
});

describe('selected over the rest', () => {
  const linked = () =>
    graph({
      edges: [
        { id: 'flat', source: 'out', target: 'free' },
        { id: 'to-child', source: 'out', target: 'c1' },
      ],
      nodes: [...graph().nodes, n('free', 900, 100)],
    });
  const layerOf = (root: HTMLElement, id: string) =>
    root.querySelector(`[data-edge-id="${id}"]`)!.closest('.naviiflow-edge-layer')!.getAttribute('data-z') ?? '0';

  it('elevateNodesOnSelect (default true): a selected node is +1000, its children above it', () => {
    const { store, nodeEl } = mount(graph());
    store.setSelection({ nodes: ['g'] });
    flush();
    expect([nodeEl('g')!.style.zIndex, nodeEl('c1')!.style.zIndex, nodeEl('out')!.style.zIndex]).toEqual(['1000', '1001', '']);
    const off = mount(graph(), { elevateNodesOnSelect: false });
    off.store.setSelection({ nodes: ['out'] });
    flush();
    expect(off.nodeEl('out')!.style.zIndex).toBe('');
  });

  it('elevateEdgesOnSelect: a selected edge, or one at a selected node, comes over its ends', () => {
    const { root, store } = mount(linked(), { elevateEdgesOnSelect: true, elevateNodesOnSelect: false });
    expect([layerOf(root, 'flat'), layerOf(root, 'to-child')]).toEqual(['0', '1']);
    store.setSelection({ edges: ['flat'] });
    flush();
    expect(layerOf(root, 'flat')).toBe('1000');
    store.setSelection({ nodes: ['c1'] });
    flush();
    expect([layerOf(root, 'flat'), layerOf(root, 'to-child')]).toEqual(['0', '1000']);
    // With selected nodes raised too, the edge follows the higher end (c1: zIndex 5 + 1000).
    const s = linked();
    s.nodes[1] = { ...s.nodes[1], zIndex: 5 };
    const both = mount(s, { elevateEdgesOnSelect: true });
    both.store.setSelection({ nodes: ['c1'] });
    flush();
    expect(layerOf(both.root, 'to-child')).toBe('1005');
    // Default off: selection does not move edges.
    const plain = mount(linked());
    plain.store.setSelection({ edges: ['flat'] });
    flush();
    expect(layerOf(plain.root, 'flat')).toBe('0');
  });
});

describe('EdgeToolbar', () => {
  function ToolbarEdge(props: EdgeProps) {
    return (
      <>
        <path class="tb-edge" d="" />
        <EdgeToolbar edgeId={props.id} x={50} y={20} alignY="bottom">
          <button class="tb-button">x</button>
        </EdgeToolbar>
      </>
    );
  }
  function ShownEdge(props: EdgeProps) {
    return (
      <EdgeToolbar edgeId={props.id} x={0} y={0} isVisible alignX="left">
        <i class="always" />
      </EdgeToolbar>
    );
  }
  const snapshot = (type: string): FlowSnapshot => ({
    nodes: [n('a', 0, 0), n('b', 300, 0)],
    edges: [{ id: 'e', source: 'a', target: 'b', type }],
    viewport: { x: 10, y: 5, zoom: 2 },
  });

  it('shows while its edge is selected, at the point in screen space', () => {
    const root = document.createElement('div');
    document.body.appendChild(root);
    let store!: FlowStore;
    dispose = render(() => {
      store = createFlowStore(snapshot('tb'));
      return <FlowCanvas store={store} nodeTypes={TYPES} edgeTypes={{ tb: ToolbarEdge }} />;
    }, root);
    expect(root.querySelector('.naviiflow-edge-toolbar')).toBeNull();
    store.setSelection({ edges: ['e'] });
    flush();
    const bar = root.querySelector<HTMLElement>('.naviiflow-node-toolbars .naviiflow-edge-toolbar')!;
    expect(bar.dataset.toolbarForEdge).toBe('e');
    expect(bar.style.transform).toBe('translate(110px, 45px) translate(-50%, -100%)');
    // A press on it is the toolbar's: the selection stays.
    bar.querySelector('.tb-button')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
    expect(store.selectedEdgeIds()).toEqual(['e']);
    store.clearSelection();
    flush();
    expect(root.querySelector('.naviiflow-edge-toolbar')).toBeNull();
  });

  it('isVisible shows it whatever the selection', () => {
    const root = document.createElement('div');
    document.body.appendChild(root);
    dispose = render(
      () => <FlowCanvas store={createFlowStore(snapshot('shown'))} nodeTypes={TYPES} edgeTypes={{ shown: ShownEdge }} />,
      root,
    );
    expect(root.querySelector<HTMLElement>('.naviiflow-edge-toolbar .always')).not.toBeNull();
    expect(root.querySelector<HTMLElement>('.naviiflow-edge-toolbar')!.style.transform).toBe('translate(10px, 5px) translate(0%, -50%)');
  });
});
