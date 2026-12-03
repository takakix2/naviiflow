/** @jsxImportSource @solidjs/web */
// Arrowheads. Shapes and defaults follow React Flow (@xyflow/react), MIT
// License, Copyright (c) 2019-2025 webkid GmbH (licenses/xyflow-LICENSE).

import { Accessor, createMemo, createRenderEffect, createSignal, For, onCleanup } from 'solid-js';
import { EdgeMarker } from './types';

export interface ResolvedMarker {
  type: string;
  color: string;
  width: number;
  height: number;
  strokeWidth: number;
  markerUnits: string;
  orient: string;
}

export function resolveMarker(marker: EdgeMarker, defaultColor: string): ResolvedMarker {
  return {
    type: marker.type,
    color: marker.color ?? defaultColor,
    width: marker.width ?? 12.5,
    height: marker.height ?? 12.5,
    strokeWidth: marker.strokeWidth ?? 1,
    markerUnits: marker.markerUnits ?? 'strokeWidth',
    orient: marker.orient ?? 'auto-start-reverse',
  };
}

/** Anything outside [A-Za-z0-9-] becomes `_<hex>_`, so ids are valid in `url(#…)` and stay distinct. */
const safe = (s: string) => s.replace(/[^A-Za-z0-9-]/g, (c) => `_${c.charCodeAt(0).toString(16)}_`);

/**
 * Id from every field of the marker (as React Flow's `getMarkerId`), so a
 * different colour or size is a different `<marker>`.
 */
export function markerId(prefix: string, m: ResolvedMarker): string {
  const key = (Object.keys(m) as (keyof ResolvedMarker)[])
    .sort()
    .map((k) => `${k}=${m[k]}`)
    .join('&');
  return `${prefix}__${safe(key)}`;
}

export interface MarkerRegistry {
  /** The id a marker gets (reactive: it depends on the default colour). */
  idFor: (marker: EdgeMarker) => string;
  /** Count one more user of the marker with this id. */
  acquire: (id: string, marker: EdgeMarker) => void;
  release: (id: string) => void;
  /** Rendered once per canvas, inside the edge layer's SVG. */
  Defs: () => ReturnType<typeof For>;
}

let canvasSeq = 0;

export function createMarkerRegistry(defaultColor: Accessor<string>): MarkerRegistry {
  const prefix = `sf${++canvasSeq}`;
  // Counted while edges are created and disposed, which Solid 2 treats as owned scopes: the
  // counts live in a plain Map, and one signal that allows such writes says the set changed.
  const entries = new Map<string, { marker: ResolvedMarker; count: number }>();
  const [version, setVersion] = createSignal(0, { ownedWrite: true });
  const ids = createMemo(() => {
    version();
    return [...entries.keys()];
  });

  const idFor = (marker: EdgeMarker) => markerId(prefix, resolveMarker(marker, defaultColor()));

  const acquire = (id: string, marker: EdgeMarker) => {
    const e = entries.get(id);
    if (e) {
      e.count++;
      return;
    }
    entries.set(id, { marker: resolveMarker(marker, defaultColor()), count: 1 });
    setVersion((v) => v + 1);
  };

  const release = (id: string) => {
    const e = entries.get(id);
    if (!e) return;
    if (--e.count > 0) return;
    entries.delete(id);
    setVersion((v) => v + 1);
  };

  const Defs = () => (
    <For each={ids()}>
      {(id) => {
        const m = () => entries.get(id)?.marker;
        return (
          <marker
            id={id}
            class="naviiflow-marker"
            markerWidth={String(m()?.width)}
            markerHeight={String(m()?.height)}
            viewBox="-10 -10 20 20"
            markerUnits={m()?.markerUnits as 'strokeWidth' | 'userSpaceOnUse' | undefined}
            orient={m()?.orient}
            refX="0"
            refY="0"
          >
            <polyline
              class={m()?.type === 'arrowclosed' ? 'arrowclosed' : 'arrow'}
              style={{
                stroke: m()?.color,
                'stroke-width': String(m()?.strokeWidth),
                fill: m()?.type === 'arrowclosed' ? m()?.color : 'none',
              }}
              stroke-linecap="round"
              stroke-linejoin="round"
              points={m()?.type === 'arrowclosed' ? '-5,-4 0,0 -5,4 -5,-4' : '-5,-4 0,0 -5,4'}
            />
          </marker>
        );
      }}
    </For>
  );

  return { idFor, acquire, release, Defs };
}

/**
 * `url(#…)` for a marker, keeping it registered while the caller lives. A
 * string marker is the id of a `<marker>` the app defines itself.
 */
export function useMarkerUrl(registry: MarkerRegistry, marker: Accessor<EdgeMarker | string | undefined>): Accessor<string | undefined> {
  const id = createMemo(() => {
    const m = marker();
    return m && typeof m !== 'string' ? registry.idFor(m) : null;
  });
  // Register the new id before letting go of the old one, so a shared
  // <marker> never blinks out.
  createRenderEffect(
    () => ({ current: id(), marker: marker() }),
    ({ current, marker: m }, previous) => {
      if (current && m && typeof m !== 'string') registry.acquire(current, m);
      if (previous?.current) registry.release(previous.current);
    },
  );
  onCleanup(() => {
    const current = id();
    if (current) registry.release(current);
  });
  return () => {
    const m = marker();
    if (typeof m === 'string') return `url(#${m})`;
    const current = id();
    return current ? `url(#${current})` : undefined;
  };
}
