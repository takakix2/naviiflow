/**
 * The words the canvas gives screen readers (React Flow's `ariaLabelConfig`, same keys). Pass
 * some of them to `<FlowCanvas ariaLabelConfig>` to translate or reword; the rest stay English.
 */
export interface AriaLabelConfig {
  'node.a11yDescription.default': string;
  'node.a11yDescription.keyboardDisabled': string;
  'node.a11yDescription.ariaLiveMessage': (moved: { direction: string; x: number; y: number }) => string;
  'edge.a11yDescription.default': string;
  'controls.ariaLabel': string;
  'controls.zoomIn.ariaLabel': string;
  'controls.zoomOut.ariaLabel': string;
  'controls.fitView.ariaLabel': string;
  'controls.interactive.ariaLabel': string;
  'minimap.ariaLabel': string;
}

export const DEFAULT_ARIA_LABELS: AriaLabelConfig = {
  'node.a11yDescription.default':
    'Press enter or space to select a node. You can then use the arrow keys to move the node around. Press delete to remove it and escape to cancel.',
  'node.a11yDescription.keyboardDisabled': 'Select and move nodes with a pointer. Press delete to remove a selected node.',
  'node.a11yDescription.ariaLiveMessage': ({ direction, x, y }) => `Moved selected node ${direction}. New position, x: ${x}, y: ${y}`,
  'edge.a11yDescription.default': 'Press enter or space to select an edge. You can then press delete to remove it or escape to cancel.',
  'controls.ariaLabel': 'Control Panel',
  'controls.zoomIn.ariaLabel': 'Zoom In',
  'controls.zoomOut.ariaLabel': 'Zoom Out',
  'controls.fitView.ariaLabel': 'Fit View',
  'controls.interactive.ariaLabel': 'Toggle Interactivity',
  'minimap.ariaLabel': 'Mini Map',
};

/** Arrow keys, by the direction a screen reader is told. */
export const ARROW_DIRECTIONS: Record<string, string> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
};
