import { describe, expect, it } from 'vitest';
import {
  defaultCustomPriorityEndDate,
  inclusivePriorityEndDate,
  isRhythmPriorityActiveOnDate,
  isRhythmPriorityPeriod,
  rhythmPriorityPeriodForOccurrence
} from '../src/domain/rhythm-priority.ts';
import type { RhythmSchedule } from '../src/domain/rhythm-schedule.ts';

function period(
  schedule: RhythmSchedule,
  occurrenceDate: string,
  currentDate: string,
  customEndDate?: string
) {
  return rhythmPriorityPeriodForOccurrence({
    schedule,
    occurrenceDate,
    currentDate,
    ...(customEndDate === undefined ? {} : { customEndDate })
  });
}

describe('Rhythm priority periods', () => {
  it('uses the current or future Monday-based calendar week for daily and weekday schedules', () => {
    expect(period({ frequency: 'daily' }, '2026-12-04', '2026-12-04')).toEqual({
      startDate: '2026-12-04',
      endDateExclusive: '2026-12-07'
    });
    expect(period(
      { frequency: 'weekly', weekdays: [2] },
      '2026-12-08',
      '2026-12-04'
    )).toEqual({
      startDate: '2026-12-07',
      endDateExclusive: '2026-12-14'
    });
  });

  it('uses calendar month, quarter, and year boundaries for standard schedules', () => {
    expect(period(
      { frequency: 'monthly', pattern: { kind: 'dayOfMonth', day: 15 } },
      '2026-03-15',
      '2026-03-01'
    )).toEqual({ startDate: '2026-03-01', endDateExclusive: '2026-04-01' });
    expect(period(
      { frequency: 'quarterly', monthInQuarter: 3, pattern: { kind: 'dayOfMonth', day: 'last' } },
      '2026-06-30',
      '2026-01-01'
    )).toEqual({ startDate: '2026-04-01', endDateExclusive: '2026-07-01' });
    expect(period(
      { frequency: 'yearly', month: 12, pattern: { kind: 'dayOfMonth', day: 31 } },
      '2026-12-31',
      '2026-01-01'
    )).toEqual({ startDate: '2026-01-01', endDateExclusive: '2027-01-01' });
  });

  it('uses the actual anchored recurrence cycle for custom week, month, and year schedules', () => {
    expect(period({
      frequency: 'custom',
      unit: 'weeks',
      interval: 2,
      weekdays: [3],
      startDate: '2026-03-04'
    }, '2026-03-18', '2026-03-04')).toEqual({
      startDate: '2026-03-16',
      endDateExclusive: '2026-03-30'
    });
    expect(period({
      frequency: 'custom',
      unit: 'months',
      interval: 3,
      pattern: { kind: 'dayOfMonth', day: 15 },
      startDate: '2026-01-15'
    }, '2026-04-15', '2026-01-15')).toEqual({
      startDate: '2026-04-01',
      endDateExclusive: '2026-07-01'
    });
    expect(period({
      frequency: 'custom',
      unit: 'years',
      interval: 2,
      month: 6,
      pattern: { kind: 'dayOfMonth', day: 1 },
      startDate: '2024-06-01'
    }, '2026-06-01', '2024-06-01')).toEqual({
      startDate: '2026-01-01',
      endDateExclusive: '2028-01-01'
    });
  });

  it('requires and validates an explicit end date for custom multi-day schedules', () => {
    const schedule: RhythmSchedule = {
      frequency: 'custom',
      unit: 'days',
      interval: 3,
      startDate: '2026-03-03'
    };
    expect(defaultCustomPriorityEndDate('2026-03-06')).toBe('2026-03-08');
    expect(period(schedule, '2026-03-06', '2026-03-03')).toBeNull();
    expect(period(schedule, '2026-03-06', '2026-03-03', '2026-03-12')).toEqual({
      startDate: '2026-03-03',
      endDateExclusive: '2026-03-13'
    });
    expect(period(schedule, '2026-03-06', '2026-03-03', '2026-03-05')).toBeNull();
  });

  it('rejects invalid intervals and derives expiration without cleanup writes', () => {
    expect(isRhythmPriorityPeriod({ startDate: '2026-03-02', endDateExclusive: '2026-03-09' })).toBe(true);
    expect(isRhythmPriorityPeriod({ startDate: '2026-03-09', endDateExclusive: '2026-03-09' })).toBe(false);
    const active = { startDate: '2026-03-02', endDateExclusive: '2026-03-09' };
    expect(isRhythmPriorityActiveOnDate(active, '2026-03-08')).toBe(true);
    expect(isRhythmPriorityActiveOnDate(active, '2026-03-09')).toBe(false);
    expect(inclusivePriorityEndDate(active)).toBe('2026-03-08');
  });
});
