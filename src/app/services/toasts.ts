import { computed, Injectable, signal } from '@angular/core';
import { cutShort, uuid } from './utils';

/** What a message says happened: each kind has its icon (message-icon.ts) and its colour (`--ntm-toast-*`, styles.scss). */
export type ToastKind = 'deleted' | 'pinned' | 'done' | 'failed';

export interface Message {
  kind: ToastKind;
  message: string;
  /** What it is about, such as a note's id: of several messages about the same thing, the bell lists the last. */
  id?: string;
}

/** Takes back what a message told, and returns the message that says so. */
export type Undo = () => Message;

/** A message as the bell lists it, with its Undo if it has one. */
export interface RecentMessage extends Message {
  id: string;
  at: number;
  undo?: Undo;
}

/** The most characters of a note's title a message quotes: it then takes one line, or two in a small window. */
const TITLE_LENGTH = 40;

/** How long a message is on screen, in ms: a failure has more to read. */
const SHOWN = 4_000;
const SHOWN_FAILED = 6_000;

/** How long the bell lists it, in ms, which is how long it can be undone. */
const LISTED = 60_000;

/**
 * Noteme's one place for messages. Each is on screen for a moment, one at a time and with nothing to click
 * (notifications/toast.ts), and listed for a minute under the bell of the board's header, with its Undo
 * (notifications/bell.ts).
 */
@Injectable({ providedIn: 'root' })
export class Toasts {
  private readonly now = signal<Message | null>(null);
  private timer?: ReturnType<typeof setTimeout>;
  private readonly listed = signal<readonly RecentMessage[]>([]);
  private readonly open = signal(false);
  /** When the bell's list was last opened or closed: what came before has been seen. */
  private readonly seenAt = signal(0);

  /** The message of the moment. It takes the place of the one before. */
  readonly current = this.now.asReadonly();
  /** The messages of the last minute, the newest first. */
  readonly recent = this.listed.asReadonly();
  /** Whether the bell's list is open: it has the message of the moment too, which is then not drawn a second time. */
  readonly listOpen = this.open.asReadonly();
  /** Whether a message came since the list was last looked at. */
  readonly unseen = computed(() => !this.open() && this.listed().some(({ at }) => at > this.seenAt()));

  /** A note's title (its first line) as a message quotes it, cut short to keep the message to a line or two. */
  title(label: string): string {
    return cutShort(label, TITLE_LENGTH);
  }

  /** Shows a message, and lists it under the bell with its Undo. */
  show(message: Message, undo?: Undo): void {
    const entry = this.entry(message, message.id ?? uuid(), undo);
    this.listed.update((listed) => [entry, ...listed.filter(({ id }) => id !== entry.id)]);
    this.say(entry);
  }

  /** Undoes a listed message, once. The message that says so takes its row, so the others stay where they are. */
  undo(message: RecentMessage): void {
    if (!message.undo || !this.listed().includes(message)) {
      return;
    }
    const entry = this.entry(message.undo(), message.id);
    this.listed.update((listed) => listed.map((other) => (other === message ? entry : other)));
    this.seenAt.set(entry.at);
    this.say(entry);
  }

  /**
   * The bell's list was opened or closed. While it is open nothing leaves it, even after its minute: the rows would
   * move, and bring another Undo under the pointer.
   */
  listToggled(open: boolean): void {
    this.open.set(open);
    this.seenAt.set(Date.now());
    if (open) {
      this.now.set(null);
    }
    this.forgetOld();
  }

  private entry({ kind, message }: Message, id: string, undo?: Undo): RecentMessage {
    setTimeout(() => this.forgetOld(), LISTED + 50);
    return { id, kind, message, at: Date.now(), ...(undo && { undo }) };
  }

  private say(message: Message): void {
    clearTimeout(this.timer);
    this.now.set(message);
    this.timer = setTimeout(() => this.now.set(null), message.kind === 'failed' ? SHOWN_FAILED : SHOWN);
  }

  private forgetOld(): void {
    const since = Date.now() - LISTED;
    if (!this.open() && this.listed().some(({ at }) => at <= since)) {
      this.listed.update((listed) => listed.filter(({ at }) => at > since));
    }
  }
}
