/**
 * What the board's header gives up, in this order, when its one row has no room for it all: the least used first. The
 * first five go into its More menu; then the search becomes a button that opens it, New keeps its plus and the
 * workspace its icon.
 */
export const FOLDS = ['settings', 'tags', 'plan', 'older', 'archive', 'search', 'new', 'workspace'] as const;
export type Fold = (typeof FOLDS)[number];

/** The first `level` of them. */
export function foldsAt(level: number): Fold[] {
  return FOLDS.slice(0, level);
}

/**
 * Folds as little of the header as its width allows, starting from the level it is at, and returns the new one. What
 * is folded is written on the header (`data-fold`, read by the stylesheets), and each try is measured on the spot:
 * the words are longer in one language than in another, and the browser paints only the last one.
 */
export function foldHeader(bar: HTMLElement, level: number): number {
  const fitsAt = (tried: number) => {
    setFold(bar, tried);
    return fits(bar);
  };
  let now = level;
  if (fitsAt(now)) {
    while (now > 0 && fitsAt(now - 1)) {
      now--;
    }
  } else {
    while (now < FOLDS.length && !fitsAt(now + 1)) {
      now++;
    }
    now = Math.min(now + 1, FOLDS.length);
  }
  setFold(bar, now);
  return now;
}

function setFold(bar: HTMLElement, level: number): void {
  if (level > 0) {
    bar.setAttribute('data-fold', foldsAt(level).join(' '));
  } else {
    bar.removeAttribute('data-fold');
  }
}

/** Whether the row ends before the header's padding. A panel open from one of its buttons does not count. */
function fits(bar: HTMLElement): boolean {
  const end = bar.getBoundingClientRect().right - parseFloat(getComputedStyle(bar).paddingRight);
  return [...bar.children].every(
    (child) => child.localName === 'c2-overlay' || child.getBoundingClientRect().right <= end + 0.5,
  );
}
