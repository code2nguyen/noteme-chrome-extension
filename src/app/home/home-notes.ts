import { Dictionary } from '@ngrx/entity';

import { kindOf, lastEdited, NoteKind } from '../board/older-notes';
import { PaperColor, paperColorFor } from '../note-config';
import { getText, plainLine } from '../services/utils';
import { ArtBoardItem, ItemData } from '../store/models';
import type { HomeNotesSetting } from '../settings/settings';

/** A note as a slide of the carousel on Home. What it draws is read only once it is near (home-preview.ts). */
export interface HomeNote {
  id: string;
  kind: NoteKind;
  workspaceId?: string;
  pinned: boolean;
  /** When it was last edited (ISO date). */
  edited: string;
  paper: PaperColor;
}

/**
 * The notes Home shows, in order, for a setting: the board's notes of every kind (`items`, archived ones are not
 * among them) with something written in them. Auto puts the pinned ones first, most recently pinned first, then the others by last edit;
 * Pinned keeps the pinned ones only; Edited orders them all by last edit. A note pinned before its pin date was recorded
 * counts as pinned when it was last edited. The note last opened from Home (`opened`) comes first, when it is among
 * them, so coming back to Home shows it again.
 */
export function homeNotes(
  items: readonly ArtBoardItem[],
  data: Dictionary<ItemData>,
  setting: HomeNotesSetting,
  opened: string | null = null,
): HomeNote[] {
  if (setting === 'off') {
    return [];
  }
  const notes = items.map((item) => toHomeNote(item, data)).filter((note): note is Shown => note !== null);
  const byEdit = (a: Shown, b: Shown) => b.edited.localeCompare(a.edited);
  const byPin = (a: Shown, b: Shown) => b.pinnedOn.localeCompare(a.pinnedOn) || byEdit(a, b);
  const pinned = notes.filter((note) => note.pinned).sort(byPin);
  const ordered =
    setting === 'pinned'
      ? pinned
      : setting === 'edited'
        ? [...notes].sort(byEdit)
        : [...pinned, ...notes.filter((note) => !note.pinned).sort(byEdit)];
  const last = ordered.find((note) => note.id === opened);
  const shown = last ? [last, ...ordered.filter((note) => note !== last)] : ordered;
  return shown.map(({ pinnedOn: _pinnedOn, ...note }) => note);
}

type Shown = HomeNote & { pinnedOn: string };

function toHomeNote(item: ArtBoardItem, data: Dictionary<ItemData>): Shown | null {
  const itemData = data[item.id];
  if (!itemData || itemData.empty || !written(itemData)) {
    return null;
  }
  const edited = lastEdited(item, data);
  return {
    id: item.id,
    kind: kindOf(item),
    workspaceId: item.workspaceId,
    pinned: !!item.starred,
    edited,
    paper: paperColorFor(item.colorIndex),
    pinnedOn: item.starredDate ?? edited,
  };
}

/** Whether there is anything to show. A title is enough, and spares reading the text of most lists, sheets and pages. */
function written(data: ItemData): boolean {
  return (
    !!data.properties?.title?.trim() ||
    getText(data.data, data.dataType, data.properties)
      .split('\n')
      .some((line) => plainLine(line) !== '')
  );
}
