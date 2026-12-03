/** @jsxImportSource @solidjs/web */
import { createSignal, For, Match, onCleanup, onSettled, Show, Switch, untrack } from 'solid-js';

/** One item: what it says, its key (shown, not bound), and what it does. */
export interface ContextMenuAction {
  kind: 'action';
  /** Shown as given: the app's own words, in its own language. */
  label: string;
  /** A key that does the same, shown at the right ("Ctrl+C", "⌘C"). The menu does not bind it. */
  shortcut?: string;
  disabled?: boolean;
  run: () => void;
}
export type ContextMenuEntry = ContextMenuAction | { kind: 'separator' };

export interface ContextMenuProps {
  /** Where it opens, in screen (client) pixels: usually the pointer of the `contextmenu` event. */
  x: number;
  y: number;
  entries: ContextMenuEntry[];
  /** Closing it: an item was picked, or a press outside, Esc, a scroll, a resize, leaving the window. */
  onClose: () => void;
  /** Default 'light'; 'dark' as the canvas's `colorMode`. */
  colorMode?: 'light' | 'dark';
  class?: string;
  'aria-label'?: string;
}

/** Room kept between the menu and the window's edges. */
const MARGIN = 8;

/**
 * A right-click menu at a point on the screen, kept inside the window. Picking an item closes it
 * first, then runs the item. Pressing outside, Esc, scrolling, resizing or leaving the window
 * closes it; ↑ ↓ move between the items that can be picked. Open a new one for each right
 * click (the app holds where, and which items): what is in it is the app's.
 */
export function ContextMenu(props: ContextMenuProps) {
  let el: HTMLDivElement | undefined;
  const [at, setAt] = createSignal(untrack(() => ({ left: props.x, top: props.y })));

  // Inside the window: its size is known only once it is drawn.
  onSettled(() => {
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    setAt({
      left: Math.max(MARGIN, Math.min(props.x, window.innerWidth - width - MARGIN)),
      top: Math.max(MARGIN, Math.min(props.y, window.innerHeight - height - MARGIN)),
    });
    el.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true });
  });

  const close = () => props.onClose();
  const onPointerDown = (e: PointerEvent) => {
    if (!el?.contains(e.target as Node)) close();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    close();
  };
  window.addEventListener('pointerdown', onPointerDown, true);
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('wheel', close, { passive: true });
  window.addEventListener('resize', close);
  window.addEventListener('blur', close);
  onCleanup(() => {
    window.removeEventListener('pointerdown', onPointerDown, true);
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('wheel', close);
    window.removeEventListener('resize', close);
    window.removeEventListener('blur', close);
  });

  const moveFocus = (delta: number) => {
    const buttons = [...(el?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
    if (buttons.length === 0) return;
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[(i + delta + buttons.length) % buttons.length]!.focus();
  };

  return (
    <div
      ref={el}
      class={`naviiflow-context-menu ${props.colorMode === 'dark' ? 'naviiflow-dark' : ''} ${props.class ?? ''}`}
      role="menu"
      aria-label={props['aria-label']}
      style={{ left: `${at().left}px`, top: `${at().top}px` }}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          moveFocus(e.key === 'ArrowDown' ? 1 : -1);
        }
      }}
    >
      <For each={props.entries}>
        {(entry) => (
          <Switch>
            <Match when={entry.kind === 'separator'}>
              <div class="naviiflow-context-menu-separator" role="separator" />
            </Match>
            <Match when={entry.kind === 'action' && entry}>
              {(action) => (
                <button
                  type="button"
                  role="menuitem"
                  class="naviiflow-context-menu-item"
                  disabled={action().disabled}
                  onClick={() => {
                    const run = action().run;
                    close();
                    run();
                  }}
                >
                  <span>{action().label}</span>
                  <Show when={action().shortcut}>{(key) => <kbd>{key()}</kbd>}</Show>
                </button>
              )}
            </Match>
          </Switch>
        )}
      </For>
    </div>
  );
}
