import {
  ChangeDetectionStrategy,
  Component,
  computed,
  CUSTOM_ELEMENTS_SCHEMA,
  DestroyRef,
  ElementRef,
  inject,
  input,
  OnInit,
  output,
  signal,
  viewChild,
} from '@angular/core';
import '@c2n/components/button';
import '@c2n/components/chip';
import '@c2n/components/modal';
import '@c2n/components/progress';
import type { Modal } from '@c2n/components/modal';

import { I18n } from '../i18n/i18n.service';
import { tagTone } from '../tags/tags';
import { AI_LANGUAGES, MIN_SUMMARY_LENGTH, MIN_TAGS_LENGTH, PageAiAction } from './page-ai';
import { PageAi } from './page-ai.service';

/** Chrome loads its model into memory for the first answer after a start, for up to a minute: said after this long. */
const SLOW_DELAY = 6000;

/**
 * - `working`: checking, downloading the model or waiting for its answer
 * - `download`: the model is not on this computer: asks before downloading it
 * - `done`: the answer, to accept or not
 * - `none`, `short`, `language`, `failed`: nothing to show, and why
 */
type State = 'working' | 'download' | 'done' | 'none' | 'short' | 'language' | 'failed';

/**
 * What Chrome's on-device AI makes of a page: its key points, or tags for it. A preview only: the page changes when the
 * person adds it, through `accepted`, and closing it stops the model.
 */
@Component({
  selector: 'ntm-page-ai-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  templateUrl: './page-ai-dialog.html',
  styleUrl: './page-ai-dialog.scss',
})
export class PageAiDialog implements OnInit {
  private readonly ai = inject(PageAi);
  private readonly i18n = inject(I18n);
  private readonly abort = new AbortController();
  private readonly modal = viewChild.required<ElementRef<Modal>>('modal');
  readonly t = this.i18n.t;
  readonly tone = tagTone;

  readonly action = input.required<PageAiAction>();
  /** The page's title and words. */
  readonly text = input.required<string>();
  /** The tags the page has. */
  readonly tags = input<string[]>([]);
  /** The points or the tags to add to the page. */
  readonly accepted = output<string[]>();
  readonly closed = output<void>();

  readonly state = signal<State>('working');
  readonly items = signal<string[]>([]);
  readonly cut = signal(false);
  /** The tags left picked; all of them at first. */
  readonly picked = signal<string[]>([]);
  /** How far the model's download is, in percent, while there is one. */
  readonly downloaded = signal<number | undefined>(undefined);
  /** The answer is taking long. */
  readonly slow = signal(false);
  private accepting = false;
  private slowTimer?: ReturnType<typeof setTimeout>;
  private readonly language = signal('');

  readonly title = computed(() => this.t(this.action() === 'summary' ? 'page.ai.summary' : 'page.ai.tags'));
  readonly languageName = computed(
    () => new Intl.DisplayNames([this.i18n.locale()], { type: 'language' }).of(this.language()) ?? this.language(),
  );
  readonly working = computed(() => {
    if (this.downloaded() !== undefined) {
      return this.t('page.ai.downloading');
    }
    return this.t(this.action() === 'summary' ? 'page.ai.summary.working' : 'page.ai.tags.working');
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(this.slowTimer);
      this.abort.abort();
    });
  }

  ngOnInit(): void {
    void this.start();
  }

  /** Also what Try again does: a model deleted meanwhile is asked about again, never downloaded unasked. */
  async start(): Promise<void> {
    this.state.set('working');
    const text = this.text();
    if (text.length < (this.action() === 'summary' ? MIN_SUMMARY_LENGTH : MIN_TAGS_LENGTH)) {
      this.state.set('short');
      return;
    }
    const language = await this.ai.language(text, this.i18n.language());
    this.language.set(language);
    if (!AI_LANGUAGES.includes(language)) {
      this.state.set('language');
      return;
    }
    const availability = await this.ai.availability(this.action(), language);
    if (this.abort.signal.aborted) {
      return;
    }
    if (availability === 'available') {
      await this.run();
    } else {
      this.state.set(availability !== 'unavailable' ? 'download' : (await this.readsEnglish()) ? 'language' : 'failed');
    }
  }

  /** Whether the model is there and only the page's language is missing: which ones it reads depends on the Chrome. */
  private async readsEnglish(): Promise<boolean> {
    return this.language() !== 'en' && (await this.ai.availability(this.action(), 'en')) !== 'unavailable';
  }

  /** Agreed to the download: the bar shows from the start, before Chrome says how far it is. */
  async download(): Promise<void> {
    this.downloaded.set(0);
    await this.run();
  }

  async run(): Promise<void> {
    const { signal } = this.abort;
    const request = {
      signal,
      onDownload: (loaded: number) => {
        // Said for a model already there too: the bar is only for a download asked for, until it is over.
        if (this.downloaded() !== undefined) {
          this.downloaded.set(loaded < 1 ? Math.floor(loaded * 100) : undefined);
        }
      },
    };
    this.state.set('working');
    this.slow.set(false);
    clearTimeout(this.slowTimer);
    this.slowTimer = setTimeout(() => this.slow.set(true), SLOW_DELAY);
    try {
      const { items, cut } =
        this.action() === 'summary'
          ? await this.ai.summarize(this.text(), this.language(), request)
          : await this.ai.suggestTags(this.text(), this.language(), this.tags(), request);
      if (signal.aborted) {
        return;
      }
      this.items.set(items);
      this.picked.set(items);
      this.cut.set(cut);
      this.state.set(items.length > 0 ? 'done' : 'none');
    } catch {
      // Not logged: an error of the model may quote the page.
      if (!signal.aborted) {
        this.state.set('failed');
      }
    } finally {
      clearTimeout(this.slowTimer);
      this.downloaded.set(undefined);
    }
  }

  toggle(tag: string): void {
    // In the order suggested, whatever the order they are picked in.
    const picked = this.picked();
    this.picked.set(this.items().filter((item) => (item === tag ? !picked.includes(item) : picked.includes(item))));
  }

  /** Closed as Escape does, with its animation; `onClose` follows. */
  close(): void {
    this.modal().nativeElement.close();
  }

  accept(): void {
    this.accepting = true;
    this.close();
  }

  onClose(): void {
    if (this.accepting) {
      this.accepted.emit(this.action() === 'summary' ? this.items() : this.picked());
    } else {
      this.closed.emit();
    }
  }
}
