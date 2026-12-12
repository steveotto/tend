import {
  parsePreviewBackup,
  parsePreviewBackupForReadOnlyRecovery,
  PREVIEW_SCHEMA_VERSION
} from './preview-state.ts';
import type {
  PreviewData,
  PreviewEnvelope,
  PreviewSchemaVersion,
  PreviewValidationDiagnostic
} from './preview-state.ts';
import { rhythmTimeValueFromLabel, rhythmTimeValueFromLegacyLabel } from './rhythm-schedule.ts';
import { createDefaultTimeBlockSettings } from './time-blocks.ts';
import type { RhythmTimeLabel, RhythmTimeValue, RhythmSchedule } from './rhythm-schedule.ts';
import type { SavedRhythm } from './rhythm-editor.ts';
import { createCardioData } from './cardio.ts';
import { createFlexibilityData } from './flexibility.ts';
import { createFriendshipData } from './friendships.ts';
import {
  defaultCategoryPreferences,
  defaultFoundationPreferences
} from './category-availability.ts';

export const PROPOSED_PREVIEW_SCHEMA_VERSION = PREVIEW_SCHEMA_VERSION;

export type ProposedSavedRhythmV4 = Omit<SavedRhythm, 'cadence' | 'timeLabel'> & {
  cadence: string;
  timeLabel: RhythmTimeLabel;
  timeOfDay: RhythmTimeValue;
  schedule?: RhythmSchedule;
  personal?: boolean;
};

export type ProposedPreviewDataV4 = Omit<PreviewData, 'savedRhythms'> & {
  savedRhythms: ProposedSavedRhythmV4[];
};

export type ProposedPreviewEnvelopeV4 = {
  format: 'tend.synthetic-preview';
  schemaVersion: typeof PROPOSED_PREVIEW_SCHEMA_VERSION;
  data: ProposedPreviewDataV4;
};

export type PreviewV4MigrationResult =
  | {
      valid: true;
      envelope: PreviewEnvelope;
      sourceSchemaVersion: PreviewSchemaVersion;
      warning?: PreviewValidationDiagnostic;
    }
  | { valid: false; kind: 'invalid' | 'unsupported'; message: string };

export function migratePreviewToProposedV4(
  raw: string,
  currentDate: string,
  options: { readOnlyRecovery?: boolean } = {}
): PreviewV4MigrationResult {
  const parsed = options.readOnlyRecovery
    ? parsePreviewBackupForReadOnlyRecovery(raw, currentDate)
    : parsePreviewBackup(raw, currentDate);
  if (!parsed.valid) return parsed;
  const warning = parsed.warning;
  const warningField = warning ? { warning } : {};
  if (parsed.sourceSchemaVersion === 8 || parsed.sourceSchemaVersion === 9
    || parsed.sourceSchemaVersion === 10 || parsed.sourceSchemaVersion === 11
    || parsed.sourceSchemaVersion === 12 || parsed.sourceSchemaVersion === 13
    || parsed.sourceSchemaVersion === 14 || parsed.sourceSchemaVersion === 15
    || parsed.sourceSchemaVersion === 16 || parsed.sourceSchemaVersion === 17 || parsed.sourceSchemaVersion === 18) {
    return { valid: true, envelope: parsed.envelope, sourceSchemaVersion: parsed.sourceSchemaVersion, ...warningField };
  }
  if (parsed.sourceSchemaVersion === 19 || parsed.sourceSchemaVersion === 20
    || parsed.sourceSchemaVersion === 21 || parsed.sourceSchemaVersion === 22
    || parsed.sourceSchemaVersion === 23 || parsed.sourceSchemaVersion === 24
    || parsed.sourceSchemaVersion === 25 || parsed.sourceSchemaVersion === 26 || parsed.sourceSchemaVersion === 27
    || parsed.sourceSchemaVersion === 28 || parsed.sourceSchemaVersion === 29
    || parsed.sourceSchemaVersion === 30 || parsed.sourceSchemaVersion === 31
    || parsed.sourceSchemaVersion === 32 || parsed.sourceSchemaVersion === 33
    || parsed.sourceSchemaVersion === 34
    || parsed.sourceSchemaVersion === 35
    || parsed.sourceSchemaVersion === 36
    || parsed.sourceSchemaVersion === 37
    || parsed.sourceSchemaVersion === 38
    || parsed.sourceSchemaVersion === 39
    || parsed.sourceSchemaVersion === 40
    || parsed.sourceSchemaVersion === 41
    || parsed.sourceSchemaVersion === 42
    || parsed.sourceSchemaVersion === 43
    || parsed.sourceSchemaVersion === 44
    || parsed.sourceSchemaVersion === 45
    || parsed.sourceSchemaVersion === 46
    || parsed.sourceSchemaVersion === 47
    || parsed.sourceSchemaVersion === 48
    || parsed.sourceSchemaVersion === 49
    || parsed.sourceSchemaVersion === 50
    || parsed.sourceSchemaVersion === 51
    || parsed.sourceSchemaVersion === 52
    || parsed.sourceSchemaVersion === 53
    || parsed.sourceSchemaVersion === 54
    || parsed.sourceSchemaVersion === 55
    || parsed.sourceSchemaVersion === 56
    || parsed.sourceSchemaVersion === 57
    || parsed.sourceSchemaVersion === 58
    || parsed.sourceSchemaVersion === 59
    || parsed.sourceSchemaVersion === 60
    || parsed.sourceSchemaVersion === 61
    || parsed.sourceSchemaVersion === 62
    || parsed.sourceSchemaVersion === 63
    || parsed.sourceSchemaVersion === 64
    || parsed.sourceSchemaVersion === 65
    || parsed.sourceSchemaVersion === PREVIEW_SCHEMA_VERSION) {
    return { valid: true, envelope: parsed.envelope, sourceSchemaVersion: parsed.sourceSchemaVersion, ...warningField };
  }
  if (parsed.sourceSchemaVersion === 7) {
    return { valid: true, envelope: parsed.envelope, sourceSchemaVersion: 7, ...warningField };
  }
  if (parsed.sourceSchemaVersion === 6) {
    return { valid: true, envelope: parsed.envelope, sourceSchemaVersion: 6, ...warningField };
  }
  if (parsed.sourceSchemaVersion === 5) {
    return { valid: true, envelope: parsed.envelope, sourceSchemaVersion: 5, ...warningField };
  }
  if (parsed.sourceSchemaVersion === 4) {
    const savedRhythms: ProposedSavedRhythmV4[] = [];
    for (const rhythm of parsed.envelope.data.savedRhythms) {
      const timeOfDay = rhythm.timeOfDay ?? rhythmTimeValueFromLabel(rhythm.timeLabel);
      if (!timeOfDay) {
        return { valid: false, kind: 'invalid', message: `No v4 time value is mapped for "${rhythm.timeLabel}".` };
      }
      savedRhythms.push({ ...rhythm, timeOfDay });
    }
    return {
      valid: true,
      envelope: { ...parsed.envelope, data: { ...parsed.envelope.data, savedRhythms } },
      sourceSchemaVersion: 4,
      ...warningField
    };
  }

  const savedRhythms: ProposedSavedRhythmV4[] = [];
  for (const rhythm of parsed.envelope.data.savedRhythms) {
    const timeOfDay = rhythmTimeValueFromLegacyLabel(rhythm.timeLabel);
    if (!timeOfDay) {
      return {
        valid: false,
        kind: 'invalid',
        message: `The existing time value "${rhythm.timeLabel}" has no supported v4 mapping. Preserve the original recovery before resolving it; no changes were written.`
      };
    }
    savedRhythms.push({ ...rhythm, timeOfDay });
  }

  return {
    valid: true,
    sourceSchemaVersion: parsed.sourceSchemaVersion,
    ...warningField,
    envelope: {
      format: parsed.envelope.format,
      schemaVersion: PROPOSED_PREVIEW_SCHEMA_VERSION,
      data: {
        goals: parsed.envelope.data.goals,
        completedRhythmIds: parsed.envelope.data.completedRhythmIds,
        savedRhythms,
        archivedRhythmIds: parsed.envelope.data.archivedRhythmIds,
        datedRhythmCompletions: [],
        activeRhythmCompletions: [],
        rhythmCompletionOverrides: [],
        removedSeedCompletionIds: [],
        rhythmHistoryIds: [],
        strength: parsed.envelope.data.strength,
        weight: parsed.envelope.data.weight,
        cardio: createCardioData(),
        flexibility: createFlexibilityData(),
        friendships: createFriendshipData(),
        people: parsed.envelope.data.people.map(person => ({ ...person })),
        peopleGroups: parsed.envelope.data.peopleGroups,
        personDetails: parsed.envelope.data.personDetails,
        personNotes: [],
        prayerRequests: [],
        personSparks: [],
        timeBlocks: createDefaultTimeBlockSettings(),
        showTended: false,
        showCalendarOnToday: true,
        categoryPreferences: { ...defaultCategoryPreferences },
        foundationPreferences: { ...defaultFoundationPreferences },
        prayerEnabled: true,
        todayView: 'now',
        surveyTab: 'review',
        surveyAheadPinnedItems: [],
        planningSettings: [],
        planningPlans: [],
        textSize: 'small',
        calendarSources: parsed.envelope.data.calendarSources
      }
    }
  };
}
