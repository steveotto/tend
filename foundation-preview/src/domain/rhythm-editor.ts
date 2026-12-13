import {
  areas,
  canonicalFoundationId,
  foundationCatalogue,
  foundationTerminologyForCategory,
  marriageRhythms,
  isValidPersonId,
  todayRhythms,
  type CategoryId
} from './preview-data.ts';
import type { FoundationPreview, PersonId, RhythmPreview } from './preview-data.ts';
import type { HealthRunTarget } from './preview-data.ts';
import type { StrengthRotationAdvanceMode } from './strength.ts';
import {
  effectiveRhythmSchedule,
  rhythmTimeOptions,
  rhythmTimeLabel,
  rhythmTimeValueFromLabel,
  isRhythmTimeValue,
  rhythmScheduleSummary,
  validateRhythmSchedule,
  validateRhythmScoringMetadata,
  validateRhythmScoringMetadataV10,
  validateRhythmScoringMetadataV11,
  validateRhythmScoringMetadataV8,
  isValidTimeZone
} from './rhythm-schedule.ts';
import type {
  RhythmSchedule,
  RhythmScoringMetadata,
  RhythmTimeLabel,
  RhythmTimeOption,
  RhythmTimeValue
} from './rhythm-schedule.ts';
import {
  createRhythmSeason,
  createUnknownRhythmSeason,
  ensureRhythmSeasonHistoryCoverage,
  rhythmSeasonPaletteForOrdinal
} from './rhythm-seasons.ts';
import { isValidDate } from './money-goals.ts';
import { rhythmSchedulesEqual } from './rhythm-occurrences.ts';
import { isRhythmPriorityPeriod } from './rhythm-priority.ts';
import type { RhythmPriorityPeriod } from './rhythm-priority.ts';
import { isRhythmSnoozePeriod, rhythmPeriodsOverlap } from './rhythm-snooze.ts';
import type { RhythmSnoozePeriod } from './rhythm-snooze.ts';
import { rhythmSeasonForDate } from './rhythm-seasons.ts';
import { resolveRhythmSeasonRange } from './rhythm-season-range.ts';
import {
  foundationOwnershipError,
  foundationRequirementMessage,
  missingRequiredFoundationCategories
} from './foundation-rhythm-associations.ts';
import { isCategoryEnabled, selectCategoryAssociationsForValidation } from './category-availability.ts';
import type { CategoryPreferences } from './category-availability.ts';
import { isValidSuggestionSourceId } from './category-rhythms.ts';

export const rhythmCadences = [
  'Daily',
  '3 times a week',
  '5 times a week',
  'Weekly',
  'Quarterly'
] as const;

export const rhythmTimes = ['Morning', 'Afternoon', 'Evening', 'Anytime'] as const;

export type RhythmCadence = (typeof rhythmCadences)[number];
export type RhythmTime = (typeof rhythmTimes)[number];
export type RhythmCategoryId = CategoryId;
export type RhythmHealthLogCapability = 'weight' | 'cardio' | 'workout' | 'flexibility' | 'none';
type SpecializedFitnessActivity = Exclude<RhythmHealthLogCapability, 'none'>;
export type RhythmPlanningLeadTime =
  | 'same-day'
  | '3-days'
  | '1-week'
  | '1-month'
  | { kind: 'custom-days'; days: number };

const healthFoundationByCapability: Record<SpecializedFitnessActivity, string> = {
  workout: 'health-strength',
  cardio: 'health-cardio',
  weight: 'health-weight',
  flexibility: 'health-flexibility'
};

export type SavedRhythm = {
  id: string;
  title: string;
  description?: string;
  cadence: string;
  timeLabel: RhythmTime | RhythmTimeLabel;
  personIds: PersonId[];
  categoryIds: RhythmCategoryId[];
  timeOfDay?: RhythmTimeValue;
  schedule?: RhythmSchedule;
  personal?: boolean;
  scoring?: RhythmScoringMetadata;
  createdLocalDate?: string;
  createdLocalTime?: string;
  createdDueTime?: string;
  createdTimeZone?: string;
  dailyBackfillAllowed?: boolean;
  primaryFoundationId?: string | null;
  secondaryFoundationIds?: string[];
  suggestionSourceId?: string;
  healthLogCapability?: RhythmHealthLogCapability | null;
  healthRunTarget?: HealthRunTarget | null;
  healthCardioActivityType?: 'walk' | 'run';
  alsoLogConnection?: boolean;
  planningLeadTime?: RhythmPlanningLeadTime;
  priority?: RhythmPriorityPeriod;
  snoozePeriods?: RhythmSnoozePeriod[];
};

export type RhythmDraft = {
  title: string;
  description: string;
  cadence: string;
  timeLabel: string;
  personIds: PersonId[];
  categoryIds: RhythmCategoryId[];
  schedule?: RhythmSchedule;
  scheduleEditing?: boolean;
  personal?: boolean;
  originalSchedule?: RhythmSchedule;
  originalScoring?: RhythmScoringMetadata;
  seasonName?: string;
  primaryFoundationId?: string | null;
  secondaryFoundationIds?: string[];
  healthLogCapability?: RhythmHealthLogCapability | null;
  healthRunTarget?: HealthRunTarget | null;
  healthCardioActivityType?: 'walk' | 'run';
  healthWorkoutMode?: 'recommended' | 'specific' | 'custom' | 'rotation';
  healthWorkoutId?: string;
  healthWorkoutRotationWorkoutIds?: string[];
  healthWorkoutRotationAdvanceMode?: StrengthRotationAdvanceMode;
  alsoLogConnection?: boolean;
  alsoLogConnectionExplicit?: boolean;
  planningLeadTime?: RhythmPlanningLeadTime | null;
};

export type RhythmDraftErrors = Partial<Record<keyof RhythmDraft | 'schedule' | 'foundationIds' | 'form', string>>;

export function createRhythmDraft(categoryIds: readonly RhythmCategoryId[] = []): RhythmDraft {
  return {
    title: '',
    description: '',
    cadence: 'Daily',
    timeLabel: 'Anytime',
    personIds: [],
    categoryIds: [...categoryIds],
    schedule: { frequency: 'daily' },
    scheduleEditing: true,
    personal: false,
    planningLeadTime: null
  };
}

export function updateRhythmDraftFitnessActivity(
  draft: RhythmDraft,
  capability: RhythmHealthLogCapability
): RhythmDraft {
  if (capability === 'none') {
    const next: RhythmDraft = {
      ...draft,
      healthLogCapability: 'none',
      healthRunTarget: null
    };
    delete next.healthCardioActivityType;
    return next;
  }
  const previousCapability = draft.healthLogCapability
    ?? (draft.categoryIds.includes('health') ? 'workout' : undefined);
  const previousFoundationId = previousCapability === undefined || previousCapability === 'none'
    ? undefined
    : healthFoundationByCapability[previousCapability];
  const nextFoundationId = healthFoundationByCapability[capability];
  const foundationIds = [
    ...(draft.primaryFoundationId ? [draft.primaryFoundationId] : []),
    ...(draft.secondaryFoundationIds ?? [])
  ];
  const retainedFoundationIds = previousFoundationId && previousFoundationId !== nextFoundationId
    ? foundationIds.filter(id => id !== previousFoundationId)
    : foundationIds;
  if (!retainedFoundationIds.includes(nextFoundationId)) retainedFoundationIds.push(nextFoundationId);

  const next: RhythmDraft = {
    ...draft,
    healthLogCapability: capability,
    ...(capability === 'cardio' ? {} : { healthRunTarget: null }),
    primaryFoundationId: retainedFoundationIds[0] ?? null,
    secondaryFoundationIds: retainedFoundationIds.slice(1)
  };
  if (capability !== 'cardio') delete next.healthCardioActivityType;
  return next;
}

const existingEditableIds = new Set(todayRhythms.map(rhythm => rhythm.id));
const fixtureRhythmIds = new Set([...todayRhythms, ...marriageRhythms].map(rhythm => rhythm.id));
const categoryIds = new Set(areas.map(area => area.id));
const savedRhythmKeys = ['id', 'title', 'description', 'cadence', 'timeLabel', 'personIds', 'categoryIds'];
const savedRhythmV4Keys = [...savedRhythmKeys, 'timeOfDay', 'schedule', 'personal'];
const savedRhythmV7Keys = [...savedRhythmV4Keys, 'scoring'];
const savedRhythmV8Keys = [...savedRhythmV7Keys, 'createdLocalDate', 'createdTimeZone', 'dailyBackfillAllowed'];
const savedRhythmV9Keys = savedRhythmV8Keys;
const savedRhythmV13Keys = [...savedRhythmV9Keys, 'primaryFoundationId', 'secondaryFoundationIds'];
const savedRhythmV14Keys = [...savedRhythmV13Keys, 'suggestionSourceId'];
const savedRhythmV17Keys = [...savedRhythmV14Keys, 'healthLogCapability'];
const savedRhythmV18Keys = savedRhythmV17Keys;
const savedRhythmV19Keys = [...savedRhythmV18Keys, 'healthRunTarget'];
const savedRhythmV20Keys = [...savedRhythmV19Keys, 'createdLocalTime', 'createdDueTime'];
const savedRhythmV53Keys = [
  ...savedRhythmV20Keys,
  'healthCardioActivityType',
  'alsoLogConnection'
];
const savedRhythmV61Keys = [...savedRhythmV53Keys, 'planningLeadTime'];
const savedRhythmV65Keys = [...savedRhythmV61Keys, 'priority'];
const savedRhythmV67Keys = [...savedRhythmV65Keys, 'snoozePeriods'];

function isRhythmPlanningLeadTime(value: unknown): value is RhythmPlanningLeadTime {
  if (value === 'same-day' || value === '3-days' || value === '1-week' || value === '1-month') return true;
  return isRecord(value)
    && hasOnlyKeys(value, ['kind', 'days'])
    && value.kind === 'custom-days'
    && typeof value.days === 'number'
    && Number.isInteger(value.days)
    && value.days >= 1
    && value.days <= 365;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).every(key => keys.includes(key));
}

function isUniqueKnownValues<T extends string>(values: unknown, knownValues: Set<string>): values is T[] {
  if (!Array.isArray(values)) return false;
  const seen = new Set<string>();
  for (const value of values) {
    if (typeof value !== 'string' || !knownValues.has(value) || seen.has(value)) return false;
    seen.add(value);
  }
  return true;
}

function isUniquePersonIds(value: unknown): value is PersonId[] {
  return Array.isArray(value)
    && value.every(isValidPersonId)
    && new Set(value).size === value.length;
}

export function normalizeRhythmPersonIds(personIds: readonly PersonId[]): PersonId[] {
  return [...new Set(personIds)];
}

export function isEditableRhythmId(id: string): boolean {
  return existingEditableIds.has(id) || /^user-rhythm-[0-9a-f-]{36}$/i.test(id);
}

function isKnownSavedRhythmId(id: string): boolean {
  return fixtureRhythmIds.has(id) || /^user-rhythm-[0-9a-f-]{36}$/i.test(id);
}

export function validateSavedRhythms(value: unknown): value is SavedRhythm[] {
  return validateSavedRhythmsWithIdPolicy(value, isEditableRhythmId);
}

function validateSavedRhythmsWithIdPolicy(
  value: unknown,
  acceptsId: (id: string) => boolean
): value is SavedRhythm[] {
  if (!Array.isArray(value)) return false;
  const ids = new Set<string>();
  for (const record of value) {
    if (!isRecord(record) || !hasOnlyKeys(record, savedRhythmKeys)) return false;
    if (typeof record.id !== 'string' || !acceptsId(record.id) || ids.has(record.id)) return false;
    if (typeof record.title !== 'string' || record.title.trim().length === 0 || record.title.length > 80) return false;
    if (record.description !== undefined
      && (typeof record.description !== 'string' || record.description.length > 1000)) return false;
    // Migration resolves display labels to stable IDs and reports unknown values precisely.
    if (!rhythmCadences.includes(record.cadence as RhythmCadence)
      || typeof record.timeLabel !== 'string' || record.timeLabel.trim().length === 0 || record.timeLabel.length > 80) return false;
    if (!isUniquePersonIds(record.personIds)
      || !isUniqueKnownValues<RhythmCategoryId>(record.categoryIds, categoryIds)) return false;
    ids.add(record.id);
  }
  return true;
}

export function validateSavedRhythmsV4(value: unknown): value is SavedRhythm[] {
  return validateSavedRhythmsWithKeys(value, savedRhythmV4Keys, 'none');
}

export function validateSavedRhythmsV7(value: unknown): value is SavedRhythm[] {
  return validateSavedRhythmsWithKeys(value, savedRhythmV7Keys, 'v8');
}

export function validateSavedRhythmsV8(value: unknown): value is SavedRhythm[] {
  return validateSavedRhythmsWithKeys(value, savedRhythmV8Keys, 'v8');
}

export function validateSavedRhythmsV9(value: unknown): value is SavedRhythm[] {
  return validateSavedRhythmsWithKeys(value, savedRhythmV9Keys, 'v10');
}

export function validateSavedRhythmsV10(value: unknown): value is SavedRhythm[] {
  return validateSavedRhythmsWithKeys(value, savedRhythmV9Keys, 'v10');
}

export function validateSavedRhythmsV11(value: unknown): value is SavedRhythm[] {
  return validateSavedRhythmsWithKeys(value, savedRhythmV9Keys, 'v11');
}

export function validateSavedRhythmsV12(value: unknown): value is SavedRhythm[] {
  return validateSavedRhythmsWithKeys(value, savedRhythmV9Keys, 'v12');
}

export function validateSavedRhythmsV13(value: unknown): value is SavedRhythm[] {
  if (!validateSavedRhythmsWithKeys(value, savedRhythmV13Keys, 'v12', true)) return false;
  return validateFoundationAssociations(value);
}

export function validateSavedRhythmsV14(value: unknown): value is SavedRhythm[] {
  if (!validateSavedRhythmsWithKeys(value, savedRhythmV14Keys, 'v12', true)) return false;
  if (!validateFoundationAssociations(value)) return false;
  return value.every(record =>
    record.suggestionSourceId === undefined || isValidSuggestionSourceId(record.suggestionSourceId)
  );
}

export function validateSavedRhythmsV17(value: unknown): value is SavedRhythm[] {
  return validateSavedRhythmsWithCapability(value, savedRhythmV17Keys, 'weight');
}

export function validateSavedRhythmsV18(value: unknown): value is SavedRhythm[] {
  return validateSavedRhythmsWithCapability(value, savedRhythmV18Keys, 'weight', 'cardio');
}

export function validateSavedRhythmsV19(value: unknown): value is SavedRhythm[] {
  return validateSavedRhythmsWithHealthTarget(value, savedRhythmV19Keys);
}

export function validateSavedRhythmsV20(value: unknown): value is SavedRhythm[] {
  return validateSavedRhythmsWithHealthTarget(value, savedRhythmV20Keys);
}

export function validateSavedRhythmsV53(value: unknown): value is SavedRhythm[] {
  if (!validateSavedRhythmsWithHealthTarget(value, savedRhythmV53Keys)) return false;
  return value.every(record =>
    record.alsoLogConnection === undefined || typeof record.alsoLogConnection === 'boolean'
  );
}

export function validateSavedRhythmsV61(value: unknown): value is SavedRhythm[] {
  if (!validateSavedRhythmsWithHealthTarget(value, savedRhythmV61Keys)) return false;
  return value.every(record =>
    (record.alsoLogConnection === undefined || typeof record.alsoLogConnection === 'boolean')
    && (record.planningLeadTime === undefined || isRhythmPlanningLeadTime(record.planningLeadTime))
  );
}

export function validateSavedRhythmsV65(value: unknown): value is SavedRhythm[] {
  if (!validateSavedRhythmsWithHealthTarget(value, savedRhythmV65Keys)) return false;
  return value.every(record =>
    (record.alsoLogConnection === undefined || typeof record.alsoLogConnection === 'boolean')
    && (record.planningLeadTime === undefined || isRhythmPlanningLeadTime(record.planningLeadTime))
    && (record.priority === undefined || isRhythmPriorityPeriod(record.priority))
  );
}

export function validateSavedRhythmsV67(value: unknown): value is SavedRhythm[] {
  if (!validateSavedRhythmsWithHealthTarget(value, savedRhythmV67Keys)) return false;
  return value.every(record =>
    (record.alsoLogConnection === undefined || typeof record.alsoLogConnection === 'boolean')
    && (record.planningLeadTime === undefined || isRhythmPlanningLeadTime(record.planningLeadTime))
    && (record.priority === undefined || isRhythmPriorityPeriod(record.priority))
    && (record.snoozePeriods === undefined
      || Array.isArray(record.snoozePeriods)
        && record.snoozePeriods.every(isRhythmSnoozePeriod)
        && new Set(record.snoozePeriods.map(period => period.id)).size === record.snoozePeriods.length
        && record.snoozePeriods.every((period, index, periods) =>
          periods.slice(index + 1).every(other =>
            period.endedAt !== undefined
            || other.endedAt !== undefined
            || !rhythmPeriodsOverlap(period, other)))
        && (record.priority === undefined
          || record.snoozePeriods.every(period =>
            period.endedAt !== undefined
            || !rhythmPeriodsOverlap(record.priority!, period))))
  );
}

function validateSavedRhythmsWithHealthTarget(
  value: unknown,
  allowedKeys: readonly string[]
): value is SavedRhythm[] {
  if (!validateSavedRhythmsWithCapability(value, allowedKeys,
    'weight', 'cardio', 'workout', 'flexibility', 'none')) return false;
  return value.every(record => (
    record.healthCardioActivityType === undefined
    || record.healthLogCapability === 'cardio'
      && (record.healthCardioActivityType === 'walk' || record.healthCardioActivityType === 'run')
  ) && (record.healthRunTarget === undefined || (
    record.healthLogCapability === 'cardio'
    && isRecord(record.healthRunTarget)
    && hasOnlyKeys(record.healthRunTarget, ['distance', 'unit'])
    && typeof record.healthRunTarget.distance === 'number'
    && Number.isFinite(record.healthRunTarget.distance)
    && record.healthRunTarget.distance >= 0.1
    && record.healthRunTarget.distance <= 1000
    && (record.healthRunTarget.unit === 'km' || record.healthRunTarget.unit === 'mi')
  )));
}

function validateSavedRhythmsWithCapability(
  value: unknown,
  allowedKeys: readonly string[],
  ...capabilities: Array<RhythmHealthLogCapability>
): value is SavedRhythm[] {
  if (!validateSavedRhythmsWithKeys(value, allowedKeys, 'v12', true)) return false;
  if (!validateFoundationAssociations(value)) return false;
  return value.every(record =>
    (record.suggestionSourceId === undefined || isValidSuggestionSourceId(record.suggestionSourceId))
    && (record.healthLogCapability === undefined || record.healthLogCapability === null
      || (capabilities.includes(record.healthLogCapability)
        && record.categoryIds.includes('health')))
  );
}

function validateFoundationAssociations(value: unknown): value is SavedRhythm[] {
  if (!Array.isArray(value)) return false;
  return value.every(record => {
    if (!isRecord(record)) return false;
    if (record.primaryFoundationId !== undefined && record.primaryFoundationId !== null
      && (typeof record.primaryFoundationId !== 'string' || record.primaryFoundationId.length === 0)) return false;
    if (record.secondaryFoundationIds !== undefined) {
      if (!Array.isArray(record.secondaryFoundationIds)) return false;
      const seen = new Set<string>();
      for (const id of record.secondaryFoundationIds) {
        if (typeof id !== 'string' || id.length === 0 || id === record.primaryFoundationId || seen.has(id)) return false;
        seen.add(id);
      }
    }
    return true;
  });
}

function validateSavedRhythmsWithKeys(
  value: unknown,
  allowedKeys: readonly string[],
  scoringVersion: 'none' | 'v8' | 'v10' | 'v11' | 'v12',
  allowMarriageFixtureIds = false
): value is SavedRhythm[] {
  if (!Array.isArray(value)) return false;
  const ids = new Set<string>();
  for (const record of value) {
    if (!isRecord(record) || !hasOnlyKeys(record, allowedKeys)) return false;
    if (typeof record.cadence !== 'string' || record.cadence.trim().length === 0 || record.cadence.length > 160) return false;
    if (typeof record.timeLabel !== 'string' || record.timeLabel.trim().length === 0 || record.timeLabel.length > 80
      || !isRhythmTimeValue(record.timeOfDay)) return false;
    if (record.personal !== undefined && typeof record.personal !== 'boolean') return false;
    if (record.schedule !== undefined
      && !validateRhythmSchedule(record.schedule, scoringVersion === 'v12').valid) return false;
    if ((record.createdLocalDate === undefined) !== (record.createdTimeZone === undefined)
      || record.createdLocalDate !== undefined
        && (typeof record.createdLocalDate !== 'string' || !isValidDate(record.createdLocalDate)
          || !isValidTimeZone(record.createdTimeZone))) return false;
    if ((record.createdLocalTime === undefined) !== (record.createdDueTime === undefined)
      || record.createdLocalTime !== undefined
        && (typeof record.createdLocalTime !== 'string'
          || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(record.createdLocalTime)
          || typeof record.createdDueTime !== 'string'
          || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(record.createdDueTime))
      || record.createdLocalTime !== undefined && record.createdLocalDate === undefined) return false;
    if (record.dailyBackfillAllowed !== undefined && typeof record.dailyBackfillAllowed !== 'boolean') return false;
    if (record.scoring !== undefined) {
      const validScoring = scoringVersion === 'v8'
        ? validateRhythmScoringMetadataV8(record.scoring)
        : scoringVersion === 'v10'
          ? validateRhythmScoringMetadataV10(record.scoring)
          : scoringVersion === 'v11'
            ? validateRhythmScoringMetadataV11(record.scoring)
            : validateRhythmScoringMetadata(record.scoring);
      if (!validScoring || record.schedule === undefined || !isRecord(record.scoring)
        || !Array.isArray(record.scoring.scheduleHistory)) return false;
      const matchingSchedule = record.scoring.scheduleHistory.some(segment =>
        isRecord(segment)
        && JSON.stringify(segment.schedule) === JSON.stringify(record.schedule)
      );
      if (!matchingSchedule) return false;
    }

    const legacyCompatibleRecord = {
      id: record.id,
      title: record.title,
      ...(record.description === undefined ? {} : { description: record.description }),
      cadence: rhythmCadences.includes(record.cadence as RhythmCadence) ? record.cadence : 'Daily',
      timeLabel: rhythmTimes.includes(record.timeLabel as RhythmTime) ? record.timeLabel : 'Anytime',
      personIds: record.personIds,
      categoryIds: record.categoryIds
    };
    const validLegacyRecord = allowMarriageFixtureIds
      ? validateSavedRhythmsWithIdPolicy([legacyCompatibleRecord], isKnownSavedRhythmId)
      : validateSavedRhythms([legacyCompatibleRecord]);
    if (!validLegacyRecord) return false;
    const id = record.id as string;
    if (ids.has(id)) return false;
    ids.add(id);
  }
  return true;
}

export function rhythmDraftFrom(
  rhythm: RhythmPreview,
  categoryIds: readonly RhythmCategoryId[] = [],
  asOfDate?: string,
  timeOptions: readonly RhythmTimeOption[] = rhythmTimeOptions
): RhythmDraft {
  const currentSeason = asOfDate
    ? rhythmSeasonForDate(rhythm.scoring?.scheduleHistory ?? [], asOfDate)
    : rhythm.scoring?.scheduleHistory.at(-1);
  const originalSchedule = currentSeason?.kind === 'unknown'
    ? undefined
    : currentSeason?.kind === 'scheduled'
      ? currentSeason.schedule
      : effectiveRhythmSchedule(rhythm.schedule, rhythm.cadence);
  return {
    title: rhythm.title,
    description: rhythm.description ?? '',
    cadence: rhythm.cadence ?? 'Daily',
    timeLabel: currentSeason?.kind === 'scheduled' && currentSeason.timeOfDay
      ? rhythmTimeLabel(currentSeason.timeOfDay, timeOptions)
      : rhythm.timeLabel ?? 'Anytime',
    personIds: normalizeRhythmPersonIds(rhythm.personIds ?? []),
    categoryIds: [...categoryIds],
    ...(originalSchedule === undefined ? {} : { schedule: originalSchedule }),
    ...(originalSchedule === undefined ? {} : { originalSchedule }),
    ...(rhythm.scoring === undefined ? {} : {
      originalScoring: rhythm.scoring
    }),
    ...(currentSeason?.kind === 'scheduled' && currentSeason.name
      ? { seasonName: currentSeason.name }
      : {}),
    scheduleEditing: originalSchedule === undefined || rhythm.schedule !== undefined,
    ...(rhythm.personal === undefined ? {} : { personal: rhythm.personal }),
    ...(rhythm.primaryFoundationId === undefined
      ? {}
      : { primaryFoundationId: rhythm.primaryFoundationId === null
          ? null
          : canonicalFoundationId(rhythm.primaryFoundationId) }),
    ...(rhythm.secondaryFoundationIds === undefined
      ? {}
      : { secondaryFoundationIds: rhythm.secondaryFoundationIds.map(canonicalFoundationId) }),
    ...(rhythm.healthLogCapability === undefined ? {} : { healthLogCapability: rhythm.healthLogCapability }),
    ...(rhythm.healthRunTarget === undefined ? {} : { healthRunTarget: rhythm.healthRunTarget }),
    ...(rhythm.alsoLogConnection === undefined
      ? { alsoLogConnection: false }
      : { alsoLogConnection: rhythm.alsoLogConnection, alsoLogConnectionExplicit: true }),
    ...(rhythm.planningLeadTime === undefined ? { planningLeadTime: null } : {
      planningLeadTime: rhythm.planningLeadTime
    })
  };
}

export function validateRhythmDraft(
  draft: RhythmDraft,
  foundations: readonly FoundationPreview[] = foundationCatalogue,
  knownPersonIds?: readonly PersonId[],
  timeOptions: readonly RhythmTimeOption[] = rhythmTimeOptions
): RhythmDraftErrors {
  const errors: RhythmDraftErrors = {};
  if (!draft.title.trim()) errors.title = 'Enter a Rhythm title.';
  else if (draft.title.trim().length > 80) errors.title = 'Use 80 characters or fewer.';
  if (draft.description.length > 1000) errors.description = 'Use 1,000 characters or fewer.';
  if (draft.planningLeadTime !== undefined && draft.planningLeadTime !== null
    && !isRhythmPlanningLeadTime(draft.planningLeadTime)) {
    errors.planningLeadTime = 'Choose a valid planning lead time.';
  }
  if ((draft.seasonName?.length ?? 0) > 80) errors.seasonName = 'Use 80 characters or fewer.';
  if (typeof draft.cadence !== 'string' || draft.cadence.trim().length === 0 || draft.cadence.length > 160) {
    errors.cadence = 'Choose a supported cadence.';
  }
  if (rhythmTimeValueFromLabel(draft.timeLabel, timeOptions) === undefined) errors.timeLabel = 'Choose a time of day.';
  if (draft.scheduleEditing && draft.schedule === undefined) {
    errors.schedule = 'Complete the schedule details before saving.';
  } else if (draft.schedule !== undefined && !validateRhythmSchedule(draft.schedule).valid) {
    errors.schedule = 'Choose a valid schedule.';
  }
  const hasRepeatedPeople = new Set(draft.personIds).size !== draft.personIds.length;
  const hasUnavailablePeople = knownPersonIds !== undefined
    && draft.personIds.some(id => !knownPersonIds.includes(id));
  if (hasUnavailablePeople) {
    errors.personIds = 'One or more selected people are unavailable. Open Choose people to remove or resolve these references.';
  } else if (draft.personIds.some(id => !isValidPersonId(id))) {
    errors.personIds = 'One or more selected People references are invalid. Review them in Choose people.';
  } else if (hasRepeatedPeople) {
    errors.personIds = 'Repeated People references must be resolved in Choose people.';
  }

  if (!isUniqueKnownValues<RhythmCategoryId>(draft.categoryIds, categoryIds)) {
    errors.categoryIds = 'Choose each available category at most once.';
  }
  if (draft.healthLogCapability !== undefined && draft.healthLogCapability !== null
    && ((draft.healthLogCapability !== 'weight'
      && draft.healthLogCapability !== 'cardio'
      && draft.healthLogCapability !== 'workout'
      && draft.healthLogCapability !== 'flexibility'
      && draft.healthLogCapability !== 'none')
      || !draft.categoryIds.includes('health'))) {
    errors.categoryIds = 'Fitness logging capability requires the Health & Fitness category.';
  }
  if (draft.healthRunTarget !== undefined && draft.healthRunTarget !== null
    && (draft.healthLogCapability !== 'cardio'
      || !Number.isFinite(draft.healthRunTarget.distance)
      || draft.healthRunTarget.distance < 0.1
      || draft.healthRunTarget.distance > 1000
      || (draft.healthRunTarget.unit !== 'km' && draft.healthRunTarget.unit !== 'mi'))) {
    errors.healthRunTarget = 'Enter a run target from 0.1 to 1,000 km or mi.';
  }
  const foundationIds = [
    ...(draft.primaryFoundationId ? [draft.primaryFoundationId] : []),
    ...(draft.secondaryFoundationIds ?? [])
  ];
  if (new Set(foundationIds).size !== foundationIds.length) {
    const term = draft.categoryIds.length === 1
      ? foundationTerminologyForCategory(draft.categoryIds[0]).singular
      : 'Foundation';
    errors.foundationIds = `Choose each ${term} at most once.`;
  } else {
    const ownershipError = foundationOwnershipError(draft.categoryIds, foundationIds, foundations);
    if (ownershipError) {
      errors.foundationIds = ownershipError;
    } else {
      const missingCategories = missingRequiredFoundationCategories(
        draft.categoryIds,
        foundationIds,
        foundations
      );
      if (missingCategories.length > 0) {
        errors.foundationIds = foundationRequirementMessage(missingCategories);
      }
    }
  }
  return errors;
}

export function saveRhythmDraft(
  savedRhythms: readonly SavedRhythm[],
  draft: RhythmDraft,
  id: string,
  mode: 'create' | 'edit',
  scoringContext?: {
    currentDate: string;
    deviceTimeZone: string;
    createdLocalTime?: string;
    createdDueTime?: string;
    hasDatedCompletionHistory?: boolean;
    effectiveStartDate?: string;
    earliestDatedCompletionDate?: string;
  },
  foundations: readonly FoundationPreview[] = foundationCatalogue,
  options: {
    suggestionSourceId?: string;
    timeOptions?: readonly RhythmTimeOption[];
    categoryPreferences?: CategoryPreferences;
  } = {},
  knownPersonIds?: readonly PersonId[]
): { savedRhythms?: SavedRhythm[]; errors: RhythmDraftErrors } {
  const timeOptions = options.timeOptions ?? rhythmTimeOptions;
  const requiresSchedule = mode === 'create'
    || mode === 'edit' && draft.originalSchedule === undefined && draft.schedule === undefined;
  const scheduledDraft = requiresSchedule && !draft.scheduleEditing
    ? { ...draft, scheduleEditing: true }
    : draft;
  const validationAssociations = options.categoryPreferences
    ? selectCategoryAssociationsForValidation(
        options.categoryPreferences,
        scheduledDraft.categoryIds,
        [
          ...(scheduledDraft.primaryFoundationId ? [scheduledDraft.primaryFoundationId] : []),
          ...(scheduledDraft.secondaryFoundationIds ?? [])
        ],
        foundations
      )
    : null;
  const validationDraft: RhythmDraft = validationAssociations
    ? {
        ...scheduledDraft,
        categoryIds: validationAssociations.categoryIds as CategoryId[],
        primaryFoundationId: validationAssociations.foundationIds[0] ?? null,
        secondaryFoundationIds: validationAssociations.foundationIds.slice(1)
      }
    : scheduledDraft;
  if (options.categoryPreferences && !isCategoryEnabled(options.categoryPreferences, 'health')) {
    delete validationDraft.healthLogCapability;
    delete validationDraft.healthRunTarget;
  }
  const errors = validateRhythmDraft(validationDraft, foundations, knownPersonIds, timeOptions);
  if (mode === 'create' && validationDraft.healthLogCapability === 'cardio'
    && validationDraft.healthCardioActivityType !== 'walk'
    && validationDraft.healthCardioActivityType !== 'run') {
    errors.healthCardioActivityType = 'Choose Walk or Run for a new Cardio Rhythm.';
  }
  const hasSavedRecord = savedRhythms.some(rhythm => rhythm.id === id);
  if (mode === 'create') {
    if (!/^user-rhythm-[0-9a-f-]{36}$/i.test(id) || hasSavedRecord || existingEditableIds.has(id)) {
      errors.title = 'A new Rhythm needs a unique preview ID.';
    }
  } else if (!isEditableRhythmId(id) || (!hasSavedRecord && !existingEditableIds.has(id))) {
    errors.title = 'This Rhythm is not eligible for editing.';
  }
  if (savedRhythms.filter(rhythm => rhythm.id === id).length > 1) {
    errors.title = 'This Rhythm has conflicting saved edits and cannot be changed.';
  }
  if (Object.keys(errors).length > 0) return { errors };

  const existing = savedRhythms.find(rhythm => rhythm.id === id);
  if (options.suggestionSourceId !== undefined && !isValidSuggestionSourceId(options.suggestionSourceId)) {
    errors.title = 'This suggestion source is no longer available.';
    return { errors };
  }
  const timeOfDay = rhythmTimeValueFromLabel(draft.timeLabel, timeOptions);
  const originalSchedule = draft.originalSchedule ?? existing?.schedule;
  const scheduleChanged = draft.schedule !== undefined
    ? originalSchedule !== undefined
      ? !rhythmSchedulesEqual(draft.schedule, originalSchedule)
      : true
    : false;
  const hasDatedCompletionHistory = scoringContext?.hasDatedCompletionHistory ?? false;
  for (const date of [scoringContext?.effectiveStartDate, scoringContext?.earliestDatedCompletionDate]) {
    if (date !== undefined && !isValidDate(date)) {
      errors.schedule = 'Earlier schedule history contains an invalid date.';
      return { errors };
    }
    for (const time of [scoringContext?.createdLocalTime, scoringContext?.createdDueTime]) {
      if (time !== undefined && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) {
        errors.schedule = 'Rhythm creation time-block metadata is invalid.';
        return { errors };
      }
    }
    if ((scoringContext?.createdLocalTime === undefined) !== (scoringContext?.createdDueTime === undefined)) {
      errors.schedule = 'Rhythm creation time-block metadata is incomplete.';
      return { errors };
    }
  }
  const historicalCoverageStart = hasDatedCompletionHistory
    ? [
        scoringContext?.effectiveStartDate,
        scoringContext?.earliestDatedCompletionDate
      ].filter((date): date is string => date !== undefined).sort()[0]
    : undefined;
  let scoring = draft.originalScoring ?? existing?.scoring;
  let initializedScheduleHistory = false;
  if (mode === 'create' && !scoring && draft.schedule && scoringContext
    && isValidDate(scoringContext.currentDate) && isValidTimeZone(scoringContext.deviceTimeZone)) {
    scoring = {
      trackingStartDate: scoringContext.currentDate,
      timeZone: scoringContext.deviceTimeZone,
      scheduleHistory: [
        createRhythmSeason(
          id,
          scoringContext.currentDate,
          draft.schedule,
          undefined,
          undefined,
          rhythmSeasonPaletteForOrdinal(0)
        )
      ]
    };
    initializedScheduleHistory = true;
  } else if (!scoring && mode === 'edit' && scheduleChanged && draft.schedule
    && scoringContext && isValidDate(scoringContext.currentDate)
    && isValidTimeZone(scoringContext.deviceTimeZone)) {
    const hasEarlierHistory = hasDatedCompletionHistory
      && historicalCoverageStart !== undefined
      && historicalCoverageStart < scoringContext.currentDate;
    const currentSeasonOrdinal = hasEarlierHistory && originalSchedule ? 1 : 0;
    const currentSeason = createRhythmSeason(
      id,
      scoringContext.currentDate,
      draft.schedule,
      undefined,
      undefined,
      rhythmSeasonPaletteForOrdinal(currentSeasonOrdinal)
    );
    const seasonName = draft.seasonName?.trim();
    const namedCurrentSeason = seasonName ? { ...currentSeason, name: seasonName } : currentSeason;
    scoring = {
      trackingStartDate: hasEarlierHistory
        ? historicalCoverageStart ?? scoringContext.currentDate
        : scoringContext.currentDate,
      timeZone: scoringContext.deviceTimeZone,
      scheduleHistory: hasEarlierHistory
        ? [
            originalSchedule
              ? createRhythmSeason(
                  id,
                  historicalCoverageStart ?? scoringContext.currentDate,
                  originalSchedule,
                  undefined,
                  undefined,
                  rhythmSeasonPaletteForOrdinal(0)
                )
              : createUnknownRhythmSeason(id, historicalCoverageStart ?? scoringContext.currentDate),
            namedCurrentSeason
          ]
        : [namedCurrentSeason]
    };
    initializedScheduleHistory = true;
  }
  if (scoring && scheduleChanged && draft.schedule && !initializedScheduleHistory) {
    const currentDate = scoringContext?.currentDate;
    if (!currentDate || !isValidDate(currentDate)
      || !scoringContext || !isValidTimeZone(scoringContext.deviceTimeZone)) {
      errors.schedule = 'The current local date and time zone are required to preserve schedule history.';
      return { errors };
    }
    if (currentDate < scoring.trackingStartDate) {
      errors.schedule = 'A schedule cannot change before its saved schedule history starts.';
      return { errors };
    }
    const latestSegment = scoring.scheduleHistory.at(-1);
    const hasUpcomingSegment = latestSegment !== undefined && latestSegment.startDate > currentDate;
    const currentSegment = hasUpcomingSegment
      ? rhythmSeasonForDate(scoring.scheduleHistory, currentDate)
      : latestSegment;
    if (!currentSegment || currentSegment.kind !== 'scheduled') {
      errors.schedule = 'The current schedule history cannot be changed safely.';
      return { errors };
    }
    if (currentDate < currentSegment.startDate) {
      errors.schedule = 'A schedule cannot change before the current schedule-history segment starts.';
      return { errors };
    }
    if (hasUpcomingSegment) {
      if (!timeOfDay) {
        errors.timeLabel = 'Choose a time of day.';
        return { errors };
      }
      const rangeResult = resolveRhythmSeasonRange({
        rhythmId: id,
        currentSchedule: currentSegment.schedule,
        scoring,
        timeZone: scoringContext.deviceTimeZone,
        asOfDate: currentDate,
        draft: {
          segmentId: currentSegment.id,
          startDate: currentDate,
          schedule: draft.schedule,
          timeOfDay,
          name: draft.seasonName ?? currentSegment.name ?? ''
        }
      });
      if (!rangeResult.valid) {
        errors.schedule = rangeResult.error;
        return { errors };
      }
      scoring = rangeResult.scoring;
    } else {
      const segments = scoring.scheduleHistory.map(segment => ({ ...segment }));
      const currentIndex = segments.findIndex(segment => segment.id === currentSegment.id);
      if (!hasDatedCompletionHistory) {
        segments[currentIndex] = { ...currentSegment, schedule: draft.schedule };
      } else if (currentSegment.startDate === currentDate) {
        const name = draft.seasonName === undefined ? currentSegment.name : draft.seasonName.trim();
        const { name: _previousName, ...withoutName } = currentSegment;
        segments[currentIndex] = {
          ...withoutName,
          schedule: draft.schedule,
          ...(name ? { name } : {})
        };
      } else {
        const knownSeasonCount = segments.filter(segment => segment.kind === 'scheduled').length;
        const season = createRhythmSeason(
          id,
          currentDate,
          draft.schedule,
          undefined,
          undefined,
          rhythmSeasonPaletteForOrdinal(knownSeasonCount)
        );
        const name = draft.seasonName?.trim();
        segments.splice(currentIndex + 1, 0, name ? { ...season, name } : season);
      }
      const coveredSegments = historicalCoverageStart
        ? ensureRhythmSeasonHistoryCoverage(id, segments, historicalCoverageStart)
        : segments;
      scoring = { ...scoring, scheduleHistory: coveredSegments };
    }
  }
  const activeSeason = scoring && scoringContext?.currentDate
    ? rhythmSeasonForDate(scoring.scheduleHistory, scoringContext.currentDate)
    : scoring?.scheduleHistory.at(-1);
  const activeSchedule = activeSeason?.kind === 'scheduled' ? activeSeason.schedule : undefined;
  const scheduleDefinition = (value: RhythmSchedule) => {
    const { endDate: _endDate, ...definition } = value;
    return JSON.stringify(definition);
  };
  if (scoring && draft.schedule
    && (!activeSchedule || scheduleDefinition(activeSchedule) !== scheduleDefinition(draft.schedule))) {
    errors.schedule = 'The active schedule does not match its saved schedule history.';
    return { errors };
  }
  const storedSchedule = activeSchedule
    ?? (scheduleChanged ? draft.schedule : existing?.schedule);
  const cadence = scheduleChanged && draft.schedule
    ? rhythmScheduleSummary(storedSchedule ?? draft.schedule)
    : existing?.cadence ?? draft.cadence;
  const schedule = storedSchedule;
  const suggestionSourceId = options.suggestionSourceId ?? existing?.suggestionSourceId;
  const saved: SavedRhythm = {
    id,
    title: draft.title.trim(),
    ...(draft.description.length === 0 ? {} : { description: draft.description }),
    cadence,
    timeLabel: draft.timeLabel as RhythmTimeLabel,
    personIds: [...draft.personIds],
    categoryIds: [...draft.categoryIds],
    ...(schedule === undefined ? {} : { schedule }),
    ...(scoring === undefined ? {} : { scoring }),
    ...(existing?.createdLocalDate === undefined
      ? mode === 'create' && scoringContext && isValidDate(scoringContext.currentDate)
        && isValidTimeZone(scoringContext.deviceTimeZone)
        ? {
            createdLocalDate: scoringContext.currentDate,
            createdTimeZone: scoringContext.deviceTimeZone,
            ...(scoringContext.createdLocalTime !== undefined && scoringContext.createdDueTime !== undefined ? {
              createdLocalTime: scoringContext.createdLocalTime,
              createdDueTime: scoringContext.createdDueTime
            } : {}),
            dailyBackfillAllowed: true
          }
        : {}
      : {
          createdLocalDate: existing.createdLocalDate,
          createdTimeZone: existing.createdTimeZone,
          ...(existing.createdLocalTime === undefined ? {} : {
            createdLocalTime: existing.createdLocalTime,
            createdDueTime: existing.createdDueTime
          }),
          ...(existing.dailyBackfillAllowed === undefined
            ? {}
            : { dailyBackfillAllowed: existing.dailyBackfillAllowed })
        }),
    ...(existing?.createdLocalDate === undefined && mode !== 'create' && scheduleChanged && scoring
      ? { dailyBackfillAllowed: false }
      : existing?.dailyBackfillAllowed !== undefined
        ? { dailyBackfillAllowed: existing.dailyBackfillAllowed }
        : {}),
    ...(draft.personal === undefined
      ? existing?.personal === undefined ? {} : { personal: existing.personal }
      : { personal: draft.personal }),
    ...(timeOfDay === undefined ? {} : { timeOfDay }),
    ...(draft.primaryFoundationId === undefined
      ? existing?.primaryFoundationId === undefined ? {} : { primaryFoundationId: existing.primaryFoundationId }
      : { primaryFoundationId: draft.primaryFoundationId }),
    ...(draft.secondaryFoundationIds === undefined
      ? existing?.secondaryFoundationIds === undefined ? {} : { secondaryFoundationIds: [...existing.secondaryFoundationIds] }
      : { secondaryFoundationIds: [...draft.secondaryFoundationIds] }),
    ...(suggestionSourceId === undefined ? {} : { suggestionSourceId }),
    ...(draft.healthLogCapability === undefined
      ? existing?.healthLogCapability === undefined ? {} : { healthLogCapability: existing.healthLogCapability }
      : draft.healthLogCapability === null ? {} : { healthLogCapability: draft.healthLogCapability }),
    ...(draft.healthRunTarget === undefined
      ? existing?.healthRunTarget === undefined ? {} : { healthRunTarget: existing.healthRunTarget }
      : draft.healthRunTarget === null ? {} : { healthRunTarget: draft.healthRunTarget }),
    ...(draft.healthCardioActivityType === undefined
      ? existing?.healthCardioActivityType === undefined
        ? {}
        : { healthCardioActivityType: existing.healthCardioActivityType }
      : { healthCardioActivityType: draft.healthCardioActivityType }),
    ...(draft.alsoLogConnectionExplicit
      ? { alsoLogConnection: draft.alsoLogConnection === true }
      : draft.alsoLogConnection === true
        ? { alsoLogConnection: true }
        : existing?.alsoLogConnection === undefined
          ? {}
          : { alsoLogConnection: existing.alsoLogConnection }),
    ...(draft.planningLeadTime === null
      ? {}
      : draft.planningLeadTime === undefined
        ? existing?.planningLeadTime === undefined ? {} : { planningLeadTime: existing.planningLeadTime }
        : { planningLeadTime: draft.planningLeadTime }),
    ...(existing?.priority === undefined ? {} : { priority: { ...existing.priority } }),
    ...(existing?.snoozePeriods === undefined
      ? {}
      : { snoozePeriods: existing.snoozePeriods.map(period => ({ ...period })) })
  };
  return {
    savedRhythms: [
      ...savedRhythms.filter(rhythm => rhythm.id !== id),
      saved
    ],
    errors
  };
}

export function resolveTodayRhythms(savedRhythms: readonly SavedRhythm[]): RhythmPreview[] {
  const savedById = new Map(savedRhythms.map(rhythm => [rhythm.id, rhythm]));
  const editable = todayRhythms.map(rhythm => applySavedRhythmOverrides(rhythm, savedById.get(rhythm.id)));

  const custom = savedRhythms
    .filter(rhythm => !fixtureRhythmIds.has(rhythm.id))
    .map(rhythm => applySavedRhythmOverrides({
      id: rhythm.id,
      title: rhythm.title,
      cadence: rhythm.cadence,
      timeLabel: rhythm.timeLabel,
      automation: 'manual' as const,
      status: 'Due today' as const,
      personIds: rhythm.personIds,
      categoryIds: rhythm.categoryIds
    }, rhythm));

  return [...editable, ...custom];
}

export function resolveSavedTodayRhythms(savedRhythms: readonly SavedRhythm[]): RhythmPreview[] {
  const savedIds = new Set(savedRhythms.map(rhythm => rhythm.id));
  return resolveTodayRhythms(savedRhythms).filter(rhythm => savedIds.has(rhythm.id));
}

export function applySavedRhythmOverrides(
  rhythm: RhythmPreview,
  saved?: SavedRhythm
): RhythmPreview {
  if (!saved) return rhythm;
  return {
    ...rhythm,
    title: saved.title,
    description: saved.description,
    cadence: saved.cadence,
    timeLabel: saved.timeLabel,
    personIds: saved.personIds,
    categoryIds: saved.categoryIds,
    ...(saved.schedule === undefined ? {} : { schedule: saved.schedule }),
    ...(saved.scoring === undefined ? {} : { scoring: saved.scoring }),
    ...(saved.timeOfDay === undefined ? {} : { timeOfDay: saved.timeOfDay }),
    ...(saved.createdLocalDate === undefined ? {} : {
      createdLocalDate: saved.createdLocalDate,
      createdTimeZone: saved.createdTimeZone
    }),
    ...(saved.createdLocalTime === undefined ? {} : {
      createdLocalTime: saved.createdLocalTime,
      createdDueTime: saved.createdDueTime
    }),
    ...(saved.dailyBackfillAllowed === undefined ? {} : { dailyBackfillAllowed: saved.dailyBackfillAllowed }),
    ...(saved.personal === undefined ? {} : { personal: saved.personal }),
    ...(saved.primaryFoundationId === undefined ? {} : { primaryFoundationId: saved.primaryFoundationId }),
    ...(saved.secondaryFoundationIds === undefined
      ? {}
      : { secondaryFoundationIds: saved.secondaryFoundationIds }),
    ...(saved.suggestionSourceId === undefined ? {} : { suggestionSourceId: saved.suggestionSourceId }),
    ...(saved.healthLogCapability === undefined ? {} : { healthLogCapability: saved.healthLogCapability }),
    ...(saved.healthRunTarget === undefined ? {} : { healthRunTarget: saved.healthRunTarget }),
    ...(saved.healthCardioActivityType === undefined
      ? {}
      : { healthCardioActivityType: saved.healthCardioActivityType }),
    ...(saved.alsoLogConnection === undefined
      ? {}
      : { alsoLogConnection: saved.alsoLogConnection }),
    ...(saved.planningLeadTime === undefined ? {} : { planningLeadTime: saved.planningLeadTime }),
    ...(saved.priority === undefined ? {} : { priority: { ...saved.priority } }),
    ...(saved.snoozePeriods === undefined
      ? {}
      : { snoozePeriods: saved.snoozePeriods.map(period => ({ ...period })) })
  };
}

export function activeTodayRhythms(
  rhythms: readonly RhythmPreview[],
  archivedRhythmIds: readonly string[]
): RhythmPreview[] {
  const archived = new Set(archivedRhythmIds);
  return rhythms.filter(rhythm => !archived.has(rhythm.id));
}

export function archivedTodayRhythms(
  rhythms: readonly RhythmPreview[],
  archivedRhythmIds: readonly string[]
): RhythmPreview[] {
  const archived = new Set(archivedRhythmIds);
  return rhythms.filter(rhythm => archived.has(rhythm.id));
}

export function archiveRhythmId(
  savedRhythms: readonly SavedRhythm[],
  archivedRhythmIds: readonly string[],
  id: string
): string[] | undefined {
  if (!resolveTodayRhythms(savedRhythms).some(rhythm => rhythm.id === id)
    || archivedRhythmIds.includes(id)) return undefined;
  return [...archivedRhythmIds, id];
}

export function restoreRhythmId(
  savedRhythms: readonly SavedRhythm[],
  archivedRhythmIds: readonly string[],
  id: string
): string[] | undefined {
  if (!resolveTodayRhythms(savedRhythms).some(rhythm => rhythm.id === id)
    || !archivedRhythmIds.includes(id)) return undefined;
  return archivedRhythmIds.filter(archivedId => archivedId !== id);
}

export function rhythmsForCategory(
  rhythms: readonly RhythmPreview[],
  categoryId: RhythmCategoryId
): RhythmPreview[] {
  return rhythms.filter(rhythm => rhythm.categoryIds?.includes(categoryId) === true);
}
