import { DataType } from './data-type';

export interface ItemData {
  id: string;
  // Delta objects (2.x text notes) and JSON values (2.x vocabulary notes) are normalised to strings on load.
  data: string | null;
  properties?: {
    /** Title of a page. */
    title?: string;
    /** Tags of a page or a flow, written in its bar (the other kinds take theirs from the hashtags in their words). */
    tags?: string[];
  };
  compressedData?: string;
  modifiedDate: string;
  createdDate: string;
  dataType: DataType;
  empty: boolean;
  sourceId?: string;
}
