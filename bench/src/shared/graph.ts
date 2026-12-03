export type EngineKind = 'naviiflow' | 'naviiflow-cull' | 'reactflow' | 'reactflow-unmemo' | 'dschz' | 'dschz-nocull';
export type NodeKind = 'light' | 'rich';

export interface BenchNodeData extends Record<string, unknown> {
  label: string;
  value: number;
  status: 'ok' | 'busy';
  mode: string;
  rps: number;
}

export interface BenchNodeItem {
  id: string;
  type: 'bench';
  position: { x: number; y: number };
  width: number;
  height: number;
  data: BenchNodeData;
  selected?: boolean;
}

export interface BenchEdgeItem {
  id: string;
  source: string;
  sourceHandle: string;
  target: string;
  targetHandle: string;
}

export interface BenchConfig {
  engine: EngineKind;
  count: number;
  kind: NodeKind;
  minimap: boolean;
}

export interface BenchGraphSpec {
  nodes: BenchNodeItem[];
  edges: BenchEdgeItem[];
  viewport: { x: number; y: number; zoom: number };
  targetNodeId: string;
  visibleNodeIds: string[];
}

export interface BenchHarness {
  engine: EngineKind;
  nodeCount: number;
  edgeCount: number;
  kind: NodeKind;
  minimap: boolean;
  mountMs: number;
  targetNodeId: string;
  visibleNodeIds: string[];
  getRenderedCounts: () => { nodes: number; edges: number };
  getNodeScreenRect: (id: string) => { x: number; y: number; width: number; height: number } | null;
  getNodeDragPoint: (id: string) => { x: number; y: number } | null;
  getNodeValueText: (id: string) => string | null;
  getViewportTransform: () => string;
  selectNodes: (ids: string[]) => void;
  clearSelection: () => void;
  stepDataStream: (tick: number, count: number) => void;
}

declare global {
  interface Window {
    __bench?: BenchHarness;
    __benchReady?: boolean;
  }
}

export const INITIAL_VIEWPORT = { x: 30, y: 30, zoom: 0.5 };

export function parseBenchConfig(search: string): BenchConfig {
  const params = new URLSearchParams(search);
  const rawEngine = params.get('engine');
  const engine: EngineKind =
    rawEngine === 'naviiflow-cull' ||
    rawEngine === 'reactflow' ||
    rawEngine === 'reactflow-unmemo' ||
    rawEngine === 'dschz' ||
    rawEngine === 'dschz-nocull'
      ? rawEngine
      : 'naviiflow';
  const rawCount = Number(params.get('count') ?? '500');
  const count = Number.isFinite(rawCount) && rawCount > 0 ? Math.floor(rawCount) : 500;
  const kind: NodeKind = params.get('kind') === 'rich' ? 'rich' : 'light';
  const minimap = params.get('minimap') === '1';
  return { engine, count, kind, minimap };
}

export function createBenchGraph(nodeCount: number, kind: NodeKind): BenchGraphSpec {
  const cols = Math.ceil(Math.sqrt(nodeCount));
  const width = kind === 'rich' ? 200 : 160;
  const height = kind === 'rich' ? 124 : 68;
  const spacingX = kind === 'rich' ? 270 : 230;
  const spacingY = kind === 'rich' ? 170 : 110;

  const nodes: BenchNodeItem[] = [];
  const edges: BenchEdgeItem[] = [];
  const visibleNodeIds: string[] = [];

  // Under 1280x800 with viewport { x: 30, y: 30, zoom: 0.5 }, world visible box is roughly 0..2500 x 0..1540
  const maxVisCol = kind === 'rich' ? 7 : 9;
  const maxVisRow = kind === 'rich' ? 7 : 12;

  for (let i = 0; i < nodeCount; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const id = `b-${i}`;
    nodes.push({
      id,
      type: 'bench',
      position: { x: 40 + col * spacingX, y: 40 + row * spacingY },
      width,
      height,
      data: {
        label: `Worker #${i + 1}`,
        value: i * 3,
        status: i % 5 === 0 ? 'busy' : 'ok',
        mode: i % 2 === 0 ? 'stream' : 'batch',
        rps: 120 + (i % 50),
      },
    });

    if (col <= maxVisCol && row <= maxVisRow) {
      visibleNodeIds.push(id);
    }

    // Horizontal chain within each row
    if (col > 0) {
      edges.push({
        id: `be-h-${i}`,
        source: `b-${i - 1}`,
        sourceHandle: 'out',
        target: id,
        targetHandle: 'in',
      });
    }
    // Cross-row link every 3rd column so intermediate nodes drive multiple edges
    if (row > 0 && col % 3 === 1) {
      edges.push({
        id: `be-v-${i}`,
        source: `b-${i - cols}`,
        sourceHandle: 'out',
        target: id,
        targetHandle: 'in',
      });
    }
  }

  // Pick a well-connected visible interior node (row 1, col 1) when available
  const preferredIdx = cols + 1;
  const targetNodeId = preferredIdx < nodeCount ? `b-${preferredIdx}` : 'b-0';

  return {
    nodes,
    edges,
    viewport: { ...INITIAL_VIEWPORT },
    targetNodeId,
    visibleNodeIds,
  };
}

const SELECTORS: Record<EngineKind, { node: string; edge: string; viewport: string }> = {
  naviiflow: { node: '.naviiflow-node', edge: '.naviiflow-edge', viewport: '.naviiflow-world' },
  'naviiflow-cull': { node: '.naviiflow-node', edge: '.naviiflow-edge', viewport: '.naviiflow-world' },
  reactflow: { node: '.react-flow__node', edge: '.react-flow__edge', viewport: '.react-flow__viewport' },
  'reactflow-unmemo': {
    node: '.react-flow__node',
    edge: '.react-flow__edge',
    viewport: '.react-flow__viewport',
  },
  dschz: { node: '.solid-flow__node', edge: '.solid-flow__edge', viewport: '.solid-flow__viewport' },
  'dschz-nocull': {
    node: '.solid-flow__node',
    edge: '.solid-flow__edge',
    viewport: '.solid-flow__viewport',
  },
};

export function queryDomHelpers(engine: EngineKind) {
  const sel = SELECTORS[engine];
  return {
    getRenderedCounts: () => ({
      nodes: document.querySelectorAll(sel.node).length,
      edges: document.querySelectorAll(sel.edge).length,
    }),
    getNodeScreenRect: (id: string) => {
      const el = document.querySelector(`[data-bench-node="${id}"]`);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    },
    getNodeDragPoint: (id: string) => {
      const el = document.querySelector(`[data-bench-drag="${id}"]`);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    },
    getNodeValueText: (id: string) => {
      const el = document.querySelector(`[data-bench-val="${id}"]`);
      return el ? el.textContent : null;
    },
    getViewportTransform: () => {
      const el = document.querySelector(sel.viewport) as HTMLElement | null;
      return el ? el.style.transform : '';
    },
  };
}
