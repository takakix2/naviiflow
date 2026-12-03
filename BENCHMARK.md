# Performance & Memory Benchmark — NaviiFlow vs React Flow

This document compares `naviiflow` (SolidJS 2.0) with `@xyflow/react` (React Flow v12 on React 19), on the
same graphs, with the same DOM and production builds. Section 5 adds the other SolidJS implementation,
`@dschz/solid-flow`.

Graphs have **25 / 50 / 100 / 200 / 300** nodes: the size people actually draw in mind maps, architecture
diagrams and workflow editors such as ComfyUI (tens to about 300 nodes).

At this size, on a fast desktop, every engine sits at the 60 fps cap. The differences show in **the JS time
each frame takes, how much memory is allocated (GC pressure), how long the main thread is busy, and how
well each keeps up when the CPU is slowed down**. They matter on phones, low-power laptops, WebViews
(Tauri and the like), and pages that do other heavy work at the same time.

Read [Limits](#limits) before drawing conclusions from single numbers.

---

## Summary (100 nodes, `rich` nodes with form controls)

| Metric | `naviiflow` | `reactflow` (with `memo`) | `reactflow-unmemo` (reference) | Note |
| :--- | ---: | ---: | ---: | :--- |
| **JS bundle (gzip)** | **51.9 kB** | 129.4 kB | 129.4 kB | runtime included · about **1/2.5** |
| **Drag one node: JS time** (48 moves) | **17.9 ms** | 50.4 ms | 131.1 ms | about **1/2.8**; flat in node count for `naviiflow` |
| **Drag one node: main-thread time** (48 moves) | **143.3 ms** | 164.2 ms | 251.1 ms | layout and paint included |
| **Drag one node: allocated per frame** | **29.3 KB/f** | 220.9 KB/f | 903.7 KB/f | about **1/7.5** |
| **Pan + zoom: allocated per frame** | **9.2 KB/f** | 117.4 KB/f | 113.8 KB/f | about **1/13** |
| **3 s of dragging: allocated / GCs** | **3.9 MB / 4** | 31.2 MB / 27 | 149.5 MB / 28 | about **1/8**, GCs about **1/7** |
| **Data updates (`stream20`) at CPU 4x** | 38.3 fps | **60.0 fps** | — | ⚠️ a weak spot, see section 4 |
| **Heap after mount (after GC)** | 6.3 MB | **5.9 MB** | 6.3 MB | about the same |

At 300 nodes (`rich`) the gap widens: dragging one node takes **19.1 ms** of JS against 74.3 ms (about
1/3.9), allocates **26.2 KB/f** against 446.3 KB/f (about 1/17), and 3 s of dragging comes to
**4.0 MB / 4 GCs** against 64.1 MB / 32.

---

## Setup and method

### Hardware and runtime
- **CPU**: 13th Gen Intel Core i5-13400, at full speed and with **4x CPU throttling**
  (CDP `Emulation.setCPUThrottlingRate`)
- **Browser**: headless Google Chrome 158, viewport fixed at `1280 × 800`
- **Builds**: production builds (`vite build`) served by `vite preview`, so React's development mode
  is not measured
- **Versions**: `naviiflow` 0.1.0 + `solid-js` 2.0.4 / `@xyflow/react` 12.12.1 + `react` 19.3.1 /
  `@dschz/solid-flow` 1.0.1 + `solid-js` 2.0.3
- **Date**: 2026-11-30. Each case is measured once. For each (kind, node count) the engines run
  alternately, so drift during the run falls on all of them alike.

### What is held equal
Every case shares [bench/src/shared/graph.ts](bench/src/shared/graph.ts) and
[bench/src/shared/bench.css](bench/src/shared/bench.css): node positions and sizes, edges, CSS and the
initial viewport (`zoom: 0.5`) are the same. Off-screen elements are not hidden, except by `dschz` in
section 5.

- **Graph sizes**: `25` (28 edges) / `50` (59) / `100` (117) / `200` (248) / `300` (377), nodes on a
  square grid.
- **On screen**: the initial view shows about 130 `light` nodes or about 64 `rich` nodes; the rest are
  off screen.
- **Node kinds**:
  - `light`: header, status badge, label, a number and two handles (`160 × 68 px`)
  - `rich`: all of that plus an `<input type="text">`, a `<select>` with 3 options and three metric
    columns — a realistic composite node (`200 × 124 px`)
- **Operations**:
  - `drag1`: move one node 48 times
  - `drag20`: select 20 nodes and move them 40 times (at 25 nodes that is nearly all of them)
  - `stream20`: rewrite the data of 20 nodes every frame, 60 times
  - `panZoom`: 24 pans and 24 wheel zooms
- **Engine setups**:
  - `naviiflow`: `createFlowStore` + `<NaviiFlow>`, as documented
  - `reactflow`: the officially recommended optimisation — custom nodes wrapped in `React.memo`,
    `nodeTypes` as a module constant, callbacks through `useCallback`
  - `reactflow-unmemo`: a plain implementation for reference — no `React.memo`, inline callbacks, the
    selection count read with `nodes.filter(...)`

---

## 1. Bundle size (production build)

The chunk each engine is dynamically imported as in `bench/`:

| Chunk | Raw | Gzip | CSS (raw / gzip) |
| :--- | ---: | ---: | ---: |
| **`naviiflow` + `solid-js` 2** | **147.9 kB** | **51.9 kB** | **9.8 kB / 2.1 kB** |
| **`@xyflow/react` + `react` + `react-dom`** | 406.4 kB | 129.4 kB | 15.4 kB / 2.6 kB |

Most of the `naviiflow` chunk is the Solid 2 runtime.

---

## 2. Allocation and garbage collection

With V8's allocation sampling profiler (`HeapProfiler.startSampling` with
`includeObjectsCollectedByMinorGC: true` and `includeObjectsCollectedByMajorGC: true`), we measured **all
memory allocated during an operation, including short-lived objects collected straight away (heap
churn)**, and the number and length of GCs during 180 frames (about 3 s) of continuous dragging.

### Allocation and GC with `rich` nodes

| Nodes | Engine | Heap after mount | Drag one (`drag1`) | Drag 20 (`drag20`) | Data updates (`stream20`) | Pan + zoom (`panZoom`) | 3 s drag: allocated | 3 s drag: GCs (pause) |
| ---: | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **25** | **naviiflow** | **3.3 MB** | **29.1 KB/f** | **180.1 KB/f** | **36.7 KB/f** | **9.6 KB/f** | **3.8 MB** | **4 (3.0 ms)** |
| | reactflow (memo) | 3.6 MB | 115.2 KB/f | 562.9 KB/f | 177.0 KB/f | 46.5 KB/f | 16.8 MB | 18 (8.4 ms) |
| | reactflow-unmemo | 3.8 MB | 331.9 KB/f | 849.1 KB/f | 373.2 KB/f | 42.9 KB/f | 51.4 MB | 26 (17.2 ms) |
| **50** | **naviiflow** | 4.3 MB | **30.4 KB/f** | **183.9 KB/f** | **36.5 KB/f** | **9.6 KB/f** | **3.9 MB** | **4 (2.9 ms)** |
| | reactflow (memo) | 4.4 MB | 156.6 KB/f | 622.1 KB/f | 203.1 KB/f | 67.0 KB/f | 21.7 MB | 21 (9.3 ms) |
| | reactflow-unmemo | 4.7 MB | 523.2 KB/f | 1,172.3 KB/f | 569.8 KB/f | 70.2 KB/f | 86.0 MB | 27 (21.0 ms) |
| **100** | **naviiflow** | 6.3 MB | **29.3 KB/f** | **190.2 KB/f** | **36.3 KB/f** | **9.2 KB/f** | **3.9 MB** | **4 (2.8 ms)** |
| | reactflow (memo) | 5.9 MB | 220.9 KB/f | 746.9 KB/f | 263.3 KB/f | 117.4 KB/f | 31.2 MB | 27 (11.8 ms) |
| | reactflow-unmemo | 6.3 MB | 903.7 KB/f | 2,132.1 KB/f | 955.4 KB/f | 113.8 KB/f | 149.5 MB | 28 (35.8 ms) |
| **200** | **naviiflow** | 10.5 MB | **25.5 KB/f** | **190.5 KB/f** | **36.7 KB/f** | **9.3 KB/f** | **3.8 MB** | **4 (3.5 ms)** |
| | reactflow (memo) | 9.1 MB | 333.9 KB/f | 1,043.8 KB/f | 380.9 KB/f | 213.8 KB/f | 46.6 MB | 28 (14.4 ms) |
| | reactflow-unmemo | 9.8 MB | 1,664.7 KB/f | 5,140.6 KB/f | 1,726.0 KB/f | 184.2 KB/f | 278.7 MB | 25 (76.0 ms) |
| **300** | **naviiflow** | 14.7 MB | **26.2 KB/f** | **189.9 KB/f** | **37.0 KB/f** | **9.1 KB/f** | **4.0 MB** | **4 (3.4 ms)** |
| | reactflow (memo) | 12.2 MB | 446.3 KB/f | 1,484.3 KB/f | 504.3 KB/f | 285.4 KB/f | 64.1 MB | 32 (22.7 ms) |
| | reactflow-unmemo | 13.4 MB | 2,426.3 KB/f | 5,599.1 KB/f | 2,457.0 KB/f | 255.9 KB/f | 411.5 MB | 24 (145.7 ms) |

`light` nodes follow the same pattern (at 300 nodes, `drag1` 27.0 KB/f against 448.1 KB/f; 3 s of dragging
3.8 MB / 4 GCs against 64.2 MB / 35).

### What the structure buys, and what it costs
1. **Allocation during an operation does not grow with the graph**:
   - Dragging one node allocates **about 26–30 KB per frame (about 4 MB over 3 s)** in `naviiflow` at 25
     nodes and at 300 alike. Nothing copies the node array or builds a virtual DOM tree: only the
     dragged node's position and the paths of the edges attached to it are updated.
   - In React Flow, even with `React.memo`, every drag frame copies the node array and compares the props
     of every node, so allocation grows with the node count. At 300 nodes, 3 s of dragging creates
     **64.1 MB (about 16x)** of short-lived objects and triggers **32 GCs**. On devices with little memory
     bandwidth or cache, that difference in GC frequency turns directly into dropped frames.
2. **The resident heap is about the same**:
   - Up to 100 nodes the heap after mount is about equal; at 300 nodes `naviiflow` holds 2.5 MB more
     (14.7 MB against 12.2 MB). Each node and edge keeps its own fine-grained subscriptions from the
     start: a little more memory for the wiring, in exchange for less allocation and fewer GCs while the
     user works.

---

## 3. JS time and main-thread time (CPU 1x)

From the difference in CDP `Performance.getMetrics()`: **JS time alone (`ScriptDuration`)**, which the
60 Hz cap hides, and **the main thread's total task time including layout, paint and compositing
(`TaskDuration`)**. In ms, as JS / total task.

| Case | Engine | First render (`readyMs`) | `drag1` (48) | `drag20` (40) | `stream20` (60) | `panZoom` (48) |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: |
| **25 `light`** | **naviiflow** | **58.8** | **16.9** / **60.1** | **28.7** / **72.4** | **11.8** / **63.2** | **9.6** / **53.9** |
| | reactflow (memo) | 99.7 | 34.7 / 87.8 | 43.8 / 99.3 | 33.6 / 95.5 | 17.1 / 63.6 |
| **100 `light`** | **naviiflow** | **86.2** | **17.1** / **73.7** | **31.4** / **86.3** | **12.7** / **79.8** | **8.9** / **78.3** |
| | reactflow (memo) | 108.8 | 45.0 / 122.8 | 53.1 / 130.6 | 47.6 / 135.7 | 24.4 / 100.9 |
| **300 `light`** | **naviiflow** | **145.5** | **17.6** / **107.8** | **33.7** / **131.6** | **13.4** / **125.5** | **8.1** / **123.0** |
| | reactflow (memo) | 155.6 | 70.4 / 198.0 | 73.0 / 195.9 | 73.7 / 216.1 | 40.1 / 177.7 |
| **25 `rich`** | **naviiflow** | **79.8** | **18.4** / **77.7** | **30.2** / **100.1** | **27.3** / 176.5 | **9.5** / **68.0** |
| | reactflow (memo) | 105.1 | 42.2 / 105.2 | 54.0 / 133.9 | 45.6 / **158.1** | 19.0 / 76.9 |
| **100 `rich`** | **naviiflow** | **97.4** | **17.9** / **143.3** | **34.2** / **163.0** | **26.2** / 342.1 | **8.8** / **113.2** |
| | reactflow (memo) | 124.5 | 50.4 / 164.2 | 63.2 / 184.1 | 59.3 / **225.6** | 26.8 / 149.8 |
| **300 `rich`** | **naviiflow** | **175.9** | **19.1** / **187.7** | **37.0** / **212.7** | **25.6** / **265.3** | **9.3** / **196.8** |
| | reactflow (memo) | 195.0 | 74.3 / 238.9 | 81.5 / 254.2 | 86.9 / 311.8 | 42.9 / 250.3 |

- Dragging one node costs `naviiflow` **17–19 ms** of JS whatever the node count (over 48 moves, about
  0.4 ms each). React Flow goes from 34.7 ms at 25 nodes to 74.3 ms at 300.
- For data updates on `rich` nodes (`stream20`), `naviiflow` spends less JS but, up to 100 nodes, more
  total task time. Section 4 explains why.

The 50 / 200-node values and `reactflow-unmemo` are in the output of `bun run bench -- --include-unmemo`
(`results-cpu1x.json`).

---

## 4. Frame rate with 4x CPU throttling (low-end and mobile)

Effective frame rate with the CPU slowed to a quarter, with the main thread's total task time in brackets
(ms).

| Case (CPU 4x) | Engine | First render (`readyMs`) | `drag1` fps (task) | `drag20` fps (task) | `stream20` fps (task) | `panZoom` fps (task) |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: |
| **100 `light`** | **naviiflow** | **87.2 ms** | 60.0 (**241**) | 60.0 (**296**) | 60.0 (**287**) | 60.0 (**244**) |
| | reactflow (memo) | 104.5 ms | 60.0 (443) | 60.0 (474) | 60.0 (459) | 60.0 (371) |
| **300 `light`** | **naviiflow** | **146.1 ms** | 60.0 (**389**) | 60.0 (**466**) | 60.0 (**563**) | 60.0 (**536**) |
| | reactflow (memo) | 166.1 ms | 60.0 (856) | 60.0 (785) | 60.0 (836) | 60.0 (764) |
| **100 `rich`** | **naviiflow** | **121.0 ms** | 60.0 (**601**) | 60.0 (**683**) | ⚠️ 38.3 (1,582) | 60.0 (**457**) |
| | reactflow (memo) | 138.5 ms | 60.0 (692) | 60.0 (816) | **60.0** (**922**) | 60.0 (562) |
| **200 `rich`** | **naviiflow** | **168.6 ms** | 59.4 (**657**) | 60.0 (**722**) | ⚠️ 56.3 (1,051) | 60.0 (**564**) |
| | reactflow (memo) | 177.4 ms | 60.0 (815) | 60.0 (927) | **59.0** (**945**) | 60.0 (856) |
| **300 `rich`** | naviiflow | 222.6 ms | 60.0 (**775**) | 60.0 (**929**) | ⚠️ 48.0 (1,265) | 59.1 (**783**) |
| | reactflow (memo) | **211.1 ms** | 60.0 (1,066) | 60.0 (988) | **60.0** (**936**) | 60.0 (1,062) |

- For what the user does by hand (dragging, panning, zooming), `naviiflow` has the shorter total task
  time at every size; with 300 `light` nodes it is about half.
- ⚠️ **Rewriting the data of nodes with form controls every frame drops `naviiflow` below 60 fps at CPU
  4x** (`rich` `stream20`, 38.3 fps at 100 nodes). The JS side is shorter in `naviiflow` (117.6 ms against
  228.9 ms at 100 nodes); the cost is in writing back to the DOM.
  - **The cause is how Solid 2 treats form controls.** It treats `<input value>` and `<select value>` as
    controlled and **writes the value again whenever anything in the same group of elements changes**.
    The bench's `rich` node has the number and the `<select>` in one group, so every change of the number
    rewrites the `<select>` too. `@dschz/solid-flow`, also on Solid 2, shows the same (section 5).
  - The app can avoid it: **give each input or select a component of its own**. Separate components are
    separate groups and are not rewritten (in an earlier measurement, moving the `<select>` out cut the
    total task time from 643 to 449 ms). The bench keeps them together so its node matches the React
    Flow one.
  - For high-frequency data on slow devices, throttling updates to `requestAnimationFrame` or a fixed
    interval also helps.

---

## 5. Against the other SolidJS implementation, `@dschz/solid-flow`

`@dschz/solid-flow` ports React Flow / Svelte Flow to SolidJS on top of xyflow's own gesture layer,
`@xyflow/system`. `naviiflow` is its own implementation; a few pieces (edge paths, background patterns, markers, minimap and toolbar geometry) are ported from xyflow. Both
are on SolidJS 2, so this shows where the difference in construction comes out.

### Conditions

- **Same machine and day** as sections 1–4, but a separate run, so the same case can differ by a few ms.
- **`@dschz/solid-flow` is built separately** in [bench/dschz/](bench/dschz/) (served on port 4180) with
  the same graphs, node components, CSS and operations.
- **`@dschz/solid-flow` hides off-screen elements with CSS by default** (`visibility: hidden`, the elements
  stay); the others do not. It was measured both as shipped (`dschz`) and with `cullable: false` on every
  element (`dschz-nocull`).

### Bundle size (gzip)

| | `naviiflow` | `@dschz/solid-flow` | `@xyflow/react` |
| :--- | ---: | ---: | ---: |
| JS (runtime included) | **51.9 kB** | 106.2 kB ※ | 129.4 kB |
| CSS | **2.1 kB** | 3.3 kB | 2.6 kB |

※ Built separately, so this includes the bench page itself (a few kB).

### CPU 4x (JS / total task, ms)

| Case | Engine | First render | `drag1` | `drag20` | `stream20` | `panZoom` |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: |
| **100 `light`** | **naviiflow** | **83.5** | **65.5** / **250.6** | **115.9** / **302.7** | 56.0 / 357.3 | **38.6** / 327.6 |
| | dschz (default) | 187.1 | 146.7 / 468.8 | 297.9 / 574.0 | **48.4** / **338.8** | 58.3 / 315.0 |
| | dschz-nocull | 165.8 | 137.0 / 439.0 | 395.2 / 760.5 | 53.9 / 370.7 | 46.0 / **285.8** |
| | reactflow (memo) | 128.7 | 184.5 / 476.9 | 208.1 / 485.5 | 154.6 / 459.9 | 94.6 / 377.6 |
| **300 `light`** | **naviiflow** | **181.4** | **64.7** / **389.0** | **143.5** / **489.1** | 69.6 / 626.2 | **36.0** / 576.8 |
| | dschz (default) | 296.0 | 127.3 / 564.2 | 315.2 / 747.3 | **52.4** / **519.3** | 74.4 / **551.2** |
| | dschz-nocull | 256.1 | 142.5 / 649.9 | 390.3 / 908.0 | 60.8 / 635.2 | 53.0 / 628.1 |
| | reactflow (memo) | 181.1 | 299.1 / 808.8 | 327.7 / 831.7 | 306.4 / 952.7 | 185.3 / 840.2 |
| **100 `rich`** | **naviiflow** | **118.6** | **67.7** / **564.7** | **129.3** / **629.2** | **117.6** / 1,595.1 | **23.6** / 442.8 |
| | dschz (default) | 197.0 | 137.8 / 590.4 | 339.5 / 839.0 | 142.7 / 1,478.7 | 60.7 / 483.7 |
| | dschz-nocull | 192.6 | 147.5 / 650.5 | 362.7 / 884.7 | 146.7 / 1,534.9 | 49.3 / **424.9** |
| | reactflow (memo) | 151.2 | 192.8 / 625.9 | 260.9 / 738.4 | 228.9 / **922.0** | 100.4 / 565.5 |
| **300 `rich`** | **naviiflow** | **212.1** | **66.0** / **739.8** | **141.8** / **856.9** | **106.9** / 1,209.5 | **31.5** / 816.8 |
| | dschz (default) | 386.5 | 162.9 / 855.5 | 361.6 / 1,001.6 | 122.3 / **1,010.6** | 77.1 / **800.4** |
| | dschz-nocull | 310.3 | 140.1 / 799.9 | 354.4 / 1,040.0 | 122.5 / 1,106.5 | 57.9 / 841.7 |
| | reactflow (memo) | 218.8 | 329.1 / 1,050.5 | 380.9 / 1,098.2 | 416.9 / 1,062.5 | 214.9 / 1,362.4 |

The CPU 1x values are in `results-cpu1x-naviiflow+dschz+dschz-nocull+reactflow.json` and follow the same
pattern (for example, `drag1` JS at 100 `light`: `naviiflow` 22.4 ms, `dschz` 35.7 ms, `reactflow`
51.3 ms).

### Memory (`rich`)

| Nodes | Engine | Heap after mount | `drag1` allocated | `drag20` allocated | `stream20` allocated | 3 s drag: allocated | 3 s drag: GCs (pause) |
| ---: | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| **100** | **naviiflow** | 6.3 MB | **29.4 KB/f** | **188.6 KB/f** | **37.3 KB/f** | **3.8 MB** | **4 (2.3 ms)** |
| | dschz (default) | 9.1 MB | 78.6 KB/f | 902.9 KB/f | 68.1 KB/f | 12.8 MB | 16 (7.0 ms) |
| | dschz-nocull | 9.0 MB | 79.9 KB/f | 909.8 KB/f | 67.0 KB/f | 12.8 MB | 11 (6.5 ms) |
| | reactflow (memo) | **5.9 MB** | 219.4 KB/f | 738.6 KB/f | 261.1 KB/f | 31.0 MB | 27 (11.8 ms) |
| **300** | **naviiflow** | 14.7 MB | **25.6 KB/f** | **189.0 KB/f** | **37.7 KB/f** | **3.9 MB** | **3 (3.9 ms)** |
| | dschz (default) | 21.4 MB | 79.3 KB/f | 914.1 KB/f | 67.2 KB/f | 12.8 MB | 16 (9.4 ms) |
| | dschz-nocull | 21.3 MB | 79.0 KB/f | 959.3 KB/f | 65.8 KB/f | 12.9 MB | 17 (10.1 ms) |
| | reactflow (memo) | **12.2 MB** | 448.3 KB/f | 1,395.9 KB/f | 501.2 KB/f | 64.3 MB | 32 (19.4 ms) |

### What this shows

- **`naviiflow` is lighter for what the user does by hand (dragging, panning, zooming) and for the first
  render.** At CPU 4x, dragging one node takes about half the JS of `@dschz/solid-flow`, dragging 20 about
  1/2.5; allocation while dragging is about 1/2.7 and GCs about 1/4. The resident heap is about 2/3.
- **For data updates (`stream20`), `@dschz/solid-flow` spends slightly less JS on `light` nodes** (52.4 ms
  against 69.6 ms at CPU 4x and 300 nodes); `naviiflow` allocates about half as much.
- **Data updates on `rich` nodes are heavy at CPU 4x for both Solid 2 engines** (total task at 100 nodes:
  `naviiflow` 1,595 ms, `dschz` 1,479 ms, `reactflow` 922 ms) — the form-control rewriting from section 4.
- **Hiding off-screen elements with CSS changes little at this size** (`dschz` and `dschz-nocull` differ
  by a few to a dozen percent, in either direction depending on the case). `rich` nodes start to leave
  the screen at 100, but up to 300 there is not much painting to save.
- **`@dschz/solid-flow` has features on its side of the trade**: SSR, and a store for server-side data,
  among others. Lightness alone does not decide which to use.

### Hiding off-screen elements (`hideOffscreenElements`)

`naviiflow` can do the same as `dschz`, off by default: nodes and edges outside the view (the view plus
half its width and height on each side) get `visibility: hidden`. The elements stay in the DOM, so sizes
and handles keep working; what is saved is painting and rasterisation. The hidden set is fixed while
panning, wheeling or animating, and recomputed once when the movement stops (switching many elements in
the middle of a movement would recompute styles every time).

- Zooming out past the margin in one movement leaves the outside empty until the movement stops.
- When copying the canvas's DOM (to export an image, for example), remove `naviiflow-culled` from the
  copy.

---

## Limits

- **One run per case.** There are no repeated runs and no confidence intervals; differences of a few ms
  or a few percent are within the noise. Sections 1–4 and section 5 are separate runs on the same day
  and differ by that much for the same case.
- **One machine, one browser.** Headless Chrome on a desktop CPU, with CPU 4x throttling standing in for
  slower devices. Safari / WebKit (and so iOS and macOS WebViews) and Firefox were not measured, and
  throttling is not a real phone.
- **Synthetic graphs.** Nodes on a grid with a fixed shape (`light`, `rich`). Your node components, your
  CSS and your data flow will move the numbers.
- **300 nodes at most.** The bench is sized for graphs people draw. It says nothing about thousands of
  nodes; `bun run bench -- --counts 1000` measures that on your machine.

---

## Reproducing the benchmarks

The harness lives in [bench/](bench/), with its own `package.json`. The result files
(`bench/results-*.json`) are not committed.

```bash
cd bench
bun install
bun run build

# 1. Frame rate and JS / layout / task time (CPU 1x)
bun run bench

#    with the unmemoised React Flow as well
bun run bench -- --include-unmemo

# 2. With 4x CPU throttling (mobile and slow devices)
bun run bench:cpu4x

# 3. Allocation, resident heap and GC
bun run bench:memory -- --include-unmemo

# 4. With @dschz/solid-flow (built separately, served on 4180)
(cd dschz && bun install && bun run build)
bun run bench -- --engines naviiflow,dschz,dschz-nocull,reactflow
bun run bench:cpu4x -- --engines naviiflow,dschz,dschz-nocull,reactflow
bun run bench:memory -- --engines naviiflow,dschz,dschz-nocull,reactflow
```

- Node counts default to 25 / 50 / 100 / 200 / 300; change them with `bun run bench -- --counts 100,500`
  (the memory run uses the defaults only).
- With `--engines`, the result file is named after the set, as in `results-cpu1x-<engines>.json`.

To look at a case in the browser, start `bun run preview` (or `bun run dev`) and pick it with query
parameters:

- `http://127.0.0.1:4179/?engine=naviiflow&count=100&kind=rich`
- `http://127.0.0.1:4179/?engine=reactflow&count=100&kind=rich`
- `http://127.0.0.1:4179/?engine=reactflow-unmemo&count=100&kind=rich`
- `http://127.0.0.1:4179/?engine=naviiflow-cull&count=100&kind=rich` (with `hideOffscreenElements`)
- `http://127.0.0.1:4180/?engine=dschz&count=100&kind=rich` (`cd dschz && bun run preview`)
