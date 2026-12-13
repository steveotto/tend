import { cleanup, fireEvent, render as testingRender, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.tsx';
import { PreviewBackupImportControl } from '../src/components/PreviewBackupImportControl.tsx';
import { createAuthenticatedPreviewIdentity } from '../src/domain/preview-identity.ts';
import type { PreviewAccountBackupApi } from '../src/storage/preview-account-backup.ts';
import { PreviewDataControls } from '../src/components/PreviewDataControls.tsx';
import {
  createPreviewEnvelope,
  createSamplePreviewData,
  parsePreviewBackup,
  PREVIEW_SCHEMA_VERSION,
  validatePreviewEnvelope
} from '../src/domain/preview-state.ts';
import { createStrengthData, createStrengthGuidedSession } from '../src/domain/strength.ts';
import { createWeightData } from '../src/domain/weight.ts';
import { createCardioData } from '../src/domain/cardio.ts';
import { createFlexibilityData } from '../src/domain/flexibility.ts';
import { createFriendshipData } from '../src/domain/friendships.ts';
import { createPersonPickerGroups, createSamplePeople, setPersonGroupMembership } from '../src/domain/preview-data.ts';
import { createDefaultTimeBlockSettings } from '../src/domain/time-blocks.ts';
import {
  defaultCategoryPreferences,
  defaultFoundationPreferences
} from '../src/domain/category-availability.ts';
import type { StrengthSavedWorkout } from '../src/domain/strength.ts';
import {
  browserPreviewStorage,
  loadPreviewImportRecovery,
  loadPreview,
  loadRawRecoveryCopy,
  loadV1RecoveryCopy,
  loadV2RecoveryCopy,
  loadV3RecoveryCopy,
  loadV4RecoveryCopy,
  loadV5RecoveryCopy,
  loadV6RecoveryCopy,
  loadV7RecoveryCopy,
  loadV8RecoveryCopy,
  loadV9RecoveryCopy,
  loadV11RecoveryCopy,
  loadV12RecoveryCopy,
  loadV14RecoveryCopy,
  loadV16RecoveryCopy,
  loadV17RecoveryCopy,
  loadV18RecoveryCopy,
  loadV20RecoveryCopy,
  loadV21RecoveryCopy,
  loadV24RecoveryCopy,
  loadV25RecoveryCopy,
  loadV27RecoveryCopy,
  loadV28RecoveryCopy,
  loadV29RecoveryCopy,
  loadV30RecoveryCopy,
  loadV31RecoveryCopy,
  loadV32RecoveryCopy,
  loadV33RecoveryCopy,
  loadV34RecoveryCopy,
  loadV40RecoveryCopy,
  loadV41RecoveryCopy,
  loadV42RecoveryCopy,
  loadV43RecoveryCopy,
  loadV44RecoveryCopy,
  loadV45RecoveryCopy,
  loadV46RecoveryCopy,
  loadV55RecoveryCopy,
  createPreviewStorageScope,
  PREVIEW_ACCOUNT_STORAGE_PREFIX,
  loadV39RecoveryCopy,
  PREVIEW_V19_RECOVERY_KEY,
  PREVIEW_RAW_RECOVERY_KEY,
  PREVIEW_CATEGORY_RECOVERY_KEY,
  PREVIEW_STORAGE_KEY,
  PREVIEW_IMPORT_RECOVERY_KEY,
  PREVIEW_V1_RECOVERY_KEY,
  PREVIEW_V2_RECOVERY_KEY,
  PREVIEW_V3_RECOVERY_KEY,
  PREVIEW_V4_RECOVERY_KEY,
  PREVIEW_V5_RECOVERY_KEY,
  PREVIEW_V6_RECOVERY_KEY,
  PREVIEW_V7_RECOVERY_KEY,
  PREVIEW_V8_RECOVERY_KEY,
  PREVIEW_V9_RECOVERY_KEY,
  PREVIEW_V10_RECOVERY_KEY,
  PREVIEW_V11_RECOVERY_KEY,
  PREVIEW_V12_RECOVERY_KEY,
  PREVIEW_V14_RECOVERY_KEY,
  PREVIEW_V16_RECOVERY_KEY,
  PREVIEW_V17_RECOVERY_KEY,
  PREVIEW_V18_RECOVERY_KEY,
  PREVIEW_V20_RECOVERY_KEY,
  PREVIEW_V21_RECOVERY_KEY,
  PREVIEW_V24_RECOVERY_KEY,
  PREVIEW_V25_RECOVERY_KEY,
  PREVIEW_V27_RECOVERY_KEY,
  PREVIEW_V28_RECOVERY_KEY,
  PREVIEW_V29_RECOVERY_KEY,
  PREVIEW_V30_RECOVERY_KEY,
  PREVIEW_V31_RECOVERY_KEY,
  PREVIEW_V32_RECOVERY_KEY,
  PREVIEW_V33_RECOVERY_KEY,
  PREVIEW_V34_RECOVERY_KEY,
  PREVIEW_V39_RECOVERY_KEY,
  PREVIEW_V40_RECOVERY_KEY,
  PREVIEW_V41_RECOVERY_KEY,
  PREVIEW_V42_RECOVERY_KEY,
  PREVIEW_V43_RECOVERY_KEY,
  PREVIEW_V44_RECOVERY_KEY,
  PREVIEW_V45_RECOVERY_KEY,
  PREVIEW_V64_RECOVERY_KEY,
  PREVIEW_V66_RECOVERY_KEY,
  PREVIEW_V46_RECOVERY_KEY,
  PREVIEW_V47_RECOVERY_KEY,
  PREVIEW_V55_RECOVERY_KEY,
  PREVIEW_V56_RECOVERY_KEY,
  PREVIEW_V57_RECOVERY_KEY,
  PREVIEW_V58_RECOVERY_KEY,
  loadV47RecoveryCopy,
  loadV56RecoveryCopy,
  loadV57RecoveryCopy,
  loadV58RecoveryCopy,
  writePreview
} from '../src/storage/preview-storage.ts';
import { createRhythmSeason } from '../src/domain/rhythm-seasons.ts';
import { rhythmSeasonInclusiveEndDate } from '../src/domain/rhythm-seasons.ts';
import { selectDailyRhythmScore } from '../src/domain/rhythm-scoring.ts';
import type { PreviewData } from '../src/domain/preview-state.ts';
import { localDateString } from '../src/domain/money-goals.ts';
import { addCalendarDays } from '../src/domain/rhythm-occurrences.ts';
import { createRhythmSnoozePeriod } from '../src/domain/rhythm-snooze.ts';
import { withPreSparkSchema } from './legacy-preview-fixtures.ts';
import { installMemoryStorage, MemoryStorage } from './memory-storage.ts';

function render(ui: Parameters<typeof testingRender>[0]) {
  return testingRender(ui);
}

function expandAllTodayGroups() {
  const fullDayButton = document.querySelector<HTMLButtonElement>('.home-today-plan__view-switch button:last-child');
  if (fullDayButton?.getAttribute('aria-pressed') !== 'true' && fullDayButton) fireEvent.click(fullDayButton);
  for (const button of document.querySelectorAll<HTMLButtonElement>('.home-today-plan__row:not(.home-today-plan__row--tended)')) {
    if (button.getAttribute('aria-expanded') === 'false') fireEvent.click(button);
  }
}

beforeEach(installMemoryStorage);
afterEach(() => {
  cleanup();
  const historyState = { ...(window.history.state ?? {}) };
  delete historyState.tendPersonProfileId;
  window.history.replaceState(historyState, '', window.location.href);
  window.localStorage.removeItem(PREVIEW_STORAGE_KEY);
  window.localStorage.removeItem(PREVIEW_RAW_RECOVERY_KEY);
  window.localStorage.removeItem(PREVIEW_V1_RECOVERY_KEY);
  window.localStorage.removeItem(PREVIEW_V2_RECOVERY_KEY);
  window.localStorage.removeItem(PREVIEW_V3_RECOVERY_KEY);
  window.localStorage.removeItem(PREVIEW_V4_RECOVERY_KEY);
  window.localStorage.removeItem(PREVIEW_V5_RECOVERY_KEY);
  window.localStorage.removeItem(PREVIEW_V6_RECOVERY_KEY);
  window.localStorage.removeItem(PREVIEW_V7_RECOVERY_KEY);
  window.localStorage.removeItem(PREVIEW_V8_RECOVERY_KEY);
  window.localStorage.removeItem(PREVIEW_V9_RECOVERY_KEY);
  window.localStorage.removeItem(PREVIEW_V10_RECOVERY_KEY);
  window.localStorage.removeItem(PREVIEW_V11_RECOVERY_KEY);
  window.localStorage.removeItem(PREVIEW_V12_RECOVERY_KEY);
  window.localStorage.removeItem(PREVIEW_V14_RECOVERY_KEY);
  window.localStorage.removeItem(PREVIEW_V16_RECOVERY_KEY);
  window.localStorage.removeItem(PREVIEW_V17_RECOVERY_KEY);
  window.localStorage.removeItem(PREVIEW_V18_RECOVERY_KEY);
  window.localStorage.removeItem(PREVIEW_V20_RECOVERY_KEY);
  window.localStorage.removeItem(PREVIEW_V21_RECOVERY_KEY);
  window.localStorage.removeItem(PREVIEW_V25_RECOVERY_KEY);
  window.localStorage.removeItem(PREVIEW_V24_RECOVERY_KEY);
  window.localStorage.removeItem(PREVIEW_V27_RECOVERY_KEY);
  window.localStorage.removeItem(PREVIEW_V31_RECOVERY_KEY);
  window.localStorage.removeItem(PREVIEW_V32_RECOVERY_KEY);
  window.localStorage.removeItem(PREVIEW_V33_RECOVERY_KEY);
  window.localStorage.removeItem(PREVIEW_V34_RECOVERY_KEY);
  window.localStorage.removeItem(PREVIEW_V43_RECOVERY_KEY);
  window.localStorage.removeItem(PREVIEW_V44_RECOVERY_KEY);
  window.localStorage.removeItem(PREVIEW_V45_RECOVERY_KEY);
  window.localStorage.removeItem(PREVIEW_V46_RECOVERY_KEY);
  window.localStorage.removeItem(PREVIEW_V47_RECOVERY_KEY);
  window.localStorage.removeItem(PREVIEW_V55_RECOVERY_KEY);
  window.localStorage.removeItem(PREVIEW_V56_RECOVERY_KEY);
  window.localStorage.removeItem(PREVIEW_V57_RECOVERY_KEY);
  window.localStorage.removeItem(PREVIEW_V58_RECOVERY_KEY);
  vi.unstubAllGlobals();
});

function sampleWithHistory(): PreviewData {
  const data = createSamplePreviewData();
  data.goals[0]!.correctionHistory.push({
    effectiveDate: '2026-10-18',
    previousBalanceMinor: 120_000,
    previousNote: 'Earlier value',
    replacedAt: '2026-10-20T12:30:00.000Z'
  });
  data.completedRhythmIds = ['sample-pray-together'];
  return data;
}

function olderSchemaRaw(version: 43 | 44 | 45, data = sampleWithHistory()): string {
  const current = JSON.parse(JSON.stringify(createPreviewEnvelope(data))) as {
    schemaVersion: number;
    data: { goals: Array<Record<string, unknown>> };
  };
  const envelope = withPreSparkSchema(current as ReturnType<typeof createPreviewEnvelope>, version);
  for (const goal of envelope.data.goals) {
    if (version < 45) delete goal.foundationId;
    if (version === 43) delete goal.supportingRhythmIds;
  }
  return JSON.stringify(envelope);
}

function schema46Raw(data = sampleWithHistory()): string {
  const current = JSON.parse(JSON.stringify(createPreviewEnvelope(data))) as {
    schemaVersion: number;
    data: Record<string, unknown>;
  };
  const envelope = withPreSparkSchema(current as ReturnType<typeof createPreviewEnvelope>, 46);
  delete (envelope.data as Record<string, unknown>).foundationPreferences;
  delete (envelope.data as Record<string, unknown>).prayerEnabled;
  return JSON.stringify(envelope);
}

function schema47Raw(data = sampleWithHistory()): string {
  const current = JSON.parse(JSON.stringify(createPreviewEnvelope(data))) as {
    schemaVersion: number;
    data: Record<string, unknown>;
  };
  const envelope = withPreSparkSchema(current as ReturnType<typeof createPreviewEnvelope>, 47);
  delete (envelope.data as Record<string, unknown>).prayerEnabled;
  return JSON.stringify(envelope);
}

function versionOneRaw(data: PreviewData): string {
  const envelope = createPreviewEnvelope(data);
  return JSON.stringify({
    format: envelope.format,
    schemaVersion: 1,
    data: {
      goals: envelope.data.goals,
      completedRhythmIds: envelope.data.completedRhythmIds
    }
  });
}

function versionTwoRaw(data: PreviewData): string {
  const envelope = createPreviewEnvelope(data);
  return JSON.stringify({
    format: envelope.format,
    schemaVersion: 2,
    data: {
      goals: envelope.data.goals,
      completedRhythmIds: envelope.data.completedRhythmIds,
      savedRhythms: legacySavedRhythms(envelope.data.savedRhythms)
    }
  });
}

function versionThreeRaw(data: PreviewData): string {
  const envelope = createPreviewEnvelope(data);
  return JSON.stringify({
    format: envelope.format,
    schemaVersion: 3,
    data: {
      goals: envelope.data.goals,
      completedRhythmIds: envelope.data.completedRhythmIds,
      savedRhythms: legacySavedRhythms(envelope.data.savedRhythms),
      archivedRhythmIds: envelope.data.archivedRhythmIds
    }
  });
}

function versionFourRaw(data: PreviewData): string {
  const envelope = createPreviewEnvelope(data);
  return JSON.stringify({
    format: envelope.format,
    schemaVersion: 4,
    data: {
      goals: envelope.data.goals,
      completedRhythmIds: envelope.data.completedRhythmIds,
      savedRhythms: envelope.data.savedRhythms,
      archivedRhythmIds: envelope.data.archivedRhythmIds
    }
  });
}

function versionFiveRaw(data: PreviewData): string {
  const envelope = createPreviewEnvelope(data);
  return JSON.stringify({
    format: envelope.format,
    schemaVersion: 5,
    data: {
      goals: envelope.data.goals,
      completedRhythmIds: envelope.data.completedRhythmIds,
      savedRhythms: envelope.data.savedRhythms,
      archivedRhythmIds: envelope.data.archivedRhythmIds,
      datedRhythmCompletions: envelope.data.datedRhythmCompletions,
      activeRhythmCompletions: envelope.data.activeRhythmCompletions
    }
  });
}

function versionSixRaw(data: PreviewData): string {
  const envelope = createPreviewEnvelope(data);
  const {
    rhythmHistoryIds: _rhythmHistoryIds,
    strength: _strength,
    weight: _weight,
    cardio: _cardio,
    friendships: _friendships,
    people: _people,
    peopleGroups: _peopleGroups,
    personDetails: _personDetails,
    personNotes: _personNotes,
    personSparks: _personSparks,
    surveyTab: _surveyTab,
    ...legacyData
  } = envelope.data;
  return JSON.stringify({
    ...envelope,
    schemaVersion: 6,
    data: {
      ...legacyData,
      savedRhythms: envelope.data.savedRhythms.map(rhythm => {
        const { scoring: _ignored, ...legacyRhythm } = rhythm;
        return legacyRhythm;
      })
    }
  });
}

function versionSevenRaw(data: PreviewData): string {
  const envelope = JSON.parse(versionEightRaw(data)) as ReturnType<typeof createPreviewEnvelope>;
  const { personNotes: _personNotes, ...legacyData } = envelope.data;
  return JSON.stringify({
    ...envelope,
    schemaVersion: 7,
    data: {
      ...legacyData,
      savedRhythms: envelope.data.savedRhythms.map(rhythm => {
        const {
          createdLocalDate: _createdLocalDate,
          createdTimeZone: _createdTimeZone,
          dailyBackfillAllowed: _dailyBackfillAllowed,
          ...versionSevenRhythm
        } = rhythm;
        return versionSevenRhythm;
      })
    }
  });
}

function versionEightRaw(data: PreviewData): string {
  const envelope = createPreviewEnvelope(data);
  const {
    rhythmHistoryIds: _rhythmHistoryIds,
    strength: _strength,
    weight: _weight,
    cardio: _cardio,
    friendships: _friendships,
    people: _people,
    peopleGroups: _peopleGroups,
    personDetails: _personDetails,
    personNotes: _personNotes,
    personSparks: _personSparks,
    surveyTab: _surveyTab,
    ...legacyData
  } = envelope.data;
  return JSON.stringify({
    ...envelope,
    schemaVersion: 8,
    data: {
      ...legacyData,
      savedRhythms: envelope.data.savedRhythms.map(rhythm => ({
        ...rhythm,
        ...(rhythm.scoring === undefined ? {} : {
          scoring: {
            trackingStartDate: rhythm.scoring.trackingStartDate,
            timeZone: rhythm.scoring.timeZone,
            scheduleHistory: rhythm.scoring.scheduleHistory
              .filter((segment): segment is Extract<typeof segment, { kind: 'scheduled' }> => segment.kind === 'scheduled')
              .map((segment, index, segments) => {
              const next = segments[index + 1];
              return {
                startDate: segment.startDate,
                ...(next === undefined ? {} : {
                  endDate: addCalendarDays(next.startDate, -1)
                }),
                schedule: segment.schedule
              };
            })
          }
        })
      }))
    }
  });
}

function versionNineRaw(data: PreviewData): string {
  const envelope = createPreviewEnvelope(data);
  const {
    rhythmHistoryIds: _rhythmHistoryIds,
    strength: _strength,
    weight: _weight,
    cardio: _cardio,
    friendships: _friendships,
    people: _people,
    peopleGroups: _peopleGroups,
    personDetails: _personDetails,
    personNotes: _personNotes,
    personSparks: _personSparks,
    surveyTab: _surveyTab,
    ...legacyData
  } = envelope.data;
  return JSON.stringify({ ...envelope, schemaVersion: 9, data: legacyData });
}

function versionTenRaw(data: PreviewData): string {
  const envelope = createPreviewEnvelope(data);
  const {
    strength: _strength,
    weight: _weight,
    cardio: _cardio,
    friendships: _friendships,
    people: _people,
    peopleGroups: _peopleGroups,
    personDetails: _personDetails,
    personNotes: _personNotes,
    personSparks: _personSparks,
    surveyTab: _surveyTab,
    ...legacyData
  } = envelope.data;
  return JSON.stringify({
    ...envelope,
    schemaVersion: 10,
    data: {
      ...legacyData,
      savedRhythms: envelope.data.savedRhythms.map(rhythm => ({
        ...rhythm,
        ...(rhythm.scoring === undefined ? {} : {
          scoring: {
            ...rhythm.scoring,
            scheduleHistory: rhythm.scoring.scheduleHistory.map(segment => {
              if (segment.kind === 'unknown') throw new Error('Schema v10 does not support unknown schedule history.');
              const { timeOfDay: _timeOfDay, ...v10Segment } = segment;
              return v10Segment;
            })
          }
        })
      }))
    }
  });
}

function legacySavedRhythms(rhythms: PreviewData['savedRhythms']) {
  return rhythms.map(rhythm => ({
    id: rhythm.id,
    title: rhythm.title,
    ...(rhythm.description === undefined ? {} : { description: rhythm.description }),
    cadence: rhythm.cadence,
    timeLabel: rhythm.timeLabel,
    personIds: [...rhythm.personIds],
    categoryIds: [...rhythm.categoryIds]
  }));
}

function storageFixture(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); }
  };
  return { storage, values };
}

function recentLegacySourceRaw(version: 61 | 62 | 63 | 64): string {
  const envelope = createPreviewEnvelope(createSamplePreviewData());
  const data = JSON.parse(JSON.stringify(envelope.data)) as Record<string, unknown> & {
    savedRhythms: Array<Record<string, unknown>>;
  };
  delete data.planningSettings;
  delete data.planningPlans;
  if (version < 63) delete data.surveyAheadPinnedItems;
  if (version < 64) delete data.showScoringFeedback;
  for (const rhythm of data.savedRhythms) delete rhythm.snoozePeriods;
  return JSON.stringify({ ...envelope, schemaVersion: version, data }, null, 2);
}

function alteredEnvelope(change: (value: Record<string, unknown>) => void): unknown {
  const value: unknown = JSON.parse(JSON.stringify(createPreviewEnvelope(sampleWithHistory())));
  change(value as Record<string, unknown>);
  return value;
}

function setDownloadMocks() {
  const createObjectURL = vi.fn((_blob: Blob) => 'blob:synthetic-preview');
  const revokeObjectURL = vi.fn();
  vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  return { createObjectURL, revokeObjectURL };
}

describe('synthetic preview storage adapter and envelope', () => {
  it('preserves exact v65 bytes and upgrades the envelope through v68', () => {
    const data = createSamplePreviewData();
    const oldRaw = JSON.stringify({ ...createPreviewEnvelope(data), schemaVersion: 65 }, null, 2);
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: oldRaw });
    data.personSparks = [{ id: 'local-only-spark', ownerId: data.people[0]!.id, title: 'Read the note',
      sharedWith: [], alsoLogConnection: false, archived: false, completed: false, completionHistory: [] }];
    const saved = writePreview(storage, data, oldRaw, { currentDate: '2026-12-09' });
    expect(saved.kind).toBe('saved');
    expect(values.get(PREVIEW_STORAGE_KEY + ':v65-recovery')).toBe(oldRaw);
    const loaded = loadPreview(storage, '2026-12-09');
    expect(loaded.kind).toBe('loaded');
    if (loaded.kind !== 'loaded') return;
    expect(JSON.parse(loaded.raw).schemaVersion).toBe(PREVIEW_SCHEMA_VERSION);
    expect(loaded.data.personSparks[0]?.alsoLogConnection).toBe(false);
  });

  it('preserves and upgrades exact v64 bytes while retaining current draft values across reloads', () => {
    const oldRaw = recentLegacySourceRaw(64);
    const source = parsePreviewBackup(oldRaw, '2026-12-12');
    expect(source.valid).toBe(true);
    if (!source.valid) return;

    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: oldRaw });
    const draft = { ...source.envelope.data, textSize: 'large' as const };
    const saved = writePreview(storage, draft, oldRaw, { currentDate: '2026-12-12' });

    expect(saved.kind).toBe('saved');
    expect(values.get(PREVIEW_V64_RECOVERY_KEY)).toBe(oldRaw);
    expect(values.get(PREVIEW_STORAGE_KEY)).not.toBe(oldRaw);
    const reloaded = loadPreview(storage, '2026-12-12');
    expect(reloaded.kind).toBe('loaded');
    if (reloaded.kind !== 'loaded') return;
    expect(reloaded.data.textSize).toBe('large');

    const nextDraft = { ...reloaded.data, textSize: 'small' as const };
    expect(writePreview(storage, nextDraft, reloaded.raw, { currentDate: '2026-12-12' }).kind)
      .toBe('saved');
    expect(values.get(PREVIEW_V64_RECOVERY_KEY)).toBe(oldRaw);
    const final = loadPreview(storage, '2026-12-12');
    expect(final.kind).toBe('loaded');
    if (final.kind === 'loaded') expect(final.data.textSize).toBe('small');
  });

  it.each([61, 62, 63, 64] as const)('maps and preserves supported v%s source data through the shared upgrade path', version => {
    const oldRaw = recentLegacySourceRaw(version);
    const source = parsePreviewBackup(oldRaw, '2026-12-12');
    expect(source.valid).toBe(true);
    if (!source.valid) return;

    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: oldRaw });
    expect(writePreview(storage, source.envelope.data, oldRaw, { currentDate: '2026-12-12' }).kind)
      .toBe('saved');
    expect(values.get(`${PREVIEW_STORAGE_KEY}:v${version}-recovery`)).toBe(oldRaw);
    const upgraded = parsePreviewBackup(values.get(PREVIEW_STORAGE_KEY)!, '2026-12-12');
    expect(upgraded.valid && upgraded.envelope.schemaVersion).toBe(PREVIEW_SCHEMA_VERSION);
  });

  it('reuses an identical v64 recovery copy and refuses to replace a different one', () => {
    const oldRaw = recentLegacySourceRaw(64);
    const source = parsePreviewBackup(oldRaw, '2026-12-12');
    expect(source.valid).toBe(true);
    if (!source.valid) return;

    const identical = storageFixture({
      [PREVIEW_STORAGE_KEY]: oldRaw,
      [PREVIEW_V64_RECOVERY_KEY]: oldRaw
    });
    expect(writePreview(identical.storage, source.envelope.data, oldRaw, {
      currentDate: '2026-12-12'
    }).kind).toBe('saved');
    expect(identical.values.get(PREVIEW_V64_RECOVERY_KEY)).toBe(oldRaw);

    const existingDifferent = '{"synthetic":"different preserved source"}';
    const conflicting = storageFixture({
      [PREVIEW_STORAGE_KEY]: oldRaw,
      [PREVIEW_V64_RECOVERY_KEY]: existingDifferent
    });
    expect(writePreview(conflicting.storage, source.envelope.data, oldRaw, {
      currentDate: '2026-12-12'
    })).toMatchObject({
      kind: 'error',
      diagnostic: {
        code: 'device-save.immutable-recovery-copy-conflict',
        sourceSchemaVersion: 64,
        recoveryKeyLookup: 'conflicting-copy'
      }
    });
    expect(conflicting.values.get(PREVIEW_STORAGE_KEY)).toBe(oldRaw);
    expect(conflicting.values.get(PREVIEW_V64_RECOVERY_KEY)).toBe(existingDifferent);
  });

  it.each([
    {
      failure: 'quota',
      errorName: 'QuotaExceededError',
      recoveryFailure: { kind: 'backup-write-exception', errorName: 'QuotaExceededError' }
    },
    {
      failure: 'storage access denial',
      errorName: 'SecurityError',
      recoveryFailure: { kind: 'storage-read-exception', errorName: 'SecurityError' }
    },
    {
      failure: 'recovery readback mismatch',
      errorName: null,
      recoveryFailure: { kind: 'exact-byte-mismatch' }
    }
  ])('does not replace v64 canonical data after $failure', ({ errorName, recoveryFailure }) => {
    const oldRaw = recentLegacySourceRaw(64);
    const source = parsePreviewBackup(oldRaw, '2026-12-12');
    expect(source.valid).toBe(true);
    if (!source.valid) return;
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: oldRaw });
    const failingStorage = {
      getItem: (key: string) => {
        if (errorName === 'SecurityError' && key === PREVIEW_V64_RECOVERY_KEY) {
          throw new DOMException('Synthetic storage denial', 'SecurityError');
        }
        return storage.getItem(key);
      },
      setItem: (key: string, value: string) => {
        if (key === PREVIEW_V64_RECOVERY_KEY && errorName === 'QuotaExceededError') {
          throw new DOMException('Synthetic quota failure', 'QuotaExceededError');
        }
        if (key === PREVIEW_V64_RECOVERY_KEY && errorName === null) return;
        storage.setItem(key, value);
      }
    };

    expect(writePreview(failingStorage, source.envelope.data, oldRaw, {
      currentDate: '2026-12-12'
    })).toMatchObject({
      kind: 'error',
      diagnostic: {
        code: 'device-save.immutable-recovery-copy-failed',
        sourceSchemaVersion: 64,
        recoveryFailure
      }
    });
    expect(values.get(PREVIEW_STORAGE_KEY)).toBe(oldRaw);
    expect(values.has(PREVIEW_V64_RECOVERY_KEY)).toBe(false);
  });

  it('preserves the exact v66 source before upgrading Snooze data and unrelated fields', () => {
    const data = createSamplePreviewData();
    data.textSize = 'large';
    const oldRaw = JSON.stringify({ ...createPreviewEnvelope(data), schemaVersion: 66 }, null, 2);
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: oldRaw });
    const saved = writePreview(storage, data, oldRaw, { currentDate: '2026-12-11' });
    expect(saved.kind).toBe('saved');
    expect(values.get(PREVIEW_V66_RECOVERY_KEY)).toBe(oldRaw);
    const loaded = loadPreview(storage, '2026-12-11');
    expect(loaded.kind).toBe('loaded');
    if (loaded.kind !== 'loaded') return;
    expect(JSON.parse(loaded.raw).schemaVersion).toBe(PREVIEW_SCHEMA_VERSION);
    expect(loaded.data.savedRhythms.every(rhythm => rhythm.snoozePeriods === undefined)).toBe(true);
    expect(loaded.data.textSize).toBe('large');
  });

  it('leaves the exact v66 source untouched when its immutable recovery key already differs', () => {
    const data = createSamplePreviewData();
    const oldRaw = JSON.stringify({ ...createPreviewEnvelope(data), schemaVersion: 66 }, null, 2);
    const { storage, values } = storageFixture({
      [PREVIEW_STORAGE_KEY]: oldRaw,
      [PREVIEW_V66_RECOVERY_KEY]: 'a different preserved recovery copy'
    });
    const saved = writePreview(storage, data, oldRaw, { currentDate: '2026-12-11' });
    expect(saved.kind).toBe('error');
    expect(values.get(PREVIEW_STORAGE_KEY)).toBe(oldRaw);
    expect(values.get(PREVIEW_V66_RECOVERY_KEY)).toBe('a different preserved recovery copy');
  });

  it('round-trips durable Snooze periods through local storage and backup serialization', () => {
    const data = createSamplePreviewData();
    const rhythm = {
      id: 'user-rhythm-00000000-0000-4000-8000-000000000001',
      title: 'Round-trip Rhythm',
      cadence: 'Daily',
      timeLabel: 'Morning' as const,
      personIds: [],
      categoryIds: [],
      schedule: { frequency: 'daily' as const },
      createdLocalDate: '2026-12-01',
      createdTimeZone: 'UTC'
    };
    const snooze = createRhythmSnoozePeriod({
      id: 'round-trip-snooze',
      period: { startDate: '2026-12-11', endDateExclusive: '2026-12-14' },
      timeZone: 'UTC',
      now: new Date('2026-12-11T12:00:00.000Z'),
      currentDate: '2026-12-11',
      currentTime: '12:00'
    });
    data.savedRhythms = [{ ...rhythm, snoozePeriods: [snooze] }];
    const { storage } = storageFixture();
    const saved = writePreview(storage, data, null, { currentDate: '2026-12-11' });
    expect(saved.kind).toBe('saved');
    if (saved.kind !== 'saved') return;

    const loaded = loadPreview(storage, '2026-12-11');
    expect(loaded.kind).toBe('loaded');
    if (loaded.kind !== 'loaded') return;
    expect(loaded.data.savedRhythms[0]?.snoozePeriods).toEqual([snooze]);
    const backup = parsePreviewBackup(saved.raw, '2026-12-11');
    expect(backup.valid).toBe(true);
    if (backup.valid) {
      expect(backup.envelope.schemaVersion).toBe(PREVIEW_SCHEMA_VERSION);
      expect(backup.envelope.data.savedRhythms[0]?.snoozePeriods).toEqual([snooze]);
    }
  });

  it('reloads a date-only Spark unchanged and preserves the exact v55 recovery copy', () => {
    const data = createSamplePreviewData();
    data.personSparks = [{
      id: 'storage-dated-spark',
      ownerId: 'sample-person-avery',
      title: 'Take a walk',
      dueDate: '2026-03-08',
      sharedWith: ['sample-person-morgan'],
      archived: false,
      completed: false,
      completionHistory: []
    }];
    const { storage, values } = storageFixture();
    const initial = writePreview(storage, data, null, { currentDate: '2026-11-23' });
    expect(initial.kind).toBe('saved');
    const reloaded = loadPreview(storage, '2026-11-23');
    expect(reloaded.kind).toBe('loaded');
    if (reloaded.kind !== 'loaded') return;
    expect(reloaded.data.personSparks[0]?.dueDate).toBe('2026-03-08');

    const legacyData = createSamplePreviewData();
    legacyData.personSparks = [{
      id: 'legacy-undated-spark',
      ownerId: 'sample-person-avery',
      title: 'An older undated idea',
      sharedWith: [],
      archived: false,
      completed: false,
      completionHistory: []
    }];
    const raw = JSON.stringify(withPreSparkSchema(createPreviewEnvelope(legacyData), 55));
    values.set(PREVIEW_STORAGE_KEY, raw);
    const upgraded = loadPreview(storage, '2026-11-23');
    expect(upgraded.kind).toBe('loaded');
    if (upgraded.kind !== 'loaded') return;
    expect(writePreview(storage, upgraded.data, upgraded.raw, { currentDate: '2026-11-23' }).kind)
      .toBe('saved');
    expect(values.get(PREVIEW_V55_RECOVERY_KEY)).toBe(raw);
    expect(loadV55RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw });
  });

  it('downloads the exact current raw document before applying a validated restore', async () => {
    const user = userEvent.setup();
    const currentRaw = ` \n${JSON.stringify(createPreviewEnvelope(createSamplePreviewData()))}\n`;
    const importedData = createSamplePreviewData();
    importedData.goals[0]!.title = 'Imported synthetic goal';
    const sourceRaw = JSON.stringify(createPreviewEnvelope(importedData));
    const { createObjectURL } = setDownloadMocks();
    const operations: string[] = [];
    const onImport = vi.fn(() => {
      operations.push('write');
      return null;
    });

    render(
      <PreviewBackupImportControl
        data={createSamplePreviewData()}
        status={{ kind: 'saved' }}
        currentDate="2026-10-21"
        currentRaw={currentRaw}
        onImport={onImport}
      />
    );
    await user.upload(
      screen.getByLabelText('Import preview backup'),
      new File([sourceRaw], 'synthetic-preview.json', { type: 'application/json' })
    );
    const dialog = await screen.findByRole('dialog', { name: 'Replace preview data?' });
    expect(within(dialog).getByText(/exact saved document is downloaded/)).toBeTruthy();

    const originalCreateObjectURL = createObjectURL.getMockImplementation();
    createObjectURL.mockImplementation(blob => {
      operations.push('download');
      return originalCreateObjectURL?.(blob) ?? 'blob:synthetic-preview';
    });
    await user.click(within(dialog).getByRole('button', { name: 'Replace with backup' }));

    expect(operations).toEqual(['download', 'write']);
    expect(await createObjectURL.mock.calls[0]![0].text()).toBe(currentRaw);
    expect(onImport).toHaveBeenCalledWith(importedData, sourceRaw);
    expect(await screen.findByText('Preview backup imported.')).toBeTruthy();
  });

  it('does not replace preview data when the automatic raw recovery download fails', async () => {
    const user = userEvent.setup();
    const importedData = createSamplePreviewData();
    const sourceRaw = JSON.stringify(createPreviewEnvelope(importedData));
    const onImport = vi.fn(() => null);
    vi.stubGlobal('URL', {
      createObjectURL: vi.fn(() => { throw new Error('Downloads are blocked.'); }),
      revokeObjectURL: vi.fn()
    });

    render(
      <PreviewBackupImportControl
        data={createSamplePreviewData()}
        status={{ kind: 'saved' }}
        currentDate="2026-10-21"
        currentRaw="exact stored raw source"
        onImport={onImport}
      />
    );
    await user.upload(
      screen.getByLabelText('Import preview backup'),
      new File([sourceRaw], 'synthetic-preview.json', { type: 'application/json' })
    );
    const dialog = await screen.findByRole('dialog', { name: 'Replace preview data?' });
    await user.click(within(dialog).getByRole('button', { name: 'Replace with backup' }));

    expect(onImport).not.toHaveBeenCalled();
    expect(await screen.findByText(
      'The current preview recovery could not be downloaded, so nothing was replaced. Downloads are blocked.'
    )).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Replace preview data?' })).toBeTruthy();
  });

  it('persists Show tended and Calendar sources in schema 37 and migrates schemas 34/35', () => {
    const data = createSamplePreviewData();
    const current = createPreviewEnvelope({ ...data, showTended: true });
    expect(current.schemaVersion).toBe(PREVIEW_SCHEMA_VERSION);
    expect(validatePreviewEnvelope(current, '2026-10-31')).toMatchObject({
      valid: true,
      envelope: { data: { showTended: true } }
    });

    const schema35Data = { ...current.data } as Partial<typeof current.data>;
    delete schema35Data.calendarSources;
    const migrated35 = validatePreviewEnvelope(
      withPreSparkSchema(current, 35, schema35Data),
      '2026-10-31'
    );
    expect(migrated35).toMatchObject({
      valid: true,
      sourceSchemaVersion: 35,
      envelope: { data: { showTended: true, calendarSources: [] } }
    });

    const priorData = { ...current.data };
    delete (priorData as Partial<typeof priorData>).showTended;
    delete (priorData as Partial<typeof priorData>).calendarSources;
    const migrated = validatePreviewEnvelope(
      withPreSparkSchema(current, 34, priorData),
      '2026-10-31'
    );
    expect(migrated).toMatchObject({
      valid: true,
      sourceSchemaVersion: 34,
      envelope: { data: { showTended: false } }
    });
    expect(validatePreviewEnvelope(withPreSparkSchema(current, 34), '2026-10-31').valid).toBe(false);
  });

  it('migrates valid v33/v34 sources and preserves exact immutable recovery across retries', () => {
    const current = createPreviewEnvelope(createSamplePreviewData());
    for (const [schemaVersion, recoveryKey, loadRecoveryCopy] of [
      [33, PREVIEW_V33_RECOVERY_KEY, loadV33RecoveryCopy],
      [34, PREVIEW_V34_RECOVERY_KEY, loadV34RecoveryCopy]
    ] as const) {
      const priorData = { ...current.data };
      delete (priorData as Partial<typeof priorData>).showTended;
      if (schemaVersion === 33) {
        delete (priorData as Partial<typeof priorData>).timeBlocks;
      }
      const raw = JSON.stringify(withPreSparkSchema(current, schemaVersion, priorData));
      const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: raw });

      const loaded = loadPreview(storage, '2026-10-31');
      expect(loaded.kind, `schema ${schemaVersion} should be supported`).toBe('loaded');
      if (loaded.kind !== 'loaded') continue;
      expect(values.get(PREVIEW_STORAGE_KEY)).toBe(raw);

      const firstSave = writePreview(storage, { ...loaded.data, showTended: true }, loaded.raw, {
        currentDate: '2026-10-31'
      });
      expect(firstSave.kind).toBe('saved');
      expect(values.get(recoveryKey)).toBe(raw);
      expect(loadRecoveryCopy(storage)).toEqual({ kind: 'loaded', raw });
      if (firstSave.kind !== 'saved') continue;

      const saved = loadPreview(storage, '2026-10-31');
      expect(saved.kind).toBe('loaded');
      if (saved.kind !== 'loaded') continue;
      const secondSave = writePreview(storage, saved.data, saved.raw, { currentDate: '2026-10-31' });
      expect(secondSave.kind).toBe('saved');
      expect(values.get(recoveryKey)).toBe(raw);
      expect(values.get(PREVIEW_STORAGE_KEY)).not.toBe(raw);
    }
  });

  it('exposes and preserves the immutable v24 recovery copy', () => {
    const current = createPreviewEnvelope(createSamplePreviewData());
    const priorData = { ...current.data };
    delete (priorData as Partial<typeof priorData>).people;
    delete (priorData as Partial<typeof priorData>).personDetails;
    delete (priorData as Partial<typeof priorData>).personNotes;
    delete (priorData as Partial<typeof priorData>).prayerRequests;
    delete (priorData as Partial<typeof priorData>).timeBlocks;
    delete (priorData as Partial<typeof priorData>).showTended;
    const raw = JSON.stringify(withPreSparkSchema(current, 24, priorData));
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: raw });

    const loaded = loadPreview(storage, '2026-10-31');
    expect(loaded.kind).toBe('loaded');
    if (loaded.kind !== 'loaded') return;
    expect(writePreview(storage, loaded.data, loaded.raw, { currentDate: '2026-10-31' }).kind).toBe('saved');
    expect(values.get(PREVIEW_V24_RECOVERY_KEY)).toBe(raw);
    expect(loadV24RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw });
  });

  it('keeps Person Rhythm rows independent from the legacy Show tended preference', async () => {
    const user = userEvent.setup();
    const current = createPreviewEnvelope(createSamplePreviewData());
    for (const schemaVersion of [33, 34] as const) {
      cleanup();
      window.localStorage.clear();
      const priorData = { ...current.data };
      delete (priorData as Partial<typeof priorData>).showTended;
      if (schemaVersion === 33) delete (priorData as Partial<typeof priorData>).timeBlocks;
      const raw = JSON.stringify(withPreSparkSchema(current, schemaVersion, priorData));
      window.localStorage.setItem(PREVIEW_STORAGE_KEY, raw);

      render(<App />);
      await screen.findByText('Preview data saved in this browser.');
      await user.click(screen.getByRole('button', { name: 'People' }));
      await user.click(await screen.findByRole('button', { name: /Open profile for Avery Brooks/ }));
      const profile = screen.getByRole('main', { name: 'Avery Brooks' });
      expect(within(profile).queryByRole('button', { name: /Show tended|Hide tended/ })).toBeNull();
      const reloaded = loadPreview(window.localStorage, '2026-10-31');
      expect(reloaded.kind).toBe('loaded');
      if (reloaded.kind === 'loaded') expect(reloaded.data.showTended).toBe(false);
    }
    cleanup();
  });

  it('preserves the exact schema-56 source before writing the new preview schema', () => {
    const sourceEnvelope = createPreviewEnvelope(createSamplePreviewData());
    const raw = JSON.stringify(withPreSparkSchema(sourceEnvelope, 56));
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: raw });

    const loaded = loadPreview(storage, '2026-11-23');
    expect(loaded.kind).toBe('loaded');
    if (loaded.kind !== 'loaded') return;
    expect(writePreview(storage, loaded.data, loaded.raw, { currentDate: '2026-11-23' }).kind)
      .toBe('saved');
    expect(values.get(PREVIEW_V56_RECOVERY_KEY)).toBe(raw);
    expect(loadV56RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw });
    expect(JSON.parse(values.get(PREVIEW_STORAGE_KEY)!).schemaVersion).toBe(PREVIEW_SCHEMA_VERSION);
  });

  it('preserves the exact schema-57 source before writing the Prayer schedule schema', () => {
    const data = createSamplePreviewData();
    const personId = data.people[0]!.id;
    data.prayerRequests = [{
      id: 'legacy-unscheduled-request',
      personId,
      title: 'Legacy request',
      status: 'active',
      createdAt: '2026-10-01T00:00:00.000Z',
      updatedAt: '2026-10-01T00:00:00.000Z',
      prayerLogs: [{ id: 'legacy-log', prayedAt: '2026-10-31T12:00:00.000Z' }]
    }];
    const sourceEnvelope = createPreviewEnvelope(data);
    const raw = JSON.stringify(withPreSparkSchema(sourceEnvelope, 57));
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: raw });

    const loaded = loadPreview(storage, '2026-11-23');
    expect(loaded.kind).toBe('loaded');
    if (loaded.kind !== 'loaded') return;
    expect(loaded.data.prayerRequests[0]).toMatchObject({
      id: 'legacy-unscheduled-request',
      prayerLogs: [{ id: 'legacy-log', prayedAt: '2026-10-31T12:00:00.000Z' }]
    });
    expect(loaded.data.prayerRequests[0]?.schedule).toBeUndefined();
    expect(loaded.data.prayerRequests[0]?.timeOfDay).toBeUndefined();
    expect(writePreview(storage, loaded.data, loaded.raw, { currentDate: '2026-11-23' }).kind)
      .toBe('saved');
    expect(values.get(PREVIEW_V57_RECOVERY_KEY)).toBe(raw);
    expect(loadV57RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw });
    const savedEnvelope = JSON.parse(values.get(PREVIEW_STORAGE_KEY)!) as {
      schemaVersion: number;
      data: { prayerRequests: Array<Record<string, unknown>> };
    };
    expect(savedEnvelope.schemaVersion).toBe(PREVIEW_SCHEMA_VERSION);
    expect(savedEnvelope.data.prayerRequests[0]).not.toHaveProperty('schedule');
    expect(savedEnvelope.data.prayerRequests[0]).not.toHaveProperty('timeOfDay');
  });

  it('migrates schema 58 only after exact recovery is verified and preserves Prayer history', () => {
    const data = createSamplePreviewData();
    data.prayerRequests = [{
      id: 'schema-58-prayer',
      personId: 'sample-person-avery',
      title: 'Existing prayer',
      status: 'active',
      createdAt: '2026-11-01T10:00:00.000Z',
      updatedAt: '2026-11-01T10:00:00.000Z',
      prayerLogs: [{ id: 'schema-58-log', prayedAt: '2026-11-22T12:34:56.789Z' }]
    }];
    const raw = ` \n${JSON.stringify(withPreSparkSchema(createPreviewEnvelope(data), 58))}\n`;
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: raw });
    const loaded = loadPreview(storage, '2026-11-23');
    expect(loaded.kind).toBe('loaded');
    if (loaded.kind !== 'loaded') return;
    expect(parsePreviewBackup(raw, '2026-11-23')).toMatchObject({
      valid: true,
      sourceSchemaVersion: 58
    });

    const attempted = { ...loaded.data, showTended: true };
    const saved = writePreview(storage, attempted, loaded.raw, { currentDate: '2026-11-23' });

    expect(saved.kind).toBe('saved');
    expect(values.get(PREVIEW_V58_RECOVERY_KEY)).toBe(raw);
    expect(loadV58RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw });
    const reloaded = loadPreview(storage, '2026-11-23');
    expect(reloaded.kind).toBe('loaded');
    if (reloaded.kind !== 'loaded') return;
    const savedEnvelope = parsePreviewBackup(values.get(PREVIEW_STORAGE_KEY)!, '2026-11-23');
    expect(savedEnvelope.valid).toBe(true);
    if (savedEnvelope.valid) expect(savedEnvelope.envelope.schemaVersion).toBe(PREVIEW_SCHEMA_VERSION);
    expect(reloaded.data.showTended).toBe(true);
    expect(reloaded.data.prayerRequests).toEqual(data.prayerRequests);
  });

  it('does not replace schema 58 active data when recovery conflicts or fails, and safely retries', () => {
    const data = createSamplePreviewData();
    data.prayerRequests = [{
      id: 'schema-58-prayer',
      personId: 'sample-person-avery',
      title: 'Existing prayer',
      status: 'active',
      createdAt: '2026-11-01T10:00:00.000Z',
      updatedAt: '2026-11-01T10:00:00.000Z',
      prayerLogs: [{ id: 'schema-58-log', prayedAt: '2026-11-22T12:34:56.789Z' }]
    }];
    const raw = ` \n${JSON.stringify(withPreSparkSchema(createPreviewEnvelope(data), 58))}\n`;
    const attempted = { ...data, showTended: true };

    const conflictingArchive = 'different schema-58 recovery';
    const conflict = storageFixture({
      [PREVIEW_STORAGE_KEY]: raw,
      [PREVIEW_V58_RECOVERY_KEY]: conflictingArchive
    });
    const conflictResult = writePreview(conflict.storage, attempted, raw, { currentDate: '2026-11-23' });
    expect(conflictResult).toMatchObject({
      kind: 'error',
      diagnostic: { rejectedRule: 'immutable-recovery-copy-conflict' }
    });
    expect(conflict.values.get(PREVIEW_STORAGE_KEY)).toBe(raw);
    expect(conflict.values.get(PREVIEW_V58_RECOVERY_KEY)).toBe(conflictingArchive);

    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: raw });
    const failingStorage = {
      getItem: storage.getItem,
      setItem: (key: string, value: string) => {
        if (key === PREVIEW_V58_RECOVERY_KEY) throw new Error('schema-58 recovery write blocked');
        storage.setItem(key, value);
      }
    };
    const failed = writePreview(failingStorage, attempted, raw, { currentDate: '2026-11-23' });
    expect(failed).toMatchObject({
      kind: 'error',
      diagnostic: {
        rejectedRule: 'immutable-recovery-copy-failed',
        recoveryFailure: { kind: 'backup-write-exception', errorName: 'UnknownError' }
      }
    });
    expect(values.get(PREVIEW_STORAGE_KEY)).toBe(raw);
    expect(values.has(PREVIEW_V58_RECOVERY_KEY)).toBe(false);

    const retried = writePreview(storage, attempted, raw, { currentDate: '2026-11-23' });
    expect(retried.kind).toBe('saved');
    expect(values.get(PREVIEW_V58_RECOVERY_KEY)).toBe(raw);
    const active = loadPreview(storage, '2026-11-23');
    expect(active.kind).toBe('loaded');
    if (active.kind === 'loaded') {
      expect(active.data.showTended).toBe(true);
      expect(active.data.prayerRequests).toEqual(data.prayerRequests);
    }
  });

  it('writes a new schema-40 Rhythm over a stored schema-39 preview and preserves the exact source', () => {
    const data = createSamplePreviewData();
    const existingRhythm: PreviewData['savedRhythms'][number] = {
      id: 'user-rhythm-11111111-1111-4111-8111-111111111111',
      title: 'Existing weekly walk',
      cadence: 'Weekly',
      timeLabel: 'Evening',
      timeOfDay: 'evening',
      schedule: { frequency: 'weekly', weekdays: [0] },
      personIds: ['sample-person-avery'],
      categoryIds: ['marriage'],
      primaryFoundationId: 'connection',
      secondaryFoundationIds: []
    };
    const priorData = { ...data, savedRhythms: [existingRhythm] };
    const raw = JSON.stringify(withPreSparkSchema(createPreviewEnvelope(priorData), 39));
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: raw });

    const loaded = loadPreview(storage, '2026-10-31');
    expect(loaded.kind).toBe('loaded');
    if (loaded.kind !== 'loaded') return;

    const newRhythm: PreviewData['savedRhythms'][number] = {
      id: 'user-rhythm-22222222-2222-4222-8222-222222222222',
      title: 'New daily stretch',
      cadence: 'Every day.',
      timeLabel: 'Evening',
      timeOfDay: 'evening',
      schedule: { frequency: 'daily' },
      personIds: [],
      categoryIds: [],
      createdLocalDate: '2026-10-31',
      createdTimeZone: 'America/Los_Angeles',
      createdLocalTime: '18:00',
      createdDueTime: '18:00',
      dailyBackfillAllowed: true,
      primaryFoundationId: null,
      secondaryFoundationIds: []
    };
    const result = writePreview(storage, {
      ...loaded.data,
      savedRhythms: [...loaded.data.savedRhythms, newRhythm]
    }, loaded.raw, { currentDate: '2026-10-31' });

    expect(result.kind).toBe('saved');
    expect(values.get(PREVIEW_V39_RECOVERY_KEY)).toBe(raw);
    expect(loadV39RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw });
    const savedRaw = values.get(PREVIEW_STORAGE_KEY);
    expect(savedRaw).not.toBe(raw);
    const saved = parsePreviewBackup(savedRaw ?? '', '2026-10-31');
    expect(saved.valid).toBe(true);
    if (saved.valid) {
      expect(saved.sourceSchemaVersion).toBe(PREVIEW_SCHEMA_VERSION);
      expect(saved.envelope.data.savedRhythms).toEqual([existingRhythm, newRhythm]);
    }
  });

  it('migrates schema v40 and preserves exact bytes before saving the text-size preference', () => {
    const priorEnvelope = withPreSparkSchema(
      JSON.parse(JSON.stringify(createPreviewEnvelope(createSamplePreviewData()))) as ReturnType<typeof createPreviewEnvelope>,
      40
    ) as {
      format: string;
      schemaVersion: number;
      data: Record<string, unknown>;
    };
    delete priorEnvelope.data.textSize;
    const raw = ` \n${JSON.stringify(priorEnvelope)}\n`;
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: raw });

    const loaded = loadPreview(storage, '2026-10-31');
    expect(loaded.kind).toBe('loaded');
    if (loaded.kind !== 'loaded') return;
    expect(loaded.data.textSize).toBe('small');

    const result = writePreview(storage, { ...loaded.data, textSize: 'large' }, loaded.raw, {
      currentDate: '2026-10-31'
    });
    expect(result.kind).toBe('saved');
    expect(values.get(PREVIEW_V40_RECOVERY_KEY)).toBe(raw);
    expect(loadV40RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw });

    const saved = parsePreviewBackup(values.get(PREVIEW_STORAGE_KEY) ?? '', '2026-10-31');
    expect(saved).toMatchObject({
      valid: true,
      sourceSchemaVersion: PREVIEW_SCHEMA_VERSION,
      envelope: { data: { textSize: 'large' } }
    });
  });

  it('defaults the Today calendar preference and preserves schema v41 bytes before saving', () => {
    const priorData = createSamplePreviewData();
    const priorEnvelope = withPreSparkSchema(createPreviewEnvelope(priorData), 41, priorData);
    Reflect.deleteProperty(priorEnvelope.data, 'showCalendarOnToday');
    const raw = ` \n${JSON.stringify(priorEnvelope)}\n`;
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: raw });

    const loaded = loadPreview(storage, '2026-10-31');
    expect(loaded.kind).toBe('loaded');
    if (loaded.kind !== 'loaded') return;
    expect(loaded.data.showCalendarOnToday).toBe(true);

    const result = writePreview(storage, {
      ...loaded.data,
      showCalendarOnToday: false
    }, loaded.raw, {
      currentDate: '2026-10-31'
    });

    expect(result.kind).toBe('saved');
    expect(values.get(PREVIEW_V41_RECOVERY_KEY)).toBe(raw);
    expect(loadV41RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw });
    expect(parsePreviewBackup(values.get(PREVIEW_STORAGE_KEY) ?? '', '2026-10-31')).toMatchObject({
      valid: true,
      sourceSchemaVersion: PREVIEW_SCHEMA_VERSION,
      envelope: { data: { showCalendarOnToday: false } }
    });

  });

  it('defaults categories for schema v42 and preserves its exact recovery copy before saving preferences', () => {
    const priorData = createSamplePreviewData();
    const priorEnvelope = withPreSparkSchema(createPreviewEnvelope(priorData), 42, priorData);
    Reflect.deleteProperty(priorEnvelope.data, 'categoryPreferences');
    const raw = ` \n${JSON.stringify(priorEnvelope)}\n`;
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: raw });

    const loaded = loadPreview(storage, '2026-10-31');
    expect(loaded.kind).toBe('loaded');
    if (loaded.kind !== 'loaded') return;
    expect(loaded.data.categoryPreferences).toEqual(defaultCategoryPreferences);

    const categoryPreferences = { ...defaultCategoryPreferences, faith: false };
    const result = writePreview(storage, { ...loaded.data, categoryPreferences }, loaded.raw, {
      currentDate: '2026-10-31'
    });
    expect(result.kind).toBe('saved');
    expect(values.get(PREVIEW_V42_RECOVERY_KEY)).toBe(raw);
    expect(loadV42RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw });
    expect(parsePreviewBackup(values.get(PREVIEW_STORAGE_KEY) ?? '', '2026-10-31')).toMatchObject({
      valid: true,
      sourceSchemaVersion: PREVIEW_SCHEMA_VERSION,
      envelope: { data: { categoryPreferences } }
    });
  });

  it.each([43, 44] as const)(
    'preserves schema v%s exactly while creating a workout, saving the current schema, and reloading repeatedly',
    schemaVersion => {
      const currentDate = '2026-10-31';
      const raw = `\n${olderSchemaRaw(schemaVersion)}\n`;
      const accountId = '11111111-1111-4111-8111-111111111111';
      const accountRoot = `${PREVIEW_ACCOUNT_STORAGE_PREFIX}:${accountId}`;
      const previousArchive = 'synthetic v42 archive remains unchanged';
      const { storage, values } = storageFixture({
        [accountRoot]: raw,
        [`${accountRoot}:v42-recovery`]: previousArchive
      });
      const scope = createPreviewStorageScope(
        storage,
        createAuthenticatedPreviewIdentity(accountId, 1)
      );
      if (!scope) throw new Error('Synthetic account storage scope was not created.');

      const loaded = loadPreview(scope.storage, currentDate);
      expect(loaded.kind).toBe('loaded');
      if (loaded.kind !== 'loaded') return;
      const originalGoal = structuredClone(loaded.data.goals[0]!);
      const firstDraft = structuredClone(loaded.data);
      firstDraft.strength.savedWorkouts.push({
        id: `synthetic-v${schemaVersion}-chest-triceps`,
        name: 'Chest & Triceps',
        muscleIds: ['chest', 'triceps'],
        sharedWith: []
      });

      const firstSave = writePreview(scope.storage, firstDraft, loaded.raw, { currentDate });
      expect(firstSave.kind).toBe('saved');
      const recoveryKey = `${accountRoot}:v${schemaVersion}-recovery`;
      expect(values.get(recoveryKey)).toBe(raw);
      expect((schemaVersion === 43 ? loadV43RecoveryCopy : loadV44RecoveryCopy)(scope.storage))
        .toEqual({ kind: 'loaded', raw });
      expect(values.get(`${accountRoot}:v42-recovery`)).toBe(previousArchive);
      expect(values.get(PREVIEW_STORAGE_KEY)).toBeUndefined();
      expect(values.get(accountRoot)).not.toBe(raw);

      const afterFirst = loadPreview(scope.storage, currentDate);
      expect(afterFirst.kind).toBe('loaded');
      if (afterFirst.kind !== 'loaded') return;
      expect(afterFirst.data.strength.savedWorkouts).toContainEqual(
        expect.objectContaining({ name: 'Chest & Triceps', muscleIds: ['chest', 'triceps'] })
      );
      expect(afterFirst.data.goals[0]?.checkIns).toEqual(originalGoal.checkIns);
      expect(afterFirst.data.goals[0]?.correctionHistory).toEqual(originalGoal.correctionHistory);

      const secondDraft = structuredClone(afterFirst.data);
      secondDraft.strength.savedWorkouts.push({
        id: `synthetic-v${schemaVersion}-back-biceps`,
        name: 'Back & Biceps',
        muscleIds: ['back', 'biceps'],
        sharedWith: []
      });
      const secondSave = writePreview(scope.storage, secondDraft, afterFirst.raw, { currentDate });
      expect(secondSave.kind).toBe('saved');
      expect(values.get(recoveryKey)).toBe(raw);
      expect(values.get(`${accountRoot}:v42-recovery`)).toBe(previousArchive);

      const afterSecond = loadPreview(scope.storage, currentDate);
      expect(afterSecond.kind).toBe('loaded');
      if (afterSecond.kind !== 'loaded') return;
      expect(afterSecond.data.strength.savedWorkouts.map(workout => workout.name))
        .toContain('Chest & Triceps');
      expect(afterSecond.data.strength.savedWorkouts.map(workout => workout.name))
        .toContain('Back & Biceps');
      expect(afterSecond.data.goals[0]?.checkIns).toEqual(originalGoal.checkIns);
      expect(afterSecond.data.goals[0]?.correctionHistory).toEqual(originalGoal.correctionHistory);
    }
  );

  it('keeps the active schema v44 source and a conflicting recovery archive unchanged on save failure', () => {
    const currentDate = '2026-10-31';
    const raw = olderSchemaRaw(44);
    const conflictingArchive = 'different synthetic v44 recovery';
    const { storage, values } = storageFixture({
      [PREVIEW_STORAGE_KEY]: raw,
      [PREVIEW_V44_RECOVERY_KEY]: conflictingArchive
    });
    const loaded = loadPreview(storage, currentDate);
    expect(loaded.kind).toBe('loaded');
    if (loaded.kind !== 'loaded') return;
    const attempted = structuredClone(loaded.data);
    attempted.strength.savedWorkouts.push({
      id: 'synthetic-conflicted-workout',
      name: 'Chest & Triceps',
      muscleIds: ['chest', 'triceps'],
      sharedWith: []
    });

    const result = writePreview(storage, attempted, loaded.raw, { currentDate });
    expect(result).toMatchObject({
      kind: 'error',
      diagnostic: { rejectedRule: 'immutable-recovery-copy-conflict' }
    });
    expect(values.get(PREVIEW_STORAGE_KEY)).toBe(raw);
    expect(values.get(PREVIEW_V44_RECOVERY_KEY)).toBe(conflictingArchive);
    expect(parsePreviewBackup(values.get(PREVIEW_STORAGE_KEY)!, currentDate).valid).toBe(true);
    expect(values.get(PREVIEW_STORAGE_KEY)).not.toContain('Chest & Triceps');
  });

  it('preserves schema v45 with the browser storage adapter and blocks a conflicting immutable copy', () => {
    const raw = `\n${olderSchemaRaw(45)}\n`;
    const storage = browserPreviewStorage();
    storage.setItem(PREVIEW_STORAGE_KEY, raw);

    const loaded = loadPreview(storage, '2026-10-31');
    expect(loaded.kind).toBe('loaded');
    if (loaded.kind !== 'loaded') return;

    const attempted = structuredClone(loaded.data);
    attempted.flexibility.draftSession = {
      date: '2026-10-31',
      regionIds: ['shoulders'],
      minutes: '',
      notes: 'Synthetic v45 draft'
    };
    const saved = writePreview(storage, attempted, loaded.raw, { currentDate: '2026-10-31' });
    expect(saved.kind).toBe('saved');
    expect(storage.getItem(PREVIEW_V45_RECOVERY_KEY)).toBe(raw);
    expect(loadV45RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw });
    expect(storage.getItem(PREVIEW_STORAGE_KEY)).not.toBe(raw);

    const conflictingArchive = 'different synthetic v45 recovery';
    const conflicted = storageFixture({
      [PREVIEW_STORAGE_KEY]: raw,
      [PREVIEW_V45_RECOVERY_KEY]: conflictingArchive
    });
    const conflictSource = loadPreview(conflicted.storage, '2026-10-31');
    expect(conflictSource.kind).toBe('loaded');
    if (conflictSource.kind !== 'loaded') return;
    const conflictAttempt = structuredClone(conflictSource.data);
    conflictAttempt.flexibility.draftSession = {
      date: '2026-10-31',
      regionIds: ['shoulders'],
      minutes: '',
      notes: 'Must not replace source'
    };
    expect(writePreview(conflicted.storage, conflictAttempt, conflictSource.raw, {
      currentDate: '2026-10-31'
    })).toMatchObject({
      kind: 'error',
      diagnostic: { rejectedRule: 'immutable-recovery-copy-conflict' }
    });
    expect(conflicted.values.get(PREVIEW_STORAGE_KEY)).toBe(raw);
    expect(conflicted.values.get(PREVIEW_V45_RECOVERY_KEY)).toBe(conflictingArchive);
  });

  it('defaults schema v46 child preferences and preserves exact source bytes before the first save', () => {
    const raw = `\n${schema46Raw()}\n`;
    const storage = browserPreviewStorage();
    storage.setItem(PREVIEW_STORAGE_KEY, raw);

    const loaded = loadPreview(storage, '2026-10-31');
    expect(loaded.kind).toBe('loaded');
    if (loaded.kind !== 'loaded') return;
    expect(loaded.data.foundationPreferences).toEqual(defaultFoundationPreferences);

    const changed = {
      ...loaded.data,
      foundationPreferences: {
        ...defaultFoundationPreferences,
        'health-strength': false
      }
    };
    const saved = writePreview(storage, changed, loaded.raw, { currentDate: '2026-10-31' });
    expect(saved.kind).toBe('saved');
    expect(storage.getItem(PREVIEW_V46_RECOVERY_KEY)).toBe(raw);
    expect(loadV46RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw });
    if (saved.kind !== 'saved') return;

    const reloaded = loadPreview(storage, '2026-10-31');
    expect(reloaded.kind).toBe('loaded');
    if (reloaded.kind !== 'loaded') return;
    expect(reloaded.data.foundationPreferences['health-strength']).toBe(false);
    expect(reloaded.data.strength).toEqual(loaded.data.strength);
    expect(parsePreviewBackup(saved.raw, '2026-10-31')).toMatchObject({
      valid: true,
      envelope: { data: { foundationPreferences: changed.foundationPreferences } }
    });
    const restored = writePreview(storage, {
      ...reloaded.data,
      foundationPreferences: { ...defaultFoundationPreferences }
    }, reloaded.raw, { currentDate: '2026-10-31' });
    expect(restored.kind).toBe('saved');
    if (restored.kind !== 'saved') return;
    const roundTrip = parsePreviewBackup(restored.raw, '2026-10-31');
    expect(roundTrip.valid && roundTrip.envelope.data.foundationPreferences)
      .toEqual(defaultFoundationPreferences);
    expect(roundTrip.valid && roundTrip.envelope.data.strength).toEqual(loaded.data.strength);

    const conflictStorage = storageFixture({
      [PREVIEW_STORAGE_KEY]: raw,
      [PREVIEW_V46_RECOVERY_KEY]: 'different synthetic recovery'
    });
    const conflictSource = loadPreview(conflictStorage.storage, '2026-10-31');
    expect(conflictSource.kind).toBe('loaded');
    if (conflictSource.kind !== 'loaded') return;
    expect(writePreview(conflictStorage.storage, changed, conflictSource.raw, {
      currentDate: '2026-10-31'
    })).toMatchObject({
      kind: 'error',
      diagnostic: { rejectedRule: 'immutable-recovery-copy-conflict' }
    });
    expect(conflictStorage.values.get(PREVIEW_STORAGE_KEY)).toBe(raw);
  });

  it('defaults Prayer on in schema v47 and preserves Rhythm completion history before the first v48 save', () => {
    const data = sampleWithHistory();
    const completion = {
      id: 'synthetic-prayer-switch-completion',
      rhythmId: 'sample-pray-together',
      effectiveDate: '2026-10-30',
      localTime: '09:00',
      timeZone: 'UTC',
      completedAt: '2026-10-30T09:00:00.000Z',
      recordedAt: '2026-10-30T09:00:00.000Z'
    };
    data.datedRhythmCompletions = [completion];
    data.activeRhythmCompletions = [{
      rhythmId: completion.rhythmId,
      completionId: completion.id
    }];
    data.rhythmHistoryIds = [completion.rhythmId];
    const raw = `\n${schema47Raw(data)}\n`;
    const storage = browserPreviewStorage();
    storage.setItem(PREVIEW_STORAGE_KEY, raw);

    const loaded = loadPreview(storage, '2026-10-31');
    expect(loaded.kind).toBe('loaded');
    if (loaded.kind !== 'loaded') return;
    expect(loaded.data.prayerEnabled).toBe(true);
    expect(loaded.data.datedRhythmCompletions).toEqual([completion]);
    expect(loaded.data.activeRhythmCompletions).toEqual([{
      rhythmId: completion.rhythmId,
      completionId: completion.id
    }]);
    expect(loaded.data.rhythmHistoryIds).toEqual([completion.rhythmId]);

    const disabled = { ...loaded.data, prayerEnabled: false };
    const saved = writePreview(storage, disabled, loaded.raw, { currentDate: '2026-10-31' });
    expect(saved.kind).toBe('saved');
    expect(storage.getItem(PREVIEW_V47_RECOVERY_KEY)).toBe(raw);
    expect(loadV47RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw });
    if (saved.kind !== 'saved') return;

    const imported = parsePreviewBackup(saved.raw, '2026-10-31');
    expect(imported.valid).toBe(true);
    if (!imported.valid) return;
    expect(imported.envelope.data.prayerEnabled).toBe(false);
    expect(imported.envelope.data.datedRhythmCompletions).toEqual([completion]);
    expect(imported.envelope.data.activeRhythmCompletions).toEqual([{
      rhythmId: completion.rhythmId,
      completionId: completion.id
    }]);
    expect(imported.envelope.data.rhythmHistoryIds).toEqual([completion.rhythmId]);

    const reEnabled = writePreview(storage, {
      ...imported.envelope.data,
      prayerEnabled: true
    }, saved.raw, { currentDate: '2026-10-31' });
    expect(reEnabled.kind).toBe('saved');
    if (reEnabled.kind !== 'saved') return;
    const roundTrip = parsePreviewBackup(reEnabled.raw, '2026-10-31');
    expect(roundTrip.valid && roundTrip.envelope.data.prayerEnabled).toBe(true);
    expect(roundTrip.valid && roundTrip.envelope.data.datedRhythmCompletions).toEqual([completion]);
  });

  it('retains the Appearance preference from the alternate schema v40 document', () => {
    const data = createSamplePreviewData();
    const branchEnvelope = withPreSparkSchema(createPreviewEnvelope(data), 40, {
      ...data,
      textSize: 'large'
    });

    const parsed = parsePreviewBackup(JSON.stringify(branchEnvelope), '2026-10-31');
    expect(parsed.valid).toBe(true);
    if (parsed.valid) {
      expect(parsed.sourceSchemaVersion).toBe(40);
      expect(parsed.envelope.data.textSize).toBe('large');
    }
  });

  it('offers exact v40 recovery bytes through the shared preview data controls', async () => {
    const user = userEvent.setup();
    const raw = ' {"schemaVersion":40,"data":{"synthetic":"recovery"}} ';
    const { createObjectURL } = setDownloadMocks();
    render(
      <PreviewDataControls
        data={createSamplePreviewData()}
        status={{ kind: 'saved' }}
        currentDate="2026-10-31"
        onImport={() => null}
        onReset={() => null}
        onRetrySave={() => {}}
        onReloadExternal={() => null}
        onReplaceExternal={() => null}
        v40RecoveryCopy={raw}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Download original v40 recovery backup' }));
    expect(await createObjectURL.mock.calls[0]![0].text()).toBe(raw);
  });

  it('offers exact schema-58 recovery bytes through the shared preview data controls', async () => {
    const user = userEvent.setup();
    const raw = ' \n{"schemaVersion":58,"data":{"synthetic":"recovery"}}\n ';
    const { createObjectURL } = setDownloadMocks();
    render(
      <PreviewDataControls
        data={createSamplePreviewData()}
        status={{ kind: 'saved' }}
        currentDate="2026-11-23"
        onImport={() => null}
        onReset={() => null}
        onRetrySave={() => {}}
        onReloadExternal={() => null}
        onReplaceExternal={() => null}
        v58RecoveryCopy={raw}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Download original v58 recovery backup' }));
    expect(await createObjectURL.mock.calls[0]![0].text()).toBe(raw);
  });

  it('rejects invalid text-size values in schema v41 documents', () => {
    const malformed = {
      ...createPreviewEnvelope(createSamplePreviewData()),
      data: { ...createSamplePreviewData(), textSize: 'extra-large' }
    };

    expect(validatePreviewEnvelope(malformed, '2026-10-31')).toMatchObject({
      valid: false,
      kind: 'invalid'
    });
  });

  it('migrates schema v28 without inventing Person details and preserves exact source recovery', () => {
    const data = createSamplePreviewData();
    const priorEnvelope = withPreSparkSchema(
      JSON.parse(JSON.stringify(createPreviewEnvelope(data))) as ReturnType<typeof createPreviewEnvelope>,
      28
    ) as {
      format: string;
      schemaVersion: number;
      data: Record<string, unknown>;
    };
    delete priorEnvelope.data.people;
    delete priorEnvelope.data.personDetails;
    delete priorEnvelope.data.personNotes;
    const raw = JSON.stringify(priorEnvelope);
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: raw });

    const loaded = loadPreview(storage, '2026-10-31');
    expect(loaded.kind).toBe('loaded');
    if (loaded.kind !== 'loaded') return;
    expect(loaded.data.personDetails).toEqual([]);
    expect(values.get(PREVIEW_STORAGE_KEY)).toBe(raw);
    expect(writePreview(storage, loaded.data, loaded.raw, { currentDate: '2026-10-31' }).kind).toBe('saved');
    expect(values.get(PREVIEW_V28_RECOVERY_KEY)).toBe(raw);
    expect(loadV28RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw });
    expect(JSON.parse(values.get(PREVIEW_STORAGE_KEY)!).schemaVersion).toBe(PREVIEW_SCHEMA_VERSION);
  });

  it('migrates schema v29 with an empty person-note collection and preserves exact raw recovery', () => {
    const data = createSamplePreviewData();
    const previous = withPreSparkSchema(
      JSON.parse(JSON.stringify(createPreviewEnvelope(data))) as ReturnType<typeof createPreviewEnvelope>,
      29
    ) as {
      format: string;
      schemaVersion: number;
      data: Record<string, unknown>;
    };
    delete previous.data.people;
    delete previous.data.personNotes;
    const raw = ` \n${JSON.stringify(previous)}\n`;
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: raw });

    const loaded = loadPreview(storage, '2026-10-31');
    expect(loaded.kind).toBe('loaded');
    if (loaded.kind !== 'loaded') return;
    expect(loaded.data.personNotes).toEqual([]);
    expect(values.get(PREVIEW_STORAGE_KEY)).toBe(raw);
    expect(writePreview(storage, loaded.data, loaded.raw, { currentDate: '2026-10-31' }).kind).toBe('saved');
    expect(values.get(PREVIEW_V29_RECOVERY_KEY)).toBe(raw);
    expect(loadV29RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw });
    expect(JSON.parse(values.get(PREVIEW_STORAGE_KEY)!).schemaVersion).toBe(PREVIEW_SCHEMA_VERSION);
  });

  it('migrates schema v30 with photo and anniversary defaults and preserves exact raw recovery', () => {
    const data = createSamplePreviewData();
    data.personDetails = [{
      personId: 'sample-person-avery',
      birthday: { monthDay: '02-29' },
      anniversary: { monthDay: '04-15' }
    }];
    const previous = withPreSparkSchema(
      JSON.parse(JSON.stringify(createPreviewEnvelope(data))) as ReturnType<typeof createPreviewEnvelope>,
      30
    ) as {
      format: string;
      schemaVersion: number;
      data: Record<string, unknown>;
    };
    delete previous.data.people;
    const raw = ` \n${JSON.stringify(previous)}\n`;
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: raw });

    const loaded = loadPreview(storage, '2026-10-31');
    expect(loaded.kind).toBe('loaded');
    if (loaded.kind !== 'loaded') return;
    expect(loaded.data.personDetails).toEqual(data.personDetails);
    expect(writePreview(storage, loaded.data, loaded.raw, { currentDate: '2026-10-31' }).kind).toBe('saved');
    expect(values.get(PREVIEW_V30_RECOVERY_KEY)).toBe(raw);
    expect(loadV30RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw });
    expect(JSON.parse(values.get(PREVIEW_STORAGE_KEY)!).schemaVersion).toBe(PREVIEW_SCHEMA_VERSION);
  });

  it('migrates v31 sample identities losslessly and preserves the exact pre-identity schema', () => {
    const data = createSamplePreviewData();
    data.peopleGroups = setPersonGroupMembership(data.peopleGroups, 'friends', 'sample-person-morgan', true);
    data.personDetails = [{
      personId: 'sample-person-morgan',
      relationshipLabel: 'Custom relationship',
      birthday: { monthDay: '02-29' }
    }];
    const prior = withPreSparkSchema(
      JSON.parse(JSON.stringify(createPreviewEnvelope(data))) as ReturnType<typeof createPreviewEnvelope>,
      31
    ) as {
      format: string;
      schemaVersion: number;
      data: Record<string, unknown>;
    };
    delete prior.data.people;
    const raw = `\n${JSON.stringify(prior)}\n`;
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: raw });

    const loaded = loadPreview(storage, '2026-10-31');
    expect(loaded.kind).toBe('loaded');
    if (loaded.kind !== 'loaded') return;
    expect(loaded.data.people.map(person => person.id)).toEqual([
      'sample-person-avery',
      'sample-person-morgan',
      'sample-person-jordan'
    ]);
    expect(loaded.data.personDetails).toEqual(data.personDetails);
    expect(loaded.data.peopleGroups.find(group => group.id === 'friends')?.memberIds)
      .toEqual(['sample-person-morgan']);
    expect(values.get(PREVIEW_STORAGE_KEY)).toBe(raw);

    expect(writePreview(storage, loaded.data, loaded.raw, { currentDate: '2026-10-31' }).kind).toBe('saved');
    expect(values.get(PREVIEW_V31_RECOVERY_KEY)).toBe(raw);
    expect(loadV31RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw });
  });

  it('round-trips person notes and refuses a stale write that would replace a newer document', () => {
    const data = createSamplePreviewData();
    data.personNotes = [{
      id: 'preview-note-one',
      personId: 'sample-person-avery',
      sharedWith: ['sample-person-morgan'],
      content: 'A synthetic note\nwith retained formatting.',
      createdAt: '2026-10-31T12:00:00.000Z',
      updatedAt: '2026-10-31T12:00:00.000Z'
    }];
    const backup = JSON.stringify(createPreviewEnvelope(data));
    const parsed = parsePreviewBackup(backup, '2026-10-31');
    expect(parsed.valid).toBe(true);
    if (!parsed.valid) return;
    expect(parsed.envelope.data.personNotes).toEqual(data.personNotes);

    const currentRaw = JSON.stringify(createPreviewEnvelope(createSamplePreviewData()));
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: currentRaw });
    const externalRaw = JSON.stringify(createPreviewEnvelope({ ...createSamplePreviewData(), personNotes: [...data.personNotes] }));
    values.set(PREVIEW_STORAGE_KEY, externalRaw);
    expect(writePreview(storage, data, currentRaw, { currentDate: '2026-10-31' }))
      .toEqual({ kind: 'conflict', actualRaw: externalRaw });
    expect(values.get(PREVIEW_STORAGE_KEY)).toBe(externalRaw);
  });

  it('migrates v32 with an empty Prayer collection and preserves its exact raw source before current-version writes', () => {
    const current = createPreviewEnvelope(createSamplePreviewData());
    const { prayerRequests: _prayerRequests, timeBlocks: _timeBlocks, ...v32Data } = current.data;
    const raw = JSON.stringify(withPreSparkSchema(current, 32, v32Data));
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: raw });

    const loaded = loadPreview(storage, '2026-10-31');
    expect(loaded.kind).toBe('loaded');
    if (loaded.kind !== 'loaded') return;
    expect(loaded.data.prayerRequests).toEqual([]);
    expect(values.get(PREVIEW_STORAGE_KEY)).toBe(raw);

    expect(writePreview(storage, loaded.data, loaded.raw, { currentDate: '2026-10-31' }).kind).toBe('saved');
    expect(values.get(PREVIEW_V32_RECOVERY_KEY)).toBe(raw);
    expect(loadV32RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw });
    const saved = JSON.parse(values.get(PREVIEW_STORAGE_KEY) ?? '{}') as { schemaVersion: number; data: { prayerRequests?: unknown[] } };
    expect(saved.schemaVersion).toBe(PREVIEW_SCHEMA_VERSION);
    expect(saved.data.prayerRequests).toEqual([]);
  });

  it('round-trips typed Prayer request ownership and rejects unresolved Person references', () => {
    const data = createSamplePreviewData();
    data.prayerRequests = [{
      id: 'preview-prayer-one',
      personId: 'sample-person-avery',
      sharedWith: ['sample-person-morgan'],
      title: 'A synthetic request',
      details: 'Keep this text plain.',
      status: 'active',
      createdAt: '2026-10-31T12:00:00.000Z',
      updatedAt: '2026-10-31T12:00:00.000Z',
      prayerLogs: [
        { id: 'preview-prayer-log-one', prayedAt: '2026-10-31T13:00:00.000Z' },
        { id: 'preview-prayer-log-legacy' }
      ]
    }];
    const backup = JSON.stringify(createPreviewEnvelope(data));
    const parsed = parsePreviewBackup(backup, '2026-10-31');
    expect(parsed.valid).toBe(true);
    if (!parsed.valid) return;
    expect(parsed.envelope.data.prayerRequests).toEqual(data.prayerRequests);

    const unresolved = JSON.parse(backup) as { data: { prayerRequests: Array<Record<string, unknown>> } };
    unresolved.data.prayerRequests[0]!.sharedWith = ['missing-person'];
    expect(validatePreviewEnvelope(unresolved, '2026-10-31')).toMatchObject({
      valid: false,
      kind: 'invalid'
    });
  });

  it('accepts subsequent writes when a current-schema source contains an active Strength session draft', () => {
    const data = createSamplePreviewData();
    const workout: StrengthSavedWorkout = {
      id: 'active-session-template',
      name: 'Active session',
      muscleIds: ['chest'],
      sharedWith: [],
      exercises: [{
        id: 'active-session-exercise',
        name: 'Bench Press',
        muscleIds: ['chest'],
        equipment: 'Barbell',
        loadMeaning: 'total',
        restDurationSeconds: 180,
        restDurationOverridden: false,
        sets: [{ id: 'active-session-set', targetReps: 8 }]
      }],
      supersetGroups: []
    };
    const started = createStrengthGuidedSession(workout, {
      id: 'active-session-draft',
      date: '2026-10-22',
      startedAt: '2026-10-22T09:00:00.000Z',
      timeZone: 'UTC'
    });
    expect(started.valid).toBe(true);
    if (!started.valid) return;
    data.strength.savedWorkouts = [workout];
    data.strength.guidedSessionDraft = started.session;
    const { storage } = storageFixture();

    const initial = writePreview(storage, data, null);
    expect(initial.kind).toBe('saved');
    if (initial.kind !== 'saved') return;
    expect(parsePreviewBackup(initial.raw, '2026-10-22')).toMatchObject({
      valid: true,
      sourceSchemaVersion: PREVIEW_SCHEMA_VERSION
    });

    const updated = {
      ...data,
      strength: {
        ...data.strength,
        guidedSessionDraft: { ...started.session, notes: 'Session progress remains resumable.' }
      }
    };
    expect(writePreview(storage, updated, initial.raw, { currentDate: '2026-10-22' }).kind).toBe('saved');
  });

  it('round-trips the explicit versioned envelope including shared Friendships records', () => {
    const data = sampleWithHistory();
    data.friendships = {
      cadenceSettings: [{
        personId: 'sample-person-morgan',
        cadence: 'weekly',
        setOn: '2026-10-19'
      }],
      connections: [{
        id: 'friendship-connection-storage-test',
        type: 'time-together',
        date: '2026-10-20',
        time: '17:30',
        participantIds: ['sample-person-morgan', 'sample-person-avery'],
        notes: 'One shared event, two actual participants.'
      }]
    };
    data.peopleGroups = setPersonGroupMembership(
      data.peopleGroups,
      'friends',
      'sample-person-morgan',
      true
    );
    const envelope = createPreviewEnvelope(data);
    const parsed = validatePreviewEnvelope(envelope, '2026-10-21');
    expect(parsed.valid).toBe(true);
    if (!parsed.valid) return;
    expect(parsed.envelope.format).toBe('tend.synthetic-preview');
    expect(parsed.envelope.schemaVersion).toBe(PREVIEW_SCHEMA_VERSION);
    expect(parsed.envelope.data).toEqual(data);

    const { storage } = storageFixture();
    expect(writePreview(storage, data, null).kind).toBe('saved');
    const loaded = loadPreview(storage, '2026-10-21');
    expect(loaded.kind).toBe('loaded');
    if (loaded.kind === 'loaded') expect(loaded.data).toEqual(data);
  });

  it('round-trips arbitrary People identities and their linked model references', () => {
    const data = createSamplePreviewData();
    const firstId = 'account:person:0001';
    const secondId = 'account:person:0002';
    data.people = [
      { id: firstId, displayName: 'Alex Example' },
      { id: secondId, displayName: 'Alex Example' },
      { id: 'legacy.person-03', displayName: 'Morgan Example' },
      { id: 'arbitrary_04', displayName: 'Taylor Example' }
    ];
    data.peopleGroups = data.peopleGroups.map(group => ({
      ...group,
      memberIds: group.id === 'friends' ? [firstId, secondId] : []
    }));
    data.personDetails = [{ personId: firstId, relationshipLabel: 'Custom relationship' }];
    data.savedRhythms = [{
      id: 'user-rhythm-11111111-1111-4111-8111-111111111111',
      title: 'Shared walk',
      cadence: 'Weekly',
      timeLabel: 'Evening',
      personIds: [firstId, secondId],
      categoryIds: ['friendships']
    }];
    data.friendships = {
      cadenceSettings: [{ personId: firstId, cadence: 'weekly', setOn: '2026-10-01' }],
      connections: [{
        id: 'shared-connection',
        type: 'time-together',
        date: '2026-10-20',
        participantIds: [firstId, secondId]
      }]
    };
    data.personNotes = [{
      id: 'shared-note',
      personId: firstId,
      sharedWith: [secondId],
      content: 'Synthetic linked note.',
      createdAt: '2026-10-20T12:00:00.000Z',
      updatedAt: '2026-10-20T12:00:00.000Z'
    }];
    data.strength.savedWorkouts = [{
      id: 'shared-workout-plan',
      name: 'Shared plan',
      muscleIds: ['chest'],
      sharedWith: [firstId, secondId]
    }];

    const envelope = createPreviewEnvelope(data);
    const validation = validatePreviewEnvelope(envelope, '2026-10-31');
    if (!validation.valid) throw new Error(validation.message);
    expect(validation.valid).toBe(true);
    const backup = JSON.stringify(envelope);
    const parsed = parsePreviewBackup(backup, '2026-10-31');
    expect(parsed.valid).toBe(true);
    if (!parsed.valid) return;
    expect(parsed.envelope.data).toMatchObject(data);

    const { storage } = storageFixture();
    expect(writePreview(storage, data, null, { currentDate: '2026-10-31' }).kind).toBe('saved');
    const reloaded = loadPreview(storage, '2026-10-31');
    expect(reloaded.kind).toBe('loaded');
    if (reloaded.kind !== 'loaded') return;
    expect(reloaded.data.people).toEqual(data.people);
    expect(reloaded.data.savedRhythms[0]?.personIds).toEqual([firstId, secondId]);
    expect(reloaded.data.friendships.connections[0]?.participantIds).toEqual([firstId, secondId]);
    expect(reloaded.data.personNotes[0]?.sharedWith).toEqual([secondId]);
    expect(reloaded.data.strength.savedWorkouts[0]?.sharedWith).toEqual([firstId, secondId]);
  });

  it('migrates schema v19 friend selections exactly and preserves the raw v19 recovery copy', () => {
    const data = createSamplePreviewData();
    data.friendships = {
      cadenceSettings: [{
        personId: 'sample-person-morgan',
        cadence: 'weekly',
        setOn: '2026-10-01'
      }],
      connections: [{
        id: 'legacy-friendship-event',
        type: 'call',
        date: '2026-10-10',
        participantIds: ['sample-person-morgan'],
        notes: 'Existing history is retained.'
      }]
    };
    const legacyEnvelope = JSON.parse(JSON.stringify(createPreviewEnvelope(data))) as {
      schemaVersion: number;
      data: Record<string, unknown> & { friendships: Record<string, unknown> };
    };
    legacyEnvelope.schemaVersion = 19;
    delete legacyEnvelope.data.peopleGroups;
    delete legacyEnvelope.data.personDetails;
    delete legacyEnvelope.data.personNotes;
    legacyEnvelope.data.friendships = {
      ...data.friendships,
      friendIds: ['sample-person-morgan']
    };
    const raw = JSON.stringify(legacyEnvelope);

    const parsed = parsePreviewBackup(raw, '2026-10-21');
    expect(parsed, parsed.valid ? undefined : parsed.message).toMatchObject({ valid: true });
    if (!parsed.valid) return;
    expect(parsed.sourceSchemaVersion).toBe(19);
    expect(parsed.envelope.schemaVersion).toBe(PREVIEW_SCHEMA_VERSION);
    expect(parsed.envelope.data.peopleGroups.find(group => group.id === 'friends')?.memberIds)
      .toEqual(['sample-person-morgan']);
    expect(parsed.envelope.data.friendships).toEqual(data.friendships);
    expect(parsed.envelope.data.friendships.connections).toEqual(data.friendships.connections);

    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: raw });
    const loaded = loadPreview(storage, '2026-10-21');
    expect(loaded, loaded.kind === 'loaded' ? undefined : JSON.stringify(loaded))
      .toMatchObject({ kind: 'loaded' });
    if (loaded.kind !== 'loaded') return;
    expect(writePreview(storage, loaded.data, raw, { currentDate: '2026-10-21' }).kind).toBe('saved');
    expect(values.get(PREVIEW_V19_RECOVERY_KEY)).toBe(raw);
  });

  it('migrates schema v20 Strength without fabricating exercise data and preserves exact recovery bytes', () => {
    const data = createSamplePreviewData();
    data.strength.savedWorkouts = [{
      id: 'legacy-template-without-plan',
      name: 'Existing workout',
      muscleIds: ['chest'],
      sharedWith: []
    }];
    data.strength.workouts = [{
      id: 'legacy-date-only-log',
      date: '2026-10-10',
      muscleIds: ['chest'],
      savedWorkoutId: 'legacy-template-without-plan',
      workoutName: 'Existing workout'
    }];
    const legacyEnvelope = JSON.parse(JSON.stringify(withPreSparkSchema(createPreviewEnvelope(data), 20))) as {
      schemaVersion: number;
      data: Record<string, unknown>;
    };
    delete legacyEnvelope.data.personDetails;
    delete legacyEnvelope.data.personNotes;
    const legacyStrength = legacyEnvelope.data.strength as { settings: Record<string, unknown> };
    delete legacyStrength.settings.weightUnit;
    const raw = ` \n${JSON.stringify(legacyEnvelope)}\n`;

    const parsed = parsePreviewBackup(raw, '2026-10-21');
    expect(parsed.valid).toBe(true);
    if (!parsed.valid) return;
    expect(parsed.sourceSchemaVersion).toBe(20);
    expect(parsed.envelope.schemaVersion).toBe(PREVIEW_SCHEMA_VERSION);
    expect(parsed.envelope.data.strength.settings.weightUnit).toBe('lb');
    expect(parsed.envelope.data.strength.savedWorkouts[0]).toEqual({
      ...data.strength.savedWorkouts[0],
      supersetGroups: []
    });
    expect(parsed.envelope.data.strength.workouts[0]).toEqual({
      ...data.strength.workouts[0],
      supersetGroups: []
    });

    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: raw });
    const loaded = loadPreview(storage, '2026-10-21');
    expect(loaded.kind).toBe('loaded');
    if (loaded.kind !== 'loaded') return;
    expect(writePreview(storage, loaded.data, raw, { currentDate: '2026-10-21' }).kind).toBe('saved');
    expect(values.get(PREVIEW_V20_RECOVERY_KEY)).toBe(raw);
    expect(loadV20RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw });
    const reloaded = loadPreview(storage, '2026-10-21');
    expect(reloaded.kind).toBe('loaded');
    if (reloaded.kind === 'loaded') {
      expect(reloaded.data.strength.savedWorkouts[0]).toEqual({
        ...data.strength.savedWorkouts[0],
        supersetGroups: []
      });
      expect(reloaded.data.strength.workouts[0]).toEqual({
        ...data.strength.workouts[0],
        supersetGroups: []
      });
    }

    const occupied = storageFixture({
      [PREVIEW_STORAGE_KEY]: raw,
      [PREVIEW_V20_RECOVERY_KEY]: 'different original bytes'
    });
    expect(writePreview(occupied.storage, data, raw, { currentDate: '2026-10-21' })).toMatchObject({
      kind: 'error',
      message: expect.stringContaining('recovery copy')
    });
    expect(occupied.values.get(PREVIEW_STORAGE_KEY)).toBe(raw);
  });

  it('round-trips nested Strength plans and immutable performance snapshots through preview backup', () => {
    const data = createSamplePreviewData();
    data.strength.savedWorkouts = [{
      id: 'plan-roundtrip',
      name: 'Push',
      muscleIds: ['chest', 'triceps'],
      sharedWith: ['sample-person-avery'],
      exercises: [{
        id: 'exercise-bench',
        name: 'Bench Press',
        muscleIds: ['chest'],
        equipment: 'Barbell',
        restDurationSeconds: 90,
        sets: [{
          id: 'bench-set-1',
          targetReps: 8,
          targetLoad: { kind: 'external', meaning: 'total', value: 135, unit: 'lb' }
        }]
      }]
    }];
    const active = createStrengthGuidedSession(data.strength.savedWorkouts[0]!, {
      id: 'guided-session-roundtrip',
      date: '2026-10-21',
      startedAt: '2026-10-21T09:00:00.000Z',
      timeZone: 'UTC'
    });
    expect(active.valid).toBe(true);
    if (!active.valid) return;
    data.strength.guidedSessionDraft = {
      ...active.session,
      autoStartRest: true,
      restTimer: {
        status: 'running',
        durationSeconds: 90,
        deadlineAt: '2026-10-21T09:01:30.000Z'
      }
    };
    data.strength.workouts = [{
      id: 'log-roundtrip',
      date: '2026-10-21',
      muscleIds: ['chest'],
      savedWorkoutId: 'plan-roundtrip',
      workoutName: 'Push',
      startedAt: '2026-10-21T09:00:00.000Z',
      finishedAt: '2026-10-21T09:30:00.000Z',
      timeZone: 'UTC',
      exercises: [{
        id: 'exercise-bench',
        name: 'Bench Press',
        muscleIds: ['chest'],
        equipment: 'Barbell',
        restDurationSeconds: 90,
        sets: [{
          id: 'bench-set-1',
          targetReps: 8,
          targetLoad: { kind: 'external', meaning: 'total', value: 135, unit: 'lb' },
          status: 'performed',
          actualReps: 8,
          actualLoad: { kind: 'external', meaning: 'total', value: 135, unit: 'lb' },
          confirmedAt: '2026-10-21T09:10:00.000Z'
        }]
      }]
    }];
    const expectedStrength = createPreviewEnvelope(data).data.strength;
    const backup = JSON.stringify(createPreviewEnvelope(data));
    const parsed = parsePreviewBackup(backup, '2026-10-21');
    expect(parsed.valid).toBe(true);
    if (!parsed.valid) return;
    expect(parsed.envelope.data.strength).toEqual(expectedStrength);

    const { storage } = storageFixture();
    expect(writePreview(storage, data, null).kind).toBe('saved');
    const loaded = loadPreview(storage, '2026-10-21');
    expect(loaded.kind).toBe('loaded');
    if (loaded.kind === 'loaded') expect(loaded.data.strength).toEqual(expectedStrength);
  });

  it('preserves exact schema v21 bytes before writing the resumable timer-ready schema v25 draft shape', () => {
    const data = createSamplePreviewData();
    const current = createPreviewEnvelope(data);
    const {
      people: _people,
      personDetails: _personDetails,
      personNotes: _personNotes,
      personSparks: _personSparks,
      surveyTab: _surveyTab,
      ...v21Data
    } = current.data;
    const v21Raw = ` \n${JSON.stringify(withPreSparkSchema(current, 21, v21Data))}\n`;
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: v21Raw });
    const loaded = loadPreview(storage, '2026-10-21');
    expect(loaded.kind).toBe('loaded');
    if (loaded.kind !== 'loaded') return;
    expect(loaded.data.strength.guidedSessionDraft).toBeUndefined();
    expect(writePreview(storage, loaded.data, v21Raw, { currentDate: '2026-10-21' }).kind).toBe('saved');
    expect(values.get(PREVIEW_V21_RECOVERY_KEY)).toBe(v21Raw);
    expect(loadV21RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw: v21Raw });
    expect(JSON.parse(values.get(PREVIEW_STORAGE_KEY)!).schemaVersion).toBe(PREVIEW_SCHEMA_VERSION);
  });

  it('exports and imports structured schedules and Personal through the backup controls', async () => {
    const user = userEvent.setup();
    const data = sampleWithHistory();
    const id = 'user-rhythm-11111111-1111-4111-8111-111111111111';
    data.savedRhythms = [{
      id,
      title: 'Quarterly connection',
      cadence: 'Quarterly',
      timeLabel: 'Early morning',
      timeOfDay: 'early-morning',
      schedule: {
        frequency: 'quarterly',
        monthInQuarter: 1,
        pattern: { kind: 'dayOfMonth', day: 'last' }
      },
      scoring: {
        trackingStartDate: '2026-10-01',
        timeZone: 'UTC',
        scheduleHistory: [{
          ...createRhythmSeason(id, '2026-10-01', {
            frequency: 'quarterly',
            monthInQuarter: 1,
            pattern: { kind: 'dayOfMonth', day: 'last' }
          }),
          name: 'A user label',
          note: 'A saved note.'
        }]
      },
      personal: false,
      personIds: ['sample-person-avery'],
      categoryIds: ['marriage']
    }];
    data.completedRhythmIds.push(id);
    data.archivedRhythmIds = [id];
    data.completedRhythmIds.push('sample-connect');
    data.datedRhythmCompletions.push({
      id: 'dated-connect-2026-10-20',
      rhythmId: 'sample-connect',
      effectiveDate: '2026-10-20',
      localTime: '19:45',
      timeZone: 'UTC',
      completedAt: '2026-10-20T19:45:00.000Z',
      recordedAt: '2026-10-20T19:46:00.000Z',
      memory: 'A saved memory.'
    });
    data.rhythmHistoryIds.push('sample-connect');
    data.activeRhythmCompletions.push({
      rhythmId: 'sample-connect',
      completionId: 'dated-connect-2026-10-20'
    });
    data.rhythmCompletionOverrides = [{
      id: 'sample-connect-2026-10-17',
      rhythmId: 'sample-connect',
      effectiveDate: '2026-10-16',
      memory: 'Date-only edit survives backup.'
    }];
    data.removedSeedCompletionIds = ['sample-connect-2026-10-18'];
    data.friendships = {
      cadenceSettings: [{
        personId: 'sample-person-morgan',
        cadence: 'monthly',
        setOn: '2026-10-01'
      }],
      connections: [{
        id: 'friendship-connection-export-test',
        type: 'text',
        date: '2026-10-20',
        participantIds: ['sample-person-morgan'],
        notes: 'Preserved through export and import.'
      }]
    };
    data.peopleGroups = setPersonGroupMembership(
      data.peopleGroups,
      'friends',
      'sample-person-morgan',
      true
    );
    const savedStrengthTemplate: StrengthSavedWorkout = {
      id: 'saved-strength-template',
      name: 'Renamed strength day',
      muscleIds: ['shoulders', 'quads'],
      sharedWith: ['sample-person-avery'],
      suggestionSourceId: 'strength.shoulders-quads'
    };
    data.strength.savedWorkouts = [Object.assign(savedStrengthTemplate, { futureTemplateMetadata: { revision: 3 } })];
    const onImport = vi.fn(() => null);
    const { createObjectURL } = setDownloadMocks();
    render(
      <PreviewDataControls
        data={data}
        status={{ kind: 'saved' }}
        currentDate="2026-10-21"
        onImport={onImport}
        onReset={() => null}
        onRetrySave={() => {}}
        onReloadExternal={() => null}
        onReplaceExternal={() => null}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Export preview backup' }));
    const blob = createObjectURL.mock.calls[0]![0];
    const backup = await blob.text();
    expect(JSON.parse(backup).schemaVersion).toBe(PREVIEW_SCHEMA_VERSION);
    expect(JSON.parse(backup).data.datedRhythmCompletions).toEqual(data.datedRhythmCompletions);
    expect(JSON.parse(backup).data.activeRhythmCompletions).toEqual(data.activeRhythmCompletions);
    expect(JSON.parse(backup).data.rhythmCompletionOverrides).toEqual(data.rhythmCompletionOverrides);
    expect(JSON.parse(backup).data.removedSeedCompletionIds).toEqual(data.removedSeedCompletionIds);
    expect(JSON.parse(backup).data.rhythmHistoryIds).toEqual(data.rhythmHistoryIds);
    expect(JSON.parse(backup).data.friendships).toEqual(data.friendships);
    expect(JSON.parse(backup).data.strength.savedWorkouts[0]).toMatchObject({
      id: 'saved-strength-template',
      name: 'Renamed strength day',
      muscleIds: ['shoulders', 'quads'],
      suggestionSourceId: 'strength.shoulders-quads',
      futureTemplateMetadata: { revision: 3 }
    });
    expect(JSON.parse(backup).data.savedRhythms[0].scoring.scheduleHistory[0]).toMatchObject({
      id: `season:${id}:2026-10-01`,
      name: 'A user label',
      note: 'A saved note.'
    });
    await user.upload(
      screen.getByLabelText('Import preview backup'),
      new File([backup], 'v4-structured.json', { type: 'application/json' })
    );
    const dialog = await screen.findByRole('dialog', { name: 'Replace preview data?' });
    await user.click(within(dialog).getByRole('button', { name: 'Replace with backup' }));
    expect(onImport).toHaveBeenCalledWith(createPreviewEnvelope(data).data, backup);
  });

  it('offers exact v3 recovery bytes through the shared backup controls', async () => {
    const user = userEvent.setup();
    const raw = versionThreeRaw(sampleWithHistory());
    const { createObjectURL } = setDownloadMocks();
    render(
      <PreviewDataControls
        data={createSamplePreviewData()}
        status={{ kind: 'saved' }}
        currentDate="2026-10-21"
        onImport={() => null}
        onReset={() => null}
        onRetrySave={() => {}}
        onReloadExternal={() => null}
        onReplaceExternal={() => null}
        v3RecoveryCopy={raw}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Download original v3 recovery backup' }));
    const download = createObjectURL.mock.calls[0]![0];
    expect(await download.text()).toBe(raw);
  });

  it('offers the exact v20 source envelope through the shared recovery controls', async () => {
    const user = userEvent.setup();
    const raw = ` \n${JSON.stringify({
      ...createPreviewEnvelope(createSamplePreviewData()),
      schemaVersion: 20
    })}\n`;
    const { createObjectURL } = setDownloadMocks();
    render(
      <PreviewDataControls
        data={createSamplePreviewData()}
        status={{ kind: 'saved' }}
        currentDate="2026-10-21"
        onImport={() => null}
        onReset={() => null}
        onRetrySave={() => {}}
        onReloadExternal={() => null}
        onReplaceExternal={() => null}
        v20RecoveryCopy={raw}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Download original v20 recovery backup' }));
    const download = createObjectURL.mock.calls[0]![0];
    expect(await download.text()).toBe(raw);
  });

  it('loads and exposes the exact v25 recovery envelope through the shared controls', async () => {
    const user = userEvent.setup();
    const raw = ` \n${JSON.stringify({
      ...createPreviewEnvelope(createSamplePreviewData()),
      schemaVersion: 25
    })}\n`;
    window.localStorage.setItem(PREVIEW_V25_RECOVERY_KEY, raw);
    const recovered = loadV25RecoveryCopy(browserPreviewStorage());
    expect(recovered).toEqual({ kind: 'loaded', raw });
    const { createObjectURL } = setDownloadMocks();
    render(
      <PreviewDataControls
        data={createSamplePreviewData()}
        status={{ kind: 'saved' }}
        currentDate="2026-10-21"
        onImport={() => null}
        onReset={() => null}
        onRetrySave={() => {}}
        onReloadExternal={() => null}
        onReplaceExternal={() => null}
        v25RecoveryCopy={raw}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Download original v25 recovery backup' }));
    expect(await createObjectURL.mock.calls[0]![0].text()).toBe(raw);
  });

  it('preserves and exposes the exact v27 source before schema-v28 scoring migration', async () => {
    const data = createSamplePreviewData();
    const legacy = JSON.parse(JSON.stringify(withPreSparkSchema(createPreviewEnvelope(data), 27))) as {
      schemaVersion: number;
      data: {
        cardio: Record<string, unknown>;
        strength: Record<string, unknown>;
        people?: unknown;
        personDetails?: unknown;
        personNotes?: unknown;
        personSparks?: unknown;
      };
    };
    delete legacy.data.people;
    delete legacy.data.personDetails;
    delete legacy.data.personNotes;
    delete legacy.data.personSparks;
    delete legacy.data.cardio.trackingStartDate;
    delete legacy.data.cardio.targetHistory;
    delete legacy.data.strength.trackingStartDate;
    delete legacy.data.strength.scoringSettingsHistory;
    const raw = JSON.stringify(legacy);
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: raw });

    const loaded = loadPreview(storage, '2026-10-21');
    expect(loaded.kind).toBe('loaded');
    if (loaded.kind !== 'loaded') return;
    expect(writePreview(storage, loaded.data, raw, { currentDate: '2026-10-21' }).kind).toBe('saved');
    expect(values.get(PREVIEW_V27_RECOVERY_KEY)).toBe(raw);

    window.localStorage.setItem(PREVIEW_V27_RECOVERY_KEY, raw);
    expect(loadV27RecoveryCopy(browserPreviewStorage())).toEqual({ kind: 'loaded', raw });
    const user = userEvent.setup();
    const { createObjectURL } = setDownloadMocks();
    render(
      <PreviewDataControls
        data={createSamplePreviewData()}
        status={{ kind: 'saved' }}
        currentDate="2026-10-21"
        onImport={() => null}
        onReset={() => null}
        onRetrySave={() => {}}
        onReloadExternal={() => null}
        onReplaceExternal={() => null}
        v27RecoveryCopy={raw}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Download original v27 recovery backup' }));
    expect(await createObjectURL.mock.calls[0]![0].text()).toBe(raw);
  });

  it('restores valid empty state without reinitializing sample goals or completions', () => {
    const empty = {
      goals: [],
      completedRhythmIds: [],
      savedRhythms: [],
      archivedRhythmIds: [],
      datedRhythmCompletions: [],
      activeRhythmCompletions: [],
      rhythmCompletionOverrides: [],
      removedSeedCompletionIds: [],
      rhythmHistoryIds: [],
      strength: createStrengthData(),
      weight: createWeightData(),
      cardio: createCardioData(),
      flexibility: createFlexibilityData(),
      friendships: createFriendshipData(),
      people: createSamplePeople(),
      peopleGroups: createPersonPickerGroups(),
      personDetails: [],
      personNotes: [],
      prayerRequests: [],
      personSparks: [],
      timeBlocks: createDefaultTimeBlockSettings(),
      showTended: false,
      showCalendarOnToday: true,
      categoryPreferences: { ...defaultCategoryPreferences },
      foundationPreferences: { ...defaultFoundationPreferences },
      prayerEnabled: true,
      todayView: 'now' as const,
      surveyTab: 'review' as const,
      surveyAheadPinnedItems: [],
      planningSettings: [],
      planningPlans: [],
      textSize: 'small' as const,
      calendarSources: []
    };
    const raw = JSON.stringify(createPreviewEnvelope(empty));
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: raw });
    const result = loadPreview(storage, '2026-10-21');
    expect(result.kind).toBe('loaded');
    if (result.kind === 'loaded') expect(result.data).toEqual(empty);
    expect(values.get(PREVIEW_STORAGE_KEY)).toBe(raw);
  });

  it('does not overwrite an existing saved draft during startup or a stale initial write', () => {
    const saved = sampleWithHistory();
    const raw = JSON.stringify(createPreviewEnvelope(saved));
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: raw });
    const loaded = loadPreview(storage, '2026-10-21');
    expect(loaded.kind).toBe('loaded');
    expect(values.get(PREVIEW_STORAGE_KEY)).toBe(raw);
    expect(writePreview(storage, createSamplePreviewData(), null)).toEqual({ kind: 'conflict', actualRaw: raw });
    expect(values.get(PREVIEW_STORAGE_KEY)).toBe(raw);
  });

  it('migrates schema 62 pins as empty and isolates saved pins by authenticated account', () => {
    const currentDate = '2026-10-21';
    const accountA = '11111111-1111-4111-8111-111111111111';
    const accountB = '22222222-2222-4222-8222-222222222222';
    const identityA = createAuthenticatedPreviewIdentity(accountA, 1);
    const identityB = createAuthenticatedPreviewIdentity(accountB, 1);
    const scopeA = createPreviewStorageScope(window.localStorage, identityA);
    const scopeB = createPreviewStorageScope(window.localStorage, identityB);
    if (!scopeA || !scopeB) throw new Error('Synthetic account storage scopes were not created.');

    const legacy = createPreviewEnvelope(createSamplePreviewData());
    const legacyData = { ...legacy.data } as Record<string, unknown>;
    delete legacyData.surveyAheadPinnedItems;
    const schema62 = JSON.stringify({ ...legacy, schemaVersion: 62, data: legacyData });
    const migrated = parsePreviewBackup(schema62, currentDate);
    expect(migrated.valid && migrated.envelope.data.surveyAheadPinnedItems).toEqual([]);

    const data = {
      ...createSamplePreviewData(),
      surveyAheadPinnedItems: ['rhythm:account-a-only:2026-10-22']
    };
    const saved = writePreview(scopeA.storage, data, null, { currentDate });
    expect(saved.kind).toBe('saved');
    const reloadedA = loadPreview(scopeA.storage, currentDate);
    expect(reloadedA.kind).toBe('loaded');
    if (reloadedA.kind === 'loaded') {
      expect(reloadedA.data.surveyAheadPinnedItems).toEqual(['rhythm:account-a-only:2026-10-22']);
    }
    expect(loadPreview(scopeB.storage, currentDate).kind).toBe('missing');
  });

  it('migrates a v1 backup in memory while preserving goals, corrections, completions, and valid empty states', () => {
    const data = sampleWithHistory();
    const raw = versionOneRaw(data);
    const parsed = parsePreviewBackup(raw, '2026-10-21');
    expect(parsed.valid).toBe(true);
    if (parsed.valid) {
      expect(parsed.envelope.schemaVersion).toBe(PREVIEW_SCHEMA_VERSION);
      expect(parsed.envelope.data).toEqual({ ...data, savedRhythms: [], archivedRhythmIds: [] });
      expect(parsed.envelope.data.goals[0]!.checkIns).toEqual(data.goals[0]!.checkIns);
      expect(parsed.envelope.data.goals[0]!.correctionHistory).toEqual(data.goals[0]!.correctionHistory);
      expect(parsed.envelope.data.completedRhythmIds).toEqual(data.completedRhythmIds);
    }

    const emptyV1 = JSON.stringify({
      format: 'tend.synthetic-preview',
      schemaVersion: 1,
      data: { goals: [], completedRhythmIds: [] }
    });
    const emptyResult = parsePreviewBackup(emptyV1, '2026-10-21');
    expect(emptyResult.valid && emptyResult.envelope.data).toEqual({
      goals: [],
      completedRhythmIds: [],
      savedRhythms: [],
      archivedRhythmIds: [],
      datedRhythmCompletions: [],
      activeRhythmCompletions: [],
      rhythmCompletionOverrides: [],
      removedSeedCompletionIds: [],
      rhythmHistoryIds: [],
      strength: createStrengthData(),
      weight: createWeightData(),
      cardio: createCardioData(),
      flexibility: createFlexibilityData(),
      friendships: createFriendshipData(),
      people: createSamplePeople(),
      peopleGroups: createPersonPickerGroups(),
      personDetails: [],
      personNotes: [],
      personSparks: [],
      planningSettings: [],
      planningPlans: [],
      prayerRequests: [],
      timeBlocks: createDefaultTimeBlockSettings(),
      showTended: false,
      todayView: 'now',
      surveyTab: 'review',
      surveyAheadPinnedItems: [],
      textSize: 'small',
      calendarSources: [],
      showCalendarOnToday: true,
      categoryPreferences: defaultCategoryPreferences,
      foundationPreferences: defaultFoundationPreferences,
      prayerEnabled: true
    });
  });

  it('migrates obsolete Today selections to a valid view while parsing older envelopes', () => {
    const previous = createPreviewEnvelope(createSamplePreviewData());
    const legacyEnvelope = {
      ...withPreSparkSchema(previous, 37),
      data: { ...withPreSparkSchema(previous, 37).data, todayView: 'anytime' }
    };
    const parsedFlexible = parsePreviewBackup(JSON.stringify(legacyEnvelope), '2026-10-21');
    expect(parsedFlexible.valid).toBe(true);
    if (parsedFlexible.valid) {
      expect(parsedFlexible.sourceSchemaVersion).toBe(37);
      expect(parsedFlexible.envelope.data.todayView).toBe('flexible');
    }

    const parsedFallback = parsePreviewBackup(JSON.stringify({
      ...legacyEnvelope,
      data: { ...legacyEnvelope.data, todayView: 'scheduled' }
    }), '2026-10-21');
    expect(parsedFallback.valid).toBe(true);
    if (parsedFallback.valid) expect(parsedFallback.envelope.data.todayView).toBe('now');
  });

  it('preserves both released and prior schema-38 data shapes', () => {
    const data = sampleWithHistory();
    const releasedShapeData = { ...data };
    Reflect.deleteProperty(releasedShapeData, 'flexibility');
    Reflect.deleteProperty(releasedShapeData, 'personSparks');
    const releasedShape = parsePreviewBackup(JSON.stringify(withPreSparkSchema({
      format: 'tend.synthetic-preview',
      schemaVersion: 38,
      data: releasedShapeData
    }, 38)), '2026-10-21');
    expect(releasedShape.valid).toBe(true);
    if (releasedShape.valid) {
      expect(releasedShape.sourceSchemaVersion).toBe(38);
      expect(releasedShape.envelope.data.todayView).toBe(data.todayView);
      expect(releasedShape.envelope.data.flexibility).toEqual(createFlexibilityData());
      expect(releasedShape.envelope.data.people).toEqual(data.people);
      expect(releasedShape.envelope.data.savedRhythms).toEqual(data.savedRhythms);
      expect(releasedShape.envelope.data.datedRhythmCompletions).toEqual(data.datedRhythmCompletions);
      expect(releasedShape.envelope.data.strength).toEqual(data.strength);
    }

    const priorFlexibilityShapeData = { ...data };
    Reflect.deleteProperty(priorFlexibilityShapeData, 'todayView');
    Reflect.deleteProperty(priorFlexibilityShapeData, 'personSparks');
    const priorFlexibilityShape = parsePreviewBackup(JSON.stringify(withPreSparkSchema({
      format: 'tend.synthetic-preview',
      schemaVersion: 38,
      data: priorFlexibilityShapeData
    }, 38)), '2026-10-21');
    expect(priorFlexibilityShape.valid).toBe(true);
    if (priorFlexibilityShape.valid) {
      expect(priorFlexibilityShape.sourceSchemaVersion).toBe(38);
      expect(priorFlexibilityShape.envelope.data.todayView).toBe('now');
      expect(priorFlexibilityShape.envelope.data.flexibility).toEqual(data.flexibility);
      expect(priorFlexibilityShape.envelope.data.peopleGroups).toEqual(data.peopleGroups);
      expect(priorFlexibilityShape.envelope.data.friendships).toEqual(data.friendships);
    }
  });

  it('migrates v2 previews with editable Rhythms and completions while making them active', () => {
    const data = sampleWithHistory();
    const savedRhythms: PreviewData['savedRhythms'] = [{
      id: 'user-rhythm-11111111-1111-4111-8111-111111111111',
      title: 'Marriage walk',
      cadence: 'Weekly',
      timeLabel: 'Evening',
      personIds: ['sample-person-morgan'],
      categoryIds: ['marriage']
    }];
    const v2Data = { ...data, savedRhythms };
    const parsed = parsePreviewBackup(versionTwoRaw(v2Data), '2026-10-21');
    expect(parsed.valid).toBe(true);
    if (parsed.valid) {
      expect(parsed.sourceSchemaVersion).toBe(2);
      expect(parsed.envelope.schemaVersion).toBe(PREVIEW_SCHEMA_VERSION);
      expect(parsed.envelope.data).toEqual({
        ...v2Data,
        savedRhythms: v2Data.savedRhythms.map(rhythm => ({ ...rhythm, timeOfDay: 'evening' })),
        archivedRhythmIds: []
      });
    }
  });

  it('loads v3 without writing and preserves exact bytes before its first explicit v4 save', () => {
    const data = sampleWithHistory();
    const id = 'user-rhythm-11111111-1111-4111-8111-111111111111';
    data.savedRhythms = [{
      id,
      title: 'Descriptive weekly rhythm',
      cadence: '3 times a week',
      timeLabel: 'Evening',
      personIds: ['sample-person-morgan'],
      categoryIds: ['marriage']
    }];
    data.completedRhythmIds.push(id);
    data.archivedRhythmIds = [id];
    const originalRaw = versionThreeRaw(data);
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: originalRaw });

    const loaded = loadPreview(storage, '2026-10-21');
    expect(loaded.kind).toBe('loaded');
    expect(values.get(PREVIEW_STORAGE_KEY)).toBe(originalRaw);
    if (loaded.kind !== 'loaded') return;
    expect(loaded.data.savedRhythms[0]).toMatchObject({
      id,
      cadence: '3 times a week',
      timeLabel: 'Evening',
      timeOfDay: 'evening',
      personIds: ['sample-person-morgan'],
      categoryIds: ['marriage']
    });
    expect(loaded.data.savedRhythms[0]!.schedule).toBeUndefined();
    expect(loaded.data.completedRhythmIds).toContain(id);
    expect(loaded.data.archivedRhythmIds).toEqual([id]);

    const result = writePreview(storage, loaded.data, originalRaw, { currentDate: '2026-10-21' });
    expect(result.kind).toBe('saved');
    expect(values.get(PREVIEW_V3_RECOVERY_KEY)).toBe(originalRaw);
    expect(loadV3RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw: originalRaw });
    expect(JSON.parse(values.get(PREVIEW_STORAGE_KEY)!).schemaVersion).toBe(PREVIEW_SCHEMA_VERSION);
  });

  it('blocks v3 replacement on recovery conflicts or recovery storage failures', () => {
    const originalRaw = versionThreeRaw(sampleWithHistory());
    const conflict = storageFixture({
      [PREVIEW_STORAGE_KEY]: originalRaw,
      [PREVIEW_V3_RECOVERY_KEY]: '{"different":"v3"}'
    });
    expect(loadPreview(conflict.storage, '2026-10-21').kind).toBe('loaded');
    expect(writePreview(conflict.storage, createSamplePreviewData(), originalRaw, {
      currentDate: '2026-10-21'
    })).toMatchObject({ kind: 'error' });
    expect(conflict.values.get(PREVIEW_STORAGE_KEY)).toBe(originalRaw);

    const values = new Map([[PREVIEW_STORAGE_KEY, originalRaw]]);
    const failingStorage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (key === PREVIEW_V3_RECOVERY_KEY) throw new Error('Recovery write blocked');
        values.set(key, value);
      }
    };
    expect(writePreview(failingStorage, createSamplePreviewData(), originalRaw, {
      currentDate: '2026-10-21'
    }))
      .toMatchObject({
        kind: 'error',
        diagnostic: {
          rejectedRule: 'immutable-recovery-copy-failed',
          recoveryFailure: { kind: 'backup-write-exception', errorName: 'UnknownError' }
        }
      });
    expect(values.get(PREVIEW_STORAGE_KEY)).toBe(originalRaw);
    expect(values.has(PREVIEW_V3_RECOVERY_KEY)).toBe(false);
  });

  it('preserves exact v4 bytes before the first v5 replacement and blocks recovery conflicts', () => {
    const originalRaw = ` \n${versionFourRaw(sampleWithHistory())}\n`;
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: originalRaw });
    const loaded = loadPreview(storage, '2026-10-21');
    expect(loaded.kind).toBe('loaded');
    expect(values.get(PREVIEW_STORAGE_KEY)).toBe(originalRaw);
    if (loaded.kind !== 'loaded') return;
    expect(loaded.data.datedRhythmCompletions).toEqual([]);

    expect(writePreview(storage, loaded.data, originalRaw, { currentDate: '2026-10-21' }).kind).toBe('saved');
    expect(values.get(PREVIEW_V4_RECOVERY_KEY)).toBe(originalRaw);
    expect(loadV4RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw: originalRaw });
    expect(JSON.parse(values.get(PREVIEW_STORAGE_KEY)!).schemaVersion).toBe(PREVIEW_SCHEMA_VERSION);

    const conflicting = storageFixture({
      [PREVIEW_STORAGE_KEY]: originalRaw,
      [PREVIEW_V4_RECOVERY_KEY]: '{"different":"v4"}'
    });
    expect(writePreview(conflicting.storage, createSamplePreviewData(), originalRaw, {
      currentDate: '2026-10-21'
    })).toMatchObject({ kind: 'error' });
    expect(conflicting.values.get(PREVIEW_STORAGE_KEY)).toBe(originalRaw);
    expect(conflicting.values.get(PREVIEW_V4_RECOVERY_KEY)).toBe('{"different":"v4"}');

    const failingValues = new Map([[PREVIEW_STORAGE_KEY, originalRaw]]);
    const failingStorage = {
      getItem: (key: string) => failingValues.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (key === PREVIEW_V4_RECOVERY_KEY) throw new Error('v4 recovery write blocked');
        failingValues.set(key, value);
      }
    };
    expect(writePreview(failingStorage, createSamplePreviewData(), originalRaw, {
      currentDate: '2026-10-21'
    })).toMatchObject({
      kind: 'error',
      diagnostic: {
        rejectedRule: 'immutable-recovery-copy-failed',
        recoveryFailure: { kind: 'backup-write-exception', errorName: 'UnknownError' }
      }
    });
    expect(failingValues.get(PREVIEW_STORAGE_KEY)).toBe(originalRaw);
  });

  it('preserves exact v5 bytes before the first v9 replacement and blocks recovery conflicts', () => {
    const originalRaw = ` \n${versionFiveRaw(sampleWithHistory())}\n`;
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: originalRaw });
    const loaded = loadPreview(storage, '2026-10-21');
    expect(loaded.kind).toBe('loaded');
    expect(values.get(PREVIEW_STORAGE_KEY)).toBe(originalRaw);
    expect(loadV5RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw: null });
    if (loaded.kind !== 'loaded') return;
    expect(loaded.data.rhythmCompletionOverrides).toEqual([]);
    expect(loaded.data.removedSeedCompletionIds).toEqual([]);

    expect(writePreview(storage, loaded.data, originalRaw, { currentDate: '2026-10-21' }).kind).toBe('saved');
    expect(values.get(PREVIEW_V5_RECOVERY_KEY)).toBe(originalRaw);
    expect(loadV5RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw: originalRaw });
    expect(JSON.parse(values.get(PREVIEW_STORAGE_KEY)!).schemaVersion).toBe(PREVIEW_SCHEMA_VERSION);

    const conflicting = storageFixture({
      [PREVIEW_STORAGE_KEY]: originalRaw,
      [PREVIEW_V5_RECOVERY_KEY]: '{"different":"v5"}'
    });
    expect(writePreview(conflicting.storage, createSamplePreviewData(), originalRaw, {
      currentDate: '2026-10-21'
    })).toMatchObject({ kind: 'error' });
    expect(conflicting.values.get(PREVIEW_STORAGE_KEY)).toBe(originalRaw);
    expect(conflicting.values.get(PREVIEW_V5_RECOVERY_KEY)).toBe('{"different":"v5"}');

    const failingValues = new Map([[PREVIEW_STORAGE_KEY, originalRaw]]);
    const failingStorage = {
      getItem: (key: string) => failingValues.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (key === PREVIEW_V5_RECOVERY_KEY) throw new Error('v5 recovery write blocked');
        failingValues.set(key, value);
      }
    };
    expect(writePreview(failingStorage, createSamplePreviewData(), originalRaw, {
      currentDate: '2026-10-21'
    })).toMatchObject({
      kind: 'error',
      diagnostic: {
        rejectedRule: 'immutable-recovery-copy-failed',
        recoveryFailure: { kind: 'backup-write-exception', errorName: 'UnknownError' }
      }
    });
    expect(failingValues.get(PREVIEW_STORAGE_KEY)).toBe(originalRaw);
  });

  it('migrates schema v6 in memory and preserves its exact bytes before a v9 replacement', () => {
    const originalRaw = ` \n${versionSixRaw(sampleWithHistory())}\n`;
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: originalRaw });
    const loaded = loadPreview(storage, '2026-10-21');
    expect(loaded.kind).toBe('loaded');
    expect(values.get(PREVIEW_STORAGE_KEY)).toBe(originalRaw);
    expect(loadV6RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw: null });
    if (loaded.kind !== 'loaded') return;
    expect(loaded.data.savedRhythms.every(rhythm => rhythm.scoring === undefined)).toBe(true);

    expect(writePreview(storage, loaded.data, originalRaw, { currentDate: '2026-10-21' }).kind).toBe('saved');
    expect(values.get(PREVIEW_V6_RECOVERY_KEY)).toBe(originalRaw);
    expect(loadV6RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw: originalRaw });
    expect(JSON.parse(values.get(PREVIEW_STORAGE_KEY)!).schemaVersion).toBe(PREVIEW_SCHEMA_VERSION);
  });

  it('migrates schema v7 read-only and preserves its exact bytes before the first v9 write', () => {
    const data = sampleWithHistory();
    const id = 'user-rhythm-77777777-7777-4777-8777-777777777777';
    const schedule = { frequency: 'daily' as const };
    data.savedRhythms = [{
      id,
      title: 'V7 schedule history',
      cadence: 'Daily',
      timeLabel: 'Anytime',
      timeOfDay: 'anytime',
      personIds: [],
      categoryIds: [],
      schedule,
      scoring: {
        trackingStartDate: '2026-10-01',
        timeZone: 'UTC',
        scheduleHistory: [createRhythmSeason(id, '2026-10-01', schedule)]
      }
    }];
    const originalRaw = ` \n${versionSevenRaw(data)}\n`;
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: originalRaw });
    const loaded = loadPreview(storage, '2026-10-21');
    expect(loaded.kind).toBe('loaded');
    expect(values.get(PREVIEW_STORAGE_KEY)).toBe(originalRaw);
    expect(loadV7RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw: null });
    if (loaded.kind !== 'loaded') return;
    expect(loaded.data.savedRhythms.every(rhythm => rhythm.createdLocalDate === undefined)).toBe(true);
    expect(loaded.data.savedRhythms[0]!.scoring!.scheduleHistory[0]).toEqual(
      {
        ...createRhythmSeason(id, '2026-10-01', schedule),
        paletteToken: 'fern'
      }
    );

    expect(writePreview(storage, loaded.data, originalRaw, { currentDate: '2026-10-21' }).kind).toBe('saved');
    expect(values.get(PREVIEW_V7_RECOVERY_KEY)).toBe(originalRaw);
    expect(loadV7RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw: originalRaw });
    expect(JSON.parse(values.get(PREVIEW_STORAGE_KEY)!).schemaVersion).toBe(PREVIEW_SCHEMA_VERSION);
  });

  it('migrates v8 schedule history to stable Seasons in memory, then preserves exact bytes before write', () => {
    const data = sampleWithHistory();
    const id = 'user-rhythm-88888888-8888-4888-8888-888888888888';
    const daily = { frequency: 'daily' as const };
    const weekly = { frequency: 'weekly' as const, weekdays: [1, 3] as (1 | 3)[] };
    data.savedRhythms = [{
      id,
      title: 'Schedule history migration',
      cadence: 'Daily',
      timeLabel: 'Anytime',
      timeOfDay: 'anytime',
      personIds: [],
      categoryIds: [],
      schedule: weekly,
      scoring: {
        trackingStartDate: '2026-10-01',
        timeZone: 'America/New_York',
        scheduleHistory: [
          createRhythmSeason(id, '2026-10-01', daily),
          createRhythmSeason(id, '2026-10-10', weekly)
        ]
      }
    }];
    data.completedRhythmIds.push(id);
    data.datedRhythmCompletions.push({
      id: 'v8-migration-completion',
      rhythmId: id,
      effectiveDate: '2026-10-02',
      localTime: '12:00',
      timeZone: 'America/New_York',
      completedAt: '2026-10-02T16:00:00.000Z',
      recordedAt: '2026-10-02T16:01:00.000Z',
      memory: 'Preserved through the schedule migration.'
    });
    data.activeRhythmCompletions.push({ rhythmId: id, completionId: 'v8-migration-completion' });
    const originalRaw = ` \n${versionEightRaw(data)}\n`;
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: originalRaw });
    expect(loadV8RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw: null });

    const loaded = loadPreview(storage, '2026-10-21');
    expect(loaded.kind).toBe('loaded');
    expect(values.get(PREVIEW_STORAGE_KEY)).toBe(originalRaw);
    if (loaded.kind !== 'loaded') return;
    const seasons = loaded.data.savedRhythms[0]!.scoring!.scheduleHistory;
    expect(seasons).toHaveLength(2);
    expect(seasons.map(season => season.startDate)).toEqual(['2026-10-01', '2026-10-10']);
    expect(seasons.map(season => season.kind === 'scheduled' ? season.schedule : undefined)).toEqual([daily, weekly]);
    expect(rhythmSeasonInclusiveEndDate(seasons, 0)).toBe('2026-10-09');
    expect(seasons[0]).toMatchObject({
      id: `season:${id}:2026-10-01`,
      paletteToken: 'fern'
    });
    expect(seasons[1]?.kind === 'scheduled' ? seasons[1].paletteToken : undefined).toBe('sage');
    expect(seasons[0]!.kind === 'scheduled' ? seasons[0]!.name : undefined).toBeUndefined();
    expect(seasons[0]!.kind === 'scheduled' ? seasons[0]!.note : undefined).toBeUndefined();
    expect(loaded.data.goals).toEqual(data.goals);
    expect(loaded.data.completedRhythmIds).toEqual(data.completedRhythmIds);
    expect(loaded.data.datedRhythmCompletions).toEqual(data.datedRhythmCompletions);
    expect(loaded.data.activeRhythmCompletions).toEqual(data.activeRhythmCompletions);
    const scoreInput = {
      rhythmId: id,
      schedule: weekly,
      records: [{ id: 'v8-migration-completion', rhythmId: id, effectiveDate: '2026-10-02' }],
      recordsAvailable: true,
      asOfDate: '2026-10-21',
      timeZone: 'America/New_York',
      createdLocalDate: '2026-10-01',
      createdTimeZone: 'America/New_York',
      dailyBackfillAllowed: false
    };
    const originalScoring = data.savedRhythms[0]!.scoring!;
    expect(selectDailyRhythmScore({
      ...scoreInput,
      scoring: loaded.data.savedRhythms[0]!.scoring!
    })).toEqual(selectDailyRhythmScore({
      ...scoreInput,
      scoring: originalScoring
    }));

    const reloaded = loadPreview(storage, '2026-10-21');
    expect(reloaded).toMatchObject({ kind: 'loaded', data: loaded.data, raw: originalRaw });
    expect(writePreview(storage, loaded.data, originalRaw, { currentDate: '2026-10-21' }).kind).toBe('saved');
    expect(values.get(PREVIEW_V8_RECOVERY_KEY)).toBe(originalRaw);
    expect(loadV8RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw: originalRaw });
    const exported = parsePreviewBackup(values.get(PREVIEW_STORAGE_KEY)!, '2026-10-21');
    expect(exported.valid).toBe(true);
    if (exported.valid) {
      expect(exported.envelope.data.savedRhythms[0]!.scoring!.scheduleHistory).toEqual(seasons);
    }

    const conflicting = storageFixture({
      [PREVIEW_STORAGE_KEY]: originalRaw,
      [PREVIEW_V8_RECOVERY_KEY]: '{"different":"source"}'
    });
    expect(writePreview(conflicting.storage, loaded.data, originalRaw, {
      currentDate: '2026-10-21'
    })).toMatchObject({ kind: 'error' });
    expect(conflicting.values.get(PREVIEW_STORAGE_KEY)).toBe(originalRaw);
    expect(conflicting.values.get(PREVIEW_V8_RECOVERY_KEY)).toBe('{"different":"source"}');

    const failingValues = new Map([[PREVIEW_STORAGE_KEY, originalRaw]]);
    const failingStorage = {
      getItem: (key: string) => failingValues.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (key === PREVIEW_V8_RECOVERY_KEY) throw new Error('v8 recovery write blocked');
        failingValues.set(key, value);
      }
    };
    expect(writePreview(failingStorage, loaded.data, originalRaw, {
      currentDate: '2026-10-21'
    })).toMatchObject({
      kind: 'error',
      diagnostic: {
        rejectedRule: 'immutable-recovery-copy-failed',
        recoveryFailure: { kind: 'backup-write-exception', errorName: 'UnknownError' }
      }
    });
    expect(failingValues.get(PREVIEW_STORAGE_KEY)).toBe(originalRaw);
  });

  it('validates and round-trips seed overrides and removals without allowing invented associations', () => {
    const data = sampleWithHistory();
    data.rhythmCompletionOverrides = [{
      id: 'sample-connect-2026-10-17',
      rhythmId: 'sample-connect',
      effectiveDate: '2026-10-16',
      memory: 'Edited without adding a time.'
    }, {
      id: 'sample-connect-2026-10-20',
      rhythmId: 'sample-connect',
      effectiveDate: '2026-10-20',
      localTime: '09:30',
      timeZone: 'UTC',
      completedAt: '2026-10-20T09:30:00.000Z'
    }];
    data.removedSeedCompletionIds = ['sample-connect-2026-10-18'];
    const raw = JSON.stringify(createPreviewEnvelope(data));
    const parsed = parsePreviewBackup(raw, '2026-10-21');
    expect(parsed.valid).toBe(true);
    if (parsed.valid) expect(parsed.envelope.data).toEqual(data);

    const invalidOverride = JSON.parse(raw) as {
      data: { rhythmCompletionOverrides: Array<Record<string, unknown>> };
    };
    invalidOverride.data.rhythmCompletionOverrides[0]!.rhythmId = 'sample-pray-together';
    expect(parsePreviewBackup(JSON.stringify(invalidOverride), '2026-10-21')).toMatchObject({
      valid: false,
      kind: 'invalid'
    });

    const conflicted = JSON.parse(raw) as {
      data: { removedSeedCompletionIds: string[] };
    };
    conflicted.data.removedSeedCompletionIds.push('sample-connect-2026-10-17');
    expect(parsePreviewBackup(JSON.stringify(conflicted), '2026-10-21')).toMatchObject({
      valid: false,
      kind: 'invalid'
    });
  });

  it('does not automatically replace malformed supported-version source data', () => {
    const malformedEnvelope = JSON.parse(versionThreeRaw(sampleWithHistory())) as {
      data: { archivedRhythmIds: string[] };
    };
    malformedEnvelope.data.archivedRhythmIds = ['unresolved-rhythm-id'];
    const raw = JSON.stringify(malformedEnvelope);
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: raw });
    expect(loadPreview(storage, '2026-10-21')).toMatchObject({ kind: 'corrupt', raw });
    expect(writePreview(storage, createSamplePreviewData(), raw, {
      currentDate: '2026-10-21'
    })).toMatchObject({ kind: 'error' });
    expect(values.get(PREVIEW_STORAGE_KEY)).toBe(raw);
    expect(values.has(PREVIEW_V3_RECOVERY_KEY)).toBe(false);
  });

  it('archives the exact v1 envelope before the first v4 write and never overwrites that recovery copy', () => {
    const initial = sampleWithHistory();
    const originalRaw = versionOneRaw(initial);
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: originalRaw });
    const loaded = loadPreview(storage, '2026-10-21');
    expect(loaded.kind).toBe('loaded');
    if (loaded.kind !== 'loaded') return;
    expect(loaded.data).toEqual({ ...initial, savedRhythms: [] });
    expect(values.get(PREVIEW_STORAGE_KEY)).toBe(originalRaw);
    expect(loadV1RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw: null });

    const updated = { ...loaded.data, completedRhythmIds: ['sample-connect'] };
    expect(writePreview(storage, updated, originalRaw, { currentDate: '2026-10-21' }).kind).toBe('saved');
    expect(values.get(PREVIEW_V1_RECOVERY_KEY)).toBe(originalRaw);
    const recoveryCopy = values.get(PREVIEW_V1_RECOVERY_KEY);
    const activeV2 = values.get(PREVIEW_STORAGE_KEY)!;
    expect(JSON.parse(activeV2).schemaVersion).toBe(PREVIEW_SCHEMA_VERSION);
    expect(writePreview(storage, { ...updated, completedRhythmIds: [] }, activeV2, {
      currentDate: '2026-10-21'
    }).kind).toBe('saved');
    expect(values.get(PREVIEW_V1_RECOVERY_KEY)).toBe(recoveryCopy);

    const occupied = storageFixture({
      [PREVIEW_STORAGE_KEY]: originalRaw,
      [PREVIEW_V1_RECOVERY_KEY]: '{"other":"preserved"}'
    });
    expect(writePreview(occupied.storage, loaded.data, originalRaw, {
      currentDate: '2026-10-21'
    })).toMatchObject({ kind: 'error' });
    expect(occupied.values.get(PREVIEW_STORAGE_KEY)).toBe(originalRaw);
    expect(occupied.values.get(PREVIEW_V1_RECOVERY_KEY)).toBe('{"other":"preserved"}');
  });

  it('preserves exact v2 bytes before migration and blocks conflicting recovery copies', () => {
    const data = sampleWithHistory();
    data.savedRhythms = [{
      id: 'user-rhythm-11111111-1111-4111-8111-111111111111',
      title: 'Marriage walk',
      cadence: 'Weekly',
      timeLabel: 'Evening',
      personIds: ['sample-person-morgan'],
      categoryIds: ['marriage']
    }];
    const originalRaw = versionTwoRaw(data);
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: originalRaw });
    const loaded = loadPreview(storage, '2026-10-21');
    expect(loaded.kind).toBe('loaded');
    if (loaded.kind !== 'loaded') return;

    expect(writePreview(storage, {
      ...loaded.data,
      archivedRhythmIds: [data.savedRhythms[0]!.id]
    }, originalRaw, { currentDate: '2026-10-21' }).kind).toBe('saved');
    expect(values.get(PREVIEW_V2_RECOVERY_KEY)).toBe(originalRaw);
    expect(loadV2RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw: originalRaw });
    expect(JSON.parse(values.get(PREVIEW_STORAGE_KEY)!).schemaVersion).toBe(PREVIEW_SCHEMA_VERSION);

    const occupied = storageFixture({
      [PREVIEW_STORAGE_KEY]: originalRaw,
      [PREVIEW_V2_RECOVERY_KEY]: '{"different":"v2"}'
    });
    expect(writePreview(occupied.storage, loaded.data, originalRaw, {
      currentDate: '2026-10-21'
    })).toMatchObject({ kind: 'error' });
    expect(occupied.values.get(PREVIEW_STORAGE_KEY)).toBe(originalRaw);
    expect(occupied.values.get(PREVIEW_V2_RECOVERY_KEY)).toBe('{"different":"v2"}');
  });

  it('round-trips legacy fitness records and leaves new scoring history unavailable', () => {
    const data = sampleWithHistory();
    const id = 'user-rhythm-11111111-1111-4111-8111-111111111111';
    data.savedRhythms = [{
      id,
      title: 'Monthly connection',
      cadence: 'Monthly',
      timeLabel: 'All day',
      timeOfDay: 'all-day',
      schedule: {
        frequency: 'monthly',
        pattern: { kind: 'ordinalWeekday', ordinal: 2, weekday: 4 },
        endDate: '2028-10-22'
      },
      scoring: {
        trackingStartDate: '2026-10-01',
        timeZone: 'America/New_York',
        scheduleHistory: [createRhythmSeason(id, '2026-10-01', {
            frequency: 'monthly',
            pattern: { kind: 'ordinalWeekday', ordinal: 2, weekday: 4 },
            endDate: '2028-10-22'
          })]
      },
      personal: true,
      personIds: ['sample-person-morgan', 'sample-person-avery'],
      categoryIds: ['health', 'friendships'],
      primaryFoundationId: 'connection',
      secondaryFoundationIds: ['partnership'],
      healthLogCapability: 'weight'
    }];
    data.weight = {
      displayUnit: 'kg',
      goals: {
        startWeightKg: 90.718474,
        startDate: '2026-10-01',
        targetWeightKg: 81.646626,
        goalDate: '2027-01-01',
        importedNote: 'Preserve this unknown field.'
      },
      weighIns: [
        { id: 'preserved-weight-entry', date: '2026-10-20', weightKg: 88.4, legacyField: 'kept' },
        { id: 'invalid-weight-entry', date: 'not-a-date', value: 'preserve raw record' }
      ],
      extraWeightField: { untouched: true }
    };
    data.cardio = {
      goals: { weeklyRunTarget: 2, weeklyMileTarget: 8 },
      runs: [{ id: 'preserved-cardio-run', date: '2026-10-20', distance: 3, legacyField: 'kept' }],
      extraCardioField: { untouched: true }
    };
    data.completedRhythmIds.push(id);
    data.archivedRhythmIds = [id];
    data.rhythmCompletionOverrides = [{
      id: 'sample-connect-2026-10-17',
      rhythmId: 'sample-connect',
      effectiveDate: '2026-10-16',
      memory: 'A date-only fixture edit.'
    }];
    data.removedSeedCompletionIds = ['sample-connect-2026-10-18'];
    const { storage } = storageFixture();

    const saved = writePreview(storage, data, null);
    expect(saved.kind).toBe('saved');
    if (saved.kind !== 'saved') return;
    const loaded = loadPreview(storage, '2026-10-21');
    expect(loaded.kind).toBe('loaded');
    if (loaded.kind !== 'loaded') return;
    expect(loaded.data).toMatchObject(data);
    expect(loaded.data.cardio.targetHistory).toEqual([]);
    expect(loaded.data.strength.trackingStartDate).toBeUndefined();
    expect(loaded.data.strength.scoringSettingsHistory).toEqual([]);
    expect(parsePreviewBackup(saved.raw, '2026-10-21')).toMatchObject({
      valid: true,
      sourceSchemaVersion: PREVIEW_SCHEMA_VERSION,
      envelope: { schemaVersion: PREVIEW_SCHEMA_VERSION }
    });

  });

  it('hydrates v16 Weight with an empty default and saves the exact source bytes for recovery', () => {
      const data = createSamplePreviewData();
      const current = createPreviewEnvelope(data);
      const {
        weight: _weight,
        cardio: _cardio,
        friendships: _friendships,
        people: _people,
        peopleGroups: _peopleGroups,
        personDetails: _personDetails,
        personNotes: _personNotes,
        personSparks: _personSparks,
        surveyTab: _surveyTab,
        ...v16Data
      } = current.data;
      const source = JSON.stringify({ ...current, schemaVersion: 16, data: v16Data });
      const originalRaw = ` \n${source}\n`;
      const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: originalRaw });

      const loaded = loadPreview(storage, '2026-10-21');
      expect(loaded.kind).toBe('loaded');
      expect(values.get(PREVIEW_STORAGE_KEY)).toBe(originalRaw);
      if (loaded.kind !== 'loaded') return;
      expect(loaded.data.weight).toEqual(createWeightData());

      expect(writePreview(storage, loaded.data, originalRaw, { currentDate: '2026-10-21' }).kind).toBe('saved');
      expect(values.get(PREVIEW_V16_RECOVERY_KEY)).toBe(originalRaw);
      expect(loadV16RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw: originalRaw });
  });

  it('hydrates v17 Weight with empty Cardio and Friendships defaults and preserves exact bytes before schema v21 writes', () => {
    const data = createSamplePreviewData();
    data.weight = {
      displayUnit: 'lb',
      goals: { startWeightKg: 80, startDate: '2026-10-01', targetWeightKg: 75, goalDate: '2027-01-01' },
      weighIns: [{ id: 'existing-v17-weigh-in', date: '2026-10-20', weightKg: 78 }]
    };
    const current = createPreviewEnvelope(data);
    const {
      cardio: _cardio,
      friendships: _friendships,
      people: _people,
      peopleGroups: _peopleGroups,
      personDetails: _personDetails,
      personNotes: _personNotes,
      personSparks: _personSparks,
      surveyTab: _surveyTab,
      ...v17Data
    } = current.data;
    const source = JSON.stringify({ ...current, schemaVersion: 17, data: v17Data });
    const originalRaw = ` \n${source}\n`;
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: originalRaw });

    const loaded = loadPreview(storage, '2026-10-21');
    expect(loaded.kind).toBe('loaded');
    expect(values.get(PREVIEW_STORAGE_KEY)).toBe(originalRaw);
    if (loaded.kind !== 'loaded') return;
    expect(loaded.data.weight).toEqual(data.weight);
    expect(loaded.data.cardio).toEqual(createCardioData());

    expect(writePreview(storage, loaded.data, originalRaw, { currentDate: '2026-10-21' }).kind).toBe('saved');
    expect(values.get(PREVIEW_V17_RECOVERY_KEY)).toBe(originalRaw);
    expect(loadV17RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw: originalRaw });
  });

  it('hydrates v18 with empty Friendships and People defaults and preserves exact source bytes before schema v21 writes', () => {
    const data = createSamplePreviewData();
    const current = createPreviewEnvelope(data);
    const {
      friendships: _friendships,
      people: _people,
      peopleGroups: _peopleGroups,
      personDetails: _personDetails,
      personNotes: _personNotes,
      personSparks: _personSparks,
      surveyTab: _surveyTab,
      ...v18Data
    } = current.data;
    const originalRaw = ` \n${JSON.stringify({ ...current, schemaVersion: 18, data: v18Data })}\n`;
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: originalRaw });

    const loaded = loadPreview(storage, '2026-10-21');
    expect(loaded.kind).toBe('loaded');
    expect(values.get(PREVIEW_STORAGE_KEY)).toBe(originalRaw);
    if (loaded.kind !== 'loaded') return;
    expect(loaded.data.friendships).toEqual(createFriendshipData());

    expect(writePreview(storage, loaded.data, originalRaw, { currentDate: '2026-10-21' }).kind).toBe('saved');
    expect(values.get(PREVIEW_V18_RECOVERY_KEY)).toBe(originalRaw);
    expect(loadV18RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw: originalRaw });
  });

  it('hydrates v14 with default Strength, Weight, Friendships, and People data and preserves exact source bytes before schema v21 writes', () => {
    const data = sampleWithHistory();
    const envelope = createPreviewEnvelope(data);
    const {
      strength: _strength,
      weight: _weight,
      cardio: _cardio,
      friendships: _friendships,
      people: _people,
      peopleGroups: _peopleGroups,
      personDetails: _personDetails,
      personNotes: _personNotes,
      personSparks: _personSparks,
      surveyTab: _surveyTab,
      ...v14Data
    } = envelope.data;
    const originalRaw = JSON.stringify({ ...envelope, schemaVersion: 14, data: v14Data });
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: originalRaw });

    const loaded = loadPreview(storage, '2026-10-21');
    expect(loaded.kind).toBe('loaded');
    expect(values.get(PREVIEW_STORAGE_KEY)).toBe(originalRaw);
    expect(loadV14RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw: null });
    if (loaded.kind !== 'loaded') return;
    expect(loaded.data.strength).toEqual(createStrengthData());

    expect(writePreview(storage, loaded.data, originalRaw, { currentDate: '2026-10-21' }).kind).toBe('saved');
    expect(values.get(PREVIEW_V14_RECOVERY_KEY)).toBe(originalRaw);
    expect(loadV14RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw: originalRaw });
    expect(JSON.parse(values.get(PREVIEW_STORAGE_KEY)!).schemaVersion).toBe(PREVIEW_SCHEMA_VERSION);
  });

  it('preserves exact v12 source bytes before the first association-schema v13 write', () => {
    const data = createSamplePreviewData();
    const current = createPreviewEnvelope(data);
    const {
      strength: _strength,
      weight: _weight,
      cardio: _cardio,
      friendships: _friendships,
      people: _people,
      peopleGroups: _peopleGroups,
      personDetails: _personDetails,
      personNotes: _personNotes,
      personSparks: _personSparks,
      surveyTab: _surveyTab,
      ...v12Data
    } = current.data;
    const source = JSON.stringify({
      format: current.format,
      schemaVersion: 12,
      data: v12Data
    });
    const originalRaw = ` \n${source}\n`;
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: originalRaw });
    const loaded = loadPreview(storage, '2026-10-21');
    expect(loaded.kind).toBe('loaded');
    if (loaded.kind !== 'loaded') return;

    expect(writePreview(storage, loaded.data, originalRaw, { currentDate: '2026-10-21' }).kind).toBe('saved');
    expect(values.get(PREVIEW_V12_RECOVERY_KEY)).toBe(originalRaw);
    expect(loadV12RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw: originalRaw });
    expect(JSON.parse(values.get(PREVIEW_STORAGE_KEY)!).schemaVersion).toBe(PREVIEW_SCHEMA_VERSION);
  });

    it('migrates v10 read-only and recovers exact source bytes before the first schema v13 save', () => {
      const data = sampleWithHistory();
      const id = 'user-rhythm-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
      const daily = { frequency: 'daily' as const };
      const weekly = { frequency: 'weekly' as const, weekdays: [4] as (4)[] };
      const first = { ...createRhythmSeason(id, '2026-10-01', daily), name: 'Daily start', note: 'Prior note.' };
      const current = createRhythmSeason(id, '2026-10-10', weekly);
      data.savedRhythms = [{
        id,
        title: 'Versioned Thursday Rhythm',
        cadence: 'Weekly',
        timeLabel: 'Afternoon',
        timeOfDay: 'afternoon',
        schedule: weekly,
        scoring: {
          trackingStartDate: '2026-10-01',
          timeZone: 'America/New_York',
          scheduleHistory: [first, current]
        },
        personIds: ['sample-person-morgan'],
        categoryIds: ['marriage']
      }];
      data.datedRhythmCompletions = [{
        id: 'v10-preserved-log',
        rhythmId: id,
        effectiveDate: '2026-10-08',
        localTime: '17:00',
        timeZone: 'America/New_York',
        completedAt: '2026-10-08T21:00:00.000Z',
        recordedAt: '2026-10-08T21:05:00.000Z',
        memory: 'Keep this exact note.'
      }];
      data.completedRhythmIds = [id];
      data.activeRhythmCompletions = [{ rhythmId: id, completionId: 'v10-preserved-log' }];
      data.rhythmHistoryIds = [id];

      const originalRaw = ` \n${versionTenRaw(data)}\n`;
      const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: originalRaw });
      const setItem = vi.spyOn(storage, 'setItem');
      const loaded = loadPreview(storage, '2026-10-21');

      expect(loaded.kind).toBe('loaded');
      expect(values.get(PREVIEW_STORAGE_KEY)).toBe(originalRaw);
      expect(setItem).not.toHaveBeenCalled();
      if (loaded.kind !== 'loaded') return;
      expect(loaded.data.savedRhythms[0]!.scoring!.scheduleHistory).toEqual([
        first,
        current
      ]);
      expect(loaded.data.datedRhythmCompletions).toEqual(data.datedRhythmCompletions);
      expect(loaded.data.activeRhythmCompletions).toEqual(data.activeRhythmCompletions);
      expect(loaded.data.rhythmHistoryIds).toEqual([id]);

      expect(writePreview(storage, loaded.data, originalRaw, { currentDate: '2026-10-21' }).kind).toBe('saved');
      expect(values.get(PREVIEW_V10_RECOVERY_KEY)).toBe(originalRaw);
      expect(JSON.parse(values.get(PREVIEW_STORAGE_KEY)!).schemaVersion).toBe(PREVIEW_SCHEMA_VERSION);
    });

    it('blocks v10 replacement on exact-recovery conflicts and failed recovery writes', () => {
      const originalRaw = versionTenRaw(sampleWithHistory());
      const conflicting = storageFixture({
        [PREVIEW_STORAGE_KEY]: originalRaw,
        [PREVIEW_V10_RECOVERY_KEY]: '{"different":"v10"}'
      });
      const conflict = writePreview(conflicting.storage, createSamplePreviewData(), originalRaw, {
        currentDate: '2026-10-21'
      });
      expect(conflict).toMatchObject({ kind: 'error' });
      expect(conflicting.values.get(PREVIEW_STORAGE_KEY)).toBe(originalRaw);
      expect(conflicting.values.get(PREVIEW_V10_RECOVERY_KEY)).toBe('{"different":"v10"}');

      const values = new Map([[PREVIEW_STORAGE_KEY, originalRaw]]);
      const failedRecoveryStorage = {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => {
          if (key === PREVIEW_V10_RECOVERY_KEY) throw new Error('v10 recovery write blocked');
          values.set(key, value);
        }
      };
      expect(writePreview(failedRecoveryStorage, createSamplePreviewData(), originalRaw, {
        currentDate: '2026-10-21'
      })).toMatchObject({
        kind: 'error',
        diagnostic: {
          rejectedRule: 'immutable-recovery-copy-failed',
          recoveryFailure: { kind: 'backup-write-exception', errorName: 'UnknownError' }
        }
      });
      expect(values.get(PREVIEW_STORAGE_KEY)).toBe(originalRaw);
      expect(values.has(PREVIEW_V10_RECOVERY_KEY)).toBe(false);
    });

    it('migrates v11 without guessing ambiguous single-day identity and preserves the exact source before saving v13', () => {
      const data = sampleWithHistory();
      const id = 'user-rhythm-cccccccc-cccc-4ccc-8ccc-cccccccccccc';
      const weekly = { frequency: 'weekly' as const, weekdays: [1] as (1)[] };
      const season = createRhythmSeason(id, '2026-10-19', weekly);
      data.savedRhythms = [{
        id,
        title: 'Legacy single weekday',
        cadence: 'Weekly',
        timeLabel: 'Anytime',
        timeOfDay: 'anytime',
        personIds: [],
        categoryIds: [],
        schedule: weekly,
        scoring: { trackingStartDate: '2026-10-19', timeZone: 'UTC', scheduleHistory: [season] },
        createdLocalDate: '2026-10-19',
        createdTimeZone: 'UTC'
      }];
      data.datedRhythmCompletions = [{
        id: 'legacy-tuesday-log',
        rhythmId: id,
        effectiveDate: '2026-10-20',
        localTime: '09:00',
        timeZone: 'UTC',
        completedAt: '2026-10-20T09:00:00.000Z',
        recordedAt: '2026-10-20T09:05:00.000Z'
      }];
      data.rhythmHistoryIds = [id];
      const versionTwelve = createPreviewEnvelope(data);
      const {
        strength: _strength,
        weight: _weight,
        cardio: _cardio,
        friendships: _friendships,
        people: _people,
        peopleGroups: _peopleGroups,
        personDetails: _personDetails,
        personNotes: _personNotes,
        personSparks: _personSparks,
        surveyTab: _surveyTab,
        ...versionElevenData
      } = versionTwelve.data;
      const originalRaw = ` \n${JSON.stringify({
        ...versionTwelve,
        schemaVersion: 11,
        data: versionElevenData
      })}\n`;
      const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: originalRaw });
      const setItem = vi.spyOn(storage, 'setItem');

      const loaded = loadPreview(storage, '2026-10-25');
      expect(loaded.kind).toBe('loaded');
      expect(values.get(PREVIEW_STORAGE_KEY)).toBe(originalRaw);
      expect(setItem).not.toHaveBeenCalled();
      expect(loadV11RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw: null });
      if (loaded.kind !== 'loaded') return;
      expect(loaded.data.savedRhythms[0]!.schedule).toEqual(weekly);
      expect(loaded.data.savedRhythms[0]!.scoring!.scheduleHistory).toEqual([season]);
      expect(loaded.data.datedRhythmCompletions).toEqual(data.datedRhythmCompletions);

      expect(writePreview(storage, loaded.data, originalRaw, { currentDate: '2026-10-25' }).kind).toBe('saved');
      expect(loadV11RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw: originalRaw });
      const reloaded = loadPreview(storage, '2026-10-25');
      expect(reloaded.kind).toBe('loaded');
      if (reloaded.kind !== 'loaded') return;
      expect(reloaded.data.savedRhythms[0]!.schedule).toEqual(weekly);
      expect(reloaded.data.savedRhythms[0]!.scoring!.scheduleHistory).toEqual([season]);
      expect(reloaded.data.datedRhythmCompletions).toEqual(data.datedRhythmCompletions);
      expect(JSON.parse(values.get(PREVIEW_STORAGE_KEY)!).schemaVersion).toBe(PREVIEW_SCHEMA_VERSION);
    });

    it('round-trips the explicit single-day Select Days marker through saved Season metadata', () => {
      const data = sampleWithHistory();
      const id = 'user-rhythm-dddddddd-dddd-4ddd-8ddd-dddddddddddd';
      const schedule = {
        frequency: 'weekly' as const,
        weekdays: [1] as (1)[],
        weeklyMode: 'select-days' as const
      };
      const season = createRhythmSeason(id, '2026-10-19', schedule);
      data.savedRhythms = [{
        id,
        title: 'Monday-only practice',
        cadence: 'Select Days',
        timeLabel: 'Anytime',
        timeOfDay: 'anytime',
        personIds: [],
        categoryIds: [],
        schedule,
        scoring: { trackingStartDate: '2026-10-19', timeZone: 'UTC', scheduleHistory: [season] },
        createdLocalDate: '2026-10-19',
        createdTimeZone: 'UTC'
      }];
      data.datedRhythmCompletions = [{
        id: 'select-days-monday-log',
        rhythmId: id,
        effectiveDate: '2026-10-19',
        localTime: '09:00',
        timeZone: 'UTC',
        completedAt: '2026-10-19T09:00:00.000Z',
        recordedAt: '2026-10-19T09:05:00.000Z'
      }];
      data.rhythmHistoryIds = [id];
      const { storage, values } = storageFixture();

      expect(writePreview(storage, data, null).kind).toBe('saved');
      expect(JSON.parse(values.get(PREVIEW_STORAGE_KEY)!).schemaVersion).toBe(PREVIEW_SCHEMA_VERSION);
      const loaded = loadPreview(storage, '2026-10-25');
      expect(loaded.kind).toBe('loaded');
      if (loaded.kind !== 'loaded') return;
      expect(loaded.data.savedRhythms[0]!.schedule).toEqual(schedule);
      expect(loaded.data.savedRhythms[0]!.scoring!.scheduleHistory).toEqual([season]);
      expect(loaded.data.datedRhythmCompletions).toEqual(data.datedRhythmCompletions);
    });

    it('saves through the production localStorage adapter and hydrates a fresh adapter with Season metadata intact', () => {
      const data = sampleWithHistory();
      const id = 'user-rhythm-bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
      const schedule = { frequency: 'weekly' as const, weekdays: [4] as (4)[] };
      const season = {
        ...createRhythmSeason(id, '2026-10-01', schedule, 'evening'),
        name: 'Thursday walks'
      };
      data.savedRhythms = [{
        id,
        title: 'Persistent Thursday Rhythm',
        cadence: 'Weekly',
        timeLabel: 'Afternoon',
        timeOfDay: 'afternoon',
        schedule,
        scoring: { trackingStartDate: '2026-10-01', timeZone: 'America/New_York', scheduleHistory: [season] },
        personIds: ['sample-person-morgan'],
        categoryIds: ['marriage']
      }];
      data.datedRhythmCompletions = [{
        id: 'fresh-adapter-log',
        rhythmId: id,
        effectiveDate: '2026-10-08',
        localTime: '17:00',
        timeZone: 'America/New_York',
        completedAt: '2026-10-08T21:00:00.000Z',
        recordedAt: '2026-10-08T21:05:00.000Z',
        memory: 'Original note.'
      }];
      data.completedRhythmIds = [id];
      data.activeRhythmCompletions = [{ rhythmId: id, completionId: 'fresh-adapter-log' }];
      data.rhythmHistoryIds = [id];

      const writerAdapter = browserPreviewStorage();
      const write = writePreview(writerAdapter, data, null);
      expect(write.kind).toBe('saved');
      const freshAdapter = browserPreviewStorage();
      const reloaded = loadPreview(freshAdapter, '2026-10-21');
      expect(reloaded.kind).toBe('loaded');
      if (reloaded.kind !== 'loaded') return;
      expect(reloaded.data.savedRhythms[0]!.scoring!.scheduleHistory).toEqual([season]);
      expect(reloaded.data.datedRhythmCompletions).toEqual(data.datedRhythmCompletions);
      expect(reloaded.data.activeRhythmCompletions).toEqual(data.activeRhythmCompletions);
      expect(reloaded.data.rhythmHistoryIds).toEqual([id]);
      const backup = parsePreviewBackup(write.kind === 'saved' ? write.raw : '', '2026-10-21');
      expect(backup.valid).toBe(true);
      if (backup.valid) {
        expect(backup.envelope.schemaVersion).toBe(PREVIEW_SCHEMA_VERSION);
        expect(backup.envelope.data.savedRhythms[0]!.scoring!.scheduleHistory).toEqual([season]);
        expect(backup.envelope.data.datedRhythmCompletions).toEqual(data.datedRhythmCompletions);
      }
    });
  it('migrates v9 markers from evidenced dated logs without writing during hydration and backs up exact bytes', () => {
    const data = sampleWithHistory();
    const id = 'user-rhythm-99999999-9999-4999-8999-999999999999';
    const schedule = { frequency: 'daily' as const };
    data.savedRhythms = [{
      id,
      title: 'History marker migration',
      cadence: 'Daily',
      timeLabel: 'Anytime',
      timeOfDay: 'anytime',
      personIds: [],
      categoryIds: [],
      schedule,
      scoring: {
        trackingStartDate: '2026-10-01',
        timeZone: 'UTC',
        scheduleHistory: [createRhythmSeason(id, '2026-10-01', schedule)]
      }
    }];
    data.datedRhythmCompletions = [{
      id: 'migration-marker-record',
      rhythmId: id,
      effectiveDate: '2026-10-02',
      localTime: '12:00',
      timeZone: 'UTC',
      completedAt: '2026-10-02T12:00:00.000Z',
      recordedAt: '2026-10-02T12:01:00.000Z'
    }];
    data.completedRhythmIds = [id];
    data.activeRhythmCompletions = [{ rhythmId: id, completionId: 'migration-marker-record' }];
    const originalRaw = ` \n${versionNineRaw(data)}\n`;
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: originalRaw });

    const loaded = loadPreview(storage, '2026-10-21');
    expect(loaded.kind).toBe('loaded');
    expect(values.get(PREVIEW_STORAGE_KEY)).toBe(originalRaw);
    expect(loadV9RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw: null });
    if (loaded.kind !== 'loaded') return;
    expect(loaded.data.rhythmHistoryIds).toEqual([id]);

    expect(writePreview(storage, loaded.data, originalRaw, { currentDate: '2026-10-21' }).kind).toBe('saved');
    expect(values.get(PREVIEW_V9_RECOVERY_KEY)).toBe(originalRaw);
    expect(loadV9RecoveryCopy(storage)).toEqual({ kind: 'loaded', raw: originalRaw });
    expect(JSON.parse(values.get(PREVIEW_STORAGE_KEY)!).schemaVersion).toBe(PREVIEW_SCHEMA_VERSION);
  });

  it('does not overwrite an unsupported active envelope', () => {
    const unsupportedRaw = JSON.stringify({
      format: 'tend.synthetic-preview',
      schemaVersion: PREVIEW_SCHEMA_VERSION + 1,
      data: { goals: [], completedRhythmIds: [], savedRhythms: [], archivedRhythmIds: [] }
    });
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: unsupportedRaw });
    expect(loadPreview(storage, '2026-10-21')).toMatchObject({ kind: 'unsupported', raw: unsupportedRaw });
    expect(writePreview(storage, createSamplePreviewData(), null)).toEqual({
      kind: 'conflict',
      actualRaw: unsupportedRaw
    });
    expect(values.get(PREVIEW_STORAGE_KEY)).toBe(unsupportedRaw);
  });

  it('keeps malformed v7 data untouched and blocks non-explicit adapter writes', () => {
    const data = sampleWithHistory();
    data.savedRhythms = [{
      id: 'user-rhythm-11111111-1111-4111-8111-111111111111',
      title: 'Malformed schedule',
      cadence: 'Weekly',
      timeLabel: 'Morning',
      timeOfDay: 'morning',
      schedule: { frequency: 'weekly', weekdays: [1] },
      personIds: [],
      categoryIds: []
    }];
    const malformed = JSON.parse(JSON.stringify(createPreviewEnvelope(data))) as {
      data: { savedRhythms: Array<Record<string, unknown>> };
    };
    malformed.data.savedRhythms[0]!.schedule = {
      frequency: 'weekly',
      weekdays: [1, 1]
    };
    const raw = JSON.stringify(malformed);
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: raw });
    expect(loadPreview(storage, '2026-10-21')).toMatchObject({ kind: 'corrupt', raw });
    expect(writePreview(storage, createSamplePreviewData(), raw, {
      currentDate: '2026-10-21'
    })).toMatchObject({ kind: 'error' });
    expect(values.get(PREVIEW_STORAGE_KEY)).toBe(raw);
  });

  it('blocks explicit replacement when the immutable raw recovery slot contains different bytes', () => {
    const raw = '{"unreadable":';
    const priorRecovery = '{"prior recovery":"keep exactly"}';
    const { storage, values } = storageFixture({
      [PREVIEW_STORAGE_KEY]: raw,
      [PREVIEW_RAW_RECOVERY_KEY]: priorRecovery
    });

    expect(writePreview(storage, createSamplePreviewData(), raw, {
      allowUnrecoverableReplacement: true,
      currentDate: '2026-10-21',
      operation: 'reset'
    })).toMatchObject({
      kind: 'error',
      diagnostic: {
        operation: 'reset',
        rejectedRule: 'raw-recovery-copy-conflict',
        recoveryKeyLookup: 'conflicting-copy',
        concurrentModification: 'not-detected',
        latestDraft: 'failed'
      }
    });
    expect(values.get(PREVIEW_STORAGE_KEY)).toBe(raw);
    expect(values.get(PREVIEW_RAW_RECOVERY_KEY)).toBe(priorRecovery);
  });

  it('touches only the isolated preview key, leaving existing Tend storage keys unchanged', () => {
    const legacyKeys = {
      'tend-state': '{"live":"unchanged"}',
      'tend:account-cache': '{"account":"unchanged"}',
      'supabase.auth.token': '{"auth":"unchanged"}',
      'tend:calendar-cache': '{"calendar":"unchanged"}',
      'tend:sync-state': '{"sync":"unchanged"}'
    };
    const { storage, values } = storageFixture(legacyKeys);
    expect(loadPreview(storage, '2026-10-21').kind).toBe('missing');
    expect(writePreview(storage, createSamplePreviewData(), null).kind).toBe('saved');
    for (const [key, value] of Object.entries(legacyKeys)) expect(values.get(key)).toBe(value);
    expect([...values.keys()]).toEqual([...Object.keys(legacyKeys), PREVIEW_STORAGE_KEY]);
  });

  it('rejects malformed JSON, unsupported versions, malformed records, duplicate IDs, and invalid references', () => {
    expect(parsePreviewBackup('{', '2026-10-21').valid).toBe(false);
    const unsupported = createPreviewEnvelope(sampleWithHistory());
    expect(validatePreviewEnvelope({ ...unsupported, schemaVersion: PREVIEW_SCHEMA_VERSION + 1 }, '2026-10-21')).toMatchObject({
      valid: false,
      kind: 'unsupported'
    });
    const invalidPrayerPreference = createPreviewEnvelope(createSamplePreviewData());
    expect(validatePreviewEnvelope({
      ...invalidPrayerPreference,
      data: { ...invalidPrayerPreference.data, prayerEnabled: 'enabled' }
    }, '2026-10-21')).toMatchObject({
      valid: false,
      diagnostic: { code: 'preview.prayer-preference.invalid', path: 'data.prayerEnabled' }
    });
    expect(validatePreviewEnvelope(alteredEnvelope(value => {
      const data = value.data as Record<string, unknown>;
      (data.goals as Array<Record<string, unknown>>)[0]!.targetBalanceMinor = -1;
    }), '2026-10-21').valid).toBe(false);
    expect(validatePreviewEnvelope(alteredEnvelope(value => {
      const data = value.data as Record<string, unknown>;
      const goals = data.goals as Array<Record<string, unknown>>;
      goals.push({ ...goals[0] });
    }), '2026-10-21').valid).toBe(false);
    expect(validatePreviewEnvelope(alteredEnvelope(value => {
      const data = value.data as Record<string, unknown>;
      data.completedRhythmIds = ['not-a-today-example'];
    }), '2026-10-21').valid).toBe(false);
    expect(validatePreviewEnvelope(alteredEnvelope(value => {
      const data = value.data as Record<string, unknown>;
      data.archivedRhythmIds = ['not-a-today-example'];
    }), '2026-10-21').valid).toBe(false);
    expect(validatePreviewEnvelope(alteredEnvelope(value => {
      const data = value.data as Record<string, unknown>;
      data.archivedRhythmIds = ['sample-pray-together', 'sample-pray-together'];
    }), '2026-10-21').valid).toBe(false);
    expect(validatePreviewEnvelope(alteredEnvelope(value => {
      delete (value.data as Record<string, unknown>).archivedRhythmIds;
    }), '2026-10-21').valid).toBe(false);
    expect(validatePreviewEnvelope(alteredEnvelope(value => {
      const data = value.data as Record<string, unknown>;
      const goals = data.goals as Array<Record<string, unknown>>;
      goals[0]!.startDate = '2026-02-30';
    }), '2026-10-21').valid).toBe(false);
    expect(validatePreviewEnvelope(alteredEnvelope(value => {
      const data = value.data as Record<string, unknown>;
      const goals = data.goals as Array<Record<string, unknown>>;
      const checkIns = goals[0]!.checkIns as Array<Record<string, unknown>>;
      checkIns[0]!.effectiveDate = 'not-a-date';
    }), '2026-10-21').valid).toBe(false);
    expect(validatePreviewEnvelope(alteredEnvelope(value => {
      const data = value.data as Record<string, unknown>;
      const goals = data.goals as Array<Record<string, unknown>>;
      const checkIns = goals[0]!.checkIns as Array<Record<string, unknown>>;
      checkIns[0]!.effectiveDate = '2026-10-22';
    }), '2026-10-21').valid).toBe(false);
    expect(validatePreviewEnvelope(alteredEnvelope(value => {
      const data = value.data as Record<string, unknown>;
      const goals = data.goals as Array<Record<string, unknown>>;
      const checkIns = goals[0]!.checkIns as Array<Record<string, unknown>>;
      checkIns[1]!.id = checkIns[0]!.id;
    }), '2026-10-21').valid).toBe(false);
    expect(validatePreviewEnvelope(alteredEnvelope(value => {
      const data = value.data as Record<string, unknown>;
      const goals = data.goals as Array<Record<string, unknown>>;
      goals[0]!.currency = 'ZZZ';
    }), '2026-10-21').valid).toBe(false);
  });

  it('rejects invalid and non-canonical timestamps in dated completion records', () => {
    const createTimestampEnvelope = () => {
      const data = createSamplePreviewData();
      const completionId = 'timestamp-validation-completion';
      data.completedRhythmIds = ['sample-pray-together'];
      data.datedRhythmCompletions = [{
        id: completionId,
        rhythmId: 'sample-pray-together',
        effectiveDate: '2026-10-20',
        localTime: '12:00',
        timeZone: 'UTC',
        completedAt: '2026-10-20T12:00:00.000Z',
        recordedAt: '2026-10-20T12:01:00.000Z'
      }];
      data.activeRhythmCompletions = [{ rhythmId: 'sample-pray-together', completionId }];
      data.rhythmHistoryIds = ['sample-pray-together'];
      return createPreviewEnvelope(data);
    };

    expect(validatePreviewEnvelope(createTimestampEnvelope(), '2026-10-21').valid).toBe(true);

    for (const [field, value] of [
      ['completedAt', '2026-02-30T12:00:00.000Z'],
      ['completedAt', '2026-10-20T12:00:00+00:00'],
      ['recordedAt', 'not-a-timestamp']
    ] as const) {
      const envelope = createTimestampEnvelope();
      envelope.data.datedRhythmCompletions[0]![field] = value;
      expect(validatePreviewEnvelope(envelope, '2026-10-21').valid).toBe(false);
    }
  });

  it('preserves corrupt stored bytes and reports blocked and quota-failed storage', () => {
    const corruptRaw = '{"broken":';
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: corruptRaw });
    expect(loadPreview(storage, '2026-10-21')).toMatchObject({ kind: 'corrupt', raw: corruptRaw });
    expect(values.get(PREVIEW_STORAGE_KEY)).toBe(corruptRaw);

    const blocked = {
      getItem: () => { throw new Error('Storage access denied'); },
      setItem: () => {},
      removeItem: () => {}
    };
    expect(loadPreview(blocked, '2026-10-21')).toMatchObject({ kind: 'unavailable', message: 'Storage access denied' });

    const quota = {
      getItem: () => null,
      setItem: () => { throw new Error('Quota exceeded'); },
      removeItem: () => {}
    };
    expect(writePreview(quota, createSamplePreviewData(), null))
      .toMatchObject({
        kind: 'error',
        diagnostic: {
          rejectedRule: 'storage-operation-failed',
          sourceSchemaVersion: null,
          recoveryKeyLookup: 'not-required',
          migrationValidation: 'not-run',
          concurrentModification: 'not-detected',
          latestDraft: 'failed',
          failureDetail: 'Quota exceeded'
        }
      });
  });

  it('imports a validated duplicate over an invalid source only after preserving the exact source and checking its revision', () => {
    const invalidData = createSamplePreviewData();
    const rhythmId = 'user-rhythm-84000000-0000-4000-8000-000000000022';
    const completionId = 'workout-completion-missing-synthetic';
    const workoutDate = '2026-10-19';
    invalidData.savedRhythms = [{
      id: rhythmId,
      title: 'Synthetic Lower Body',
      cadence: 'Daily',
      timeLabel: 'Anytime',
      timeOfDay: 'anytime',
      personIds: [],
      categoryIds: ['health'],
      schedule: { frequency: 'daily' },
      primaryFoundationId: null,
      secondaryFoundationIds: [],
      healthLogCapability: 'workout'
    }];
    invalidData.rhythmHistoryIds = [rhythmId];
    invalidData.completedRhythmIds = [];
    invalidData.activeRhythmCompletions = [];
    invalidData.datedRhythmCompletions = [];
    invalidData.strength.workouts = [{
      id: 'strength-log-synthetic-missing-completion',
      date: workoutDate,
      muscleIds: ['chest'],
      rhythmId,
      rhythmOccurrence: workoutDate,
      completionId
    }];
    const originalRaw = JSON.stringify(createPreviewEnvelope(invalidData), null, 2);
    const originalValidation = parsePreviewBackup(originalRaw, '2026-10-21');
    expect(originalValidation.valid).toBe(false);
    if (originalValidation.valid) return;
    expect(originalValidation.diagnostic?.code).toBe('preview.strength.completion-link.invalid');

    const importedData = structuredClone(invalidData);
    const originalWorkout = importedData.strength.workouts[0];
    if (!originalWorkout) throw new Error('Synthetic workout fixture is missing.');
    const {
      rhythmId: _rhythmId,
      rhythmOccurrence: _rhythmOccurrence,
      completionId: _completionId,
      ...preservedWorkout
    } = originalWorkout;
    void _rhythmId;
    void _rhythmOccurrence;
    void _completionId;
    importedData.strength.workouts = [preservedWorkout];
    const repairedRaw = JSON.stringify(createPreviewEnvelope(importedData), null, 2);
    const repairedValidation = parsePreviewBackup(repairedRaw, '2026-10-21');
    expect(repairedValidation.valid).toBe(true);
    if (!repairedValidation.valid) return;
    const validatedImport = repairedValidation.envelope.data;

    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: originalRaw });
    const saved = writePreview(storage, validatedImport, originalRaw, {
      allowUnrecoverableReplacement: true,
      currentDate: '2026-10-21',
      operation: 'import',
      importSourceRaw: repairedRaw
    });

    expect(saved).toMatchObject({ kind: 'saved' });
    expect(loadPreview(storage, '2026-10-21')).toMatchObject({ kind: 'loaded' });
    expect(loadPreviewImportRecovery(storage)).toMatchObject({
      kind: 'loaded',
      latestRaw: originalRaw,
      latestSourceRaw: repairedRaw
    });
    expect(values.get(PREVIEW_STORAGE_KEY)).toBe(saved.kind === 'saved' ? saved.raw : originalRaw);

    const staleWrite = writePreview(storage, validatedImport, originalRaw, {
      allowUnrecoverableReplacement: true,
      currentDate: '2026-10-21',
      operation: 'import',
      importSourceRaw: repairedRaw
    });
    expect(staleWrite).toEqual({ kind: 'conflict', actualRaw: saved.kind === 'saved' ? saved.raw : null });
    expect(values.get(PREVIEW_STORAGE_KEY)).toBe(saved.kind === 'saved' ? saved.raw : originalRaw);
  });

  it('archives exact local and source JSON before import and rolls back recovery metadata on save failure', () => {
    const previous = createSamplePreviewData();
    const imported = createSamplePreviewData();
    imported.goals[0]!.title = 'Synthetic imported goal';
    const previousRaw = JSON.stringify(createPreviewEnvelope(previous));
    const sourceRaw = JSON.stringify(createPreviewEnvelope(imported), null, 2);
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: previousRaw });

    const saved = writePreview(storage, imported, previousRaw, {
      currentDate: '2026-10-21',
      operation: 'import',
      importSourceRaw: sourceRaw
    });
    expect(saved.kind).toBe('saved');
    expect(loadPreviewImportRecovery(storage)).toMatchObject({
      kind: 'loaded',
      latestRaw: previousRaw,
      latestSourceRaw: sourceRaw
    });

    values.set(PREVIEW_STORAGE_KEY, previousRaw);
    values.delete(PREVIEW_IMPORT_RECOVERY_KEY);
    const failingStorage = {
      getItem: storage.getItem,
      setItem: (key: string, value: string) => {
        if (key === PREVIEW_STORAGE_KEY) throw new Error('Synthetic durable write failure');
        storage.setItem(key, value);
      },
      removeItem: storage.removeItem
    };
    const failed = writePreview(failingStorage, imported, previousRaw, {
      currentDate: '2026-10-21',
      operation: 'import',
      importSourceRaw: sourceRaw
    });
    expect(failed).toMatchObject({ kind: 'error' });
    expect(values.get(PREVIEW_STORAGE_KEY)).toBe(previousRaw);
    expect(values.has(PREVIEW_IMPORT_RECOVERY_KEY)).toBe(false);
  });

  it('detects an external-tab write before replacing a stale value', () => {
    const first = JSON.stringify(createPreviewEnvelope(createSamplePreviewData()));
    const secondData = sampleWithHistory();
    const second = JSON.stringify(createPreviewEnvelope(secondData));
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: first });
    expect(writePreview(storage, secondData, first, { currentDate: '2026-10-21' })).toMatchObject({ kind: 'saved' });
    expect(writePreview(storage, createSamplePreviewData(), first, { currentDate: '2026-10-21' }))
      .toEqual({ kind: 'conflict', actualRaw: second });
    expect(values.get(PREVIEW_STORAGE_KEY)).toBe(second);
  });

  it('keeps current-schema category conflicts read-only until save and preserves exact raw recovery before normalization', () => {
    const data = createSamplePreviewData();
    const personId = data.people[0]!.id;
    data.peopleGroups = data.peopleGroups.map(group => ({
      ...group,
      memberIds: group.id === 'friends'
        ? [...group.memberIds, personId]
        : group.memberIds
    }));
    const raw = JSON.stringify(createPreviewEnvelope(data));
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: raw });

    const loaded = loadPreview(storage, '2026-10-21');
    expect(loaded.kind).toBe('loaded');
    expect(values.get(PREVIEW_STORAGE_KEY)).toBe(raw);
    if (loaded.kind !== 'loaded') return;
    expect(loaded.data.peopleGroups.filter(group => group.memberIds.includes(personId)).map(group => group.id))
      .toEqual(['marriage']);

    const saved = writePreview(storage, loaded.data, raw, { currentDate: '2026-10-21' });
    expect(saved.kind).toBe('saved');
    expect(values.get(PREVIEW_CATEGORY_RECOVERY_KEY)).toBe(raw);
    const persisted = parsePreviewBackup(values.get(PREVIEW_STORAGE_KEY)!, '2026-10-21');
    expect(persisted).toMatchObject({ valid: true, resolvedPersonCategories: 0 });
  });
});

async function openPreviewSettings(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.click(screen.getByRole('button', { name: 'Open settings menu' }));
  await user.click(await screen.findByRole('button', { name: 'App settings' }));
  await user.click(await screen.findByRole('button', { name: /^Preview data tools/ }));
}

describe('preview backup controls', () => {
  it('shows and copies only sanitized immutable recovery failure details', async () => {
    const user = userEvent.setup();
    render(
      <PreviewDataControls
        data={sampleWithHistory()}
        status={{
          kind: 'error',
          message: 'Save blocked.',
          diagnostic: {
            code: 'device-save.immutable-recovery-copy-failed',
            stage: 'device-save',
            occurredAt: '2026-12-06T14:00:00.000Z',
            appBuild: '1.5.6',
            affectedRecords: [],
            affectedRecordErrorCount: 0,
            affectedRecordUniqueCount: 0,
            affectedRecordsTruncated: false,
            operation: 'save',
            sourceSchemaVersion: 44,
            applicationSchemaVersion: PREVIEW_SCHEMA_VERSION,
            rejectedRule: 'immutable-recovery-copy-failed',
            recoveryKeyLookup: 'available-not-created',
            migrationValidation: 'valid',
            concurrentModification: 'not-detected',
            latestDraft: 'failed',
            failurePath: 'schemaVersion',
            recoveryFailure: {
              kind: 'backup-write-exception',
              errorName: 'QuotaExceededError'
            }
          }
        }}
        currentDate="2026-10-21"
        onImport={() => null}
        onReset={() => null}
        onRetrySave={() => {}}
        onReloadExternal={() => null}
        onReplaceExternal={() => null}
      />
    );

    await user.click(screen.getByText('Technical save diagnostic'));
    const diagnosticDetails = screen.getByText('Technical save diagnostic').closest('details')!;
    expect(within(diagnosticDetails).getByText('backup-write-exception')).toBeTruthy();
    await user.click(within(diagnosticDetails).getByRole('button', { name: 'Copy diagnostic report' }));
    const report = within(diagnosticDetails).getByRole('textbox', { name: 'Diagnostic report preview' }) as HTMLTextAreaElement;
    expect(report.value).toContain('"category": "quota"');
    expect(report.value).toContain('"device": "rejected"');
    expect(report.value).not.toMatch(/PRIVATE|https:|account-id|storage key|account identifiers/i);
  });

  it('shows the v45 migration recovery failure and offers the original v45 archive', async () => {
    const user = userEvent.setup();
    const raw = olderSchemaRaw(45);
    const { createObjectURL } = setDownloadMocks();
    render(
      <PreviewDataControls
        data={sampleWithHistory()}
        status={{
          kind: 'error',
          message: 'Save blocked.',
          diagnostic: {
            code: 'device-save.immutable-recovery-key-unavailable',
            stage: 'device-save',
            occurredAt: '2026-12-06T14:00:00.000Z',
            appBuild: '1.5.6',
            affectedRecords: [],
            affectedRecordErrorCount: 0,
            affectedRecordUniqueCount: 0,
            affectedRecordsTruncated: false,
            operation: 'save',
            sourceSchemaVersion: 45,
            applicationSchemaVersion: 46,
            rejectedRule: 'immutable-recovery-key-unavailable',
            recoveryKeyLookup: 'no-supported-key',
            migrationValidation: 'valid',
            concurrentModification: 'not-detected',
            latestDraft: 'failed',
            failurePath: 'schemaVersion'
          }
        }}
        currentDate="2026-10-21"
        onImport={() => null}
        onReset={() => null}
        onRetrySave={() => {}}
        onReloadExternal={() => null}
        onReplaceExternal={() => null}
        v45RecoveryCopy={raw}
      />
    );

    await user.click(screen.getByText('Technical save diagnostic'));
    const diagnostic = screen.getByText('Technical save diagnostic').closest('details')!;
    expect(within(diagnostic).getByText('immutable-recovery-key-unavailable')).toBeTruthy();
    expect(within(diagnostic).getByText('schemaVersion')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Download original v45 recovery backup' }));
    expect(await createObjectURL.mock.calls[0]![0].text()).toBe(raw);
  });

  it('offers the preserved v64 source as a separate exact-byte download', async () => {
    const user = userEvent.setup();
    const raw = recentLegacySourceRaw(64);
    const { createObjectURL } = setDownloadMocks();
    render(
      <PreviewDataControls
        data={sampleWithHistory()}
        status={{ kind: 'saved' }}
        currentDate="2026-12-12"
        onImport={() => null}
        onReset={() => null}
        onRetrySave={() => {}}
        onReloadExternal={() => null}
        onReplaceExternal={() => null}
        v64RecoveryCopy={raw}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Download original v64 recovery backup' }));
    expect(await createObjectURL.mock.calls[0]![0].text()).toBe(raw);
  });

  it('exports the explicit envelope and imports the backup through confirmation', async () => {
    const user = userEvent.setup();
    const data = sampleWithHistory();
    data.archivedRhythmIds = ['sample-pray-together'];
    const onImport = vi.fn(() => null);
    const { createObjectURL } = setDownloadMocks();
    render(
      <PreviewDataControls
        data={data}
        status={{ kind: 'saved' }}
        currentDate="2026-10-21"
        onImport={onImport}
        onReset={() => null}
        onRetrySave={() => {}}
        onReloadExternal={() => null}
        onReplaceExternal={() => null}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Export preview backup' }));
    const exportedBlob = createObjectURL.mock.calls[0]![0];
    const exportedText = await exportedBlob.text();
    const exported = JSON.parse(exportedText) as Record<string, unknown>;
    expect(Object.keys(exported).sort()).toEqual(['data', 'format', 'schemaVersion']);
    expect(exported.format).toBe('tend.synthetic-preview');
    expect(exported.schemaVersion).toBe(PREVIEW_SCHEMA_VERSION);
    expect((exported.data as PreviewData).archivedRhythmIds).toEqual(['sample-pray-together']);
    await user.upload(
      screen.getByLabelText('Import preview backup'),
      new File([exportedText], 'exported.json', { type: 'application/json' })
    );
    const dialog = await screen.findByRole('dialog', { name: 'Replace preview data?' });
    await user.click(within(dialog).getByRole('button', { name: 'Replace with backup' }));
    expect(onImport).toHaveBeenCalledWith(data, exportedText);
  });

  it('imports v2 backups as active and explains the missing archive state before replacement', async () => {
    const user = userEvent.setup();
    const legacyData = sampleWithHistory();
    legacyData.savedRhythms = [{
      id: 'user-rhythm-11111111-1111-4111-8111-111111111111',
      title: 'Earlier saved Rhythm',
      cadence: 'Weekly',
      timeLabel: 'Evening',
      personIds: ['sample-person-morgan'],
      categoryIds: ['marriage']
    }];
    const onImport = vi.fn(() => null);
    render(
      <PreviewDataControls
        data={createSamplePreviewData()}
        status={{ kind: 'saved' }}
        currentDate="2026-10-21"
        onImport={onImport}
        onReset={() => null}
        onRetrySave={() => {}}
        onReloadExternal={() => null}
        onReplaceExternal={() => null}
      />
    );
    const legacyRaw = versionTwoRaw(legacyData);
    await user.upload(
      screen.getByLabelText('Import preview backup'),
      new File([legacyRaw], 'v2-backup.json', { type: 'application/json' })
    );
    const dialog = await screen.findByRole('dialog', { name: 'Replace preview data?' });
    expect(within(dialog).getByText(/predates archive status, so its Rhythms will be restored as active/)).toBeTruthy();
    expect(within(dialog).getByText(/1 active Rhythm lacks a required Foundation link/)).toBeTruthy();
    expect(within(dialog).getByText(/will still import unchanged, with no automatic link assignments/)).toBeTruthy();
    expect(onImport).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Replace with backup' }));
    expect(onImport).toHaveBeenCalledWith({
      ...legacyData,
      savedRhythms: legacyData.savedRhythms.map(rhythm => ({ ...rhythm, timeOfDay: 'evening' })),
      archivedRhythmIds: []
    }, legacyRaw);
  });

  it('imports only after validation and confirmation, and cancellation preserves current state', async () => {
    const user = userEvent.setup();
    const imported = sampleWithHistory();
    imported.goals[0]!.title = '<script>sample</script>';
    const onImport = vi.fn(() => null);
    const { container } = render(
      <PreviewDataControls
        data={createSamplePreviewData()}
        status={{ kind: 'saved' }}
        currentDate="2026-10-21"
        onImport={onImport}
        onReset={() => null}
        onRetrySave={() => {}}
        onReloadExternal={() => null}
        onReplaceExternal={() => null}
      />
    );
    const input = within(container).getByLabelText('Import preview backup') as HTMLInputElement;
    const file = new File([JSON.stringify(createPreviewEnvelope(imported))], 'sample.json', { type: 'application/json' });
    await user.upload(input, file);
    const dialog = await screen.findByRole('dialog', { name: 'Replace preview data?' });
    expect(within(dialog).getByText(/Cancel leaves the current preview unchanged/)).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Download current preview backup' })).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onImport).not.toHaveBeenCalled();
    expect(screen.getByText('Preview data saved in this browser.')).toBeTruthy();
  });

  it('rejects malformed and unsupported backup files without opening replacement confirmation', async () => {
    const user = userEvent.setup();
    const onImport = vi.fn(() => null);
    const { container } = render(
      <PreviewDataControls
        data={createSamplePreviewData()}
        status={{ kind: 'saved' }}
        currentDate="2026-10-21"
        onImport={onImport}
        onReset={() => null}
        onRetrySave={() => {}}
        onReloadExternal={() => null}
        onReplaceExternal={() => null}
      />
    );
    const input = within(container).getByLabelText('Import preview backup') as HTMLInputElement;
    await user.upload(input, new File(['{"broken":'], 'malformed.json', { type: 'application/json' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    const unsupportedRaw = JSON.stringify({
      ...createPreviewEnvelope(createSamplePreviewData()),
      schemaVersion: PREVIEW_SCHEMA_VERSION + 1
    });
    await user.upload(input, new File([unsupportedRaw], 'unsupported.json', { type: 'application/json' }));
    expect(await screen.findByText(/not supported/i)).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onImport).not.toHaveBeenCalled();
  });

  it('offers export before reset and preserves storage when the replacement is cancelled', async () => {
    const user = userEvent.setup();
    const { createObjectURL } = setDownloadMocks();
    const original = JSON.stringify(createPreviewEnvelope(sampleWithHistory()));
    window.localStorage.setItem(PREVIEW_STORAGE_KEY, original);
    render(<App />);
    await screen.findByText('Preview data saved in this browser.');
    await openPreviewSettings(user);
    await user.click(screen.getByRole('button', { name: 'Reset sample data' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reset sample data?' });
    await user.click(within(dialog).getByRole('button', { name: 'Download current preview backup' }));
    expect(createObjectURL).toHaveBeenCalledOnce();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(window.localStorage.getItem(PREVIEW_STORAGE_KEY)).toBe(original);
  });

  it('preserves corrupt storage in an immutable raw recovery copy before explicit reset', async () => {
    const user = userEvent.setup();
    const { createObjectURL } = setDownloadMocks();
    const corruptRaw = '{"bad":';
    window.localStorage.setItem(PREVIEW_STORAGE_KEY, corruptRaw);
    window.localStorage.setItem('tend-state', '{"live":"keep"}');
    render(<App />);

    expect(await screen.findByText(/original value is preserved/)).toBeTruthy();
    expect(window.localStorage.getItem(PREVIEW_STORAGE_KEY)).toBe(corruptRaw);
    await openPreviewSettings(user);
    await user.click(screen.getByRole('button', { name: 'Download raw recovery file' }));
    expect(createObjectURL).toHaveBeenCalledOnce();
    const recoveryBlob = createObjectURL.mock.calls[0]![0] as Blob;
    expect(await recoveryBlob.text()).toBe(corruptRaw);

    await user.click(screen.getByRole('button', { name: 'Reset sample data' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reset sample data?' });
    await user.click(within(dialog).getByRole('button', { name: 'Reset sample data' }));
    expect(await screen.findByText('Preview data saved in this browser.')).toBeTruthy();
    expect(loadPreview(browserPreviewStorage(), '2026-10-21').kind).toBe('loaded');
    expect(window.localStorage.getItem(PREVIEW_RAW_RECOVERY_KEY)).toBe(corruptRaw);
    expect(loadRawRecoveryCopy(browserPreviewStorage())).toEqual({ kind: 'loaded', raw: corruptRaw });
    expect(screen.getByRole('button', { name: 'Download exact raw recovery copy' })).toBeTruthy();
    expect(window.localStorage.getItem('tend-state')).toBe('{"live":"keep"}');
  });

  it('keeps app state on an invalid backup and restores goal corrections and Today completion on remount', async () => {
    const user = userEvent.setup();
    const openFinances = async () => {
      await user.click(within(screen.getByRole('navigation', { name: 'Areas' })).getByRole('button', { name: 'Finances' }));
      await user.click(await screen.findByRole('tab', { name: 'Goals' }));
    };
    render(<App />);
    await screen.findByText('Preview data saved in this browser.');
    expandAllTodayGroups();
    expandAllTodayGroups();
    await user.click(screen.getByRole('button', { name: 'Tend Pray together' }));
    const completionDialog = await screen.findByRole('dialog', { name: 'When did you tend it?' });
    await user.click(within(completionDialog).getByRole('button', { name: 'Save' }));
    const feedback = await screen.findByRole('button', {
      name: 'Dismiss scoring feedback for Pray together'
    });
    await user.click(feedback);
    await waitFor(() => expect(screen.queryByRole('button', {
      name: 'Dismiss scoring feedback for Pray together'
    })).toBeNull());
    await waitFor(() => {
      expect(screen.getByRole('button', {
        name: accessibleName => accessibleName.startsWith('Pray together, Tended ')
      })).toBeTruthy();
    });
    await openFinances();
    const goal = screen.getByRole('article', { name: 'Starter reserve' });
    await user.click(within(goal).getByRole('button', { name: 'View details for Starter reserve' }));
    const details = screen.getByRole('dialog', { name: 'Starter reserve' });
    const detailCard = within(details).getByRole('article', { name: 'Starter reserve' });
    await user.click(within(detailCard).getAllByRole('button', { name: 'Correct' })[0]!);
    const correction = screen.getByRole('dialog', { name: 'Correct balance check-in' });
    const balance = within(correction).getByLabelText('Current balance');
    await user.clear(balance);
    await user.type(balance, '1350.00');
    await user.click(within(correction).getByRole('button', { name: 'Save correction' }));
    const beforeInvalidImport = window.localStorage.getItem(PREVIEW_STORAGE_KEY);
    await user.upload(
      screen.getByLabelText('Import preview backup'),
      new File(['{"format":"bad"}'], 'invalid.json', { type: 'application/json' })
    );
    expect(await screen.findByText(/format or schema version is not supported/)).toBeTruthy();
    expect(window.localStorage.getItem(PREVIEW_STORAGE_KEY)).toBe(beforeInvalidImport);

    cleanup();
    render(<App />);
    expect(await screen.findByText('1 of 3 tended')).toBeTruthy();
    await openFinances();
    const restored = screen.getByRole('article', { name: 'Starter reserve' });
    expect(within(restored).getByText('$1,350.00')).toBeTruthy();
    await user.click(within(restored).getByRole('button', { name: 'View details for Starter reserve' }));
    const restoredDetails = screen.getByRole('dialog', { name: 'Starter reserve' });
    const restoredCard = within(restoredDetails).getByRole('article', { name: 'Starter reserve' });
    expect(within(restoredCard).getByText(/previous value \$1,250\.00/)).toBeTruthy();
    expect(within(restoredCard).getByRole('heading', { name: 'Correction history' })).toBeTruthy();
  });

  it('preserves a backdated Tend state through backup export, import and reload', async () => {
    const user = userEvent.setup();
    const { createObjectURL } = setDownloadMocks();
    render(<App />);
    await screen.findByText('Preview data saved in this browser.');
    expandAllTodayGroups();
    expandAllTodayGroups();

    const card = screen.getByRole('article', { name: 'Take a walk' });
    const pastDate = new Date();
    pastDate.setDate(pastDate.getDate() - 10);
    const effectiveDate = localDateString(pastDate);
    const dateLabel = new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric'
    }).format(new Date(`${effectiveDate}T12:00:00`));

    await user.click(within(card).getByRole('button', { name: 'Tend Take a walk' }));
    const completionDialog = screen.getByRole('dialog', { name: 'When did you tend it?' });
    fireEvent.change(within(completionDialog).getByLabelText('Date'), { target: { value: effectiveDate } });
    await user.click(within(completionDialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(within(card).getByRole('button', { name: 'Tend Take a walk' })).toBeTruthy();
      expect(within(card).getByText(dateLabel)).toBeTruthy();
    });

    await openPreviewSettings(user);
    await user.click(screen.getByRole('button', { name: 'Export preview backup' }));
    const exportedText = await (createObjectURL.mock.calls[0]![0] as Blob).text();
    await user.upload(
      screen.getByLabelText('Import preview backup'),
      new File([exportedText], 'backdated.json', { type: 'application/json' })
    );
    const importDialog = await screen.findByRole('dialog', { name: 'Replace preview data?' });
    await user.click(within(importDialog).getByRole('button', { name: 'Replace with backup' }));
    await user.click(screen.getByRole('button', { name: 'Today' }));
    expandAllTodayGroups();
    const restoredCard = screen.getByRole('article', { name: 'Take a walk' });
    await waitFor(() => {
      expect(within(restoredCard).getByRole('button', { name: 'Tend Take a walk' })).toBeTruthy();
      expect(within(restoredCard).getByText(dateLabel)).toBeTruthy();
    });

    cleanup();
    render(<App />);
    await screen.findByText('Preview data saved in this browser.');
    expandAllTodayGroups();
    expandAllTodayGroups();
    const reloadedCard = await screen.findByRole('article', { name: 'Take a walk' });
    expect(within(reloadedCard).getByRole('button', { name: 'Tend Take a walk' })).toBeTruthy();
    expect(within(reloadedCard).getByText(dateLabel)).toBeTruthy();
  });

  it('creates, shares, edits from a linked profile, and reloads one stored person note in App', async () => {
    const user = userEvent.setup();
    window.localStorage.clear();
    window.localStorage.setItem(
      PREVIEW_STORAGE_KEY,
      JSON.stringify(createPreviewEnvelope(createSamplePreviewData()))
    );
    const openPerson = async (name: string) => {
      await user.click(within(screen.getByRole('navigation', { name: 'Tools and navigation' }))
        .getByRole('button', { name: 'People' }));
      await user.click(screen.getByRole('button', { name: `Open profile for ${name}` }));
    };

    render(<App />);
    await screen.findByText('Preview data saved in this browser.');
    await openPerson('Avery Brooks');
    await user.click(screen.getByRole('button', { name: 'Notes (0)' }));
    await user.click(screen.getByRole('button', { name: /Add note/ }));
    const editor = screen.getByRole('dialog', { name: 'Add note for Avery Brooks' });
    await user.type(within(editor).getByRole('textbox', { name: 'Note' }), 'App integration first line{Enter}second line');
    await user.click(within(editor).getByRole('button', { name: 'Choose people, Avery Brooks' }));
    const picker = screen.getByRole('dialog', { name: 'Share note' });
    await user.click(within(picker).getByRole('button', { name: 'Morgan Reed' }));
    await user.click(within(picker).getByRole('button', { name: 'Done' }));
    await user.click(within(editor).getByRole('button', { name: 'Save note' }));

    await waitFor(() => {
      const saved = JSON.parse(window.localStorage.getItem(PREVIEW_STORAGE_KEY) ?? '{}') as {
        data?: { personNotes?: Array<Record<string, unknown>> };
      };
      expect(saved.data?.personNotes).toHaveLength(1);
      expect(saved.data?.personNotes?.[0]).toMatchObject({
        personId: 'sample-person-avery',
        sharedWith: ['sample-person-morgan'],
        content: 'App integration first line\nsecond line'
      });
    });

    await user.click(screen.getByRole('button', { name: 'Back to People' }));
    await openPerson('Morgan Reed');
    await user.click(screen.getByRole('button', { name: 'Notes (1)' }));
    await user.click(screen.getByRole('button', { name: /Open note updated/ }));
    const noteDetail = screen.getByRole('dialog', { name: 'Note' });
    expect(within(noteDetail).getByText(/Primary person: Avery Brooks/)).toBeTruthy();
    await user.click(within(noteDetail).getByRole('button', { name: 'Edit note' }));
    const edit = screen.getByRole('dialog', { name: 'Edit note' });
    await user.clear(within(edit).getByRole('textbox', { name: 'Note' }));
    await user.type(within(edit).getByRole('textbox', { name: 'Note' }), 'Edited from the shared profile');
    await user.click(within(edit).getByRole('button', { name: 'Save changes' }));
    await waitFor(() => {
      const saved = JSON.parse(window.localStorage.getItem(PREVIEW_STORAGE_KEY) ?? '{}') as {
        data?: { personNotes?: Array<Record<string, unknown>> };
      };
      expect(saved.data?.personNotes).toHaveLength(1);
      expect(saved.data?.personNotes?.[0]).toMatchObject({
        personId: 'sample-person-avery',
        sharedWith: ['sample-person-morgan'],
        content: 'Edited from the shared profile'
      });
    });

    const savedEnvelope = JSON.parse(window.localStorage.getItem(PREVIEW_STORAGE_KEY) ?? '{}') as {
      schemaVersion?: number;
      data?: { personNotes?: Array<Record<string, unknown>> };
    };
    expect(savedEnvelope.schemaVersion).toBe(PREVIEW_SCHEMA_VERSION);
    expect(savedEnvelope.data?.personNotes).toHaveLength(1);
    const savedAfterEdit = loadPreview(window.localStorage, new Date().toISOString().slice(0, 10));
    expect(savedAfterEdit.kind).toBe('loaded');
    if (savedAfterEdit.kind === 'loaded') {
      expect(savedAfterEdit.data.personNotes).toMatchObject([{
        personId: 'sample-person-avery',
        sharedWith: ['sample-person-morgan'],
        content: 'Edited from the shared profile'
      }]);
    }

    cleanup();
    render(<App />);
    await screen.findByText('Preview data saved in this browser.');
    const reloaded = loadPreview(window.localStorage, new Date().toISOString().slice(0, 10));
    expect(reloaded.kind).toBe('loaded');
    if (reloaded.kind === 'loaded') {
      expect(reloaded.data.personNotes).toMatchObject([{
        personId: 'sample-person-avery',
        sharedWith: ['sample-person-morgan'],
        content: 'Edited from the shared profile'
      }]);
    }
    await openPerson('Avery Brooks');
    await user.click(screen.getByRole('button', { name: 'Notes (1)' }));
    expect(screen.getByRole('heading', { name: 'Notes' })).toBeTruthy();
    expect(screen.getByText('Edited from the shared profile')).toBeTruthy();
  });

  it('migrates schema 33 to default Time blocks without changing Rhythm block assignments', () => {
    const data = createSamplePreviewData();
    const rhythmId = 'user-rhythm-11111111-1111-4111-8111-111111111111';
    data.savedRhythms = [{
      id: rhythmId,
      title: 'Morning reflection',
      cadence: 'Daily',
      timeLabel: 'Early morning',
      timeOfDay: 'early-morning',
      personIds: [],
      categoryIds: ['faith'],
      schedule: { frequency: 'daily' }
    }];
    const current = createPreviewEnvelope(data);
    const { timeBlocks: _timeBlocks, ...v33Data } = current.data;
    const raw = JSON.stringify(withPreSparkSchema(current, 33, v33Data));
    const { storage, values } = storageFixture({ [PREVIEW_STORAGE_KEY]: raw });

    const migrated = loadPreview(storage, '2026-10-21');
    expect(migrated.kind).toBe('loaded');
    expect(values.get(PREVIEW_STORAGE_KEY)).toBe(raw);
    if (migrated.kind !== 'loaded') return;
    expect(migrated.data.timeBlocks).toEqual(createDefaultTimeBlockSettings());
    expect(migrated.data.savedRhythms).toMatchObject([{
      id: rhythmId,
      timeOfDay: 'early-morning',
      timeLabel: 'Early morning'
    }]);
  });

  it('persists shared Prayer requests without changing Rhythm records and separates unlink from owner deletion', async () => {
    const user = userEvent.setup();
    window.localStorage.clear();
    const initialData = createSamplePreviewData();
    window.localStorage.setItem(PREVIEW_STORAGE_KEY, JSON.stringify(createPreviewEnvelope(initialData)));
    const openPerson = async (name: string) => {
      await user.click(within(screen.getByRole('navigation', { name: 'Tools and navigation' }))
        .getByRole('button', { name: 'People' }));
      await user.click(screen.getByRole('button', { name: `Open profile for ${name}` }));
      await user.click(screen.getByRole('tab', { name: 'Prayer' }));
    };
    const openActions = async (title: string) => {
      await user.click(screen.getByRole('button', { name: `Actions for ${title}` }));
      return screen.getByRole('menu', { name: `Actions for ${title}` });
    };
    const openRequestEditor = async (title: string) => {
      const card = screen.getByRole('article', { name: title });
      await user.click(within(card).getByRole('button', {
        name: `View prayer history for ${title}`
      }));
      const history = screen.getByRole('dialog', { name: 'Prayer history' });
      await user.click(within(history).getByRole('button', {
        name: `Edit prayer request ${title}`
      }));
      return screen.getByRole('dialog', { name: 'Prayer request details' });
    };

    render(<App />);
    await screen.findByText('Preview data saved in this browser.');
    await openPerson('Avery Brooks');
    await user.click(screen.getByRole('button', { name: 'Add request' }));
    const editor = screen.getByRole('dialog', { name: 'Add prayer request' });
    await user.type(within(editor).getByRole('textbox', { name: 'Title' }), 'Pray about school');
    await user.click(within(editor).getByRole('button', { name: 'Choose people' }));
    const picker = screen.getByRole('dialog', { name: 'Choose people to share this request with' });
    await user.click(within(picker).getByRole('button', { name: 'Morgan Reed' }));
    await user.click(within(picker).getByRole('button', { name: 'Done' }));
    await user.click(within(editor).getByRole('button', { name: 'Save request' }));
    let saved = JSON.parse(window.localStorage.getItem(PREVIEW_STORAGE_KEY) ?? '{}') as {
      data?: {
        prayerRequests?: Array<Record<string, unknown> & { prayerLogs: unknown[] }>;
        completedRhythmIds?: string[];
        datedRhythmCompletions?: unknown[];
        activeRhythmCompletions?: unknown[];
      };
    };
    expect(saved.data?.prayerRequests).toHaveLength(1);
    expect(saved.data?.prayerRequests?.[0]).toMatchObject({
      personId: 'sample-person-avery',
      sharedWith: ['sample-person-morgan'],
      status: 'active',
      prayerLogs: []
    });

    const rhythmState = {
      completed: saved.data?.completedRhythmIds,
      dated: saved.data?.datedRhythmCompletions,
      active: saved.data?.activeRhythmCompletions
    };
    let actions = await openActions('Pray about school');
    await user.click(within(actions).getByRole('menuitem', { name: 'Pray' }));
    actions = await openActions('Pray about school');
    await user.click(within(actions).getByRole('menuitem', { name: 'Mark answered' }));
    saved = JSON.parse(window.localStorage.getItem(PREVIEW_STORAGE_KEY) ?? '{}');
    expect(saved.data?.prayerRequests?.[0]?.status).toBe('answered');
    expect(saved.data?.prayerRequests?.[0]?.prayerLogs).toHaveLength(1);
    expect({
      completed: saved.data?.completedRhythmIds,
      dated: saved.data?.datedRhythmCompletions,
      active: saved.data?.activeRhythmCompletions
    }).toEqual(rhythmState);
    actions = await openActions('Pray about school');
    await user.click(within(actions).getByRole('menuitem', { name: 'Reopen' }));

    await user.click(screen.getByRole('button', { name: 'Back to People' }));
    await openPerson('Morgan Reed');
    expect(screen.getByRole('tabpanel', { name: 'Prayer' })).toBeTruthy();
    expect(screen.getByRole('listitem')).toBeTruthy();
    const details = await openRequestEditor('Pray about school');
    await user.click(within(details).getByRole('button', {
      name: 'Remove Pray about school from this profile'
    }));
    const unlink = screen.getByRole('dialog', { name: 'Remove this request from this profile?' });
    await user.click(within(unlink).getByRole('button', { name: 'Remove from profile' }));
    saved = JSON.parse(window.localStorage.getItem(PREVIEW_STORAGE_KEY) ?? '{}');
    expect(saved.data?.prayerRequests).toHaveLength(1);
    expect(saved.data?.prayerRequests?.[0]).toMatchObject({
      personId: 'sample-person-avery',
      sharedWith: [],
      prayerLogs: [{ id: expect.any(String), prayedAt: expect.any(String) }]
    });

    await user.click(screen.getByRole('button', { name: 'Back to People' }));
    await openPerson('Avery Brooks');
    const ownerDetails = await openRequestEditor('Pray about school');
    await user.click(within(ownerDetails).getByRole('button', { name: 'Delete Pray about school' }));
    const deletion = screen.getByRole('dialog', { name: 'Delete this request?' });
    await user.click(within(deletion).getByRole('button', { name: 'Delete request' }));
    saved = JSON.parse(window.localStorage.getItem(PREVIEW_STORAGE_KEY) ?? '{}');
    expect(saved.data?.prayerRequests).toEqual([]);
    expect({
      completed: saved.data?.completedRhythmIds,
      dated: saved.data?.datedRhythmCompletions,
      active: saved.data?.activeRhythmCompletions
    }).toEqual(rhythmState);
  });

  it('renders imported strings as text and persists the confirmed preview replacement', async () => {
    const user = userEvent.setup();
    const imported = sampleWithHistory();
    imported.goals[0]!.title = '<script>synthetic</script>';
    render(<App />);
    await screen.findByText('Preview data saved in this browser.');
    await openPreviewSettings(user);
    await user.upload(
      screen.getByLabelText('Import preview backup'),
      new File([JSON.stringify(createPreviewEnvelope(imported))], 'safe-data.json', { type: 'application/json' })
    );
    const dialog = await screen.findByRole('dialog', { name: 'Replace preview data?' });
    await user.click(within(dialog).getByRole('button', { name: 'Replace with backup' }));
    await user.click(within(screen.getByRole('navigation', { name: 'Areas' })).getByRole('button', { name: 'Finances' }));
    await user.click(await screen.findByRole('tab', { name: 'Goals' }));
    const importedGoal = screen.getByRole('article', { name: '<script>synthetic</script>' });
    expect(importedGoal.textContent).toContain('<script>synthetic</script>');
    expect(importedGoal.querySelector('script')).toBeNull();
    const saved = JSON.parse(window.localStorage.getItem(PREVIEW_STORAGE_KEY)!) as {
      data: { goals: Array<{ title: string }> };
    };
    expect(saved.data.goals[0]!.title).toBe('<script>synthetic</script>');
  });

  it('requires an explicit decision for another tab and supports reload or replacement', async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText('Preview data saved in this browser.');
    const oldValue = window.localStorage.getItem(PREVIEW_STORAGE_KEY);
    const external = createSamplePreviewData();
    external.goals[0]!.title = 'Another tab reserve';
    const newValue = JSON.stringify(createPreviewEnvelope(external));
    window.localStorage.setItem(PREVIEW_STORAGE_KEY, newValue);
    const storageEvent = new Event('storage');
    Object.defineProperties(storageEvent, {
      key: { value: PREVIEW_STORAGE_KEY },
      oldValue: { value: oldValue },
      newValue: { value: newValue }
    });
    window.dispatchEvent(storageEvent);
    await openPreviewSettings(user);
    expect(await screen.findByText(/changed in another tab/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Reload other tab’s preview' }));
    await user.click(within(screen.getByRole('navigation', { name: 'Areas' })).getByRole('button', { name: 'Finances' }));
    await user.click(await screen.findByRole('tab', { name: 'Goals' }));
    expect(await screen.findByRole('article', { name: 'Another tab reserve' })).toBeTruthy();
    expect(window.localStorage.getItem(PREVIEW_STORAGE_KEY)).toBe(newValue);

    const laterExternal = createSamplePreviewData();
    laterExternal.goals[0]!.title = 'Third tab reserve';
    const laterValue = JSON.stringify(createPreviewEnvelope(laterExternal));
    window.localStorage.setItem(PREVIEW_STORAGE_KEY, laterValue);
    const laterEvent = new Event('storage');
    Object.defineProperties(laterEvent, {
      key: { value: PREVIEW_STORAGE_KEY },
      oldValue: { value: newValue },
      newValue: { value: laterValue }
    });
    window.dispatchEvent(laterEvent);
    await openPreviewSettings(user);
    await screen.findByText(/changed in another tab/);
    await user.click(screen.getByRole('button', { name: 'Replace other tab’s data' }));
    const replaceDialog = await screen.findByRole('dialog', { name: 'Replace the other tab?' });
    expect(within(replaceDialog).getByRole('button', { name: 'Download current preview backup' })).toBeTruthy();
    await user.click(within(replaceDialog).getByRole('button', { name: 'Replace other tab' }));
    expect(JSON.parse(window.localStorage.getItem(PREVIEW_STORAGE_KEY)!).data.goals[0].title)
      .toBe('Another tab reserve');
  });

  it('does not write default data when reloading after another tab removes the preview', async () => {
    const user = userEvent.setup();
    const initialData = createSamplePreviewData();
    initialData.goals[0]!.title = 'Existing protected draft';
    const initialRaw = JSON.stringify(createPreviewEnvelope(initialData));
    window.localStorage.setItem(PREVIEW_STORAGE_KEY, initialRaw);
    render(<App />);
    await screen.findByText('Preview data saved in this browser.');

    window.localStorage.removeItem(PREVIEW_STORAGE_KEY);
    const removalEvent = new Event('storage');
    Object.defineProperties(removalEvent, {
      key: { value: PREVIEW_STORAGE_KEY },
      oldValue: { value: initialRaw },
      newValue: { value: null }
    });
    window.dispatchEvent(removalEvent);
    await openPreviewSettings(user);
    await user.click(screen.getByRole('button', { name: 'Reload other tab’s preview' }));

    expect(await screen.findByText(/removed in another tab/)).toBeTruthy();
    expect(window.localStorage.getItem(PREVIEW_STORAGE_KEY)).toBeNull();
  });

  it('reports blocked storage and quota errors without claiming that data was saved', async () => {
    const user = userEvent.setup();
    vi.spyOn(MemoryStorage.prototype, 'getItem').mockImplementation(() => { throw new Error('Storage access denied'); });
    render(<App />);
    const alerts = await screen.findAllByRole('alert');
    expect(alerts.some(alert => alert.textContent?.includes('Storage access denied'))).toBe(true);
    await openPreviewSettings(user);
    expect(screen.getByText(/Browser storage is unavailable/)).toBeTruthy();
    expect(screen.queryByText('Preview data saved in this browser.')).toBeNull();
    cleanup();
    vi.restoreAllMocks();

    vi.spyOn(MemoryStorage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });
    render(<App />);
    expect(await screen.findByRole('alert')).toBeTruthy();
    const beforeUnload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(beforeUnload);
    expect(beforeUnload.defaultPrevented).toBe(true);
    await openPreviewSettings(user);
    expect(screen.getByText(/Preview data was not saved on this device/)).toBeTruthy();
    await user.click(screen.getByText('Technical save diagnostic'));
    await user.click(screen.getByRole('button', { name: 'Copy diagnostic report' }));
    const report = screen.getByRole('textbox', { name: 'Diagnostic report preview' }) as HTMLTextAreaElement;
    expect(report.value).toContain('"category": "quota"');
    expect(report.value).not.toContain('Quota exceeded');
    expect(screen.queryByText('Preview data saved in this browser.')).toBeNull();
    vi.restoreAllMocks();
    await user.click(screen.getByRole('button', { name: 'Retry saving' }));
    expect(await screen.findByText('Preview data saved in this browser.')).toBeTruthy();
    expect(loadPreview(window.localStorage, new Date().toISOString().slice(0, 10)).kind).toBe('loaded');
  });

  it('imports locally from Settings without uploading the import before explicit reconciliation', async () => {
    const user = userEvent.setup();
    const { createObjectURL } = setDownloadMocks();
    const identity = createAuthenticatedPreviewIdentity('11111111-1111-4111-8111-111111111111', 1);
    if (identity.kind !== 'authenticated') throw new Error('Test identity was not authenticated.');
    const storage = browserPreviewStorage(identity);
    const previous = createSamplePreviewData();
    const previousRaw = JSON.stringify(withPreSparkSchema(createPreviewEnvelope(previous), 39));
    storage.setItem(PREVIEW_STORAGE_KEY, previousRaw);
    const imported = createSamplePreviewData();
    imported.goals[0]!.title = 'Synthetic imported goal';
    const sourceRaw = JSON.stringify(createPreviewEnvelope(imported), null, 2);
    const readAccountBackup = vi.fn(async () => null);
    const saveAccountBackup = vi.fn(async () => 1);
    const accountBackupApi: PreviewAccountBackupApi = {
      read: readAccountBackup,
      save: saveAccountBackup
    };

    const app = testingRender(
      <App identity={identity} accountBackupApi={accountBackupApi} />
    );
    await waitFor(() => expect(saveAccountBackup).toHaveBeenCalledTimes(1));
    const accountSaveCountBeforeImport = saveAccountBackup.mock.calls.length;
    await user.click(screen.getByRole('button', { name: 'Open settings menu' }));
    await user.click(await screen.findByRole('button', { name: 'Backup & recovery' }));
    expect(await screen.findByRole('heading', { name: 'Backup & recovery' })).toBeTruthy();
    const importInput = screen.getByLabelText('Import backup');
    const readsBeforeImport = readAccountBackup.mock.calls.length;
    await user.upload(importInput, new File([sourceRaw], 'synthetic-preview.json', { type: 'application/json' }));
    const dialog = await screen.findByRole('dialog', { name: 'Replace data on this device?' });
    expect(within(dialog).getByText(/Your account copy is not overwritten unless you confirm a separate account upload/)).toBeTruthy();
    const rawBeforeImport = storage.getItem(PREVIEW_STORAGE_KEY);
    expect(rawBeforeImport).not.toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Replace with backup' }));

    expect(await screen.findByText('Backup imported on this device.')).toBeTruthy();
    expect(loadPreview(browserPreviewStorage(identity), '2026-10-21')).toMatchObject({
      kind: 'loaded',
      data: imported
    });
    expect(loadPreviewImportRecovery(storage)).toMatchObject({
      kind: 'loaded',
      latestRaw: previousRaw,
      latestSourceRaw: sourceRaw
    });
    expect(await createObjectURL.mock.calls[0]![0].text()).toBe(rawBeforeImport);
    expect(storage.getItem(PREVIEW_V39_RECOVERY_KEY)).toBe(previousRaw);
    await waitFor(() => expect(readAccountBackup.mock.calls.length).toBeGreaterThan(readsBeforeImport));
    expect(saveAccountBackup).toHaveBeenCalledTimes(accountSaveCountBeforeImport);

    const readsBeforeRemount = readAccountBackup.mock.calls.length;
    app.unmount();
    testingRender(<App identity={identity} accountBackupApi={accountBackupApi} />);
    await waitFor(() => expect(readAccountBackup.mock.calls.length).toBeGreaterThan(readsBeforeRemount));
    expect(loadPreview(browserPreviewStorage(identity), '2026-10-21')).toMatchObject({
      kind: 'loaded',
      data: imported
    });
    expect(saveAccountBackup).toHaveBeenCalledTimes(accountSaveCountBeforeImport);
  });
});
