import { describe, expect, it } from 'vitest';
import type { RhythmPreview } from '../src/domain/preview-data.ts';
import { createRhythmSeason, createUnknownRhythmSeason } from '../src/domain/rhythm-seasons.ts';
import { selectFoundationRhythmScoresAtLocalDate } from '../src/domain/foundation-scoring.ts';
import type { RhythmSchedule } from '../src/domain/rhythm-schedule.ts';
import { createDefaultTimeBlockSettings } from '../src/domain/time-blocks.ts';
import {
  selectSurveyScheduledOccurrenceCounts,
  selectSurveyMonthRange,
  selectSurveyPeriodRhythms,
  selectSurveyPreviousEvaluationDate,
  selectSurveyReviewTrend,
  shiftSurveyMonth
} from '../src/domain/survey-review.ts';
import { selectSurveyReviewOccurrences } from '../src/domain/weekly-review.ts';

function rhythm(id: string, schedule: RhythmSchedule, startDate = '2026-03-01'): RhythmPreview {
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

describe('Survey Review period selectors', () => {
  it('supports daily periods and compares the same local elapsed time on the preceding day', () => {
    const daily = rhythm('daily-review', { frequency: 'daily' });
    const previousDate = selectSurveyPreviousEvaluationDate({
      scope: 'day',
      firstDate: '2026-01-01',
      lastDate: '2026-01-01',
      currentDate: '2026-01-01'
    });
    expect(previousDate).toBe('2025-12-31');

    const trend = selectSurveyReviewTrend({
      rhythms: [daily],
      people: [],
      archivedRhythmIds: new Set(),
      recordsAvailableRhythmIds: new Set([daily.id]),
      scope: 'day',
      firstDate: '2026-03-08',
      currentDate: '2026-03-08',
      evaluationInstant: new Date('2026-03-08T14:30:00.000Z'),
      localTimeZone: 'UTC',
      timeBlockSettings: createDefaultTimeBlockSettings()
    });

    expect(trend.at(-1)).toMatchObject({
      firstDate: '2026-03-08',
      lastDate: '2026-03-08',
      label: 'Today so far',
      partial: true
    });
    expect(trend.at(-2)).toMatchObject({
      firstDate: '2026-03-07',
      lastDate: '2026-03-07',
      partial: true
    });
  });

  it('compares complete periods at the previous period end and partial periods at equivalent elapsed dates', () => {
    expect(selectSurveyPreviousEvaluationDate({
      scope: 'month',
      firstDate: '2026-03-01',
      lastDate: '2026-03-31',
      currentDate: '2026-04-10'
    })).toBe('2026-02-28');
    expect(selectSurveyPreviousEvaluationDate({
      scope: 'month',
      firstDate: '2026-04-01',
      lastDate: '2026-04-10',
      currentDate: '2026-04-10'
    })).toBe('2026-03-10');
    expect(selectSurveyPreviousEvaluationDate({
      scope: 'week',
      firstDate: '2026-04-06',
      lastDate: '2026-04-12',
      currentDate: '2026-04-08'
    })).toBe('2026-04-01');
    expect(selectSurveyPreviousEvaluationDate({
      scope: 'week',
      firstDate: '2026-03-30',
      lastDate: '2026-04-05',
      currentDate: '2026-04-05'
    })).toBe('2026-03-29');
  });

  it('builds a chronological trend and withholds percentages when period history is incomplete', () => {
    const daily = rhythm('daily', { frequency: 'daily' });
    daily.completionHistory = [{ id: 'tended-monday', effectiveDate: '2026-03-02' }];
    const common = {
      rhythms: [daily],
      people: [],
      archivedRhythmIds: new Set<string>(),
      recordsAvailableRhythmIds: new Set([daily.id]),
      scope: 'week' as const,
      firstDate: '2026-03-02',
      currentDate: '2026-03-04',
      evaluationInstant: new Date('2026-03-04T20:00:00.000Z'),
      localTimeZone: 'UTC',
      timeBlockSettings: createDefaultTimeBlockSettings()
    };
    const trend = selectSurveyReviewTrend(common);

    expect(trend).toHaveLength(12);
    expect(trend[0]?.firstDate).toBe('2025-12-15');
    expect(trend.at(-1)).toMatchObject({
      firstDate: '2026-03-02',
      lastDate: '2026-03-04',
      label: 'This week so far',
      partial: true,
      tendedCount: 1
    });
    expect(trend.at(-1)?.followThroughPercent).not.toBeNull();

    const unavailable = rhythm('unavailable-trend', { frequency: 'daily' });
    delete unavailable.completionHistory;
    const incomplete = selectSurveyReviewTrend({
      ...common,
      rhythms: [unavailable],
      recordsAvailableRhythmIds: new Set()
    });
    expect(incomplete.at(-1)).toMatchObject({
      followThroughPercent: null,
      historyWarningCount: 1
    });
  });

  it('navigates calendar months across year boundaries and counts scheduled occurrences', () => {
    expect(shiftSurveyMonth('2026-01-31', -1)).toBe('2025-12-01');
    expect(shiftSurveyMonth('2025-12-01', 1)).toBe('2026-01-01');
    const daily = rhythm('daily', { frequency: 'daily' });
    const weekly = rhythm('weekly', { frequency: 'weekly', weekdays: [1, 3, 5] });
    expect(selectSurveyScheduledOccurrenceCounts(
      [daily, weekly],
      '2026-03-01',
      '2026-03-31'
    )).toEqual(new Map([
      ['daily', 31],
      ['weekly', 13]
    ]));
  });

  it('keeps scheduled, tended, missed, and open counts attached to each period Rhythm', () => {
    const target = rhythm('daily', { frequency: 'daily' });
    target.completionHistory = [{ id: 'one-tend', effectiveDate: '2026-03-01' }];
    const range = {
      firstDate: '2026-03-01',
      lastDate: '2026-03-05',
      evaluationInstant: new Date('2026-03-05T20:00:00.000Z'),
      localTimeZone: 'UTC',
      timeBlockSettings: createDefaultTimeBlockSettings()
    };
    const reviewSelection = selectSurveyReviewOccurrences({
      rhythms: [target],
      people: [],
      recordsAvailableRhythmIds: new Set([target.id]),
      ...range
    });
    const results = selectSurveyPeriodRhythms({
      rhythms: [target],
      archivedRhythmIds: new Set(),
      recordsAvailableRhythmIds: new Set([target.id]),
      scope: 'month',
      ...range,
      scores: new Map(),
      previousScores: new Map(),
      reviewSelection,
      scheduledOccurrenceCounts: selectSurveyScheduledOccurrenceCounts(
        [target],
        range.firstDate,
        range.lastDate
      )
    });

    expect(results[0]).toMatchObject({
      scheduledOccurrenceCount: 5,
      tendedCount: 1,
      eligibleCount: 4,
      missedCount: 3,
      openCount: 1
    });
  });

  it('uses the selected week end month when a week spans two months', () => {
    expect(selectSurveyMonthRange('2026-11-01', '2026-10-28')).toMatchObject({
      firstDate: '2026-11-01',
      lastDate: '2026-11-30',
      label: 'November 2026',
      partial: false
    });
  });

  it('uses the supplied month as its calendar-period anchor across year boundaries', () => {
    expect(selectSurveyMonthRange('2026-12-01', '2027-01-03')).toMatchObject({
      firstDate: '2026-12-01',
      lastDate: '2026-12-31',
      label: 'December 2026',
      partial: false
    });
    expect(selectSurveyMonthRange('2027-01-01', '2027-01-03')).toMatchObject({
      firstDate: '2027-01-01',
      lastDate: '2027-01-03',
      label: 'January 2027',
      partial: true
    });
  });

  it('limits the current calendar month to month-to-date', () => {
    expect(selectSurveyMonthRange('2026-11-08', '2026-11-04')).toMatchObject({
      firstDate: '2026-11-01',
      lastDate: '2026-11-04',
      partial: true
    });
  });

  it('shows daily and weekly opportunities in Week and includes broad schedules in Month', () => {
    const rhythms = [
      rhythm('daily', { frequency: 'daily' }),
      rhythm('weekly', { frequency: 'weekly', weekdays: [1] }),
      rhythm('monthly', { frequency: 'monthly', pattern: { kind: 'dayOfMonth', day: 15 } }),
      rhythm('quarterly', {
        frequency: 'quarterly',
        monthInQuarter: 1,
        pattern: { kind: 'dayOfMonth', day: 15 }
      }),
      rhythm('yearly', {
        frequency: 'yearly',
        month: 1,
        pattern: { kind: 'dayOfMonth', day: 15 }
      }),
      rhythm('custom-days', {
        frequency: 'custom',
        unit: 'days',
        interval: 2,
        startDate: '2026-03-01'
      }),
      rhythm('custom-weeks', {
        frequency: 'custom',
        unit: 'weeks',
        interval: 1,
        weekdays: [1],
        startDate: '2026-03-01'
      }),
      rhythm('custom-months', {
        frequency: 'custom',
        unit: 'months',
        interval: 2,
        pattern: { kind: 'dayOfMonth', day: 15 },
        startDate: '2026-01-01'
      }),
      rhythm('custom-years', {
        frequency: 'custom',
        unit: 'years',
        interval: 1,
        month: 3,
        pattern: { kind: 'dayOfMonth', day: 15 },
        startDate: '2026-01-01'
      })
    ];
    const shared = {
      rhythms,
      archivedRhythmIds: new Set<string>(),
      recordsAvailableRhythmIds: new Set(rhythms.map(item => item.id)),
      firstDate: '2026-03-09',
      lastDate: '2026-03-15',
      evaluationInstant: new Date('2026-03-15T20:00:00.000Z'),
      localTimeZone: 'UTC',
      timeBlockSettings: createDefaultTimeBlockSettings(),
      scores: new Map(),
      previousScores: new Map()
    };

    const week = selectSurveyPeriodRhythms({ ...shared, scope: 'week' });
    expect(week.map(item => item.rhythm.id)).toEqual([
      'custom-days',
      'custom-weeks',
      'daily',
      'weekly'
    ]);

    const month = selectSurveyPeriodRhythms({
      ...shared,
      scope: 'month',
      firstDate: '2026-03-01',
      lastDate: '2026-03-31'
    });
    expect(month.map(item => item.rhythm.id)).toEqual([
      'custom-days',
      'custom-months',
      'custom-weeks',
      'custom-years',
      'daily',
      'monthly',
      'quarterly',
      'weekly',
      'yearly'
    ]);
    expect(month.find(item => item.rhythm.id === 'monthly')?.occurrenceDates).toContain('2026-03-15');
    expect(month.find(item => item.rhythm.id === 'quarterly')?.score).toBeNull();
    expect(month.find(item => item.rhythm.id === 'yearly')?.score).toBeNull();
  });

  it('uses each Rhythm’s historical schedule during the selected range', () => {
    const changing = rhythm('changing', { frequency: 'daily' }, '2026-03-01');
    changing.scoring!.scheduleHistory.push(
      createRhythmSeason('changing', '2026-03-12', { frequency: 'weekly', weekdays: [4] }, 'morning'),
      createUnknownRhythmSeason('changing', '2026-03-16')
    );
    changing.schedule = { frequency: 'weekly', weekdays: [4] };
    changing.cadence = 'Weekly';
    const result = selectSurveyPeriodRhythms({
      rhythms: [changing],
      archivedRhythmIds: new Set(),
      recordsAvailableRhythmIds: new Set(['changing']),
      scope: 'week',
      firstDate: '2026-03-09',
      lastDate: '2026-03-15',
      evaluationInstant: new Date('2026-03-22T20:00:00.000Z'),
      localTimeZone: 'UTC',
      timeBlockSettings: createDefaultTimeBlockSettings(),
      scores: new Map(),
      previousScores: new Map()
    });
    expect(result[0]?.occurrenceDates).toContain('2026-03-09');
    expect(result[0]?.occurrenceDates).toContain('2026-03-12');
    expect(result[0]?.occurrenceDates).not.toContain('2026-03-13');
  });

  it('scores an earlier scheduled period before a later unresolved Season', () => {
    const changing = rhythm('historical', { frequency: 'daily' }, '2026-03-01');
    changing.scoring!.scheduleHistory.push(
      createUnknownRhythmSeason('historical', '2026-04-01')
    );
    const score = selectFoundationRhythmScoresAtLocalDate(
      [changing],
      [],
      new Set(['historical']),
      '2026-03-15',
      'UTC',
      createDefaultTimeBlockSettings()
    ).get('historical');

    expect(score?.kind).toBe('rhythm-score');
    expect(score).not.toMatchObject({
      kind: 'invalid'
    });
  });

  it('uses the saved schedule for legacy Rhythms without Season metadata', () => {
    const legacy = rhythm('legacy-schedule', { frequency: 'daily' }, '2026-03-01');
    delete legacy.scoring;
    legacy.createdLocalDate = '2026-03-01';
    legacy.createdTimeZone = 'UTC';
    const score = selectFoundationRhythmScoresAtLocalDate(
      [legacy],
      [],
      new Set(['legacy-schedule']),
      '2026-03-15',
      'UTC',
      createDefaultTimeBlockSettings()
    ).get('legacy-schedule');

    expect(score?.kind).toBe('rhythm-score');
  });

  it('leaves a future month unscored even when current scores exist', () => {
    const monthly = rhythm(
      'future',
      { frequency: 'monthly', pattern: { kind: 'dayOfMonth', day: 15 } },
      '2026-03-01'
    );
    const currentScore = selectFoundationRhythmScoresAtLocalDate(
      [monthly],
      [],
      new Set(['future']),
      '2026-03-10',
      'UTC',
      createDefaultTimeBlockSettings()
    );
    const result = selectSurveyPeriodRhythms({
      rhythms: [monthly],
      archivedRhythmIds: new Set(),
      recordsAvailableRhythmIds: new Set(['future']),
      scope: 'month',
      firstDate: '2026-04-01',
      lastDate: '2026-04-30',
      evaluationInstant: new Date('2026-03-10T20:00:00.000Z'),
      localTimeZone: 'UTC',
      timeBlockSettings: createDefaultTimeBlockSettings(),
      scores: currentScore,
      previousScores: currentScore
    });

    expect(result[0]?.score).toBeNull();
    expect(result[0]?.delta).toBeNull();
  });

  it('keeps scheduled Rhythms visible with an explicit unavailable-history state', () => {
    const unavailable = rhythm('unavailable', { frequency: 'daily' });
    delete unavailable.completionHistory;
    const scheduledOccurrenceCounts = selectSurveyScheduledOccurrenceCounts(
      [unavailable],
      '2026-03-01',
      '2026-03-31'
    );
    const result = selectSurveyPeriodRhythms({
      rhythms: [unavailable],
      archivedRhythmIds: new Set(),
      recordsAvailableRhythmIds: new Set(),
      scope: 'month',
      firstDate: '2026-03-01',
      lastDate: '2026-03-31',
      evaluationInstant: new Date('2026-04-02T20:00:00.000Z'),
      localTimeZone: 'UTC',
      timeBlockSettings: createDefaultTimeBlockSettings(),
      scores: new Map(),
      previousScores: new Map(),
      scheduledOccurrenceCounts
    });

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      scheduledOccurrenceCount: 31,
      score: null,
      delta: null,
      unavailableReason: 'Completion history is unavailable.'
    });
  });
});
