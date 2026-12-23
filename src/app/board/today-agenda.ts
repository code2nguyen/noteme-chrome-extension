import '@c2n/components/button';
import '@c2n/components/button-group';
import '@c2n/components/badge';
import '@c2n/components/link-button';
import '@c2n/components/overlay';
import '@c2n/components/text-field';
import '@c2n/components/timeline';
import '@c2n/feather-icons/icons/plus.js';
import '@c2n/phosphor-icons/icons/calendar-dots.js';

import {
  ChangeDetectionStrategy,
  Component,
  computed,
  CUSTOM_ELEMENTS_SCHEMA,
  DestroyRef,
  ElementRef,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import type { Overlay } from '@c2n/components/overlay';
import type { TextField } from '@c2n/components/text-field';
import { I18n } from '../i18n/i18n.service';
import { expandPlans, fromIsoDay, isoDay, minutesOf, parseQuickAdd, PlanItem, plansOn } from '../plan/plan';
import { PlanService } from '../plan/plan.service';
import { formatTime } from '../settings/settings';
import { SettingsService } from '../settings/settings.service';
import { openPanel } from './open-panel';

export function formatAgendaTime(time: string, day: string, clock: '12h' | '24h', locale: string): string {
  if (time === '24:00') return time;
  const date = fromIsoDay(day);
  const [hours, minutes] = time.split(':').map(Number);
  date.setHours(hours, minutes);
  return formatTime(date, clock, locale);
}

/** A quick view of today's events in the board header. */
@Component({
  selector: 'ntm-today-agenda',
  changeDetection: ChangeDetectionStrategy.OnPush,
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  templateUrl: './today-agenda.html',
  styleUrl: './today-agenda.scss',
  host: { '(document:visibilitychange)': 'onVisibilityChange()' },
})
export class TodayAgenda {
  private readonly plans = inject(PlanService);
  private readonly settings = inject(SettingsService).settings;
  readonly clock = computed(() => this.settings().clock);
  private readonly i18n = inject(I18n);
  readonly t = this.i18n.t;
  readonly now = signal(Date.now());
  readonly today = computed(() => isoDay(new Date(this.now())));
  readonly todayLabel = computed(() =>
    fromIsoDay(this.today()).toLocaleDateString(this.i18n.locale(), {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    }),
  );
  readonly open = signal(false);
  readonly addError = signal(false);
  /** What the panel opens under when the header has folded these buttons into its More menu. */
  readonly anchor = input<HTMLElement>();
  private readonly panel = viewChild.required<ElementRef<Overlay>>('panel');
  private readonly field = viewChild<ElementRef<TextField>>('todayField');
  readonly items = computed(() => plansOn(expandPlans(this.plans.items(), this.today(), this.today()), this.today()));
  private readonly nowMinutes = computed(() => {
    const now = new Date(this.now());
    return now.getHours() * 60 + now.getMinutes();
  });
  private readonly nextStart = computed(
    () =>
      this.items()
        .filter((item) => item.start && minutesOf(item.start) > this.nowMinutes())
        .map((item) => minutesOf(item.start!))[0],
  );
  private clockTimer?: ReturnType<typeof setTimeout>;

  constructor() {
    this.scheduleClock();
    inject(DestroyRef).onDestroy(() => clearTimeout(this.clockTimer));
  }

  private scheduleClock(): void {
    clearTimeout(this.clockTimer);
    const now = Date.now();
    this.clockTimer = setTimeout(
      () => {
        this.now.set(Date.now());
        this.scheduleClock();
      },
      60_000 - (now % 60_000) + 50,
    );
  }

  onVisibilityChange(): void {
    if (document.visibilityState === 'visible') {
      this.now.set(Date.now());
      this.scheduleClock();
    }
  }

  /** Opened from the More menu. */
  show(): void {
    openPanel(this.panel().nativeElement);
  }

  past(item: PlanItem): boolean {
    return !!item.end && minutesOf(item.end) <= this.nowMinutes();
  }

  ongoing(item: PlanItem): boolean {
    return !item.start || (minutesOf(item.start) <= this.nowMinutes() && !this.past(item));
  }

  future(item: PlanItem): boolean {
    return !!item.start && minutesOf(item.start) > this.nowMinutes();
  }

  next(item: PlanItem): boolean {
    return this.future(item) && minutesOf(item.start!) === this.nextStart();
  }

  time(item: PlanItem): string {
    if (!item.start) return this.t('board.today.allDay');
    const formatted = (time: string) => formatAgendaTime(time, item.date, this.clock(), this.i18n.locale());
    return item.end ? `${formatted(item.start)}–${formatted(item.end)}` : formatted(item.start);
  }

  onQuickAddKey(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      event.stopPropagation();
      this.quickAdd();
    }
  }

  quickAdd(): void {
    const field = this.field()?.nativeElement;
    if (!field) return;
    const { title, start, end } = parseQuickAdd(field.value);
    if (!title) {
      this.addError.set(true);
      return;
    }
    this.plans.add({ title, date: this.today(), ...(start && end ? { start, end } : {}) });
    field.value = '';
    this.addError.set(false);
  }
}
