import { describe, expect, it } from 'vitest';
import type { RhythmPreview } from '../src/domain/preview-data.ts';
import { createRhythmSeason, createUnknownRhythmSeason } from '../src/domain/rhythm-seasons.ts';
import { selectFoundationRhythmScoresAtLocalDate } from '../src/domain/foundation-scoring.ts';
import type { RhythmSchedule } from '../src/domain/rhythm-schedule.ts';
import { createDefaultTimeBlockSettings } from '../src/domain/time-blocks.ts';
import {
  selectSurveyMonthRange,
  selectSurveyPeriodRhythms,
  selectSurveyWorthALook
} from '../src/domain/survey-review.ts';
import type { WeeklyReviewOccurrence, WeeklyReviewSelection } from '../src/domain/weekly-review.ts';
import type { SurveyPeriodRhythm } from '../src/domain/survey-review.ts';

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
  it('ranks only scored Rhythms with at least two closed misses and excludes open opportunities', () => {
    const records: Record<string, { missed: number; tended: number; open: number; score: number | null }> = {
      'most-missed': { missed: 4, tended: 1, open: 5, score: 72 },
      'second': { missed: 3, tended: 2, open: 0, score: 65 },
      'third': { missed: 2, tended: 0, open: 4, score: 50 },
      'unscored': { missed: 5, tended: 0, open: 0, score: null },
      'one-miss': { missed: 1, tended: 3, open: 0, score: 80 },
      'open-only': { missed: 0, tended: 0, open: 5, score: 90 }
    };
    const occurrence = (rhythmId: string, status: WeeklyReviewOccurrence['status'], index: number): WeeklyReviewOccurrence => ({
      rhythmId,
      rhythmTitle: rhythmId,
      date: `2026-03-${String(index + 1).padStart(2, '0')}`,
      completionDate: status === 'tended' ? `2026-03-${String(index + 1).padStart(2, '0')}` : null,
      status,
      recordIds: [],
      personNames: [],
      unresolvedPersonCount: 0
    });
    const selection: WeeklyReviewSelection = {
      weekStartDate: '2026-03-02',
      weekEndDate: '2026-03-08',
      tended: Object.entries(records).flatMap(([id, counts]) =>
        Array.from({ length: counts.tended }, (_, index) => occurrence(id, 'tended', index))
      ),
      missed: Object.entries(records).flatMap(([id, counts]) =>
        Array.from({ length: counts.missed }, (_, index) => occurrence(id, 'missed', index))
      ),
      open: Object.entries(records).flatMap(([id, counts]) =>
        Array.from({ length: counts.open }, (_, index) => occurrence(id, 'open', index))
      ),
      historyWarnings: [],
      followThroughPercent: null
    };
    const periodRhythms: SurveyPeriodRhythm[] = Object.entries(records).map(([id, counts]) => ({
      rhythm: rhythm(id, { frequency: 'daily' }),
      firstDate: selection.weekStartDate,
      lastDate: selection.weekEndDate,
      occurrenceDates: [],
      tendedCount: counts.tended,
      eligibleCount: counts.tended + counts.missed,
      score: counts.score,
      previousScore: null,
      delta: null
    }));

    expect(selectSurveyWorthALook(selection, periodRhythms)).toEqual([
      expect.objectContaining({ item: expect.objectContaining({ rhythm: expect.objectContaining({ id: 'most-missed' }) }), missedCount: 4, closedCount: 5 }),
      expect.objectContaining({ item: expect.objectContaining({ rhythm: expect.objectContaining({ id: 'second' }) }), missedCount: 3, closedCount: 5 }),
      expect.objectContaining({ item: expect.objectContaining({ rhythm: expect.objectContaining({ id: 'third' }) }), missedCount: 2, closedCount: 2 })
    ]);
  });

  it('uses the selected week end month when a week spans two months', () => {
    expect(selectSurveyMonthRange('2026-11-01', '2026-10-28')).toMatchObject({
      firstDate: '2026-11-01',
      lastDate: '2026-11-30',
      label: 'November 2026',
      partial: false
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
});
