/**
 * Where a glossary popover sits: under its word when it fits, above when it
 * does not, and never past a 16px gutter on either side of the viewport (so
 * a 390px phone keeps the whole definition on screen).
 */
export const POPOVER_GUTTER = 16;
export const POPOVER_MAX_WIDTH = 300;

export interface Anchor { top: number; bottom: number; left: number; width: number }

export function popoverPosition(
  anchor: Anchor,
  viewport: { width: number; height: number },
  popoverHeight: number,
): { top: number; left: number; width: number } {
  const width = Math.max(0, Math.min(POPOVER_MAX_WIDTH, viewport.width - POPOVER_GUTTER * 2));
  const centred = anchor.left + anchor.width / 2 - width / 2;
  const left = Math.min(Math.max(POPOVER_GUTTER, centred), viewport.width - POPOVER_GUTTER - width);
  const below = anchor.bottom + 6;
  const fitsBelow = below + popoverHeight <= viewport.height - 8;
  const above = anchor.top - 6 - popoverHeight;
  const top = fitsBelow || above < 8 ? below : above;
  return { top, left: Math.max(POPOVER_GUTTER, left), width };
}
