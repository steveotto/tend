import { IndexedDbPreviewImmutableRecoveryArchive } from '../src/storage/preview-recovery-indexeddb.ts';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PreviewAccountSync } from '../src/components/PreviewAccountSync.tsx';
import { PreviewBackupImportControl } from '../src/components/PreviewBackupImportControl.tsx';
import type { PreviewPersistenceStatus } from '../src/components/PreviewDataControls.tsx';
import { createAuthenticatedPreviewIdentity } from '../src/domain/preview-identity.ts';
import { deletePlanningPlanCommand, planningPlanKey, savePlanningPlanCommand } from '../src/domain/planning.ts';
import {
  createEmptyPreviewData,
  createPreviewEnvelope,
  createSamplePreviewData,
  isPreviewDataPristine,
  parsePreviewBackup,
  PREVIEW_SCHEMA_VERSION
} from '../src/domain/preview-state.ts';
import type { PreviewData } from '../src/domain/preview-state.ts';
import { prepareDatedRhythmCompletion } from '../src/domain/rhythm-completion.ts';
import {
  createStrengthGuidedSession,
  saveStrengthWorkoutLog,
  startStrengthWarmupTimer
} from '../src/domain/strength.ts';
import { rhythmTimeValueFromLabel } from '../src/domain/rhythm-schedule.ts';
import { selectStrengthCategoryScore } from '../src/domain/category-scoring.ts';
import { selectRhythmScore } from '../src/domain/rhythm-scoring.ts';
import { todayRhythms } from '../src/domain/preview-data.ts';
import { peopleWithSavedPhotos } from '../src/domain/person-details.ts';
import type {
  AutomaticAccountBackupApi,
  AutomaticAccountBackupList,
  PreviewAccountBackupApi,
  PreviewAccountBackupRecord,
  PreviewAccountBackupSupabaseClient
} from '../src/storage/preview-account-backup.ts';
import {
  createPreviewAccountBackupApi,
  PreviewAccountBackupError,
  validatePreviewAccountBackup
} from '../src/storage/preview-account-backup.ts';
import {
  createCanonicalAccountApi,
  mergePrayerRequestsIntoClassicState
} from '../src/storage/canonical-account.ts';
import type { CanonicalAccountSupabaseClient } from '../src/storage/canonical-account.ts';
import {
  browserPreviewStorage,
  PREVIEW_CLOUD_RESTORE_RECOVERY_KEY,
  PREVIEW_IMPORT_RECOVERY_KEY,
  PREVIEW_ACCOUNT_STORAGE_PREFIX,
  PREVIEW_STRENGTH_REPAIR_RECOVERY_KEY,
  PREVIEW_STORAGE_KEY,
  loadPreviewImportSyncGuard,
  writePreview
} from '../src/storage/preview-storage.ts';
import type {
  PreviewStorage,
  PreviewStorageDiagnostic
} from '../src/storage/preview-storage.ts';
import {
  compatibilityFixtureRhythmId,
  compatibilityFixtureSparkId,
  createBackupCompatibilityEnvelope
} from './backup-compatibility-fixture.ts';
import {
  brokenLowerBodyWorkoutData,
  repairedAccountWithHistory
} from './fixtures/account-restore.ts';

const currentDate = '2026-11-06';
const accountId = 'a0000000-0000-4000-8000-000000000001';
let restoreWindowLocalStorage: (() => void) | null = null;

beforeEach(() => {
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
});

afterEach(() => {
  cleanup();
  restoreWindowLocalStorage?.();
  restoreWindowLocalStorage = null;
  vi.restoreAllMocks();
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
});

function installSyntheticWindowStorage(noOpWriteKey?: string) {
  const values = new Map<string, string>();
  let noOpWriteCount = 0;
  const storage: Storage = {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: key => values.get(key) ?? null,
    key: index => [...values.keys()][index] ?? null,
    removeItem: key => { values.delete(key); },
    setItem: (key, value) => {
      if (noOpWriteKey !== undefined && key === noOpWriteKey) {
        noOpWriteCount += 1;
        return;
      }
      values.set(key, String(value));
    }
  };
  const previousDescriptor = Object.getOwnPropertyDescriptor(window, 'localStorage');
  Object.defineProperty(window, 'localStorage', { configurable: true, value: storage });
  restoreWindowLocalStorage = () => {
    if (previousDescriptor) Object.defineProperty(window, 'localStorage', previousDescriptor);
    else Reflect.deleteProperty(window, 'localStorage');
  };
  return { values, noOpWriteCount: () => noOpWriteCount };
}

function makeStorage(initialData?: PreviewData) {
  const values = new Map<string, string>();
  if (initialData) values.set(PREVIEW_STORAGE_KEY, JSON.stringify(createPreviewEnvelope(initialData)));
  const storage: PreviewStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value)
  };
  return { storage, values };
}

function strengthCategoryHealth(data: PreviewData): number | null {
  const saved = data.savedRhythms.find(
    rhythm => rhythm.id === 'user-rhythm-00000000-0000-4000-8000-000000000001'
  );
  if (!saved) throw new Error('Synthetic scoring Rhythm was not restored.');
  const completions = data.datedRhythmCompletions.filter(
    completion => completion.rhythmId === saved.id
  );
  const rhythm = {
    ...todayRhythms[0]!,
    ...saved,
    categoryIds: ['health'] as const,
    primaryFoundationId: 'health-strength',
    secondaryFoundationIds: [],
    healthLogCapability: 'workout' as const,
    completionHistory: completions
  };
  const score = selectRhythmScore({
    rhythmId: saved.id,
    cadence: saved.cadence,
    ...(saved.schedule === undefined ? {} : { schedule: saved.schedule }),
    ...(saved.scoring === undefined ? {} : { scoring: saved.scoring }),
    ...(saved.createdLocalDate === undefined ? {} : { createdLocalDate: saved.createdLocalDate }),
    ...(saved.createdTimeZone === undefined ? {} : { createdTimeZone: saved.createdTimeZone }),
    records: completions,
    recordsAvailable: data.rhythmHistoryIds.includes(saved.id),
    asOfDate: currentDate,
    timeZone: saved.scoring?.timeZone ?? 'UTC'
  });
  return selectStrengthCategoryScore(
    [rhythm],
    new Map([[saved.id, score]]),
    data.archivedRhythmIds
  ).health;
}

function backend(initial?: PreviewAccountBackupRecord) {
  let record = initial ?? null;
  let saveCalls = 0;
  let readCalls = 0;
  const expectedRevisions: number[] = [];
  const savedPeople: string[] = [];
  const api: PreviewAccountBackupApi = {
    read: async () => {
      readCalls += 1;
      return record ? structuredClone(record) : null;
    },
    save: async (document, expectedRevision) => {
      saveCalls += 1;
      expectedRevisions.push(expectedRevision);
      savedPeople.push(
        (document.data.people[0] as { displayName?: string } | undefined)?.displayName ?? 'No Person'
      );
      if ((record?.revision ?? 0) !== expectedRevision) {
        const error = new Error('stale revision') as Error & { kind: string };
        error.kind = 'stale';
        throw error;
      }
      const revision = expectedRevision + 1;
      record = {
        document: structuredClone(document),
        schemaVersion: document.schemaVersion,
        revision,
        updatedAt: new Date().toISOString()
      };
      return revision;
    }
  };
  return {
    api,
    get record() {
      return record ? structuredClone(record) : null;
    },
    get saveCalls() {
      return saveCalls;
    },
    get readCalls() {
      return readCalls;
    },
    get expectedRevisions() {
      return [...expectedRevisions];
    },
    get savedPeople() {
      return [...savedPeople];
    },
    replace(next: PreviewAccountBackupRecord | null) {
      record = next ? structuredClone(next) : null;
    }
  };
}

function Browser({
  api,
  storage,
  accountId: browserAccountId = accountId,
  initialData = createSamplePreviewData(),
  localIsPristine = false,
  autoSyncEnabled = true,
  authRefreshSequence = 0,
  email,
  localSaveConfirmed = true,
  localSaveStatus = localSaveConfirmed ? 'saved' : 'saving',
  localSaveError = null,
  localSaveDiagnostic,
  planningPlanId,
  recoveryActions,
  isIdentityCurrent = () => true,
  onRestoreCall
}: {
  api: PreviewAccountBackupApi | null;
  storage: PreviewStorage;
  accountId?: string;
  initialData?: PreviewData;
  localIsPristine?: boolean;
  autoSyncEnabled?: boolean;
  authRefreshSequence?: number;
  email?: string;
  localSaveConfirmed?: boolean;
  localSaveStatus?: PreviewPersistenceStatus['kind'];
  localSaveError?: string | null;
  localSaveDiagnostic?: PreviewStorageDiagnostic | null;
  planningPlanId?: string;
  recoveryActions?: ReactNode;
  isIdentityCurrent?: () => boolean;
  onRestoreCall?: () => void;
}) {
  const [data, setData] = useState(() => {
    const raw = storage.getItem(PREVIEW_STORAGE_KEY);
    if (!raw) return initialData;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === 'object' && parsed !== null && 'data' in parsed) {
      return (parsed as { data: PreviewData }).data;
    }
    return initialData;
  });
  const [raw, setRaw] = useState(() => storage.getItem(PREVIEW_STORAGE_KEY));
  const [manualLock, setManualLock] = useState(false);
  const [syncTarget, setSyncTarget] = useState<HTMLDivElement | null>(null);
  const [recoveryTarget, setRecoveryTarget] = useState<HTMLDivElement | null>(null);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [repairRecoveryRaw, setRepairRecoveryRaw] = useState(
    () => storage.getItem(PREVIEW_STRENGTH_REPAIR_RECOVERY_KEY)
  );
  const [localSave, setLocalSave] = useState({
    confirmed: localSaveConfirmed,
    status: localSaveStatus,
    error: localSaveError
  });

  function editPerson(label: string) {
    const first = data.people[0];
    if (!first) throw new Error('Synthetic preview fixture needs a Person.');
    const next = {
      ...data,
      people: data.people.map(person =>
        person.id === first.id ? { ...person, displayName: label } : person
      )
    };
    const result = writePreview(storage, next, raw, { currentDate });
    if (result.kind !== 'saved') throw new Error('Synthetic local edit did not save.');
    setData(next);
    setRaw(result.raw);
  }

  function editPrayer() {
    const first = data.prayerRequests[0];
    if (!first) throw new Error('Synthetic account fixture needs a Prayer.');
    const next = {
      ...data,
      prayerRequests: data.prayerRequests.map(request => request.id === first.id
        ? { ...request, title: 'Edited on second device', updatedAt: '2026-11-06T14:00:00.000Z' }
        : request)
    };
    const result = writePreview(storage, next, raw, { currentDate });
    if (result.kind !== 'saved') throw new Error('Synthetic Prayer edit did not save.');
    setData(next);
    setRaw(result.raw);
  }

  function editStrengthWarmup() {
    const savedWorkout = data.strength.savedWorkouts[0];
    if (!savedWorkout) throw new Error('Synthetic account fixture needs a Strength routine.');
    const next = {
      ...data,
      strength: {
        ...data.strength,
        savedWorkouts: data.strength.savedWorkouts.map(workout =>
          workout.id === savedWorkout.id
            ? { ...workout, includeWarmup: true, warmupDurationMinutes: 15 }
            : workout
        )
      }
    };
    const result = writePreview(storage, next, raw, { currentDate });
    if (result.kind !== 'saved') throw new Error('Synthetic Strength edit did not save.');
    setData(next);
    setRaw(result.raw);
  }

  function deletePlanningStep() {
    if (!planningPlanId) return;
    const owner = data.people[0];
    if (!owner) throw new Error('Synthetic preview fixture needs a Person.');
    const deleted = deletePlanningPlanCommand({
      planId: planningPlanId,
      plans: data.planningPlans,
      sparks: data.personSparks,
      friendships: data.friendships,
      viewerId: owner.id
    });
    if (!deleted.ok) throw new Error(deleted.error);
    const next = {
      ...data,
      planningPlans: deleted.plans,
      personSparks: deleted.sparks,
      friendships: deleted.friendships
    };
    const result = writePreview(storage, next, raw, { currentDate });
    if (result.kind !== 'saved') throw new Error('Synthetic planning deletion did not save.');
    setData(next);
    setRaw(result.raw);
  }

  function restore(
    next: PreviewData,
    expectedRaw: string | null,
    restoreKind?: 'manual-recovery'
  ): string | null {
    onRestoreCall?.();
    const result = writePreview(storage, next, expectedRaw, {
      currentDate,
      operation: restoreKind === 'manual-recovery' ? 'cloud-restore' : 'replace'
    });
    if (result.kind === 'saved') {
      setData(next);
      setRaw(result.raw);
      setLocalSave({ confirmed: true, status: 'saved', error: null });
      return null;
    }
    setLocalSave({
      confirmed: false,
      status: result.kind === 'conflict' ? 'conflict' : 'error',
      error: result.kind === 'error' ? result.message : null
    });
    return result.kind === 'error' ? result.message : 'Local data changed.';
  }

  function repair(next: PreviewData, expectedRaw: string): string | null {
    const result = writePreview(storage, next, expectedRaw, {
      allowTargetedRepair: true,
      currentDate,
      operation: 'repair'
    });
    if (result.kind === 'saved') {
      setData(next);
      setRaw(result.raw);
      setLocalSave({ confirmed: true, status: 'saved', error: null });
      return null;
    }
    setLocalSave({
      confirmed: false,
      status: result.kind === 'conflict' ? 'conflict' : 'error',
      error: result.kind === 'error' ? result.message : null
    });
    return result.kind === 'error' ? result.message : 'Local data changed.';
  }

  return (
    <>
      <output data-testid="person-name">{data.people[0]?.displayName ?? 'No Person'}</output>
      <output data-testid="prayer-title">{data.prayerRequests[0]?.title ?? 'No Prayer'}</output>
      <output data-testid="strength-warmup">
        {data.strength.savedWorkouts[0]
          ? `${data.strength.savedWorkouts[0].includeWarmup ?? 'legacy'}:${data.strength.savedWorkouts[0].warmupDurationMinutes ?? 'default'}`
          : 'No Strength routine'}
      </output>
      <output data-testid="guided-warmup">
        {data.strength.guidedSessionDraft
          ? `${data.strength.guidedSessionDraft.currentItem ?? 'legacy'}:${data.strength.guidedSessionDraft.warmupTimer?.status ?? 'none'}:${data.strength.guidedSessionDraft.warmupTimer?.status === 'running' ? data.strength.guidedSessionDraft.warmupTimer.deadlineAt : ''}`
          : 'No active session'}
      </output>
      <button type="button" onClick={() => editPerson('Device edit')}>Edit this device</button>
      <button type="button" onClick={() => editPerson('Second device edit')}>Edit second device</button>
      <button type="button" onClick={editPrayer}>Edit Prayer on this device</button>
      <button type="button" onClick={editStrengthWarmup}>Edit warmup configuration</button>
      {planningPlanId && data.planningPlans.some(plan => plan.id === planningPlanId) && (
        <button type="button" onClick={deletePlanningStep}>Delete synthetic planning step</button>
      )}
      <div ref={setSyncTarget} />
      <div hidden={!recoveryOpen} ref={setRecoveryTarget} />
      <PreviewAccountSync
        portalTarget={syncTarget}
        recoveryPortalTarget={recoveryTarget}
        api={api}
        accountId={browserAccountId}
        {...(email ? { email } : {})}
        authRefreshSequence={authRefreshSequence}
        storage={storage}
        data={data}
        localIsPristine={localIsPristine}
        currentDate={currentDate}
        localRaw={raw}
        localRecoveryRaw={storage.getItem(PREVIEW_CLOUD_RESTORE_RECOVERY_KEY)}
        localRecoveryError={null}
        repairRecoveryRaw={repairRecoveryRaw}
        repairRecoveryError={null}
        enabled={localSave.confirmed}
        localSaveConfirmed={localSave.confirmed}
        localSaveStatus={localSave.status}
        {...(localSaveDiagnostic === undefined ? {} : { localSaveDiagnostic })}
        onRetryLocalSave={() => {}}
        autoSyncEnabled={autoSyncEnabled}
        visible
        onOpenRecovery={() => setRecoveryOpen(true)}
        manualOperationLocked={manualLock}
        isIdentityCurrent={isIdentityCurrent}
        onRestore={restore}
        onRepair={repair}
        onRepairRecoveryChanged={() => setRepairRecoveryRaw(storage.getItem(PREVIEW_STRENGTH_REPAIR_RECOVERY_KEY))}
        onManualOperationLockChange={setManualLock}
      >
        {recoveryActions}
      </PreviewAccountSync>
    </>
  );
}

function cloudRecord(data: PreviewData, revision = 1): PreviewAccountBackupRecord {
  return {
    document: createPreviewEnvelope(data),
    schemaVersion: createPreviewEnvelope(data).schemaVersion,
    revision,
    updatedAt: '2026-11-06T12:00:00.000Z'
  };
}

function markAsImported(storage: ReturnType<typeof makeStorage>, data: PreviewData): string {
  const raw = storage.values.get(PREVIEW_STORAGE_KEY);
  if (raw === undefined) throw new Error('Synthetic import fixture has no stored source.');
  const result = writePreview(storage.storage, data, raw, {
    currentDate,
    importSourceRaw: JSON.stringify(createPreviewEnvelope(data)),
    operation: 'import'
  });
  if (result.kind !== 'saved') throw new Error('Synthetic import fixture could not be saved.');
  return result.raw;
}

function makeImportedConflictFixture() {
  const cloudData = createSamplePreviewData();
  cloudData.people = cloudData.people.map((person, index) =>
    index === 0 ? { ...person, displayName: 'Existing account data' } : person
  );
  const importedData = createSamplePreviewData();
  importedData.people = importedData.people.map((person, index) =>
    index === 0 ? { ...person, displayName: 'Imported local data' } : person
  );
  const storage = makeStorage(importedData);
  markAsImported(storage, importedData);
  return { cloudData, importedData, storage };
}

async function waitForRevision(
  backendState: ReturnType<typeof backend>,
  revision: number
) {
  await waitFor(() => expect(backendState.record?.revision).toBe(revision), { timeout: 5000 });
}

async function openAdvancedRecovery() {
  if (!screen.queryByRole('button', { name: /Troubleshooting/ })) {
    const backupLink = screen.queryByRole('button', { name: /Backup & recovery/ });
    if (backupLink) fireEvent.click(backupLink);
  }
  fireEvent.click(await screen.findByRole('button', { name: /Troubleshooting/ }));
}

async function openTechnicalAlert() {
  const summary = await screen.findByText('Sync diagnostics');
  if (!summary.closest('details')?.open) fireEvent.click(summary);
  return screen.findByRole('alert');
}

describe('Preview account sync', () => {
  it('distinguishes a rejected browser save from account sync and keeps sync paused', async () => {
    const data = createSamplePreviewData();
    const service = backend(cloudRecord(data, 4));
    const storage = makeStorage(data);
    const localSaveDiagnostic: PreviewStorageDiagnostic = {
      code: 'device-save.storage-operation-failed',
      stage: 'device-save',
      occurredAt: '2026-11-06T12:00:00.000Z',
      appBuild: 'synthetic-test',
      operation: 'save',
      sourceSchemaVersion: PREVIEW_SCHEMA_VERSION,
      applicationSchemaVersion: PREVIEW_SCHEMA_VERSION,
      rejectedRule: 'storage-operation-failed',
      recoveryKeyLookup: 'not-required',
      migrationValidation: 'valid',
      concurrentModification: 'not-detected',
      latestDraft: 'failed',
      affectedRecords: [],
      affectedRecordErrorCount: 0,
      affectedRecordUniqueCount: 0,
      affectedRecordsTruncated: false,
      safeError: { category: 'quota' }
    };

    render(
      <Browser
        api={service.api}
        storage={storage.storage}
        localSaveConfirmed={false}
        localSaveStatus="error"
        localSaveDiagnostic={localSaveDiagnostic}
      />
    );

    expect(await screen.findByText('Browser save needs attention')).toBeTruthy();
    expect(screen.getByText(/storage reported its quota as full/i)).toBeTruthy();
    expect(screen.getByText('Save failed or needs attention')).toBeTruthy();
    expect(screen.queryByText('Couldn’t confirm sync')).toBeNull();
    fireEvent.click(screen.getByText('Browser save diagnostics'));
    const report = await screen.findByRole('textbox', { name: 'Diagnostic report preview' }) as HTMLTextAreaElement;
    expect(report.value).toContain('"account": "not-attempted"');
    expect(report.value).not.toContain('Avery');
    expect(service.saveCalls).toBe(0);
  });

  it('round-trips Snooze snapshots and occurrence plans through a mocked account sync', async () => {
    const parsed = parsePreviewBackup(
      JSON.stringify(createBackupCompatibilityEnvelope(68)),
      currentDate
    );
    expect(parsed.valid).toBe(true);
    if (!parsed.valid) throw new Error('The synthetic v68 sync fixture did not parse.');
    const data = parsed.envelope.data;
    const service = backend(cloudRecord(data));
    const storage = makeStorage(data);

    render(<Browser api={service.api} storage={storage.storage} />);

    await screen.findByText('Saved to your account');
    expect(service.record?.schemaVersion).toBe(PREVIEW_SCHEMA_VERSION);
    const synced = parsePreviewBackup(JSON.stringify(service.record?.document), currentDate);
    expect(synced.valid).toBe(true);
    if (!synced.valid) throw new Error('The synchronized v68 envelope did not parse.');
    const rhythm = synced.envelope.data.savedRhythms.find(item => item.id === compatibilityFixtureRhythmId());
    expect(rhythm?.snoozePeriods?.[0]?.scoreSnapshot?.score.healthScore).toBe(77.5);
    expect(rhythm?.snoozePeriods?.[0]?.timeZone).toBe('UTC');
    expect(synced.envelope.data.planningSettings).toEqual(data.planningSettings);
    expect(synced.envelope.data.planningPlans).toEqual(data.planningPlans);
    expect(synced.envelope.data.planningPlans[0]?.linkedSparkId).toBe(compatibilityFixtureSparkId());
  });

  it('keeps a deleted planning step and linked Spark removed after account sync and reload', async () => {
    const parsedFixture = parsePreviewBackup(
      JSON.stringify(createBackupCompatibilityEnvelope(68)),
      currentDate
    );
    if (!parsedFixture.valid) throw new Error('The synthetic planning sync fixture did not parse.');
    const data = parsedFixture.envelope.data;
    const owner = data.people[0];
    const sourceRhythm = data.savedRhythms.find(rhythm => rhythm.id === compatibilityFixtureRhythmId());
    if (!owner || !sourceRhythm) throw new Error('Synthetic preview fixture needs a Person and Rhythm.');
    const occurrenceDate = '2099-01-03';
    const planId = planningPlanKey('rhythm', sourceRhythm.id, occurrenceDate);
    const saved = savePlanningPlanCommand({
      plan: {
        id: planId,
        sourceKind: 'rhythm',
        sourceId: sourceRhythm.id,
        occurrenceDate,
        firstStep: 'Schedule the visit',
        revisitDate: '2098-12-27'
      },
      leadTime: { kind: 'one-week' },
      mode: 'new',
      plans: data.planningPlans,
      settings: data.planningSettings,
      sparks: data.personSparks,
      ownerId: owner.id
    });
    if (!saved.ok) throw new Error(saved.error);
    data.planningPlans = saved.plans;
    data.planningSettings = saved.settings;
    data.personSparks = saved.sparks;
    const linkedSparkId = saved.plans.find(plan => plan.id === planId)?.linkedSparkId;
    if (!linkedSparkId) throw new Error('Synthetic planning step did not create its linked Spark.');

    const service = backend(cloudRecord(data));
    const storage = makeStorage(data);
    const renderSync = () => render(
      <Browser api={service.api} storage={storage.storage} initialData={data} planningPlanId={planId} />
    );
    const firstRender = renderSync();
    await screen.findByText('Saved to your account');
    fireEvent.click(screen.getByRole('button', { name: 'Delete synthetic planning step' }));
    await waitForRevision(service, 2);

    const synced = parsePreviewBackup(JSON.stringify(service.record?.document), currentDate);
    expect(synced.valid).toBe(true);
    if (!synced.valid) throw new Error('The synchronized deletion envelope did not parse.');
    expect(synced.envelope.data.planningPlans.some(plan => plan.id === planId)).toBe(false);
    expect(synced.envelope.data.personSparks.some(spark => spark.id === linkedSparkId)).toBe(false);
    expect(synced.envelope.data.savedRhythms.find(rhythm => rhythm.id === sourceRhythm.id))
      .toEqual(sourceRhythm);

    firstRender.unmount();
    renderSync();
    await screen.findByText('Saved to your account');
    expect(service.record?.revision).toBe(2);
    expect(screen.queryByText('Delete synthetic planning step')).toBeNull();
    const reloaded = parsePreviewBackup(JSON.stringify(service.record?.document), currentDate);
    expect(reloaded.valid).toBe(true);
    if (!reloaded.valid) throw new Error('The reloaded deletion envelope did not parse.');
    expect(reloaded.envelope.data.planningPlans.some(plan => plan.id === planId)).toBe(false);
    expect(reloaded.envelope.data.personSparks.some(spark => spark.id === linkedSparkId)).toBe(false);
  });

  it('shows sanitized canonical-read diagnostics without saving or changing device storage', async () => {
    const data = createSamplePreviewData();
    const { storage, values } = makeStorage(data);
    const previousRaw = values.get(PREVIEW_STORAGE_KEY);
    const diagnostic = 'A canonical Prayer record has an invalid owner reference. Diagnostic: {"personIdType":"object","personIdFieldTypes":{"id":"string"},"personIdFieldTypesTruncated":false,"personIdObjectIdMatchesPerson":true,"sharedWithType":"array","sharedWithElementTypes":{"string":1}}. No data was changed.';
    const read = vi.fn(async () => { throw new Error(diagnostic); });
    const save = vi.fn(async () => 2);

    render(
      <Browser
        api={{ read, save }}
        storage={storage}
      />
    );

    expect((await screen.findAllByText(/Sync failed during cloud download/i)).length).toBeGreaterThan(0);
    expect(screen.queryByText(diagnostic)).toBeNull();
    fireEvent.click(screen.getByText('Sync diagnostics'));
    const report = screen.getByRole('textbox', { name: 'Diagnostic report preview' }) as HTMLTextAreaElement;
    expect(report.value).toContain('"cause":');
    expect(report.value).not.toContain('personIdType');
    expect(read).toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    expect(values.get(PREVIEW_STORAGE_KEY)).toBe(previousRaw);
  });

  it('opens the separate recovery screen without another account read', async () => {
    const data = createSamplePreviewData();
    const service = backend(cloudRecord(data));
    const storage = makeStorage(data);
    const persistenceStatus: PreviewPersistenceStatus = { kind: 'saved' };
    const recoveryActions = (
      <PreviewBackupImportControl
        data={data}
        status={persistenceStatus}
        currentDate={currentDate}
        onImport={() => null}
        showExport
        presentation="recovery"
      />
    );
    const view = render(
      <Browser api={service.api} storage={storage.storage} recoveryActions={recoveryActions} />
    );

    await screen.findByText('Saved to your account');
    await waitFor(() => expect(service.readCalls).toBe(2));
    expect(screen.queryByRole('button', { name: /Export backup/ })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Backup & recovery/ }));
    expect(screen.getByRole('button', { name: /Export backup/ })).toBeTruthy();
    expect(screen.getByLabelText('Import backup')).toBeTruthy();
    expect(screen.getByText('Download the current data saved on this device.')).toBeTruthy();
    expect(screen.getByText('Replace this browser’s data after validation and confirmation.')).toBeTruthy();
    const backupFile = new File(
      [JSON.stringify(createPreviewEnvelope(data))],
      'synthetic-preview.json',
      { type: 'application/json' }
    );
    fireEvent.change(screen.getByLabelText('Import backup'), { target: { files: [backupFile] } });
    const importDialog = await screen.findByRole('dialog', { name: 'Replace preview data?' });
    expect(within(importDialog).getByText(/current device data is preserved as an immutable recovery copy and its exact saved document is downloaded/)).toBeTruthy();
    fireEvent.click(within(importDialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Replace preview data?' })).toBeNull());
    const readsBeforeRecovery = service.readCalls;

    await openAdvancedRecovery();
    const recovery = screen.getByRole('dialog', { name: 'Troubleshooting' });
    expect(screen.getByText('Account-copy technical details').closest('details')?.hasAttribute('open')).toBe(false);
    expect(service.readCalls).toBe(readsBeforeRecovery);
    fireEvent(recovery, new Event('cancel', { cancelable: true }));
    expect(screen.queryByRole('dialog', { name: 'Troubleshooting' })).toBeNull();
    expect(service.readCalls).toBe(readsBeforeRecovery);
    view.unmount();
  });

  it('shows checking, saving, and confirmed account states without overstating local-only saves', async () => {
    const data = createSamplePreviewData();
    const service = backend(cloudRecord(data));
    const storage = makeStorage(data);
    const resolveReads: Array<(record: PreviewAccountBackupRecord | null) => void> = [];
    const delayedReadApi: PreviewAccountBackupApi = {
      read: () => new Promise(resolve => {
        resolveReads.push(resolve);
      }),
      save: service.api.save
    };
    const view = render(
      <Browser api={delayedReadApi} storage={storage.storage} email="synthetic@example.test" />
    );
    expect(screen.getByText('Saved on this browser')).toBeTruthy();
    expect(screen.getByText('Checking saved copies and pending changes before syncing.')).toBeTruthy();
    await act(async () => {
      for (const resolveRead of resolveReads) resolveRead(cloudRecord(data));
    });
    expect(await screen.findByText('Saved to your account')).toBeTruthy();
    expect(screen.getByText(/^Account data saved:/).textContent).toContain('Nov 6, 2026');
    expect(screen.getByText(/^Last successful check/).textContent).toBeTruthy();
    expect(screen.getByText(/synthetic@example\.test/)).toBeTruthy();
    const statusCard = view.container.querySelector('.preview-account-sync');
    expect(statusCard?.textContent).not.toContain('revision');
    expect(statusCard?.textContent).not.toContain(accountId.slice(-4));
    view.unmount();

    let resolveSave: ((revision: number) => void) | null = null;
    const uploadingApi: PreviewAccountBackupApi = {
      read: async () => null,
      save: () => new Promise(resolve => {
        resolveSave = resolve;
      })
    };
    const uploadingStorage = makeStorage(data);
    const uploadingView = render(
      <Browser api={uploadingApi} storage={uploadingStorage.storage} />
    );
    expect(await screen.findByText('Syncing')).toBeTruthy();
    await act(async () => resolveSave?.(1));
    expect(await screen.findByText('Saved to your account')).toBeTruthy();
    uploadingView.unmount();
  });

  it('offers a deliberate retry after a sync failure and reports missing configuration honestly', async () => {
    const data = createSamplePreviewData();
    const service = backend(cloudRecord(data));
    const storage = makeStorage(data);
    let allowRead = false;
    let readCalls = 0;
    const retryApi: PreviewAccountBackupApi = {
      read: async () => {
        readCalls += 1;
        if (!allowRead) throw new Error('Synthetic sync failure.');
        return service.record;
      },
      save: service.api.save
    };
    const view = render(<Browser api={retryApi} storage={storage.storage} />);
    expect(await screen.findByText('Couldn’t confirm sync')).toBeTruthy();
    allowRead = true;
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(await screen.findByText('Saved to your account')).toBeTruthy();
    expect(readCalls).toBe(3);
    view.unmount();

    const noConfiguration = render(
      <Browser api={null} storage={makeStorage(data).storage} localSaveConfirmed={false} />
    );
    expect((await screen.findAllByText('Status unknown or not recently checked')).length).toBeGreaterThan(1);
    expect(screen.queryByText('Saved to your account')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Check again' })).toBeNull();
    noConfiguration.unmount();
  });

  it('keeps automatic cloud reconciliation off while manual backup remains available', async () => {
    const localData = createSamplePreviewData();
    const cloudData = createSamplePreviewData();
    cloudData.people = cloudData.people.map(person =>
      person.id === cloudData.people[0]?.id
        ? { ...person, displayName: 'Existing account version' }
        : person
    );
    const service = backend(cloudRecord(cloudData, 4));
    const storage = makeStorage(localData);
    const localRaw = storage.values.get(PREVIEW_STORAGE_KEY);
    const view = render(
      <Browser api={service.api} storage={storage.storage} autoSyncEnabled={false} />
    );

    expect(await screen.findByText('Saved on this browser')).toBeTruthy();
    expect(screen.getByText('Automatic account sync is off; account status may be out of date.')).toBeTruthy();
    expect(service.readCalls).toBe(0);
    expect(service.saveCalls).toBe(0);
    expect(storage.values.get(PREVIEW_STORAGE_KEY)).toBe(localRaw);
    fireEvent.click(screen.getByText('Backup & recovery'));
    await openAdvancedRecovery();
    expect(screen.getByRole('button', { name: /Save this device’s copy to account/ }).hasAttribute('disabled')).toBe(false);
    expect(screen.getByRole('button', { name: /Replace this device’s data with account copy/ }).hasAttribute('disabled')).toBe(false);
    expect(screen.getByText('Cross-device sync is off. These account actions run only when you choose them.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Save this device’s copy to account/ }));
    await screen.findByRole('heading', { name: 'Replace account copy?' });
    expect(service.readCalls).toBe(1);
    expect(service.saveCalls).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(service.record?.revision).toBe(4);
    expect(storage.values.get(PREVIEW_STORAGE_KEY)).toBe(localRaw);

    fireEvent.click(screen.getByRole('button', { name: /Replace this device’s data with account copy/ }));
    await screen.findByRole('heading', { name: 'Replace this device’s data?' });
    expect(service.readCalls).toBe(2);
    expect(service.saveCalls).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(service.record?.revision).toBe(4);
    expect(storage.values.get(PREVIEW_STORAGE_KEY)).toBe(localRaw);
    view.unmount();
  });

  it('marks account status unknown when automatic sync is turned off after a successful sync', async () => {
    const data = createSamplePreviewData();
    const service = backend(cloudRecord(data, 4));
    const storage = makeStorage(data);
    const view = render(<Browser api={service.api} storage={storage.storage} />);

    expect(await screen.findByText('Saved to your account')).toBeTruthy();
    view.rerender(<Browser api={service.api} storage={storage.storage} autoSyncEnabled={false} />);

    expect(screen.getByText('Status unknown or not recently checked')).toBeTruthy();
    expect(screen.getByText('Account copy available')).toBeTruthy();
    expect(screen.getByText('Automatic account sync is off; account status may be out of date.')).toBeTruthy();
    expect(screen.queryByText('In sync')).toBeNull();
    view.unmount();
  });

  it('uses one startup backup read for both sync reconciliation and manual status', async () => {
    const data = createSamplePreviewData();
    const record = cloudRecord(data, 4);
    const pending: {
      resolve?: (result: { data: unknown; error: unknown }) => void;
    } = {};
    const maybeSingle = vi.fn(() => new Promise<{ data: unknown; error: unknown }>(resolve => {
      pending.resolve = resolve;
    }));
    const api = createPreviewAccountBackupApi({
      from: vi.fn(() => ({ select: vi.fn(() => ({ maybeSingle })) })),
      rpc: vi.fn()
    } satisfies PreviewAccountBackupSupabaseClient);
    const storage = makeStorage(data);
    const view = render(<Browser api={api} storage={storage.storage} initialData={data} />);

    await waitFor(() => expect(maybeSingle).toHaveBeenCalledTimes(1));
    await act(async () => {
      pending.resolve?.({
        data: {
          document: record.document,
          revision: record.revision,
          schema_version: record.schemaVersion,
          updated_at: record.updatedAt
        },
        error: null
      });
    });
    await screen.findByText(/Last successful check/);
    await screen.findByText('Saved to your account');
    await new Promise(resolve => setTimeout(resolve, 950));

    expect(maybeSingle).toHaveBeenCalledTimes(1);
    view.unmount();
  });

  it('retries backup initialization explicitly and keeps history retries independent', async () => {
    const data = createSamplePreviewData();
    const service = backend(cloudRecord(data));
    const storage = makeStorage(data);
    const settings = {
      timeZone: 'UTC',
      timeZoneUpdatedAt: '2026-12-05T12:00:00Z',
      timeZoneSource: 'first-browser' as const
    };
    const emptyHistory: AutomaticAccountBackupList = {
      settings,
      status: {
        state: 'waiting',
        lastAttemptAt: null,
        lastSuccessAt: null,
        lastBoundaryAt: null,
        lastErrorCode: null,
        latestAccountRevision: null,
        latestSourceRevision: null,
        latestCaptureGapErrorCode: null,
        hasUnresolvedCaptureGap: false
      },
      labels: []
    };
    let initializationAttempts = 0;
    let historyAttempts = 0;
    const initialize = vi.fn(async () => {
      initializationAttempts += 1;
      if (initializationAttempts === 1) {
        throw new PreviewAccountBackupError(
          'request',
          'Could not initialize: the backup service rejected its permission check.',
          undefined,
          { category: 'authorization', backendCode: '42501' }
        );
      }
      return settings;
    });
    const list = vi.fn(async () => {
      historyAttempts += 1;
      if (historyAttempts < 3) {
        throw new PreviewAccountBackupError(
          'request',
          'Could not read backup history.',
          undefined,
          { category: 'authorization', backendCode: '42501' }
        );
      }
      return emptyHistory;
    });
    const automaticBackups: AutomaticAccountBackupApi = {
      initialize,
      setTimeZone: async () => settings,
      list,
      preview: async () => { throw new Error('Unexpected synthetic backup preview.'); },
      restore: async () => { throw new Error('Unexpected synthetic backup restore.'); }
    };
    const api: PreviewAccountBackupApi = {
      ...service.api,
      automaticBackups
    };
    const view = render(<Browser api={api} storage={storage.storage} initialData={data} />);

    await waitFor(() => expect(initialize).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: /Backup & recovery/ }));
    expect((await screen.findAllByText(/Access to this backup operation was denied/)).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Retry initialization' }));
    expect(await screen.findByText('Automatic backup status could not be loaded.')).toBeTruthy();
    expect(screen.queryByText('Checking automatic backup status…')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('No completed backup history is available yet.')).toBeTruthy();

    expect(initialize).toHaveBeenCalledTimes(2);
    expect(list).toHaveBeenCalledTimes(3);
    view.unmount();
  });

  it('clears a previous account backup-setup diagnostic when returning to an initialized account', async () => {
    const data = createSamplePreviewData();
    const service = backend(cloudRecord(data));
    const storage = makeStorage(data);
    const originalRaw = storage.values.get(PREVIEW_STORAGE_KEY);
    const settings = {
      timeZone: 'UTC',
      timeZoneUpdatedAt: '2026-12-05T12:00:00Z',
      timeZoneSource: 'first-browser' as const
    };
    const emptyHistory: AutomaticAccountBackupList = {
      settings,
      status: {
        state: 'waiting',
        lastAttemptAt: null,
        lastSuccessAt: null,
        lastBoundaryAt: null,
        lastErrorCode: null,
        latestAccountRevision: null,
        latestSourceRevision: null,
        latestCaptureGapErrorCode: null,
        hasUnresolvedCaptureGap: false
      },
      labels: []
    };
    const initialize = vi.fn()
      .mockResolvedValueOnce(settings)
      .mockRejectedValueOnce(new PreviewAccountBackupError(
        'request',
        'The backup service denied authorization (42501).',
        undefined,
        { category: 'authorization', backendCode: '42501' }
      ));
    const automaticBackups: AutomaticAccountBackupApi = {
      initialize,
      setTimeZone: async () => settings,
      list: async () => emptyHistory,
      preview: async () => { throw new Error('Unexpected synthetic backup preview.'); },
      restore: async () => { throw new Error('Unexpected synthetic backup restore.'); }
    };
    const api: PreviewAccountBackupApi = {
      ...service.api,
      automaticBackups
    };
    const secondAccountId = 'a0000000-0000-4000-8000-000000000002';
    const view = render(
      <Browser api={api} storage={storage.storage} initialData={data} autoSyncEnabled={false} />
    );

    await waitFor(() => expect(initialize).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: /Backup & recovery/ }));
    view.rerender(
      <Browser
        api={api}
        storage={storage.storage}
        initialData={data}
        autoSyncEnabled={false}
        accountId={secondAccountId}
      />
    );
    expect(await screen.findByText(/Access to this backup operation was denied/i)).toBeTruthy();
    view.rerender(
      <Browser api={api} storage={storage.storage} initialData={data} autoSyncEnabled={false} />
    );

    const backupPanel = within(
      screen.getByRole('heading', { name: 'Automatic backups' }).closest('section')!
    );
    await waitFor(() => {
      expect(backupPanel.queryByText(/access.*denied/i)).toBeNull();
      expect(backupPanel.queryByText('Copy diagnostic report')).toBeNull();
    });
    expect(initialize).toHaveBeenCalledTimes(2);
    expect(screen.getByText('No completed backup history is available yet.')).toBeTruthy();
    expect(service.saveCalls).toBe(0);
    expect(storage.values.get(PREVIEW_STORAGE_KEY)).toBe(originalRaw);
    view.unmount();
  });

  it('clears a previous account sync diagnostic when switching offline', async () => {
    const data = createSamplePreviewData();
    const service = backend(cloudRecord(data));
    const storage = makeStorage(data);
    const originalRaw = storage.values.get(PREVIEW_STORAGE_KEY);
    const read = vi.fn(async () => { throw new Error('synthetic network failure'); });
    const api: PreviewAccountBackupApi = {
      ...service.api,
      read
    };
    const secondAccountId = 'a0000000-0000-4000-8000-000000000003';
    const view = render(
      <Browser api={api} storage={storage.storage} initialData={data} />
    );

    const syncPanel = within(
      screen.getByRole('heading', { name: 'Save & sync' }).closest('section')!
    );
    expect(await syncPanel.findAllByText(/Sync failed during cloud download/i)).toBeTruthy();
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    view.rerender(
      <Browser
        api={api}
        storage={storage.storage}
        initialData={data}
        accountId={secondAccountId}
      />
    );

    expect(await syncPanel.findByText(
      'An account copy has not been confirmed for this browser.'
    )).toBeTruthy();
    expect(syncPanel.queryByText(/Sync failed during cloud download/i)).toBeNull();
    expect(syncPanel.queryByText('Copy diagnostic report')).toBeNull();
    expect(service.saveCalls).toBe(0);
    expect(storage.values.get(PREVIEW_STORAGE_KEY)).toBe(originalRaw);
    view.unmount();
  });

  it('leaves a newer cloud schema and its fields untouched instead of downgrading it', async () => {
    const localData = createSamplePreviewData();
    const localRaw = JSON.stringify(createPreviewEnvelope(localData));
    const currentDocument = createPreviewEnvelope(localData);
    const futureSchemaVersion = PREVIEW_SCHEMA_VERSION + 1;
    const futureDocument = {
      ...currentDocument,
      schemaVersion: futureSchemaVersion,
      data: {
        ...currentDocument.data,
        futureField: { retained: true }
      }
    };
    const service = backend({
      document: futureDocument,
      schemaVersion: futureSchemaVersion,
      revision: 8,
      updatedAt: '2026-11-06T12:00:00.000Z'
    });
    const storage = makeStorage(localData);
    const view = render(<Browser api={service.api} storage={storage.storage} />);

    expect((await screen.findAllByText(/Account data failed validation/i)).length).toBeGreaterThan(0);
    expect(service.saveCalls).toBe(0);
    expect(storage.values.get(PREVIEW_STORAGE_KEY)).toBe(localRaw);
    expect((service.record?.document as typeof futureDocument).data.futureField)
      .toEqual({ retained: true });
    view.unmount();
  });

  it('clears a stale manual read error when a later automatic sync read succeeds', async () => {
    const data = createSamplePreviewData();
    const record = cloudRecord(data, 15);
    const maybeSingle = vi.fn()
      .mockResolvedValueOnce({ data: null, error: { message: 'Synthetic temporary read failure' } })
      .mockResolvedValueOnce({
        data: {
          document: record.document,
          revision: record.revision,
          schema_version: record.schemaVersion,
          updated_at: record.updatedAt
        },
        error: null
      });
    const api = createPreviewAccountBackupApi({
      from: vi.fn(() => ({ select: vi.fn(() => ({ maybeSingle })) })),
      rpc: vi.fn()
    } satisfies PreviewAccountBackupSupabaseClient);
    const storage = makeStorage(data);
    const view = render(<Browser api={api} storage={storage.storage} initialData={data} />);

    const readError = 'The account could not be checked. Its current save status is unknown.';
    expect((await screen.findAllByText(readError)).length).toBeGreaterThan(0);
    expect(maybeSingle).toHaveBeenCalledTimes(1);

    await act(async () => window.dispatchEvent(new Event('online')));

    expect(await screen.findByText(/Last successful check/)).toBeTruthy();
    expect(screen.queryByText(readError)).toBeNull();
    expect(await screen.findByText('Saved to your account')).toBeTruthy();
    expect(maybeSingle).toHaveBeenCalledTimes(2);
    view.unmount();
  });

  it('retries reconciliation after an expired-token read recovers through TOKEN_REFRESHED', async () => {
    const localData = createSamplePreviewData();
    const cloudData = createSamplePreviewData();
    const marker = 'OFFLINE RECONNECT CHECK — 4203 — Q8M2';
    localData.people = localData.people.map((person, index) =>
      index === 0 ? { ...person, displayName: marker } : person
    );
    const storage = makeStorage(localData);
    storage.values.set(`${PREVIEW_STORAGE_KEY}:account-sync-state`, JSON.stringify({
      accountId,
      revision: 15,
      syncedEnvelope: createPreviewEnvelope(cloudData),
      syncedAt: '2026-11-06T12:00:00.000Z'
    }));

    let accessTokenValid = false;
    let readCalls = 0;
    let savedRevision = 15;
    let savedData: PreviewData | null = null;
    const api: PreviewAccountBackupApi = {
      read: async () => {
        readCalls += 1;
        if (!navigator.onLine) throw new TypeError('Failed to fetch');
        if (!accessTokenValid) {
          throw new PreviewAccountBackupError(
            'request',
            'Authentication expired.',
            undefined,
            { category: 'authentication', httpStatus: 401, backendCode: 'PGRST301' }
          );
        }
        return cloudRecord(cloudData, savedRevision);
      },
      save: async (document, expectedRevision) => {
        expect(expectedRevision).toBe(savedRevision);
        savedData = structuredClone(document.data);
        savedRevision += 1;
        return savedRevision;
      }
    };
    const refreshSession = async () => {
      if (!navigator.onLine) throw new TypeError('Failed to fetch');
      accessTokenValid = true;
    };

    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    expect(navigator.onLine).toBe(false);
    const view = render(<Browser api={api} storage={storage.storage} initialData={localData} />);
    await waitFor(() => expect(readCalls).toBe(1));
    await expect(refreshSession()).rejects.toThrow('Failed to fetch');

    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    await act(async () => window.dispatchEvent(new Event('online')));
    await waitFor(() => expect(readCalls).toBe(2));
    expect((await screen.findAllByText(/The account could not be checked/i)).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByText('Sync diagnostics'));
    const report = screen.getByRole('textbox', { name: 'Diagnostic report preview' }) as HTMLTextAreaElement;
    expect(report.value).toContain('"category": "authentication"');
    expect(report.value).toContain('"backendCode": "PGRST301"');
    expect(savedData).toBeNull();

    await act(async () => {
      await refreshSession();
      view.rerender(
        <Browser
          api={api}
          storage={storage.storage}
          initialData={localData}
          authRefreshSequence={1}
        />
      );
    });

    await waitFor(() => expect(savedData?.people[0]?.displayName).toBe(marker));
    expect(readCalls).toBe(3);
    expect(savedRevision).toBe(16);
    expect(await screen.findByText('Saved to your account')).toBeTruthy();
    expect(storage.values.get(PREVIEW_STORAGE_KEY)).toContain(marker);
    view.unmount();
  });

  it('pauses imported local data for an explicit choice instead of uploading it automatically', async () => {
    const cloudData = createSamplePreviewData();
    cloudData.people = cloudData.people.map((person, index) =>
      index === 0 ? { ...person, displayName: 'Existing account data' } : person
    );
    const importedData = createSamplePreviewData();
    importedData.people = importedData.people.map((person, index) =>
      index === 0 ? { ...person, displayName: 'Imported local data' } : person
    );
    const storage = makeStorage(importedData);
    const importedRaw = storage.values.get(PREVIEW_STORAGE_KEY)!;
    const sourceRaw = JSON.stringify(createPreviewEnvelope(importedData));
    const imported = writePreview(storage.storage, importedData, importedRaw, {
      currentDate,
      importSourceRaw: sourceRaw,
      operation: 'import'
    });
    expect(imported.kind).toBe('saved');
    const service = backend(cloudRecord(cloudData, 3));
    const view = render(<Browser api={service.api} storage={storage.storage} />);

    await screen.findByRole('heading', { name: 'This device and your account have different copies' });
    await new Promise(resolve => setTimeout(resolve, 1000));
    expect(service.saveCalls).toBe(0);
    expect(service.record?.revision).toBe(3);
    expect(storage.values.get(PREVIEW_STORAGE_KEY)).toContain('Imported local data');

    fireEvent.click(within(view.container).getByRole('button', { name: 'Keep this device’s copy' }));
    await waitForRevision(service, 4);
    expect((service.record?.document as { data: PreviewData }).data.people[0]?.displayName)
      .toBe('Imported local data');
    expect(loadPreviewImportSyncGuard(storage.storage)).toMatchObject({
      kind: 'loaded',
      guard: { kind: 'resolved', importedRaw: imported.kind === 'saved' ? imported.raw : null }
    });
    view.unmount();
  });

  it('shows conflict progress immediately and ignores duplicate device-copy clicks', async () => {
    const { cloudData, storage } = makeImportedConflictFixture();
    const service = backend(cloudRecord(cloudData, 3));
    let holdReads = false;
    let heldReadCalls = 0;
    let releaseRead: ((record: PreviewAccountBackupRecord | null) => void) | null = null;
    const api: PreviewAccountBackupApi = {
      read: () => {
        if (!holdReads) return service.api.read();
        heldReadCalls += 1;
        return new Promise(resolve => {
          releaseRead = resolve;
        });
      },
      save: service.api.save
    };
    const view = render(<Browser api={api} storage={storage.storage} />);
    await screen.findByRole('heading', { name: 'This device and your account have different copies' });
    holdReads = true;

    const keepDevice = within(view.container).getByRole('button', { name: 'Keep this device’s copy' });
    act(() => {
      fireEvent.click(keepDevice);
      fireEvent.click(keepDevice);
    });

    expect(await screen.findByText('Checking the latest account copy…')).toBeTruthy();
    await waitFor(() => expect(heldReadCalls).toBe(1));
    expect(keepDevice.getAttribute('disabled')).toBe('');
    expect(within(view.container)
      .getByRole('group', { name: 'This device and your account have different copies' })
      .getAttribute('aria-busy')).toBe('true');
    expect(service.saveCalls).toBe(0);

    holdReads = false;
    await act(async () => {
      releaseRead?.(service.record);
    });
    await waitForRevision(service, 4);
    expect(service.saveCalls).toBe(1);
    expect(await screen.findByText('Saved to your account')).toBeTruthy();
    view.unmount();
  });

  it('distinguishes an account-read failure without exposing the error or attempting a write', async () => {
    const { cloudData, storage } = makeImportedConflictFixture();
    const service = backend(cloudRecord(cloudData, 3));
    let failReads = false;
    const api: PreviewAccountBackupApi = {
      read: async () => {
        if (failReads) throw new PreviewAccountBackupError('request', 'synthetic private account response');
        return service.api.read();
      },
      save: service.api.save
    };
    const view = render(<Browser api={api} storage={storage.storage} />);
    await screen.findByRole('heading', { name: 'This device and your account have different copies' });
    failReads = true;

    fireEvent.click(within(view.container).getByRole('button', { name: 'Keep this device’s copy' }));

    expect((await openTechnicalAlert()).textContent).toContain(
      'The latest account copy could not be read or validated.'
    );
    expect(view.container.textContent).not.toContain('synthetic private account response');
    expect(service.saveCalls).toBe(0);
    expect(storage.values.has(`${PREVIEW_STORAGE_KEY}:account-sync-cloud-recovery`)).toBe(false);
    view.unmount();
  });

  it('reports identity changes during conflict review without preserving or saving either copy', async () => {
    const { cloudData, storage } = makeImportedConflictFixture();
    const service = backend(cloudRecord(cloudData, 3));
    let identityCurrent = true;
    let holdReads = false;
    let releaseRead: ((record: PreviewAccountBackupRecord | null) => void) | null = null;
    const api: PreviewAccountBackupApi = {
      read: () => {
        if (!holdReads) return service.api.read();
        return new Promise(resolve => {
          releaseRead = resolve;
        });
      },
      save: service.api.save
    };
    const view = render(
      <Browser api={api} storage={storage.storage} isIdentityCurrent={() => identityCurrent} />
    );
    await screen.findByRole('heading', { name: 'This device and your account have different copies' });
    holdReads = true;

    fireEvent.click(within(view.container).getByRole('button', { name: 'Keep this device’s copy' }));
    expect(await screen.findByText('Checking the latest account copy…')).toBeTruthy();
    identityCurrent = false;
    await act(async () => {
      releaseRead?.(service.record);
    });

    expect((await openTechnicalAlert()).textContent).toContain(
      'The signed-in account changed during conflict review.'
    );
    expect(service.saveCalls).toBe(0);
    expect(storage.values.has(`${PREVIEW_STORAGE_KEY}:account-sync-cloud-recovery`)).toBe(false);
    view.unmount();
  });

  it('sanitizes unexpected exceptions separately from an account identity change', async () => {
    const { cloudData, storage } = makeImportedConflictFixture();
    const service = backend(cloudRecord(cloudData, 3));
    let throwOnIdentityCheck = false;
    let holdReads = false;
    let releaseRead: ((record: PreviewAccountBackupRecord | null) => void) | null = null;
    const api: PreviewAccountBackupApi = {
      read: () => {
        if (!holdReads) return service.api.read();
        return new Promise(resolve => {
          releaseRead = resolve;
        });
      },
      save: service.api.save
    };
    const view = render(
      <Browser
        api={api}
        storage={storage.storage}
        isIdentityCurrent={() => {
          if (throwOnIdentityCheck) throw new Error('synthetic private identity exception');
          return true;
        }}
      />
    );
    await screen.findByRole('heading', { name: 'This device and your account have different copies' });
    holdReads = true;

    fireEvent.click(within(view.container).getByRole('button', { name: 'Keep this device’s copy' }));
    expect(await screen.findByText('Checking the latest account copy…')).toBeTruthy();
    throwOnIdentityCheck = true;
    await act(async () => {
      releaseRead?.(service.record);
    });

    expect((await openTechnicalAlert()).textContent).toContain(
      'An unexpected error stopped conflict resolution before the account write.'
    );
    expect(view.container.textContent).not.toContain('synthetic private identity exception');
    expect(service.saveCalls).toBe(0);
    expect(storage.values.has(`${PREVIEW_STORAGE_KEY}:account-sync-cloud-recovery`)).toBe(false);
    view.unmount();
  });

  it('runs a read-only check that reports account-read failure using sanitized fields only', async () => {
    const { cloudData, storage } = makeImportedConflictFixture();
    const service = backend(cloudRecord(cloudData, 3));
    let failReads = false;
    const api: PreviewAccountBackupApi = {
      read: async () => {
        if (failReads) throw new PreviewAccountBackupError('request', 'synthetic private account response');
        return service.api.read();
      },
      save: service.api.save
    };
    const view = render(<Browser api={api} storage={storage.storage} />);
    await screen.findByRole('heading', { name: 'This device and your account have different copies' });
    const before = new Map(storage.values);
    failReads = true;

    fireEvent.click(within(view.container).getByRole('button', { name: 'Check conflict state (read-only)' }));

    expect(await screen.findByText(
      'Read-only conflict check — phase: account-read; error code: request; revision match: not-checked; archive match: not-checked.'
    )).toBeTruthy();
    expect(view.container.textContent).not.toContain('synthetic private account response');
    expect([...storage.values.entries()]).toEqual([...before.entries()]);
    expect(service.saveCalls).toBe(0);
    view.unmount();
  });

  it('reports identity changes in the read-only check without performing another account read', async () => {
    const { cloudData, storage } = makeImportedConflictFixture();
    const service = backend(cloudRecord(cloudData, 3));
    let identityCurrent = true;
    const view = render(
      <Browser api={service.api} storage={storage.storage} isIdentityCurrent={() => identityCurrent} />
    );
    await screen.findByRole('heading', { name: 'This device and your account have different copies' });
    const readsBeforeCheck = service.readCalls;
    identityCurrent = false;

    fireEvent.click(within(view.container).getByRole('button', { name: 'Check conflict state (read-only)' }));

    expect(await screen.findByText(
      'Read-only conflict check — phase: identity-change; error code: none; revision match: not-checked; archive match: not-checked.'
    )).toBeTruthy();
    expect(service.readCalls).toBe(readsBeforeCheck);
    expect(service.saveCalls).toBe(0);
    view.unmount();
  });

  it('reports an existing recovery archive mismatch read-only and leaves it unchanged', async () => {
    const { cloudData, storage } = makeImportedConflictFixture();
    const cloud = cloudRecord(cloudData, 3);
    const service = backend(cloud);
    const recoveryKey = `${PREVIEW_STORAGE_KEY}:account-sync-cloud-recovery`;
    const priorRecovery = JSON.stringify({
      accountId,
      revision: cloud.revision,
      document: createPreviewEnvelope(createEmptyPreviewData()),
      updatedAt: cloud.updatedAt,
      preservedAt: '2026-10-01T00:00:00.000Z'
    });
    storage.values.set(recoveryKey, priorRecovery);
    const view = render(<Browser api={service.api} storage={storage.storage} />);
    await screen.findByRole('heading', { name: 'This device and your account have different copies' });
    const before = new Map(storage.values);

    fireEvent.click(within(view.container).getByRole('button', { name: 'Check conflict state (read-only)' }));

    expect(await screen.findByText(
      'Read-only conflict check — phase: recovery-archive; error code: storage-unavailable; revision match: match; archive match: unavailable.'
    )).toBeTruthy();
    expect([...storage.values.entries()]).toEqual([...before.entries()]);
    expect(service.saveCalls).toBe(0);
    view.unmount();
  });

  it('reports an unreadable recovery archive without revealing details or changing storage', async () => {
    const { cloudData, storage } = makeImportedConflictFixture();
    const service = backend(cloudRecord(cloudData, 3));
    const recoveryKey = `${PREVIEW_STORAGE_KEY}:account-sync-cloud-recovery`;
    let failRecoveryRead = false;
    const diagnosticStorage: PreviewStorage = {
      getItem: key => {
        if (failRecoveryRead && key === recoveryKey) throw new Error('synthetic private archive detail');
        return storage.storage.getItem(key);
      },
      setItem: storage.storage.setItem
    };
    const view = render(<Browser api={service.api} storage={diagnosticStorage} />);
    await screen.findByRole('heading', { name: 'This device and your account have different copies' });
    const before = new Map(storage.values);
    failRecoveryRead = true;

    fireEvent.click(within(view.container).getByRole('button', { name: 'Check conflict state (read-only)' }));

    expect(await screen.findByText(
      'Read-only conflict check — phase: recovery-archive; error code: storage-unavailable; revision match: match; archive match: unavailable.'
    )).toBeTruthy();
    expect(view.container.textContent).not.toContain('synthetic private archive detail');
    expect([...storage.values.entries()]).toEqual([...before.entries()]);
    expect(service.saveCalls).toBe(0);
    view.unmount();
  });

  it('refreshes a changed account comparison read-only and requires a new explicit choice', async () => {
    const { cloudData, storage } = makeImportedConflictFixture();
    const service = backend(cloudRecord(cloudData, 3));
    const view = render(<Browser api={service.api} storage={storage.storage} />);
    await screen.findByRole('heading', { name: 'This device and your account have different copies' });
    const newerCloud = createSamplePreviewData();
    newerCloud.people = newerCloud.people.map((person, index) =>
      index === 0 ? { ...person, displayName: 'Newer account data' } : person
    );
    service.replace(cloudRecord(newerCloud, 4));
    const before = new Map(storage.values);

    fireEvent.click(within(view.container).getByRole('button', { name: 'Check conflict state (read-only)' }));

    expect(await screen.findByText(
      'Read-only conflict check — phase: revision-conflict; error code: none; revision match: mismatch; archive match: not-checked.'
    )).toBeTruthy();
    expect(service.saveCalls).toBe(0);
    expect([...storage.values.entries()]).toEqual([...before.entries()]);
    expect(within(view.container).queryByRole('button', { name: 'Try again' })).toBeNull();

    fireEvent.click(within(view.container).getByRole('button', { name: 'Keep this device’s copy' }));
    await waitForRevision(service, 5);
    expect(service.expectedRevisions).toEqual([4]);
    expect(service.saveCalls).toBe(1);
    view.unmount();
  });

  it('reports unexpected identity-check exceptions without exposing their details', async () => {
    const { cloudData, storage } = makeImportedConflictFixture();
    const service = backend(cloudRecord(cloudData, 3));
    let throwOnIdentityCheck = false;
    const view = render(
      <Browser
        api={service.api}
        storage={storage.storage}
        isIdentityCurrent={() => {
          if (throwOnIdentityCheck) throw new Error('synthetic private identity detail');
          return true;
        }}
      />
    );
    await screen.findByRole('heading', { name: 'This device and your account have different copies' });
    throwOnIdentityCheck = true;

    fireEvent.click(within(view.container).getByRole('button', { name: 'Check conflict state (read-only)' }));

    expect(await screen.findByText(
      'Read-only conflict check — phase: unexpected; error code: unexpected; revision match: not-checked; archive match: not-checked.'
    )).toBeTruthy();
    expect(view.container.textContent).not.toContain('synthetic private identity detail');
    expect(service.saveCalls).toBe(0);
    view.unmount();
  });

  it('rechecks the conflict revision before preserving or saving a copy', async () => {
    const { cloudData, storage } = makeImportedConflictFixture();
    const service = backend(cloudRecord(cloudData, 3));
    const view = render(<Browser api={service.api} storage={storage.storage} />);
    await screen.findByRole('heading', { name: 'This device and your account have different copies' });
    const newerCloud = createSamplePreviewData();
    newerCloud.people = newerCloud.people.map((person, index) =>
      index === 0 ? { ...person, displayName: 'Newer account data' } : person
    );
    service.replace(cloudRecord(newerCloud, 4));

    fireEvent.click(within(view.container).getByRole('button', { name: 'Keep this device’s copy' }));

    expect((await openTechnicalAlert()).textContent).toContain(
      'The account copy changed while this conflict was open. The comparison is refreshed; choose again to use the current account revision.'
    );
    expect(service.saveCalls).toBe(0);
    expect(service.record?.revision).toBe(4);
    expect(storage.values.has(`${PREVIEW_STORAGE_KEY}:account-sync-cloud-recovery`)).toBe(false);
    view.unmount();
  });

  it('creates a missing recovery archive before saving and confirms a lost save response by read-back', async () => {
    const { cloudData, storage: fixture } = makeImportedConflictFixture();
    const identity = createAuthenticatedPreviewIdentity(accountId, 1);
    if (identity.kind !== 'authenticated') throw new Error('Synthetic account identity is invalid.');
    const browserStorage = installSyntheticWindowStorage();
    const storage = browserPreviewStorage(identity);
    for (const [key, value] of fixture.values) storage.setItem(key, value);
    const cloud = cloudRecord(cloudData, 3);
    const recoveryKey = `${PREVIEW_STORAGE_KEY}:account-sync-cloud-recovery`;
    const accountRoot = `${PREVIEW_ACCOUNT_STORAGE_PREFIX}:${accountId}`;
    const browserRecoveryKey = `${accountRoot}:account-sync-cloud-recovery`;
    const otherAccountRoot = `${PREVIEW_ACCOUNT_STORAGE_PREFIX}:b0000000-0000-4000-8000-000000000002`;
    browserStorage.values.set(`${otherAccountRoot}:account-sync-cloud-recovery`, 'other-account-archive');
    const localRaw = storage.getItem(PREVIEW_STORAGE_KEY);
    let record: PreviewAccountBackupRecord | null = structuredClone(cloud);
    let saveCalls = 0;
    let expectedRevisions: number[] = [];
    let recoveryAtSave: string | null = null;
    const api: PreviewAccountBackupApi = {
      read: async () => record ? structuredClone(record) : null,
      save: async (document, expectedRevision) => {
        saveCalls += 1;
        expectedRevisions = [...expectedRevisions, expectedRevision];
        recoveryAtSave = browserStorage.values.get(browserRecoveryKey) ?? null;
        if ((record?.revision ?? 0) !== expectedRevision) {
          throw new PreviewAccountBackupError('stale', 'synthetic revision conflict');
        }
        record = {
          document: structuredClone(document),
          schemaVersion: document.schemaVersion,
          revision: expectedRevision + 1,
          updatedAt: '2026-11-06T15:00:00.000Z'
        };
        throw new Error('synthetic response lost after account save');
      }
    };
    const view = render(<Browser api={api} storage={storage} />);
    await screen.findByRole('heading', { name: 'This device and your account have different copies' });
    expect(browserStorage.values.has(browserRecoveryKey)).toBe(false);

    fireEvent.click(within(view.container).getByRole('button', { name: 'Check conflict state (read-only)' }));
    expect(await screen.findByText(
      'Read-only conflict check — phase: recovery-archive; error code: none; revision match: match; archive match: missing.'
    )).toBeTruthy();
    expect(browserStorage.values.has(browserRecoveryKey)).toBe(false);
    expect(saveCalls).toBe(0);

    fireEvent.click(within(view.container).getByRole('button', { name: 'Keep this device’s copy' }));
    expect(await screen.findByText('Saved to your account')).toBeTruthy();

    expect(saveCalls).toBe(1);
    expect(expectedRevisions).toEqual([3]);
    expect(record?.revision).toBe(4);
    expect((record?.document as { data: PreviewData }).data.people[0]?.displayName)
      .toBe('Imported local data');
    expect(recoveryAtSave).not.toBeNull();
    expect(browserStorage.values.get(browserRecoveryKey)).toBe(recoveryAtSave);
    expect(browserStorage.values.has(recoveryKey)).toBe(false);
    expect(browserStorage.values.get(accountRoot)).toBe(localRaw);
    expect(browserStorage.values.get(`${otherAccountRoot}:account-sync-cloud-recovery`))
      .toBe('other-account-archive');
    expect(JSON.parse(recoveryAtSave!)).toMatchObject({
      accountId,
      revision: 3,
      document: cloud.document,
      updatedAt: cloud.updatedAt
    });
    view.unmount();
  });

  it('classifies a silent no-op through the production browser adapter and keeps the archive missing', async () => {
    const { cloudData, storage: fixture } = makeImportedConflictFixture();
    const identity = createAuthenticatedPreviewIdentity(accountId, 1);
    if (identity.kind !== 'authenticated') throw new Error('Synthetic account identity is invalid.');
    const browserArchiveKey = `${PREVIEW_ACCOUNT_STORAGE_PREFIX}:${accountId}:account-sync-cloud-recovery`;
    const browserStorage = installSyntheticWindowStorage(browserArchiveKey);
    const storage = browserPreviewStorage(identity);
    for (const [key, value] of fixture.values) storage.setItem(key, value);
    const localRaw = storage.getItem(PREVIEW_STORAGE_KEY);
    expect(localRaw).not.toBeNull();

    const service = backend(cloudRecord(cloudData, 3));
    const view = render(<Browser api={service.api} storage={storage} />);
    await screen.findByRole('heading', { name: 'This device and your account have different copies' });

    const report = 'Read-only conflict check — phase: recovery-archive; error code: none; revision match: match; archive match: missing.';
    const readsBeforeFirstCheck = service.readCalls;
    fireEvent.click(within(view.container).getByRole('button', { name: 'Check conflict state (read-only)' }));
    await waitFor(() => expect(service.readCalls).toBe(readsBeforeFirstCheck + 1));
    expect(screen.getByText(report)).toBeTruthy();
    expect(storage.getItem(`${PREVIEW_STORAGE_KEY}:account-sync-cloud-recovery`)).toBeNull();

    fireEvent.click(within(view.container).getByRole('button', { name: 'Keep this device’s copy' }));
    expect((await openTechnicalAlert()).textContent).toContain(
      'Recovery archive read-back was missing (archive-readback-missing). No account write was attempted; no archive was visible after writing.'
    );
    expect(browserStorage.noOpWriteCount()).toBe(1);
    expect(browserStorage.values.get(browserArchiveKey)).toBeUndefined();
    expect(storage.getItem(PREVIEW_STORAGE_KEY)).toBe(localRaw);
    expect(service.saveCalls).toBe(0);

    const readsBeforeFreshCheck = service.readCalls;
    fireEvent.click(within(view.container).getByRole('button', { name: 'Check conflict state (read-only)' }));
    await waitFor(() => expect(service.readCalls).toBe(readsBeforeFreshCheck + 1));
    expect(screen.getByText(report)).toBeTruthy();
    expect(storage.getItem(`${PREVIEW_STORAGE_KEY}:account-sync-cloud-recovery`)).toBeNull();
    expect(service.saveCalls).toBe(0);
    view.unmount();
  });

  it('preserves the reviewed account revision through the authenticated archive API when browser writes silently no-op', async () => {
    const { cloudData, storage: fixture } = makeImportedConflictFixture();
    const identity = createAuthenticatedPreviewIdentity(accountId, 1);
    if (identity.kind !== 'authenticated') throw new Error('Synthetic account identity is invalid.');
    const browserArchiveKey = `${PREVIEW_ACCOUNT_STORAGE_PREFIX}:${accountId}:account-sync-cloud-recovery`;
    const browserStorage = installSyntheticWindowStorage(browserArchiveKey);
    const storage = browserPreviewStorage(identity);
    for (const [key, value] of fixture.values) storage.setItem(key, value);

    let record: PreviewAccountBackupRecord | null = structuredClone(cloudRecord(cloudData, 3));
    const archives = new Map<number, {
      document: unknown;
      schemaVersion: number;
      revision: number;
      updatedAt: string;
      preservedAt: string;
    }>();
    let recoveryWriterNoOp = true;
    const maybeSingle = vi.fn(async () => ({
      data: record
        ? {
            document: structuredClone(record.document),
            revision: record.revision,
            schema_version: record.schemaVersion,
            updated_at: record.updatedAt
          }
        : null,
      error: null
    }));
    const from = vi.fn(() => ({ select: vi.fn(() => ({ maybeSingle })) }));
    const rpc = vi.fn(async (
      functionName: string,
      parameters: Record<string, unknown>
    ) => {
      if (functionName === 'tend_preserve_preview_backup') {
        const expectedRevision = parameters.p_expected_revision as number;
        if (!record || record.revision !== expectedRevision) {
          return { data: null, error: { code: 'P0001', message: 'Stale Preview backup revision' } };
        }
        if (recoveryWriterNoOp) return { data: expectedRevision, error: null };
        if (!archives.has(expectedRevision)) {
          archives.set(expectedRevision, {
            document: structuredClone(record.document),
            schemaVersion: record.schemaVersion,
            revision: record.revision,
            updatedAt: record.updatedAt ?? '',
            preservedAt: '2026-11-06T15:00:00.000Z'
          });
        }
        return { data: expectedRevision, error: null };
      }
      if (functionName === 'tend_read_preview_backup_recovery') {
        return {
          data: structuredClone(archives.get(parameters.p_source_revision as number) ?? null),
          error: null
        };
      }
      if (functionName === 'tend_list_preview_backup_recoveries') {
        return { data: [...archives.values()].map(value => structuredClone(value)), error: null };
      }
      if (functionName === 'tend_save_preview_backup') {
        const expectedRevision = parameters.p_expected_revision as number;
        if (!record || record.revision !== expectedRevision) {
          return { data: null, error: { code: 'P0001', message: 'Stale Preview backup revision' } };
        }
        const document = parameters.p_document as PreviewAccountBackupRecord['document'];
        record = {
          document: structuredClone(document),
          schemaVersion: parameters.p_schema_version as number,
          revision: expectedRevision + 1,
          updatedAt: '2026-11-06T15:01:00.000Z'
        };
        return { data: record.revision, error: null };
      }
      return { data: null, error: { code: 'PGRST202', message: 'Unknown RPC' } };
    });
    const api = createPreviewAccountBackupApi({ from, rpc } satisfies PreviewAccountBackupSupabaseClient);
    const view = render(<Browser api={api} storage={storage} />);
    await screen.findByRole('heading', { name: 'This device and your account have different copies' });

    fireEvent.click(within(view.container).getByRole('button', { name: 'Check conflict state (read-only)' }));
    expect(await screen.findByText(
      'Read-only conflict check — phase: recovery-archive; error code: none; revision match: match; archive match: missing.'
    )).toBeTruthy();
    fireEvent.click(within(view.container).getByRole('button', { name: 'Keep this device’s copy' }));

    expect((await openTechnicalAlert()).textContent).toContain(
      'The remote recovery archive was missing after preservation (account-archive-readback-missing). No account replacement was attempted.'
    );
    expect(record?.revision).toBe(3);
    expect(archives.size).toBe(0);
    expect(rpc.mock.calls.map(([name]) => name)).not.toContain('tend_save_preview_backup');
    expect(browserStorage.noOpWriteCount()).toBe(0);
    expect(browserStorage.values.get(browserArchiveKey)).toBeUndefined();
    expect(storage.getItem(PREVIEW_STORAGE_KEY)).not.toBeNull();

    recoveryWriterNoOp = false;
    fireEvent.click(within(view.container).getByRole('button', { name: 'Keep this device’s copy' }));
    expect(await screen.findByText('Saved to your account')).toBeTruthy();
    expect(record?.revision).toBe(4);
    expect(archives.get(3)).toMatchObject({
      document: cloudRecord(cloudData, 3).document,
      schemaVersion: PREVIEW_SCHEMA_VERSION,
      revision: 3
    });
    expect(rpc.mock.calls.map(([name]) => name)).toContain('tend_preserve_preview_backup');
    expect(rpc.mock.calls.map(([name]) => name)).toContain('tend_read_preview_backup_recovery');
    expect(rpc.mock.calls.map(([name]) => name)).toContain('tend_save_preview_backup');
    expect(browserStorage.noOpWriteCount()).toBe(0);
    expect(browserStorage.values.get(browserArchiveKey)).toBeUndefined();
    expect(storage.getItem(PREVIEW_STORAGE_KEY)).not.toBeNull();
    expect(JSON.parse(storage.getItem(PREVIEW_STORAGE_KEY)!).data.people[0]?.displayName)
      .toBe('Imported local data');
    expect(archives.size).toBe(1);
    view.unmount();
  });

  it('reports an unavailable recovery-storage writer before any archive or account write', async () => {
    const { cloudData, storage: fixture } = makeImportedConflictFixture();
    const identity = createAuthenticatedPreviewIdentity(accountId, 1);
    if (identity.kind !== 'authenticated') throw new Error('Synthetic account identity is invalid.');
    const browserStorage = installSyntheticWindowStorage();
    const productionStorage = browserPreviewStorage(identity);
    for (const [key, value] of fixture.values) productionStorage.setItem(key, value);
    const storage = new Proxy(productionStorage, {
      get(target, property, receiver) {
        if (property === 'setItem') return undefined;
        return Reflect.get(target, property, receiver);
      }
    });
    const service = backend(cloudRecord(cloudData, 3));
    const view = render(<Browser api={service.api} storage={storage} />);
    await screen.findByRole('heading', { name: 'This device and your account have different copies' });

    fireEvent.click(within(view.container).getByRole('button', { name: 'Keep this device’s copy' }));

    expect((await openTechnicalAlert()).textContent).toContain(
      'Recovery storage is unavailable (storage-unavailable). No account write was attempted; existing archives were not changed.'
    );
    expect(browserStorage.values.get(`${PREVIEW_ACCOUNT_STORAGE_PREFIX}:${accountId}:account-sync-cloud-recovery`))
      .toBeUndefined();
    expect(service.saveCalls).toBe(0);
    view.unmount();
  });

  it('reports mismatched recovery read-back without attempting the account save', async () => {
    const { cloudData, storage: fixture } = makeImportedConflictFixture();
    const recoveryKey = `${PREVIEW_STORAGE_KEY}:account-sync-cloud-recovery`;
    const mismatchedRaw = '{"synthetic":"mismatched-read-back"}';
    const storage: PreviewStorage = {
      getItem: key => key === recoveryKey
        ? fixture.values.get(recoveryKey) ?? null
        : fixture.storage.getItem(key),
      setItem: (key, value) => {
        fixture.storage.setItem(key, key === recoveryKey ? mismatchedRaw : value);
      }
    };
    const service = backend(cloudRecord(cloudData, 3));
    const view = render(<Browser api={service.api} storage={storage} />);
    await screen.findByRole('heading', { name: 'This device and your account have different copies' });

    fireEvent.click(within(view.container).getByRole('button', { name: 'Keep this device’s copy' }));

    expect((await openTechnicalAlert()).textContent).toContain(
      'Recovery archive read-back mismatched (archive-readback-mismatch). No account write was attempted; do not clear or replace any archive.'
    );
    expect(fixture.values.get(recoveryKey)).toBe(mismatchedRaw);
    expect(service.saveCalls).toBe(0);
    view.unmount();
  });

  it('preserves a matching existing account recovery archive byte-for-byte before saving', async () => {
    const { cloudData, storage } = makeImportedConflictFixture();
    const cloud = cloudRecord(cloudData, 3);
    const service = backend(cloud);
    const recoveryKey = `${PREVIEW_STORAGE_KEY}:account-sync-cloud-recovery`;
    const priorRecovery = JSON.stringify({
      accountId,
      revision: cloud.revision,
      document: cloud.document,
      updatedAt: cloud.updatedAt,
      preservedAt: '2026-10-01T00:00:00.000Z'
    });
    storage.values.set(recoveryKey, priorRecovery);
    const view = render(<Browser api={service.api} storage={storage.storage} />);
    await screen.findByRole('heading', { name: 'This device and your account have different copies' });

    fireEvent.click(within(view.container).getByRole('button', { name: 'Keep this device’s copy' }));
    await waitForRevision(service, 4);

    expect(service.expectedRevisions).toEqual([3]);
    expect(storage.values.get(recoveryKey)).toBe(priorRecovery);
    expect((service.record?.document as { data: PreviewData }).data.people[0]?.displayName)
      .toBe('Imported local data');
    expect(await screen.findByText('Saved to your account')).toBeTruthy();
    view.unmount();
  });

  it('leaves a different existing account recovery archive untouched and skips the account save', async () => {
    const { cloudData, storage } = makeImportedConflictFixture();
    const cloud = cloudRecord(cloudData, 3);
    const service = backend(cloud);
    const recoveryKey = `${PREVIEW_STORAGE_KEY}:account-sync-cloud-recovery`;
    const priorRecovery = JSON.stringify({
      accountId,
      revision: cloud.revision,
      document: createPreviewEnvelope(createEmptyPreviewData()),
      updatedAt: cloud.updatedAt,
      preservedAt: '2026-10-01T00:00:00.000Z'
    });
    storage.values.set(recoveryKey, priorRecovery);
    const view = render(<Browser api={service.api} storage={storage.storage} />);
    await screen.findByRole('heading', { name: 'This device and your account have different copies' });

    fireEvent.click(within(view.container).getByRole('button', { name: 'Keep this device’s copy' }));

    expect((await openTechnicalAlert()).textContent).toContain(
      'The new account recovery copy could not be verified. Existing recovery copies were kept; no account write was attempted.'
    );
    expect(service.saveCalls).toBe(0);
    expect(service.record?.revision).toBe(3);
    expect(storage.values.get(recoveryKey)).toBe(priorRecovery);
    view.unmount();
  });

  it.each(['success', 'quota', 'mismatched readback', 'lost save response', 'stale save'])('preserves old and new sync copies with %s', async mode => {
    const { cloudData, storage } = makeImportedConflictFixture();
    const cloud = cloudRecord(cloudData, 3);
    const service = backend(cloud);
    const recoveryKey = `${PREVIEW_STORAGE_KEY}:account-sync-cloud-recovery`;
    const oldRaw = JSON.stringify({ accountId, revision: 2,
      document: createPreviewEnvelope(createEmptyPreviewData()), updatedAt: cloud.updatedAt });
    storage.values.set(recoveryKey, oldRaw);
    const immutable = new Map<string, string>([['account:other:sync-recovery:1', 'other account copy']]);
    vi.spyOn(IndexedDbPreviewImmutableRecoveryArchive.prototype, 'getAll').mockImplementation(async prefix =>
      [...immutable].filter(([key]) => key.startsWith(prefix)).map(([key, raw]) => ({ key, raw })));
    vi.spyOn(IndexedDbPreviewImmutableRecoveryArchive.prototype, 'addIfAbsent').mockImplementation(async (key, raw) => {
      if (mode === 'quota') throw new DOMException('synthetic quota', 'QuotaExceededError');
      if (immutable.has(key)) return 'exists';
      immutable.set(key, raw);
      return 'added';
    });
    vi.spyOn(IndexedDbPreviewImmutableRecoveryArchive.prototype, 'get').mockImplementation(async key =>
      mode === 'mismatched readback' ? oldRaw : immutable.get(key) ?? null);
    const backendSave = service.api.save;
    const saveSpy = vi.spyOn(service.api, 'save').mockImplementation(async (document, revision) => {
      expect(storage.values.get(recoveryKey)).toBe(oldRaw);
      expect([...immutable.values()].some(raw => raw.includes('"revision":3'))).toBe(true);
      if (mode === 'stale save') throw new PreviewAccountBackupError('stale', 'synthetic stale');
      const result = await backendSave(document, revision);
      if (mode === 'lost save response') throw new Error('synthetic lost response');
      return result;
    });
    const view = render(<Browser api={service.api} storage={storage.storage} />);
    await screen.findByRole('heading', { name: 'This device and your account have different copies' });
    fireEvent.click(within(view.container).getByRole('button', { name: 'Keep this device’s copy' }));
    if (mode === 'success' || mode === 'lost save response') {
      expect(await screen.findByText('Saved to your account')).toBeTruthy();
      expect(service.record?.revision).toBe(4);
      expect(saveSpy).toHaveBeenCalledTimes(1);
    } else {
      await openTechnicalAlert();
      expect(service.record?.revision).toBe(3);
      if (mode !== 'stale save') expect(saveSpy).not.toHaveBeenCalled();
    }
    expect(storage.values.get(recoveryKey)).toBe(oldRaw);
    expect(immutable.get('account:other:sync-recovery:1')).toBe('other account copy');
    if (mode !== 'quota') expect(immutable.has(`account:${accountId}:sync-recovery:3`)).toBe(true);
    view.unmount();
  });

  it('reports a recovery-archive failure without exposing details or writing to the account', async () => {
    const { cloudData, storage } = makeImportedConflictFixture();
    const service = backend(cloudRecord(cloudData, 3));
    const recoveryKey = `${PREVIEW_STORAGE_KEY}:account-sync-cloud-recovery`;
    const failingStorage: PreviewStorage = {
      getItem: key => storage.storage.getItem(key),
      setItem: (key, value) => {
        if (key === recoveryKey) throw new Error('synthetic private storage detail');
        storage.storage.setItem(key, value);
      }
    };
    const view = render(<Browser api={service.api} storage={failingStorage} />);
    await screen.findByRole('heading', { name: 'This device and your account have different copies' });

    fireEvent.click(within(view.container).getByRole('button', { name: 'Keep this device’s copy' }));

    expect((await openTechnicalAlert()).textContent).toContain(
      'The recovery archive write failed (archive-write-failed). No account write was attempted; the archive may have been created. Do not clear it.'
    );
    expect(view.container.textContent).not.toContain('synthetic private storage detail');
    expect(service.saveCalls).toBe(0);
    expect(service.record?.revision).toBe(3);
    expect(storage.values.has(recoveryKey)).toBe(false);
    view.unmount();
  });

  it('reports an unconfirmed account save when read-back fails without retrying it', async () => {
    const { cloudData, storage } = makeImportedConflictFixture();
    const service = backend(cloudRecord(cloudData, 3));
    let saveCalls = 0;
    let failReadBack = false;
    const api: PreviewAccountBackupApi = {
      read: async () => {
        if (failReadBack) throw new Error('synthetic private account response');
        return service.api.read();
      },
      save: async () => {
        saveCalls += 1;
        failReadBack = true;
        throw new Error('synthetic private save response');
      }
    };
    const view = render(<Browser api={api} storage={storage.storage} />);
    await screen.findByRole('heading', { name: 'This device and your account have different copies' });

    fireEvent.click(within(view.container).getByRole('button', { name: 'Keep this device’s copy' }));

    expect((await openTechnicalAlert()).textContent).toContain(
      'The account save may have completed, but its result could not be confirmed. Check the account status before retrying; no automatic retry was made.'
    );
    expect(view.container.textContent).not.toContain('synthetic private');
    expect(saveCalls).toBe(1);
    expect(service.record?.revision).toBe(3);
    expect(storage.values.has(`${PREVIEW_STORAGE_KEY}:account-sync-cloud-recovery`)).toBe(true);
    view.unmount();
  });

  it('distinguishes a confirmed account save from failed local sync bookkeeping', async () => {
    const { cloudData, storage } = makeImportedConflictFixture();
    const service = backend(cloudRecord(cloudData, 3));
    const syncMetadataKey = `${PREVIEW_STORAGE_KEY}:account-sync-state`;
    const failingStorage: PreviewStorage = {
      getItem: key => storage.storage.getItem(key),
      setItem: (key, value) => {
        if (key === syncMetadataKey) throw new Error('synthetic private metadata detail');
        storage.storage.setItem(key, value);
      }
    };
    const view = render(<Browser api={service.api} storage={failingStorage} />);
    await screen.findByRole('heading', { name: 'This device and your account have different copies' });

    fireEvent.click(within(view.container).getByRole('button', { name: 'Keep this device’s copy' }));

    expect((await openTechnicalAlert()).textContent).toContain(
      'The account copy was confirmed, but local recovery or sync bookkeeping could not be completed.'
    );
    expect(view.container.textContent).not.toContain('synthetic private metadata detail');
    expect(service.saveCalls).toBe(1);
    expect(service.record?.revision).toBe(4);
    expect((service.record?.document as { data: PreviewData }).data.people[0]?.displayName)
      .toBe('Imported local data');
    view.unmount();
  });

  it('does not upload imported data automatically when the account has no document yet', async () => {
    const importedData = createSamplePreviewData();
    importedData.people = importedData.people.map((person, index) =>
      index === 0 ? { ...person, displayName: 'Imported without cloud document' } : person
    );
    const storage = makeStorage(importedData);
    const importedRaw = storage.values.get(PREVIEW_STORAGE_KEY)!;
    const sourceRaw = JSON.stringify(createPreviewEnvelope(importedData));
    expect(writePreview(storage.storage, importedData, importedRaw, {
      currentDate,
      importSourceRaw: sourceRaw,
      operation: 'import'
    }).kind).toBe('saved');
    const service = backend();
    const view = render(<Browser api={service.api} storage={storage.storage} />);

    expect((await screen.findAllByText(/Imported Preview data is saved on this device/)).length).toBeGreaterThan(0);
    await new Promise(resolve => setTimeout(resolve, 1000));
    expect(service.saveCalls).toBe(0);
    expect(service.record).toBeNull();
    expect(storage.values.get(PREVIEW_STORAGE_KEY)).toBe(importedRaw);
    view.unmount();
  });

  it('keeps imported data local and pending when cloud reads fail', async () => {
    const importedData = createSamplePreviewData();
    importedData.people = importedData.people.map((person, index) =>
      index === 0 ? { ...person, displayName: 'Offline imported data' } : person
    );
    const storage = makeStorage(importedData);
    const importedRaw = storage.values.get(PREVIEW_STORAGE_KEY)!;
    const sourceRaw = JSON.stringify(createPreviewEnvelope(importedData));
    expect(writePreview(storage.storage, importedData, importedRaw, {
      currentDate,
      importSourceRaw: sourceRaw,
      operation: 'import'
    }).kind).toBe('saved');
    const api: PreviewAccountBackupApi = {
      read: vi.fn(async () => { throw new Error('Synthetic cloud unavailable'); }),
      save: vi.fn(async () => 1)
    };
    const view = render(<Browser api={api} storage={storage.storage} />);

    expect((await screen.findAllByText(/Sync failed during cloud download/i)).length).toBeGreaterThan(0);
    expect(screen.queryByText('Synthetic cloud unavailable')).toBeNull();
    expect(api.save).not.toHaveBeenCalled();
    expect(storage.values.get(PREVIEW_STORAGE_KEY)).toBe(importedRaw);
    expect(loadPreviewImportSyncGuard(storage.storage)).toMatchObject({
      kind: 'loaded',
      guard: { kind: 'pending', importedRaw }
    });
    view.unmount();
  });

  it('applies account data over a persisted unchanged default when sync metadata is absent', async () => {
    const accountData = createSamplePreviewData();
    const service = backend(cloudRecord(accountData, 4));
    const emptyData = createEmptyPreviewData();
    const storage = makeStorage(emptyData);
    const raw = storage.values.get(PREVIEW_STORAGE_KEY)!;
    const parsed = parsePreviewBackup(raw, currentDate);
    expect(parsed.valid).toBe(true);
    if (!parsed.valid) throw new Error('Empty default fixture must validate.');
    const localIsPristine = isPreviewDataPristine(parsed.envelope.data, createEmptyPreviewData());
    expect(localIsPristine).toBe(true);
    const view = render(
      <Browser
        api={service.api}
        storage={storage.storage}
        initialData={emptyData}
        localIsPristine={localIsPristine}
      />
    );

    await waitFor(() => expect(view.container.querySelector('[data-testid="person-name"]')?.textContent)
      .toBe(accountData.people[0]?.displayName));
    expect(service.saveCalls).toBe(0);
    expect(service.record?.revision).toBe(4);
    expect(storage.values.get(PREVIEW_CLOUD_RESTORE_RECOVERY_KEY)).toContain('"data"');
    expect(storage.values.get(PREVIEW_CLOUD_RESTORE_RECOVERY_KEY)).toContain('"people":[]');
    expect(screen.getAllByText('Saved to your account').length).toBeGreaterThan(0);
    view.unmount();
  });

  it('loads populated legacy Prayer data into a clean device, edits it, and reloads the original device', async () => {
    const seedData = createEmptyPreviewData();
    seedData.people = [
      { id: 'avery', displayName: 'Avery' },
      { id: 'morgan', displayName: 'Morgan' }
    ];
    seedData.personDetails = [{
      personId: 'avery',
      relationshipLabel: 'Synthetic friend',
      birthday: { monthDay: '05-02', year: 1990 },
      connectionStyle: 'qt',
      photoDataUrl: 'data:image/jpeg;base64,/9j/2Q=='
    }];
    seedData.savedRhythms = [{
      id: 'user-rhythm-00000000-0000-4000-8000-000000000001',
      title: 'Synthetic strength Rhythm',
      cadence: 'Daily',
      timeLabel: 'Morning',
      personIds: ['avery'],
      categoryIds: ['health'],
      schedule: { frequency: 'daily' },
      scoring: {
        trackingStartDate: '2026-10-01',
        timeZone: 'UTC',
        scheduleHistory: [{
          kind: 'scheduled',
          id: 'sync-strength-season',
          startDate: '2026-10-01',
          schedule: { frequency: 'daily' },
          timeOfDay: 'morning',
          paletteToken: 'fern'
        }]
      },
      createdLocalDate: '2026-10-01',
      createdTimeZone: 'UTC',
      primaryFoundationId: 'health-strength',
      secondaryFoundationIds: [],
      healthLogCapability: 'workout'
    }];
    seedData.datedRhythmCompletions = [{
      id: 'sync-strength-completion',
      rhythmId: 'user-rhythm-00000000-0000-4000-8000-000000000001',
      effectiveDate: '2026-11-05',
      localTime: '08:00',
      timeZone: 'UTC',
      completedAt: '2026-11-05T08:00:00.000Z',
      recordedAt: '2026-11-05T08:00:00.000Z',
      memory: 'Synthetic completion'
    }];
    seedData.rhythmHistoryIds = ['user-rhythm-00000000-0000-4000-8000-000000000001'];
    seedData.categoryPreferences = {
      ...seedData.categoryPreferences,
      marriage: false,
      dating: true
    };
    const savedEnvelopeData = createPreviewEnvelope(seedData).data;
    seedData.prayerRequests = [{
      id: 'legacy-prayer',
      personId: 'avery',
      sharedWith: ['morgan'],
      title: 'Synthetic legacy request',
      status: 'active',
      schedule: { frequency: 'weekly', weekdays: [1, 3], weeklyMode: 'select-days' },
      timeOfDay: 'evening',
      createdAt: '2026-11-01T12:00:00.000Z',
      updatedAt: '2026-11-05T12:00:00.000Z',
      prayerLogs: [{
        id: 'legacy-prayer-log',
        prayedAt: '2026-11-04T12:00:00.000Z',
        notes: 'Synthetic history only'
      }]
    }];
    const expectedStrengthHealth = strengthCategoryHealth(seedData);
    expect(expectedStrengthHealth).not.toBeNull();
    let canonicalState = mergePrayerRequestsIntoClassicState({
      people: [
        { id: 'avery', name: 'Avery' },
        { id: 'morgan', name: 'Morgan' }
      ],
      prayers: [],
      tasks: [{ id: 'keep-task', title: 'Unrelated' }]
    }, createPreviewEnvelope(seedData));
    const classicPrayer = (canonicalState.prayers as Array<Record<string, unknown>>)[0]!;
    classicPrayer.sharedWith = ['avery', 'morgan'];
    classicPrayer.unknownPrayerField = { preserve: true };
    canonicalState.unrelatedAccountField = { preserve: true };
    const originalCanonicalState = structuredClone(canonicalState);
    let revision = 6;
    const from = vi.fn(() => ({
      select: vi.fn(() => ({
        maybeSingle: vi.fn(async () => ({
          data: {
            state: structuredClone(canonicalState),
            schema_version: 1,
            revision,
            updated_at: '2026-11-05T12:00:00.000Z'
          },
          error: null
        }))
      }))
    }));
    const rpc = vi.fn(async (_functionName: string, parameters: {
      p_state: Record<string, unknown>;
      p_expected_revision: number;
      p_schema_version: number;
    }) => {
      if (parameters.p_expected_revision !== revision) {
        return { data: null, error: { code: '40001', message: 'Stale revision' } };
      }
      canonicalState = structuredClone(parameters.p_state);
      revision += 1;
      return {
        data: [{ revision, updated_at: '2026-11-06T14:00:00.000Z' }],
        error: null
      };
    });
    const api = createCanonicalAccountApi({
      from,
      rpc
    } satisfies CanonicalAccountSupabaseClient, () => currentDate);
    const initialCloud = await api.read();
    expect(initialCloud).not.toBeNull();
    const validated = validatePreviewAccountBackup(initialCloud!, currentDate);
    expect(validated.envelope.data.prayerRequests[0]?.sharedWith).toEqual(['morgan']);

    const originalDevice = makeStorage(validated.envelope.data);
    originalDevice.values.set(`${PREVIEW_STORAGE_KEY}:account-sync-state`, JSON.stringify({
      accountId,
      revision: initialCloud!.revision,
      syncedEnvelope: validated.envelope,
      syncedAt: initialCloud!.updatedAt
    }));
    const original = render(
      <Browser api={api} storage={originalDevice.storage} initialData={createEmptyPreviewData()} />
    );
    await screen.findByText('Saved to your account');
    expect(screen.getByTestId('prayer-title').textContent).toBe('Synthetic legacy request');
    original.unmount();

    const secondDevice = makeStorage(createEmptyPreviewData());
    const fresh = render(
      <Browser
        api={api}
        storage={secondDevice.storage}
        initialData={createEmptyPreviewData()}
        localIsPristine
      />
    );
    await screen.findByText('Saved to your account');
    expect(screen.getByTestId('prayer-title').textContent).toBe('Synthetic legacy request');
    const beforeEdit = parsePreviewBackup(
      secondDevice.values.get(PREVIEW_STORAGE_KEY)!,
      currentDate
    );
    expect(beforeEdit.valid).toBe(true);
    if (!beforeEdit.valid) throw new Error('Fresh-device legacy Prayer fixture did not validate.');
    expect(beforeEdit.envelope.data.personDetails).toEqual(seedData.personDetails);
    expect(beforeEdit.envelope.data.savedRhythms).toEqual(savedEnvelopeData.savedRhythms);
    expect(beforeEdit.envelope.data.datedRhythmCompletions).toEqual(seedData.datedRhythmCompletions);
    expect(beforeEdit.envelope.data.rhythmHistoryIds).toEqual(seedData.rhythmHistoryIds);
    expect(beforeEdit.envelope.data.categoryPreferences).toEqual(seedData.categoryPreferences);
    expect(peopleWithSavedPhotos(
      beforeEdit.envelope.data.people,
      beforeEdit.envelope.data.personDetails
    )[0]?.avatarUrl).toBe('data:image/jpeg;base64,/9j/2Q==');
    expect(strengthCategoryHealth(beforeEdit.envelope.data)).toBe(expectedStrengthHealth);
    expect(beforeEdit.envelope.data.prayerRequests[0]).toMatchObject({
      sharedWith: ['morgan'],
      schedule: { frequency: 'weekly', weekdays: [1, 3], weeklyMode: 'select-days' },
      prayerLogs: [{
        id: 'legacy-prayer-log',
        prayedAt: '2026-11-04T12:00:00.000Z',
        notes: 'Synthetic history only'
      }]
    });
    expect(rpc).not.toHaveBeenCalled();
    expect(canonicalState).toEqual(originalCanonicalState);

    fireEvent.click(screen.getByRole('button', { name: 'Edit Prayer on this device' }));
    await waitFor(() => expect(revision).toBe(7), { timeout: 5000 });
    expect(rpc).toHaveBeenCalledOnce();
    expect(canonicalState.prayers).toMatchObject([{
      id: 'legacy-prayer',
      personId: 'avery',
      sharedWith: ['avery', 'morgan'],
      unknownPrayerField: { preserve: true },
      prayerLogs: [Date.parse('2026-11-04T12:00:00.000Z')]
    }]);
    expect(canonicalState.tasks).toEqual([{ id: 'keep-task', title: 'Unrelated' }]);
    expect(canonicalState.unrelatedAccountField).toEqual({ preserve: true });
    fresh.unmount();

    const originalReload = render(
      <Browser api={api} storage={originalDevice.storage} initialData={createEmptyPreviewData()} />
    );
    await waitFor(() => expect(screen.getByTestId('prayer-title').textContent)
      .toBe('Edited on second device'));
    const reloaded = parsePreviewBackup(
      originalDevice.values.get(PREVIEW_STORAGE_KEY)!,
      currentDate
    );
    expect(reloaded.valid).toBe(true);
    if (!reloaded.valid) throw new Error('Original-device reload did not validate.');
    expect(reloaded.envelope.data.people.map(person => person.id)).toEqual(['avery', 'morgan']);
    expect(reloaded.envelope.data.personDetails).toEqual(seedData.personDetails);
    expect(reloaded.envelope.data.savedRhythms).toEqual(savedEnvelopeData.savedRhythms);
    expect(reloaded.envelope.data.datedRhythmCompletions).toEqual(seedData.datedRhythmCompletions);
    expect(reloaded.envelope.data.rhythmHistoryIds).toEqual(seedData.rhythmHistoryIds);
    expect(reloaded.envelope.data.categoryPreferences).toEqual(seedData.categoryPreferences);
    expect(strengthCategoryHealth(reloaded.envelope.data)).toBe(expectedStrengthHealth);
    expect(reloaded.envelope.data.prayerRequests[0]).toMatchObject({
      title: 'Edited on second device',
      sharedWith: ['morgan'],
      schedule: { frequency: 'weekly', weekdays: [1, 3], weeklyMode: 'select-days' },
      prayerLogs: [{
        id: 'legacy-prayer-log',
        prayedAt: '2026-11-04T12:00:00.000Z',
        notes: 'Synthetic history only'
      }]
    });
    expect(revision).toBe(7);
    originalReload.unmount();
  });

  it('does not initialize a clean device or write when canonical Prayer references are unresolved', async () => {
    const canonicalState = {
      people: [{ id: 'avery', name: 'Avery' }],
      prayers: [{
        id: 'orphan-prayer',
        personId: 'avery',
        sharedWith: ['missing-person'],
        text: 'Synthetic unresolved request',
        added: '2026-11-01',
        freq: 'daily',
        prayerLogs: [Date.parse('2026-11-04T12:00:00.000Z')]
      }],
      tasks: [{ id: 'keep-task', title: 'Unrelated' }]
    };
    const originalCanonicalState = structuredClone(canonicalState);
    const rpc = vi.fn(async () => ({ data: null, error: null }));
    const from = vi.fn(() => ({
      select: vi.fn(() => ({
        maybeSingle: vi.fn(async () => ({
          data: {
            state: canonicalState,
            schema_version: 1,
            revision: 3,
            updated_at: '2026-11-05T12:00:00.000Z'
          },
          error: null
        }))
      }))
    }));
    const api = createCanonicalAccountApi({
      from,
      rpc
    } satisfies CanonicalAccountSupabaseClient);
    const cleanDevice = makeStorage();
    const view = render(
      <Browser
        api={api}
        storage={cleanDevice.storage}
        initialData={createEmptyPreviewData()}
        localIsPristine
      />
    );

    expect((await screen.findAllByText(/Account data failed validation and was not applied/i)).length)
      .toBeGreaterThan(0);
    expect(cleanDevice.values.has(PREVIEW_STORAGE_KEY)).toBe(false);
    expect(cleanDevice.values.has(PREVIEW_CLOUD_RESTORE_RECOVERY_KEY)).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
    expect(canonicalState).toEqual(originalCanonicalState);
    view.unmount();
  });

  it('keeps an unchanged local Person and Prayer when the canonical account is reloaded', async () => {
    const data = createEmptyPreviewData();
    data.people = [
      { id: 'avery', displayName: 'Avery' },
      { id: 'beta-test', displayName: 'Beta Test' }
    ];
    data.prayerRequests = [{
      id: 'test-prayer',
      personId: 'beta-test',
      title: 'Test Prayer',
      status: 'active',
      schedule: { frequency: 'daily' },
      createdAt: '2026-11-20T00:00:00.000Z',
      updatedAt: '2026-11-24T12:00:00.000Z',
      prayerLogs: [{
        id: 'test-prayer-log',
        prayedAt: '2026-11-21T12:00:00.000Z',
        notes: 'Synthetic fixture only'
      }]
    }];
    const document = createPreviewEnvelope(data);
    const canonicalState = mergePrayerRequestsIntoClassicState({
      people: [{ id: 'avery', name: 'Avery', privateField: { preserve: true } }],
      prayers: [],
      tasks: [{ id: 'keep-task', title: 'Unrelated' }]
    }, document);
    const from = vi.fn(() => ({
      select: vi.fn(() => ({
        maybeSingle: vi.fn(async () => ({
          data: {
            state: canonicalState,
            schema_version: 1,
            revision: 2,
            updated_at: '2026-11-24T12:00:00.000Z'
          },
          error: null
        }))
      }))
    }));
    const rpc = vi.fn(async () => ({
      data: [{ revision: 3, updated_at: '2026-11-24T13:00:00.000Z' }],
      error: null
    }));
    const api = createCanonicalAccountApi({
      from,
      rpc
    } satisfies CanonicalAccountSupabaseClient);
    const cloud = await api.read();
    expect(cloud?.document).toEqual(document);
    const storage = makeStorage(data);
    const localRaw = storage.values.get(PREVIEW_STORAGE_KEY);
    storage.values.set(`${PREVIEW_STORAGE_KEY}:account-sync-state`, JSON.stringify({
      accountId,
      revision: 2,
      syncedEnvelope: document,
      syncedAt: '2026-11-24T12:00:00.000Z'
    }));
    const onRestoreCall = vi.fn();

    const view = render(
      <Browser
        api={api}
        storage={storage.storage}
        initialData={data}
        onRestoreCall={onRestoreCall}
      />
    );

    await screen.findByText('Saved to your account');
    expect(onRestoreCall).not.toHaveBeenCalled();
    expect(storage.values.get(PREVIEW_STORAGE_KEY)).toBe(localRaw);
    expect(rpc).not.toHaveBeenCalled();
    expect(canonicalState.people).toEqual([
      { id: 'avery', name: 'Avery', privateField: { preserve: true } }
    ]);
    expect(canonicalState.tasks).toEqual([{ id: 'keep-task', title: 'Unrelated' }]);
    view.unmount();

    const destinationStorage = makeStorage(createEmptyPreviewData());
    const destinationRestore = vi.fn();
    const destination = render(
      <Browser
        api={api}
        storage={destinationStorage.storage}
        initialData={createEmptyPreviewData()}
        localIsPristine
        onRestoreCall={destinationRestore}
      />
    );
    await screen.findByText('Saved to your account');
    const restoredRaw = destinationStorage.values.get(PREVIEW_STORAGE_KEY);
    expect(restoredRaw).toBeDefined();
    const restored = parsePreviewBackup(restoredRaw!, currentDate);
    expect(restored.valid).toBe(true);
    if (!restored.valid) throw new Error('Canonical account reload fixture must validate.');
    expect(restored.envelope.data.people).toContainEqual({ id: 'beta-test', displayName: 'Beta Test' });
    expect(restored.envelope.data.prayerRequests).toMatchObject([{
      id: 'test-prayer',
      personId: 'beta-test',
      schedule: { frequency: 'daily' },
      prayerLogs: [{
        id: 'test-prayer-log',
        prayedAt: '2026-11-21T12:00:00.000Z',
        notes: 'Synthetic fixture only'
      }]
    }]);
    expect(destinationRestore).toHaveBeenCalledOnce();
    expect(rpc).not.toHaveBeenCalled();
    destination.unmount();
  });

  it('keeps a non-default local edit in conflict when sync metadata is absent', async () => {
    const accountData = createSamplePreviewData();
    const service = backend(cloudRecord(accountData, 4));
    const editedData = createEmptyPreviewData();
    editedData.goals = [{
      id: 'sample-goal-1',
      title: 'OFFLINE TEST ONLY — 4198 — 2026-11-09',
      currency: 'USD',
      direction: 'increase',
      startingBalanceMinor: 0,
      startDate: '2026-11-09',
      targetBalanceMinor: 100,
      targetDate: '2026-11-10',
      checkIns: [],
      correctionHistory: []
    }];
    const localIsPristine = isPreviewDataPristine(editedData, createEmptyPreviewData());
    expect(localIsPristine).toBe(false);
    const storage = makeStorage(editedData);
    const localRaw = storage.values.get(PREVIEW_STORAGE_KEY);
    const view = render(
      <Browser
        api={service.api}
        storage={storage.storage}
        initialData={editedData}
        localIsPristine={localIsPristine}
      />
    );

    await screen.findByRole('heading', { name: 'This device and your account have different copies' });
    expect(service.saveCalls).toBe(0);
    expect(service.record?.revision).toBe(4);
    expect(storage.values.get(PREVIEW_STORAGE_KEY)).toBe(localRaw);
    expect((service.record?.document as { data: PreviewData }).data.people).toHaveLength(accountData.people.length);
    view.unmount();
  });

  it('uploads only after checking an empty cloud, then applies newer cloud edits on another browser', async () => {
    const service = backend();
    const sourceStorage = makeStorage(createSamplePreviewData());
    const destinationStorage = makeStorage();
    const source = render(<Browser api={service.api} storage={sourceStorage.storage} />);
    await waitForRevision(service, 1);
    expect(screen.getAllByText('Saved to your account').length).toBeGreaterThan(0);

    const destination = render(
      <Browser api={service.api} storage={destinationStorage.storage} initialData={createEmptyPreviewData()} />
    );
    await waitFor(() => expect(destination.container.querySelector('[data-testid="person-name"]')?.textContent)
      .toBe(createSamplePreviewData().people[0]?.displayName));

    fireEvent.click(within(source.container).getByRole('button', { name: 'Edit this device' }));
    await waitForRevision(service, 2);
    expect(sourceStorage.values.get(PREVIEW_STORAGE_KEY)).toContain('Device edit');

    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    await waitFor(() => expect(destination.container.querySelector('[data-testid="person-name"]')?.textContent)
      .toBe('Device edit'));
    expect(destinationStorage.values.get(PREVIEW_STORAGE_KEY)).toContain('Device edit');
    expect(service.saveCalls, `CAS revisions: ${service.expectedRevisions.join(', ')}; people: ${service.savedPeople.join(' | ')}`).toBe(2);
    expect(service.record?.revision).toBe(2);
    destination.unmount();
    source.unmount();
  });

  it('round-trips saved warmup preferences through account sync and a second browser', async () => {
    const data = createSamplePreviewData();
    data.strength = {
      ...data.strength,
      savedWorkouts: [{
        id: 'synthetic-warmup-account-routine',
        name: 'Synthetic account routine',
        muscleIds: ['chest'],
        sharedWith: [],
        includeWarmup: false,
        warmupDurationMinutes: 10,
        exercises: [{
          id: 'synthetic-warmup-account-exercise',
          name: 'Bench Press',
          muscleIds: ['chest'],
          equipment: 'Barbell',
          loadMeaning: 'total',
          restDurationSeconds: 60,
          sets: [{ id: 'synthetic-warmup-account-set', targetReps: 8 }]
        }]
      }]
    };
    const savedWorkout = data.strength.savedWorkouts[0]!;
    const session = createStrengthGuidedSession({ ...savedWorkout, includeWarmup: true }, {
      id: 'synthetic-active-warmup-session',
      date: currentDate,
      startedAt: '2026-11-06T12:00:00.000Z',
      timeZone: 'UTC'
    });
    if (!session.valid) throw new Error(session.error);
    const runningSession = startStrengthWarmupTimer(session.session, '2026-11-06T12:00:00.000Z');
    if (!runningSession.valid) throw new Error(runningSession.error);
    data.strength = { ...data.strength, guidedSessionDraft: runningSession.session };
    const service = backend(cloudRecord(data));
    const sourceStorage = makeStorage(data);
    const destinationStorage = makeStorage();
    const source = render(<Browser api={service.api} storage={sourceStorage.storage} initialData={data} />);
    await waitFor(() => expect(screen.getByTestId('strength-warmup').textContent).toBe('false:10'));

    fireEvent.click(within(source.container).getByRole('button', { name: 'Edit warmup configuration' }));
    await waitForRevision(service, 2);
    const savedData = (service.record?.document as { data: PreviewData }).data;
    expect(savedData.strength.savedWorkouts[0]).toMatchObject({
      includeWarmup: true,
      warmupDurationMinutes: 15
    });
    expect(savedData.strength.guidedSessionDraft).toMatchObject({
      currentItem: 'warmup',
      warmupDurationMinutes: 10,
      warmupTimer: { status: 'running', deadlineAt: '2026-11-06T12:10:00.000Z' }
    });

    const destination = render(
      <Browser api={service.api} storage={destinationStorage.storage} initialData={createEmptyPreviewData()} />
    );
    await waitFor(() => expect(destination.container.querySelector('[data-testid="strength-warmup"]')
      ?.textContent).toBe('true:15'));
    expect(destination.container.querySelector('[data-testid="guided-warmup"]')?.textContent)
      .toBe('warmup:running:2026-11-06T12:10:00.000Z');
    expect(destinationStorage.values.get(PREVIEW_STORAGE_KEY)).toContain('"warmupDurationMinutes":15');
    destination.unmount();
    source.unmount();
  });

  it('does not retry a P0001 stale sync write and keeps both versions for a choice', async () => {
    const localData = createSamplePreviewData();
    const cloudData = createSamplePreviewData();
    const service = backend(cloudRecord(localData, 1));
    let staleWrites = 0;
    const api: PreviewAccountBackupApi = {
      read: () => service.api.read(),
      save: async () => {
        staleWrites += 1;
        const competingCloud = {
          ...cloudData,
          people: cloudData.people.map(person =>
            person.id === cloudData.people[0]?.id
              ? { ...person, displayName: 'Competing account edit' }
              : person
          )
        };
        service.replace(cloudRecord(competingCloud, 2));
        throw new PreviewAccountBackupError('stale', 'Stale Preview backup revision');
      }
    };
    const storage = makeStorage(localData);
    const view = render(<Browser api={api} storage={storage.storage} />);
    await screen.findAllByText('Saved to your account');

    fireEvent.click(view.getByRole('button', { name: 'Edit this device' }));
    await screen.findByRole('heading', { name: 'This device and your account have different copies' });

    expect(staleWrites).toBe(1);
    expect(service.record?.revision).toBe(2);
    expect((service.record?.document as { data: PreviewData }).data.people[0]?.displayName)
      .toBe('Competing account edit');
    expect(storage.values.get(PREVIEW_STORAGE_KEY)).toContain('Device edit');
    view.unmount();
  });

  it('coordinates manual backup with sync until its explicit replacement confirmation', async () => {
    const deviceData = createSamplePreviewData();
    deviceData.people = deviceData.people.map(person =>
      person.id === deviceData.people[0]?.id
        ? { ...person, displayName: 'Device version' }
        : person
    );
    const accountData = createSamplePreviewData();
    accountData.people = accountData.people.map(person =>
      person.id === accountData.people[0]?.id
        ? { ...person, displayName: 'Account version' }
        : person
    );
    const service = backend(cloudRecord(accountData, 2));
    const storage = makeStorage(deviceData);
    const view = render(<Browser api={service.api} storage={storage.storage} />);
    await screen.findByRole('heading', { name: 'This device and your account have different copies' });

    fireEvent.click(screen.getByText('Backup & recovery'));
    await openAdvancedRecovery();
    fireEvent.click(view.getByRole('button', { name: /Save this device’s copy to account/ }));
    await screen.findByRole('heading', { name: 'Replace account copy?' });
    expect(service.saveCalls).toBe(0);
    await act(async () => window.dispatchEvent(new Event('focus')));
    expect(service.saveCalls).toBe(0);

    fireEvent.click(screen.getByRole('button', { name: 'Replace account copy' }));
    await waitForRevision(service, 3);
    expect((service.record?.document as { data: PreviewData }).data.people[0]?.displayName)
      .toBe('Device version');
    view.unmount();
  });

  it('coordinates manual restore and preserves the device copy until confirmation', async () => {
    const deviceData = createSamplePreviewData();
    deviceData.people = deviceData.people.map(person =>
      person.id === deviceData.people[0]?.id
        ? { ...person, displayName: 'Device version' }
        : person
    );
    const accountData = createSamplePreviewData();
    accountData.people = accountData.people.map(person =>
      person.id === accountData.people[0]?.id
        ? { ...person, displayName: 'Account version' }
        : person
    );
    const service = backend(cloudRecord(accountData, 2));
    const storage = makeStorage(deviceData);
    const deviceRaw = storage.values.get(PREVIEW_STORAGE_KEY);
    const view = render(<Browser api={service.api} storage={storage.storage} />);
    await screen.findByRole('heading', { name: 'This device and your account have different copies' });

    fireEvent.click(screen.getByText('Backup & recovery'));
    await openAdvancedRecovery();
    fireEvent.click(view.getByRole('button', { name: /Replace this device’s data with account copy/ }));
    await screen.findByRole('heading', { name: 'Replace this device’s data?' });
    expect(storage.values.get(PREVIEW_STORAGE_KEY)).toBe(deviceRaw);
    await act(async () => window.dispatchEvent(new Event('focus')));
    expect(storage.values.get(PREVIEW_STORAGE_KEY)).toBe(deviceRaw);

    fireEvent.click(screen.getByRole('button', { name: 'Replace this device’s data' }));
    await waitFor(() => expect(view.getByTestId('person-name').textContent).toBe('Account version'));
    expect(storage.values.get(PREVIEW_STORAGE_KEY)).not.toBe(deviceRaw);
    expect(storage.values.get(PREVIEW_CLOUD_RESTORE_RECOVERY_KEY)).toBe(deviceRaw);
    expect(service.record?.revision).toBe(2);
    view.unmount();
  });

  it('restores a validated account copy over an invalid device source without losing history or uploading it', async () => {
    const invalidDeviceData = brokenLowerBodyWorkoutData();
    const storage = makeStorage(invalidDeviceData);
    const invalidDeviceRaw = storage.values.get(PREVIEW_STORAGE_KEY);
    if (!invalidDeviceRaw) throw new Error('Synthetic invalid device source is missing.');
    const unrelatedRecoveryArchive = '{"preserve":"synthetic unrelated recovery archive"}';
    storage.values.set(PREVIEW_CLOUD_RESTORE_RECOVERY_KEY, invalidDeviceRaw);
    storage.values.set(PREVIEW_STRENGTH_REPAIR_RECOVERY_KEY, unrelatedRecoveryArchive);
    const accountData = repairedAccountWithHistory(currentDate);
    const accountRecord = cloudRecord(accountData, 5);
    expect(validatePreviewAccountBackup(accountRecord, currentDate).data).toEqual(accountData);
    const unarchivedStorage = makeStorage(invalidDeviceData);
    const unarchivedRaw = unarchivedStorage.values.get(PREVIEW_STORAGE_KEY);
    if (!unarchivedRaw) throw new Error('Synthetic invalid device source is missing.');
    expect(writePreview(unarchivedStorage.storage, accountData, unarchivedRaw, {
      currentDate,
      operation: 'cloud-restore'
    })).toMatchObject({
      kind: 'error',
      diagnostic: { rejectedRule: 'cloud-restore-source-not-preserved' }
    });
    expect(unarchivedStorage.values.get(PREVIEW_STORAGE_KEY)).toBe(unarchivedRaw);
    const invalidAccountStorage = makeStorage(invalidDeviceData);
    const invalidAccountRaw = invalidAccountStorage.values.get(PREVIEW_STORAGE_KEY);
    if (!invalidAccountRaw) throw new Error('Synthetic invalid device source is missing.');
    invalidAccountStorage.values.set(PREVIEW_CLOUD_RESTORE_RECOVERY_KEY, invalidAccountRaw);
    expect(writePreview(invalidAccountStorage.storage, invalidDeviceData, invalidAccountRaw, {
      currentDate,
      operation: 'cloud-restore'
    })).toMatchObject({
      kind: 'error',
      diagnostic: { rejectedRule: 'cloud-restore-target-invalid' }
    });
    expect(invalidAccountStorage.values.get(PREVIEW_STORAGE_KEY)).toBe(invalidAccountRaw);
    const service = backend(accountRecord);
    const onRestoreCall = vi.fn();
    const view = render(<Browser
      api={service.api}
      storage={storage.storage}
      localSaveConfirmed={false}
      localSaveStatus="corrupt"
      localSaveError="The saved preview could not be validated. Diagnostic: preview.strength.completion-link.invalid."
      onRestoreCall={onRestoreCall}
    />);

    fireEvent.click(screen.getByText('Backup & recovery'));
    await openAdvancedRecovery();
    fireEvent.click(view.getByRole('button', { name: /Check this browser’s data/ }));
    const healthMessage = await screen.findByText('One workout has a missing completion link. Your data was not changed.');
    expect(healthMessage.closest('[role="alert"]')?.textContent).not.toContain('preview.strength.completion-link.invalid');
    expect(screen.getByText(/Affected workout: Lower Body · 2026-10-19\./)).toBeTruthy();

    const restoreButton = view.getByRole('button', {
      name: /Replace this device’s data with account copy/
    });
    expect(restoreButton.hasAttribute('disabled')).toBe(false);
    fireEvent.click(restoreButton);
    await screen.findByRole('heading', { name: 'Replace this device’s data?' });
    expect(storage.values.get(PREVIEW_STORAGE_KEY)).toBe(invalidDeviceRaw);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(/Affected workout: Lower Body · 2026-10-19\./)).toBeNull();
    expect(service.saveCalls).toBe(0);

    fireEvent.click(screen.getByRole('button', { name: 'Replace this device’s data' }));
    await waitFor(() => expect(view.getByTestId('person-name').textContent)
      .toBe(accountData.people[0]?.displayName));

    expect(onRestoreCall).toHaveBeenCalledTimes(1);
    expect(storage.values.get(PREVIEW_CLOUD_RESTORE_RECOVERY_KEY)).toBe(invalidDeviceRaw);
    expect(storage.values.get(PREVIEW_STRENGTH_REPAIR_RECOVERY_KEY)).toBe(unrelatedRecoveryArchive);
    const restoredRaw = storage.values.get(PREVIEW_STORAGE_KEY);
    if (!restoredRaw) throw new Error('The account copy was not persisted on the device.');
    const restored = parsePreviewBackup(restoredRaw, currentDate);
    if (!restored.valid) throw new Error(`The restored device copy is invalid: ${restored.message}`);
    expect(restored.envelope.data.strength.workouts).toHaveLength(7);
    expect(restored.envelope.data.strength.workouts[0]).toMatchObject({
      id: 'synthetic-repaired-lower-body',
      date: '2026-10-19',
      rhythmId: accountData.savedRhythms[0]?.id,
      rhythmOccurrence: '2026-10-19',
      completionId: accountData.datedRhythmCompletions[0]?.id
    });
    expect(restored.envelope.data.datedRhythmCompletions).toHaveLength(92);
    expect(restored.envelope.data.rhythmHistoryIds).toHaveLength(19);
    expect(restored.envelope.data.rhythmHistoryIds).toEqual(accountData.rhythmHistoryIds);
    expect(service.saveCalls).toBe(0);
    expect(service.record?.revision).toBe(5);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(/Affected workout: Lower Body · 2026-10-19\./)).toBeNull();

    fireEvent.click(view.getByRole('button', { name: /Check this browser’s data/ }));
    expect(await screen.findByText(/Structural validation passed/i)).toBeTruthy();
    view.unmount();

    const reloaded = render(<Browser api={service.api} storage={storage.storage} />);
    await waitFor(() => expect(reloaded.getByTestId('person-name').textContent)
      .toBe(accountData.people[0]?.displayName));
    const reloadedRaw = storage.values.get(PREVIEW_STORAGE_KEY);
    expect(reloadedRaw).toBe(restoredRaw);
    expect(parsePreviewBackup(reloadedRaw!, currentDate).valid).toBe(true);
    fireEvent.click(screen.getByText('Backup & recovery'));
    await openAdvancedRecovery();
    fireEvent.click(reloaded.getByRole('button', { name: /Check this browser’s data/ }));
    expect(await screen.findByText(/Structural validation passed/i)).toBeTruthy();
    expect(service.saveCalls).toBe(0);
    expect(service.record?.revision).toBe(5);
    reloaded.unmount();
  });

  it('reports a recovery-preservation failure instead of leaving an obsolete device diagnostic', async () => {
    const invalidDeviceData = brokenLowerBodyWorkoutData();
    const storage = makeStorage(invalidDeviceData);
    const invalidDeviceRaw = storage.values.get(PREVIEW_STORAGE_KEY);
    if (!invalidDeviceRaw) throw new Error('Synthetic invalid device source is missing.');
    const conflictingArchive = '{"preserve":"different earlier device copy"}';
    storage.values.set(PREVIEW_CLOUD_RESTORE_RECOVERY_KEY, conflictingArchive);
    const invalidAppendOnlyArchive = '{"format":"tend.preview-import-recovery","schemaVersion":1,"copies":[]}';
    storage.values.set(PREVIEW_IMPORT_RECOVERY_KEY, invalidAppendOnlyArchive);
    const service = backend(cloudRecord(repairedAccountWithHistory(currentDate), 5));
    const onRestoreCall = vi.fn();
    const view = render(<Browser
      api={service.api}
      storage={storage.storage}
      localSaveConfirmed={false}
      localSaveStatus="corrupt"
      localSaveError="The saved preview could not be validated. Diagnostic: preview.strength.completion-link.invalid."
      onRestoreCall={onRestoreCall}
    />);

    fireEvent.click(screen.getByText('Backup & recovery'));
    await openAdvancedRecovery();
    fireEvent.click(view.getByRole('button', { name: /Check this browser’s data/ }));
    const healthMessage = await screen.findByText('One workout has a missing completion link. Your data was not changed.');
    expect(healthMessage.closest('[role="alert"]')?.textContent).not.toContain('preview.strength.completion-link.invalid');

    fireEvent.click(view.getByRole('button', {
      name: /Replace this device’s data with account copy/
    }));
    const confirmation = await screen.findByRole('dialog', { name: 'Replace this device’s data?' });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(/Affected workout: Lower Body · 2026-10-19\./)).toBeNull();
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Replace this device’s data' }));

    await waitFor(() => expect(screen.getAllByRole('alert').some(alert =>
      alert.textContent?.includes('Restore stopped during recovery preservation')
    )).toBe(true));
    expect(screen.getAllByRole('alert').every(alert =>
      !alert.textContent?.includes('One workout has a missing completion link.')
    )).toBe(true);
    expect(onRestoreCall).not.toHaveBeenCalled();
    expect(storage.values.get(PREVIEW_STORAGE_KEY)).toBe(invalidDeviceRaw);
    expect(storage.values.get(PREVIEW_CLOUD_RESTORE_RECOVERY_KEY)).toBe(conflictingArchive);
    expect(storage.values.get(PREVIEW_IMPORT_RECOVERY_KEY)).toBe(invalidAppendOnlyArchive);
    expect(service.saveCalls).toBe(0);
    view.unmount();
  });

  it('keeps offline edits locally through a remount and syncs them after reconnecting', async () => {
    const service = backend();
    const storage = makeStorage(createSamplePreviewData());
    const firstTab = render(<Browser api={service.api} storage={storage.storage} />);
    await waitForRevision(service, 1);
    await screen.findByText('Saved to your account');
    firstTab.unmount();

    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    const offlineTab = render(<Browser api={service.api} storage={storage.storage} />);
    await act(async () => {
      window.dispatchEvent(new Event('offline'));
    });
    fireEvent.click(offlineTab.getByRole('button', { name: 'Edit this device' }));
    await waitFor(() => expect(storage.values.get(PREVIEW_STORAGE_KEY)).toContain('Device edit'));
    expect(service.record?.revision).toBe(1);
    expect(await screen.findByText('Offline')).toBeTruthy();
    expect(await screen.findByText('Saved on this browser')).toBeTruthy();
    expect(screen.getByText('This browser’s saved data will sync when a connection is available.')).toBeTruthy();
    offlineTab.unmount();

    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    const reopened = render(<Browser api={service.api} storage={storage.storage} />);
    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });
    await waitForRevision(service, 2);
    expect((service.record?.document as { data: PreviewData }).data.people[0]?.displayName).toBe('Device edit');
    reopened.unmount();
  });

  it('preserves both copies and waits for an explicit choice when both devices changed', async () => {
    const service = backend();
    const baseline = createSamplePreviewData();
    const storageA = makeStorage(baseline);
    const storageB = makeStorage();
    const deviceA = render(<Browser api={service.api} storage={storageA.storage} />);
    await waitForRevision(service, 1);
    const deviceB = render(
      <Browser api={service.api} storage={storageB.storage} initialData={createEmptyPreviewData()} />
    );
    await waitFor(() => expect(deviceB.container.querySelector('[data-testid="person-name"]')?.textContent)
      .toBe(baseline.people[0]?.displayName));

    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    await act(async () => window.dispatchEvent(new Event('offline')));
    fireEvent.click(within(deviceB.container).getByRole('button', { name: 'Edit second device' }));
    await waitFor(() => expect(storageB.values.get(PREVIEW_STORAGE_KEY)).toContain('Second device edit'));
    fireEvent.click(within(deviceA.container).getByRole('button', { name: 'Edit this device' }));
    await waitFor(() => expect(storageA.values.get(PREVIEW_STORAGE_KEY)).toContain('Device edit'));
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    await act(async () => window.dispatchEvent(new Event('online')));

    const conflictChoice = await screen.findByRole('heading', {
      name: 'This device and your account have different copies'
    });
    expect(conflictChoice).toBeTruthy();
    const conflictA = deviceA.container.querySelector('.preview-account-sync__conflict');
    const conflictB = deviceB.container.querySelector('.preview-account-sync__conflict');
    expect(Boolean(conflictA) !== Boolean(conflictB)).toBe(true);
    const conflictedContainer = conflictA ? deviceA.container : deviceB.container;
    const conflictedStorage = conflictA ? storageA : storageB;
    const localChoice = conflictA ? 'Device edit' : 'Second device edit';
    const initialCloudChoice = conflictA ? 'Second device edit' : 'Device edit';
    expect((service.record?.document as { data: PreviewData }).data.people[0]?.displayName)
      .toBe(initialCloudChoice);
    expect(conflictedStorage.values.get(PREVIEW_STORAGE_KEY)).toContain(localChoice);

    fireEvent.click(within(conflictedContainer).getByRole('button', { name: 'Keep this device’s copy' }));
    await waitForRevision(service, 3);
    expect((service.record?.document as { data: PreviewData }).data.people[0]?.displayName).toBe(localChoice);
    expect(conflictedStorage.values.get(`${PREVIEW_STORAGE_KEY}:account-sync-cloud-recovery`))
      .toContain(initialCloudChoice);
    deviceA.unmount();
    deviceB.unmount();
  });

  it('uses the account version only after preserving the changed local copy', async () => {
    const service = backend();
    const localData = createSamplePreviewData();
    const cloudData = createSamplePreviewData();
    cloudData.people = cloudData.people.map((person, index) =>
      index === 0 ? { ...person, displayName: 'Account edit' } : person
    );
    const storage = makeStorage(localData);
    const view = render(<Browser api={service.api} storage={storage.storage} />);
    await waitForRevision(service, 1);
    service.replace(cloudRecord(cloudData, 2));

    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    await act(async () => window.dispatchEvent(new Event('offline')));
    fireEvent.click(within(view.container).getByRole('button', { name: 'Edit this device' }));
    await waitFor(() => expect(storage.values.get(PREVIEW_STORAGE_KEY)).toContain('Device edit'));
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    await act(async () => window.dispatchEvent(new Event('online')));
    await screen.findByRole('heading', { name: 'This device and your account have different copies' });
    const localRecovery = storage.values.get(PREVIEW_STORAGE_KEY);

    fireEvent.click(within(view.container).getByRole('button', { name: 'Use the account copy' }));
    await waitFor(() => expect(view.container.querySelector('[data-testid="person-name"]')?.textContent)
      .toBe('Account edit'));
    expect(storage.values.get(`${PREVIEW_STORAGE_KEY}:account-sync-device-recovery`)).toBe(localRecovery);
    expect(service.record?.revision).toBe(2);
    expect((service.record?.document as { data: PreviewData }).data.people[0]?.displayName)
      .toBe('Account edit');
    view.unmount();
  });

  it('uses a separate recovery copy for the device version when an older restore copy exists', async () => {
    const localData = createSamplePreviewData();
    const cloudData = createSamplePreviewData();
    cloudData.people = cloudData.people.map(person =>
      person.id === cloudData.people[0]?.id
        ? { ...person, displayName: 'Account edit' }
        : person
    );
    const storage = makeStorage(localData);
    const earlierRecovery = JSON.stringify(createPreviewEnvelope(createEmptyPreviewData()));
    storage.values.set(PREVIEW_CLOUD_RESTORE_RECOVERY_KEY, earlierRecovery);
    const localRecovery = storage.values.get(PREVIEW_STORAGE_KEY);
    const service = backend(cloudRecord(cloudData, 2));
    const view = render(<Browser api={service.api} storage={storage.storage} />);
    await screen.findByRole('heading', { name: 'This device and your account have different copies' });

    fireEvent.click(within(view.container).getByRole('button', { name: 'Use the account copy' }));
    await waitFor(() => expect(view.container.querySelector('[data-testid="person-name"]')?.textContent)
      .toBe('Account edit'));
    expect(storage.values.get(PREVIEW_CLOUD_RESTORE_RECOVERY_KEY)).toBe(earlierRecovery);
    expect(storage.values.get(`${PREVIEW_STORAGE_KEY}:account-sync-device-recovery`))
      .toBe(localRecovery);
    expect(service.record?.revision).toBe(2);
    fireEvent.click(screen.getByText('Backup & recovery'));
    await openAdvancedRecovery();
    expect(view.container.textContent).toContain('Download previous device copy');
    view.unmount();
  });

  it('applies a newer cloud version when the device is unchanged despite an older recovery copy', async () => {
    const initialData = createSamplePreviewData();
    const service = backend(cloudRecord(initialData, 1));
    const storage = makeStorage(initialData);
    const view = render(<Browser api={service.api} storage={storage.storage} />);
    await waitFor(() => expect(screen.getAllByText('Saved to your account').length).toBeGreaterThan(0));

    const earlierRecovery = JSON.stringify(createPreviewEnvelope(createEmptyPreviewData()));
    storage.values.set(PREVIEW_CLOUD_RESTORE_RECOVERY_KEY, earlierRecovery);
    const newerData = createSamplePreviewData();
    newerData.people = newerData.people.map(person =>
      person.id === newerData.people[0]?.id
        ? { ...person, displayName: 'New cloud version' }
        : person
    );
    service.replace(cloudRecord(newerData, 2));
    await act(async () => window.dispatchEvent(new Event('focus')));

    await waitFor(() => expect(view.container.querySelector('[data-testid="person-name"]')?.textContent)
      .toBe('New cloud version'));
    expect(service.saveCalls).toBe(0);
    expect(service.record?.revision).toBe(2);
    expect(storage.values.get(PREVIEW_CLOUD_RESTORE_RECOVERY_KEY)).toBe(earlierRecovery);
    view.unmount();
  });

  it('restores one linked workout and its single Rhythm completion without duplicating either', async () => {
    const service = backend();
    const date = '2026-11-06';
    const rhythmId = 'user-rhythm-00000000-0000-4000-8000-000000000001';
    const completionId = 'synthetic-workout-completion';
    const data = createSamplePreviewData();
    const timeOfDay = rhythmTimeValueFromLabel('Anytime');
    if (timeOfDay === undefined) throw new Error('Could not create synthetic Rhythm time fixture.');
    const rhythm: PreviewData['savedRhythms'][number] = {
      id: rhythmId,
      title: 'Synthetic Strength Rhythm',
      description: 'Synthetic linked workout fixture',
      cadence: 'Daily',
      timeLabel: 'Anytime',
      timeOfDay,
      personIds: [],
      categoryIds: ['health'],
      schedule: { frequency: 'daily' },
      personal: false,
      createdLocalDate: date,
      createdTimeZone: 'UTC',
      primaryFoundationId: 'health-strength',
      secondaryFoundationIds: [],
      healthLogCapability: 'workout'
    };
    const completion = prepareDatedRhythmCompletion({
      id: completionId,
      rhythmId,
      effectiveDate: date,
      hour: 10,
      minute: 0,
      period: 'AM',
      timeZone: 'UTC',
      memory: 'Synthetic linked workout'
    }, new Date('2026-11-06T12:00:00.000Z'));
    if (!completion.valid) throw new Error('Could not create synthetic Rhythm completion fixture.');
    const workout = saveStrengthWorkoutLog(data.strength.workouts, {
      id: 'synthetic-linked-workout',
      date,
      muscleIds: ['chest'],
      rhythmId,
      rhythmOccurrence: date,
      completionId
    });
    if (!workout.valid) throw new Error('Could not create synthetic linked workout fixture.');
    data.savedRhythms = [rhythm];
    data.rhythmHistoryIds = [rhythmId];
    data.datedRhythmCompletions = [completion.record];
    data.strength = { ...data.strength, workouts: workout.workouts };

    const sourceStorage = makeStorage(data);
    const destinationStorage = makeStorage();
    const source = render(<Browser api={service.api} storage={sourceStorage.storage} />);
    await waitForRevision(service, 1);
    const destination = render(
      <Browser api={service.api} storage={destinationStorage.storage} initialData={createEmptyPreviewData()} />
    );
    await waitFor(() => expect(destinationStorage.values.get(PREVIEW_STORAGE_KEY)).toContain(completionId));
    await act(async () => window.dispatchEvent(new Event('focus')));

    const restoredRaw = destinationStorage.values.get(PREVIEW_STORAGE_KEY);
    if (restoredRaw === undefined) throw new Error('Cloud restore did not persist local data.');
    const restored = parsePreviewBackup(restoredRaw, date);
    if (!restored.valid) throw new Error(`Cloud restore produced invalid local data: ${restored.message}`);
    expect(restored.envelope.data.strength.workouts).toHaveLength(1);
    expect(restored.envelope.data.strength.workouts[0]?.id).toBe('synthetic-linked-workout');
    expect(restored.envelope.data.datedRhythmCompletions).toHaveLength(1);
    expect(restored.envelope.data.datedRhythmCompletions[0]?.id).toBe(completionId);
    expect(service.record?.revision).toBe(1);
    expect(service.saveCalls).toBe(1);
    destination.unmount();
    source.unmount();
  });

  it('reports the local repair separately and confirms normal account sync', async () => {
    const invalidLocal = brokenLowerBodyWorkoutData();
    const localStorage = makeStorage(invalidLocal);
    let interruptAfterActiveWrite = true;
    const interruptedStorage: PreviewStorage = {
      getItem: key => localStorage.storage.getItem(key),
      setItem: (key, value) => {
        localStorage.storage.setItem(key, value);
        if (key === PREVIEW_STORAGE_KEY && interruptAfterActiveWrite) {
          interruptAfterActiveWrite = false;
          throw new Error('synthetic post-write interruption');
        }
      }
    };
    const originalLocalRaw = localStorage.values.get(PREVIEW_STORAGE_KEY);
    if (!originalLocalRaw) throw new Error('Synthetic invalid local source is missing.');
    const earlierPreRestoreCopy = JSON.stringify(createPreviewEnvelope(createEmptyPreviewData()));
    localStorage.values.set(PREVIEW_CLOUD_RESTORE_RECOVERY_KEY, earlierPreRestoreCopy);
    const existingAccount = createSamplePreviewData();
    const existingAccountRecord = cloudRecord(existingAccount, 4);
    const service = backend(existingAccountRecord);
    localStorage.values.set(`${PREVIEW_STORAGE_KEY}:account-sync-state`, JSON.stringify({
      accountId,
      revision: 4,
      syncedEnvelope: existingAccountRecord.document,
      syncedAt: existingAccountRecord.updatedAt
    }));
    const view = render(<Browser api={service.api} storage={interruptedStorage} initialData={invalidLocal} />);

    await screen.findByText('Couldn’t confirm sync');
    fireEvent.click(screen.getByRole('button', { name: /Backup & recovery/ }));
    await openAdvancedRecovery();
    await screen.findByRole('dialog', { name: 'Troubleshooting' });
    fireEvent.click(screen.getByRole('button', { name: /Check this browser’s data/ }));
    await screen.findByText(/Affected workout: Lower Body/);
    fireEvent.click(screen.getByRole('button', { name: /Repair this workout’s broken Rhythm link/ }));
    const confirmation = await screen.findByRole('dialog', { name: 'Repair this workout’s Rhythm link?' });
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Repair this workout' }));

    await screen.findByText(/Local save: confirmed/);
    await screen.findByText(/Account sync: confirmed/);
    expect(interruptAfterActiveWrite).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: /Check this browser’s data/ }));
    await screen.findByText(/Structural validation passed/);
    await waitForRevision(service, 5);
    expect(service.saveCalls).toBe(1);
    expect(service.expectedRevisions).toEqual([4]);
    const syncedRecord = service.record;
    if (!syncedRecord) throw new Error('Synthetic repaired document was not synced.');
    const syncedData = validatePreviewAccountBackup(syncedRecord, currentDate).data;
    expect(syncedData.strength.workouts).toEqual([{
      id: 'synthetic-lower-body',
      date: '2026-10-19',
      muscleIds: ['hamstrings'],
      workoutName: 'Lower Body',
      notes: 'Keep synthetic workout details.',
      supersetGroups: []
    }]);
    expect(syncedData.datedRhythmCompletions).toEqual([]);
    expect(localStorage.values.get(PREVIEW_CLOUD_RESTORE_RECOVERY_KEY)).toBe(earlierPreRestoreCopy);
    expect(localStorage.values.get(PREVIEW_STRENGTH_REPAIR_RECOVERY_KEY)).toBe(originalLocalRaw);
    expect(localStorage.values.get(PREVIEW_STORAGE_KEY)).not.toBe(originalLocalRaw);
    expect(screen.getByRole('button', { name: /Download workout-repair source copy/ })).toBeTruthy();
    view.unmount();
  });

  it('keeps the repair alive when closing recovery during account sync and reports each stage', async () => {
    const invalidLocal = brokenLowerBodyWorkoutData();
    const localStorage = makeStorage(invalidLocal);
    const existingAccountRecord = cloudRecord(createSamplePreviewData(), 4);
    const service = backend(existingAccountRecord);
    localStorage.values.set(`${PREVIEW_STORAGE_KEY}:account-sync-state`, JSON.stringify({
      accountId,
      revision: 4,
      syncedEnvelope: existingAccountRecord.document,
      syncedAt: existingAccountRecord.updatedAt
    }));
    let announceUpload!: () => void;
    const uploadStarted = new Promise<void>(resolve => { announceUpload = resolve; });
    let completeUpload: (() => Promise<void>) | null = null;
    let uploadCalls = 0;
    const api: PreviewAccountBackupApi = {
      read: service.api.read,
      save: (document, expectedRevision) => {
        uploadCalls += 1;
        announceUpload();
        return new Promise<number>((resolve, reject) => {
          completeUpload = async () => {
            try {
              resolve(await service.api.save(document, expectedRevision));
            } catch (error) {
              reject(error);
            }
          };
        });
      }
    };
    const view = render(<Browser api={api} storage={localStorage.storage} initialData={invalidLocal} />);

    await screen.findByText('Couldn’t confirm sync');
    fireEvent.click(screen.getByRole('button', { name: /Backup & recovery/ }));
    await openAdvancedRecovery();
    fireEvent.click(screen.getByRole('button', { name: /Check this browser’s data/ }));
    await screen.findByText(/Affected workout: Lower Body/);
    fireEvent.click(screen.getByRole('button', { name: /Repair this workout’s broken Rhythm link/ }));
    const confirmation = await screen.findByRole('dialog', { name: 'Repair this workout’s Rhythm link?' });
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Repair this workout' }));

    await screen.findByText(/Local save: confirmed/);
    await uploadStarted;
    expect(await screen.findByText(/local save is confirmed\. Account sync is saving/i)).toBeTruthy();
    const dialog = screen.getByRole('dialog', { name: 'Troubleshooting' });
    const close = within(dialog).getByRole('button', { name: 'Close Troubleshooting' });
    expect(close.hasAttribute('disabled')).toBe(false);
    fireEvent.click(close);

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Troubleshooting' })).toBeNull());
    expect(document.body.style.position).not.toBe('fixed');
    expect(screen.getByText('Syncing')).toBeTruthy();
    expect(screen.getByText('Saving the confirmed browser copy to your account.')).toBeTruthy();
    expect(uploadCalls).toBe(1);
    expect(service.saveCalls).toBe(0);

    await act(async () => {
      if (!completeUpload) throw new Error('Synthetic account upload did not start.');
      await completeUpload();
    });
    await screen.findByText('Saved to your account');
    expect(uploadCalls).toBe(1);
    expect(service.saveCalls).toBe(1);
    expect(service.record?.revision).toBe(5);

    await openAdvancedRecovery();
    fireEvent.click(screen.getByRole('button', { name: /Check this browser’s data/ }));
    await screen.findByText(/Structural validation passed/);
    expect(service.saveCalls).toBe(1);
    view.unmount();
  });

  it('shows a real local-write failure instead of treating its recovery archive as a saved repair', async () => {
    const invalidLocal = brokenLowerBodyWorkoutData();
    const localStorage = makeStorage(invalidLocal);
    const originalRaw = localStorage.values.get(PREVIEW_STORAGE_KEY);
    if (!originalRaw) throw new Error('Synthetic invalid local source is missing.');
    const failingStorage: PreviewStorage = {
      getItem: key => localStorage.storage.getItem(key),
      setItem: (key, value) => {
        if (key === PREVIEW_STORAGE_KEY) throw new Error('synthetic active write failure');
        localStorage.storage.setItem(key, value);
      }
    };
    const service = backend(cloudRecord(createSamplePreviewData(), 4));
    const view = render(<Browser api={service.api} storage={failingStorage} initialData={invalidLocal} />);

    await screen.findByText('Couldn’t confirm sync');
    fireEvent.click(screen.getByRole('button', { name: /Backup & recovery/ }));
    await openAdvancedRecovery();
    fireEvent.click(screen.getByRole('button', { name: /Check this browser’s data/ }));
    await screen.findByText(/Affected workout: Lower Body/);
    fireEvent.click(screen.getByRole('button', { name: /Repair this workout’s broken Rhythm link/ }));
    const confirmation = await screen.findByRole('dialog', { name: 'Repair this workout’s Rhythm link?' });
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Repair this workout' }));

    expect(await screen.findByText(/repair save was not confirmed/i)).toBeTruthy();
    expect(await screen.findByText(/local save is not confirmed/i)).toBeTruthy();
    expect(screen.getByText(/latest browser changes are not confirmed saved/i)).toBeTruthy();
    expect(localStorage.values.get(PREVIEW_STORAGE_KEY)).toBe(originalRaw);
    expect(localStorage.values.get(PREVIEW_STRENGTH_REPAIR_RECOVERY_KEY)).toBe(originalRaw);
    expect(service.saveCalls).toBe(0);

    fireEvent.click(screen.getByRole('button', { name: /Check this browser’s data/ }));
    expect(await screen.findByText(/Affected workout: Lower Body/)).toBeTruthy();
    expect(service.saveCalls).toBe(0);
    view.unmount();
  });

  it('keeps local repair success separate when normal account sync needs attention', async () => {
    const invalidLocal = brokenLowerBodyWorkoutData();
    const localStorage = makeStorage(invalidLocal);
    const existingAccountRecord = cloudRecord(createSamplePreviewData(), 4);
    const service = backend(existingAccountRecord);
    localStorage.values.set(`${PREVIEW_STORAGE_KEY}:account-sync-state`, JSON.stringify({
      accountId,
      revision: 4,
      syncedEnvelope: existingAccountRecord.document,
      syncedAt: existingAccountRecord.updatedAt
    }));
    let attemptedUploads = 0;
    const api: PreviewAccountBackupApi = {
      read: service.api.read,
      save: async () => {
        attemptedUploads += 1;
        throw new Error('synthetic account write failure');
      }
    };
    const view = render(<Browser api={api} storage={localStorage.storage} initialData={invalidLocal} />);

    await screen.findByText('Couldn’t confirm sync');
    fireEvent.click(screen.getByRole('button', { name: /Backup & recovery/ }));
    await openAdvancedRecovery();
    await screen.findByRole('dialog', { name: 'Troubleshooting' });
    fireEvent.click(screen.getByRole('button', { name: /Check this browser’s data/ }));
    await screen.findByText(/Affected workout: Lower Body/);
    fireEvent.click(screen.getByRole('button', { name: /Repair this workout’s broken Rhythm link/ }));
    const confirmation = await screen.findByRole('dialog', { name: 'Repair this workout’s Rhythm link?' });
    fireEvent.click(within(confirmation).getByRole('button', { name: 'Repair this workout' }));

    await screen.findByText(/Local save: confirmed/);
    await screen.findByText(/Account sync:.*account sync needs attention/);
    const localRaw = localStorage.values.get(PREVIEW_STORAGE_KEY);
    if (!localRaw) throw new Error('Synthetic local repair was not saved.');
    const localParsed = parsePreviewBackup(localRaw, currentDate);
    expect(localParsed.valid).toBe(true);
    expect(service.record?.revision).toBe(4);
    expect(attemptedUploads).toBeGreaterThan(0);
    view.unmount();
  });

  it('recognizes a successful write whose response was lost without writing a duplicate revision', async () => {
    const base = backend();
    const storage = makeStorage(createSamplePreviewData());
    let loseFirstResponse = true;
    const api: PreviewAccountBackupApi = {
      read: () => base.api.read(),
      save: async (document, revision) => {
        const savedRevision = await base.api.save(document, revision);
        if (loseFirstResponse) {
          loseFirstResponse = false;
          throw new Error('Synthetic response interruption');
        }
        return savedRevision;
      }
    };
    const view = render(<Browser api={api} storage={storage.storage} />);
    await waitForRevision(base, 1);
    await waitFor(() => expect(screen.getAllByText('Saved to your account').length).toBeGreaterThan(0));
    expect(base.saveCalls).toBe(1);
    view.unmount();
  });

  it('ignores a delayed response after sign-out makes the account identity no longer current', async () => {
    const service = backend(cloudRecord(createSamplePreviewData()));
    let resolveRead: ((record: PreviewAccountBackupRecord | null) => void) | null = null;
    const api: PreviewAccountBackupApi = {
      read: () => new Promise(resolve => {
        resolveRead = resolve;
      }),
      save: service.api.save
    };
    let identityCurrent = true;
    const onRestoreCall = vi.fn();
    const storage = makeStorage();
    const view = render(
      <Browser
        api={api}
        storage={storage.storage}
        isIdentityCurrent={() => identityCurrent}
        onRestoreCall={onRestoreCall}
      />
    );
    view.unmount();
    identityCurrent = false;
    await act(async () => {
      resolveRead?.(service.record);
    });
    expect(onRestoreCall).not.toHaveBeenCalled();
    expect(storage.values.has(PREVIEW_STORAGE_KEY)).toBe(false);
  });
});
