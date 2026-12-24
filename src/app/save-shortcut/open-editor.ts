import type { InlineEdit } from '@c2n/components/inline-edit';
import type { Spreadsheet } from '@c2n/components/spreadsheet';

/** Where a note is written in. A field anywhere else (the search, a plan, Settings) is not a note's. */
const NOTES = 'ntm-note-card, ntm-todo-card, ntm-sheet-card, ntm-table-card, ntm-page-view, ntm-flow-view';

/**
 * What opens the field again, in each component where it goes away once its words are in: F2 on the task, the sheet's
 * grid or the box, and a double click on a table's cell, whose F2 is for the cell the table has the keyboard on.
 */
const OPENED_BY: Record<string, { place: string; event: () => Event }> = {
  'c2-todo-list': { place: '.task', event: f2 },
  'c2-spreadsheet': { place: '.grid', event: f2 },
  'c2-table': { place: '.cell', event: () => new MouseEvent('dblclick', { bubbles: true, composed: true }) },
  'c2-flow': { place: '[data-node-id], .stage', event: f2 },
};

function f2(): Event {
  return new KeyboardEvent('keydown', { key: 'F2', bubbles: true, composed: true, cancelable: true });
}

type TextField = HTMLInputElement | HTMLTextAreaElement;
type Updating = HTMLElement & { updateComplete?: Promise<unknown> };

export interface Committed {
  /** The keyboard is in a field that is not a note's: what is typed there is not saved by this. */
  elsewhere: boolean;
  /** The field is open again, with the caret where it was. */
  reopened: Promise<void>;
}

/** The element with the keyboard, and the hosts of the shadow roots it is in, from the page inwards. */
function focused(): { hosts: Updating[]; element: Element | null } {
  const hosts: Updating[] = [];
  let element = document.activeElement;
  while (element?.shadowRoot?.activeElement) {
    hosts.push(element as Updating);
    element = element.shadowRoot.activeElement;
  }
  return { hosts, element };
}

const isTextField = (element: Element | null): element is TextField =>
  element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement;

const isWritable = (element: Element | null) =>
  isTextField(element) || (element instanceof HTMLElement && element.isContentEditable);

/**
 * A title, a task, a cell or a box's name is only handed over once its field closes. Has the open one do so, at once,
 * then opens it again, so that writing goes on. A note's or a page's text is handed over as it is typed. `render` draws
 * the note with what it was handed: later, it would move the caret of the field opened again.
 */
export function commitOpenEditor(render: () => void): Committed {
  const { hosts, element } = focused();
  const inNote = !!(hosts[0] ?? element)?.closest(NOTES);
  if (!inNote || !isTextField(element)) {
    return { elsewhere: !inNote && isWritable(element), reopened: Promise.resolve() };
  }
  const host = hosts.at(-1);
  if (host?.localName === 'c2-inline-edit') {
    // Set back before it is drawn again, the field is never taken away.
    const title = host as InlineEdit;
    title.commit();
    title.editing = true;
    return { elsewhere: false, reopened: Promise.resolve() };
  }
  // A new task is typed in a form of the list, which keeps the keyboard in it.
  if (host?.localName === 'c2-todo-list' && element.form) {
    element.form.requestSubmit();
    return { elsewhere: false, reopened: Promise.resolve() };
  }
  const caret = [element.selectionStart, element.selectionEnd] as const;
  const opener = host && OPENED_BY[host.localName];
  const place = opener && element.closest(opener.place);
  const column = host?.localName === 'c2-spreadsheet' ? element.dataset['index'] : undefined;
  const open = () =>
    column !== undefined
      ? (host as Spreadsheet).renameColumn(Number(column))
      : void (opener && place?.dispatchEvent(opener.event()));
  element.blur();
  render();
  return { elsewhere: false, reopened: reopen(element, caret, open, host) };
}

async function reopen(
  field: TextField,
  [start, end]: readonly [number | null, number | null],
  open: () => void,
  host?: Updating,
): Promise<void> {
  await host?.updateComplete;
  // Something else was given the keyboard meanwhile, by a click or by the note itself.
  const now = focused().element;
  if (now !== null && now !== document.body && now !== host && isWritable(now)) {
    return;
  }
  if (field.isConnected) {
    field.focus();
  } else {
    open();
  }
  // A few turns: opened, drawn, then given the keyboard by the component.
  let opened = focused().element;
  for (let turn = 0; turn < 10 && !isTextField(opened); turn++) {
    await (host?.updateComplete ?? Promise.resolve());
    opened = focused().element;
  }
  // A task's editor has two fields, and opens on the first.
  if (opened && opened.className !== field.className) {
    const root = opened.getRootNode() as ShadowRoot;
    root.querySelector<HTMLElement>(`${field.localName}.${CSS.escape(field.classList[0] ?? '')}`)?.focus();
    opened = focused().element;
  }
  if (isTextField(opened) && start !== null) {
    opened.setSelectionRange(start, end);
  }
}
