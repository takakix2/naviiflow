import type { SelectionMode } from './selection';

/**
 * How a canvas is moved and selected with a mouse, the same in every app on the engine (spread it
 * onto `<NaviiFlow>`): as Figma, Miro and ComfyUI's own "Standard" navigation, a left drag on empty
 * space draws a selection box (taking the nodes it touches); the view moves with the middle button,
 * Space + drag (`panActivationKeyCode`'s default) and the wheel / two-finger scroll; Ctrl/⌘ + wheel
 * and a trackpad pinch zoom.
 *
 * Not React Flow's defaults (a left drag pans, the wheel zooms, Shift + drag selects), which are
 * what a canvas gets without this. A touch screen wants its own (a finger's drag pans): leave this
 * out there.
 */
export const DESKTOP_NAVIGATION: {
  readonly selectionOnDrag: true;
  readonly panOnDrag: number[];
  readonly panOnScroll: true;
  readonly zoomOnScroll: false;
  readonly selectionMode: SelectionMode;
} = {
  selectionOnDrag: true,
  panOnDrag: [1],
  panOnScroll: true,
  zoomOnScroll: false,
  selectionMode: 'partial',
};
