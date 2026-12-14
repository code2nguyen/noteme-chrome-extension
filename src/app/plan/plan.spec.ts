import { describe, expect, it } from 'vitest';
import {
  addDays,
  allDayInWeek,
  expandPlans,
  findPlan,
  isValidDay,
  isValidTime,
  moveInMonth,
  moveInWeek,
  parsePlans,
  parseQuickAdd,
  PlanItem,
  plansOn,
  planTimes,
  toMonthEvents,
  toWeekEvents,
  weekStartOf,
} from './plan';

const items: PlanItem[] = [
  { id: 'a', title: 'Dinner with Linh', date: '2026-10-15', start: '19:00', end: '21:00' },
  { id: 'b', title: 'Pack', date: '2026-10-16' },
  { id: 'c', title: 'Đà Lạt', date: '2026-10-16', endDate: '2026-10-18' },
  { id: 'd', title: 'Gym', date: '2026-10-15', start: '07:30', end: '08:30' },
];

describe('plans', () => {
  it('reads stored plans defensively', () => {
    expect(parsePlans(null)).toEqual([]);
    expect(
      parsePlans({
        items: [
          items[0],
          { id: 'x', title: 'No date' },
          { id: 'y', title: 'Bad time', date: '2026-10-01', start: '25:00', end: '26:00' },
          { id: 'z', title: 'Ends first', date: '2026-10-05', endDate: '2026-10-01' },
          { id: 'w', title: 'No such day', date: '2026-02-31' },
          {
            id: 'v',
            title: 'Half past midnight',
            date: '2026-10-02',
            endDate: '2026-10-32',
            start: '24:00',
            end: '24:30',
          },
          { id: 'u', title: 'Short hour', date: '2026-10-03', start: '7:30', end: '08:30' },
          { id: 't', title: 'To midnight', date: '2026-10-04', start: '23:00', end: '24:00' },
        ],
      }),
    ).toEqual([
      items[0],
      { id: 'y', title: 'Bad time', date: '2026-10-01' },
      { id: 'z', title: 'Ends first', date: '2026-10-05' },
      { id: 'v', title: 'Half past midnight', date: '2026-10-02' },
      { id: 'u', title: 'Short hour', date: '2026-10-03' },
      { id: 't', title: 'To midnight', date: '2026-10-04', start: '23:00', end: '24:00' },
    ]);
  });

  it('keeps an earlier repeat end date as a bounded series with no occurrences', () => {
    const [series] = parsePlans({
      items: [
        { id: 'bounded', title: 'Bounded', date: '2026-10-15', repeat: { frequency: 'weekly', until: '2026-10-01' } },
      ],
    });
    expect(series.repeat?.until).toBe('2026-10-01');
    expect(expandPlans([series], '2026-10-15', '2026-11-15')).toEqual([]);
  });

  it('accepts only real days and two-digit times up to 24:00', () => {
    expect(isValidDay('2026-10-15')).toBe(true);
    expect(isValidDay('2028-02-29')).toBe(true);
    expect(isValidDay('2026-02-29')).toBe(false);
    expect(isValidDay('2026-02-31')).toBe(false);
    expect(isValidDay('2026-13-01')).toBe(false);
    expect(isValidDay('2026-1-01')).toBe(false);
    expect(['00:00', '09:05', '23:59', '24:00'].filter(isValidTime)).toHaveLength(4);
    expect(['7:30', '24:30', '25:00', '12:60', '1230', ''].filter(isValidTime)).toEqual([]);
  });

  it('lists a day, all-day first then by time, including plans over several days', () => {
    expect(plansOn(items, '2026-10-15').map((item) => item.id)).toEqual(['d', 'a']);
    expect(plansOn(items, '2026-10-16').map((item) => item.id)).toEqual(['c', 'b']);
    expect(plansOn(items, '2026-10-18').map((item) => item.id)).toEqual(['c']);
  });

  it('gives the week its timed plans and the strip its all-day ones', () => {
    expect(toWeekEvents(items).map((event) => event.id)).toEqual(['a', 'd']);
    expect(toWeekEvents(items)[0]).toEqual({
      id: 'a',
      title: 'Dinner with Linh',
      date: '2026-10-15',
      start: '19:00',
      end: '21:00',
    });
    expect(allDayInWeek(items, '2026-10-12').map((item) => item.id)).toEqual(['b', 'c']);
    expect(allDayInWeek(items, '2026-10-19')).toEqual([]);
  });

  it('gives the month every plan, timed ones with their time', () => {
    expect(toMonthEvents(items)).toEqual([
      { id: 'a', title: '19:00 Dinner with Linh', start: '2026-10-15' },
      { id: 'b', title: 'Pack', start: '2026-10-16' },
      { id: 'c', title: 'Đà Lạt', start: '2026-10-16', end: '2026-10-18' },
      { id: 'd', title: '07:30 Gym', start: '2026-10-15' },
    ]);
  });

  it('reads a time or a time range typed with the title', () => {
    expect(parseQuickAdd('Dinner with Linh 19:00')).toEqual({
      title: 'Dinner with Linh',
      start: '19:00',
      end: '20:00',
    });
    expect(parseQuickAdd('Gym 7:30-8:30')).toEqual({ title: 'Gym', start: '07:30', end: '08:30' });
    expect(parseQuickAdd('9h00 – 10h30 standup')).toEqual({ title: 'standup', start: '09:00', end: '10:30' });
    expect(parseQuickAdd('Call the bank')).toEqual({ title: 'Call the bank' });
    expect(parseQuickAdd('Room 12:75')).toEqual({ title: 'Room 12:75' });
    expect(parseQuickAdd('Late 23:30')).toEqual({ title: 'Late', start: '23:30', end: '24:00' });
    expect(parseQuickAdd('Night 22:00-24:00')).toEqual({ title: 'Night', start: '22:00', end: '24:00' });
  });

  it('keeps an impossible time or range as part of the title', () => {
    expect(parseQuickAdd('Gym 7:30-25:00')).toEqual({ title: 'Gym 7:30-25:00' });
    expect(parseQuickAdd('Gym 8:00-8:75')).toEqual({ title: 'Gym 8:00-8:75' });
    expect(parseQuickAdd('Gym 8:00-24:30')).toEqual({ title: 'Gym 8:00-24:30' });
    expect(parseQuickAdd('Gym 9:00-8:00')).toEqual({ title: 'Gym 9:00-8:00' });
    expect(parseQuickAdd('Party 24:00')).toEqual({ title: 'Party 24:00' });
  });

  it('saves the dialog times: empty start means all day, a missing or early end makes it an hour', () => {
    expect(planTimes('', '')).toEqual({});
    expect(planTimes(undefined, undefined)).toEqual({});
    expect(planTimes('', '10:00')).toEqual({});
    expect(planTimes('09:00', '10:30')).toEqual({ start: '09:00', end: '10:30' });
    expect(planTimes('09:00', '')).toEqual({ start: '09:00', end: '10:00' });
    expect(planTimes('09:00', '08:00')).toEqual({ start: '09:00', end: '10:00' });
    expect(planTimes('09:00', '09:00')).toEqual({ start: '09:00', end: '10:00' });
    expect(planTimes('23:30', '')).toEqual({ start: '23:30', end: '24:00' });
    expect(planTimes('23:30', '24:00')).toEqual({ start: '23:30', end: '24:00' });
  });

  it('applies moves from the planners', () => {
    expect(moveInWeek(items[0], { date: '2026-10-16', start: '18:00', end: '20:00' })).toMatchObject({
      date: '2026-10-16',
      start: '18:00',
      end: '20:00',
    });
    expect(
      moveInWeek(
        { id: 'm', title: 'Conference', date: '2026-10-15', endDate: '2026-10-17', start: '09:00', end: '17:00' },
        { date: '2026-10-19', start: '09:00', end: '17:00' },
      ),
    ).toMatchObject({ date: '2026-10-19', endDate: '2026-10-21' });
    expect(moveInWeek(items[2], { date: '2026-10-14', start: '09:00', end: '10:00' })).toMatchObject({
      date: '2026-10-14',
      endDate: '2026-10-16',
    });
    expect(moveInWeek(items[0], { start: '18:00', end: '20:00' })).not.toHaveProperty('endDate');
    expect(moveInMonth(items[2], { start: '2026-10-20', end: '2026-10-20' })).toEqual({
      id: 'c',
      title: 'Đà Lạt',
      date: '2026-10-20',
    });
    expect(moveInMonth(items[1], { start: '2026-10-16', end: '2026-10-17' })).toMatchObject({ endDate: '2026-10-17' });
  });

  it('finds the first day of a week', () => {
    expect(weekStartOf('2026-10-15', 'monday')).toBe('2026-10-12');
    expect(weekStartOf('2026-10-15', 'sunday')).toBe('2026-10-11');
    expect(weekStartOf('2026-10-11', 'monday')).toBe('2026-10-05');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('expands a weekly series in each calendar window and omits deleted dates', () => {
    const series: PlanItem = {
      id: 'standup',
      title: 'Standup',
      date: '2026-10-12',
      start: '09:00',
      end: '09:15',
      repeat: { frequency: 'weekly', until: '2026-11-02', skipped: ['2026-10-19'] },
      alertMinutes: 5,
    };
    expect(expandPlans([series], '2026-10-18', '2026-11-03').map((item) => item.date)).toEqual([
      '2026-10-26',
      '2026-11-02',
    ]);
    expect(findPlan([series], 'standup@2026-10-26')).toMatchObject({
      seriesId: 'standup',
      occurrenceDate: '2026-10-26',
      virtual: true,
      alertMinutes: 5,
    });
    expect(findPlan([series], 'standup@2026-10-19')).toBeUndefined();
    expect(findPlan([series], 'standup@2026-11-09')).toBeUndefined();
  });

  it('repeats on selected weekdays from the start date and respects removed dates', () => {
    const series: PlanItem = {
      id: 'class',
      title: 'Class',
      date: '2026-10-15', // Thursday is the start, but is not selected.
      repeat: { frequency: 'weekly', weekdays: [1, 5], until: '2026-10-29', skipped: ['2026-10-23'] },
    };
    expect(expandPlans([series], '2026-10-12', '2026-10-29').map((item) => item.date)).toEqual([
      '2026-10-16',
      '2026-10-19',
      '2026-10-26',
    ]);
    expect(findPlan([series], 'class@2026-10-19')).toMatchObject({ date: '2026-10-19' });
    expect(findPlan([series], 'class@2026-10-15')).toBeUndefined();
    expect(parsePlans({ items: [series] })[0].repeat?.weekdays).toEqual([1, 5]);
    expect(
      parsePlans({ items: [{ ...series, repeat: { frequency: 'weekly', weekdays: [5, 1, 5, 9, -1, 2.5] } }] })[0].repeat
        ?.weekdays,
    ).toEqual([1, 5]);
  });

  it('keeps a monthly event on the last available day and a multi-day series across a window edge', () => {
    const monthly: PlanItem = { id: 'rent', title: 'Rent', date: '2026-01-31', repeat: { frequency: 'monthly' } };
    expect(expandPlans([monthly], '2026-02-01', '2026-04-30').map((item) => item.date)).toEqual([
      '2026-02-28',
      '2026-03-31',
      '2026-04-30',
    ]);
    const trip: PlanItem = {
      id: 'trip',
      title: 'Trip',
      date: '2026-10-12',
      endDate: '2026-10-14',
      repeat: { frequency: 'weekly' },
    };
    expect(expandPlans([trip], '2026-10-20', '2026-10-20')).toMatchObject([
      { id: 'trip@2026-10-19', date: '2026-10-19', endDate: '2026-10-21' },
    ]);
  });

  it('keeps valid recurrence and alert settings while rejecting malformed stored choices', () => {
    expect(
      parsePlans({
        items: [
          {
            id: 'ok',
            title: 'Gym',
            date: '2026-10-12',
            repeat: { frequency: 'daily', until: '2026-10-15', skipped: ['2026-10-13', 'bad'] },
            alertMinutes: 15,
          },
          { id: 'bad', title: 'Gym', date: '2026-10-12', repeat: { frequency: 'yearly' }, alertMinutes: 7 },
        ],
      }),
    ).toEqual([
      {
        id: 'ok',
        title: 'Gym',
        date: '2026-10-12',
        repeat: { frequency: 'daily', until: '2026-10-15', skipped: ['2026-10-13'] },
        alertMinutes: 15,
      },
      { id: 'bad', title: 'Gym', date: '2026-10-12' },
    ]);
  });

  it('passes a chosen event color to both planners and ignores unknown saved colors', () => {
    const event: PlanItem = { ...items[0], color: 'coral' };
    expect(toWeekEvents([event])[0]).toMatchObject({ color: '#b94f58', textColor: '#ffffff' });
    expect(toMonthEvents([event])[0]).toMatchObject({ color: '#b94f58', textColor: '#ffffff' });
    expect(parsePlans({ items: [{ ...event, color: 'invisible' }] })[0]).not.toHaveProperty('color');
  });
});
