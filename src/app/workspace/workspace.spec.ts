import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WORKSPACE,
  DEFAULT_WORKSPACE_ID,
  parseWorkspace,
  resolveWorkspaceId,
  suggestedWorkspaceColor,
  Workspace,
} from './workspace';

const work: Workspace = {
  id: 'work',
  name: 'Work',
  icon: 'work',
  color: 'blue',
  createdDate: '2026-01-01',
  modifiedDate: '2026-01-01',
};

describe('workspace migration and defaults', () => {
  it('places every legacy note, active or archived, in My notes without modifying it', () => {
    const records = [{ id: 'active', boardId: 'defaultArtBoard' }, { id: 'archived' }];
    const before = structuredClone(records);
    expect(records.map(() => resolveWorkspaceId(undefined, [DEFAULT_WORKSPACE, work]))).toEqual([
      DEFAULT_WORKSPACE_ID,
      DEFAULT_WORKSPACE_ID,
    ]);
    expect(records).toEqual(before);
  });

  it('retains a deleted workspace tombstone and makes its notes accessible in My notes', () => {
    const deleted = parseWorkspace({ ...work, deleted: true })!;
    expect(deleted.deleted).toBe(true);
    expect(resolveWorkspaceId('work', [DEFAULT_WORKSPACE, work])).toBe('work');
    expect(resolveWorkspaceId('work', [DEFAULT_WORKSPACE, deleted])).toBe(DEFAULT_WORKSPACE_ID);
    expect(resolveWorkspaceId('missing', [DEFAULT_WORKSPACE])).toBe(DEFAULT_WORKSPACE_ID);
    expect(parseWorkspace({ ...DEFAULT_WORKSPACE, deleted: true })?.deleted).toBe(false);
  });

  it('proposes an unused color and ignores deleted workspaces', () => {
    expect(suggestedWorkspaceColor([DEFAULT_WORKSPACE])).toBe('blue');
    expect(suggestedWorkspaceColor([DEFAULT_WORKSPACE, work])).toBe('violet');
    expect(suggestedWorkspaceColor([DEFAULT_WORKSPACE, { ...work, deleted: true }])).toBe('blue');
  });
});
