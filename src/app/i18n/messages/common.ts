/** Words used across the app: the kinds of note, and actions every view has. */
export const commonEn = {
  'common.note': 'Note',
  'common.page': 'Paper',
  'common.flow': 'Flow',
  'common.list': 'To do',
  'common.sheet': 'Sheet',
  'common.table': 'Table',
  'common.notes': 'Notes',
  'common.archive': 'Archive',
  'common.settings': 'Settings',
  'common.cancel': 'Cancel',
  'common.undo': 'Undo',
  /** The address bar's own row, after the keyword "nm": what Enter searches for. */
  'omnibox.search': (query: string) => `Search Noteme for ${query}`,
  /** The address bar's row adding what is typed after "nm" (or "nm +") as a note. */
  'omnibox.add': (note: string) => `Add a note: ${note}`,
  /** The address bar's own row for "nm +" with nothing after it: Enter opens a new note on the board. */
  'omnibox.addEmpty': 'Write a new note',
  /** The notification once a note is added from the address bar; a click shows it on the board. */
  'omnibox.added': 'Note added to Noteme',
  'common.delete': 'Delete',
  /** The message after a note is deleted, and the one that takes its place once that is undone, or could not be. */
  'common.deleted': (title: string) => `“${title}” deleted`,
  'common.undeleted': (title: string) => `“${title}” is back`,
  'common.undeleteFailed': (title: string) => `Couldn’t bring back “${title}”`,
  /** The answers to Ctrl+S (⌘S). */
  'common.saved': 'Saved',
  'common.notSaved': 'Couldn’t save what you just wrote. Keep this tab open and try again.',
  /** The bell in the board's header: the messages of the last minute. */
  'common.notifications': 'Notifications',
  'common.notifications.period': 'In the last minute',
  'common.notifications.empty': 'Nothing right now. After you delete a note, you can undo it here for a minute.',
  'common.loading': 'Loading…',
  /** What's new: the sign on Home, the panel, and the button of a feature that shows it with a short tour. */
  'news.title': 'What’s new',
  'news.version': (version: string) => `Version ${version}`,
  'news.show': 'Show me',
  'news.show.about': (title: string) => `Show me: ${title}`,
  'common.untitled.note': 'Empty note',
  'common.untitled.page': 'Untitled paper',
  'common.untitled.flow': 'Untitled flow',
  'common.untitled.list': 'Untitled to do',
  'common.untitled.sheet': 'Untitled sheet',
  'common.untitled.table': 'Untitled table',
  'common.nothingWritten': 'Nothing written yet.',
  'common.image.tooLarge': 'This image is too large: 10 MB at most.',
  'common.image.notImage': 'Only images can be pasted or dropped here.',
  'common.image.notSaved': 'The image could not be saved on this device.',
};
