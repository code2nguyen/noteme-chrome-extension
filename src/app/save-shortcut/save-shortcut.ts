import { ApplicationRef, type Injector } from '@angular/core';
import { I18n } from '../i18n/i18n.service';
import { DataService } from '../services/data.service';
import { Toasts } from '../services/toasts';
import { commitOpenEditor } from './open-editor';

const NOT_SAVED = 'not-saved';

/** Saves every word typed in this tab and not saved yet, without waiting for a pause, and says so. */
export async function saveNow(injector: Injector): Promise<void> {
  const data = injector.get(DataService);
  const toasts = injector.get(Toasts);
  const t = injector.get(I18n).t;
  const { elsewhere, reopened } = commitOpenEditor(() => injector.get(ApplicationRef).tick());
  // In the search or in Settings with nothing to save, "Saved" would be about what is typed there.
  const isQuiet = elsewhere && !data.hasUnsaved();
  const [isSaved] = await Promise.all([data.saveNow(), reopened]);
  if (!isSaved) {
    toasts.show({ kind: 'failed', id: NOT_SAVED, message: t('common.notSaved') });
    return;
  }
  // Written now, what the bell still lists as not saved.
  toasts.withdraw(NOT_SAVED);
  if (!isQuiet) {
    toasts.confirm({ kind: 'done', id: 'saved', message: t('common.saved') });
  }
}
