// The c2 elements of the plan, loaded with its route.
import '@c2n/components/week-planner';
import '@c2n/components/month-planner';
import '@c2n/components/modal';
import '@c2n/components/sheet';
import '@c2n/components/text-field';
import '@c2n/components/time-input';
import '@c2n/components/button-group';
import '@c2n/components/select';
import '@c2n/components/date-input';
import '@c2n/components/menu';
import '@c2n/components/list-item';
import '@c2n/feather-icons/icons/arrow-left.js';
import '@c2n/feather-icons/icons/calendar.js';
import '@c2n/feather-icons/icons/trash-2.js';

import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  CUSTOM_ELEMENTS_SCHEMA,
  ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type {
  MonthPlannerDayClickDetail,
  MonthPlannerEventChangeDetail,
  MonthPlannerEventClickDetail,
  MonthPlannerMonthChangeDetail,
  MonthPlannerRangeSelectDetail,
} from '@c2n/components/month-planner';
import type { TextField } from '@c2n/components/text-field';
import type { TimeInput } from '@c2n/components/time-input';
import type { Select } from '@c2n/components/select';
import type { DateInput } from '@c2n/components/date-input';
import type { ButtonGroup } from '@c2n/components/button-group';
import type { MenuSelectEventDetail } from '@c2n/components/menu';
import type {
  WeekPlannerEventChangeDetail,
  WeekPlannerEventClickDetail,
  WeekPlannerSlotClickDetail,
  WeekPlannerWeekChangeDetail,
} from '@c2n/components/week-planner';

import { I18n } from '../i18n/i18n.service';
import { SettingsService } from '../settings/settings.service';
import { DeviceSettingsService } from '../services/device-settings.service';
import { REMINDER_LEADS } from '../services/device-settings';
import {
  addDays,
  allDayInWeek,
  expandPlans,
  fromIsoDay,
  isoDay,
  isTimed,
  isValidDay,
  moveInMonth,
  moveInWeek,
  PLAN_COLORS,
  parseQuickAdd,
  PlanItem,
  PlanOccurrence,
  plansOn,
  planTimes,
  toMonthEvents,
  toWeekEvents,
  weekStartOf,
} from './plan';
import { PlanService } from './plan.service';

type PlanView = 'week' | 'month';

/** A plan being written or changed in the dialog. */
interface Draft extends Omit<PlanOccurrence, 'id'> {
  id?: string;
}

/**
 * Plan: the week (an hour grid) or the month, both editable in place. Click an empty hour or a day to add, drag to
 * move or to change how long something lasts. The view and the day shown are in the URL, so a reload stays put.
 */
@Component({
  selector: 'ntm-plan-view',
  changeDetection: ChangeDetectionStrategy.OnPush,
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  imports: [RouterLink],
  templateUrl: './plan-view.html',
  styleUrl: './plan-view.scss',
})
export class PlanViewComponent {
  private readonly plans = inject(PlanService);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly settings = inject(SettingsService).settings;
  private readonly device = inject(DeviceSettingsService);
  readonly i18n = inject(I18n);
  readonly t = this.i18n.t;
  private readonly titleField = viewChild<ElementRef<TextField>>('titleField');
  private readonly dayField = viewChild<ElementRef<TextField>>('dayField');

  private readonly params = toSignal(inject(ActivatedRoute).queryParamMap, { requireSync: true });
  readonly view = computed<PlanView>(() => (this.params().get('view') === 'month' ? 'month' : 'week'));
  readonly date = computed(() => {
    const day = this.params().get('date') ?? '';
    return isValidDay(day) ? day : isoDay(new Date());
  });
  readonly month = computed(() => this.date().slice(0, 7));
  readonly weekStart = computed(() => this.settings().weekStart);
  readonly reminderLeads = REMINDER_LEADS;
  readonly planColors = PLAN_COLORS;
  readonly weekdays = computed(() => {
    const first = this.weekStart() === 'monday' ? 1 : 0;
    return Array.from({ length: 7 }, (_, index) => {
      const day = (first + index) % 7;
      const date = new Date(2024, 0, 7 + day);
      return {
        value: String(day),
        short: date.toLocaleDateString(this.i18n.locale(), { weekday: 'short' }),
        long: date.toLocaleDateString(this.i18n.locale(), { weekday: 'long' }),
      };
    });
  });
  readonly remindersSupported = this.device.supported;
  readonly remindersOn = this.device.reminders;
  readonly defaultReminderLead = this.device.reminderLead;

  readonly items = this.plans.items;
  private readonly weekItems = computed(() => {
    const first = weekStartOf(this.date(), this.weekStart());
    return expandPlans(this.items(), first, addDays(first, 6));
  });
  readonly weekEvents = computed(() => toWeekEvents(this.weekItems()));
  readonly monthEvents = computed(() => {
    const first = weekStartOf(`${this.month()}-01`, this.weekStart());
    return toMonthEvents(expandPlans(this.items(), first, addDays(first, 41)));
  });
  readonly allDay = computed(() => allDayInWeek(this.weekItems(), weekStartOf(this.date(), this.weekStart())));

  /** The plan open in the dialog. */
  readonly draft = signal<Draft | null>(null);
  /** The day open in the side panel (month view). */
  readonly day = signal<string | null>(null);
  readonly dayItems = computed(() => {
    const day = this.day();
    return day ? plansOn(expandPlans(this.items(), day, day), day) : [];
  });

  readonly formatDay = (day: string, long = true) =>
    fromIsoDay(day).toLocaleDateString(
      this.i18n.locale(),
      long ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'short', day: 'numeric' },
    );

  readonly dateRange = (draft: Draft) =>
    draft.endDate ? `${this.formatDay(draft.date)} – ${this.formatDay(draft.endDate)}` : this.formatDay(draft.date);

  show(view: PlanView, date = this.date()): void {
    this.router.navigate([], { queryParams: { view, date }, replaceUrl: true });
  }

  onViewChange(event: Event): void {
    const value = (event as CustomEvent<{ value: string }>).detail.value;
    if (value === 'week' || value === 'month') {
      this.show(value);
    }
  }

  // --- Week ---

  onWeekChange(event: Event): void {
    this.show('week', (event as CustomEvent<WeekPlannerWeekChangeDetail>).detail.start);
  }

  onSlotClick(event: Event): void {
    const { date, start, end } = (event as CustomEvent<WeekPlannerSlotClickDetail>).detail;
    this.edit({ title: '', date: date ?? this.date(), start, end });
  }

  onWeekEventChange(event: Event): void {
    const { event: moved, changes } = (event as CustomEvent<WeekPlannerEventChangeDetail>).detail;
    const item = this.plans.find(moved.id);
    if (item) {
      const changed = moveInWeek(item, { date: changes.date, start: changes.start, end: changes.end });
      if (item.seriesId) this.plans.replaceOccurrence(item, changed);
      else this.plans.update(changed);
    }
  }

  onWeekEventClick(event: Event): void {
    this.open(this.plans.find((event as CustomEvent<WeekPlannerEventClickDetail>).detail.event.id));
  }

  // --- Month ---

  onMonthChange(event: Event): void {
    this.show('month', `${(event as CustomEvent<MonthPlannerMonthChangeDetail>).detail.month}-01`);
  }

  onDayClick(event: Event): void {
    this.day.set((event as CustomEvent<MonthPlannerDayClickDetail>).detail.date);
    afterNextRender(() => void this.focus(this.dayField()), { injector: this.injector });
  }

  onRangeSelect(event: Event): void {
    const { start, end } = (event as CustomEvent<MonthPlannerRangeSelectDetail>).detail;
    this.edit({ title: '', date: start, endDate: end > start ? end : undefined });
  }

  onMonthEventChange(event: Event): void {
    const { event: moved, changes } = (event as CustomEvent<MonthPlannerEventChangeDetail>).detail;
    const item = this.plans.find(moved.id);
    if (item) {
      const changed = moveInMonth(item, changes);
      if (item.seriesId) this.plans.replaceOccurrence(item, changed);
      else this.plans.update(changed);
    }
  }

  onMonthEventClick(event: Event): void {
    this.open(this.plans.find((event as CustomEvent<MonthPlannerEventClickDetail>).detail.event.id));
  }

  /** "Add to this day": a title, and a time if one is typed with it. */
  addToDay(event: KeyboardEvent): void {
    const field = event.target as TextField;
    const day = this.day();
    if (event.key !== 'Enter' || !day || !field.value.trim()) {
      return;
    }
    const { title, start, end } = parseQuickAdd(field.value);
    this.plans.add({ title: title || field.value.trim(), date: day, ...(start && end ? { start, end } : {}) });
    field.value = '';
  }

  // --- The dialog ---

  open(item: PlanOccurrence | undefined): void {
    if (item) {
      this.edit({ ...item });
    }
  }

  edit(draft: Draft): void {
    this.draft.set(draft);
    afterNextRender(() => void this.focus(this.titleField()), { injector: this.injector });
  }

  onTitleInput(event: Event): void {
    const title = (event.target as TextField).value;
    this.draft.update((draft) => draft && { ...draft, title });
  }

  onTitleKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      this.save();
    }
  }

  onTimeChange(which: 'start' | 'end', event: Event): void {
    const value = (event.target as TimeInput).value;
    this.draft.update((draft) => draft && { ...draft, [which]: value });
  }

  onRepeatChange(event: Event): void {
    const frequency = (event.target as Select).value[0];
    this.draft.update((draft) => {
      if (!draft) return null;
      if (frequency !== 'daily' && frequency !== 'weekly' && frequency !== 'monthly') {
        return { ...draft, repeat: undefined };
      }
      return {
        ...draft,
        repeat: {
          frequency,
          ...(frequency === 'weekly'
            ? {
                weekdays:
                  draft.repeat?.frequency === 'weekly' && draft.repeat.weekdays?.length
                    ? draft.repeat.weekdays
                    : [fromIsoDay(draft.date).getDay()],
              }
            : {}),
          ...(draft.repeat?.until ? { until: draft.repeat.until } : {}),
          ...(draft.repeat?.frequency === frequency && draft.repeat.skipped ? { skipped: draft.repeat.skipped } : {}),
        },
      };
    });
  }

  weekdaysFor(draft: Draft): number[] {
    return draft.repeat?.weekdays?.length ? draft.repeat.weekdays : [fromIsoDay(draft.date).getDay()];
  }

  onWeekdaysChange(event: Event): void {
    const group = event.target as ButtonGroup;
    const weekdays = group.value.split(',').filter(Boolean).map(Number);
    if (!weekdays.length) {
      const draft = this.draft();
      if (draft) group.value = this.weekdaysFor(draft).join(',');
      return;
    }
    this.draft.update((draft) =>
      draft?.repeat?.frequency === 'weekly'
        ? { ...draft, repeat: { ...draft.repeat, weekdays: weekdays.sort() } }
        : draft,
    );
  }

  onRepeatUntil(event: Event): void {
    const input = event.target as DateInput;
    const until = input.value;
    this.draft.update((draft) => {
      if (!draft?.repeat) return draft;
      if (!until) return { ...draft, repeat: { ...draft.repeat, until: undefined } };
      if (!isValidDay(until) || until < draft.date) {
        input.value = draft.repeat.until ?? '';
        return draft;
      }
      return { ...draft, repeat: { ...draft.repeat, until } };
    });
  }

  onAlertChange(event: Event): void {
    const chosen = (event.target as Select).value[0];
    const alertMinutes = chosen === 'default' ? undefined : chosen === 'none' ? null : Number(chosen);
    this.draft.update((draft) => draft && { ...draft, alertMinutes });
    if (alertMinutes !== null && this.device.supported && !this.device.reminders()) {
      void this.device.setReminders(true);
    }
  }

  onColorChange(event: Event): void {
    const color = (event.target as Select).value[0];
    this.draft.update((draft) => draft && { ...draft, color: PLAN_COLORS.find((option) => option.id === color)?.id });
  }

  async enableAlerts(): Promise<void> {
    if (this.device.supported) await this.device.setReminders(true);
  }

  editSeries(): void {
    const series = this.plans.find(this.draft()?.seriesId);
    if (series) this.edit({ ...series });
  }

  save(): void {
    const draft = this.draft();
    if (!draft || !draft.title.trim()) {
      return;
    }
    const item: Omit<PlanItem, 'id'> = {
      title: draft.title.trim(),
      date: draft.date,
      ...(draft.endDate ? { endDate: draft.endDate } : {}),
      ...planTimes(draft.start, draft.end),
      ...(draft.repeat && !draft.seriesId ? { repeat: draft.repeat } : {}),
      ...(draft.alertMinutes !== undefined ? { alertMinutes: draft.alertMinutes } : {}),
      ...(draft.color ? { color: draft.color } : {}),
    };
    if (draft.seriesId && draft.occurrenceDate) {
      const original = this.plans.find(draft.id);
      const fields = ['title', 'date', 'endDate', 'start', 'end', 'alertMinutes', 'color'] as const;
      const changed = !original || fields.some((key) => original[key] !== item[key]);
      if (changed) {
        if (draft.virtual) this.plans.replaceOccurrence(draft as PlanOccurrence, item);
        else
          this.plans.update({ ...item, id: draft.id!, seriesId: draft.seriesId, occurrenceDate: draft.occurrenceDate });
      }
    } else if (draft.id) {
      this.plans.update({ ...item, id: draft.id });
    } else {
      this.plans.add(item);
    }
    this.draft.set(null);
  }

  remove(scope: 'occurrence' | 'series' = 'occurrence'): void {
    const draft = this.draft();
    if (draft?.id) {
      if (scope === 'series' || draft.repeat) this.plans.removeSeries(draft.seriesId ?? draft.id);
      else if (draft.seriesId) this.plans.removeOccurrence(draft as PlanOccurrence);
      else this.plans.remove(draft.id);
    }
    this.draft.set(null);
  }

  onDeleteSelect(event: Event): void {
    const value = (event as CustomEvent<MenuSelectEventDetail>).detail.value;
    if (value === 'occurrence' || value === 'series') this.remove(value);
  }

  readonly timed = (item: PlanItem) => isTimed(item);

  private async focus(field: ElementRef<TextField> | undefined): Promise<void> {
    const element = field?.nativeElement;
    if (!element) {
      return;
    }
    await customElements.whenDefined('c2-text-field');
    await element.updateComplete;
    element.focus();
  }
}
