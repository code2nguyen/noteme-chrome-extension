import { addTranslations } from '@c2n/core/localize.js';

import * as actionBar from './action-bar';
import * as autocomplete from './autocomplete';
import * as carousel from './carousel';
import * as checkbox from './checkbox';
import * as chipGroup from './chip-group';
import * as codeEditor from './code-editor';
import * as flow from './flow';
import * as inlineEdit from './inline-edit';
import * as masonry from './masonry';
import * as modal from './modal';
import * as notepad from './notepad';
import * as pageEditor from './page-editor';
import * as searchField from './search-field';
import * as select from './select';
import * as sheet from './sheet';
import * as skipLink from './skip-link';
import * as spinner from './spinner';
import * as splitPanel from './split-panel';
import * as spreadsheet from './spreadsheet';
import * as switchField from './switch';
import * as table from './table';
import * as textField from './text-field';
import * as timeInput from './time-input';
import * as toast from './toast';
import * as todoList from './todo-list';
import * as tour from './tour';

/**
 * The c2 components' text in Noteme's languages: they ship English, and show these for `<html lang>`, message by
 * message, English for any missing. Read by `loadComponentTranslations` (index.ts).
 */
export function registerComponentTranslations(): void {
  addTranslations({
    fr: {
      'action-bar': actionBar.fr,
      autocomplete: autocomplete.fr,
      carousel: carousel.fr,
      checkbox: checkbox.fr,
      'chip-group': chipGroup.fr,
      'code-editor': codeEditor.fr,
      flow: flow.fr,
      'inline-edit': inlineEdit.fr,
      masonry: masonry.fr,
      modal: modal.fr,
      notepad: notepad.fr,
      'page-editor': pageEditor.fr,
      'search-field': searchField.fr,
      select: select.fr,
      sheet: sheet.fr,
      'skip-link': skipLink.fr,
      spinner: spinner.fr,
      'split-panel': splitPanel.fr,
      spreadsheet: spreadsheet.fr,
      switch: switchField.fr,
      table: table.fr,
      'text-field': textField.fr,
      'time-input': timeInput.fr,
      toast: toast.fr,
      'todo-list': todoList.fr,
      tour: tour.fr,
    },
    vi: {
      'action-bar': actionBar.vi,
      autocomplete: autocomplete.vi,
      carousel: carousel.vi,
      checkbox: checkbox.vi,
      'chip-group': chipGroup.vi,
      'code-editor': codeEditor.vi,
      flow: flow.vi,
      'inline-edit': inlineEdit.vi,
      masonry: masonry.vi,
      modal: modal.vi,
      notepad: notepad.vi,
      'page-editor': pageEditor.vi,
      'search-field': searchField.vi,
      select: select.vi,
      sheet: sheet.vi,
      'skip-link': skipLink.vi,
      spinner: spinner.vi,
      'split-panel': splitPanel.vi,
      spreadsheet: spreadsheet.vi,
      switch: switchField.vi,
      table: table.vi,
      'text-field': textField.vi,
      'time-input': timeInput.vi,
      toast: toast.vi,
      'todo-list': todoList.vi,
      tour: tour.vi,
    },
  });
}
