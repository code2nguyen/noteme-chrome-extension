import { createAction, props } from '@ngrx/store';
import { ArtBoardItem, ItemData } from '../models';

export const loadArtBoardItemsSuccess = createAction(
  '[Art Board Item Api] Retrieve all Art Board Items of a board Success',
  props<{ artBoardItems: ArtBoardItem[] }>(),
);
export const loadArtBoardItemsFailure = createAction(
  '[Art Board Item Api] Retrieve all Art Board Items of a board Failure',
  props<{ error: unknown }>(),
);

export const createArtBoardItemSuccess = createAction(
  '[Art Board Item Api] create Art Board Item Success',
  props<{ artBoardItem: ArtBoardItem }>(),
);

export const createArtBoardItemFailure = createAction(
  '[Art Board Item Api] create Art Board Item Failure',
  props<{ artBoardItemId: string; error: unknown }>(),
);

export const updateArtBoardItemSuccess = createAction(
  '[Art Board Item Api] update Art Board Item Success',
  props<{ artBoardItem: ArtBoardItem }>(),
);

export const changeArtBoardItemTypeSuccess = createAction(
  '[Art Board Item Api] change Art Board Item type Success',
  props<{ artBoardItem: ArtBoardItem }>(),
);

export const changeArtBoardItemTypeFailure = createAction(
  '[Art Board Item Api] change Art Board Item type Failure',
  props<{ error: unknown }>(),
);

export const updateArtBoardItemFailure = createAction(
  '[Art Board Item Api] update Art Board Item Failure',
  props<{ error: unknown }>(),
);

/**
 * Said by the effect that deleted the note, with its data as it was stored (null when there was none), and by every
 * change of the storage that removes a note, this tab's own included, without it (store-sync.service.ts).
 */
export const deleteArtBoardItemSuccess = createAction(
  '[Art Board Item Api] delete Art Board Item Success',
  props<{ artBoardItemId: string; itemData?: ItemData | null }>(),
);

export const deleteArtBoardItemFailure = createAction(
  '[Art Board Item Api] delete Art Board Item Failure',
  props<{ artBoardItemId: string; error: unknown }>(),
);

export const searchArtBoardItemsSuccess = createAction(
  '[Art Board Item Api] search for Art Board Items Success',
  props<{ artBoardItems: ArtBoardItem[] }>(),
);
export const searchArtBoardItemsFailure = createAction(
  '[Art Board Item Api] Search for Art Board Items Failure',
  props<{ error: unknown }>(),
);

export const hideArtBoardItemSuccess = createAction(
  '[Art Board Item Api] Hide for Art Board Items Success',
  props<{ artBoardItem: ArtBoardItem }>(),
);

export const hideArtBoardItemFailure = createAction(
  '[Art Board Item Api] Hide for Art Board Items Failure',
  props<{ error: unknown }>(),
);

export const showArtBoardItemSuccess = createAction(
  '[Art Board Item Api] Show for Art Board Items Success',
  props<{ artBoardItem: ArtBoardItem }>(),
);

export const showArtBoardItemFailure = createAction(
  '[Art Board Item Api] Show for Art Board Items Failure',
  props<{ error: unknown }>(),
);

export const getAllArtBoardItemsSuccess = createAction(
  '[Art Board Item Api] get all Art Board Items Success',
  props<{ artBoardItems: ArtBoardItem[] }>(),
);
export const getAllArtBoardItemsFailure = createAction(
  '[Art Board Item Api] get all Art Board Items Failure',
  props<{ error: unknown }>(),
);

export const updateAllArtBoardItemLayoutSuccess = createAction(
  '[Art Board Item Api] Update layout of all board items Success',
  props<{ artBoardItems: ArtBoardItem[] }>(),
);
export const updateAllArtBoardItemLayoutFailure = createAction(
  '[Art Board Item Api] Update layout of all board items Failure',
  props<{ error: unknown }>(),
);
