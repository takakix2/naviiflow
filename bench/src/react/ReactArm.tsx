import {
  addEdge,
  Background,
  BackgroundVariant,
  Connection,
  Edge,
  Handle,
  MiniMap,
  Node,
  NodeProps,
  NodeTypes,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import React, { memo, useCallback, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { BenchConfig, BenchNodeData, createBenchGraph, queryDomHelpers } from '../shared/graph';

type RFBenchNode = Node<BenchNodeData, 'bench'>;

function LightBenchNodeRaw({ id, data, selected }: NodeProps<RFBenchNode>) {
  return (
    <div className={`bench-node ${selected ? 'bench-node-selected' : ''}`} data-bench-node={id}>
      <div className="bench-drag-area" data-bench-drag={id}>
        <span className="bench-tag">NODE</span>
        <span className={`bench-badge ${data.status === 'busy' ? 'bench-badge-warn' : ''}`}>{data.status}</span>
      </div>
      <div className="bench-title-row">
        <span className="bench-title">{data.label}</span>
        <span className="bench-val" data-bench-val={id}>
          {data.value}
        </span>
      </div>
      <Handle type="target" position={Position.Left} id="in" />
      <Handle type="source" position={Position.Right} id="out" />
    </div>
  );
}

function RichBenchNodeRaw({ id, data, selected }: NodeProps<RFBenchNode>) {
  return (
    <div className={`bench-node ${selected ? 'bench-node-selected' : ''}`} data-bench-node={id}>
      <div className="bench-drag-area" data-bench-drag={id}>
        <span className="bench-tag">STAGE</span>
        <span className={`bench-badge ${data.status === 'busy' ? 'bench-badge-warn' : ''}`}>{data.status}</span>
      </div>
      <div className="bench-title-row">
        <span className="bench-title">{data.label}</span>
        <span className="bench-val" data-bench-val={id}>
          {data.value}
        </span>
      </div>
      <div className="bench-controls-row">
        <input className="nodrag bench-input" type="text" readOnly value={`${data.mode}:${data.value}`} />
        <select className="nodrag bench-select" value={data.mode} onChange={() => {}}>
          <option value="stream">stream</option>
          <option value="batch">batch</option>
          <option value="sync">sync</option>
        </select>
      </div>
      <div className="bench-metrics-row">
        <span>rps:{data.rps}</span>
        <span>q:{data.value % 17}</span>
        <span>ok</span>
      </div>
      <Handle type="target" position={Position.Left} id="in" />
      <Handle type="source" position={Position.Right} id="out" />
    </div>
  );
}

const LightBenchNodeMemo = memo(LightBenchNodeRaw);
const RichBenchNodeMemo = memo(RichBenchNodeRaw);

const LIGHT_TYPES_MEMO: NodeTypes = { bench: LightBenchNodeMemo };
const RICH_TYPES_MEMO: NodeTypes = { bench: RichBenchNodeMemo };
const LIGHT_TYPES_UNMEMO: NodeTypes = { bench: LightBenchNodeRaw };
const RICH_TYPES_UNMEMO: NodeTypes = { bench: RichBenchNodeRaw };

export function mountReactArm(root: HTMLElement, config: BenchConfig) {
  const spec = createBenchGraph(config.count, config.kind);
  const t0 = performance.now();
  const isUnmemo = config.engine === 'reactflow-unmemo';

  function App() {
    const [nodes, setNodes, onNodesChange] = useNodesState<RFBenchNode>(spec.nodes as RFBenchNode[]);
    const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(spec.edges as Edge[]);
    const initializedRef = useRef(false);

    const onConnectMemo = useCallback((connection: Connection) => setEdges((eds) => addEdge(connection, eds)), [setEdges]);

    // In the unmemoised variant, simulate common naive patterns (inline callback + reading selected count from nodes)
    const selectedCount = isUnmemo ? nodes.filter((n) => n.selected).length : 0;

    useEffect(() => {
      if (initializedRef.current) return;
      initializedRef.current = true;

      const visibleSetCache = new Map<number, Set<string>>();
      const getPoolSet = (count: number) => {
        let s = visibleSetCache.get(count);
        if (!s) {
          s = new Set(spec.visibleNodeIds.slice(0, Math.min(count, spec.visibleNodeIds.length)));
          visibleSetCache.set(count, s);
        }
        return s;
      };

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
              const idSet = new Set(ids);
              setNodes((nds) =>
                nds.map((n) => {
                  const want = idSet.has(n.id);
                  return Boolean(n.selected) === want ? n : { ...n, selected: want };
                }),
              );
            },
            clearSelection: () => {
              setNodes((nds) => nds.map((n) => (n.selected ? { ...n, selected: false } : n)));
            },
            stepDataStream: (tick: number, count: number) => {
              const poolSet = getPoolSet(count);
              let idx = 0;
              setNodes((nds) =>
                nds.map((n) => {
                  if (!poolSet.has(n.id)) return n;
                  const i = idx++;
                  const nextVal = tick * 100 + i;
                  return {
                    ...n,
                    data: {
                      ...n.data,
                      value: nextVal,
                      status: (tick + i) % 3 === 0 ? 'busy' : 'ok',
                      rps: 100 + ((tick + i * 7) % 90),
                    },
                  };
                }),
              );
            },
          };
          window.__benchReady = true;
        });
      });
    }, [setNodes]);

    const nodeTypes = isUnmemo
      ? config.kind === 'rich'
        ? RICH_TYPES_UNMEMO
        : LIGHT_TYPES_UNMEMO
      : config.kind === 'rich'
        ? RICH_TYPES_MEMO
        : LIGHT_TYPES_MEMO;

    return (
      <div className="bench-root" data-bench-engine={config.engine} data-bench-count={String(config.count)} data-bench-kind={config.kind}>
        <div className="bench-hud">
          {config.engine} | {config.count} nodes ({spec.edges.length} edges) | {config.kind}
          {isUnmemo ? ` | sel:${selectedCount}` : ''}
        </div>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          defaultViewport={spec.viewport}
          colorMode="dark"
          minZoom={0.1}
          maxZoom={4}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={isUnmemo ? (c) => setEdges((eds) => addEdge(c, eds)) : onConnectMemo}
          onNodeClick={isUnmemo ? () => {} : undefined}
          proOptions={{ hideAttribution: true }}
        >
          <Background variant={BackgroundVariant.Dots} gap={24} />
          {config.minimap ? <MiniMap pannable zoomable /> : null}
        </ReactFlow>
      </div>
    );
  }

  createRoot(root).render(<App />);
}
