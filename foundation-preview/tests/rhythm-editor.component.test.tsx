import { describe, expect, it } from 'vitest';
import { foundationCatalogue, todayRhythms } from '../src/domain/preview-data.ts';
import type { RhythmPreview } from '../src/domain/preview-data.ts';
import { defaultCategoryPreferences } from '../src/domain/category-availability.ts';
import {
  activeTodayRhythms,
  archiveRhythmId,
  archivedTodayRhythms,
  isEditableRhythmId,
  normalizeRhythmPersonIds,
  resolveTodayRhythms,
  resolveSavedTodayRhythms,
  rhythmDraftFrom,
  rhythmsForCategory,
  restoreRhythmId,
  saveRhythmDraft,
  updateRhythmDraftFitnessActivity,
  validateRhythmDraft,
  validateSavedRhythms,
  validateSavedRhythmsV53
} from '../src/domain/rhythm-editor.ts';
import type { RhythmDraft } from '../src/domain/rhythm-editor.ts';
import type { SavedRhythm } from '../src/domain/rhythm-editor.ts';
import type { RhythmSchedule, RhythmScoringMetadata } from '../src/domain/rhythm-schedule.ts';
import {
  createRhythmSeason,
  createUnknownRhythmSeason,
  rhythmSeasonPaletteForOrdinal
} from '../src/domain/rhythm-seasons.ts';

const validDraft: RhythmDraft = {
  title: 'Walk after lunch',
  description: 'A short synthetic example.',
  cadence: 'Every day.',
  timeLabel: 'Afternoon',
  schedule: { frequency: 'daily' },
  personIds: ['sample-person-avery'],
  categoryIds: ['marriage'],
  primaryFoundationId: 'connection',
  secondaryFoundationIds: []
};

function previewRhythmFromSaved(rhythm: SavedRhythm): RhythmPreview {
  return { ...rhythm, automation: 'manual', status: 'Not confirmed' };
}

describe('synthetic Rhythm editor domain', () => {
  it('persists new-Rhythm defaults and explicit choices while leaving existing unset Rhythms opt-in', () => {
    const newRhythmId = 'user-rhythm-84000000-0000-4000-8000-000000000033';
    const newRhythm = saveRhythmDraft([], {
      ...validDraft,
      personIds: ['sample-person-avery'],
      alsoLogConnection: true,
      alsoLogConnectionExplicit: false
    }, newRhythmId, 'create').savedRhythms?.[0];
    expect(newRhythm?.alsoLogConnection).toBe(true);

    const removedPeople = rhythmDraftFrom(previewRhythmFromSaved(newRhythm!), newRhythm!.categoryIds);
    removedPeople.personIds = [];
    const savedWithoutPeople = saveRhythmDraft(
      [newRhythm!],
      removedPeople,
      newRhythmId,
      'edit'
    ).savedRhythms?.[0];
    expect(savedWithoutPeople?.alsoLogConnection).toBe(true);

    const readdedPeople = rhythmDraftFrom(
      previewRhythmFromSaved(savedWithoutPeople!),
      savedWithoutPeople!.categoryIds
    );
    readdedPeople.personIds = ['sample-person-avery'];
    const savedAgain = saveRhythmDraft(
      [savedWithoutPeople!],
      readdedPeople,
      newRhythmId,
      'edit'
    ).savedRhythms?.[0];
    expect(savedAgain?.alsoLogConnection).toBe(true);

    const explicitOff = rhythmDraftFrom(previewRhythmFromSaved(savedAgain!), savedAgain!.categoryIds);
    explicitOff.alsoLogConnection = false;
    explicitOff.alsoLogConnectionExplicit = true;
    explicitOff.personIds = [];
    const savedOff = saveRhythmDraft(
      [savedAgain!],
      explicitOff,
      newRhythmId,
      'edit'
    ).savedRhythms?.[0];
    expect(savedOff?.alsoLogConnection).toBe(false);

    const existingId = 'user-rhythm-84000000-0000-4000-8000-000000000034';
    const existingUnset = saveRhythmDraft([], {
      ...validDraft,
      personIds: [],
      alsoLogConnection: false,
      alsoLogConnectionExplicit: false
    }, existingId, 'create').savedRhythms?.[0];
    const editExisting = rhythmDraftFrom(
      previewRhythmFromSaved(existingUnset!),
      existingUnset!.categoryIds
    );
    editExisting.personIds = ['sample-person-avery'];
    const savedExisting = saveRhythmDraft(
      [existingUnset!],
      editExisting,
      existingId,
      'edit'
    ).savedRhythms?.[0];
    expect(savedExisting?.alsoLogConnection).toBeUndefined();
  });

  it('saves explicit None under each Health Foundation and preserves existing Foundation links', () => {
    const foundationIds = [
      'health-strength',
      'health-cardio',
      'health-weight',
      'health-flexibility'
    ] as const;
    const savedRhythms = foundationIds.map((foundationId, index) => {
      const saved = saveRhythmDraft([], {
        ...validDraft,
        title: `Regular Rhythm ${index + 1}`,
        personIds: [],
        categoryIds: ['health'],
        primaryFoundationId: foundationId,
        secondaryFoundationIds: [],
        healthLogCapability: 'none'
      }, `user-rhythm-84000000-0000-4000-8000-${String(index + 41).padStart(12, '0')}`, 'create')
        .savedRhythms?.[0];
      expect(saved?.healthLogCapability).toBe('none');
      expect(saved?.primaryFoundationId).toBe(foundationId);
      return saved!;
    });

    expect(validateSavedRhythmsV53(savedRhythms)).toBe(true);
    const changedToNone = updateRhythmDraftFitnessActivity({
      ...validDraft,
      categoryIds: ['health'],
      healthLogCapability: 'cardio',
      healthRunTarget: { distance: 5, unit: 'km' },
      primaryFoundationId: 'health-cardio',
      secondaryFoundationIds: ['health-weight']
    }, 'none');
    expect(changedToNone.healthLogCapability).toBe('none');
    expect(changedToNone.healthRunTarget).toBeNull();
    expect(changedToNone.primaryFoundationId).toBe('health-cardio');
    expect(changedToNone.secondaryFoundationIds).toEqual(['health-weight']);

    const legacy: SavedRhythm = {
      ...savedRhythms[0]!,
      id: 'user-rhythm-84000000-0000-4000-8000-000000000091'
    };
    delete legacy.healthLogCapability;
    expect(rhythmDraftFrom(previewRhythmFromSaved(legacy), ['health']).healthLogCapability).toBeUndefined();
  });

  it('requires matching Foundations per Foundation-backed category while tolerating legacy records', () => {
    const faithPractice = foundationCatalogue.find(foundation =>
      foundation.categoryId === 'faith'
      && foundation.lifecycle === 'active'
      && foundation.capabilities.rhythms
    )!;
    const faithDraft: RhythmDraft = {
      ...validDraft,
      categoryIds: ['faith'],
      primaryFoundationId: null,
      secondaryFoundationIds: []
    };
    expect(validateRhythmDraft(faithDraft).foundationIds)
      .toBe('Choose a Foundation to include this Rhythm in Faith Health.');
    expect(validateRhythmDraft({
      ...faithDraft,
      primaryFoundationId: faithPractice.id
    })).toEqual({});
    expect(validateRhythmDraft({
      ...faithDraft,
      primaryFoundationId: 'connection'
    }).foundationIds).toBe('Assign the Marriage category or unlink these Foundation links: Connection.');

    const multipleCategories: RhythmDraft = {
      ...faithDraft,
      categoryIds: ['faith', 'marriage'],
      primaryFoundationId: faithPractice.id
    };
    expect(validateRhythmDraft(multipleCategories).foundationIds)
      .toBe('Choose a Foundation for Marriage to include this Rhythm in Marriage Health.');
    expect(validateRhythmDraft({
      ...multipleCategories,
      secondaryFoundationIds: ['connection']
    })).toEqual({});
    expect(validateRhythmDraft({
      ...faithDraft,
      categoryIds: ['health']
    }).foundationIds).toBe('Choose a Foundation for Health & Fitness to include this Rhythm in Health & Fitness scoring.');
    expect(validateRhythmDraft({
      ...faithDraft,
      categoryIds: ['health'],
      primaryFoundationId: 'health-strength'
    })).toEqual({});

    const legacy: SavedRhythm = {
      id: 'user-rhythm-33333333-3333-4333-8333-333333333333',
      title: 'Legacy Faith rhythm',
      cadence: 'Daily',
      timeLabel: 'Morning',
      personIds: [],
      categoryIds: ['faith']
    };
    expect(validateSavedRhythms([legacy])).toBe(true);
    const loaded = resolveTodayRhythms([legacy]).find(rhythm => rhythm.id === legacy.id)!;
    expect(loaded.categoryIds).toEqual(['faith']);
    const legacyDraft = rhythmDraftFrom(loaded, legacy.categoryIds);
    expect(saveRhythmDraft([legacy], legacyDraft, legacy.id, 'edit').errors.foundationIds)
      .toBe('Choose a Foundation to include this Rhythm in Faith Health.');
    expect(saveRhythmDraft([legacy], {
      ...legacyDraft,
      primaryFoundationId: faithPractice.id
    }, legacy.id, 'edit').errors).toEqual({});

    const linkedLegacy = { ...legacy, primaryFoundationId: faithPractice.id };
    const linkedResolved = resolveTodayRhythms([linkedLegacy])
      .find(rhythm => rhythm.id === linkedLegacy.id)!;
    const linkedDraft = rhythmDraftFrom(linkedResolved, linkedLegacy.categoryIds);
    const preferences = { ...defaultCategoryPreferences, faith: false };
    const preserved = saveRhythmDraft(
      [linkedLegacy],
      { ...linkedDraft, title: 'Updated legacy Faith rhythm' },
      linkedLegacy.id,
      'edit',
      undefined,
      undefined,
      { categoryPreferences: preferences }
    );
    expect(preserved.errors).toEqual({});
    expect(preserved.savedRhythms?.[0]).toMatchObject({
      categoryIds: ['faith'],
      primaryFoundationId: faithPractice.id
    });
  });

  it('validates title, description, cadence, time, and identity associations', () => {
    expect(validateRhythmDraft({ ...validDraft })).toEqual({});
    expect(validateRhythmDraft({
      ...validDraft,
      title: '  ',
      description: 'x'.repeat(1001),
      cadence: '',
      timeLabel: 'Overnight',
      personIds: ['not-a-synthetic-person'],
      categoryIds: ['not-a-category']
    } as unknown as RhythmDraft, undefined, [
      'sample-person-avery',
      'sample-person-morgan',
      'sample-person-jordan'
    ])).toMatchObject({
      title: expect.any(String),
      description: expect.any(String),
      cadence: expect.any(String),
      timeLabel: expect.any(String),
      personIds: expect.any(String),
      categoryIds: expect.any(String)
    });
  });

  it('distinguishes repeated and unavailable imported People IDs from category/Foundation errors', () => {
    const amy = 'legacy-person-amy-01' as const;
    const knownPersonIds = [amy, 'legacy-person-amy-02'];
    expect(normalizeRhythmPersonIds([amy, amy, knownPersonIds[1]!]))
      .toEqual([amy, knownPersonIds[1]]);
    expect(validateRhythmDraft({
      ...validDraft,
      personIds: [amy, amy]
    }, foundationCatalogue, knownPersonIds).personIds)
      .toBe('Repeated People references must be resolved in Choose people.');

    const unavailable = validateRhythmDraft({
      ...validDraft,
      personIds: [amy, 'retired-person-id'],
      categoryIds: ['faith'],
      primaryFoundationId: null,
      secondaryFoundationIds: []
    }, foundationCatalogue, knownPersonIds);
    expect(unavailable).toMatchObject({
      personIds: 'One or more selected people are unavailable. Open Choose people to remove or resolve these references.',
      foundationIds: expect.stringContaining('Choose a Foundation')
    });
    expect(unavailable.personIds).not.toContain('at most once');
  });

  it('creates a stable namespaced identity and resolves its category and people associations', () => {
    const id = 'user-rhythm-11111111-1111-4111-8111-111111111111';
    const result = saveRhythmDraft([], { ...validDraft }, id, 'create');
    expect(result.errors).toEqual({});
    expect(result.savedRhythms?.[0]).toEqual({
      id,
      ...validDraft,
      timeOfDay: 'afternoon'
    });
    expect(isEditableRhythmId(id)).toBe(true);
    const resolved = resolveTodayRhythms(result.savedRhythms ?? []);
    expect(resolved.at(-1)).toMatchObject({
      id,
      title: validDraft.title,
      personIds: ['sample-person-avery'],
      categoryIds: ['marriage'],
      automation: 'manual',
      status: 'Due today'
    });
    expect(rhythmsForCategory(resolved, 'marriage').map(rhythm => rhythm.id)).toEqual([id]);
  });

  it('resolves only explicitly saved Rhythms for authenticated account views', () => {
    expect(resolveSavedTodayRhythms([])).toEqual([]);
    expect(resolveTodayRhythms([]).map(rhythm => rhythm.id))
      .toEqual(todayRhythms.map(rhythm => rhythm.id));

    const fixture = todayRhythms[0]!;
    const savedFixture: SavedRhythm = {
      id: fixture.id,
      title: 'Saved built-in Rhythm',
      cadence: 'Daily',
      timeLabel: 'Morning',
      personIds: [],
      categoryIds: ['faith']
    };
    expect(resolveSavedTodayRhythms([savedFixture])).toMatchObject([
      { id: fixture.id, title: 'Saved built-in Rhythm' }
    ]);
  });

  it('edits an existing fixture with the same identity and overlays only editable fields', () => {
    const fixture = todayRhythms[0]!;
    const edit = { ...validDraft, title: 'Prayer together' };
    const result = saveRhythmDraft([], edit, fixture.id, 'edit');
    expect(result.errors).toEqual({});
    const resolved = resolveTodayRhythms(result.savedRhythms ?? []);
    expect(resolved[0]).toMatchObject({
      id: fixture.id,
      title: edit.title,
      cadence: edit.cadence,
      timeLabel: edit.timeLabel,
      automation: fixture.automation,
      status: fixture.status,
      description: edit.description
    });
    expect(resolved[0]?.completionHistory).toBe(fixture.completionHistory);
    expect(resolved[0]?.illustrativeScore).toBe(fixture.illustrativeScore);
  });

  it('preserves v4 schedule and Personal metadata while editing through the unchanged form fields', () => {
    const id = 'user-rhythm-11111111-1111-4111-8111-111111111111';
    const existing = {
      id,
      title: 'Structured weekly',
      cadence: 'Weekly',
      timeLabel: 'Morning' as const,
      timeOfDay: 'morning' as const,
      schedule: { frequency: 'weekly' as const, weekdays: [1, 3] as (1 | 3)[] },
      personal: true,
      personIds: ['sample-person-avery' as const],
      categoryIds: ['marriage' as const]
    };
    const result = saveRhythmDraft([existing], {
      ...validDraft,
      title: 'Updated title',
      schedule: existing.schedule,
      originalSchedule: existing.schedule,
      scheduleEditing: true
    }, id, 'edit');
    expect(result.errors).toEqual({});
    expect(result.savedRhythms?.[0]).toMatchObject({
      id,
      title: 'Updated title',
      schedule: existing.schedule,
      personal: true,
      timeOfDay: 'afternoon'
    });
  });

  it('refuses duplicate custom IDs, missing edit targets, and immutable Marriage examples', () => {
    const id = 'user-rhythm-11111111-1111-4111-8111-111111111111';
    const created = saveRhythmDraft([], { ...validDraft }, id, 'create').savedRhythms!;
    expect(saveRhythmDraft(created, { ...validDraft }, id, 'create').savedRhythms).toBeUndefined();
    expect(saveRhythmDraft([], { ...validDraft }, id, 'edit').savedRhythms).toBeUndefined();
    expect(isEditableRhythmId('sample-marriage-prayer')).toBe(false);
    expect(isEditableRhythmId('sample-transfer')).toBe(false);
    expect(validateSavedRhythms([
      { id, ...validDraft },
      { id, ...validDraft }
    ])).toBe(false);
  });

  it('initializes the editor from existing metadata without regenerating identity or associations', () => {
    const fixture = todayRhythms[1]!;
    expect(rhythmDraftFrom(fixture)).toEqual({
      title: fixture.title,
      description: fixture.description,
      cadence: fixture.cadence,
      timeLabel: fixture.timeLabel,
      personIds: fixture.personIds,
      categoryIds: [],
      schedule: { frequency: 'daily' },
      originalSchedule: { frequency: 'daily' },
      scheduleEditing: false,
      alsoLogConnection: false,
      planningLeadTime: null
    });
  });

  it('uses the supported effective schedule without persisting an unchanged legacy fallback', () => {
    const fixture = todayRhythms[1]!;
    expect(fixture.schedule).toBeUndefined();
    const draft = rhythmDraftFrom(fixture);
    expect(draft.schedule).toEqual({ frequency: 'daily' });
    expect(draft.originalSchedule).toEqual({ frequency: 'daily' });

    const saved = saveRhythmDraft([], {
      ...draft,
      title: 'Updated without changing frequency'
    }, fixture.id, 'edit');
    expect(saved.errors).toEqual({});
    expect(saved.savedRhythms?.[0]?.schedule).toBeUndefined();
  });

  it('uses the active Season schedule and time of day as the editor effective values', () => {
    const id = 'user-rhythm-123e4567-e89b-42d3-a456-426614174000';
    const historicalSchedule = { frequency: 'daily' as const };
    const activeSchedule = {
      frequency: 'quarterly' as const,
      monthInQuarter: 2 as const,
      pattern: { kind: 'ordinalWeekday' as const, ordinal: 2 as const, weekday: 3 as const },
      endDate: '2027-12-31'
    };
    const rhythm = {
      ...todayRhythms[0]!,
      id,
      cadence: 'Daily',
      schedule: historicalSchedule,
      scoring: {
        trackingStartDate: '2026-01-01',
        timeZone: 'UTC',
        scheduleHistory: [
          createRhythmSeason(id, '2026-01-01', historicalSchedule, 'anytime'),
          createRhythmSeason(id, '2026-06-01', activeSchedule, 'early-morning')
        ]
      }
    };

    const draft = rhythmDraftFrom(rhythm, [], '2026-10-28');
    expect(draft.schedule).toEqual(activeSchedule);
    expect(draft.originalSchedule).toEqual(activeSchedule);
    expect(draft.timeLabel).toBe('Early morning');
  });

  it('does not infer a schedule from a descriptive cadence or an unknown active Season', () => {
    const descriptive = { ...todayRhythms[2]!, cadence: '3 times a week' };
    const descriptiveDraft = rhythmDraftFrom(descriptive);
    expect(descriptiveDraft.schedule).toBeUndefined();
    expect(descriptiveDraft.originalSchedule).toBeUndefined();
    expect(descriptiveDraft.scheduleEditing).toBe(true);

    const id = 'user-rhythm-123e4567-e89b-42d3-a456-426614174000';
    const rhythm = {
      ...todayRhythms[0]!,
      id,
      cadence: 'Daily',
      schedule: { frequency: 'daily' as const },
      scoring: {
        trackingStartDate: '2026-01-01',
        timeZone: 'UTC',
        scheduleHistory: [createUnknownRhythmSeason(id, '2026-01-01', 'Daily')]
      }
    };
    const unknownSeasonDraft = rhythmDraftFrom(rhythm, [], '2026-10-28');
    expect(unknownSeasonDraft.schedule).toBeUndefined();
    expect(unknownSeasonDraft.originalSchedule).toBeUndefined();
    expect(unknownSeasonDraft.scheduleEditing).toBe(true);
  });

  it('keeps creation and scoring metadata out of an unconfirmed draft', () => {
    const fixture = {
      ...todayRhythms.find(rhythm => rhythm.cadence === 'Daily')!,
      schedule: { frequency: 'daily' as const }
    };
    const draft = rhythmDraftFrom(fixture);
    expect(draft).toMatchObject({
      schedule: { frequency: 'daily' }
    });
    expect(draft.originalScoring).toBeUndefined();
  });

  it('stores a known creation time-block boundary for a new structured Rhythm', () => {
    const id = 'user-rhythm-22222222-2222-4222-8222-222222222222';
    const schedule = { frequency: 'weekly' as const, weekdays: [1, 3] as (1 | 3)[] };
    const result = saveRhythmDraft([], {
      ...validDraft,
      schedule,
      scheduleEditing: true
    }, id, 'create', {
      currentDate: '2026-10-23',
      deviceTimeZone: 'UTC',
      createdLocalTime: '18:15',
      createdDueTime: '18:00'
    });
    expect(result.errors).toEqual({});
    expect(result.savedRhythms?.[0]?.scoring).toEqual({
      trackingStartDate: '2026-10-23',
      timeZone: 'UTC',
      scheduleHistory: [
        createRhythmSeason(
          id,
          '2026-10-23',
          schedule,
          undefined,
          undefined,
          rhythmSeasonPaletteForOrdinal(0)
        )
      ]
    });
    expect(result.savedRhythms?.[0]).toMatchObject({
      createdLocalDate: '2026-10-23',
      createdTimeZone: 'UTC',
      createdLocalTime: '18:15',
      createdDueTime: '18:00',
      dailyBackfillAllowed: true
    });
  });

  it('updates the initial schedule before dated history without adding a Season', () => {
    const id = 'user-rhythm-33333333-3333-4333-8333-333333333333';
    const initialSchedule = { frequency: 'daily' as const };
    const nextSchedule = { frequency: 'weekly' as const, weekdays: [2, 4] as (2 | 4)[] };
    const initialSeason = {
      ...createRhythmSeason(id, '2026-10-01', initialSchedule),
      name: 'A user label',
      note: 'Kept as metadata.'
    };
    const existing = {
      id,
      title: 'Schedule before history',
      cadence: 'Daily',
      timeLabel: 'Anytime' as const,
      timeOfDay: 'anytime' as const,
      personIds: [],
      categoryIds: [],
      schedule: initialSchedule,
      scoring: {
        trackingStartDate: '2026-10-01',
        timeZone: 'UTC',
        scheduleHistory: [initialSeason]
      }
    };
    const result = saveRhythmDraft([existing], {
      ...validDraft,
      originalSchedule: initialSchedule,
      originalScoring: existing.scoring,
      schedule: nextSchedule,
      scheduleEditing: true
    }, id, 'edit', {
      currentDate: '2026-10-20',
      deviceTimeZone: 'UTC',
      hasDatedCompletionHistory: false
    });

    expect(result.errors).toEqual({});
    expect(result.savedRhythms?.[0]?.schedule).toEqual(nextSchedule);
    expect(result.savedRhythms?.[0]?.scoring?.scheduleHistory).toEqual([
      { ...initialSeason, schedule: nextSchedule }
    ]);
  });

  it('preserves the prior schedule and appends a Season after dated history exists', () => {
    const id = 'user-rhythm-44444444-4444-4444-8444-444444444444';
    const initialSchedule = { frequency: 'daily' as const };
    const nextSchedule = { frequency: 'weekly' as const, weekdays: [2, 4] as (2 | 4)[] };
    const initialSeason = createRhythmSeason(
      id,
      '2026-10-01',
      initialSchedule,
      undefined,
      undefined,
      rhythmSeasonPaletteForOrdinal(0)
    );
    const existing = {
      id,
      title: 'Schedule with history',
      cadence: 'Daily',
      timeLabel: 'Anytime' as const,
      timeOfDay: 'anytime' as const,
      personIds: [],
      categoryIds: [],
      schedule: initialSchedule,
      scoring: {
        trackingStartDate: '2026-10-01',
        timeZone: 'UTC',
        scheduleHistory: [initialSeason]
      }
    };
    const result = saveRhythmDraft([existing], {
      ...validDraft,
      originalSchedule: initialSchedule,
      originalScoring: existing.scoring,
      schedule: nextSchedule,
      scheduleEditing: true
    }, id, 'edit', {
      currentDate: '2026-10-20',
      deviceTimeZone: 'UTC',
      hasDatedCompletionHistory: true
    });

    expect(result.errors).toEqual({});
    expect(result.savedRhythms?.[0]?.scoring?.scheduleHistory).toEqual([
      initialSeason,
      createRhythmSeason(
        id,
        '2026-10-20',
        nextSchedule,
        undefined,
        undefined,
        rhythmSeasonPaletteForOrdinal(1)
      )
    ]);
  });

  it('assigns newly appended Seasons the next chronological palette token and cycles after five', () => {
    const id = 'user-rhythm-55555555-5555-4555-8555-555555555555';
    let schedule: RhythmSchedule = { frequency: 'daily' };
    let scoring: RhythmScoringMetadata = {
      trackingStartDate: '2026-10-01',
      timeZone: 'UTC',
      scheduleHistory: [
        createRhythmSeason(
          id,
          '2026-10-01',
          schedule,
          undefined,
          undefined,
          rhythmSeasonPaletteForOrdinal(0)
        )
      ]
    };
    let savedRhythms: SavedRhythm[] = [{
      id,
      title: 'Palette history',
      cadence: 'Daily',
      timeLabel: 'Anytime' as const,
      timeOfDay: 'anytime' as const,
      personIds: [],
      categoryIds: [],
      schedule,
      scoring
    }];
    const expectedTokens = ['fern', 'sage', 'sky', 'ocean', 'plum', 'fern', 'sage'];

    for (let ordinal = 1; ordinal < expectedTokens.length; ordinal += 1) {
      const nextSchedule = {
        frequency: 'weekly' as const,
        weekdays: [ordinal % 7 as 0 | 1 | 2 | 3 | 4 | 5 | 6]
      };
      const date = `2026-10-${String(ordinal + 1).padStart(2, '0')}`;
      const result = saveRhythmDraft(savedRhythms, {
        ...validDraft,
        originalSchedule: schedule,
        originalScoring: scoring,
        schedule: nextSchedule,
        scheduleEditing: true
      }, id, 'edit', {
        currentDate: date,
        deviceTimeZone: 'UTC',
        hasDatedCompletionHistory: true
      });

      expect(result.errors).toEqual({});
      savedRhythms = result.savedRhythms!;
      scoring = savedRhythms[0]!.scoring!;
      schedule = nextSchedule;
      expect(scoring.scheduleHistory.at(-1)?.paletteToken).toBe(expectedTokens[ordinal]);
    }
    expect(scoring.scheduleHistory.map(season => season.paletteToken)).toEqual(expectedTokens);
  });

  it('keeps the sample Daily cadence as the known earlier Season when its schedule is first structured', () => {
    const fixture = todayRhythms.find(rhythm => rhythm.id === 'sample-connect')!;
    const initialSchedule = { frequency: 'daily' as const };
    const nextSchedule = { frequency: 'weekly' as const, weekdays: [1, 3, 5] as (1 | 3 | 5)[] };
    const result = saveRhythmDraft([], {
      ...rhythmDraftFrom(fixture),
      schedule: nextSchedule,
      scheduleEditing: true
    }, fixture.id, 'edit', {
      currentDate: '2026-10-25',
      deviceTimeZone: 'UTC',
      hasDatedCompletionHistory: true,
      earliestDatedCompletionDate: '2026-10-17'
    });

    expect(result.errors).toEqual({});
    expect(result.savedRhythms?.[0]).toMatchObject({
      id: 'sample-connect',
      schedule: nextSchedule,
      cadence: 'Every week on Monday, Wednesday, and Friday.',
      scoring: {
        trackingStartDate: '2026-10-17',
        timeZone: 'UTC',
        scheduleHistory: [
          createRhythmSeason(
            'sample-connect',
            '2026-10-17',
            initialSchedule,
            undefined,
            undefined,
            rhythmSeasonPaletteForOrdinal(0)
          ),
          createRhythmSeason(
            'sample-connect',
            '2026-10-25',
            nextSchedule,
            undefined,
            undefined,
            rhythmSeasonPaletteForOrdinal(1)
          )
        ]
      }
    });
  });

  it('stores a Season name when first structuring schedule history from a sample rhythm', () => {
    const fixture = todayRhythms.find(rhythm => rhythm.id === 'sample-connect')!;
    const result = saveRhythmDraft([], {
      ...rhythmDraftFrom(fixture),
      schedule: { frequency: 'weekly', weekdays: [1, 3, 5] },
      scheduleEditing: true,
      seasonName: 'Evening connection'
    }, fixture.id, 'edit', {
      currentDate: '2026-10-25',
      deviceTimeZone: 'UTC',
      hasDatedCompletionHistory: true,
      earliestDatedCompletionDate: '2026-10-17'
    });

    expect(result.errors).toEqual({});
    expect(result.savedRhythms?.[0]?.scoring?.scheduleHistory).toHaveLength(2);
    expect(result.savedRhythms?.[0]?.scoring?.scheduleHistory[1])
      .toMatchObject({ kind: 'scheduled', name: 'Evening connection' });
  });

  it('preserves an existing active Season name by default and clears it only when explicitly blanked', () => {
    const id = 'user-rhythm-55555555-5555-4555-8555-555555555555';
    const previousSchedule = { frequency: 'daily' as const };
    const currentSchedule = { frequency: 'weekly' as const, weekdays: [2] as (2)[] };
    const season = {
      ...createRhythmSeason(id, '2026-10-25', currentSchedule),
      name: 'Evening connection'
    };
    const existing = {
      id,
      title: 'Named current Season',
      cadence: 'Every Tuesday.',
      timeLabel: 'Anytime' as const,
      timeOfDay: 'anytime' as const,
      personIds: [],
      categoryIds: [],
      schedule: currentSchedule,
      scoring: {
        trackingStartDate: '2026-10-01',
        timeZone: 'UTC',
        scheduleHistory: [
          createRhythmSeason(id, '2026-10-01', previousSchedule),
          season
        ]
      }
    };
    const baseDraft = {
      ...validDraft,
      originalSchedule: currentSchedule,
      originalScoring: existing.scoring,
      schedule: { frequency: 'weekly' as const, weekdays: [4] as (4)[] },
      scheduleEditing: true
    };
    const context = {
      currentDate: '2026-10-25',
      deviceTimeZone: 'UTC',
      hasDatedCompletionHistory: true
    };
    const preserved = saveRhythmDraft([existing], baseDraft, id, 'edit', context);
    const cleared = saveRhythmDraft([existing], {
      ...baseDraft,
      seasonName: ''
    }, id, 'edit', context);

    const preservedActive = preserved.savedRhythms?.[0]?.scoring?.scheduleHistory.at(-1);
    expect(preservedActive?.kind === 'scheduled' ? preservedActive.name : undefined)
      .toBe('Evening connection');
    expect(cleared.savedRhythms?.[0]?.scoring?.scheduleHistory.at(-1)).not.toHaveProperty('name');
    expect(rhythmDraftFrom({
      ...todayRhythms[0]!,
      ...existing,
      schedule: currentSchedule,
      scoring: existing.scoring
    }).seasonName).toBe('Evening connection');
  });

  it('replaces same-day schedule changes without duplicating the boundary and ignores cosmetic edits', () => {
    const id = 'user-rhythm-55555555-5555-4555-8555-555555555555';
    const schedule = { frequency: 'daily' as const };
    const initialSeason = createRhythmSeason(id, '2026-10-20', schedule);
    const existing = {
      id,
      title: 'Existing rhythm',
      cadence: 'Daily',
      timeLabel: 'Anytime' as const,
      timeOfDay: 'anytime' as const,
      personIds: [],
      categoryIds: [],
      schedule,
      scoring: {
        trackingStartDate: '2026-10-20',
        timeZone: 'UTC',
        scheduleHistory: [initialSeason]
      }
    };
    const cosmetic = saveRhythmDraft([existing], {
      ...validDraft,
      title: 'Cosmetic title edit',
      originalSchedule: schedule,
      originalScoring: existing.scoring,
      schedule,
      scheduleEditing: true
    }, id, 'edit', { currentDate: '2026-10-20', deviceTimeZone: 'UTC', hasDatedCompletionHistory: true });
    expect(cosmetic.savedRhythms?.[0]?.scoring?.scheduleHistory).toEqual([initialSeason]);

    const changedSchedule = { frequency: 'weekly' as const, weekdays: [2] as 2[] };
    const sameDay = saveRhythmDraft([existing], {
      ...validDraft,
      originalSchedule: schedule,
      originalScoring: existing.scoring,
      schedule: changedSchedule,
      scheduleEditing: true
    }, id, 'edit', { currentDate: '2026-10-20', deviceTimeZone: 'UTC', hasDatedCompletionHistory: true });
    expect(sameDay.savedRhythms?.[0]?.scoring?.scheduleHistory).toEqual([
      { ...initialSeason, schedule: changedSchedule }
    ]);
  });

  it('preserves an honest unknown period when backdated logs precede a same-day schedule replacement', () => {
    const id = 'user-rhythm-66666666-6666-4666-8666-666666666666';
    const schedule = { frequency: 'weekly' as const, weekdays: [1] as 1[] };
    const initialSeason = createRhythmSeason(id, '2026-10-25', schedule);
    const existing = {
      id,
      title: 'Backdated history',
      cadence: 'Every week on Monday',
      timeLabel: 'Anytime' as const,
      timeOfDay: 'anytime' as const,
      personIds: [],
      categoryIds: [],
      schedule,
      scoring: {
        trackingStartDate: '2026-10-25',
        timeZone: 'UTC',
        scheduleHistory: [initialSeason]
      }
    };
    const changedSchedule = { frequency: 'weekly' as const, weekdays: [4] as 4[] };
    const result = saveRhythmDraft([existing], {
      ...validDraft,
      originalSchedule: schedule,
      originalScoring: existing.scoring,
      schedule: changedSchedule,
      scheduleEditing: true
    }, id, 'edit', {
      currentDate: '2026-10-25',
      deviceTimeZone: 'UTC',
      hasDatedCompletionHistory: true,
      earliestDatedCompletionDate: '2026-10-05'
    });

    expect(result.errors).toEqual({});
    expect(result.savedRhythms?.[0]?.scoring?.scheduleHistory).toEqual([
      createUnknownRhythmSeason(id, '2026-10-05'),
      { ...initialSeason, schedule: changedSchedule }
    ]);
    expect(result.savedRhythms?.[0]?.scoring?.trackingStartDate).toBe('2026-10-25');
    expect(result.savedRhythms?.[0]?.schedule).toEqual(changedSchedule);
  });

  it('requires an ambiguous legacy frequency to be resolved before saving unrelated edits', () => {
    const fixture = todayRhythms[2]!;
    const originalCadence = fixture.cadence!;
    const draft = {
      ...rhythmDraftFrom(fixture),
      title: 'Updated title only',
      timeLabel: 'Evening'
    };

    const result = saveRhythmDraft([], draft, fixture.id, 'edit');
    expect(result.errors.schedule).toBe('Complete the schedule details before saving.');
    expect(result.savedRhythms).toBeUndefined();
    expect(fixture.cadence).toBe(originalCadence);
    expect(fixture.schedule).toBeUndefined();
  });

  it('preserves an imported ambiguous cadence until the user chooses a structured schedule', () => {
    const id = 'user-rhythm-11111111-1111-4111-8111-111111111111';
    const existing = {
      id,
      title: 'Unstructured legacy cadence',
      cadence: 'Every other week',
      timeLabel: 'Morning' as const,
      timeOfDay: 'morning' as const,
      personIds: [],
      categoryIds: []
    };
    const draft = {
      title: 'Updated descriptive rhythm',
      description: '',
      cadence: existing.cadence,
      timeLabel: 'Morning',
      personIds: [],
      categoryIds: [],
      scheduleEditing: false
    };
    const result = saveRhythmDraft([existing], draft, id, 'edit');

    expect(result.errors.schedule).toBe('Complete the schedule details before saving.');
    expect(result.savedRhythms).toBeUndefined();
    expect(existing).toMatchObject({ cadence: 'Every other week' });
    expect(Object.hasOwn(existing, 'schedule')).toBe(false);
  });

  it('requires a supported schedule in the shared command for new Rhythms', () => {
    const { schedule: _schedule, ...withoutSchedule } = validDraft;
    const result = saveRhythmDraft([], withoutSchedule, 'user-rhythm-123e4567-e89b-42d3-a456-426614174000', 'create');
    expect(result.errors.schedule).toBe('Complete the schedule details before saving.');
    expect(result.savedRhythms).toBeUndefined();
  });

  it('requires an explicit valid schedule when schedule editing is enabled', () => {
    const { schedule: _schedule, ...withoutSchedule } = validDraft;
    expect(validateRhythmDraft({
      ...withoutSchedule,
      scheduleEditing: true
    })).toMatchObject({ schedule: expect.any(String) });
    expect(validateRhythmDraft({
      ...validDraft,
      scheduleEditing: true,
      schedule: { frequency: 'weekly', weekdays: [] } as never
    })).toMatchObject({ schedule: expect.any(String) });
  });

  it('archives fixture overlays without deleting their identity, associations, or completion reference', () => {
    const fixture = todayRhythms[0]!;
    const overlay = {
      id: fixture.id,
      title: 'Updated prayer rhythm',
      description: 'Retained while archived.',
      cadence: 'Weekly' as const,
      timeLabel: 'Evening' as const,
      personIds: ['sample-person-avery'] as const,
      categoryIds: ['marriage'] as const
    };
    const savedRhythms = [{
      ...overlay,
      personIds: [...overlay.personIds],
      categoryIds: [...overlay.categoryIds]
    }];
    const completions = [fixture.id];

    const archivedIds = archiveRhythmId(savedRhythms, [], fixture.id);
    expect(archivedIds).toEqual([fixture.id]);
    expect(archiveRhythmId(savedRhythms, archivedIds!, fixture.id)).toBeUndefined();
    const resolvedWhileArchived = resolveTodayRhythms(savedRhythms);
    expect(activeTodayRhythms(resolvedWhileArchived, archivedIds!)).toEqual(
      resolvedWhileArchived.filter(rhythm => rhythm.id !== fixture.id)
    );
    expect(archivedTodayRhythms(resolvedWhileArchived, archivedIds!)[0]).toMatchObject({
      id: fixture.id,
      title: overlay.title,
      personIds: ['sample-person-avery'],
      categoryIds: ['marriage']
    });
    expect(savedRhythms).toHaveLength(1);
    expect(completions).toEqual([fixture.id]);

    const restoredIds = restoreRhythmId(savedRhythms, archivedIds!, fixture.id);
    expect(restoredIds).toEqual([]);
    expect(restoreRhythmId(savedRhythms, restoredIds!, fixture.id)).toBeUndefined();
    expect(activeTodayRhythms(resolveTodayRhythms(savedRhythms), restoredIds!)[0]).toMatchObject({
      id: fixture.id,
      title: overlay.title,
      personIds: ['sample-person-avery'],
      categoryIds: ['marriage']
    });
    expect(completions).toEqual([fixture.id]);
  });
});
