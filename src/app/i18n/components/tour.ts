import type { TranslatedMessages } from '@c2n/core/localize.js';

/** c2-tour's text in French and Vietnamese: the components ship English only. */
export const fr: TranslatedMessages = {
  label: 'Visite guidée',
  next: 'Suivant',
  previous: 'Retour',
  done: 'Terminé',
  skip: 'Passer',
  close: 'Fermer la visite',
  progress: (index: number, count: number) => `${index} sur ${count}`,
};

export const vi: TranslatedMessages = {
  label: 'Hướng dẫn',
  next: 'Tiếp',
  previous: 'Quay lại',
  done: 'Xong',
  skip: 'Bỏ qua',
  close: 'Đóng hướng dẫn',
  progress: (index: number, count: number) => `${index}/${count}`,
};
