import '@dschz/solid-flow/style.css';
import '../../src/shared/bench.css';

import {
  Background,
  createEdgeStore,
  createNodeStore,
  Handle,
  MiniMap,
  type NodeProps,
  type NodeTypes,
  SolidFlow,
} from '@dschz/solid-flow';
import { render } from '@solidjs/web';
import { Show } from 'solid-js';

import { type BenchConfig, type BenchNodeData, createBenchGraph, parseBenchConfig, queryDomHelpers } from '../../src/shared/graph';

function LightBenchNode(props: NodeProps<BenchNodeData, 'bench'>) {
  return (
    <div class={`bench-node ${props.selected ? 'bench-node-selected' : ''}`} data-bench-node={props.id}>
      <div class="bench-drag-area" data-bench-drag={props.id}>
        <span class="bench-tag">NODE</span>
        <span class={`bench-badge ${props.data.status === 'busy' ? 'bench-badge-warn' : ''}`}>{props.data.status}</span>
      </div>
      <div class="bench-title-row">
        <span class="bench-title">{props.data.label}</span>
        <span class="bench-val" data-bench-val={props.id}>
          {props.data.value}
        </span>
      </div>
      <Handle type="target" position="left" id="in" />
      <Handle type="source" position="right" id="out" />
    </div>
  );
}

function RichBenchNode(props: NodeProps<BenchNodeData, 'bench'>) {
  return (
    <div class={`bench-node ${props.selected ? 'bench-node-selected' : ''}`} data-bench-node={props.id}>
      <div class="bench-drag-area" data-bench-drag={props.id}>
        <span class="bench-tag">STAGE</span>
        <span class={`bench-badge ${props.data.status === 'busy' ? 'bench-badge-warn' : ''}`}>{props.data.status}</span>
      </div>
      <div class="bench-title-row">
        <span class="bench-title">{props.data.label}</span>
        <span class="bench-val" data-bench-val={props.id}>
          {props.data.value}
        </span>
      </div>
      <div class="bench-controls-row">
        <input class="nodrag bench-input" type="text" readonly value={`${props.data.mode}:${props.data.value}`} />
        <select class="nodrag bench-select" value={props.data.mode}>
          <option value="stream">stream</option>
          <option value="batch">batch</option>
          <option value="sync">sync</option>
        </select>
      </div>
      <div class="bench-metrics-row">
        <span>rps:{props.data.rps}</span>
        <span>q:{props.data.value % 17}</span>
        <span>ok</span>
      </div>
      <Handle type="target" position="left" id="in" />
      <Handle type="source" position="right" id="out" />
    </div>
  );
}

const LIGHT_TYPES = { bench: LightBenchNode } satisfies NodeTypes;
const RICH_TYPES = { bench: RichBenchNode } satisfies NodeTypes;

function mountDschzArm(root: HTMLElement, config: BenchConfig) {
  const spec = createBenchGraph(config.count, config.kind);
  const t0 = performance.now();
  // The always-on CSS culling hides off-screen elements; `cullable: false` opts out,
  // which puts this arm on the same footing as the others (they cull nothing).
  const cull = config.engine === 'dschz';
  const [nodes, setNodes] = createNodeStore<typeof LIGHT_TYPES>(cull ? spec.nodes : spec.nodes.map((n) => ({ ...n, cullable: false })));
  const [edges] = createEdgeStore(cull ? spec.edges : spec.edges.map((e) => ({ ...e, cullable: false })));

  function App() {
    return (
      <div class="bench-root" data-bench-engine={config.engine} data-bench-count={String(config.count)} data-bench-kind={config.kind}>
        <div class="bench-hud">
          {config.engine} | {config.count} nodes ({spec.edges.length} edges) | {config.kind}
        </div>
        <SolidFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={config.kind === 'rich' ? RICH_TYPES : LIGHT_TYPES}
          initialViewport={spec.viewport}
          forceColorMode="dark"
          minZoom={0.1}
          maxZoom={4}
          proOptions={{ hideAttribution: true }}
        >
          <Background variant="dots" gap={24} />
          <Show when={config.minimap}>
            <MiniMap pannable zoomable />
          </Show>
        </SolidFlow>
      </div>
    );
  }

  render(() => <App />, root);

  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      const mountMs = performance.now() - t0;
      const pool = spec.visibleNodeIds;
      const indexById = new Map(spec.nodes.map((n, i) => [n.id, i]));
      window.__bench = {
        engine: config.engine,
        nodeCount: spec.nodes.length,
        edgeCount: spec.edges.length,
        kind: config.kind,
        minimap: config.minimap,
        mountMs,
        targetNodeId: spec.targetNodeId,
        visibleNodeIds: pool,
        ...queryDomHelpers(config.engine),
        selectNodes: (ids: string[]) => {
          const want = new Set(ids);
          setNodes((draft) => {
            for (const n of draft) {
              const sel = want.has(n.id);
              if (Boolean(n.selected) !== sel) n.selected = sel;
            }
          });
        },
        clearSelection: () => {
          setNodes((draft) => {
            for (const n of draft) if (n.selected) n.selected = false;
          });
        },
        stepDataStream: (tick: number, count: number) => {
          const limit = Math.min(count, pool.length);
          setNodes((draft) => {
            for (let i = 0; i < limit; i++) {
              const n = draft[indexById.get(pool[i])!]!;
              const data = n.data as BenchNodeData;
              data.value = tick * 100 + i;
              data.status = (tick + i) % 3 === 0 ? 'busy' : 'ok';
              data.rps = 100 + ((tick + i * 7) % 90);
            }
          });
        },
      };
      window.__benchReady = true;
    });
  });
}

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root');
mountDschzArm(root, parseBenchConfig(window.location.search));
