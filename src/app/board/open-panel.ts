import type { Overlay } from '@c2n/components/overlay';

/**
 * Opens a panel from code, with the focus in it. Its own button does so as an invoker, which puts the panel next in the
 * Tab order; opened from a menu, it would be far from the focus. Closed, it gives the focus back.
 */
export function openPanel(panel: Overlay): void {
  panel.open = true;
  void panel.updateComplete.then(() => panel.querySelector<HTMLElement>('[role="dialog"]')?.focus());
}
