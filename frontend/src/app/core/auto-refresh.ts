import { DestroyRef, DOCUMENT, inject } from '@angular/core';

/** How often an open page checks for changes made by someone else. */
export const AUTO_REFRESH_MS = 30_000;

/**
 * Something on screen the user is in the middle of, which new data could
 * disturb: an open dialog, or a card being dragged on the board.
 */
const BUSY_SELECTOR = 'dialog[open], .cdk-drag-preview';

/**
 * Runs `refresh` every AUTO_REFRESH_MS while the tab is showing, and right
 * away when the user comes back to the tab, so changes from teammates (or
 * from staff, for applicants) show up without reloading the page.
 *
 * Skips a round while the tab is hidden, while a dialog is open, or while a
 * card is being dragged. Stops when the page is left. Call it from a
 * constructor or field initializer (it needs an injection context).
 */
export function autoRefresh(
  refresh: () => void,
  everyMs: number = AUTO_REFRESH_MS,
): void {
  const doc = inject(DOCUMENT);
  const isBusy = () => !!doc.querySelector(BUSY_SELECTOR);
  const run = () => {
    if (doc.visibilityState === 'visible' && !isBusy()) refresh();
  };

  const timer = setInterval(run, everyMs);
  doc.addEventListener('visibilitychange', run);
  inject(DestroyRef).onDestroy(() => {
    clearInterval(timer);
    doc.removeEventListener('visibilitychange', run);
  });
}
