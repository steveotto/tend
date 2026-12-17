import { describe, expect, it } from 'vitest';
import type { RhythmPreview } from '../src/domain/preview-data.ts';
import type { CalendarEvent } from '../src/domain/calendar-events.ts';
import { createRhythmSeason, createUnknownRhythmSeason } from '../src/domain/rhythm-seasons.ts';
import type { RhythmSchedule } from '../src/domain/rhythm-schedule.ts';
import { selectSurveyAhead } from '../src/domain/survey-ahead.ts';

function rhythm(id: string, schedule: RhythmSchedule, startDate: string): RhythmPreview {
  return {
    id,
    title: id,
    automation: 'manual',
    status: 'Not confirmed',
    cadence: schedule.frequency,
    timeLabel: 'Morning',
    timeOfDay: 'morning',
    schedule,
    completionHistory: [],
    scoring: {
      trackingStartDate: startDate,
      timeZone: 'UTC',
      scheduleHistory: [createRhythmSeason(id, startDate, schedule, 'morning')]
    }
  };
}

describe('Survey Ahead selector', () => {
  it('keeps six-week planning items across a year boundary and one later occurrence per Rhythm', () => {
    const selection = selectSurveyAhead({
      rhythms: [
        rhythm('monthly', {
          frequency: 'monthly',
          pattern: { kind: 'dayOfMonth', day: 15 }
        }, '2026-12-01')
      ],
      people: [],
      calendarEvents: [],
      currentDate: '2026-12-29',
      localTimeZone: 'UTC'
    });

    expect(selection.timeToPlan.map(item => item.date)).toEqual(['2027-01-15']);
    expect(selection.timeToPlan[0]).toMatchObject({
      readyToPrepare: false,
      prepareOnDate: null
    });
    expect(selection.timeToPlan[0]?.periodLabel).toBe('January 2027');
    expect(selection.laterThisYear).toHaveLength(0);
  });

  it('uses the saved preparation lead time and includes due-this-week items once ready', () => {
    const monthly = rhythm('monthly', {
      frequency: 'monthly',
      pattern: { kind: 'dayOfMonth', day: 27 }
    }, '2026-01-27');
    monthly.planningLeadTime = '1-week';
    const selectAt = (currentDate: string) => selectSurveyAhead({
      rhythms: [monthly],
      people: [],
      calendarEvents: [],
      currentDate,
      localTimeZone: 'UTC'
    });

    expect(selectAt('2026-02-19').timeToPlan[0]).toMatchObject({
      date: '2026-02-27',
      prepareOnDate: '2026-02-20',
      readyToPrepare: false
    });
    const ready = selectAt('2026-02-23');
    expect(ready.timeToPlan[0]).toMatchObject({
      date: '2026-02-27',
      prepareOnDate: '2026-02-20',
      readyToPrepare: true
    });
    expect(ready.thisWeek).toEqual([]);
    expect(ready.timeToPlan.filter(item => item.date === '2026-02-27')).toHaveLength(1);
  });

  it('keeps prayer-related Rhythms and dated information in Ahead', () => {
    const daily = rhythm('daily', { frequency: 'daily' }, '2026-03-01');
    const prayTogether = rhythm('pray-together', { frequency: 'daily' }, '2026-03-01');
    prayTogether.title = 'Pray together';
    const eventDate = new Date('2026-03-04T10:00:00.000Z');
    const event: CalendarEvent = {
      id: 'event-1',
      sourceId: 'calendar-1',
      sourceName: 'Work calendar',
      title: 'Planning day',
      startsAt: eventDate.getTime(),
      endsAt: eventDate.getTime() + 60 * 60 * 1000,
      allDay: false
    };
    const selection = selectSurveyAhead({
      rhythms: [daily, prayTogether],
      people: [],
      calendarEvents: [event],
      currentDate: '2026-03-02',
      localTimeZone: 'UTC'
    });
    const allItems = selection.thisWeek;

    expect(allItems.filter(item => item.kind === 'rhythm')).toHaveLength(14);
    expect(allItems.some(item => item.title === 'Pray together')).toBe(true);
    expect(allItems.filter(item => item.kind === 'information')).toHaveLength(1);
    expect(new Set(allItems.map(item => item.id)).size).toBe(allItems.length);
  });

  it('keeps longer-cadence items in the six-week range and later items to one per Rhythm', () => {
    const daily = rhythm('daily', { frequency: 'daily' }, '2026-03-01');
    const monthly = rhythm('monthly', {
      frequency: 'monthly',
      pattern: { kind: 'dayOfMonth', day: 15 }
    }, '2026-03-01');
    const selection = selectSurveyAhead({
      rhythms: [daily, monthly],
      people: [],
      calendarEvents: [],
      currentDate: '2026-03-02',
      localTimeZone: 'UTC'
    });
    const grouped = [...selection.thisWeek, ...selection.timeToPlan, ...selection.laterThisYear];
    const groupIds = grouped.map(item => item.id);

    expect(new Set(groupIds).size).toBe(groupIds.length);
    expect(selection.thisWeek.every(item => item.date <= '2026-03-08')).toBe(true);
    expect(selection.timeToPlan.every(item =>
      item.date > '2026-03-08' && item.date <= '2026-04-13'
    )).toBe(true);
    expect(selection.laterThisYear.every(item => item.date <= '2026-12-31')).toBe(true);
    expect(selection.laterThisYear.filter(item => item.rhythm?.id === 'daily')).toHaveLength(1);
  });

  it('orders active priorities and removes their matching occurrences from ordinary groups', () => {
    const first = rhythm('first-priority', { frequency: 'daily' }, '2026-03-02');
    first.priority = { startDate: '2026-03-02', endDateExclusive: '2026-03-06' };
    const second = rhythm('second-priority', { frequency: 'daily' }, '2026-03-02');
    second.priority = { startDate: '2026-03-03', endDateExclusive: '2026-03-06' };
    const selection = selectSurveyAhead({
      rhythms: [second, first],
      people: [],
      calendarEvents: [],
      currentDate: '2026-03-02',
      localTimeZone: 'UTC'
    });

    expect(selection.priorities.map(item => [item.rhythm?.id, item.date])).toEqual([
      ['first-priority', '2026-03-02'],
      ['second-priority', '2026-03-03']
    ]);
    expect(selection.thisWeek
      .filter(item => item.rhythm?.priority
        && item.rhythm.priority.startDate <= item.date
        && (item.rhythm.priority.endDateExclusive === null
          || item.rhythm.priority.endDateExclusive > item.date)))
      .toEqual([]);
    expect(selection.thisWeek.filter(item => item.rhythm?.id === 'first-priority')
      .map(item => item.date)).toEqual(['2026-03-06', '2026-03-07', '2026-03-08']);
    const allIds = [
      ...selection.priorities,
      ...selection.thisWeek,
      ...selection.timeToPlan,
      ...selection.laterThisYear
    ].map(item => item.id);
    expect(new Set(allIds).size).toBe(allIds.length);
  });

  it('retains eligible future occurrences for planning when Priority groups the Rhythm', () => {
    const priority = rhythm('priority-daily', { frequency: 'daily' }, '2026-03-02');
    priority.priority = { startDate: '2026-03-02', endDateExclusive: null };
    const selection = selectSurveyAhead({
      rhythms: [priority],
      people: [],
      calendarEvents: [],
      currentDate: '2026-03-02',
      localTimeZone: 'UTC'
    });

    expect(selection.priorities.map(item => item.date)).toEqual(['2026-03-02']);
    expect(selection.thisWeek.some(item => item.rhythm?.id === priority.id)).toBe(false);
    expect(selection.allRhythmOccurrences
      ?.filter(item => item.rhythm?.id === priority.id)
      .map(item => item.date)).toContain('2026-03-03');
  });

  it('does not invent dates for unresolved schedule history', () => {
    const unresolved = rhythm('unresolved', { frequency: 'daily' }, '2026-12-01');
    unresolved.scoring!.scheduleHistory = [
      createUnknownRhythmSeason('unresolved', '2026-12-01')
    ];
    const selection = selectSurveyAhead({
      rhythms: [unresolved],
      people: [],
      calendarEvents: [],
      currentDate: '2026-12-02',
      localTimeZone: 'UTC'
    });

    expect(selection.thisWeek).toEqual([]);
    expect(selection.timeToPlan).toEqual([]);
    expect(selection.laterThisYear).toEqual([]);
  });
});
