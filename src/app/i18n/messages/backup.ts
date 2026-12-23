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
      : `${count} pictures are not in it: they are on another computer.`,
  'backup.save.failed': 'The backup could not be made. Nothing has changed in your notes: try again.',
  'backup.restore': 'Restore from a backup',
  'backup.restore.description': 'Adds what is missing here, deletes nothing',
  'backup.restore.choose': 'Choose a file',
  'backup.reading': 'Reading the file…',
  'backup.restoring': 'Restoring…',
  'backup.notes': (count: number) => (count === 1 ? '1 note' : `${count} notes`),
  'backup.papers': (count: number) => (count === 1 ? '1 paper' : `${count} papers`),
  'backup.pictures': (count: number) => (count === 1 ? '1 picture' : `${count} pictures`),
  'backup.plans': (count: number) => (count === 1 ? '1 plan' : `${count} plans`),
  'backup.workspaces': (count: number) => (count === 1 ? '1 workspace' : `${count} workspaces`),
  'backup.others': (count: number) => (count === 1 ? '1 plan or workspace' : `${count} plans or workspaces`),
  'backup.file': (date: string) => `Backup of ${date}`,
  'backup.file.holds': (what: string) => `The file has ${what}.`,
  'backup.file.empty': 'There is nothing in this file.',
  'backup.file.older': (count: number) =>
    count === 1
      ? '1 note in it is of a kind Noteme no longer shows. It is kept all the same.'
      : `${count} notes in it are of a kind Noteme no longer shows. They are kept all the same.`,
  'backup.file.damaged': (count: number) =>
    count === 1
      ? 'A part of the file is damaged and is left out.'
      : `${count} parts of the file are damaged and are left out.`,
  'backup.file.cut': 'The file is incomplete: only what comes before the cut can be restored.',
  'backup.will.add': (what: string) => `Will be added: ${what}.`,
  'backup.will.update': (count: number) =>
    count === 1
      ? '1 note here will get its newer version from the file.'
      : `${count} notes here will get their newer version from the file.`,
  'backup.will.archive': (count: number) =>
    count === 1
      ? '1 note differs here and in the file: the newer version is kept as the note, the other goes to the Archive.'
      : `${count} notes differ here and in the file: the newer version is kept as the note, the other goes to the Archive.`,
  'backup.will.keep': (count: number) =>
    count === 1 ? '1 note is newer here and stays as it is.' : `${count} notes are newer here and stay as they are.`,
  'backup.will.same': (count: number) => (count === 1 ? '1 note is already here.' : `${count} notes are already here.`),
  'backup.will.settings': 'Your settings will come back too.',
  'backup.will.nothing': 'Nothing to restore: all of it is already here.',
  'backup.confirm': 'Restore',
  'backup.close': 'Close',
  'backup.restored': (what: string) => `Restored: ${what}.`,
  'backup.restored.done': 'The backup is restored.',
  'backup.restored.archived': (count: number) =>
    count === 1
      ? '1 other version of a note is in the Archive.'
      : `${count} other versions of notes are in the Archive.`,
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
};
