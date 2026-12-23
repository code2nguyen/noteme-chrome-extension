import { inject, Injectable } from '@angular/core';
import { Store } from '@ngrx/store';
import { firstValueFrom } from 'rxjs';
import { PlanService } from '../plan/plan.service';
import { withPlansLock } from '../plan/plans-lock';
import { DataService } from '../services/data.service';
import { withIdListsLock } from '../services/id-lists-lock';
import { ImageStore } from '../services/image-store';
import { normalizeArtBoardItem, normalizeItemData } from '../services/migration';
import { STORAGE_API } from '../services/storage.api';
import { createEmptyItemData, uuid } from '../services/utils';
import { DEFAULT_SETTINGS, parseSettings } from '../settings/settings';
import { SettingsService } from '../settings/settings.service';
import { ArtBoardItemApiActions, ItemDataApiActions } from '../store/actions';
import { WorkspaceService } from '../workspace/workspace.service';
import { BackupFile } from './backup-format';
import { MergeContext, RestorePlan } from './backup-merge';
import { BackupDevice, backUp, MadeBackup, previewRestore, restore, RestoreResult } from './backup-restore';

/** One restore at a time, in every tab: a second one then finds what the first brought back. */
const RESTORE_LOCK = 'noteme:restore';

/** Whether this device syncs is its own choice, never a backup's. */
function sharedSettings(settings: Record<string, unknown>): Record<string, unknown> {
  const { sync: _sync, ...shared } = parseSettings(settings);
  return shared;
}

const sameSettings = (a: object, b: object): boolean =>
  JSON.stringify(sharedSettings({ ...a })) === JSON.stringify(sharedSettings({ ...b }));

/** This device as the backups see it (backup-restore.ts), and what the open tab has to be told of a restore. */
@Injectable({ providedIn: 'root' })
export class BackupService {
  private readonly storage = inject(STORAGE_API);
  private readonly store = inject(Store);
  private readonly data = inject(DataService);
  private readonly images = inject(ImageStore);
  private readonly settings = inject(SettingsService);
  private readonly plans = inject(PlanService);
  private readonly workspaces = inject(WorkspaceService);

  private readonly device: BackupDevice = {
    get: (key) => firstValueFrom(this.storage.get(key)),
    getByPrefix: (prefix) => firstValueFrom(this.storage.getByPrefix(prefix)),
    // Written as any other change of this tab is: sync, its quota and its retries are the storage's (StorageApi.set).
    set: async (key, value) => firstValueFrom(this.storage.set(key, value), { defaultValue: undefined }),
    remove: async (keys) => firstValueFrom(this.storage.remove(keys), { defaultValue: undefined }),
    asTyped: (id, stored) => this.data.asTyped(id, stored),
    withLists: withIdListsLock,
    withPlans: withPlansLock,
    alone: (change) => (navigator.locks ? navigator.locks.request(RESTORE_LOCK, change) : change()),
    // Without IndexedDB there are none, and none can be added: the words still come back.
    imageIds: () => this.images.ids().catch(() => new Set<string>()),
    readImage: (id) => this.images.read(id),
    addImage: (id, image) => this.images.restore(id, image),
    settings: () => sharedSettings({ ...this.settings.settings() }),
    takesSettings: (settings) =>
      sameSettings(this.settings.settings(), DEFAULT_SETTINGS) && !sameSettings(settings, DEFAULT_SETTINGS),
    setSettings: (settings) => this.settings.update(sharedSettings(settings)),
    written: ({ card, text }, isNew) => {
      const artBoardItem = normalizeArtBoardItem(card);
      // From elsewhere, for this tab: a card that has the note open shows the words it is given.
      const itemData = { ...normalizeItemData(text ?? createEmptyItemData(card.id)), sourceId: 'backup' };
      if (isNew) {
        this.store.dispatch(ItemDataApiActions.createItemDataSuccess({ itemData }));
        this.store.dispatch(ArtBoardItemApiActions.createArtBoardItemSuccess({ artBoardItem }));
      } else {
        this.store.dispatch(ItemDataApiActions.updateItemDataSuccess({ itemData }));
        this.store.dispatch(ArtBoardItemApiActions.updateArtBoardItemSuccess({ artBoardItem }));
      }
    },
  };

  backUp(): Promise<MadeBackup> {
    const app = typeof chrome !== 'undefined' ? chrome.runtime?.getManifest?.().version : undefined;
    return backUp(this.device, { created: new Date().toISOString(), ...(app ? { app } : {}) });
  }

  /**
   * What restoring a backup would do, without and with the older versions it has of the notes here. The profile's notes
   * are taken in first: they are not to come back twice.
   */
  async preview(file: BackupFile): Promise<{ plan: RestorePlan; withOlder: RestorePlan }> {
    if (this.settings.settings().sync && typeof chrome !== 'undefined' && chrome.storage?.sync) {
      await this.storage.syncRemoteToLocal().catch((error: unknown) => console.error(error));
    }
    return {
      plan: await previewRestore(this.device, file, this.context(false)),
      withOlder: await previewRestore(this.device, file, this.context(true)),
    };
  }

  async restore(file: BackupFile, keepOlder: boolean): Promise<RestoreResult> {
    try {
      return await restore(this.device, file, this.context(keepOlder));
    } finally {
      this.plans.reload();
      await this.workspaces.refresh().catch((error: unknown) => console.error(error));
    }
  }

  private context(keepOlder: boolean): MergeContext {
    return { now: new Date().toISOString(), newId: uuid, keepOlder };
  }
}
