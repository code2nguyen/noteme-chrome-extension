import Fuse from 'fuse.js';
import { describe, expect, it } from 'vitest';

import type { ItemData } from '../store/models';
import { DataType } from '../store/models/data-type';
import { itemTags, SEARCH_OPTIONS, searchNotes, toSearchDocument } from './search-index';

const note = (id: string, data: string): ItemData =>
  ({ id, data, dataType: DataType.MARKDOWN, empty: false, createdDate: '', modifiedDate: '' }) as ItemData;

const page = (id: string, data: string, tags: string[]): ItemData =>
  ({ ...note(id, data), dataType: DataType.PAGE, properties: { title: 'A page', tags } }) as ItemData;

const index = new Fuse(
  [
    note('work-bilan', 'Bilan report for Q3 #work'),
    note('home-bilan', 'Bilan report of the house #home'),
    note('work-other', 'Hiring plan #Work #planning'),
    note('workshop', 'Pottery #workshop'),
    page('work-page', 'Bilan report, the long version', ['work']),
  ].map(toSearchDocument),
  SEARCH_OPTIONS,
);
const ids = (query: string) => searchNotes(index, query).map(({ id }) => id);

describe('searchNotes', () => {
  it('reads the hashtags of a note as its tags', () => {
    expect(toSearchDocument(note('n', 'a #Work and #ideas')).tags).toEqual(['work', 'ideas']);
  });

  it('searches the words among the notes with the hashtags searched for', () => {
    expect(ids('#work bilan report').sort()).toEqual(['work-bilan', 'work-page']);
    expect(ids('bilan report #home')).toEqual(['home-bilan']);
    expect(ids('bilan report').sort()).toEqual(['home-bilan', 'work-bilan', 'work-page']);
  });

  it('finds every note of a tag, whatever its case, and only of that tag', () => {
    expect(ids('#WORK').sort()).toEqual(['work-bilan', 'work-other', 'work-page']);
    expect(ids('#work #planning')).toEqual(['work-other']);
    expect(ids('#wor')).toEqual([]);
  });

  it('keeps to the limit once the tags have narrowed the notes', () => {
    expect(searchNotes(index, '#work', 1)).toHaveLength(1);
  });
});

describe('itemTags', () => {
  it("takes a page's tags from its bar, not from the hashtags in its words", () => {
    expect(itemTags(page('p', 'Notes about #travel', ['work']))).toEqual(['work']);
    expect(itemTags(page('p', 'Notes about #travel', []))).toEqual([]);
    expect(itemTags(note('n', 'Notes about #travel'))).toEqual(['travel']);
  });
});
