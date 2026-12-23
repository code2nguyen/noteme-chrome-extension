import { ExtensionId } from '../extension-id';
import { isSupportedNote, normalizeArtBoardItem } from '../services/migration';
import { ArtBoardItem } from '../store/models';

export type Counts = Partial<Record<'notes' | 'papers' | 'pictures' | 'plans' | 'workspaces' | 'others', number>>;

/** Whether Noteme still shows notes of this kind. */
export const isShown = (card: ArtBoardItem) => isSupportedNote(normalizeArtBoardItem(card));

/** Notes and papers apart, as the user knows them. */
export function countNotes(cards: ArtBoardItem[]): Counts {
  const shown = cards.filter(isShown);
  const papers = shown.filter(({ extensionId }) => extensionId === ExtensionId.Page).length;
  return { notes: shown.length - papers, papers };
}
