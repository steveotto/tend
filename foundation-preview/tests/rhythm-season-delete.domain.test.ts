import { describe, expect, it } from 'vitest';
import {
  createRhythmSeason,
  createUnknownRhythmSeason,
  rhythmSeasonPaletteAssignments,
  rhythmSeasonPaletteForOrdinal,
  rhythmSeasonForDate
} from '../src/domain/rhythm-seasons.ts';
import { deleteRhythmSeason, restoreDeletedRhythmSeason } from '../src/domain/rhythm-season-delete.ts';
import { isScheduledDate } from '../src/domain/rhythm-occurrences.ts';
import type { RhythmScoringMetadata } from '../src/domain/rhythm-schedule.ts';

function fixture() {
  const first = {
    ...createRhythmSeason(
      'delete-fixture',
      '2024-01-01',
      { frequency: 'weekly', weekdays: [1] },
      'morning',
      undefined,
      rhythmSeasonPaletteForOrdinal(0)
    ),
    name: 'Monday season',
    note: 'first-note'
  };
  const middle = {
    ...createRhythmSeason(
      'delete-fixture',
      '2024-02-01',
      { frequency: 'weekly', weekdays: [2] },
      'afternoon',
      'season-middle',
      rhythmSeasonPaletteForOrdinal(1)
    ),
    name: 'Tuesday season',
    note: 'middle-note'
  };
  const current = {
    ...createRhythmSeason(
      'delete-fixture',
      '2024-03-01',
      { frequency: 'weekly', weekdays: [3] },
      'evening',
      'season-current',
      rhythmSeasonPaletteForOrdinal(2)
    ),
    name: 'Wednesday season',
    note: 'current-note'
  };
  const scoring: RhythmScoringMetadata = {
    trackingStartDate: first.startDate,
    timeZone: 'UTC',
    scheduleHistory: [first, middle, current]
  };
  return { first, middle, current, scoring };
}

describe('Rhythm Season deletion and scoped Undo', () => {
  it('deletes an empty middle Season without scheduling its dates or moving later boundaries', () => {
    const { first, middle, current, scoring } = fixture();
    const laterLog = {
      id: 'later-log',
      rhythmId: 'delete-fixture',
      effectiveDate: '2024-03-02'
    };
    const result = deleteRhythmSeason('delete-fixture', current.schedule, scoring, middle.id, [laterLog]);

    expect(result.valid).toBe(true);
    if (!result.valid) return;
    expect(result.scoring.scheduleHistory).toHaveLength(2);
    expect(result.scoring.trackingStartDate).toBe(scoring.trackingStartDate);
    expect(result.scoring.scheduleHistory[0]).toMatchObject({
      id: first.id,
      name: first.name,
      note: first.note,
      paletteToken: first.paletteToken,
      schedule: { ...first.schedule, endDate: '2024-01-31' }
    });

    expect(result.scoring.scheduleHistory[1]).toMatchObject({
      id: current.id,
      name: current.name,
      note: current.note,
      paletteToken: current.paletteToken,
      startDate: current.startDate
    });
    expect(result.schedule).toEqual(current.schedule);
    expect(result.activeTimeOfDay).toBe('evening');
    expect(result.restorePreviousSeason).toEqual(first);
    expect(isScheduledDate(result.scoring.scheduleHistory[0]!.kind === 'scheduled'
      ? result.scoring.scheduleHistory[0]!.schedule
      : current.schedule, '2024-02-05')).toBe(false);
  });

  it('bounds an unknown predecessor so deleting a later empty Season leaves a real gap', () => {
    const { current: currentTemplate } = fixture();
    const priorUnknown = createUnknownRhythmSeason('delete-fixture', '2024-01-01', 'Earlier schedule needs details');
    const selectedUnknown = createUnknownRhythmSeason('delete-fixture', '2024-02-01', 'Earlier schedule needs details');
    const current = createRhythmSeason(
      'delete-fixture',
      '2024-03-01',
      currentTemplate.schedule,
      'evening',
      'season-current'
    );
    const scoring: RhythmScoringMetadata = {
      trackingStartDate: current.startDate,
      timeZone: 'UTC',
      scheduleHistory: [priorUnknown, selectedUnknown, current]
    };

    const deletion = deleteRhythmSeason(
      'delete-fixture',
      current.schedule,
      scoring,
      selectedUnknown.id,
      [],
      '2024-03-15'
    );

    expect(deletion.valid).toBe(true);
    if (!deletion.valid) return;
    expect(deletion.scoring.scheduleHistory).toHaveLength(2);
    expect(deletion.scoring.scheduleHistory[0]).toMatchObject({
      ...priorUnknown,
      endDate: '2024-01-31'
    });
    expect(deletion.scoring.scheduleHistory[1]).toMatchObject({
      id: current.id,
      startDate: current.startDate,
      schedule: current.schedule
    });
    expect(rhythmSeasonForDate(deletion.scoring.scheduleHistory, '2024-01-31')?.id).toBe(priorUnknown.id);
    expect(rhythmSeasonForDate(deletion.scoring.scheduleHistory, '2024-02-01')).toBeUndefined();
    expect(rhythmSeasonForDate(deletion.scoring.scheduleHistory, '2024-02-29')).toBeUndefined();
    expect(rhythmSeasonForDate(deletion.scoring.scheduleHistory, '2024-03-01')?.id).toBe(current.id);
  });

  it('does not allow deleting the current Season', () => {
    const { current, scoring } = fixture();
    expect(deleteRhythmSeason('delete-fixture', current.schedule, scoring, current.id, []))
      .toMatchObject({ valid: false, error: 'The current Season cannot be deleted.' });
  });

  it('allows deleting an empty first Season without extending the successor backward', () => {
    const { first, middle, current, scoring } = fixture();
    const result = deleteRhythmSeason('delete-fixture', current.schedule, scoring, first.id, []);
    expect(result.valid).toBe(true);
    if (!result.valid) return;
    expect(result.scoring.scheduleHistory).toEqual([middle, current]);
    expect(result.scoring.trackingStartDate).toBe(middle.startDate);
    expect(result.schedule).toEqual(current.schedule);
    expect(result.activeTimeOfDay).toBe('evening');
    expect(result.deletedSeason).toEqual(first);
    expect(result.restoreTrackingStartDate).toBe(first.startDate);
  });

  it('blocks any first-interval log, but a log at the next boundary belongs to its successor', () => {
    const { first, middle, current, scoring } = fixture();
    const offSchedule = {
      id: 'off-schedule',
      rhythmId: 'delete-fixture',
      effectiveDate: '2024-01-02'
    };
    expect(deleteRhythmSeason('delete-fixture', current.schedule, scoring, first.id, [offSchedule]))
      .toMatchObject({
        valid: false,
        error: 'This season contains logged moments and can’t be deleted. You can edit its schedule.'
      });
    expect(deleteRhythmSeason('delete-fixture', current.schedule, scoring, first.id, [{
      id: 'at-next-boundary',
      rhythmId: 'delete-fixture',
      effectiveDate: middle.startDate
    }])).toMatchObject({ valid: true, scoring: { scheduleHistory: [middle, current] } });
  });

  it('blocks a middle Season when any associated activity exists in or before it', () => {
    const { middle, current, scoring } = fixture();
    const record = (effectiveDate: string) => ({
    id: `activity-${effectiveDate}`,
    rhythmId: 'delete-fixture',
    effectiveDate
    });
    expect(deleteRhythmSeason('delete-fixture', current.schedule, scoring, middle.id, [
    record('2024-02-15')
    ])).toMatchObject({
    valid: false,
    error: 'This season contains logged moments and can’t be deleted. You can edit its schedule.'
    });
    expect(deleteRhythmSeason('delete-fixture', current.schedule, scoring, middle.id, [
    record('2024-01-15')
    ])).toMatchObject({ valid: false });
    expect(deleteRhythmSeason('delete-fixture', current.schedule, scoring, middle.id, [
    record(current.startDate)
    ])).toMatchObject({ valid: true });
  });

  it('deletes an empty earliest unknown Season without moving the next boundary or its activity', () => {
    const { current: currentTemplate } = fixture();
    const current = createRhythmSeason(
      'delete-fixture',
      '2024-11-01',
      currentTemplate.schedule,
      'evening',
      'season-current'
    );
    const unknown = createUnknownRhythmSeason('delete-fixture', '2024-10-01', '3 times a week');
    const scoring: RhythmScoringMetadata = {
      trackingStartDate: current.startDate,
      timeZone: 'UTC',
      scheduleHistory: [unknown, current]
    };
    const record = (id: string, rhythmId: string, effectiveDate: string) => ({
      id,
      rhythmId,
      effectiveDate
    });

    expect(deleteRhythmSeason('delete-fixture', current.schedule, scoring, unknown.id, [
      record('before-unknown', 'delete-fixture', '2024-09-30')
    ], '2024-11-15')).toMatchObject({
      valid: false,
      error: 'Logged activity exists in or before this Season, so it cannot be deleted.'
    });
    expect(deleteRhythmSeason('delete-fixture', current.schedule, scoring, unknown.id, [
      record('inside-unknown', 'delete-fixture', '2024-10-31')
    ], '2024-11-15')).toMatchObject({ valid: false });

    const deletion = deleteRhythmSeason('delete-fixture', current.schedule, scoring, unknown.id, [
      record('next-boundary', 'delete-fixture', '2024-11-01'),
      record('unrelated-rhythm', 'another-rhythm', '2024-10-15')
    ], '2024-11-15');
    expect(deletion).toMatchObject({
      valid: true,
      scoring: {
        trackingStartDate: current.startDate,
        scheduleHistory: [expect.objectContaining({ id: current.id, startDate: current.startDate })]
      },
      deletedSeason: unknown,
      schedule: current.schedule
    });
    if (!deletion.valid) return;

    const undo = {
      rhythmId: 'delete-fixture',
      season: deletion.deletedSeason,
      index: deletion.index,
      expectedScoring: deletion.scoring,
      expectedSchedule: deletion.schedule,
      expectedCadence: 'Wednesday schedule',
      expectedTimeLabel: 'Evening',
      expectedTimeOfDay: 'evening' as const,
      restoreSchedule: current.schedule,
      restoreCadence: 'Wednesday schedule',
      restoreTimeLabel: 'Evening' as const,
      restoreTimeOfDay: 'evening' as const,
      restoreTrackingStartDate: scoring.trackingStartDate
    };
    expect(restoreDeletedRhythmSeason(
      'delete-fixture',
      deletion.schedule,
      deletion.scoring,
      undo.expectedCadence,
      undo.expectedTimeLabel,
      undo.expectedTimeOfDay,
      undo,
      [record('next-boundary', 'delete-fixture', '2024-11-01')]
    )).toMatchObject({
      valid: true,
      scoring: {
        scheduleHistory: [
          expect.objectContaining({ id: unknown.id, startDate: unknown.startDate, kind: 'unknown' }),
          expect.objectContaining({ id: current.id, startDate: current.startDate, kind: 'scheduled' })
        ]
      }
    });
  });

  it('blocks deleting the sole remaining Season and retains other deletion restrictions', () => {
    const { first, middle, current, scoring } = fixture();
    expect(deleteRhythmSeason('delete-fixture', first.schedule, {
      ...scoring,
      scheduleHistory: [first],
      trackingStartDate: first.startDate
    }, first.id, []))
      .toMatchObject({ valid: false, error: expect.stringContaining('only remaining Season') });

    const unknown = createUnknownRhythmSeason('delete-fixture', '2024-01-15', '3 times a week');
    const unknownHistory: RhythmScoringMetadata = {
      ...scoring,
      trackingStartDate: first.startDate,
      scheduleHistory: [first, unknown, current]
    };
    const unknownDeletion = deleteRhythmSeason(
      'delete-fixture', current.schedule, unknownHistory, unknown.id, [], '2024-03-15'
    );
    expect(unknownDeletion).toMatchObject({
      valid: true,
      scoring: {
        scheduleHistory: [
          expect.objectContaining({
            id: first.id,
            schedule: expect.objectContaining({ endDate: '2024-01-14' })
          }),
          expect.objectContaining({ id: current.id, startDate: current.startDate })
        ]
      }
    });
    expect(deleteRhythmSeason('delete-fixture', current.schedule, unknownHistory, current.id, []))
      .toMatchObject({ valid: false, error: 'The current Season cannot be deleted.' });

    const missingTimeFirst = createRhythmSeason('delete-fixture', first.startDate, first.schedule);
    const missingTimeHistory: RhythmScoringMetadata = {
      ...scoring,
      scheduleHistory: [missingTimeFirst, current]
    };
    expect(deleteRhythmSeason('delete-fixture', current.schedule, missingTimeHistory, current.id, []))
      .toMatchObject({ valid: false, error: 'The current Season cannot be deleted.' });

    const endedFirst = {
      ...first,
      schedule: { ...first.schedule, endDate: '2024-01-31' }
    };
    const endedHistory: RhythmScoringMetadata = {
      ...scoring,
      scheduleHistory: [endedFirst, middle, current]
    };
    const endedDeletion = deleteRhythmSeason('delete-fixture', current.schedule, endedHistory, middle.id, []);
    expect(endedDeletion).toMatchObject({
      valid: true,
      scoring: {
        scheduleHistory: [
          expect.objectContaining({
            schedule: expect.objectContaining({ endDate: '2024-01-31' })
          }),
          expect.objectContaining({ id: current.id, startDate: current.startDate })
        ]
      }
    });
  });

  it('restores the exact deleted Season and blocks Undo after a schedule edit', () => {
    const { first, middle, current, scoring } = fixture();
    const deletion = deleteRhythmSeason('delete-fixture', current.schedule, scoring, middle.id, []);
    expect(deletion.valid).toBe(true);
    if (!deletion.valid) return;
    const undo = {
      rhythmId: 'delete-fixture',
      season: deletion.deletedSeason,
      index: deletion.index,
      expectedScoring: deletion.scoring,
      expectedSchedule: deletion.schedule,
      expectedCadence: 'Wednesday schedule' as const,
      expectedTimeLabel: 'Evening' as const,
      expectedTimeOfDay: 'evening' as const,
      restoreSchedule: current.schedule,
      restoreCadence: 'Wednesday schedule' as const,
      restoreTimeLabel: 'Evening' as const,
      restoreTimeOfDay: 'evening' as const,
      restoreTrackingStartDate: scoring.trackingStartDate,
      ...(deletion.restorePreviousSeason === undefined
        ? {}
        : { restorePreviousSeason: deletion.restorePreviousSeason })
    };
    const restored = restoreDeletedRhythmSeason(
      'delete-fixture',
      deletion.schedule,
      deletion.scoring,
      undo.expectedCadence,
      undo.expectedTimeLabel,
      undo.expectedTimeOfDay,
      undo,
      []
    );
    expect(restored).toMatchObject({
      valid: true,
      scoring: { trackingStartDate: scoring.trackingStartDate },
      schedule: current.schedule,
      cadence: undo.restoreCadence,
      timeLabel: undo.restoreTimeLabel,
      timeOfDay: undo.restoreTimeOfDay
    });

    if (!restored.valid) return;
    expect(restored.scoring.scheduleHistory).toEqual([first, middle, current]);

    const changedScoring = {
      ...deletion.scoring,
      scheduleHistory: [first, { ...middle, name: 'Changed after delete' }]
    };
    expect(restoreDeletedRhythmSeason(
      'delete-fixture',
      deletion.schedule,
      changedScoring,
      undo.expectedCadence,
      undo.expectedTimeLabel,
      undo.expectedTimeOfDay,
      undo,
      []
    )).toMatchObject({ valid: false, error: expect.stringContaining('changed after deletion') });
  });

  it('Undo restores a deleted first boundary and its tracking start without replacing intervening logs', () => {
    const { first, middle, current, scoring } = fixture();
    const deletion = deleteRhythmSeason('delete-fixture', current.schedule, scoring, first.id, []);
    expect(deletion.valid).toBe(true);
    if (!deletion.valid) return;
    const undo = {
      rhythmId: 'delete-fixture',
      season: deletion.deletedSeason,
      index: deletion.index,
      expectedScoring: deletion.scoring,
      expectedSchedule: deletion.schedule,
      expectedCadence: 'Wednesday schedule',
      expectedTimeLabel: 'Evening',
      expectedTimeOfDay: 'evening' as const,
      restoreSchedule: current.schedule,
      restoreCadence: 'Wednesday schedule',
      restoreTimeLabel: 'Evening' as const,
      restoreTimeOfDay: 'evening' as const,
      restoreTrackingStartDate: deletion.restoreTrackingStartDate
    };
    const newlyLogged = [{
      id: 'new-log-after-delete',
      rhythmId: 'delete-fixture',
      effectiveDate: '2024-01-15'
    }];
    const restored = restoreDeletedRhythmSeason(
      undo.rhythmId,
      deletion.schedule,
      deletion.scoring,
      undo.expectedCadence,
      undo.expectedTimeLabel,
      undo.expectedTimeOfDay,
      undo,
      newlyLogged
    );
    expect(restored.valid).toBe(true);
    if (!restored.valid) return;
    expect(restored.scoring).toMatchObject({
      trackingStartDate: first.startDate,
      scheduleHistory: [first, middle, current]
    });
    expect(newlyLogged).toEqual([{
      id: 'new-log-after-delete',
      rhythmId: 'delete-fixture',
      effectiveDate: '2024-01-15'
    }]);
  });

  it('preserves palette assignments through deletion and Undo after cycling past five Seasons', () => {
    const scheduleHistory = Array.from({ length: 7 }, (_, index) =>
      createRhythmSeason(
        'palette-delete-fixture',
        `2024-01-0${index + 1}`,
        { frequency: 'weekly', weekdays: [index as 0 | 1 | 2 | 3 | 4 | 5 | 6] },
        'morning'
      ));
    const scoring: RhythmScoringMetadata = {
      trackingStartDate: scheduleHistory[0]!.startDate,
      timeZone: 'UTC',
      scheduleHistory
    };
    const assignedPalette = rhythmSeasonPaletteAssignments(scheduleHistory);
    const currentSchedule = scheduleHistory.at(-1)!.schedule;
    const deletedIndex = 3;
    const deletion = deleteRhythmSeason(
      'palette-delete-fixture',
      currentSchedule,
      scoring,
      scheduleHistory[deletedIndex]!.id,
      []
    );

    expect(deletion.valid).toBe(true);
    if (!deletion.valid) return;
    expect(deletion.scoring.scheduleHistory.map(season => season.paletteToken)).toEqual([
      ...scheduleHistory
        .filter((_, index) => index !== deletedIndex)
        .map(season => assignedPalette.get(season.id))
    ]);
    const undo = {
      rhythmId: 'palette-delete-fixture',
      season: deletion.deletedSeason,
      index: deletion.index,
      expectedScoring: deletion.scoring,
      expectedSchedule: deletion.schedule,
      expectedCadence: 'Daily',
      expectedTimeLabel: 'Morning',
      expectedTimeOfDay: 'morning' as const,
      restoreSchedule: currentSchedule,
      restoreCadence: 'Daily',
      restoreTimeLabel: 'Morning' as const,
      restoreTimeOfDay: 'morning' as const,
      restoreTrackingStartDate: scoring.trackingStartDate,
      ...(deletion.restorePreviousSeason === undefined
        ? {}
        : { restorePreviousSeason: deletion.restorePreviousSeason })
    };
    const restored = restoreDeletedRhythmSeason(
      undo.rhythmId,
      deletion.schedule,
      deletion.scoring,
      undo.expectedCadence,
      undo.expectedTimeLabel,
      undo.expectedTimeOfDay,
      undo,
      []
    );

    expect(restored.valid).toBe(true);
    if (restored.valid) {
      expect(restored.scoring.scheduleHistory.map(season => season.paletteToken))
        .toEqual(scheduleHistory.map(season => assignedPalette.get(season.id)));
    }
  });
});
