import '@c2n/components/button';
import '@c2n/components/modal';
import '@c2n/components/tour';
import '@c2n/components/tour/tour-step';

import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  CUSTOM_ELEMENTS_SCHEMA,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import type { Tour } from '@c2n/components/tour';
import { I18n } from '../i18n/i18n.service';
import { byVersion, type NewsId } from './news';
import { NEWS_TEXTS } from './news-texts';
import { type NewsTour, TOURS } from './tours';
import { WhatsNew } from './whats-new';

/** How long the view of a tour has to be on screen, in ms. Past it, the tour starts without its control. */
const VIEW_TIMEOUT = 5_000;

/**
 * What's new: the features of the last update in a dialog, and the tour each one's "Show me" starts, on the view that
 * has the control. In the app rather than on a view, for the tour goes from one to another.
 */
@Component({
  selector: 'ntm-whats-new-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  templateUrl: './whats-new-panel.html',
  styleUrl: './whats-new-panel.scss',
  host: { '(window:resize)': 'onResize()' },
})
export class WhatsNewPanel {
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly i18n = inject(I18n);
  readonly whatsNew = inject(WhatsNew);
  readonly t = this.i18n.t;

  readonly groups = computed(() => {
    const language = this.i18n.language();
    const news = this.whatsNew.news().map((entry) => {
      const { title, text } = NEWS_TEXTS[entry.id][language];
      return { ...entry, title, text, tour: !!TOURS[entry.id] };
    });
    return byVersion(news);
  });

  /** The feature "Show me" was pressed for, until the panel has closed. */
  private asked: NewsId | null = null;
  /** The feature whose tour is on, waits for its view, or was the last on: its words stay while the tour fades out. */
  private readonly touring = signal<NewsId | null>(null);
  /** Whether a tour is on. */
  private on = false;
  /** The control each step points at, found once the view is there; none until then. */
  private readonly targets = signal<readonly string[]>([]);
  readonly steps = computed(() => {
    const id = this.touring();
    const texts = id ? NEWS_TEXTS[id][this.i18n.language()].steps : [];
    return this.targets().map((target, index) => ({ target, heading: texts[index][0], text: texts[index][1] }));
  });
  private readonly tour = viewChild.required<ElementRef<Tour>>('tour');
  /** Bumped by each tour asked for and each one left, so one still waiting for its view does not start. */
  private run = 0;
  /** What is behind the panel: the view, and the sheet over it. */
  private behind = placeOf(this.router);
  /** The address the tour started at. */
  private url = '';

  constructor() {
    this.router.events.pipe(takeUntilDestroyed()).subscribe((event) => {
      if (!(event instanceof NavigationEnd)) {
        return;
      }
      // Gone back from under the panel: what is there now has the keyboard. Another tab's workspace is no other place.
      const behind = placeOf(this.router);
      if (behind !== this.behind) {
        this.behind = behind;
        this.whatsNew.closePanel();
      }
      // Gone to another view, or a sheet opened over this one: what the tour points at is out of sight.
      if (this.on && this.router.url !== this.url) {
        this.tour().nativeElement.open = false;
      }
    });
    inject(DestroyRef).onDestroy(() => this.run++);
  }

  /** The panel closes first: the tour starts once it has (onClosed), or it would be under it. */
  showMe(id: NewsId): void {
    this.asked = id;
    this.whatsNew.closePanel();
  }

  onClosed(): void {
    this.whatsNew.closePanel();
    const id = this.asked;
    const tour = id && TOURS[id];
    this.asked = null;
    if (tour) {
      void this.start(id, tour);
    }
  }

  onTourKey(event: KeyboardEvent): void {
    if (event.key !== 'Escape') {
      event.stopPropagation();
    }
  }

  onTourEnd(): void {
    this.run++;
    this.on = false;
  }

  /** The header folds to the window's width: the control may be another one now. */
  async onResize(): Promise<void> {
    const id = this.touring();
    const tour = id && TOURS[id];
    if (!tour || !this.on) {
      return;
    }
    const run = this.run;
    await frame();
    await frame();
    if (run === this.run) {
      this.targets.set(targetsOf(tour));
      afterNextRender(() => this.tour().nativeElement.requestUpdate(), { injector: this.injector });
    }
  }

  private async start(id: NewsId, tour: NewsTour): Promise<void> {
    const run = ++this.run;
    this.targets.set([]);
    this.touring.set(id);
    // Settings, from where the panel may have been opened, close: nothing behind a dialog can be shown.
    await (this.onView(tour)
      ? this.router.navigate([], { queryParams: { settings: null }, queryParamsHandling: 'merge' })
      : this.router.navigate([tour.view]));
    const until = performance.now() + VIEW_TIMEOUT;
    while (!(tour.steps.some((step) => step.some(onScreen)) && !dialogOpen()) && performance.now() < until) {
      await frame();
      if (run !== this.run) {
        return;
      }
    }
    // The header folds in the frames after it is drawn, which changes which control is there.
    await frame();
    await frame();
    if (run !== this.run) {
      return;
    }
    if (!this.onView(tour)) {
      this.onTourEnd();
      return;
    }
    const targets = targetsOf(tour);
    // The tour gives the focus back to what had it. That went with the view left: the control shown takes it then.
    if (document.activeElement === document.body) {
      document.querySelector<HTMLElement>(targets[0])?.focus();
    }
    this.url = this.router.url;
    this.targets.set(targets);
    this.on = true;
    afterNextRender(() => this.tour().nativeElement.start(), { injector: this.injector });
  }

  private onView({ view }: NewsTour): boolean {
    return this.router.url.split('?')[0] === view;
  }
}

function placeOf(router: Router): string {
  const { settings, view } = router.parseUrl(router.url).queryParams as Record<string, string | undefined>;
  return [router.url.split('?')[0], view, settings].join(' ');
}

/** For each step, the first of its controls on screen, or its first: the tour then shows the step on its own. */
function targetsOf(tour: NewsTour): string[] {
  return tour.steps.map((step) => step.find(onScreen) ?? step[0]);
}

function onScreen(selector: string): boolean {
  return !!document.querySelector(selector)?.checkVisibility({ visibilityProperty: true });
}

/** A sheet or a dialog still open keeps the page behind it out of reach, the tour included. */
function dialogOpen(): boolean {
  return !!document.querySelector('c2-sheet[open], c2-modal[open]');
}

function frame(): Promise<unknown> {
  // A tab left in the background draws no frame: the tour waits for it.
  return new Promise((resolve) => requestAnimationFrame(resolve));
}
