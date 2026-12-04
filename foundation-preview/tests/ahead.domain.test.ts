import { describe, expect, it } from 'vitest';
import type { RhythmPreview } from '../src/domain/preview-data.ts';
import { selectFoundationRhythmScores } from '../src/domain/foundation-scoring.ts';
import {
  aheadRangeEndDate,
  planningStartDate,
  selectAhead
} from '../src/domain/ahead.ts';
import type { AheadRangeId } from '../src/domain/ahead.ts';
import {
  createRhythmDraft,
  rhythmDraftFrom,
  saveRhythmDraft,
  validateSavedRhythmsV61,
  validateSavedRhythmsV65
} from '../src/domain/rhythm-editor.ts';
import { createRhythmSeason } from '../src/domain/rhythm-seasons.ts';
import type { RhythmSchedule } from '../src/domain/rhythm-schedule.ts';
import { createDefaultTimeBlockSettings } from '../src/domain/time-blocks.ts';
import {
  createEmptyPreviewData,
  createPreviewEnvelope,
  parsePreviewBackup,
  PREVIEW_SCHEMA_VERSION
} from '../src/domain/preview-state.ts';

function rhythm(input: {
  id?: string;
  title?: string;
  startDate?: string;
  schedule?: RhythmSchedule;
  scheduleHistory?: Array<{ startDate: string; schedule: RhythmSchedule }>;
  planningLeadTime?: RhythmPreview['planningLeadTime'];
  personIds?: readonly string[];
} = {}): RhythmPreview {
  const id = input.id ?? 'ahead-rhythm';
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
    completionHistory: [],
    ...(input.planningLeadTime === undefined ? {} : { planningLeadTime: input.planningLeadTime }),
    ...(input.personIds === undefined ? {} : { personIds: input.personIds })
  };
}

function ahead(
  rhythms: readonly RhythmPreview[],
  options: {
    today?: string;
    now?: string;
    range?: AheadRangeId;
    timeZone?: string;
    people?: readonly { id: string; displayName: string }[];
  } = {}
) {
  const today = options.today ?? '2026-03-02';
  return selectAhead({
    rhythms,
    people: options.people ?? [],
    firstDate: today,
    range: options.range ?? 'four-weeks',
    evaluationInstant: new Date(options.now ?? `${today}T12:00:00.000Z`),
    localTimeZone: options.timeZone ?? 'UTC',
    timeBlockSettings: createDefaultTimeBlockSettings()
  });
}

describe('Survey Ahead selector', () => {
  it('uses rolling local calendar ranges with inclusive ends', () => {
    expect(aheadRangeEndDate('2026-03-02', 'four-weeks')).toBe('2026-03-29');
    expect(aheadRangeEndDate('2026-11-01', 'three-months')).toBe('2027-01-31');
    expect(aheadRangeEndDate('2026-03-02', 'one-year')).toBe('2027-03-01');
  });

  it('calculates preset and custom planning windows as local calendar dates', () => {
    expect(planningStartDate('2026-03-06', '3-days')).toBe('2026-03-03');
    expect(planningStartDate('2026-01-15', '1-week')).toBe('2026-01-08');
    expect(planningStartDate('2026-03-31', '1-month')).toBe('2026-02-28');
    expect(planningStartDate('2026-01-01', { kind: 'custom-days', days: 21 })).toBe('2025-12-11');
    expect(planningStartDate('2026-03-06', 'same-day')).toBe('2026-03-06');
    expect(planningStartDate('2026-03-06', undefined)).toBeNull();
  });

  it('puts a Friday Rhythm in Ready to plan on Tuesday with a three-day lead', () => {
    const result = ahead([
      rhythm({
        schedule: { frequency: 'weekly', weekdays: [5] },
        planningLeadTime: '3-days'
      })
    ], { today: '2026-03-03' });

    expect(result.readyToPlan[0]?.occurrences[0]).toMatchObject({
      date: '2026-03-06',
      planningStartDate: '2026-03-03',
      isReady: true
    });
  });

  it('opens monthly and quarterly planning on the correct boundaries', () => {
    const monthly = ahead([
      rhythm({
        id: 'monthly-double-date',
        startDate: '2026-01-08',
        schedule: { frequency: 'monthly', pattern: { kind: 'dayOfMonth', day: 15 } },
        planningLeadTime: '1-week'
      })
    ], { today: '2026-01-08' });
    expect(monthly.readyToPlan[0]?.occurrences[0]).toMatchObject({
      date: '2026-01-15',
      planningStartDate: '2026-01-08',
      isReady: true
    });

    const quarterly = ahead([
      rhythm({
        id: 'quarterly-getaway',
        schedule: {
          frequency: 'quarterly',
          monthInQuarter: 3,
          pattern: { kind: 'dayOfMonth', day: 31 }
        },
        planningLeadTime: '1-month'
      })
    ], { today: '2026-02-28', range: 'three-months' });
    expect(quarterly.readyToPlan[0]?.occurrences[0]).toMatchObject({
      date: '2026-03-31',
      periodLabel: 'This quarter',
      planningStartDate: '2026-02-28',
      isReady: true
    });
  });

  it('defaults Off to Coming later, exposes later dates, and reports unavailable schedule history', () => {
    const off = rhythm({ id: 'planning-off' });
    const missingHistory = rhythm({ id: 'missing-history' });
    delete missingHistory.scoring;
    const result = ahead([off, missingHistory]);

    expect(result.comingLater.find(plan => plan.rhythm.id === off.id)?.occurrences).toHaveLength(28);
    expect(result.comingLater.find(plan => plan.rhythm.id === off.id)?.occurrences[0])
      .toMatchObject({ planningStartDate: null, isReady: false });
    expect(result.comingLater.find(plan => plan.rhythm.id === missingHistory.id)?.unavailableReason)
      .toBe('Schedule history is unavailable.');
    expect(result.historyWarnings).toMatchObject([{ rhythmId: missingHistory.id }]);
  });

  it('uses historical schedule segments for future predictions and excludes archived Rhythms', () => {
    const edited = rhythm({
      id: 'edited-schedule',
      startDate: '2026-03-02',
      schedule: { frequency: 'daily' },
      scheduleHistory: [
        { startDate: '2026-03-02', schedule: { frequency: 'daily' } },
        { startDate: '2026-03-05', schedule: { frequency: 'weekly', weekdays: [4] } }
      ],
      planningLeadTime: 'same-day'
    });
    const archived = rhythm({ id: 'archived' });
    const result = selectAhead({
      rhythms: [edited, archived],
      people: [],
      archivedRhythmIds: new Set([archived.id]),
      firstDate: '2026-03-02',
      range: 'four-weeks',
      evaluationInstant: new Date('2026-03-02T12:00:00Z'),
      localTimeZone: 'UTC',
      timeBlockSettings: createDefaultTimeBlockSettings()
    });

    expect(result.readyToPlan[0]?.occurrences.slice(0, 4).map(occurrence => occurrence.date))
      .toEqual(['2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05']);
    expect(result.readyToPlan.map(plan => plan.rhythm.id)).toEqual([edited.id]);
  });

  it('uses the Rhythm scoring timezone for its local planning date', () => {
    const target = rhythm({
      schedule: { frequency: 'daily' },
      planningLeadTime: 'same-day'
    });
    target.scoring = {
      ...target.scoring!,
      timeZone: 'America/Los_Angeles'
    };
    target.createdTimeZone = 'America/Los_Angeles';
    const result = ahead([target], {
      today: '2026-03-03',
      now: '2026-03-03T02:00:00.000Z'
    });
    expect(result.readyToPlan[0]?.occurrences[0]?.date).toBe('2026-03-02');
  });

  it('does not change current score results when only preparation lead time changes', () => {
    const original = rhythm();
    const prepared = { ...original, planningLeadTime: '1-month' as const };
    const selection = (value: RhythmPreview) => selectFoundationRhythmScores(
      [value],
      [],
      new Set([value.id]),
      new Date('2026-03-05T12:00:00Z'),
      'UTC',
      createDefaultTimeBlockSettings()
    );
    expect(selection(prepared)).toEqual(selection(original));
  });

  it('keeps Person associations in the plan data', () => {
    const result = ahead([
      rhythm({ personIds: ['person-known', 'person-missing'] })
    ], { people: [{ id: 'person-known', displayName: 'Alex Lee' }] });
    expect(result.comingLater[0]).toMatchObject({
      people: [{ id: 'person-known', displayName: 'Alex Lee' }],
      unresolvedPersonCount: 1
    });
  });

  it('persists planning settings, defaults older Rhythms to Off, and reloads v60 records', () => {
    const saved = saveRhythmDraft([], {
      ...createRhythmDraft(),
      title: 'Plan a walk',
      planningLeadTime: '1-month'
    }, 'user-rhythm-84000000-0000-4000-8000-000000000033', 'create', {
      currentDate: '2026-03-02',
      deviceTimeZone: 'UTC'
    }).savedRhythms;
    expect(saved).toMatchObject([{ planningLeadTime: '1-month' }]);
    expect(validateSavedRhythmsV61(saved)).toBe(true);

    const data = createEmptyPreviewData();
    data.savedRhythms = saved!;
    data.surveyTab = 'ahead';
    const currentEnvelope = createPreviewEnvelope(data);
    expect(currentEnvelope.schemaVersion).toBe(PREVIEW_SCHEMA_VERSION);
    const reloaded = parsePreviewBackup(JSON.stringify(currentEnvelope), '2026-03-02');
    expect(reloaded.valid).toBe(true);
    if (!reloaded.valid) return;
    expect(reloaded.envelope.data.savedRhythms[0]?.planningLeadTime).toBe('1-month');
    expect(reloaded.envelope.data.surveyTab).toBe('ahead');

    const legacyData = {
      ...currentEnvelope.data,
      savedRhythms: currentEnvelope.data.savedRhythms.map(({ planningLeadTime: _planningLeadTime, ...rhythm }) => rhythm)
    };
    delete (legacyData as { surveyTab?: unknown }).surveyTab;
    const legacy = parsePreviewBackup(JSON.stringify({
      ...currentEnvelope,
      schemaVersion: 60,
      data: legacyData
    }), '2026-03-02');
    expect(legacy.valid).toBe(true);
    if (!legacy.valid) return;
    expect(legacy.sourceSchemaVersion).toBe(60);
    expect(legacy.envelope.data.surveyTab).toBe('review');
    expect(legacy.envelope.data.savedRhythms[0]?.planningLeadTime).toBeUndefined();
  });

  it('round-trips priority intervals, preserves them through Rhythm edits, and accepts schema 64 without priority', () => {
    const rhythmId = 'user-rhythm-84000000-0000-4000-8000-000000000034';
    const saved = saveRhythmDraft([], {
      ...createRhythmDraft(),
      title: 'Priority sample'
    }, rhythmId, 'create', {
      currentDate: '2026-03-02',
      deviceTimeZone: 'UTC'
    }).savedRhythms!;
    saved[0]!.priority = { startDate: '2026-03-02', endDateExclusive: '2026-03-09' };
    expect(validateSavedRhythmsV65(saved)).toBe(true);

    const editedDraft = rhythmDraftFrom(
      { ...saved[0]!, automation: 'manual', status: 'Not confirmed' },
      saved[0]!.categoryIds
    );
    const edited = saveRhythmDraft(saved, editedDraft, rhythmId, 'edit', {
      currentDate: '2026-03-02',
      deviceTimeZone: 'UTC'
    }).savedRhythms;
    expect(edited?.[0]?.priority).toEqual(saved[0]!.priority);

    const currentEnvelope = createPreviewEnvelope({
      ...createEmptyPreviewData(),
      savedRhythms: edited!
    });
    const current = parsePreviewBackup(JSON.stringify(currentEnvelope), '2026-03-02');
    expect(current.valid).toBe(true);
    if (!current.valid) return;
    expect(current.envelope.data.savedRhythms[0]?.priority).toEqual(saved[0]!.priority);

    const schema64 = parsePreviewBackup(JSON.stringify({
      ...currentEnvelope,
      schemaVersion: 64,
      data: {
        ...currentEnvelope.data,
        savedRhythms: currentEnvelope.data.savedRhythms.map(({ priority: _priority, ...record }) => record)
      }
    }), '2026-03-02');
    expect(schema64.valid).toBe(true);
    if (!schema64.valid) return;
    expect(schema64.envelope.data.savedRhythms[0]?.priority).toBeUndefined();

    const invalid = [{ ...saved[0]!, priority: { startDate: '2026-03-09', endDateExclusive: '2026-03-02' } }];
    expect(validateSavedRhythmsV65(invalid)).toBe(false);
  });
});
