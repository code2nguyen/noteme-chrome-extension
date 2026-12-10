/**
 * A note's tags are the hashtags written in it: `#work`, `#vinh`, `#side-project`, anywhere in its words (a note's
 * text, a page, a list's title or tasks, a sheet's title or cells, a flow's title or boxes: what the search reads,
 * `getText`). Nothing to fill in and nothing stored of their own: a tag is added by writing it and goes when it is
 * erased, and syncs with the note's text. The tags in use are those the notes have.
 * Framework-free: the board, the search and the worker read the same tags.
 */

/** A tag longer than this is cut: it is a label on a card, not a sentence. */
export const TAG_LENGTH = 32;
/** The colours a tag can take (`.ntm-tag--<n>` in styles.scss), picked from its name. */
export const TAG_TONES = 6;

/**
 * A hashtag: `#` then letters (any language), digits, `_` or `-`, starting a word. Not in the middle of one (`C#`,
 * `page.html#top`, `&#39;`), not a heading (`# Title`, a space after it), not `##`.
 */
const HASHTAG = /(?<![\p{L}\p{N}_&#/\\])#([\p{L}\p{N}_][\p{L}\p{N}_-]*)/gu;

/** Tags are one whatever their case: "Work" and "work" are the same tag, spelt as first written. */
export const tagKey = (tag: string): string => tag.toLocaleLowerCase();

/**
 * A tag as written after its `#`, cut to TAG_LENGTH characters (never inside one), then a trailing `-` or `_` aside
 * (`#work-` ends a sentence): what is left is what the search finds.
 */
function cleanTag(raw: string): string {
  return [...raw]
    .slice(0, TAG_LENGTH)
    .join('')
    .replace(/[-_]+$/, '');
}

/** A tag, as `hashtags` reads it: a number alone (`#1`, `#2024`) is a number, not a tag. */
const isTag = (tag: string): boolean => tag !== '' && !/^\d+$/.test(tag);

/**
 * The hashtags of a text, each once whatever its case, spelt as first written, in their order. A number alone
 * (`#1`, `#2024`) is a number, not a tag.
 */
export function hashtags(text: string): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const [, raw] of text.matchAll(HASHTAG)) {
    const tag = cleanTag(raw);
    if (isTag(tag) && !seen.has(tagKey(tag))) {
      seen.add(tagKey(tag));
      tags.push(tag);
    }
  }
  return tags;
}

/**
 * A search split into its hashtags and its other words: "#work bilan report" looks for "bilan report" among the notes
 * tagged work. Tags as keys (lowercase).
 */
export function searchTerms(query: string): { tags: string[]; words: string } {
  return {
    tags: hashtags(query).map(tagKey),
    // A hashtag that is no tag (`#2024`) stays among the words searched for.
    words: query
      .replace(HASHTAG, (match, raw: string) => (isTag(cleanTag(raw)) ? ' ' : match))
      .replace(/\s+/g, ' ')
      .trim(),
  };
}

/** Stored tags, read defensively: each a tag once whatever its case, anything else dropped. */
export function cleanTags(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const raw of value) {
    const tag = typeof raw === 'string' ? cleanTag(normalizeTag(raw).replace(/\s/g, '-')) : '';
    if (tag && !seen.has(tagKey(tag))) {
      seen.add(tagKey(tag));
      tags.push(tag);
    }
  }
  return tags;
}

/**
 * The tags typed in a tags field: words, with or without their "#", apart by spaces or commas. Each is read as a
 * hashtag is in a note's words (`#c++` is `c`, `#2024` no tag), so that searching for it finds it.
 */
export const parseTags = (text: string): string[] =>
  hashtags(
    text
      .split(/[\s,]+/)
      .map((word) => '#' + word.replace(/^#+/, ''))
      .join(' '),
  );

/** Tags as a tags field shows them to edit: "#work #travel". */
export const formatTags = (tags: readonly string[]): string => tags.map((tag) => `#${tag}`).join(' ');

/** The words searched for, read as a tag: a leading `#` aside, single spaces. */
export function normalizeTag(raw: string): string {
  // Cut by characters, as `cleanTag` is: a letter outside the BMP counts once and is never split.
  return [
    ...raw
      .replace(/^[\s#]+/, '')
      .replace(/\s+/g, ' ')
      .trim(),
  ]
    .slice(0, TAG_LENGTH)
    .join('')
    .trim();
}

export function hasTag(tags: readonly string[], tag: string): boolean {
  const key = tagKey(tag);
  return tags.some((other) => tagKey(other) === key);
}

export interface TagUse {
  tag: string;
  /** How many notes have it. */
  count: number;
}

/** The tags the notes have (each note's tags), the most used first, then by name. */
export function tagsInUse(notes: Iterable<readonly string[]>): TagUse[] {
  const uses = new Map<string, TagUse>();
  for (const tags of notes) {
    for (const tag of tags) {
      const use = uses.get(tagKey(tag));
      uses.set(tagKey(tag), { tag: use?.tag ?? tag, count: (use?.count ?? 0) + 1 });
    }
  }
  return [...uses.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

/** A tag's colour, the same for the same tag everywhere, whatever its case. */
export function tagTone(tag: string): number {
  let hash = 0;
  for (const char of tagKey(tag)) {
    hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  }
  return hash % TAG_TONES;
}

/** Tags offered among a search's results, at most this many: the notes found come after them. */
export const MAX_TAG_RESULTS = 3;

/**
 * The tags whose name holds the words searched for, a leading `#` aside ("#wo" and "wo" find "Work"): those that start
 * with them first. None for no words.
 */
export function matchingTags(uses: readonly TagUse[], query: string): TagUse[] {
  const words = tagKey(normalizeTag(query));
  if (!words) {
    return [];
  }
  const found = uses.filter(({ tag }) => tagKey(tag).includes(words));
  return [
    ...found.filter(({ tag }) => tagKey(tag).startsWith(words)),
    ...found.filter(({ tag }) => !tagKey(tag).startsWith(words)),
  ].slice(0, MAX_TAG_RESULTS);
}
