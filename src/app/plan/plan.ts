/**
 * Plans: what is on which day, optionally at what time. One small list, edited through pure functions (unit-tested)
 * and drawn by c2-week-planner and c2-month-planner.
 */
import type { MonthPlannerEvent } from '@c2n/components/month-planner';
import type { WeekPlannerEvent } from '@c2n/components/week-planner';
import { REMINDER_LEADS } from '../services/device-settings';

export type RepeatFrequency = 'daily' | 'weekly' | 'monthly';

export const PLAN_COLORS = [
  { id: 'blue', value: '#3268b8', label: 'plan.color.blue' },
  { id: 'teal', value: '#187b70', label: 'plan.color.teal' },
  { id: 'coral', value: '#b94f58', label: 'plan.color.coral' },
  { id: 'amber', value: '#96620f', label: 'plan.color.amber' },
  { id: 'violet', value: '#7452a8', label: 'plan.color.violet' },
  { id: 'slate', value: '#526174', label: 'plan.color.slate' },
] as const;
export type PlanColor = (typeof PLAN_COLORS)[number]['id'];

export interface PlanRepeat {
  frequency: RepeatFrequency;
  /** Weekly days as JavaScript weekdays (Sunday 0 through Saturday 6); absent means the first event's weekday. */
  weekdays?: number[];
  /** Last occurrence, inclusive; absent means the series continues. */
  until?: string;
  /** Original dates removed or replaced by an edited occurrence. */
  skipped?: string[];
}

export interface PlanItem {
  id: string;
  title: string;
  /** First day, `YYYY-MM-DD`. */
  date: string;
  /** Last day of a plan over several days; absent for one day. */
  endDate?: string;
  /** `HH:MM`; absent for an all-day plan. */
  start?: string;
  end?: string;
  repeat?: PlanRepeat;
  /** Undefined uses the device default; null turns this event's alert off. */
  alertMinutes?: number | null;
  color?: PlanColor;
  /** A saved exception still belongs to its series, even if it moves to another day. */
  seriesId?: string;
  occurrenceDate?: string;
}

/** Expanded occurrences are shown in planners, but never stored as individual plans. */
export interface PlanOccurrence extends PlanItem {
  virtual?: true;
}

/** The end of the day: a plan may end at 24:00, never start there. */
const END_OF_DAY = 24 * 60;
const HOUR = 60;

export function isoDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function fromIsoDay(day: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(day: string, days: number): string {
  const date = fromIsoDay(day);
  date.setDate(date.getDate() + days);
  return isoDay(date);
}

/** A real calendar day as `YYYY-MM-DD`: the shape alone would let 2026-02-31 roll over into March. */
export function isValidDay(text: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(text) && isoDay(fromIsoDay(text)) === text;
}

/** A two-digit `HH:MM` from 00:00 to 23:59, or 24:00 for a plan that lasts to the end of the day. */
export function isValidTime(text: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(text) || text === '24:00';
}

/** Whole days from `from` to `to`, rounded so a daylight-saving change in between does not cost a day. */
export function daysBetween(from: string, to: string): number {
  return Math.round((fromIsoDay(to).getTime() - fromIsoDay(from).getTime()) / 86_400_000);
}

export function minutesOf(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

export function timeOf(minutes: number): string {
  const clamped = Math.max(0, Math.min(END_OF_DAY, minutes));
  return `${String(Math.floor(clamped / 60)).padStart(2, '0')}:${String(clamped % 60).padStart(2, '0')}`;
}

export function isTimed(item: PlanItem): item is PlanItem & { start: string; end: string } {
  return !!item.start && !!item.end;
}

/** Read stored plans defensively: anything malformed is dropped. */
export function parsePlans(raw: unknown): PlanItem[] {
  const list = Array.isArray((raw as { items?: unknown } | null)?.items) ? (raw as { items: unknown[] }).items : [];
  return list.flatMap((value): PlanItem[] => {
    const item = value as Partial<PlanItem> | null;
    if (!item || typeof item.id !== 'string' || typeof item.title !== 'string' || !isValidDay(item.date ?? '')) {
      return [];
    }
    const timed =
      isValidTime(item.start ?? '') && isValidTime(item.end ?? '') && minutesOf(item.end!) > minutesOf(item.start!);
    const endDate = isValidDay(item.endDate ?? '') && item.endDate! > item.date! ? item.endDate : undefined;
    const frequency = item.repeat?.frequency;
    const weekdays = Array.isArray(item.repeat?.weekdays)
      ? [...new Set(item.repeat.weekdays.filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))].sort()
      : [];
    const repeat: PlanRepeat | undefined =
      frequency === 'daily' || frequency === 'weekly' || frequency === 'monthly'
        ? {
            frequency,
            ...(frequency === 'weekly' && weekdays.length ? { weekdays } : {}),
            ...(isValidDay(item.repeat?.until ?? '') && item.repeat!.until! >= item.date!
              ? { until: item.repeat!.until }
              : {}),
            ...(Array.isArray(item.repeat?.skipped)
              ? { skipped: [...new Set(item.repeat.skipped.filter((day) => isValidDay(day)))].sort() }
              : {}),
          }
        : undefined;
    const alertMinutes = item.alertMinutes;
    const linked =
      typeof item.seriesId === 'string' && item.seriesId.length > 0 && isValidDay(item.occurrenceDate ?? '');
    return [
      {
        id: item.id,
        title: item.title,
        date: item.date!,
        ...(endDate ? { endDate } : {}),
        ...(timed ? { start: item.start, end: item.end } : {}),
        ...(repeat ? { repeat } : {}),
        ...(alertMinutes === null || REMINDER_LEADS.includes(alertMinutes as (typeof REMINDER_LEADS)[number])
          ? { alertMinutes }
          : {}),
        ...(PLAN_COLORS.some((color) => color.id === item.color) ? { color: item.color } : {}),
        ...(linked ? { seriesId: item.seriesId, occurrenceDate: item.occurrenceDate } : {}),
      },
    ];
  });
}

/** A monthly event on the 31st falls on the last day of shorter months. */
function monthOccurrence(day: string, offset: number): string {
  const first = fromIsoDay(day);
  const month = new Date(first.getFullYear(), first.getMonth() + offset, 1);
  month.setDate(Math.min(first.getDate(), new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()));
  return isoDay(month);
}

/** Dates of a series beginning in the requested interval, without walking through its entire past. */
function repeatDates(item: PlanItem & { repeat: PlanRepeat }, from: string, to: string): string[] {
  const { frequency, until, skipped = [] } = item.repeat;
  const last = until && until < to ? until : to;
  if (last < item.date) return [];
  const dates: string[] = [];
  if (frequency === 'monthly') {
    const [year, month] = from.split('-').map(Number);
    const [startYear, startMonth] = item.date.split('-').map(Number);
    let offset = Math.max(0, (year - startYear) * 12 + month - startMonth - 1);
    for (let day = monthOccurrence(item.date, offset); day <= last; day = monthOccurrence(item.date, ++offset)) {
      if (day >= item.date && day >= from && !skipped.includes(day)) dates.push(day);
    }
  } else if (frequency === 'weekly') {
    const weekdays = item.repeat.weekdays?.length ? item.repeat.weekdays : [fromIsoDay(item.date).getDay()];
    const selected = new Set(weekdays);
    for (let day = from > item.date ? from : item.date; day <= last; day = addDays(day, 1)) {
      if (selected.has(fromIsoDay(day).getDay()) && !skipped.includes(day)) dates.push(day);
    }
  } else {
    for (let day = from > item.date ? from : item.date; day <= last; day = addDays(day, 1)) {
      if (!skipped.includes(day)) dates.push(day);
    }
  }
  return dates;
}

/** Materialize only the requested calendar window; a repeating series stays one stored record. */
export function expandPlans(items: readonly PlanItem[], from: string, to: string): PlanOccurrence[] {
  if (!isValidDay(from) || !isValidDay(to) || to < from) return [];
  return items.flatMap((item): PlanOccurrence[] => {
    if (!item.repeat) return item.date <= to && (item.endDate ?? item.date) >= from ? [item] : [];
    const span = item.endDate ? daysBetween(item.date, item.endDate) : 0;
    const { repeat: _repeat, ...base } = item;
    return repeatDates(item as PlanItem & { repeat: PlanRepeat }, addDays(from, -span), to).map((day) => ({
      ...base,
      id: `${item.id}@${day}`,
      date: day,
      ...(span ? { endDate: addDays(day, span) } : {}),
      seriesId: item.id,
      occurrenceDate: day,
      virtual: true,
    }));
  });
}

/** Resolve a clicked or alarmed occurrence back to its series only while it still exists. */
export function findPlan(items: readonly PlanItem[], id: string | undefined): PlanOccurrence | undefined {
  if (!id) return undefined;
  const stored = items.find((item) => item.id === id);
  if (stored) return stored;
  const at = id.lastIndexOf('@');
  if (at < 0) return undefined;
  const master = items.find((item) => item.id === id.slice(0, at) && item.repeat);
  const day = id.slice(at + 1);
  return master && isValidDay(day) ? expandPlans([master], day, day).find((item) => item.id === id) : undefined;
}

/** Plans of one day, all-day ones first, then by time. */
export function plansOn(items: readonly PlanItem[], day: string): PlanItem[] {
  return items
    .filter((item) => item.date <= day && (item.endDate ?? item.date) >= day)
    .sort((a, b) => (a.start ?? '').localeCompare(b.start ?? '') || a.title.localeCompare(b.title));
}

/** All-day plans touching the week that starts on `first`. */
export function allDayInWeek(items: readonly PlanItem[], first: string): PlanItem[] {
  const last = addDays(first, 6);
  return items
    .filter((item) => !isTimed(item) && item.date <= last && (item.endDate ?? item.date) >= first)
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** The timed plans, as c2-week-planner events (it shows each in the dated week that holds it). */
export function toWeekEvents(items: readonly PlanItem[]): WeekPlannerEvent[] {
  return items.filter(isTimed).map((item) => ({
    id: item.id,
    title: item.title,
    date: item.date,
    start: item.start,
    end: item.end,
    ...(item.color ? { color: PLAN_COLORS.find((color) => color.id === item.color)!.value, textColor: '#ffffff' } : {}),
  }));
}

/** Every plan as a c2-month-planner bar; a timed one says its time first. */
export function toMonthEvents(items: readonly PlanItem[]): MonthPlannerEvent[] {
  return items.map((item) => ({
    id: item.id,
    title: isTimed(item) ? `${item.start} ${item.title}` : item.title,
    start: item.date,
    ...(item.endDate ? { end: item.endDate } : {}),
    ...(item.color ? { color: PLAN_COLORS.find((color) => color.id === item.color)!.value, textColor: '#ffffff' } : {}),
  }));
}

/**
 * "Dinner with Linh 19:00", "Gym 7:30-8:30", "Call the bank": a title with an optional time or time range anywhere
 * in it. A single time lasts an hour.
 */
export function parseQuickAdd(text: string): { title: string; start?: string; end?: string } {
  const match = /(?:^|\s)(\d{1,2})[:h](\d{2})(?:\s*[-–]\s*(\d{1,2})[:h](\d{2}))?(?=\s|$)/.exec(text);
  if (!match) {
    return { title: text.trim() };
  }
  // One-digit hours ("7:30") are padded before they are checked, so they pass the same rule as stored times.
  const start = `${match[1].padStart(2, '0')}:${match[2]}`;
  const end = match[3] ? `${match[3].padStart(2, '0')}:${match[4]}` : undefined;
  const times = planTimes(start, end);
  // An impossible time, or a range that does not end after it starts (by 24:00), is part of the title instead.
  if (!times.start || (end !== undefined && times.end !== end)) {
    return { title: text.trim() };
  }
  const title = (text.slice(0, match.index) + text.slice(match.index + match[0].length)).replace(/\s+/g, ' ').trim();
  return { title, ...times };
}

/**
 * The times a plan is saved with, from the dialog's two fields (an empty field is ""): no start means all day, even
 * if an end is set; a start without an end, or with an end that is not after it, lasts an hour (to 24:00 at most).
 */
export function planTimes(start: string | undefined, end: string | undefined): { start?: string; end?: string } {
  if (!start || !isValidTime(start) || minutesOf(start) >= END_OF_DAY) {
    return {};
  }
  const lasts = !!end && isValidTime(end) && minutesOf(end) > minutesOf(start);
  return { start, end: lasts ? end : timeOf(minutesOf(start) + HOUR) };
}

/** Apply a week-planner move or resize. */
export function moveInWeek(item: PlanItem, changes: { date?: string; start: string; end: string }): PlanItem {
  const date = changes.date ?? item.date;
  // A plan over several days moves as a whole, or its last day would end up before its first.
  const endDate = item.endDate && addDays(item.endDate, daysBetween(item.date, date));
  return { ...item, date, ...(endDate ? { endDate } : {}), start: changes.start, end: changes.end };
}

/** Apply a month-planner move or resize: new first and last day. */
export function moveInMonth(item: PlanItem, changes: { start: string; end: string }): PlanItem {
  const { endDate: _endDate, ...rest } = item;
  return changes.end > changes.start
    ? { ...rest, date: changes.start, endDate: changes.end }
    : { ...rest, date: changes.start };
}

/** The first day of the week holding `day`, the week starting on Monday or Sunday. */
export function weekStartOf(day: string, weekStart: 'monday' | 'sunday'): string {
  const date = fromIsoDay(day);
  const offset = weekStart === 'monday' ? (date.getDay() + 6) % 7 : date.getDay();
  return addDays(day, -offset);
}
