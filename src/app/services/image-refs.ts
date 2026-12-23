/** How the notes' text refers to the images kept in IndexedDB (image-store.ts), without what keeps them: framework-free. */
import type { ItemData } from '../store/models';

/** How a note refers to an image of the store: `![alt](noteme-image:<id>)`. */
export const IMAGE_SCHEME = 'noteme-image:';

/** The largest image a note takes, so one paste cannot fill the device. */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

const ID = /noteme-image:([0-9a-f-]{36})/g;

/** The ids of the store's images a note's text refers to. */
export function imageIds(text: string): string[] {
  return [...text.matchAll(ID)].map((match) => match[1]);
}

/** The ids of the store's images the notes refer to. */
export function referencedImages(items: readonly Pick<Partial<ItemData>, 'data'>[]): Set<string> {
  const ids = new Set<string>();
  for (const item of items) {
    const text = typeof item.data === 'string' ? item.data : JSON.stringify(item.data ?? '');
    for (const id of imageIds(text)) {
      ids.add(id);
    }
  }
  return ids;
}
