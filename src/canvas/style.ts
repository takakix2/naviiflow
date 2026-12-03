import type { JSX } from '@solidjs/web';

/**
 * Properties React leaves unitless; every other number gets `px`, as React
 * does. SVG ones (`strokeWidth`) take px fine.
 */
const UNITLESS = new Set([
  'animationIterationCount',
  'aspectRatio',
  'columnCount',
  'fillOpacity',
  'flex',
  'flexGrow',
  'flexShrink',
  'floodOpacity',
  'fontWeight',
  'gridColumn',
  'gridRow',
  'lineHeight',
  'opacity',
  'order',
  'orphans',
  'stopOpacity',
  'strokeDashoffset',
  'strokeMiterlimit',
  'strokeOpacity',
  'tabSize',
  'widows',
  'zIndex',
  'zoom',
]);

const kebab = (name: string) => (name.startsWith('--') ? name : name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`));

/**
 * Turn a React-style object (`{ strokeWidth: 2, strokeDasharray: '6 4' }`, as
 * saved by React Flow apps) into a Solid style object (`{ 'stroke-width': '2px',
 * 'stroke-dasharray': '6 4' }`). null / undefined / booleans are dropped.
 */
export function cssFromReactStyle(style: Record<string, unknown> | undefined): JSX.CSSProperties {
  const out: Record<string, string> = {};
  if (!style) return out;
  for (const [key, value] of Object.entries(style)) {
    if (value === null || value === undefined || typeof value === 'boolean') continue;
    if (typeof value === 'number') {
      out[kebab(key)] = UNITLESS.has(key) || key.startsWith('--') || value === 0 ? String(value) : `${value}px`;
    } else {
      out[kebab(key)] = String(value);
    }
  }
  return out;
}
