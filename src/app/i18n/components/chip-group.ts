import type { TranslatedMessages } from '@c2n/core/localize.js';

/** c2-chip-group's text in French and Vietnamese: the components ship English only. */
export const fr: TranslatedMessages = {
  more: (count) => `${count} de plus`,
  collapse: 'Afficher moins',
};

export const vi: TranslatedMessages = {
  more: (count) => `thêm ${count}`,
  collapse: 'Thu gọn',
};
