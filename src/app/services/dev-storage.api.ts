import { Observable, of, throwError } from 'rxjs';
import { StorageApi } from './storage.api';
import { DEV_STORAGE_PREFIX } from './storage-keys';

const PREFIX = DEV_STORAGE_PREFIX;

/**
 * Storage used by `ng serve`, where the chrome.* APIs do not exist. Records live in localStorage so a reload keeps
 * them; there is no remote, so sync always reports done.
 */
export class DevStorageApi implements StorageApi {
  set(key: string, value: unknown): Observable<void> {
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify(value));
      return of(undefined);
    } catch (error) {
      // Full: answered as chrome.storage does, not thrown at the caller.
      return throwError(() => error);
    }
  }

  get<T = unknown>(key: string): Observable<T | undefined>;
  get<T = unknown>(key: string[]): Observable<T[]>;
  get(key: string | string[]): Observable<unknown> {
    return of(Array.isArray(key) ? key.map((itemKey) => this.read(itemKey)) : this.read(key));
  }

  getByPrefix<T = unknown>(prefix: string): Observable<T[]> {
    const values: T[] = [];
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index);
      if (key?.startsWith(PREFIX + prefix)) {
        values.push(this.read(key.slice(PREFIX.length)) as T);
      }
    }
    return of(values);
  }

  remove(key: string | string[]): Observable<void> {
    for (const itemKey of Array.isArray(key) ? key : [key]) {
      localStorage.removeItem(PREFIX + itemKey);
    }
    return of(undefined);
  }

  getRemoteSyncStatus(): Observable<boolean> {
    return of(true);
  }

  isSending(): boolean {
    return false;
  }

  setSyncEnabled(): void {
    // No remote to switch.
  }

  pushLocalToRemote(): Promise<void> {
    return Promise.resolve();
  }

  syncNow(): Promise<void> {
    return Promise.resolve();
  }

  syncRemoteToLocal(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, 1000));
  }

  // A missing key reads as null, as it does in ChromeStorageApi, so both storages exercise the same code paths.
  private read(key: string): unknown {
    const value = localStorage.getItem(PREFIX + key);
    return value ? JSON.parse(value) : null;
  }
}
