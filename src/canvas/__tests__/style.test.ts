import { describe, expect, it } from 'vitest';
import { markerId, resolveMarker } from '../markers';
import { cssFromReactStyle } from '../style';

describe('cssFromReactStyle', () => {
  it('kebab-cases names and adds px to numbers like React does', () => {
    expect(
      cssFromReactStyle({
        stroke: 'red',
        strokeWidth: 2,
        strokeDasharray: '6 4',
        opacity: 0.5,
        zIndex: 3,
        marginTop: 0,
        '--accent': 4,
      }),
    ).toEqual({
      stroke: 'red',
      'stroke-width': '2px',
      'stroke-dasharray': '6 4',
      opacity: '0.5',
      'z-index': '3',
      'margin-top': '0',
      '--accent': '4',
    });
  });

  it('drops empty values', () => {
    expect(cssFromReactStyle({ stroke: undefined, fill: null, hidden: true })).toEqual({});
    expect(cssFromReactStyle(undefined)).toEqual({});
  });
});

describe('markers', () => {
  it('fills in React Flow defaults', () => {
    expect(resolveMarker({ type: 'arrow' }, '#888')).toEqual({
      type: 'arrow',
      color: '#888',
      width: 12.5,
      height: 12.5,
      strokeWidth: 1,
      markerUnits: 'strokeWidth',
      orient: 'auto-start-reverse',
    });
  });

  it('gives each distinct marker its own id, usable in url(#…)', () => {
    const red = markerId('sf1', resolveMarker({ type: 'arrow', color: 'red' }, '#888'));
    const red2 = markerId('sf1', resolveMarker({ color: 'red', type: 'arrow' }, '#888'));
    const blue = markerId('sf1', resolveMarker({ type: 'arrow', color: 'var(--blue)' }, '#888'));
    const closed = markerId('sf1', resolveMarker({ type: 'arrowclosed', color: 'red' }, '#888'));
    expect(red).toBe(red2);
    expect(new Set([red, blue, closed]).size).toBe(3);
    for (const id of [red, blue, closed]) expect(id).toMatch(/^[A-Za-z0-9_-]+$/);
  });
});
