import type { TranslatedMessages } from '@c2n/core/localize.js';

/** Messages used by Noteme's editable tables. */
export const fr: TranslatedMessages = {
  empty: 'Aucune ligne',
  fitColumn: (column) => `Ajuster la colonne ${column}`,
  editCell: (column) => `Modifier ${column}`,
};

export const vi: TranslatedMessages = {
  empty: 'Không có hàng nào',
  fitColumn: (column) => `Điều chỉnh cột ${column}`,
  editCell: (column) => `Chỉnh sửa ${column}`,
};
