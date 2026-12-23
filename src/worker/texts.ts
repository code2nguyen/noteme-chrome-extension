import { type Language, numberText } from '../app/i18n/language';
import type { Translation } from '../app/i18n/messages/types';

/**
 * What only the background worker says, in every language: kept out of the app's messages (src/app/i18n/messages),
 * whose English comes with every new tab. A missing or extra text does not compile.
 */
const en = {
  /** The item in the menu of a right-click on a web page. */
  'save.menu': 'Save to Noteme',
  /** On the toolbar button and in the notification, once a selection too long to keep whole is saved. */
  'save.addedCut': 'Note added to Noteme, without the end of the selection',
  /** The line that takes the place of the end of a selection too long to keep whole. */
  'save.cut': (characters: number) =>
    `[Cut here: only the first ${numberText('en', characters)} characters of the selection were saved]`,
  /** The line that takes the place of an address too long to keep. */
  'save.longAddress': '[Address too long to save]',
};

const fr: Translation<typeof en> = {
  'save.menu': 'Enregistrer dans Noteme',
  'save.addedCut': 'Note ajoutée à Noteme, sans la fin de la sélection',
  'save.cut': (characters) =>
    `[Coupé ici\u202f: seuls les ${numberText('fr', characters)} premiers caractères de la sélection ont été enregistrés]`,
  'save.longAddress': '[Adresse trop longue pour être enregistrée]',
};

const vi: Translation<typeof en> = {
  'save.menu': 'Lưu vào Noteme',
  'save.addedCut': 'Đã thêm ghi chú vào Noteme, thiếu phần cuối của đoạn đã chọn',
  'save.cut': (characters) => `[Cắt tại đây: chỉ lưu ${numberText('vi', characters)} ký tự đầu của đoạn đã chọn]`,
  'save.longAddress': '[Địa chỉ quá dài để lưu]',
};

export const WORKER_TEXTS: Record<Language, Translation<typeof en>> = { en, fr, vi };
