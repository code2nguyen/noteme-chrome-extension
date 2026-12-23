import { inject, Injectable } from '@angular/core';
import { Subject } from 'rxjs';

import { kindOf } from '../board/older-notes';
import { I18n } from '../i18n/i18n.service';
import { untitledKey } from '../i18n/kinds';
import { ArtBoardItem } from '../store/models';
import { DataService } from './data.service';
import { noteLabel } from './search-index';
import { Toasts } from './toasts';
import { getText } from './utils';

/**
 * Deletes a note someone asked to delete, with a message that can bring it back for as long as the bell lists it. The
 * note goes at once, not once the message has gone: a new tab is often left before that, and the note would then come
 * back by itself.
 */
@Injectable({ providedIn: 'root' })
export class NoteDeletion {
  private readonly dataService = inject(DataService);
  private readonly toasts = inject(Toasts);
  private readonly t = inject(I18n).t;

  /** A note just brought back, for the board to show. */
  readonly undone = new Subject<ArtBoardItem>();
  /** What says a note is back, when the board on screen does not show it: the board tells where it is. */
  backElsewhere?: (item: ArtBoardItem, title: string) => string | null;

  async delete(item: ArtBoardItem): Promise<void> {
    const deleted = await this.dataService.deleteNote(item);
    if (!deleted) {
      return;
    }
    const { data, dataType, properties } = deleted.itemData;
    const label = noteLabel(getText(data, dataType, properties)) || this.t(untitledKey(kindOf(item)));
    const title = this.toasts.title(label);
    this.toasts.show({ kind: 'deleted', id: item.id, message: this.t('common.deleted', title) }, async () => {
      const back = await this.dataService.undeleteNote(deleted);
      if (!back) {
        return { kind: 'failed', message: this.t('common.undeleteFailed', title) };
      }
      this.undone.next(back);
      return { kind: 'done', message: this.backElsewhere?.(back, title) ?? this.t('common.undeleted', title) };
    });
  }
}
