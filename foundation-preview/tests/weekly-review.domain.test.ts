import { describe, expect, it } from 'vitest';
import type { RhythmPreview } from '../src/domain/preview-data.ts';
import { createRhythmSeason } from '../src/domain/rhythm-seasons.ts';
import type { RhythmSchedule } from '../src/domain/rhythm-schedule.ts';
import { createDefaultTimeBlockSettings } from '../src/domain/time-blocks.ts';
import {
  mondayWeekStartForDate,
  selectSurveyReviewOccurrences,
  selectWeeklyReview
} from '../src/domain/weekly-review.ts';

function rhythm(input: {
  id?: string;
  title?: string;
  startDate?: string;
  schedule?: RhythmSchedule;
  scheduleHistory?: Array<{ startDate: string; schedule: RhythmSchedule }>;
  completionHistory?: RhythmPreview['completionHistory'];
  personIds?: readonly string[];
} = {}): RhythmPreview {
  const id = input.id ?? 'review-rhythm';
  const startDate = input.startDate ?? '2026-03-02';
  const schedule = input.schedule ?? { frequency: 'daily' };
  const history = input.scheduleHistory ?? [{ startDate, schedule }];
  return {
    id,
    title: input.title ?? 'Morning walk',
    automation: 'manual',
    status: 'Not confirmed',
    cadence: schedule.frequency === 'daily' ? 'Daily' : 'Weekly',
    timeLabel: 'Morning',
    timeOfDay: 'morning',
    schedule,
    scoring: {
      trackingStartDate: startDate,
      timeZone: 'UTC',
      scheduleHistory: history.map(segment =>
        createRhythmSeason(id, segment.startDate, segment.schedule, 'morning')
      )
    },
    ...(input.completionHistory === undefined
      ? {}
      : { completionHistory: input.completionHistory }),
    ...(input.personIds === undefined ? {} : { personIds: input.personIds })
  };
}

function review(
  rhythms: readonly RhythmPreview[],
  options: {
    weekStartDate?: string;
    now?: string;
    availableIds?: readonly string[];
    people?: readonly { id: string; displayName: string }[];
  } = {}
) {
  return selectWeeklyReview({
    rhythms,
    people: options.people ?? [],
    recordsAvailableRhythmIds: new Set(options.availableIds ?? rhythms.map(item => item.id)),
    weekStartDate: options.weekStartDate ?? '2026-03-02',
    evaluationInstant: new Date(options.now ?? '2026-03-04T20:00:00.000Z'),
    localTimeZone: 'UTC',
    timeBlockSettings: createDefaultTimeBlockSettings()
  });
}

describe('Weekly Review selector', () => {
  it('selects statuses across arbitrary review ranges without changing the saved grace rules', () => {
    const target = rhythm();
    const selection = selectSurveyReviewOccurrences({
      rhythms: [target],
      people: [],
      recordsAvailableRhythmIds: new Set([target.id]),
      firstDate: '2026-03-01',
      lastDate: '2026-03-31',
      evaluationInstant: new Date('2026-03-04T20:00:00.000Z'),
      localTimeZone: 'UTC',
      timeBlockSettings: createDefaultTimeBlockSettings()
    });

    expect(selection).toMatchObject({
      firstDate: '2026-03-01',
      lastDate: '2026-03-31',
      missed: [{ date: '2026-03-02' }, { date: '2026-03-03' }],
      open: [{ date: '2026-03-04' }]
    });
  });

  it('uses Monday-to-Sunday weeks and separates tended, missed, and still-open occurrences', () => {
    const result = review([
      rhythm({
        completionHistory: [
          { id: 'monday-log', effectiveDate: '2026-03-02' }
        ]
      })
    ]);

    expect(result).toMatchObject({
      weekStartDate: '2026-03-02',
      weekEndDate: '2026-03-08',
      tended: [{ date: '2026-03-02', completionDate: '2026-03-02' }],
      missed: [{ date: '2026-03-03' }],
      open: [{ date: '2026-03-04' }],
      followThroughPercent: 50
    });
    expect(mondayWeekStartForDate('2026-03-08')).toBe('2026-03-02');
    expect(mondayWeekStartForDate('2026-03-09')).toBe('2026-03-09');
  });

  it('applies the due-time grace boundary without counting a not-yet-due occurrence', () => {
    const target = rhythm();
    const before = review([target], { now: '2026-03-03T08:59:00.000Z' });
    expect(before.open.map(item => item.date)).toEqual(['2026-03-02']);
    expect(before.missed).toHaveLength(0);

    const atDueTime = review([target], { now: '2026-03-03T09:00:00.000Z' });
    expect(atDueTime.missed.map(item => item.date)).toEqual(['2026-03-02']);
    expect(atDueTime.open.map(item => item.date)).toEqual(['2026-03-03']);
  });

  it('keeps schedule edits from changing occurrences in an earlier week', () => {
    const edited = rhythm({
      schedule: { frequency: 'weekly', weekdays: [4] },
      scheduleHistory: [
        { startDate: '2026-03-02', schedule: { frequency: 'daily' } },
        { startDate: '2026-03-05', schedule: { frequency: 'weekly', weekdays: [4] } }
      ],
      completionHistory: [{ id: 'tuesday-log', effectiveDate: '2026-03-03' }]
    });
    const result = review([edited], {
      now: '2026-03-10T20:00:00.000Z',
      weekStartDate: '2026-03-02'
    });

    expect(result.tended.map(item => item.date)).toEqual(['2026-03-03']);
    expect(result.missed.map(item => item.date)).toEqual([
      '2026-03-02',
      '2026-03-04',
      '2026-03-05'
    ]);
  });

  it('shows missing completion or schedule history instead of inventing missed results', () => {
    const noCompletionHistory = rhythm();
    const missingRecords = review([noCompletionHistory], { availableIds: [] });
    expect(missingRecords.historyWarnings).toMatchObject([
      { rhythmId: 'review-rhythm', reason: 'Completion history is unavailable.' }
    ]);
    expect(missingRecords.missed).toHaveLength(0);

    const noScheduleHistory = rhythm();
    delete noScheduleHistory.scoring;
    const missingSchedule = review([noScheduleHistory]);
    expect(missingSchedule.historyWarnings).toMatchObject([
      { reason: 'Schedule history is unavailable.' }
    ]);
    expect(missingSchedule.missed).toHaveLength(0);
  });

  it('returns a dash-worthy null percentage when the selected week has no eligible occurrences', () => {
    const result = review([rhythm({ startDate: '2026-03-09' })], {
      weekStartDate: '2026-03-02',
      now: '2026-03-10T20:00:00.000Z'
    });
    expect(result).toMatchObject({
      tended: [],
      missed: [],
      open: [],
      historyWarnings: [],
      followThroughPercent: null
    });
  });

  it('reports unresolved People associations without hiding the resolved names', () => {
    const result = review([
      rhythm({
        completionHistory: [{ id: 'monday-log', effectiveDate: '2026-03-02' }],
        personIds: ['person-known', 'person-missing']
      })
    ], {
      people: [{ id: 'person-known', displayName: 'Alex Lee' }]
    });

    expect(result.tended[0]).toMatchObject({
      personNames: ['Alex Lee'],
      unresolvedPersonCount: 1
    });
  });
});
