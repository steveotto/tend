import { describe, expect, it } from 'vitest';
import {
  resolveRhythmPeriod,
  presetForExistingRhythmPeriod
} from '../src/domain/rhythm-period.ts';
import {
  createRhythmSnoozePeriod,
  endRhythmSnoozePeriod,
  formatSnoozeResumeLabel,
  formatSnoozeSummary,
  isRhythmSnoozePeriod,
  isRhythmSnoozedAt,
  pausedOccurrenceRanges,
  rhythmPeriodsOverlap,
  scoreSnapshotFromResult
} from '../src/domain/rhythm-snooze.ts';
import type { RhythmScoreSelection } from '../src/domain/rhythm-scoring.ts';

describe('shared Rhythm period resolution', () => {
  it('shows a concise local resume date and adds the year only across a year boundary', () => {
    const now = new Date('2026-12-13T12:00:00.000Z');
    expect(formatSnoozeResumeLabel({
      endDateExclusive: '2026-12-14',
      timeZone: 'America/Los_Angeles'
    }, now)).toBe('Resumes Mon, Dec 14');
    expect(formatSnoozeSummary({
      endDateExclusive: null,
      timeZone: 'America/Los_Angeles'
    }, now)).toBe('Snoozed. Until you turn it off.');
    expect(formatSnoozeResumeLabel({
      endDateExclusive: '2027-01-01',
      timeZone: 'America/Los_Angeles'
    }, now)).toBe('Resumes Fri, Jan 1, 2027');
  });

  it('resolves Today, the configured Monday-based week, and month ends to fixed inclusive ranges', () => {
    expect(resolveRhythmPeriod({
      preset: 'today', startDate: '2028-02-29', endDateInclusive: '2028-02-29'
    }, '2028-02-29')).toEqual({
      startDate: '2028-02-29',
      endDateExclusive: '2028-03-01'
    });
    expect(resolveRhythmPeriod({
      preset: 'this-week', startDate: '2026-12-11', endDateInclusive: '2026-12-11'
    }, '2026-12-11')).toEqual({
      startDate: '2026-12-11',
      endDateExclusive: '2026-12-14'
    });
    expect(resolveRhythmPeriod({
      preset: 'this-month', startDate: '2026-12-11', endDateInclusive: '2026-12-11'
    }, '2026-12-11')).toEqual({
      startDate: '2026-12-11',
      endDateExclusive: '2027-01-01'
    });
  });

  it('validates custom inclusive dates and preserves existing custom or indefinite periods', () => {
    const custom = resolveRhythmPeriod({
      preset: 'custom',
      startDate: '2027-02-28',
      endDateInclusive: '2028-02-29'
    }, '2026-12-11');
    expect(custom).toEqual({ startDate: '2027-02-28', endDateExclusive: '2028-03-01' });
    expect(resolveRhythmPeriod({
      preset: 'custom', startDate: '2027-02-28', endDateInclusive: '2027-02-27'
    }, '2026-12-11')).toBeNull();
    expect(presetForExistingRhythmPeriod(custom!, '2026-12-11')).toEqual({
      preset: 'custom', startDate: '2027-02-28', endDateInclusive: '2028-02-29'
    });
    const indefinite = resolveRhythmPeriod({
      preset: 'indefinite', startDate: '2026-12-11', endDateInclusive: '2026-12-11'
    }, '2026-12-11');
    expect(indefinite).toEqual({ startDate: '2026-12-11', endDateExclusive: null });
    expect(presetForExistingRhythmPeriod(indefinite!, '2026-12-11')).toEqual({
      preset: 'indefinite', startDate: '2026-12-11', endDateInclusive: null
    });
  });

  it('uses local calendar midnights across a daylight-saving boundary', () => {
    const startsOnSpringForward = createRhythmSnoozePeriod({
      id: 'dst-period',
      period: { startDate: '2026-03-08', endDateExclusive: '2026-03-10' },
      timeZone: 'America/New_York',
      now: new Date('2026-03-07T18:00:00.000Z'),
      currentDate: '2026-03-07',
      currentTime: '13:00'
    });
    expect(startsOnSpringForward.startsAt).toBe('2026-03-08T05:00:00.000Z');
    expect(isRhythmSnoozePeriod(startsOnSpringForward)).toBe(true);
  });

  it('does not activate future Snooze early and excludes paused due dates through inclusive expiration', () => {
    const period = createRhythmSnoozePeriod({
      id: 'future-period',
      period: { startDate: '2026-12-13', endDateExclusive: '2026-12-16' },
      timeZone: 'UTC',
      now: new Date('2026-12-11T12:00:00.000Z'),
      currentDate: '2026-12-11',
      currentTime: '12:00'
    });
    expect(period.scoreSnapshot).toBeUndefined();
    expect(isRhythmSnoozedAt([period], new Date('2026-12-12T23:59:59.000Z'))).toBe(false);
    expect(isRhythmSnoozedAt([period], new Date('2026-12-13T00:00:00.000Z'))).toBe(true);
    expect(isRhythmSnoozedAt([period], new Date('2026-12-16T00:00:00.000Z'))).toBe(false);
    expect(pausedOccurrenceRanges([period], '2026-12-15')).toEqual([{
      startDate: '2026-12-13', endDateExclusive: '2026-12-16'
    }]);
  });

  it('ends early without deleting the pause history and rejects overlapping intervals', () => {
    const period = createRhythmSnoozePeriod({
      id: 'early-end',
      period: { startDate: '2026-12-11', endDateExclusive: '2026-12-18' },
      timeZone: 'UTC',
      now: new Date('2026-12-11T10:00:00.000Z'),
      currentDate: '2026-12-11',
      currentTime: '10:00',
      dueTime: '08:00'
    });
    const ended = endRhythmSnoozePeriod(period, {
      endedAt: new Date('2026-12-13T10:00:00.000Z'),
      currentDate: '2026-12-13',
      currentTime: '10:00',
      dueTime: '08:00'
    });
    expect(ended.scorePauseEndDateExclusive).toBe('2026-12-14');
    expect(ended.scoreSnapshot).toBeUndefined();
    expect(isRhythmSnoozedAt([ended], new Date('2026-12-13T09:59:59.000Z'))).toBe(true);
    expect(isRhythmSnoozedAt([ended], new Date('2026-12-13T10:00:00.000Z'))).toBe(false);
    expect(rhythmPeriodsOverlap(
      { startDate: '2026-12-11', endDateExclusive: '2026-12-14' },
      { startDate: '2026-12-14', endDateExclusive: null }
    )).toBe(false);
    expect(rhythmPeriodsOverlap(
      { startDate: '2026-12-11', endDateExclusive: null },
      { startDate: '2026-12-14', endDateExclusive: '2026-12-15' }
    )).toBe(true);
  });

  it('pauses an open occurrence when snooze starts after its due time but before it is missed', () => {
    const snapshot: RhythmScoreSelection = {
      kind: 'rhythm-score',
      asOfDate: '2026-12-11',
      timeZone: 'UTC',
      trackingStartDate: '2026-12-01',
      consistency: {
        kind: 'scored',
        score: 80,
        exactPercent: 80,
        evidence: {
          frequency: 'daily',
          windowStartDate: '2026-12-01',
          windowEndDate: '2026-12-11',
          eligibleDueCount: 10,
          completedCount: 8,
          notCompletedCount: 2,
          limitedHistoryDays: null,
          todayIncluded: true,
          occurrences: []
        }
      },
      onTrack: {
        kind: 'scored',
        score: 80,
        evidence: {
          lastQualifyingCompletionDate: '2026-12-10',
          missedOccurrenceCount: 2,
          pointsPerMissedOccurrence: 10,
          deduction: 20,
          occurrences: [{
            date: '2026-12-11',
            status: 'today',
            score: 80
          }],
          repeatedZeroScoreSpans: [],
          scheduleChanges: []
        }
      },
      healthScore: 80
    };
    const period = createRhythmSnoozePeriod({
      id: 'open-occurrence',
      period: { startDate: '2026-12-11', endDateExclusive: '2026-12-15' },
      timeZone: 'UTC',
      now: new Date('2026-12-11T15:00:00.000Z'),
      currentDate: '2026-12-11',
      currentTime: '15:00',
      dueTime: '08:00',
      scoreSnapshot: scoreSnapshotFromResult(snapshot, '2026-12-11T15:00:00.000Z')
    });

    expect(period.scorePauseStartDate).toBe('2026-12-11');
    expect(isRhythmSnoozePeriod(period)).toBe(true);
    const malformed = JSON.parse(JSON.stringify(period)) as {
      scoreSnapshot: { score: { consistency: { evidence: unknown } } };
    };
    malformed.scoreSnapshot.score.consistency.evidence = { unvalidated: true };
    expect(isRhythmSnoozePeriod(malformed)).toBe(false);
  });

  it('accepts a valid Rhythm-score snapshot whose individual metrics are unscored', () => {
    const unscored = {
      kind: 'unscored' as const,
      reasonCode: 'ready-for-first-tend' as const,
      explanation: 'Ready for your first Tend.'
    };
    const snapshot: RhythmScoreSelection = {
      kind: 'rhythm-score',
      asOfDate: '2026-12-14',
      timeZone: 'America/New_York',
      trackingStartDate: null,
      consistency: unscored,
      onTrack: unscored,
      healthScore: null
    };
    const period = createRhythmSnoozePeriod({
      id: 'mixed-score-snapshot',
      period: { startDate: '2026-12-15', endDateExclusive: '2026-12-17' },
      timeZone: 'America/New_York',
      now: new Date('2026-12-14T12:00:00.000Z'),
      currentDate: '2026-12-14',
      currentTime: '12:00',
      scoreSnapshot: scoreSnapshotFromResult(snapshot, '2026-12-15T05:00:00.000Z')
    });
    expect(isRhythmSnoozePeriod(period)).toBe(true);
  });

  it('can end a future Snooze before it starts without creating a paused interval', () => {
    const period = createRhythmSnoozePeriod({
      id: 'cancel-future',
      period: { startDate: '2026-12-13', endDateExclusive: '2026-12-18' },
      timeZone: 'UTC',
      now: new Date('2026-12-11T12:00:00.000Z'),
      currentDate: '2026-12-11',
      currentTime: '12:00'
    });
    const ended = endRhythmSnoozePeriod(period, {
      endedAt: new Date('2026-12-11T13:00:00.000Z'),
      currentDate: '2026-12-11',
      currentTime: '13:00'
    });
    expect(ended.scorePauseEndDateExclusive).toBe('2026-12-13');
    expect(isRhythmSnoozePeriod(ended)).toBe(true);
    expect(isRhythmSnoozedAt([ended], new Date('2026-12-13T00:00:00.000Z'))).toBe(false);
  });
});
