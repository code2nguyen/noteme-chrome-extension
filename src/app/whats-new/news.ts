/**
 * The features worth telling users about after an update, the newest first. Not a changelog (CHANGELOG.md has every
 * change): an entry is something they can do now and would not find alone. Its words, in every language, are in
 * news-texts.ts; what its "Show me" points at, in tours.ts. Both are read when the panel opens; this list comes with
 * every new tab, so it holds nothing else.
 *
 * To add one: put it first, with the version `'next'`. The release writes its number there (`npm version`,
 * scripts/whats-new.ts). An `id` is what a device remembers having shown: never change or reuse one.
 */
export interface NewsEntry {
  id: string;
  /** The version it came in, or `'next'` until it is released. */
  version: string;
}

export const NEWS = [
  { id: 'save-shortcut', version: 'next' },
  { id: 'save-from-page', version: 'next' },
  { id: 'google-drive', version: 'next' },
  { id: 'backup-file', version: 'next' },
  { id: 'undo-bell', version: 'next' },
  { id: 'more-menu', version: 'next' },
] as const satisfies readonly NewsEntry[];

export type NewsId = (typeof NEWS)[number]['id'];

/** The most features the panel lists: someone back after many versions gets the latest ones, not a history. */
export const NEWS_SHOWN = 6;

/** What this device remembers having shown, from its JSON. A record it cannot read counts as none. */
export function parseSeen(stored: string | null): readonly string[] {
  try {
    const seen: unknown = JSON.parse(stored ?? '[]');
    return Array.isArray(seen) ? seen.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

/** The features this device has not shown yet, the latest first. */
export function unseenNews<T extends NewsEntry>(news: readonly T[], seen: readonly string[]): T[] {
  return news.filter(({ id }) => !seen.includes(id)).slice(0, NEWS_SHOWN);
}

/** What the panel lists: what is new since it was last opened, or else the latest features. */
export function newsToShow<T extends NewsEntry>(news: readonly T[], seen: readonly string[]): T[] {
  const unseen = unseenNews(news, seen);
  return unseen.length > 0 ? unseen : news.slice(0, NEWS_SHOWN);
}

/** The features by version, in their order, as the panel groups them. */
export function byVersion<T extends NewsEntry>(news: readonly T[]): { version: string; news: T[] }[] {
  const groups: { version: string; news: T[] }[] = [];
  for (const entry of news) {
    const last = groups.at(-1);
    if (last?.version === entry.version) {
      last.news.push(entry);
    } else {
      groups.push({ version: entry.version, news: [entry] });
    }
  }
  return groups;
}
