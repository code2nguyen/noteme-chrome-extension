/** The IndexedDB store of the notes' images (image-store.ts), for the pages and the background worker: framework-free. */
const DB_NAME = 'noteme-images';
const STORE = 'images';

export interface StoredImage {
  id: string;
  blob: Blob;
  /** When it was saved, in ms. */
  created: number;
  /** When a cleanup last found a note referring to it, in ms. */
  seen?: number;
}

export class ImageDb {
  private db?: Promise<IDBDatabase>;

  async ids(): Promise<ReadonlySet<string>> {
    return new Set(await this.request<string[]>('readonly', (store) => store.getAllKeys()));
  }

  async read(id: string): Promise<Blob | undefined> {
    return (await this.request<StoredImage | undefined>('readonly', (store) => store.get(id)))?.blob;
  }

  /** One that is here is left as it is. */
  async add(id: string, blob: Blob): Promise<void> {
    if (!(await this.read(id))) {
      await this.request('readwrite', (store) => store.put({ id, blob, created: Date.now() } satisfies StoredImage));
    }
  }

  /** Runs a request in a transaction and resolves with its result once the transaction completes. */
  async request<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest): Promise<T> {
    const db = await this.open();
    return new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = run(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result as T);
      transaction.onerror = () => reject(transaction.error ?? request.error);
      transaction.onabort = () => reject(transaction.error ?? new DOMException('Aborted', 'AbortError'));
    });
  }

  private open(): Promise<IDBDatabase> {
    this.db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }).catch((error: unknown) => {
      this.db = undefined;
      throw error;
    });
    return this.db;
  }
}
