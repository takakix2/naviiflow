/** @jsxImportSource @solidjs/web */
// @vitest-environment happy-dom
import { flush } from 'solid-js';
import { render } from '@solidjs/web';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ContextMenu, type ContextMenuEntry } from '../ContextMenu';

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
  document.body.innerHTML = '';
});

function open(entries: ContextMenuEntry[], onClose = vi.fn()) {
  const host = document.createElement('div');
  document.body.append(host);
  dispose = render(() => <ContextMenu x={10} y={20} entries={entries} onClose={onClose} colorMode="dark" />, host);
  flush();
  const menu = host.querySelector<HTMLElement>('.naviiflow-context-menu')!;
  const items = [...menu.querySelectorAll<HTMLButtonElement>('.naviiflow-context-menu-item')];
  return { menu, items, onClose };
}

describe('ContextMenu', () => {
  it('shows the items as given, their keys, the separators; dark when asked', () => {
    const { menu, items } = open([
      { kind: 'action', label: 'Copy', shortcut: 'Ctrl+C', run: () => {} },
      { kind: 'separator' },
      { kind: 'action', label: 'Delete', disabled: true, run: () => {} },
    ]);
    expect(items.map((b) => b.textContent)).toEqual(['CopyCtrl+C', 'Delete']);
    expect(items[1]!.disabled).toBe(true);
    expect(menu.querySelectorAll('.naviiflow-context-menu-separator').length).toBe(1);
    expect(menu.classList.contains('naviiflow-dark')).toBe(true);
    expect(menu.getAttribute('role')).toBe('menu');
  });

  it('picking an item closes the menu, then runs the item', () => {
    const order: string[] = [];
    const { items } = open(
      [{ kind: 'action', label: 'Copy', run: () => order.push('run') }],
      vi.fn(() => order.push('close')),
    );
    items[0]!.click();
    expect(order).toEqual(['close', 'run']);
  });

  it('Esc, a press outside, a scroll close it; a press inside does not', () => {
    const { menu, onClose } = open([{ kind: 'action', label: 'Copy', run: () => {} }]);
    menu.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    expect(onClose).not.toHaveBeenCalled();
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    window.dispatchEvent(new WheelEvent('wheel'));
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it('↑ ↓ move between the items that can be picked, round the ends', () => {
    const { menu, items } = open([
      { kind: 'action', label: 'A', run: () => {} },
      { kind: 'action', label: 'B', disabled: true, run: () => {} },
      { kind: 'action', label: 'C', run: () => {} },
    ]);
    items[0]!.focus();
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(items[2]);
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(items[0]);
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    expect(document.activeElement).toBe(items[2]);
  });
});
