import { computed, Injectable, signal } from '@angular/core';
import { Subject } from 'rxjs';
import { cutShort, uuid } from './utils';

/** What a message says happened: each kind has its icon (message-icon.ts) and its colour (`--ntm-toast-*`, styles.scss). */
export type ToastKind = 'deleted' | 'pinned' | 'done' | 'failed';

export interface Message {
  kind: ToastKind;
  message: string;
  /** What it is about, such as a note's id: of several messages about the same thing, the bell lists the last. */
  id?: string;
}

/**
 * Takes back what a message told, and returns the message that says so: at once, or once it is written. A `failed` one
 * says it could not be, and the Undo is then offered again. It never rejects.
 */
export type Undo = () => Message | Promise<Message>;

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
  /** Since when a sheet has lain over the bell, whose Undo is then out of reach. */
  private coveredSince?: number;

  /** The message of the moment. It takes the place of the one before. */
  readonly current = this.now.asReadonly();
  /** The messages of the last minute, the newest first. */
  readonly recent = this.listed.asReadonly();
  /** Whether the bell's list is open: it has the message of the moment too, which is then not drawn a second time. */
  readonly listOpen = this.open.asReadonly();
  /** Whether a message came since the list was last looked at. */
  readonly unseen = computed(() => !this.open() && this.listed().some(({ at }) => at > this.seenAt()));

  /** The words of every message as it comes, for a screen reader: the same ones again are said again. */
  readonly said = new Subject<string>();

  constructor() {
    globalThis.document?.addEventListener('visibilitychange', () => this.startTime());
  }

  /** A note's title (its first line) as a message quotes it, cut short to keep the message to a line or two. */
  title(label: string): string {
    return cutShort(label, TITLE_LENGTH);
  }

  /** Shows a message, and lists it under the bell with its Undo. */
  show(message: Message, undo?: Undo): void {
    const entry = this.entry(message, message.id ?? uuid(), undo);
    this.listed.update((listed) => [entry, ...listed.filter(({ id }) => id !== entry.id)]);
    this.say(entry, !this.open());
  }

  /** Shows a message that answers a key, such as "Saved": on screen, but in the bell's list only while it is open. */
  confirm(message: Message): void {
    if (this.open()) {
      this.show(message);
    } else {
      this.say(message, true);
    }
  }

  /** Takes a message that is no longer true off the bell's list. */
  withdraw(id: string): void {
    if (this.listed().some((message) => message.id === id)) {
      this.listed.update((listed) => listed.filter((message) => message.id !== id));
    }
  }

  /** Undoes a listed message, once. The message that says so takes its row, so the others stay where they are. */
  undo(message: RecentMessage): void {
    const undo = message.undo;
    if (!undo || !this.listed().includes(message)) {
      return;
    }
    const answer = undo();
    if (!(answer instanceof Promise)) {
      this.undone(message, answer, undo);
      return;
    }
    // Until it answers, the row stays as it is, without its Undo.
    const waiting = this.entry(message, message.id);
    this.replace(message, waiting);
    void answer.then((said) => this.undone(waiting, said, undo));
  }

  private undone(message: RecentMessage, said: Message, undo: Undo): void {
    const failed = said.kind === 'failed';
    const entry = this.entry(said, message.id, failed ? undo : undefined);
    this.replace(message, entry);
    if (!failed) {
      this.seenAt.set(entry.at);
    }
    // An open list shows it, unless there is no other Undo in it: the list then closes at once (bell.ts).
    this.say(entry, !this.open() || !this.listed().some((other) => other.id !== entry.id && other.undo));
  }

  private replace(message: RecentMessage, by: RecentMessage): void {
    // By id: a row waiting for its answer may have been given another time meanwhile (bellCovered).
    this.listed.update((listed) => listed.map((other) => (other.id === message.id ? by : other)));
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

  /**
   * A sheet was opened over the bell, or closed. Nothing leaves the list under it, and the time it was there does not
   * count: a message has what was left of its minute, or all of it if it came meanwhile.
   */
  bellCovered(covered: boolean): void {
    const since = this.coveredSince;
    if (covered) {
      this.coveredSince = since ?? Date.now();
    } else if (since !== undefined) {
      this.coveredSince = undefined;
      const now = Date.now();
      const later = (at: number) => (at < since ? at + now - since : now);
      this.seenAt.update(later);
      this.listed.update((listed) => listed.map((message) => ({ ...message, at: later(message.at) })));
      this.listed().forEach(({ at }) => this.forgetAfter(at));
    }
  }

  private entry({ kind, message }: Message, id: string, undo?: Undo): RecentMessage {
    const at = Date.now();
    this.forgetAfter(at);
    return { id, kind, message, at, ...(undo && { undo }) };
  }

  private say(message: Message, onScreen: boolean): void {
    this.said.next(message.message);
    if (onScreen) {
      this.now.set(message);
      this.startTime();
    }
  }

  /** The time on screen, which only runs while the tab is: a message that came as it was left is there on coming back. */
  private startTime(): void {
    clearTimeout(this.timer);
    const message = this.now();
    if (message && !globalThis.document?.hidden) {
      this.timer = setTimeout(() => this.now.set(null), message.kind === 'failed' ? SHOWN_FAILED : SHOWN);
    }
  }

  private forgetAfter(at: number): void {
    setTimeout(() => this.forgetOld(), at + LISTED + 50 - Date.now());
  }

  private forgetOld(): void {
    const since = Date.now() - LISTED;
    if (!this.open() && this.coveredSince === undefined && this.listed().some(({ at }) => at <= since)) {
      // Still on screen after a while in a hidden tab, a message whose Undo has expired goes with it.
      if (this.listed().some(({ id, at, undo }) => undo && at <= since && id === this.now()?.id)) {
        this.now.set(null);
      }
      this.listed.update((listed) => listed.filter(({ at }) => at > since));
    }
  }
}
