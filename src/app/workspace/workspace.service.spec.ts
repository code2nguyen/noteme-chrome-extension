import '@angular/compiler';
import { Injector, runInInjectionContext } from '@angular/core';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18n } from '../i18n/i18n.service';
import { STORAGE_API, StorageApi } from '../services/storage.api';
import { WORKSPACE_PREFIX } from '../services/storage-keys';
import { DEFAULT_WORKSPACE_ID } from './workspace';
import { DuplicateWorkspaceName, WorkspaceService } from './workspace.service';

const appearance = { name: 'Work', icon: 'work' as const, color: 'blue' as const };

function setup(records: Record<string, unknown> = {}) {
  const writes: string[] = [];
  const storage = {
    getByPrefix: (prefix: string) =>
      of(
        Object.entries(records)
          .filter(([key]) => key.startsWith(prefix))
          .map(([, value]) => structuredClone(value)),
      ),
    set: (key: string, value: unknown) => {
      records[key] = structuredClone(value);
      writes.push(key);
      return of(undefined);
    },
  } as unknown as StorageApi;
  const injector = Injector.create({
    providers: [
      { provide: STORAGE_API, useValue: storage },
      { provide: I18n, useValue: { t: () => 'My notes' } },
    ],
  });
  const service = runInInjectionContext(injector, () => new WorkspaceService());
  return { service, records, writes };
}

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

describe('WorkspaceService', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryStorage());
    vi.stubGlobal('sessionStorage', memoryStorage());
  });
  afterEach(() => vi.unstubAllGlobals());

  it('remembers the workspace selected, per tab, and falls back to My notes once it is deleted', async () => {
    const { service, records } = setup();
    await service.ready;
    const work = await service.save(appearance);
    const home = await service.save({ ...appearance, name: 'Home' });
    service.select(work.id);
    service.select('missing');
    expect(service.selected()).toBe(work.id);

    // Another tab: it starts on the last choice, and its own choice leaves the first tab's alone, even reloaded.
    const firstTab = sessionStorage;
    vi.stubGlobal('sessionStorage', memoryStorage());
    const second = setup(records).service;
    await second.ready;
    expect(second.selected()).toBe(work.id);
    second.select(home.id);
    vi.stubGlobal('sessionStorage', firstTab);
    const reloaded = setup(records).service;
    await reloaded.ready;
    expect(reloaded.selected()).toBe(work.id);

    await reloaded.remove(work.id);
    expect(reloaded.selected()).toBe(DEFAULT_WORKSPACE_ID);
  });

  it('keeps the selection for the tab when storage throws', async () => {
    vi.stubGlobal('sessionStorage', undefined);
    const { service } = setup();
    await service.ready;
    const work = await service.save(appearance);
    service.select(work.id);
    expect(service.selected()).toBe(work.id);
  });

  it('upgrades a profile without a workspace catalog, without writing or rewriting its notes', async () => {
    const notes = {
      ART_BOARD_ITEM__older: { id: 'older', boardId: 'defaultArtBoard' },
      ART_BOARD_ITEM__archived: { id: 'archived' },
    };
    const { service, records, writes } = setup(structuredClone(notes));
    await service.ready;
    expect(service.workspaces().map((workspace) => workspace.id)).toEqual([DEFAULT_WORKSPACE_ID]);
    expect(service.name(undefined)).toBe('My notes');
    expect(service.resolve(undefined)).toBe(DEFAULT_WORKSPACE_ID);
    expect(records).toEqual(notes);
    expect(writes).toEqual([]);
  });

  it('persists workspace appearance and deletion independently of notes', async () => {
    const { service, records } = setup();
    await service.ready;
    const work = await service.save(appearance);
    await expect(service.save({ ...appearance, name: 'work' })).rejects.toBeInstanceOf(DuplicateWorkspaceName);
    await service.save({ name: 'Projects', icon: 'folder', color: 'violet' }, work.id);
    expect(service.get(work.id)).toMatchObject({ name: 'Projects', icon: 'folder', color: 'violet' });
    await service.remove(work.id);
    expect(service.resolve(work.id)).toBe(DEFAULT_WORKSPACE_ID);
    expect(records[WORKSPACE_PREFIX + work.id]).toMatchObject({ deleted: true });
    await service.remove(DEFAULT_WORKSPACE_ID);
    expect(service.workspaces()).toHaveLength(1);
    const reloaded = setup(records).service;
    await reloaded.ready;
    expect(reloaded.resolve(work.id)).toBe(DEFAULT_WORKSPACE_ID);
    expect(reloaded.workspaces()).toHaveLength(1);
  });
});
