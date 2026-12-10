import type Fuse from 'fuse.js';
import type { IFuseOptions } from 'fuse.js';

import { cleanTags, formatTags, hashtags, searchTerms, tagKey } from '../tags/tags';
import { DataType } from '../store/models/data-type';

import type { ItemData } from '../store/models';
import { getText, plainLine } from './utils';

/** A note as the search reads it: its words, whatever its kind. */
export interface SearchDocument {
  id: string;
  text: string;
  /** Its hashtags, as keys (lowercase). */
  tags: string[];
}

/** The same search in the app (SearchService) and from the address bar (the worker's omnibox). */
export const SEARCH_OPTIONS: IFuseOptions<SearchDocument> = {
  keys: ['text'],
  useExtendedSearch: true,
  // A page is long: a word must match wherever it is, not only near the start (Fuse's default `distance` of 100
  // characters from `location` 0 misses everything further down). The tighter threshold keeps fuzzy noise out.
  ignoreLocation: true,
  threshold: 0.3,
};

/** Kinds whose tags are written in their bar, not taken from the hashtags in their words. */
const TAGGED_IN_BAR: readonly string[] = [DataType.PAGE, DataType.FLOW];

/** A note's tags: a page's or a flow's as written in its bar, the hashtags in the words of the others. */
export function itemTags(item: Pick<ItemData, 'data' | 'dataType' | 'properties'>): string[] {
  return TAGGED_IN_BAR.includes(item.dataType)
    ? cleanTags(item.properties?.tags)
    : hashtags(getText(item.data, item.dataType, item.properties));
}

export function toSearchDocument(item: ItemData): SearchDocument {
  const tags = itemTags(item);
  const text = getText(item.data, item.dataType, item.properties);
  return {
    id: item.id,
    // A page's or flow's tags are not in its words: written after them, the search finds them as it finds hashtags.
    text: TAGGED_IN_BAR.includes(item.dataType) && tags.length > 0 ? `${text}\n${formatTags(tags)}` : text,
    tags: tags.map(tagKey),
  };
}

/**
 * The notes a search finds, the best first. Its hashtags narrow it to the notes with every one of them, its other
 * words are searched among those: "#work bilan report" finds "bilan report" in the notes tagged work, "#work" alone
 * every note tagged work.
 */
export function searchNotes<T extends SearchDocument>(index: Fuse<T>, query: string, limit = Infinity): T[] {
  const { tags, words } = searchTerms(query);
  if (tags.length === 0) {
    return index.search(words, { limit }).map(({ item }) => item);
  }
  // Tags alone: the notes holding each "#tag" (Fuse's include-match), then only those that have exactly it.
  const found = index.search(words || tags.map((tag) => `'#${tag}`).join(' '));
  return found
    .map(({ item }) => item)
    .filter((item) => tags.every((tag) => item.tags.includes(tag)))
    .slice(0, limit);
}

const LABEL_LENGTH = 80;

/**
 * A note's text as one line to list it by: its first line with words, as text ("1. Pack" reads "Pack"), cut short.
 * Empty when nothing is written: the caller names it ("Untitled page").
 */
export function noteLabel(text: string): string {
  const firstLine = text.split('\n').map(plainLine).find(Boolean) ?? '';
  return firstLine.length > LABEL_LENGTH ? firstLine.slice(0, LABEL_LENGTH) + '…' : firstLine;
}
