import { describe, expect, it, vi } from 'vitest';
import { planningPlanKey } from '../src/domain/planning.ts';
import { parsePreviewBackup, PREVIEW_SCHEMA_VERSION } from '../src/domain/preview-state.ts';
import { isRhythmSnoozedAt } from '../src/domain/rhythm-snooze.ts';
import { DEVELOPMENT_PREVIEW_IDENTITY } from '../src/domain/preview-identity.ts';
import {
  createAutomaticAccountBackupApi,
  createValidatedPreviewAccountDocument,
  PreviewAccountBackupError,
  validatePreviewAccountBackup
} from '../src/storage/preview-account-backup.ts';
import {
  PREVIEW_STORAGE_KEY,
  preserveProposedV4SourceRecovery,
  proposedV4RecoveryKeyForRaw
} from '../src/storage/preview-v4-recovery.ts';
import { createPreviewBrowserStorage } from '../src/storage/preview-storage.ts';
import {
  compatibilityFixtureActiveAt,
  compatibilityFixtureRhythmId,
  compatibilityFixtureSparkId,
  createBackupCompatibilityEnvelope,
  SUPPORTED_AUTOMATIC_BACKUP_SCHEMAS
} from './backup-compatibility-fixture.ts';

const currentDate = '2026-12-12';

describe('production automatic-backup schema compatibility', () => {
  it('requires explicit backup-service coverage for the application schema', () => {
    expect(SUPPORTED_AUTOMATIC_BACKUP_SCHEMAS.at(-1)).toBe(PREVIEW_SCHEMA_VERSION);
  });

  it('validates v65-v68 backups and upgrades older supported data with safe defaults', () => {
    for (const version of SUPPORTED_AUTOMATIC_BACKUP_SCHEMAS) {
      const validated = validatePreviewAccountBackup({
        document: createBackupCompatibilityEnvelope(version),
        schemaVersion: version,
        revision: 1,
        updatedAt: '2026-12-12T12:00:00.000Z'
      }, currentDate);

      expect(validated.sourceSchemaVersion).toBe(version);
      expect(validated.envelope.schemaVersion).toBe(68);
      if (version < 67) {
        expect(validated.data.savedRhythms[0]?.snoozePeriods).toBeUndefined();
      } else {
        expect(validated.data.savedRhythms[0]?.snoozePeriods).toHaveLength(2);
      }
      if (version < 68) {
        expect(validated.data.planningSettings).toEqual([]);
        expect(validated.data.planningPlans).toEqual([]);
      }
    }
  });

  it('preserves frozen scores, future activation, recurrence plans, and linked Sparks through export/import', () => {
    const source = createBackupCompatibilityEnvelope(68);
    const validated = validatePreviewAccountBackup({
      document: source,
      schemaVersion: 68,
      revision: 7,
      updatedAt: '2026-12-12T12:00:00.000Z'
    }, currentDate);
    const rhythm = validated.data.savedRhythms.find(item => item.id === compatibilityFixtureRhythmId());
    expect(rhythm?.snoozePeriods?.[0]?.scoreSnapshot?.score.healthScore).toBe(77.5);
    expect(rhythm?.snoozePeriods?.[0]?.startsAt).toBe(compatibilityFixtureActiveAt());
    expect(isRhythmSnoozedAt(rhythm?.snoozePeriods, new Date('2026-12-13T12:00:00.000Z'))).toBe(true);
    expect(isRhythmSnoozedAt(rhythm?.snoozePeriods, new Date('2026-12-14T00:00:00.000Z'))).toBe(false);
    expect(isRhythmSnoozedAt(rhythm?.snoozePeriods, new Date('2026-12-14T23:59:59.999Z'))).toBe(false);
    expect(isRhythmSnoozedAt(rhythm?.snoozePeriods, new Date('2026-12-15T00:00:00.000Z'))).toBe(true);
    expect(isRhythmSnoozedAt(rhythm?.snoozePeriods, new Date('2026-12-17T00:00:00.000Z'))).toBe(false);

    const firstOccurrence = planningPlanKey('rhythm', compatibilityFixtureRhythmId(), '2026-12-20');
    const secondOccurrence = planningPlanKey('rhythm', compatibilityFixtureRhythmId(), '2027-01-03');
    expect(validated.data.planningPlans.find(plan => plan.id === firstOccurrence)).toMatchObject({
      linkedSparkId: compatibilityFixtureSparkId(),
      occurrenceDate: '2026-12-20'
    });
    expect(validated.data.planningPlans.find(plan => plan.id === secondOccurrence)).toMatchObject({
      occurrenceDate: '2027-01-03'
    });

    const exported = createValidatedPreviewAccountDocument(validated.data, currentDate);
    const imported = parsePreviewBackup(JSON.stringify(exported), currentDate);
    expect(imported.valid).toBe(true);
    if (!imported.valid) return;
    expect(imported.envelope.data.savedRhythms[0]?.snoozePeriods).toEqual(rhythm?.snoozePeriods);
    expect(imported.envelope.data.planningSettings).toEqual(validated.data.planningSettings);
    expect(imported.envelope.data.planningPlans).toEqual(validated.data.planningPlans);
  });

  it('rejects malformed and future backup envelopes without modifying local data', () => {
    const future = createBackupCompatibilityEnvelope(68);
    future.schemaVersion = 69;
    expect(() => validatePreviewAccountBackup({
      document: future,
      schemaVersion: 69,
      revision: 1,
      updatedAt: null
    }, currentDate)).toThrow(/schema is not supported/i);

    const malformed = createBackupCompatibilityEnvelope(68);
    malformed.unexpectedEnvelopeField = true;
    expect(() => validatePreviewAccountBackup({
      document: malformed,
      schemaVersion: 68,
      revision: 1,
      updatedAt: null
    }, currentDate)).toThrow(/could not be validated/i);
  });

  it('shows a safe actionable message for server-side compatibility errors', async () => {
    const api = createAutomaticAccountBackupApi({
      rpc: vi.fn(async () => ({
        data: null,
        error: {
          code: '0A000',
          message: 'TEND_COMPATIBILITY: private server detail must not be shown'
        }
      }))
    });

    let caught: unknown;
    try {
      await api.preview('00000000-0000-4000-8000-000000000001');
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(PreviewAccountBackupError);
    if (!(caught instanceof PreviewAccountBackupError)) return;
    expect(caught.kind).toBe('unsupported');
    expect(caught.message).toContain('Update Tend before continuing; no account data was changed.');
    expect(caught.message).not.toContain('private server detail');
  });

  it('preserves exact v68 source bytes under a distinct immutable recovery key', () => {
    const raw = ` \n${JSON.stringify(createBackupCompatibilityEnvelope(68))}\n`;
    const key = proposedV4RecoveryKeyForRaw(raw);
    expect(key).toBe('tend2:synthetic-preview:v68-recovery');
    const values = new Map<string, string>([[PREVIEW_STORAGE_KEY, raw]]);
    const storage = {
      getItem: (name: string) => values.get(name) ?? null,
      setItem: (name: string, value: string) => { values.set(name, value); }
    };

    expect(preserveProposedV4SourceRecovery(storage, raw)).toEqual({ kind: 'preserved', key, raw });
    expect(values.get(key!)).toBe(raw);
    expect(values.get(PREVIEW_STORAGE_KEY)).toBe(raw);
    values.set(key!, 'an existing immutable copy');
    expect(preserveProposedV4SourceRecovery(storage, raw)).toMatchObject({
      kind: 'conflict',
      key,
      existingRaw: 'an existing immutable copy'
    });
    expect(values.get(PREVIEW_STORAGE_KEY)).toBe(raw);
  });

  it('does not pin current v68 data as a migration recovery copy', () => {
    const raw = JSON.stringify(createBackupCompatibilityEnvelope(68));
    const storage = {
      getItem: (key: string) => key === PREVIEW_STORAGE_KEY ? raw : null,
      setItem: () => undefined
    };
    const scoped = createPreviewBrowserStorage(storage, DEVELOPMENT_PREVIEW_IDENTITY, null);

    expect(scoped.prepareImmutableRecoveryCopy?.(raw)).toEqual({ kind: 'not-needed' });
  });
});
