import type { InlineEdit } from '@c2n/components/inline-edit';
import type { Spreadsheet } from '@c2n/components/spreadsheet';

/** Where a note is written in. A field anywhere else (the search, a plan, Settings) is not a note's. */
const NOTES = 'ntm-note-card, ntm-todo-card, ntm-sheet-card, ntm-table-card, ntm-page-view, ntm-flow-view';

type TextField = HTMLInputElement | HTMLTextAreaElement;
type Updating = HTMLElement & { updateComplete?: Promise<unknown> };

/** A component whose field hands its words over as it loses the keyboard, and most often goes away then. */
interface Editor {
  /** Those fields: any other of the component, such as the address of a link, would throw its words away. */
  fields: string;
  /** Prepares what opens the field again, while it is still there to tell what it is for. */
  opener?: (field: TextField, host: HTMLElement) => () => void;
}

const EDITORS: Record<string, Editor> = {
  'c2-text-field': { fields: 'input, textarea' },
  'c2-todo-list': { fields: '.label-input, .note-input', opener: (field) => sendTo(field.closest('.task'), f2) },
  'c2-table': {
    fields: '.editor',
    // F2 is for the cell the table has the keyboard on: a double click, for this one.
    opener: (field) =>
      sendTo(field.closest('.cell'), () => new MouseEvent('dblclick', { bubbles: true, composed: true })),
  },
  'c2-spreadsheet': {
    fields: '.editor, .formula-input, .label-editor',
    opener: (field, host) =>
      field.matches('.label-editor')
        ? () => (host as Spreadsheet).renameColumn(Number(field.dataset['index']))
        : sendTo(field.closest('.grid'), f2),
  },
  'c2-flow': {
    fields: '.label-editor',
    opener: (field, host) =>
      field.matches('.label-editor--edge') ? arrowOpener(host) : sendTo(field.closest('[data-node-id]'), f2),
  },
};

function f2(): Event {
  return new KeyboardEvent('keydown', { key: 'F2', bubbles: true, composed: true, cancelable: true });
}

function sendTo(target: Element | null, event: () => Event): () => void {
  return () => void target?.dispatchEvent(event());
}

/**
 * c2n-workaround: c2-flow has no public way to tell which arrow's name is being written, which is not always the
 * selected one (F2 opens that one's). Without it, the arrow's field stays closed.
 */
function arrowOpener(host: HTMLElement): () => void {
  const flow = host as HTMLElement & { editingEdge?: string | null; openEdgeEditor?: (key: string) => Promise<void> };
  const key = flow.editingEdge;
  return () => void (key && flow.openEdgeEditor?.(key));
}

export interface Committed {
  /** The keyboard is in a field that is not a note's: what is typed there is not saved by this. */
  elsewhere: boolean;
  /** The field is open again, as it was. */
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
  const host = hosts.at(-1);
  if (!inNote || !host || !isTextField(element)) {
    return { elsewhere: !inNote && isWritable(element), reopened: Promise.resolve() };
  }
  const done = { elsewhere: false, reopened: Promise.resolve() };
  if (host.localName === 'c2-inline-edit') {
    // Set back before it is drawn again, the field is never taken away.
    const title = host as InlineEdit;
    title.commit();
    title.editing = true;
    return done;
  }
  // A new task is typed in a form of the list, which keeps the keyboard in it.
  if (host.localName === 'c2-todo-list' && element.matches('.add-input')) {
    element.form?.requestSubmit();
    return done;
  }
  const editor = EDITORS[host.localName];
  if (!editor || !element.matches(editor.fields)) {
    return done;
  }
  const { className, value, selectionStart, selectionEnd } = element;
  const open = editor.opener?.(element, host);
  element.blur();
  render();
  const reopen = async () => {
    await host.updateComplete;
    // Something else was given the keyboard meanwhile, by a click or by the note itself.
    if (isWritable(focused().element)) {
      return;
    }
    if (element.isConnected) {
      element.focus();
    } else {
      open?.();
    }
    // A few turns: opened, drawn, then given the keyboard by the component.
    let field = focused().element;
    for (let turn = 0; turn < 10 && !isTextField(field); turn++) {
      await (host.updateComplete ?? Promise.resolve());
      field = focused().element;
    }
    // A task's editor has two fields, and opens on the first.
    if (field && field.className !== className) {
      const fields = [...(field.getRootNode() as ShadowRoot).querySelectorAll<HTMLElement>(editor.fields)];
      fields.find((other) => other.className === className)?.focus();
      field = focused().element;
    }
    if (!isTextField(field) || field.className !== className) {
      return;
    }
    // As it was typed: what was handed over is without the spaces at its end, or with a formula's last bracket.
    if (field.value !== value) {
      field.value = value;
      field.setSelectionRange(selectionStart, selectionEnd);
      field.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true }));
      await host.updateComplete;
    }
    if (selectionStart !== null) {
      field.setSelectionRange(selectionStart, selectionEnd);
    }
  };
  return { elsewhere: false, reopened: reopen() };
}
