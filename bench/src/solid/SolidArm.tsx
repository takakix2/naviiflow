/** @jsxImportSource @solidjs/web */
import { onSettled, Show } from 'solid-js';
import { render } from '@solidjs/web';
import { Background, createFlowStore, Handle, MiniMap, NodeProps, NodeTypes, NaviiFlow } from 'naviiflow';
import { BenchConfig, BenchNodeData, createBenchGraph, queryDomHelpers } from '../shared/graph';

function LightBenchNode(props: NodeProps<BenchNodeData>) {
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

function RichBenchNode(props: NodeProps<BenchNodeData>) {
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

const LIGHT_TYPES: NodeTypes = { bench: LightBenchNode };
const RICH_TYPES: NodeTypes = { bench: RichBenchNode };

export function mountSolidArm(root: HTMLElement, config: BenchConfig) {
  const spec = createBenchGraph(config.count, config.kind);
  const t0 = performance.now();
  const store = createFlowStore({
    nodes: spec.nodes,
    edges: spec.edges,
    viewport: spec.viewport,
  });

  function App() {
    onSettled(() => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          const mountMs = performance.now() - t0;
          const dom = queryDomHelpers(config.engine);
          window.__bench = {
            engine: config.engine,
            nodeCount: spec.nodes.length,
            edgeCount: spec.edges.length,
            kind: config.kind,
            minimap: config.minimap,
            mountMs,
            targetNodeId: spec.targetNodeId,
            visibleNodeIds: spec.visibleNodeIds,
            ...dom,
            selectNodes: (ids: string[]) => {
              store.setSelection({ nodes: ids });
            },
            clearSelection: () => {
              store.clearSelection();
            },
            stepDataStream: (tick: number, count: number) => {
              const pool = spec.visibleNodeIds;
              const limit = Math.min(count, pool.length);
              store.batch(() => {
                for (let i = 0; i < limit; i++) {
                  const id = pool[i];
                  const nextVal = tick * 100 + i;
                  store.updateNodeData(id, {
                    value: nextVal,
                    status: (tick + i) % 3 === 0 ? 'busy' : 'ok',
                    rps: 100 + ((tick + i * 7) % 90),
                  });
                }
              });
            },
          };
          window.__benchReady = true;
        });
      });
    });

    return (
      <div class="bench-root" data-bench-engine={config.engine} data-bench-count={String(config.count)} data-bench-kind={config.kind}>
        <div class="bench-hud">
          {config.engine} | {config.count} nodes ({spec.edges.length} edges) | {config.kind}
        </div>
        <NaviiFlow
          store={store}
          nodeTypes={config.kind === 'rich' ? RICH_TYPES : LIGHT_TYPES}
          colorMode="dark"
          minZoom={0.1}
          maxZoom={4}
          hideOffscreenElements={config.engine === 'naviiflow-cull'}
        >
          <Background variant="dots" gap={24} />
          <Show when={config.minimap}>
            <MiniMap pannable zoomable />
          </Show>
        </NaviiFlow>
      </div>
    );
  }

  render(() => <App />, root);
}
