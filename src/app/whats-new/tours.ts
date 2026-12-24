import type { NewsId } from './news';

/** What a feature's "Show me" points at: one to three steps, on one view. */
export interface NewsTour {
  /** The path of the view that has the controls. */
  view: string;
  /**
   * For each step, the CSS selectors of its control, the first one on screen being the one shown: a control the
   * board's header has folded is not, and the More button is only there when something is.
   */
  steps: readonly (readonly string[])[];
}

/** `null` for a feature there is nothing to point at for: it has no "Show me". */
export const TOURS: Record<NewsId, NewsTour | null> = {
  // A key: no control to point at.
  'save-shortcut': null,
  // In Chrome's own menu, on other pages: no control of Noteme's to point at.
  'save-from-page': null,
  'google-drive': { view: '/main-board', steps: [['.navbar__settings', '.navbar__more-button']] },
  'backup-file': { view: '/main-board', steps: [['.navbar__settings', '.navbar__more-button']] },
  'undo-bell': { view: '/main-board', steps: [['.bell__button'], ['.bell__button']] },
  'more-menu': { view: '/main-board', steps: [['.navbar__more-button', '.navbar__settings']] },
};
