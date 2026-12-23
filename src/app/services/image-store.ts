import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';
import { IMAGE_SCHEME, MAX_IMAGE_BYTES } from './image-refs';
import { ImageDb, StoredImage } from './image-db';
import { uuid } from './utils';

export { IMAGE_SCHEME, imageIds, MAX_IMAGE_BYTES, referencedImages } from './image-refs';

/**
 * An image no note has referred to for less than this is kept: a paste not saved yet, a line cut to be pasted
 * elsewhere, an undo, a note restored. Counted from when it was last seen referred to (or saved).
 */
export const IMAGE_GRACE_MS = 7 * 24 * 60 * 60 * 1000;

/** Why a pasted or dropped image was refused. */
export class ImageRefusedError extends Error {
  constructor(readonly reason: 'type' | 'size') {
    super(reason === 'size' ? 'The image is too large' : 'Not an image');
  }
}

/**
 * The images pasted or dropped into notes and pages, kept on this device in IndexedDB, out of the notes' text (which
 * only holds `noteme-image:<id>`) and out of Chrome sync: a synced note shows a placeholder on another device.
 * `upload` and `resolve` are handed to every `c2-notepad` and `c2-page-editor` as `imageUpload` and `imageResolver`.
 */
@Injectable({ providedIn: 'root' })
export class ImageStore {
  private readonly db = new ImageDb();
  /** Object URLs of the images drawn, by id: one each, for as long as the tab is open. */
  private readonly urls = new Map<string, Promise<string>>();

  /** Each image an upload refused or could not save, for the app to say so (the editor takes its block away). */
  readonly failures = new Subject<unknown>();

  readonly upload = async (file: Blob): Promise<string> => {
    try {
      if (!file.type.startsWith('image/')) {
        throw new ImageRefusedError('type');
      }
      if (file.size > MAX_IMAGE_BYTES) {
        throw new ImageRefusedError('size');
      }
      const id = uuid();
      await this.db.request('readwrite', (store) =>
        store.put({ id, blob: file, created: Date.now() } satisfies StoredImage),
      );
      return IMAGE_SCHEME + id;
    } catch (error) {
      this.failures.next(error);
      throw error;
    }
  };

  /**
   * A URL to draw a note's image from: the store's own as an object URL, an image held in the text as a data URL, or
   * a web image. Anything else (and an image this device does not have) draws the "not available" placeholder.
   */
  readonly resolve = (src: string): string | Promise<string> => {
    if (src.startsWith(IMAGE_SCHEME)) {
      const id = src.slice(IMAGE_SCHEME.length);
      let url = this.urls.get(id);
      if (!url) {
        url = this.db
          .request<StoredImage | undefined>('readonly', (store) => store.get(id))
          .then((image) => (image ? URL.createObjectURL(image.blob) : ''));
        this.urls.set(id, url);
        // Not found is not remembered: the image may be saved by another tab meanwhile.
        void url.then(
          (value) => value || this.urls.delete(id),
          () => this.urls.delete(id),
        );
      }
      return url;
    }
    return /^(data:image\/|https:)/i.test(src) ? src : '';
  };

  /** The ids of every image kept here. */
  ids(): Promise<ReadonlySet<string>> {
    return this.db.ids();
  }

  read(id: string): Promise<Blob | undefined> {
    return this.db.read(id);
  }

  /** Puts an image back under the id the notes know it by. One that is here is left as it is. */
  restore(id: string, blob: Blob): Promise<void> {
    return this.db.add(id, blob);
  }

  /** Starts the grace period of these images now: the note that refers to them is being deleted, and may come back. */
  async keep(ids: ReadonlySet<string>, now = Date.now()): Promise<void> {
    if (ids.size === 0) {
      return;
    }
    await this.db.request('readwrite', (store) => {
      const cursor = store.openCursor();
      cursor.onsuccess = () => {
        const current = cursor.result;
        if (current) {
          const image = current.value as StoredImage;
          if (ids.has(image.id)) {
            current.update({ ...image, seen: now } satisfies StoredImage);
          }
          current.continue();
        }
      };
      return cursor;
    });
  }

  /**
   * Deletes the images no note refers to any more, once past the grace period. `referenced` must hold the ids of
   * every note's images, archived ones included: an image missing from it is gone for good.
   */
  async removeUnreferenced(referenced: ReadonlySet<string>, now = Date.now()): Promise<number> {
    const stale: string[] = [];
    // One pass: an image referred to is marked seen now; one unreferenced since its grace began is deleted.
    await this.db.request('readwrite', (store) => {
      const cursor = store.openCursor();
      cursor.onsuccess = () => {
        const current = cursor.result;
        if (!current) {
          return;
        }
        const image = current.value as StoredImage;
        if (referenced.has(image.id)) {
          current.update({ ...image, seen: now } satisfies StoredImage);
        } else if (now - Math.max(image.created, image.seen ?? 0) > IMAGE_GRACE_MS) {
          stale.push(image.id);
          current.delete();
        }
        current.continue();
      };
      return cursor;
    });
    for (const id of stale) {
      void this.urls.get(id)?.then((url) => url && URL.revokeObjectURL(url));
      this.urls.delete(id);
    }
    return stale.length;
  }
}
