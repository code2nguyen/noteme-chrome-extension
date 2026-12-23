import { numberText } from '../../i18n/language';

const number = (count: number) => numberText('en', count);

/** Settings › Backup: a file with everything the user made, and restoring it. */
export const backupEn = {
  'backup.title': 'Backup',
  'backup.about':
    'The file has your notes of every kind, archived ones too, with their pictures, and your plans, workspaces and settings. It is not encrypted: whoever has it can read your notes.',
  'backup.save': 'Save a backup',
  'backup.save.description': 'Everything you made in Noteme, in one file',
  'backup.save.action': 'Save',
  'backup.saved': (what: string) => `The backup is in your downloads, with ${what}.`,
  'backup.saved.empty': 'The backup is in your downloads. There are no notes in it yet.',
  'backup.saved.missing': (count: number) =>
    count === 1
      ? '1 picture is not in it: it is on another computer.'
      : `${number(count)} pictures are not in it: they are on another computer.`,
  'backup.save.failed': 'The backup could not be made. Nothing has changed in your notes: try again.',
  'backup.restore': 'Restore from a backup',
  'backup.restore.description': 'Adds what is missing here, deletes nothing',
  'backup.restore.choose': 'Choose a file',
  'backup.reading': 'Reading the file…',
  'backup.restoring': 'Restoring…',
  'backup.notes': (count: number) => (count === 1 ? '1 note' : `${number(count)} notes`),
  'backup.papers': (count: number) => (count === 1 ? '1 paper' : `${number(count)} papers`),
  'backup.pictures': (count: number) => (count === 1 ? '1 picture' : `${number(count)} pictures`),
  'backup.plans': (count: number) => (count === 1 ? '1 plan' : `${number(count)} plans`),
  'backup.workspaces': (count: number) => (count === 1 ? '1 workspace' : `${number(count)} workspaces`),
  'backup.others': (count: number) => (count === 1 ? '1 plan or workspace' : `${number(count)} plans or workspaces`),
  'backup.file': (date: string) => `Backup of ${date}`,
  'backup.file.holds': (what: string) => `The file has ${what}.`,
  'backup.file.empty': 'There is nothing in this file.',
  'backup.file.older': (count: number) =>
    count === 1
      ? '1 note in it is of a kind Noteme no longer shows. It is kept all the same.'
      : `${number(count)} notes in it are of a kind Noteme no longer shows. They are kept all the same.`,
  'backup.file.damaged': (count: number) =>
    count === 1
      ? 'A part of the file is damaged and is left out.'
      : `${number(count)} parts of the file are damaged and are left out.`,
  'backup.file.cut': 'The file is incomplete: only what comes before the cut can be restored.',
  'backup.will.add': (what: string) => `Will be added: ${what}.`,
  'backup.will.older': (count: number) =>
    count === 1
      ? '1 note of a kind Noteme no longer shows will be kept too.'
      : `${number(count)} notes of a kind Noteme no longer shows will be kept too.`,
  'backup.will.workspaces': (count: number) =>
    count === 1
      ? '1 workspace will get its newer name, icon and colour.'
      : `${number(count)} workspaces will get their newer name, icon and colour.`,
  'backup.older': 'Keep the older versions too',
  'backup.older.description': 'They go to the Archive. Your notes stay as they are.',
  'backup.will.update': (count: number) =>
    count === 1
      ? '1 note here will get its newer version from the file.'
      : `${number(count)} notes here will get their newer version from the file.`,
  'backup.will.archive': (count: number) =>
    count === 1
      ? '1 note differs here and in the file: the newer version is kept as the note, the other goes to the Archive.'
      : `${number(count)} notes differ here and in the file: the newer version is kept as the note, the other goes to the Archive.`,
  'backup.will.keep': (count: number) =>
    count === 1
      ? '1 note is newer here and stays as it is.'
      : `${number(count)} notes are newer here and stay as they are.`,
  'backup.will.same': (count: number) =>
    count === 1 ? '1 note is already here.' : `${number(count)} notes are already here.`,
  'backup.will.settings': 'Your settings will come back too.',
  'backup.will.nothing': 'Nothing to restore: all of it is already here.',
  'backup.confirm': 'Restore',
  'backup.close': 'Close',
  'backup.restored': (what: string) => `Restored: ${what}.`,
  'backup.restored.done': 'The backup is restored.',
  'backup.restored.archived': (count: number) =>
    count === 1
      ? '1 other version of a note is in the Archive.'
      : `${number(count)} other versions of notes are in the Archive.`,
  'backup.unsaved': 'Not everything was restored',
  'backup.unsaved.what': (what: string) => `Could not be saved: ${what}.`,
  'backup.unsaved.full': 'There is no room left on this computer.',
  'backup.unsaved.again':
    'Your notes here are untouched. You can restore the same file again: what is already back is not added twice.',
  'backup.refused': 'This file cannot be restored',
  'backup.refused.unknown': 'It is not a Noteme backup, or it is too damaged to be read.',
  'backup.refused.newer': 'A newer version of Noteme made it. Update Noteme, then try again.',
  'backup.refused.size': 'It is too large to be read here.',
  'backup.refused.other': 'It could not be read. Nothing has changed in your notes: try again.',
  'drive.title': 'Google Drive',
  'drive.connect': 'Connect',
  'drive.connecting': 'Waiting for your answer in Google’s window…',
  'drive.connect.about': 'Save a backup in your own Google Drive, or keep your notes the same on all your computers.',
  'drive.access': 'Noteme sees only what it saves there, none of your other files.',
  'drive.disconnect': 'Disconnect',
  'drive.disconnected': 'This computer is disconnected from Google Drive. Your backups are still there.',
  'drive.save': 'Save to Google Drive',
  'drive.save.never': 'Not saved from this computer yet',
  'drive.save.last': (date: string) => `Last saved ${date}`,
  'drive.saved': (what: string) => `The backup is in your Google Drive, with ${what}.`,
  'drive.saved.empty': 'The backup is in your Google Drive. There are no notes in it yet.',
  'drive.saved.kept': 'It holds much less than the last one, which is still there too.',
  'drive.restore': 'Restore from Google Drive',
  'drive.restore.action': 'Restore',
  'drive.looking': 'Looking in your Google Drive…',
  'drive.none': 'There is no Noteme backup in your Google Drive yet.',
  'drive.choose': 'Which backup?',
  'drive.here': 'this computer',
  'sync.switch': 'Keep your computers in sync',
  'sync.description': 'The same notes, pictures, plans and workspaces on each one, a moment after a change',
  'sync.about':
    'Each of your computers needs it switched on. It takes the place of the sync with your Chrome profile, which it switches off on that computer. What you delete on one is deleted on the others too, unless it was edited there meanwhile. When a note is edited on two of them, the newer version stays and the other goes to the Archive. Your settings are not part of it. What is in your Google Drive is not encrypted.',
  'sync.running': 'Syncing…',
  'sync.last': (date: string) => `Last synced ${date}`,
  'sync.never': 'Not synced yet',
  'sync.now': 'Sync now',
  'sync.connect': 'Connect again',
  'sync.failed': 'Your computers are not in sync',
  'sync.failed.refused': 'Google no longer lets Noteme in on this computer. Connect again to go on.',
  'sync.failed.offline': 'There is no connection. Noteme tries again by itself.',
  'sync.failed.full': 'There is no room left in your Google Drive. Make some, and Noteme tries again by itself.',
  'sync.failed.unsupported': 'This browser cannot sign in to Google for Noteme. Save a backup file instead.',
  'sync.failed.other': 'Google did not answer as expected. Noteme tries again by itself.',
  'sync.newer': 'Update Noteme on this computer',
  'sync.failed.newer':
    'Another computer has a newer Noteme, and what it saves cannot be read here yet. The rest is in sync.',
  'sync.many': 'Did you delete these notes?',
  'sync.many.text': (count: number) =>
    `${count > 0 ? (count === 1 ? '1 note is' : `${number(count)} notes are`) : 'Many notes are'} gone from this computer. Nothing syncs until you answer.`,
  'sync.many.delete': 'Delete them on the others too',
  'sync.many.keep': 'Bring them back',
  'drive.failed': 'That did not work with Google Drive',
  'drive.failed.refused': 'Noteme was not given access. You can try again whenever you like.',
  'drive.failed.offline': 'There is no connection. Try again when you are online.',
  'drive.failed.full': 'There is no room left in your Google Drive.',
  'drive.failed.gone': 'This backup is not there any more.',
  'drive.failed.unsupported': 'This browser cannot sign in to Google for Noteme. Save a backup file instead.',
  'drive.failed.other': 'Google did not answer as expected. Nothing has changed in your notes: try again later.',
};
