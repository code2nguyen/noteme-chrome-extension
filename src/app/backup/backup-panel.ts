import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  CUSTOM_ELEMENTS_SCHEMA,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import '@c2n/components/banner';
import '@c2n/components/button';
import '@c2n/components/list-item';
import '@c2n/components/switch';
import '@c2n/components/toggletip';
import type { Switch } from '@c2n/components/switch';
import { I18n } from '../i18n/i18n.service';
import { DEFAULT_WORKSPACE_ID } from '../workspace/workspace';
import { countNotes, Counts, isShown } from './backup-counts';
import { BackupFile, BackupRefusedError, readBackup } from './backup-format';
import { changesNothing, RestorePlan } from './backup-merge';
import type { MadeBackup, RestoreResult } from './backup-restore';
import { BackupService } from './backup.service';
import { DriveBackup, DriveError } from './drive/drive-client';
import { DriveSyncService } from './drive/drive-sync.service';
import { DriveService } from './drive/drive.service';
import { BACKUP_TEXTS, type BackupTexts } from './texts';

type Step =
  | {
      is:
        | 'idle'
        | 'saving'
        | 'reading'
        | 'connecting'
        | 'asked'
        | 'disconnecting'
        | 'saving to Drive'
        | 'looking in Drive';
    }
  /** Google Drive has the backups of several computers. */
  | { is: 'choosing'; backups: DriveBackup[] }
  /** A file was read: what it holds and would change, for the user to confirm. */
  | {
      is: 'picked';
      file: BackupFile;
      plan: RestorePlan;
      withOlder: RestorePlan;
      keepOlder: boolean;
      restoring: boolean;
    }
  | { is: 'said'; say: Said };

interface Said {
  variant: 'success' | 'warning' | 'error';
  heading?: string;
  text: string;
}

/** How long a file handed to the browser to be saved stays readable, in ms. */
const DOWNLOAD_TIME = 60_000;

/** Settings › Backup: a file with everything the user made, and restoring one, once they saw what that would do. */
@Component({
  selector: 'ntm-backup-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  templateUrl: './backup-panel.html',
  styleUrl: './backup-panel.scss',
})
export class BackupPanel {
  private readonly backup = inject(BackupService);
  readonly drive = inject(DriveService);
  readonly sync = inject(DriveSyncService);
  private readonly i18n = inject(I18n);
  private readonly injector = inject(Injector);
  private readonly answer = viewChild.required<ElementRef<HTMLElement>>('answer');
  private readonly syncState = viewChild<ElementRef<HTMLElement>>('syncState');
  readonly t = this.i18n.t;
  readonly words = this.i18n.speak<BackupTexts>(BACKUP_TEXTS);

  /** Whether the settings sheet is open: it starts afresh each time. */
  readonly open = input(false);

  readonly step = signal<Step>({ is: 'idle' });
  readonly restoring = computed(() => {
    const step = this.step();
    return step.is === 'picked' && step.restoring;
  });
  readonly busy = computed(() => !['idle', 'said', 'choosing', 'picked'].includes(this.step().is) || this.restoring());
  readonly said = computed<Said>(() => {
    const step = this.step();
    return step.is === 'said' ? step.say : { variant: 'success', text: '' };
  });
  readonly picked = computed(() => {
    const step = this.step();
    return step.is === 'picked'
      ? {
          ...this.describe(step.file, step.keepOlder ? step.withOlder : step.plan),
          keepOlder: step.keepOlder,
          hasOlder: step.withOlder.add.length > step.plan.add.length,
        }
      : { title: '', holds: [], warnings: [], changes: [], nothing: true, keepOlder: false, hasOlder: false };
  });

  /** When this computer last saved to Google Drive, in words. */
  readonly lastSaved = computed(() => {
    const { saved } = this.drive.state();
    return saved ? this.words('drive.save.last', this.when(saved)) : this.words('drive.save.never');
  });
  readonly choices = computed(() => {
    const step = this.step();
    const here = this.drive.state().device;
    return (step.is === 'choosing' ? step.backups : []).map(({ id, created, holds, system, device }) => ({
      id,
      title: this.when(created),
      about: [
        this.list({ notes: holds.notes, papers: holds.papers, pictures: holds.pictures, plans: holds.plans }) ||
          this.words('backup.notes', 0),
        ...(system ? [system] : []),
        ...(device === here ? [this.words('drive.here')] : []),
      ].join(' · '),
    }));
  });

  /** How the sync with Google Drive goes, in words. */
  readonly syncText = computed(() => {
    const at = this.sync.syncedAt();
    return this.sync.syncing()
      ? this.words('sync.running')
      : at
        ? this.words('sync.last', this.when(at))
        : this.words('sync.never');
  });
  /** Why it does not go through, and what to do. That many notes are gone is a question of its own. */
  readonly syncProblem = computed(() => {
    const problem = this.sync.problem();
    return problem && problem !== 'many'
      ? {
          variant: ['full', 'gone', 'unsupported', 'other'].includes(problem) ? 'error' : 'warning',
          heading: this.words(problem === 'newer' ? 'sync.newer' : 'sync.failed'),
          text: this.words(`sync.failed.${problem === 'gone' ? 'other' : problem}` as const),
          refused: problem === 'refused',
        }
      : null;
  });

  /** The step that waits for access to Google Drive: closing Settings leaves it. */
  private waiting: Step | null = null;

  constructor() {
    effect((onCleanup) => {
      if (this.open()) {
        untracked(() => this.drive.refresh());
        this.sync.refresh();
        // A sync that began long ago stops being shown as running.
        const timer = setInterval(() => this.sync.refresh(), 30_000);
        onCleanup(() => clearInterval(timer));
      } else {
        untracked(() => (!this.busy() || this.step() === this.waiting) && this.step.set({ is: 'idle' }));
      }
    });
  }

  async save(): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.step.set({ is: 'saving' });
    try {
      const made = await this.backup.backUp();
      download(made.file, `noteme-backup-${localDay(new Date())}.jsonl.gz`);
      this.say(this.savedMessage(made));
    } catch (error) {
      console.error(error);
      this.say({ variant: 'error', text: this.words('backup.save.failed') });
    }
    this.showAnswer();
  }

  async connectDrive(): Promise<void> {
    if (this.busy()) {
      return;
    }
    if (await this.isConnected('connecting')) {
      this.step.set({ is: 'idle' });
      // Connect gave its place to what can be done now.
      this.focusAnswer();
    }
  }

  /**
   * Whether Google lets Noteme in, on the way to `next`. When it has to ask the user, the answer may never come: that
   * wait can be left (`cancel`), and an answer that comes after changes nothing on screen.
   */
  private async isConnected(next: 'connecting' | 'saving to Drive' | 'looking in Drive'): Promise<boolean> {
    const wait = (step: Step) => this.step.set((this.waiting = step));
    const isWaiting = () => this.step() === this.waiting;
    wait({ is: next });
    try {
      await this.drive.connect(() => {
        if (!isWaiting()) {
          throw new DriveError('refused', 'left');
        }
        wait({ is: 'asked' });
      });
      return isWaiting();
    } catch (error) {
      if (isWaiting()) {
        this.sayDrive(error);
        this.focusAnswer();
      }
      return false;
    }
  }

  async disconnectDrive(): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.step.set({ is: 'disconnecting' });
    try {
      await this.drive.disconnect();
      this.say({ variant: 'success', text: this.words('drive.disconnected') });
    } catch (error) {
      this.sayDrive(error);
    }
    this.focusAnswer();
  }

  async toggleSync(event: Event): Promise<void> {
    const control = event.target as Switch;
    try {
      await this.sync.turn(control.checked);
    } catch (error) {
      console.error(error);
      control.checked = !!this.sync.on();
    }
  }

  /** The button pressed goes with what it answers: the focus moves to how the sync goes. */
  syncNow(answer?: 'delete' | 'keep'): void {
    this.syncState()?.nativeElement.focus();
    this.sync.ask(answer);
  }

  /** Google wants the user to say yes again, which only a click may ask. */
  async connectAgain(): Promise<void> {
    if (!this.busy() && (await this.isConnected('connecting'))) {
      this.step.set({ is: 'idle' });
      this.syncNow();
    }
  }

  async saveToDrive(): Promise<void> {
    if (this.busy() || !(await this.isConnected('saving to Drive'))) {
      return;
    }
    this.step.set({ is: 'saving to Drive' });
    try {
      const made = await this.drive.save(() => this.backup.backUp());
      const said = this.savedMessage(made, 'drive');
      this.say(made.keptBefore ? { variant: 'warning', text: `${said.text} ${this.words('drive.saved.kept')}` } : said);
    } catch (error) {
      this.sayDrive(error);
    }
    this.showAnswer();
  }

  /** The one backup there is, or the choice between those of several computers. */
  async lookInDrive(): Promise<void> {
    if (this.busy() || !(await this.isConnected('looking in Drive'))) {
      return;
    }
    this.step.set({ is: 'looking in Drive' });
    try {
      const backups = await this.drive.backups();
      if (backups.length > 1) {
        this.step.set({ is: 'choosing', backups });
      } else if (backups.length === 1) {
        await this.openBackup(await this.drive.read(backups[0].id));
      } else {
        this.say({ variant: 'warning', text: this.words('drive.none') });
      }
    } catch (error) {
      this.sayDrive(error);
    }
    this.focusAnswer();
  }

  async pickFromDrive(id: string): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.step.set({ is: 'looking in Drive' });
    this.focusAnswer();
    try {
      await this.openBackup(await this.drive.read(id));
    } catch (error) {
      this.sayDrive(error);
    }
    this.focusAnswer();
  }

  private sayDrive(error: unknown): void {
    const reason = error instanceof DriveError ? error.reason : 'other';
    if (reason === 'other') {
      console.error(error);
    }
    this.say({
      variant: reason === 'refused' ? 'warning' : 'error',
      heading: this.words('drive.failed'),
      text: this.words(`drive.failed.${reason}` as const),
    });
  }

  /**
   * The browser's own file dialog, asked by a c2-button. c2-upload would do it too, but its queue of files is not needed
   * here and its part of the theme is 9 kB, which every new tab would load.
   */
  chooseFile(): void {
    // c2n-ignore: never drawn, it only opens the dialog.
    const input = document.createElement('input');
    input.type = 'file';
    input.addEventListener('change', () => void this.read(input.files?.[0]));
    input.click();
  }

  private async read(file: File | undefined): Promise<void> {
    if (!file || this.busy()) {
      return;
    }
    await this.openBackup(file);
    this.focusAnswer();
  }

  /** Read a backup, wherever it comes from, and say what restoring it would do. */
  private async openBackup(file: Blob): Promise<void> {
    this.step.set({ is: 'reading' });
    try {
      const read = await readBackup(file);
      this.step.set({
        is: 'picked',
        file: read,
        ...(await this.backup.preview(read)),
        keepOlder: false,
        restoring: false,
      });
    } catch (error) {
      const reason = error instanceof BackupRefusedError ? error.reason : 'other';
      if (reason === 'other') {
        console.error(error);
      }
      this.say({
        variant: 'error',
        heading: this.words('backup.refused'),
        text: this.words(`backup.refused.${reason}` as const),
      });
    }
  }

  /** Whether the older versions the file has of the notes here go to the Archive. */
  keepOlder(event: Event): void {
    const step = this.step();
    if (step.is === 'picked' && !step.restoring) {
      this.step.set({ ...step, keepOlder: (event.target as Switch).checked });
    }
  }

  cancel(): void {
    this.step.set({ is: 'idle' });
    this.focusAnswer();
  }

  async restore(): Promise<void> {
    const step = this.step();
    if (step.is !== 'picked' || step.restoring) {
      return;
    }
    this.step.set({ ...step, restoring: true });
    try {
      this.say(this.restoredMessage(await this.backup.restore(step.file, step.keepOlder)));
    } catch (error) {
      console.error(error);
      this.say({ variant: 'error', heading: this.words('backup.unsaved'), text: this.words('backup.unsaved.again') });
    }
    this.focusAnswer();
  }

  private say(say: Said): void {
    this.step.set({ is: 'said', say });
  }

  /** At the end of the sheet, the answer may be under its edge. The focus stays on Save. */
  private showAnswer(): void {
    this.onceDrawn((answer) => answer.scrollIntoView({ block: 'nearest' }));
  }

  private focusAnswer(): void {
    this.onceDrawn((answer) => answer.focus());
  }

  private onceDrawn(act: (answer: HTMLElement) => void): void {
    afterNextRender(() => this.open() && act(this.answer().nativeElement), { injector: this.injector });
  }

  /** What a file holds and restoring it would do, in the user's words. */
  private describe(file: BackupFile, plan: RestorePlan) {
    const words = this.words;
    const older = file.notes.filter(({ card }) => !isShown(card)).length;
    const holds = this.list({
      ...countNotes(file.notes.map(({ card }) => card)),
      pictures: file.images.size,
      plans: file.plans.length,
      workspaces: countWorkspaces(file.workspaces),
    });
    const back = [...plan.add.filter(({ kind }) => kind === 'missing'), ...plan.relist].map(({ card }) => card);
    const added = this.list({
      ...countNotes(back),
      pictures: plan.images.length,
      plans: plan.plans.length,
      workspaces: plan.workspaces.length - plan.workspacesChanged,
    });
    const olderBack = back.filter((card) => !isShown(card)).length;
    const both =
      plan.add.filter(({ kind }) => kind !== 'missing').length + plan.update.filter(({ kept }) => kept).length;
    const relisted = new Set(plan.relist.map(({ card }) => card.id));
    const updated = plan.update.filter(({ card, kept }) => !kept && !relisted.has(card.id)).length;
    const nothing = changesNothing(plan);
    const allHere = nothing && plan.newer === 0;
    const line = (count: number, key: 'older' | 'workspaces' | 'update' | 'archive' | 'keep' | 'same') =>
      count > 0 ? [words(`backup.will.${key}` as const, count)] : [];
    return {
      title: words('backup.file', this.when(file.created)),
      holds: [
        holds ? words('backup.file.holds', holds) : words('backup.file.empty'),
        ...(older > 0 ? [words('backup.file.older', older)] : []),
      ],
      warnings: [
        ...(file.cut ? [words('backup.file.cut')] : []),
        ...(file.damaged > 0 ? [words('backup.file.damaged', file.damaged)] : []),
      ],
      changes: [
        ...(allHere && (holds || older) ? [words('backup.will.nothing')] : []),
        ...(added ? [words('backup.will.add', added)] : []),
        ...line(olderBack, 'older'),
        ...line(plan.workspacesChanged, 'workspaces'),
        ...line(updated, 'update'),
        ...line(both, 'archive'),
        ...line(plan.newer, 'keep'),
        ...(allHere ? [] : line(plan.same, 'same')),
        ...(plan.settings ? [words('backup.will.settings')] : []),
      ],
      nothing,
    };
  }

  private savedMessage({ notes, images, missingImages }: MadeBackup, where: 'backup' | 'drive' = 'backup'): Said {
    const what = this.list({ ...countNotes(notes), pictures: images });
    const text = what ? this.words(`${where}.saved`, what) : this.words(`${where}.saved.empty`);
    return missingImages > 0
      ? { variant: 'warning', text: `${text} ${this.words('backup.saved.missing', missingImages)}` }
      : { variant: 'success', text };
  }

  private restoredMessage(result: RestoreResult): Said {
    const words = this.words;
    const back = this.list({
      // One put back on the board, then given newer words, is one note.
      ...countNotes([...new Map([...result.added, ...result.updated].map((card) => [card.id, card])).values()]),
      pictures: result.images,
      plans: result.plans,
    });
    const text = [
      back ? words('backup.restored', back) : '',
      result.archived > 0 ? words('backup.restored.archived', result.archived) : '',
    ];
    const failed = this.list({
      notes: result.failedNotes,
      pictures: result.failedImages,
      others: result.failedOthers,
    });
    if (failed) {
      return {
        variant: 'error',
        heading: words('backup.unsaved'),
        text: [
          words('backup.unsaved.what', failed),
          result.full ? words('backup.unsaved.full') : '',
          ...text,
          words('backup.unsaved.again'),
        ]
          .filter(Boolean)
          .join(' '),
      };
    }
    return { variant: 'success', text: text.filter(Boolean).join(' ') || words('backup.restored.done') };
  }

  private when(date: string): string {
    return new Date(date).toLocaleString(this.i18n.locale(), { dateStyle: 'long', timeStyle: 'short' });
  }

  /** "12 notes, 3 papers and 4 pictures", without what there is none of. */
  private list(counts: Counts): string {
    const parts = Object.entries(counts)
      .filter(([, count]) => !!count)
      .map(([what, count]) => this.words(`backup.${what}` as `backup.${keyof Counts}`, count!));
    return new Intl.ListFormat(this.i18n.locale(), { type: 'conjunction' }).format(parts);
  }
}

/** The one there always is does not count. */
const countWorkspaces = (workspaces: { id: string }[]) =>
  workspaces.filter(({ id }) => id !== DEFAULT_WORKSPACE_ID).length;

/** `2026-01-31`, by the clock of this computer. */
function localDay(date: Date): string {
  const two = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** Hand a file to the browser to be saved with its downloads. */
function download(file: Blob, name: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), DOWNLOAD_TIME);
}
