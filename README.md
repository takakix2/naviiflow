# NaviiFlow

An engine for building node editors with [SolidJS](https://www.solidjs.com/) 2.0 — not only the
canvas, but what makes it an editor: undo and redo, context menus, the ways to select, the mouse
and trackpad conventions, a minimap. Diagrams, mind maps, dataflow editors: the parts every one of
them needs are here, and the rest is yours.

It renders with DOM (nodes) and SVG (edges), and with Solid's fine-grained reactivity there is no
virtual DOM: moving one node updates that node and its edges, and nothing else. Its data shape is
React Flow v12's (`position` / `data` / `source` / `sourceHandle`, `nodeTypes`, `<Handle>`…), so
saved graphs and much of the code carry over — see [Coming from React Flow](#coming-from-react-flow).

> **Status: pre-release.** The API may still change before 1.0.
> The package is not on npm yet.

## Key Features

- **Easy to use:** zooming and panning (wheel, trackpad, pinch), single and multi selection,
  box selection, keyboard shortcuts and touch input work out of the box
- **Customizable:** custom node types with any number of handles, custom edge types, and the
  built-in edges `default` (bezier), `simplebezier`, `straight`, `step` and `smoothstep` with arrow
  markers
- **Fast rendering:** dragging a node costs about the same with 25 nodes or 300 — see
  [`BENCHMARK.md`](./BENCHMARK.md) for a comparison with React Flow
- **Hooks and utils:** `useNaviiFlow()`, `useNodes()`, `useEdges()`, `useViewport()`,
  `useConnection()` and more, plus graph helpers (`getIncomers`, `getConnectedEdges`,
  `getNodesBounds`, the edge path functions)
- **Components:** `<Background>`, `<MiniMap>`, `<Controls>`, `<Panel>`, `<NodeResizer>`,
  `<NodeToolbar>`, `<EdgeToolbar>`, `<EdgeLabelRenderer>`
- **Editor parts:** undo and redo over the whole graph (`createHistory`), right-click menus
  (`<ContextMenu>`), the desktop conventions in one object (`DESKTOP_NAVIGATION`: drag to select,
  wheel to pan, Ctrl + wheel or pinch to zoom), box selection that adds or removes by key, and a
  minimap that can draw the edges
- **Subflows:** group nodes and child nodes (`parentId`), snap to grid, reconnecting edges
- **Accessible:** keyboard navigation and screen reader labels
- **Small:** about 52 kB gzipped including the Solid 2 runtime (React Flow with React: about
  129 kB)

## Why NaviiFlow

There are two other ways to put a node editor in a web page; this is how NaviiFlow differs from them.

- **[React Flow](https://reactflow.dev)** is the reference: mature, with a large community, many examples
  and paid support. NaviiFlow keeps its data shape and much of its API, so what you know carries over. The
  difference is in the work done per frame: React Flow copies the node array and compares every node's
  props as a node moves, so the cost grows with the graph; NaviiFlow updates the one node and the edges
  attached to it. At 100 nodes, dragging takes about a third of the JS and an eighth of the allocation,
  and the bundle is less than half the size ([`BENCHMARK.md`](./BENCHMARK.md)). And if your app is
  written in Solid, it needs no React.
- **[`@dschz/solid-flow`](https://github.com/dsnchz/solid-flow)** ports React Flow and Svelte Flow to
  Solid 2 on top of xyflow's own gesture layer (`@xyflow/system`). It follows xyflow closely and has things
  NaviiFlow does not, such as server-side rendering and a store for data kept on a server. NaviiFlow is
  its own implementation (a few pieces are ported from xyflow: the edge paths, the background patterns, the markers and the minimap and toolbar geometry): in the same benchmark it is lighter
  for dragging, panning and the first render (about half the JS at 4x CPU throttling, about a quarter of
  the GCs) and about half the bundle size, and it adds the parts of an editor (undo and redo, context
  menus, navigation presets). Both share one weakness, from Solid 2: data streamed every frame into nodes
  that hold form controls is slow on a throttled CPU ([`BENCHMARK.md`](./BENCHMARK.md#4-frame-rate-with-4x-cpu-throttling-low-end-and-mobile)
  says how to avoid it).

The numbers come from one machine and one browser; [`BENCHMARK.md`](./BENCHMARK.md#limits) says what they
do not cover.

## Installation

NaviiFlow is not on npm yet. Until it is, use it from a clone: it is TypeScript source, compiled by your
bundler with Solid's plugin. It needs `solid-js` and `@solidjs/web` 2.0.

```bash
git clone https://github.com/takakix2/naviiflow.git
npm install solid-js@2 @solidjs/web@2
npm install -D @solidjs/vite-plugin
```

Then point `naviiflow` at the clone, here with Vite (the [`bench/`](./bench/vite.config.ts) does the same):

```ts
// vite.config.ts
import { fileURLToPath } from 'node:url';
import solid from '@solidjs/vite-plugin';
import { defineConfig } from 'vite';

const NAVIIFLOW = fileURLToPath(new URL('../naviiflow', import.meta.url));

export default defineConfig({
  plugins: [solid()],
  resolve: {
    alias: [{ find: /^naviiflow$/, replacement: `${NAVIIFLOW}/src/index.ts` }],
    dedupe: ['solid-js', '@solidjs/web'],
  },
  server: { fs: { allow: ['.', NAVIIFLOW] } },
});
```

The stylesheet is imported by the canvas itself; there is no separate CSS file to import.

## Quickstart

```tsx
import { NaviiFlow, MiniMap, Controls, Background, createFlowStore } from 'naviiflow';

const store = createFlowStore({
  nodes: [
    { id: '1', position: { x: 0, y: 0 }, data: { label: '1' } },
    { id: '2', position: { x: 0, y: 100 }, data: { label: '2' } },
  ],
  edges: [{ id: 'e1-2', source: '1', target: '2' }],
});

export function Flow() {
  return (
    <div style={{ width: '100vw', height: '100vh' }}>
      <NaviiFlow store={store} fitView>
        <MiniMap />
        <Controls />
        <Background />
      </NaviiFlow>
    </div>
  );
}
```

Dragging, selecting, connecting and deleting already update the store. Read the graph back with
`store.toObject()` (the same `{ nodes, edges, viewport }` shape you passed in) and load another one
with `store.replaceGraph(snapshot)`.

### Custom nodes

```tsx
import { NaviiFlow, Handle, Position, type NodeProps, type NodeTypes } from 'naviiflow';

function ColorNode(props: NodeProps) {
  return (
    <div class="color-node" style={{ background: String(props.data.color) }}>
      <Handle type="target" position={Position.Left} />
      {String(props.data.label)}
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

const nodeTypes: NodeTypes = { color: ColorNode };

<NaviiFlow store={store} nodeTypes={nodeTypes} />;
```

A node whose `type` is missing from `nodeTypes` renders as the built-in `default` node, as in
React Flow.

## Coming from React Flow

Most props, components and hooks have the same names and do the same thing. The differences:

- **The store owns the state.** Instead of `nodes` / `edges` props, you create a store with
  `createFlowStore()` and pass it as `store`. Change the graph through the store
  (`setNodes`, `addNode`, `updateNodeData`, `addEdge`, `applyNodeChanges`, …) or through
  `useNaviiFlow()`.
- **`onNodesChange` / `onEdgesChange` are notifications.** They are called after the changes have
  been applied, so the app does not apply them and cannot rewrite them. To refuse a connection,
  use `isValidConnection`; to refuse a deletion, `onBeforeDelete`. You can also listen outside the
  canvas with `store.subscribe({ nodes, edges, selection })`.
- **Reactive reads are accessors.** `store.nodes()`, `useNodes()()`, `useViewport()()`.
  The instance from `useNaviiFlow()` / `onInit` is imperative, like `useReactFlow()`: calling
  `flow.getNodes()` inside JSX or a memo does **not** track changes — use `useNodes()` there.
- **Moving the viewport from your own effect** (e.g. calling `fitView()` in an effect callback)
  triggers Solid 2's `FLUSH_IN_EFFECT_CALLBACK` warning in development. Use the `fitView` prop, or
  wrap the call in `queueMicrotask`.
- **Form controls inside nodes:** Solid 2 treats `<input value>` and `<select value>` as
  controlled and writes them again whenever anything else in the same element group changes. In
  nodes with many controls, put each control in its own component.
- **`elevateNodesOnSelect` is `true` by default** (as in React Flow): a selected node is drawn
  above the others. Pass `false` to keep the stacking order.
- **Warnings go through `onError(code, message)`** with React Flow's codes where they exist
  (`003` unknown node type, `011` unknown edge type, `008` missing handle). Without `onError`
  they are logged with `console.warn`.
- **Styling:** CSS classes and variables start with `naviiflow-` / `--naviiflow-`. Set
  `colorMode` to `'light'`, `'dark'` or `'system'`, and override the variables for your own theme.
  A saved React-style `style` object (`{ backgroundColor: … }`) on a node or edge is converted for
  you.
- **Off-screen elements:** there is no `onlyRenderVisibleElements`. `hideOffscreenElements`
  hides nodes and edges far outside the screen with `visibility: hidden`, so the browser skips
  painting them, but they stay mounted. It is off by default. If you copy the canvas's DOM (for
  an image export, say), drop the `naviiflow-culled` class from the copy.

## Development

The repository uses [Bun](https://bun.sh):

```bash
bun install
bun run test       # vitest
bun run typecheck  # tsc --noEmit
```

The benchmark against React Flow lives in [`bench/`](./bench) and the results in
[`BENCHMARK.md`](./BENCHMARK.md).

## Credits

NaviiFlow follows the design and API of [React Flow](https://reactflow.dev) by the
[xyflow](https://xyflow.com) team. Parts of the code — the edge path functions, the background
patterns and others — are ported from xyflow (MIT); its license is in
[`licenses/xyflow-LICENSE`](./licenses/xyflow-LICENSE).

## License

NaviiFlow is [MIT licensed](./LICENSE).
