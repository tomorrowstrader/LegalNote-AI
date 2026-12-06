/**
 * Decides whether content that has just appeared should be scrolled into view.
 *
 * Used app-wide (modals, sheets and pages): when a click or key press reveals
 * something, such as a delete confirmation or an expanded section, and it lands
 * below or above what the user can see, we bring it into view so they see the
 * result of their action straight away.
 */

export interface RevealRect {
  top: number;
  bottom: number;
  height: number;
}

/** How long after a click or key press newly added content still counts as revealed by it. */
export const REVEAL_WINDOW_MS = 900;

/** Content that is at least this many pixels hidden is worth scrolling to. */
export const REVEAL_MIN_HIDDEN_PX = 24;

export function shouldRevealIntoView(params: {
  /** The visible area of the scrolling container (viewport for pages). */
  view: RevealRect;
  /** The element that appeared. */
  element: RevealRect;
  /** Milliseconds since the user's last click or key press in this area. */
  msSinceInteraction: number;
}): boolean {
  const { view, element, msSinceInteraction } = params;
  if (msSinceInteraction < 0 || msSinceInteraction > REVEAL_WINDOW_MS) return false;
  if (element.height <= 0 || view.height <= 0) return false;
  const hiddenBelow = Math.max(0, element.bottom - view.bottom);
  const hiddenAbove = Math.max(0, view.top - element.top);
  // Ignore content that is almost fully visible already.
  const hidden = Math.max(hiddenBelow, hiddenAbove);
  return hidden >= Math.min(REVEAL_MIN_HIDDEN_PX, element.height / 2);
}
