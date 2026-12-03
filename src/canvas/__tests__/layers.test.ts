import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The test DOM has no layout, so the stacking order inside a node is checked on the stylesheet.
const css = readFileSync(new URL('../canvas.css', import.meta.url), 'utf8');
const zOf = (selector: string): number => {
  const rule = new RegExp(`(^|\\n)${selector.replace(/\./g, '\\.')}\\s*\\{([^}]*)\\}`).exec(css);
  const z = rule && /z-index:\s*(\d+)/.exec(rule[2]);
  if (!z) throw new Error(`no z-index for ${selector}`);
  return Number(z[1]);
};

describe('stacking inside a node', () => {
  it('puts handles above the resize lines (a press on a side handle draws a line) and below the resize corners', () => {
    expect(zOf('.naviiflow-handle')).toBeGreaterThan(zOf('.naviiflow-resize-line'));
    expect(zOf('.naviiflow-handle')).toBeLessThan(zOf('.naviiflow-resize-handle'));
  });
});
