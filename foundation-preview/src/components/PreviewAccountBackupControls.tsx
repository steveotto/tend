import { useCallback, useEffect, useRef, useState } from 'react';
import { parsePreviewBackup } from '../domain/preview-state.ts';
import type {
  PreviewData,
  PreviewEnvelope,
  PreviewValidationDiagnostic
} from '../domain/preview-state.ts';
import {
  createValidatedPreviewAccountDocument,
  PreviewAccountBackupError,
  previewEnvelopesEqual,
  validatePreviewAccountBackup
} from '../storage/preview-account-backup.ts';
import type {
  PreviewAccountBackupApi,
  PreviewAccountRecoveryArchive
} from '../storage/preview-account-backup.ts';
import {
  PREVIEW_STORAGE_KEY,
  PREVIEW_V65_RECOVERY_KEY,
  preservePreviewBeforeCloudRestore,
  preservePreviewBeforeStrengthRepair
} from '../storage/preview-storage.ts';
import type { PreviewStorage } from '../storage/preview-storage.ts';
import { MoneyGoalDialog } from './MoneyGoalDialog.tsx';
import { PreviewBuildLabel } from './PreviewBuildLabel.tsx';
import type { DiagnosticIncident, DiagnosticStage } from '../domain/diagnostics.ts';
import { backupFailureMessage, createBackupDiagnosticIncident } from '../storage/preview-backup-diagnostics.ts';
import { DiagnosticReportDisclosure } from './DiagnosticReportDisclosure.tsx';

type PendingConfirmation =
  | {
      kind: 'backup';
      document: PreviewEnvelope;
      expectedRevision: number;
      expectedLocalRaw: string | null;
    }
  | {
      kind: 'restore';
      data: PreviewData;
      expectedRevision: number;
      expectedLocalRaw: string | null;
    }
  | {
      kind: 'repair';
      workoutId: string;
      expectedAccountId: string;
      expectedLocalRaw: string;
    };

type PreviewAccountBackupControlsProps = {
  api: PreviewAccountBackupApi | null;
  accountId: string;
  storage: PreviewStorage;
  data: PreviewData;
  currentDate: string;
  localRaw: string | null;
  importRecoveryRaw?: string | null;
  importRecoverySourceRaw?: string | null;
  importRecoveryArchiveRaw?: string | null;
  importRecoveryError?: string | null;
  localRecoveryRaw: string | null;
  localRecoveryError?: string | null;
  repairRecoveryRaw?: string | null;
  repairRecoveryError?: string | null;
  syncRecoveryCopies?: readonly { key: string; raw: string }[];
  syncRecoveryError?: string;
  cloudRecoveryRaw?: string | null;
  cloudRecoveryError?: string | null;
  deviceRecoveryRaw?: string | null;
  deviceRecoveryError?: string | null;
  autoSyncEnabled?: boolean;
  recoveryReviewReadOnly?: boolean;
  healthCheckInParent?: boolean;
  enabled: boolean;
  restoreInvalidDeviceAvailable?: boolean;
  localSaveConfirmed: boolean;
  localSavePending?: boolean;
  recoveryOperationLocked?: boolean;
  syncBusy?: boolean;
  verifiedAccountStatus?: VerifiedAccountStatus | null;
  syncStatus: PreviewAccountSyncState;
  isIdentityCurrent: () => boolean;
  onRestore: (
    data: PreviewData,
    expectedLocalRaw: string | null,
    restoreKind?: 'manual-recovery'
  ) => string | null;
  onRestoreFailure?: (message: string | null) => void;
  onRepair: (data: PreviewData, expectedLocalRaw: string) => string | null;
  onRepairRecoveryChanged?: () => void;
  onRecoveryArchiveChanged?: () => void;
  onRecoveryChanged: (raw: string | null) => void;
  onExclusiveChange?: (locked: boolean) => void;
  onOperationFinished?: () => void;
};

export type VerifiedAccountStatus =
  | { kind: 'empty' }
  | { kind: 'available'; revision: number; updatedAt: string | null };

export type PreviewAccountSyncState =
  | 'checking'
  | 'device'
  | 'pending'
  | 'saving'
  | 'newer-account'
  | 'account'
  | 'offline'
  | 'attention'
  | 'conflict';

type AccountBackupStatus =
  | { kind: 'not-checked' }
  | { kind: 'checking' }
  | VerifiedAccountStatus
  | { kind: 'unavailable'; message: string };

type DataHealthState =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'success'; message: string }
  | { kind: 'warning'; message: string }
  | { kind: 'error'; message: string };

type MissingCompletionInspection = {
  workoutId: string;
  workoutName: string;
  date: string;
  matchingCompletionExists: boolean;
};

function DataHealthFeedback({
  pending,
  state,
  inspection,
  incident
}: {
  pending: boolean;
  state: DataHealthState;
  inspection: MissingCompletionInspection | null;
  incident: DiagnosticIncident | null;
}) {
  if (pending) return null;
  return (
    <>
      {state.kind === 'checking' && (
        <p className="preview-account-backup__health-result" role="status" aria-live="polite">
          Checking this browser’s loaded data…
        </p>
      )}
      {state.kind !== 'idle' && state.kind !== 'checking' && (
        <div className={`preview-account-backup__health-result is-${state.kind}`} role={state.kind === 'error' ? 'alert' : 'status'} aria-live="polite">
          <span aria-hidden="true">
            {state.kind === 'success' ? '✓' : state.kind === 'error' ? '✕' : '△'}
          </span>
          <p>{state.message}</p>
        </div>
      )}
      {inspection && (
        <p className="preview-account-backup__status" role="status">
          Affected workout: {inspection.workoutName} · {inspection.date}.
        </p>
      )}
      {incident && <DiagnosticReportDisclosure incident={incident} />}
    </>
  );
}

const repairWorkoutName = 'Lower Body';
const repairWorkoutDate = '2026-10-19';

function strengthWorkoutName(data: PreviewData, workout: PreviewData['strength']['workouts'][number]): string {
  const savedWorkout = data.strength.savedWorkouts.find(item => item.id === workout.savedWorkoutId);
  return workout.workoutName?.trim() || savedWorkout?.name || 'Unnamed workout';
}

function inspectSingleMissingCompletion(
  data: PreviewData,
  diagnostic: PreviewValidationDiagnostic | undefined
): MissingCompletionInspection | null {
  const counts = diagnostic?.strengthCompletionLinks;
  if (!counts || counts.invalid !== 1 || counts.missingCompletion !== 1
    || counts.incompleteLink !== 0 || counts.missingRhythm !== 0 || counts.nonHealthRhythm !== 0
    || counts.rhythmMismatch !== 0 || counts.dateMismatch !== 0
    || counts.repeatedCompletion !== 0 || counts.archivedRhythm !== 0) return null;

  const targets = data.strength.workouts.filter(workout =>
    Boolean(workout.rhythmId && workout.completionId)
    && !data.datedRhythmCompletions.some(completion => completion.id === workout.completionId)
  );
  if (targets.length !== 1) return null;
  const target = targets[0]!;
  return {
    workoutId: target.id,
    workoutName: strengthWorkoutName(data, target),
    date: target.date,
    matchingCompletionExists: data.datedRhythmCompletions.some(completion =>
      completion.rhythmId === target.rhythmId && completion.effectiveDate === target.date
    )
  };
}

function approvedRepairCandidate(
  data: PreviewData,
  diagnostic: PreviewValidationDiagnostic | undefined
): MissingCompletionInspection | null {
  const inspection = inspectSingleMissingCompletion(data, diagnostic);
  if (!inspection || inspection.workoutName !== repairWorkoutName
    || inspection.date !== repairWorkoutDate || inspection.matchingCompletionExists) return null;
  const namedWorkouts = data.strength.workouts.filter(workout =>
    workout.date === repairWorkoutDate && strengthWorkoutName(data, workout) === repairWorkoutName
  );
  if (namedWorkouts.length !== 1 || namedWorkouts[0]?.id !== inspection.workoutId) return null;
  const target = namedWorkouts[0];
  if (!target.rhythmId || target.rhythmOccurrence !== repairWorkoutDate
    || !target.completionId
    || data.datedRhythmCompletions.some(completion => completion.id === target.completionId)) return null;
  return inspection;
}

function currentApprovedRepairCandidate(
  data: PreviewData,
  currentDate: string
): MissingCompletionInspection | null {
  try {
    createValidatedPreviewAccountDocument(data, currentDate);
    return null;
  } catch (validationError) {
    if (!(validationError instanceof PreviewAccountBackupError)
      || validationError.diagnostic?.code !== 'preview.strength.completion-link.invalid') return null;
    return approvedRepairCandidate(data, validationError.diagnostic);
  }
}

function removeApprovedWorkoutAssociation(data: PreviewData, workoutId: string): PreviewData | null {
  const matches = data.strength.workouts.filter(workout => workout.id === workoutId);
  if (matches.length !== 1) return null;
  return {
    ...data,
    strength: {
      ...data.strength,
      workouts: data.strength.workouts.map(workout => {
        if (workout.id !== workoutId) return workout;
        const {
          rhythmId,
          rhythmOccurrence,
          completionId,
          ...preservedWorkout
        } = workout;
        void rhythmId;
        void rhythmOccurrence;
        void completionId;
        return preservedWorkout;
      })
    }
  };
}

function errorMessage(error: unknown, stage: DiagnosticStage = 'unknown'): string {
  return backupFailureMessage(error, stage);
}

function restoreDiagnosticStage(phase: string): DiagnosticStage {
  if (phase.includes('validation')) return 'data-validation';
  if (phase === 'local replacement') return 'apply-downloaded-data';
  if (phase === 'recovery preservation' || phase === 'device source check') return 'device-save';
  return 'cloud-download';
}

function formatBackupDate(updatedAt: string | null): string {
  if (updatedAt === null) return 'date unavailable';
  const date = new Date(updatedAt);
  if (!Number.isFinite(date.getTime())) return 'date unavailable';
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short'
  }).format(date);
}

function recoveryRevision(raw: string | null): number | null {
  if (raw === null) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
    const revision = (value as Record<string, unknown>).revision;
    return Number.isSafeInteger(revision) && (revision as number) > 0
      ? revision as number
      : null;
  } catch {
    return null;
  }
}

function downloadRecovery(
  raw: string,
  filename = 'tend-preview-before-account-restore.json'
): string | null {
  try {
    const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.style.display = 'none';
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : 'The recovery file download could not be started.';
  }
}

type RecoveryActionRowProps = {
  title: string;
  description: string;
  disabled?: boolean;
  busy?: boolean;
  onClick: () => void;
};

function RecoveryActionRow({
  title,
  description,
  disabled = false,
  busy = false,
  onClick
}: RecoveryActionRowProps) {
  return (
    <button
      type="button"
      className="preview-account-backup__row"
      disabled={disabled}
      onClick={onClick}
    >
      <span className="preview-account-backup__row-copy">
        <span className="preview-account-backup__row-title">{title}</span>
        <span className="preview-account-backup__row-description">{description}</span>
      </span>
      <span className="preview-account-backup__row-action" aria-hidden="true">
        {busy ? 'Working…' : '›'}
      </span>
    </button>
  );
}

export function PreviewAccountBackupControls({
  api,
  accountId,
  storage,
  data,
  currentDate,
  localRaw,
  importRecoveryRaw = null,
  importRecoverySourceRaw = null,
  importRecoveryArchiveRaw = null,
  importRecoveryError = null,
  localRecoveryRaw,
  localRecoveryError = null,
  repairRecoveryRaw = null,
  repairRecoveryError = null,
  syncRecoveryCopies = [],
  syncRecoveryError = '',
  cloudRecoveryRaw = null,
  cloudRecoveryError = null,
  deviceRecoveryRaw = null,
  deviceRecoveryError = null,
  autoSyncEnabled = true,
  recoveryReviewReadOnly = false,
  healthCheckInParent = false,
  enabled,
  restoreInvalidDeviceAvailable = false,
  localSaveConfirmed,
  localSavePending = false,
  recoveryOperationLocked = false,
  syncBusy = false,
  verifiedAccountStatus = null,
  syncStatus,
  isIdentityCurrent,
  onRestore,
  onRestoreFailure,
  onRepair,
  onRepairRecoveryChanged,
  onRecoveryArchiveChanged,
  onRecoveryChanged,
  onExclusiveChange,
  onOperationFinished
}: PreviewAccountBackupControlsProps) {
  const [pending, setPending] = useState<PendingConfirmation | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [preUpdateRecovery, setPreUpdateRecovery] = useState<string | null>(null);
  const [preUpdateRecoveryError, setPreUpdateRecoveryError] = useState('');
  useEffect(() => {
    try {
      setPreUpdateRecovery(storage.getItem(PREVIEW_V65_RECOVERY_KEY));
      setPreUpdateRecoveryError('');
    } catch {
      setPreUpdateRecovery(null);
      setPreUpdateRecoveryError('The pre-update recovery copy could not be read. It was not changed.');
    }
  }, [accountId, storage, advancedOpen]);
  const [remoteRecoveryArchives, setRemoteRecoveryArchives] = useState<PreviewAccountRecoveryArchive[]>([]);
  const [remoteRecoveryLoading, setRemoteRecoveryLoading] = useState(false);
  const [remoteRecoveryError, setRemoteRecoveryError] = useState('');
  const [busy, setBusy] = useState(false);
  const [activeOperation, setActiveOperation] =
    useState<'backup' | 'restore' | 'download' | 'repair' | null>(null);
  const [message, setMessage] = useState('');
  const [error, setErrorState] = useState('');
  const [errorIncident, setErrorIncident] = useState<DiagnosticIncident | null>(null);
  const [healthCheckState, setHealthCheckState] = useState<DataHealthState>({ kind: 'idle' });
  const [healthIncident, setHealthIncident] = useState<DiagnosticIncident | null>(null);
  const [missingCompletionInspection, setMissingCompletionInspection] =
    useState<MissingCompletionInspection | null>(null);
  const [repairSyncOutcome, setRepairSyncOutcome] =
    useState<'waiting' | 'confirmed' | 'offline' | 'attention' | 'conflict' | null>(null);
  const [repairSyncPending, setRepairSyncPending] = useState(false);
  const [backupStatus, setBackupStatus] = useState<AccountBackupStatus>(
    api === null
      ? { kind: 'unavailable', message: 'Account backup is unavailable in this Preview session.' }
      : autoSyncEnabled
        ? { kind: 'checking' }
        : { kind: 'not-checked' }
  );
  const [backupStatusIncident, setBackupStatusIncident] = useState<DiagnosticIncident | null>(null);
  const operationInProgress = useRef(false);
  const statusRequestId = useRef(0);
  const remoteRecoveryRequestId = useRef(0);
  const activeAccountId = useRef(accountId);
  activeAccountId.current = accountId;
  const identityCurrentRef = useRef(isIdentityCurrent);
  const exclusiveHeld = useRef(false);
  const repairSyncBaseline = useRef<PreviewAccountSyncState | null>(null);
  const repairSyncObservedActivity = useRef(false);
  identityCurrentRef.current = isIdentityCurrent;
  const exclusiveChangeRef = useRef(onExclusiveChange);
  exclusiveChangeRef.current = onExclusiveChange;

  function setError(message: string) {
    setErrorState(message);
    setErrorIncident(null);
    setBackupStatusIncident(null);
  }

  function setDiagnosticError(message: string, incident: DiagnosticIncident) {
    setErrorState(message);
    setErrorIncident(incident);
  }

  function reportRestoreFailure(message: string, incident: DiagnosticIncident | null = null) {
    setErrorState(message);
    setErrorIncident(incident);
    onRestoreFailure?.(message);
  }

  useEffect(() => {
    remoteRecoveryRequestId.current += 1;
    setRemoteRecoveryArchives([]);
    setRemoteRecoveryError('');
    setRemoteRecoveryLoading(false);
  }, [accountId]);

  useEffect(() => {
    setHealthCheckState({ kind: 'idle' });
    setHealthIncident(null);
    setMissingCompletionInspection(null);
  }, [data, localRaw]);

  function setExclusiveLocked(locked: boolean) {
    if (exclusiveHeld.current === locked) return;
    exclusiveHeld.current = locked;
    exclusiveChangeRef.current?.(locked);
  }

  useEffect(() => {
    if (!repairSyncPending) return;
    if (syncStatus === 'checking' || syncStatus === 'pending' || syncStatus === 'saving') {
      repairSyncObservedActivity.current = true;
      return;
    }
    if (syncStatus === 'offline') {
      if (repairSyncOutcome !== 'offline') setRepairSyncOutcome('offline');
      return;
    }
    if (!repairSyncObservedActivity.current && syncStatus === repairSyncBaseline.current) return;
    if (syncStatus === 'account') {
      setRepairSyncOutcome('confirmed');
      setRepairSyncPending(false);
    } else if (syncStatus === 'conflict') {
      setRepairSyncOutcome('conflict');
      setRepairSyncPending(false);
    } else if (syncStatus === 'attention') {
      setRepairSyncOutcome('attention');
      setRepairSyncPending(false);
    }
  }, [repairSyncOutcome, repairSyncPending, syncStatus]);

  async function checkDeviceData() {
    if (healthCheckState.kind === 'checking') return;
    setMessage('');
    setError('');
    setHealthIncident(null);
    setHealthCheckState({ kind: 'checking' });
    onRestoreFailure?.(null);
    setMissingCompletionInspection(null);
    setRepairSyncOutcome(null);
    setRepairSyncPending(false);
    await new Promise<void>(resolve => window.setTimeout(resolve, 0));
    try {
      createValidatedPreviewAccountDocument(data, currentDate);
      setHealthCheckState({
        kind: localSaveConfirmed ? 'success' : 'warning',
        message: localSaveConfirmed
          ? 'Structural validation passed for this browser’s loaded data. This does not prove completeness, account synchronization, or historical backup recoverability. No storage or account data was changed.'
          : 'Structural validation passed for the loaded data, but its local save is not confirmed. This does not prove completeness, account synchronization, or historical backup recoverability. No storage or account data was changed.'
      });
    } catch (validationError) {
      const missingCompletionError = validationError instanceof PreviewAccountBackupError
        && validationError.diagnostic?.code === 'preview.strength.completion-link.invalid';
      let missingCompletion: MissingCompletionInspection | null = null;
      if (validationError instanceof PreviewAccountBackupError
        && missingCompletionError) {
        missingCompletion = inspectSingleMissingCompletion(data, validationError.diagnostic);
      }
      setMissingCompletionInspection(missingCompletion);
      const affectedWorkoutCount = validationError instanceof PreviewAccountBackupError
        ? validationError.diagnostic?.affectedRecordUniqueCount ?? 0
        : 0;
      const message = missingCompletionError
        ? missingCompletion
          ? 'One workout has a missing completion link. Your data was not changed.'
          : affectedWorkoutCount > 1
            ? `${affectedWorkoutCount} workouts have missing completion links. Your data was not changed.`
            : 'A workout has a missing completion link. Your data was not changed.'
        : 'This browser’s data could not be validated. Your data was not changed.';
      setHealthCheckState({ kind: 'error', message });
      setHealthIncident(createBackupDiagnosticIncident(
        validationError,
        'data-validation',
        'data-validation'
      ));
    }
  }

  function beginRepair() {
    setMessage('');
    setError('');
    if (!enabled || syncBusy || !autoSyncEnabled || !api || busy
      || operationInProgress.current || !isIdentityCurrent() || !accountId.trim() || localRaw === null) {
      setError('Repair is unavailable until this signed-in account and its saved device copy are ready.');
      return;
    }
    if (syncStatus === 'conflict') {
      setError('The device and account copies are in conflict. Resolve that conflict before repairing this workout.');
      return;
    }
    try {
      if (storage.getItem(PREVIEW_STORAGE_KEY) !== localRaw) {
        setMissingCompletionInspection(null);
        setError('The saved device data changed. Run Check data again; no repair was made.');
        return;
      }
    } catch (storageError) {
      setError(`The saved device data could not be checked. No repair was made. ${errorMessage(storageError)}`);
      return;
    }
    const candidate = currentApprovedRepairCandidate(data, currentDate);
    if (!candidate || candidate.workoutId !== missingCompletionInspection?.workoutId) {
      setMissingCompletionInspection(null);
      setError('The approved workout no longer matches the diagnostic. Run Check data again; no repair was made.');
      return;
    }
    setExclusiveLocked(true);
    statusRequestId.current += 1;
    setPending({
      kind: 'repair',
      workoutId: candidate.workoutId,
      expectedAccountId: accountId,
      expectedLocalRaw: localRaw
    });
  }

  const refreshBackupStatus = useCallback(async () => {
    const requestId = ++statusRequestId.current;
    setBackupStatusIncident(null);
    if (!api) {
      setBackupStatus({
        kind: 'unavailable',
        message: 'Account backup is unavailable in this Preview session.'
      });
      return;
    }
    setBackupStatus({ kind: 'checking' });
    try {
      const record = await api.read();
      if (requestId !== statusRequestId.current || !identityCurrentRef.current()) return;
      if (!record) {
        setBackupStatus({ kind: 'empty' });
        return;
      }
      validatePreviewAccountBackup(record, currentDate);
      setBackupStatus({
        kind: 'available',
        revision: record.revision,
        updatedAt: record.updatedAt
      });
    } catch (requestError) {
      if (requestId !== statusRequestId.current || !identityCurrentRef.current()) return;
      const stage = requestError instanceof PreviewAccountBackupError && requestError.kind === 'invalid'
        ? 'data-validation'
        : 'cloud-download';
      setBackupStatus({ kind: 'unavailable', message: errorMessage(requestError, stage) });
      setBackupStatusIncident(createBackupDiagnosticIncident(requestError, stage, 'backup-history'));
    }
  }, [api, currentDate]);

  useEffect(() => {
    if (!autoSyncEnabled) {
      statusRequestId.current += 1;
      setBackupStatus(api === null
        ? { kind: 'unavailable', message: 'Account backup is unavailable in this Preview session.' }
        : { kind: 'not-checked' });
      return () => {
        statusRequestId.current += 1;
        if (exclusiveHeld.current) {
          exclusiveHeld.current = false;
          exclusiveChangeRef.current?.(false);
        }
      };
    }
    void refreshBackupStatus();
    return () => {
      statusRequestId.current += 1;
      if (exclusiveHeld.current) {
        exclusiveHeld.current = false;
        exclusiveChangeRef.current?.(false);
      }
    };
  }, [refreshBackupStatus, autoSyncEnabled, api]);

  useEffect(() => {
    if (verifiedAccountStatus === null) return;
    statusRequestId.current += 1;
    setBackupStatus(verifiedAccountStatus);
  }, [verifiedAccountStatus]);

  async function beginBackup() {
    if (!enabled || syncBusy || !api || busy || operationInProgress.current || !isIdentityCurrent()) return;
    setExclusiveLocked(true);
    operationInProgress.current = true;
    statusRequestId.current += 1;
    setBusy(true);
    setActiveOperation('backup');
    setMessage('');
    setError('');
    setBackupStatusIncident(null);
    let keepLockedForConfirmation = false;
    let stage: DiagnosticStage = 'data-validation';
    try {
      const document = createValidatedPreviewAccountDocument(data, currentDate);
      if (storage.getItem(PREVIEW_STORAGE_KEY) !== localRaw) {
        setError('This browser’s preview changed since it was saved. Save or reload the current preview before backing up.');
        return;
      }
      stage = 'cloud-download';
      const cloud = await api.read();
      if (!isIdentityCurrent()) return;
      if (!cloud) {
        setBackupStatus({ kind: 'empty' });
        if (storage.getItem(PREVIEW_STORAGE_KEY) !== localRaw) {
          setError('This browser’s preview changed while the backup was being prepared. No account data was changed; try again.');
          return;
        }
        stage = 'cloud-upload';
        await api.save(document, 0);
        if (!isIdentityCurrent()) return;
        setMessage('This device’s data was saved to your account.');
        void refreshBackupStatus();
        return;
      }
      const validated = validatePreviewAccountBackup(cloud, currentDate);
      setBackupStatus({
        kind: 'available',
        revision: cloud.revision,
        updatedAt: cloud.updatedAt
      });
      if (previewEnvelopesEqual(validated.envelope, document)) {
        if (storage.getItem(PREVIEW_STORAGE_KEY) !== localRaw) {
          setError('This browser’s preview changed while the backup was being prepared. Review the current data and try again.');
          return;
        }
        setMessage('Your account copy already matches this device.');
        return;
      }
      setPending({
        kind: 'backup',
        document,
        expectedRevision: cloud.revision,
        expectedLocalRaw: localRaw
      });
      keepLockedForConfirmation = true;
    } catch (requestError) {
      if (requestError instanceof PreviewAccountBackupError && requestError.kind === 'stale') {
        setPending(null);
      }
      if (isIdentityCurrent()) {
        setBackupStatus({ kind: 'unavailable', message: errorMessage(requestError, stage) });
      }
      const incident = createBackupDiagnosticIncident(requestError, stage, 'backup-capture');
      setDiagnosticError(backupFailureMessage(requestError, stage), incident);
    } finally {
      operationInProgress.current = false;
      setBusy(false);
      setActiveOperation(null);
      if (!keepLockedForConfirmation) {
        setExclusiveLocked(false);
        onOperationFinished?.();
      }
    }
  }

  async function beginRestore() {
    if ((!enabled && !restoreInvalidDeviceAvailable)
      || syncBusy || !api || busy || operationInProgress.current || !isIdentityCurrent()) return;
    setExclusiveLocked(true);
    operationInProgress.current = true;
    statusRequestId.current += 1;
    setBusy(true);
    setActiveOperation('restore');
    setMessage('');
    setError('');
    onRestoreFailure?.(null);
    setMissingCompletionInspection(null);
    setRepairSyncOutcome(null);
    setRepairSyncPending(false);
    let restorePhase = 'device source check';
    let keepLockedForConfirmation = false;
    try {
      if (storage.getItem(PREVIEW_STORAGE_KEY) !== localRaw) {
        reportRestoreFailure('Restore stopped during device source check: this browser’s preview changed since it was saved. Save or reload the current preview before restoring.');
        return;
      }
      restorePhase = 'account read';
      const cloud = await api.read();
      if (!isIdentityCurrent()) {
        reportRestoreFailure('Restore stopped during account identity check: the signed-in account changed. No local data was replaced.');
        return;
      }
      if (!cloud) {
        setBackupStatus({ kind: 'empty' });
        const message = 'Restore stopped during account read: no account backup was found. This browser’s data was not changed.';
        setMessage(message);
        reportRestoreFailure(message);
        return;
      }
      restorePhase = 'account validation';
      const validated = validatePreviewAccountBackup(cloud, currentDate);
      setBackupStatus({
        kind: 'available',
        revision: cloud.revision,
        updatedAt: cloud.updatedAt
      });
      let localEnvelope: PreviewEnvelope | null = null;
      if (!restoreInvalidDeviceAvailable) {
        restorePhase = 'device source validation';
        if (localRaw === null) {
          localEnvelope = createValidatedPreviewAccountDocument(data, currentDate);
        } else {
          const local = parsePreviewBackup(localRaw, currentDate);
          if (local.valid) localEnvelope = local.envelope;
        }
      }
      restorePhase = 'device source check';
      if (storage.getItem(PREVIEW_STORAGE_KEY) !== localRaw) {
        reportRestoreFailure('Restore stopped during device source check: this browser’s preview changed while the account backup was being read. No local data was changed.');
        return;
      }
      if (localEnvelope !== null && previewEnvelopesEqual(validated.envelope, localEnvelope)) {
        setMessage('This device already matches the account copy.');
        return;
      }
      if (storage.getItem(PREVIEW_STORAGE_KEY) !== localRaw) {
        reportRestoreFailure('Restore stopped during device source check: this browser’s preview changed since it was saved. Save or reload the current preview before restoring.');
        return;
      }
      setPending({
        kind: 'restore',
        data: validated.data,
        expectedRevision: cloud.revision,
        expectedLocalRaw: localRaw
      });
      keepLockedForConfirmation = true;
    } catch (requestError) {
      if (isIdentityCurrent()) {
        const stage = restoreDiagnosticStage(restorePhase);
        const message = `Restore stopped during ${restorePhase}: ${errorMessage(requestError, stage)}`;
        setBackupStatus({ kind: 'unavailable', message });
        const incident = createBackupDiagnosticIncident(
          requestError,
          stage,
          'apply-cloud-data'
        );
        reportRestoreFailure(message, incident);
      } else {
        reportRestoreFailure('Restore stopped during account identity check: the signed-in account changed. No local data was replaced.');
      }
    } finally {
      operationInProgress.current = false;
      setBusy(false);
      setActiveOperation(null);
      if (!keepLockedForConfirmation) {
        setExclusiveLocked(false);
        onOperationFinished?.();
      }
    }
  }

  async function downloadAccountBackup() {
    if ((!enabled && !restoreInvalidDeviceAvailable)
      || syncBusy || !api || busy || operationInProgress.current || !isIdentityCurrent()) return;
    setExclusiveLocked(true);
    operationInProgress.current = true;
    statusRequestId.current += 1;
    setBusy(true);
    setActiveOperation('download');
    setMessage('');
    setError('');
    setBackupStatusIncident(null);
    let stage: DiagnosticStage = 'cloud-download';
    try {
      const record = await api.read();
      if (!isIdentityCurrent()) return;
      if (!record) {
        setBackupStatus({ kind: 'empty' });
        setMessage('No account backup was found. No data was changed.');
        return;
      }
      stage = 'data-validation';
      const validated = validatePreviewAccountBackup(record, currentDate);
      setBackupStatus({
        kind: 'available',
        revision: record.revision,
        updatedAt: record.updatedAt
      });
      stage = 'unknown';
      const downloadError = downloadRecovery(JSON.stringify(validated.envelope, null, 2));
      if (downloadError) throw new Error(downloadError);
      setMessage('The account copy was downloaded. No account data was changed.');
    } catch (requestError) {
      if (isIdentityCurrent()) {
        setBackupStatus({ kind: 'unavailable', message: errorMessage(requestError, stage) });
      }
      const incident = createBackupDiagnosticIncident(requestError, stage, 'backup-history');
      setDiagnosticError(backupFailureMessage(requestError, stage), incident);
    } finally {
      operationInProgress.current = false;
      setBusy(false);
      setActiveOperation(null);
      setExclusiveLocked(false);
      onOperationFinished?.();
    }
  }

  async function confirmPending() {
    if (!pending) return;
    if (!isIdentityCurrent()) {
      if (pending.kind === 'repair') {
        setPending(null);
        setError('The signed-in account changed after confirmation. No repair was made.');
        setExclusiveLocked(false);
        onOperationFinished?.();
      } else if (pending.kind === 'restore') {
        setPending(null);
        setMissingCompletionInspection(null);
        reportRestoreFailure('Restore stopped during account identity check: the signed-in account changed. No local data was replaced.');
        setExclusiveLocked(false);
        onOperationFinished?.();
      }
      return;
    }
    if (syncBusy || !api || busy || operationInProgress.current) return;
    operationInProgress.current = true;
    statusRequestId.current += 1;
    setBusy(true);
    setActiveOperation(pending.kind);
    setMessage('');
    setError('');
    if (pending.kind === 'restore') {
      onRestoreFailure?.(null);
      setMissingCompletionInspection(null);
      setHealthCheckState({ kind: 'idle' });
      setHealthIncident(null);
      setRepairSyncOutcome(null);
      setRepairSyncPending(false);
    }
    let restorePhase = 'account read';
    try {
      if (pending.kind === 'repair') {
        if (!autoSyncEnabled || syncStatus === 'conflict'
          || pending.expectedAccountId !== accountId
          || pending.expectedLocalRaw !== localRaw
          || storage.getItem(PREVIEW_STORAGE_KEY) !== pending.expectedLocalRaw) {
          setPending(null);
          setError('The signed-in account or saved device data changed after confirmation. No repair was made.');
          return;
        }
        const candidate = currentApprovedRepairCandidate(data, currentDate);
        if (!candidate || candidate.workoutId !== pending.workoutId) {
          setPending(null);
          setMissingCompletionInspection(null);
          setError('The approved workout no longer matches the diagnostic. No repair was made.');
          return;
        }
        const recovery = preservePreviewBeforeStrengthRepair(storage, pending.expectedLocalRaw);
        onRepairRecoveryChanged?.();
        if (recovery.kind !== 'preserved') {
          setPending(null);
          setError(recovery.kind === 'conflict' || recovery.kind === 'error'
            ? recovery.message
            : 'No repair-specific recovery copy was created. No workout repair was written.');
          return;
        }
        if (!isIdentityCurrent() || pending.expectedAccountId !== accountId
          || storage.getItem(PREVIEW_STORAGE_KEY) !== pending.expectedLocalRaw
          || pending.expectedLocalRaw !== localRaw) {
          setPending(null);
          setError('The account or saved device data changed while preserving recovery. No repair was made.');
          return;
        }
        const repairedData = removeApprovedWorkoutAssociation(data, candidate.workoutId);
        if (!repairedData) {
          setPending(null);
          setError('The approved workout is no longer unique. No repair was made.');
          return;
        }
        try {
          createValidatedPreviewAccountDocument(repairedData, currentDate);
        } catch (validationError) {
          setPending(null);
          setError(`The repaired preview failed validation. No workout repair was written or synced. The exact source is preserved in the repair-specific archive. ${errorMessage(validationError)}`);
          return;
        }
        if (storage.getItem(PREVIEW_STORAGE_KEY) !== pending.expectedLocalRaw
          || pending.expectedLocalRaw !== localRaw
          || !isIdentityCurrent()
          || pending.expectedAccountId !== accountId) {
          setPending(null);
          setError('The account or saved device data changed before saving. No repair was made.');
          return;
        }
        repairSyncBaseline.current = syncStatus;
        repairSyncObservedActivity.current = syncStatus === 'offline';
        const writeError = onRepair(repairedData, pending.expectedLocalRaw);
        if (writeError) {
          repairSyncBaseline.current = null;
          setPending(null);
          setError(`The repair save was not confirmed. The exact source is preserved in the repair-specific archive; no account sync was started. ${writeError}`);
          return;
        }
        onRecoveryChanged(pending.expectedLocalRaw);
        setPending(null);
        setMissingCompletionInspection(null);
        setRepairSyncOutcome(syncStatus === 'offline' ? 'offline' : 'waiting');
        setRepairSyncPending(true);
        setMessage('Local save: confirmed.');
        return;
      }

      if (pending.kind === 'backup') {
        if (storage.getItem(PREVIEW_STORAGE_KEY) !== pending.expectedLocalRaw
          || pending.expectedLocalRaw !== localRaw) {
          setPending(null);
          setError('This browser’s preview changed after confirmation. No account data was replaced; back up again to review the latest copy.');
          return;
        }
        await api.save(pending.document, pending.expectedRevision);
        if (!isIdentityCurrent()) return;
        setPending(null);
        setMessage('The account copy was updated.');
        void refreshBackupStatus();
        return;
      }

      const latestCloud = await api.read();
      if (!isIdentityCurrent()) {
        setPending(null);
        reportRestoreFailure('Restore stopped during account identity check: the signed-in account changed. No local data was replaced.');
        return;
      }
      restorePhase = 'account revision check';
      if (!latestCloud || latestCloud.revision !== pending.expectedRevision) {
        setPending(null);
        reportRestoreFailure('Restore stopped during account revision check: the account backup changed after confirmation. No data was replaced; review the latest copy and try again.');
        return;
      }
      restorePhase = 'account validation';
      const validated = validatePreviewAccountBackup(latestCloud, currentDate);
      restorePhase = 'device source check';
      if (storage.getItem(PREVIEW_STORAGE_KEY) !== pending.expectedLocalRaw
        || pending.expectedLocalRaw !== localRaw) {
        setPending(null);
        reportRestoreFailure('Restore stopped during device source check: this browser’s preview changed after confirmation. No data was replaced; review the current copy and try again.');
        return;
      }
      restorePhase = 'recovery preservation';
      const recovery = preservePreviewBeforeCloudRestore(storage, pending.expectedLocalRaw);
      if (recovery.kind !== 'preserved' && recovery.kind !== 'not-needed') {
        setPending(null);
        reportRestoreFailure(`Restore stopped during recovery preservation: ${recovery.message}`);
        return;
      }
      onRecoveryArchiveChanged?.();
      if (!isIdentityCurrent()) {
        setPending(null);
        reportRestoreFailure('Restore stopped during account identity check: the signed-in account changed. The device copy was preserved; no replacement was made.');
        return;
      }
      restorePhase = 'local replacement';
      const writeError = onRestore(validated.data, pending.expectedLocalRaw, 'manual-recovery');
      if (writeError) {
        setPending(null);
        reportRestoreFailure(`Restore stopped during local replacement: ${writeError}`);
        return;
      }
      onRecoveryChanged(pending.expectedLocalRaw);
      setPending(null);
      setMissingCompletionInspection(null);
      setRepairSyncOutcome(null);
      setRepairSyncPending(false);
      setBackupStatus({
        kind: 'available',
        revision: latestCloud.revision,
        updatedAt: latestCloud.updatedAt
      });
      onRestoreFailure?.(null);
      setMessage('The account copy replaced this device’s data. The previous device copy is available as a recovery copy.');
    } catch (requestError) {
      setPending(null);
      if (isIdentityCurrent()) {
        const stage = pending.kind === 'restore'
          ? restoreDiagnosticStage(restorePhase)
          : pending.kind === 'backup' ? 'cloud-upload' : 'device-save';
        const operation = pending.kind === 'restore'
          ? 'apply-cloud-data'
          : pending.kind === 'backup' ? 'backup-capture' : 'retry-save';
        const message = pending.kind === 'restore'
          ? `Restore stopped during ${restorePhase}: ${errorMessage(requestError, stage)}`
          : errorMessage(requestError, stage);
        setBackupStatus({ kind: 'unavailable', message });
        const incident = createBackupDiagnosticIncident(requestError, stage, operation);
        if (pending.kind === 'restore') reportRestoreFailure(message, incident);
        else setDiagnosticError(message, incident);
      } else {
        if (pending.kind === 'restore') {
          reportRestoreFailure('Restore stopped during account identity check: the signed-in account changed. No local data was replaced.');
        }
      }
    } finally {
      operationInProgress.current = false;
      setBusy(false);
      setActiveOperation(null);
      setExclusiveLocked(false);
      onOperationFinished?.();
    }
  }

  function cancelPending() {
    if (operationInProgress.current) return;
    setPending(null);
    setExclusiveLocked(false);
    onOperationFinished?.();
  }

  function closeRecovery() {
    if (pending && !operationInProgress.current) cancelPending();
    setAdvancedOpen(false);
  }

  function openRecovery() {
    setAdvancedOpen(true);
    setRemoteRecoveryArchives([]);
    setRemoteRecoveryError('');
    if (recoveryReviewReadOnly) return;
    if (!api?.listRecoveries) return;
    const requestId = ++remoteRecoveryRequestId.current;
    const requestedAccountId = accountId;
    const isRequestCurrent = () => {
      if (requestId !== remoteRecoveryRequestId.current
        || activeAccountId.current !== requestedAccountId) return false;
      return isIdentityCurrent();
    };
    let identityCurrent = false;
    try {
      identityCurrent = isIdentityCurrent();
    } catch {
      setRemoteRecoveryError('The signed-in account could not be verified. No recovery archive was changed.');
      return;
    }
    if (!identityCurrent) {
      setRemoteRecoveryError('The signed-in account changed. No recovery archive was changed.');
      return;
    }
    setRemoteRecoveryLoading(true);
    void api.listRecoveries().then(archives => {
      if (!isRequestCurrent()) return;
      const validArchives: PreviewAccountRecoveryArchive[] = [];
      let invalidArchiveFound = false;
      for (const archive of archives) {
        try {
          validatePreviewAccountBackup({
            document: archive.document,
            schemaVersion: archive.schemaVersion,
            revision: archive.revision,
            updatedAt: archive.updatedAt
          }, currentDate);
          validArchives.push(archive);
        } catch {
          invalidArchiveFound = true;
        }
      }
      setRemoteRecoveryArchives(validArchives);
      if (invalidArchiveFound) {
        setRemoteRecoveryError(
          'One or more preserved account copies failed validation. They were left unchanged and were not offered for download.'
        );
      }
    }).catch(() => {
      try {
        if (isRequestCurrent()) {
          setRemoteRecoveryError('The preserved account copies could not be loaded. No archive or account data was changed.');
        }
      } catch {
        if (requestId === remoteRecoveryRequestId.current
          && activeAccountId.current === requestedAccountId) {
          setRemoteRecoveryError('The signed-in account could not be verified. No recovery archive was changed.');
        }
      }
    }).finally(() => {
      if (requestId === remoteRecoveryRequestId.current
        && activeAccountId.current === requestedAccountId) {
        setRemoteRecoveryLoading(false);
      }
    });
  }

  const pendingBackup = pending?.kind === 'backup';
  const pendingRestore = pending?.kind === 'restore';
  const pendingRepair = pending?.kind === 'repair';
  const repairCandidate = missingCompletionInspection
    ? currentApprovedRepairCandidate(data, currentDate)
    : null;
  const accountActionDisabled = !enabled || syncBusy || !api || busy;
  const restoreActionDisabled = (!enabled && !restoreInvalidDeviceAvailable) || syncBusy || !api || busy;
  const repairActionDisabled = accountActionDisabled || !autoSyncEnabled || syncStatus === 'conflict'
    || !accountId.trim();
  const downloadActionDisabled = (!enabled && !restoreInvalidDeviceAvailable) || syncBusy || !api || busy;
  const recoveryDisabledMessage = !localSaveConfirmed
    ? localSavePending
      ? 'This device’s local save is still in progress. Close Troubleshooting to view Save & sync; closing will not cancel an operation already started.'
      : restoreInvalidDeviceAvailable
        ? 'This device’s saved copy could not be validated. Account sync is paused; the validated account copy can replace it after you confirm and the exact device source is preserved.'
      : 'This device’s local save is not confirmed. Close Troubleshooting to review Save & sync before retrying; account sync will not start until the local save succeeds.'
    : syncBusy
      ? `This device’s local save is confirmed. Account sync is ${syncStatus === 'checking' ? 'checking' : 'saving'}; close Troubleshooting to view Save & sync. Closing will not cancel a confirmed operation.`
      : recoveryOperationLocked
        ? 'A recovery operation is in progress. Close Troubleshooting to view Save & sync; closing will not cancel a confirmed operation.'
        : 'Account recovery is temporarily unavailable.';

  return (
    <>
      {healthCheckInParent && (
        <section className="preview-account-backup__health" aria-labelledby="preview-account-health-title">
          <div className="preview-account-backup__health-heading">
            <h3 id="preview-account-health-title">Data health</h3>
            <p>Structural checks do not prove completeness, account synchronization, or historical backup recoverability.</p>
          </div>
          <button
            type="button"
            className="btn mini ghost preview-account-backup__health-action"
            onClick={() => void checkDeviceData()}
            disabled={healthCheckState.kind === 'checking'}
          >
            {healthCheckState.kind === 'checking' ? 'Checking…' : 'Check this browser’s data'}
          </button>
          <DataHealthFeedback
            pending={pending !== null}
            state={healthCheckState}
            inspection={missingCompletionInspection}
            incident={healthIncident}
          />
        </section>
      )}
      <button
        type="button"
        className="preview-account-backup__entry"
        onClick={openRecovery}
      >
        <span className="preview-account-backup__row-copy">
          <span className="preview-account-backup__row-title">Troubleshooting</span>
          <span className="preview-account-backup__row-description">Resolve a sync problem or access recovery files.</span>
        </span>
        <span className="preview-account-backup__row-action" aria-hidden="true">›</span>
      </button>
      {advancedOpen && (
        <MoneyGoalDialog
          title="Troubleshooting"
          titleId="preview-account-backup-dialog-title"
          labelledBy="preview-account-backup-dialog-title"
          intro={recoveryReviewReadOnly
            ? 'Account reads, writes, and sync are blocked during this read-only recovery review.'
            : 'Account-copy tools for this signed-in account. Replacing a copy is not a merge.'}
          phoneFullScreen
          dialogClassName="preview-account-backup-dialog"
          closeLabel="Close Troubleshooting"
          closeButtonId="preview-account-backup-close"
          initialFocusId="preview-account-backup-close"
          scrollableBody
          onClose={closeRecovery}
        >
          <div className="preview-account-backup__dialog-content">
            {recoveryReviewReadOnly ? (
              <p className="preview-account-backup__note">
                Account reads, writes, and sync are blocked during this read-only recovery review. Download the exact saved source below; it will remain unchanged.
              </p>
            ) : !autoSyncEnabled && (
              <p className="preview-account-backup__note">
                Cross-device sync is off. These account actions run only when you choose them.
              </p>
            )}
            {!api && !recoveryReviewReadOnly && (
              <p className="preview-account-backup__error" role="alert">
                Account recovery is not configured in this Preview.
              </p>
            )}
            {!healthCheckInParent && (
              <>
                <RecoveryActionRow
                  title="Check this browser’s data"
                  description="Run a structural check of loaded data only. It does not prove completeness, account sync, or historical backup recoverability."
                  disabled={healthCheckState.kind === 'checking'}
                  onClick={() => void checkDeviceData()}
                />
                <DataHealthFeedback
                  pending={pending !== null}
                  state={healthCheckState}
                  inspection={missingCompletionInspection}
                  incident={healthIncident}
                />
              </>
            )}
            <section className="preview-account-backup__troubleshooting">
              <h3>Resolve a sync problem</h3>
              <p>These are exceptional replacement actions, not ordinary sync. Review the source, destination, and scope before continuing.</p>
              <div className="preview-account-backup__rows">
              {repairCandidate
                && repairCandidate.workoutId === missingCompletionInspection?.workoutId
                && (
                  <RecoveryActionRow
                    title="Repair this workout’s broken Rhythm link"
                    description="Keep the workout and remove only its broken Rhythm association."
                    disabled={repairActionDisabled}
                    onClick={beginRepair}
                  />
                )}
              <RecoveryActionRow
                title="Save this device’s copy to account"
                description="Copy the data saved on this device to your account."
                disabled={accountActionDisabled}
                busy={activeOperation === 'backup'}
                onClick={() => void beginBackup()}
              />
              <RecoveryActionRow
                title="Replace this device’s data with account copy"
                description="Replace local data with the account copy. This is not a merge."
                disabled={restoreActionDisabled}
                busy={activeOperation === 'restore'}
                onClick={() => void beginRestore()}
              />
              <RecoveryActionRow
                title="Download account copy"
                description="Download the current data stored in your account without replacing this device."
                disabled={downloadActionDisabled}
                busy={activeOperation === 'download'}
                onClick={() => void downloadAccountBackup()}
              />
              </div>
            </section>
            {!enabled && (
              <p className="preview-account-backup__note">
                {recoveryDisabledMessage}
              </p>
            )}
            {(localRaw !== null || importRecoverySourceRaw !== null || importRecoveryRaw !== null
              || importRecoveryArchiveRaw !== null || localRecoveryRaw !== null || repairRecoveryRaw !== null
              || cloudRecoveryRaw !== null || deviceRecoveryRaw !== null
              || syncRecoveryCopies.length > 0 || syncRecoveryError !== ''
              || preUpdateRecovery !== null || preUpdateRecoveryError !== ''
              || remoteRecoveryArchives.length > 0 || remoteRecoveryLoading || remoteRecoveryError !== '') && (
              <section className="preview-account-backup__troubleshooting">
                <h3>Recovery files</h3>
                <p>Download preserved sources and safety copies. Downloads do not change account or device data.</p>
                <div className="preview-account-backup__rows preview-account-backup__recovery-files">
                {localRaw !== null && (
                  <RecoveryActionRow
                    title="Download exact saved source"
                    description="Download this device’s stored document unchanged."
                    onClick={() => setMessage(
                      downloadRecovery(localRaw, 'tend-device-exact-saved-source.json')
                        ?? 'Exact saved source downloaded unchanged.'
                    )}
                  />
                )}
                {importRecoverySourceRaw !== null && (
                  <RecoveryActionRow
                    title="Download original imported backup"
                    description="Download the original file preserved at import."
                    onClick={() => setMessage(
                      downloadRecovery(importRecoverySourceRaw, 'tend-device-original-backup.json')
                        ?? 'Original imported backup downloaded.'
                    )}
                  />
                )}
                {importRecoveryRaw !== null && (
                  <RecoveryActionRow
                    title="Download preserved device copy"
                    description="Download the most recent device copy saved before a replacement."
                    onClick={() => setMessage(
                      downloadRecovery(importRecoveryRaw, 'tend-device-preserved-copy.json')
                        ?? 'Preserved device copy downloaded.'
                    )}
                  />
                )}
                {importRecoveryArchiveRaw !== null && (
                  <RecoveryActionRow
                    title="Download recovery archive"
                    description="Download the append-only archive of preserved device copies and original backup files."
                    onClick={() => setMessage(
                      downloadRecovery(importRecoveryArchiveRaw, 'tend-device-recovery-archive.json')
                        ?? 'Recovery archive downloaded.'
                    )}
                  />
                )}
                {localRecoveryRaw !== null && (
                  <RecoveryActionRow
                    title="Download pre-restore copy"
                    description="Download the device data preserved before its last account restore."
                    onClick={() => setMessage(
                      downloadRecovery(localRecoveryRaw)
                        ?? 'The pre-restore device copy was downloaded.'
                    )}
                  />
                )}
                {repairRecoveryRaw !== null && (
                  <RecoveryActionRow
                    title="Download workout-repair source copy"
                    description="Download the exact device data preserved before the targeted workout repair."
                    onClick={() => setMessage(
                      downloadRecovery(repairRecoveryRaw, 'tend-preview-before-workout-repair.json')
                        ?? 'The workout-repair source copy was downloaded.'
                    )}
                  />
                )}
                {preUpdateRecoveryError && <p role="status">{preUpdateRecoveryError}</p>}
                {preUpdateRecovery !== null && (
                  <RecoveryActionRow
                    title="Download pre-update copy"
                    description="Download the exact device data preserved before this app update."
                    onClick={() => setMessage(downloadRecovery(preUpdateRecovery, 'tend-before-spark-connection-update.json')
                      ?? 'The pre-update copy was downloaded.')}
                  />
                )}
                {syncRecoveryError && <p role="status">{syncRecoveryError}</p>}
                {syncRecoveryCopies.map(copy => (
                  <RecoveryActionRow
                    key={copy.key}
                    title="Download preserved sync copy"
                    description={`Account revision ${copy.key.split(':').at(-1)} preserved before keeping this device’s copy.`}
                    onClick={() => setMessage(
                      downloadRecovery(copy.raw, `tend-sync-recovery-${copy.key.split(':').at(-1)}.json`)
                        ?? 'The preserved sync copy was downloaded.'
                    )}
                  />
                ))}
                {cloudRecoveryRaw !== null && (
                  <RecoveryActionRow
                    title="Download previous account copy"
                    description="Download the account data preserved before replacing it."
                    onClick={() => setMessage(
                      downloadRecovery(cloudRecoveryRaw, 'tend-preview-before-account-sync.json')
                        ?? 'The previous account copy was downloaded.'
                    )}
                  />
                )}
                {remoteRecoveryArchives
                  .filter(archive => archive.revision !== recoveryRevision(cloudRecoveryRaw))
                  .map(archive => (
                    <RecoveryActionRow
                      key={archive.revision}
                      title="Download preserved account copy"
                      description={`Preserved before replacement; account copy last updated ${formatBackupDate(archive.updatedAt)}.`}
                      onClick={() => {
                        try {
                          const raw = JSON.stringify(archive.document, null, 2);
                          if (typeof raw !== 'string') throw new Error('not-serializable');
                          setMessage(downloadRecovery(
                            raw,
                            `tend-preview-account-revision-${archive.revision}-recovery.json`
                          ) ?? 'Previous account copy downloaded unchanged.');
                        } catch {
                          setRemoteRecoveryError(
                            'This preserved account copy could not be serialized for download. It was left unchanged.'
                          );
                        }
                      }}
                    />
                  ))}
                {deviceRecoveryRaw !== null && (
                  <RecoveryActionRow
                    title="Download previous device copy"
                    description="Download the device data preserved before restoring the account copy."
                    onClick={() => setMessage(
                      downloadRecovery(deviceRecoveryRaw, 'tend-preview-before-device-restore.json')
                        ?? 'The previous device copy was downloaded.'
                    )}
                  />
                )}
                </div>
              </section>
            )}
            {remoteRecoveryLoading && (
              <p className="preview-account-backup__note">Loading preserved account copies…</p>
            )}
            {remoteRecoveryError && (
              <p className="preview-account-backup__error" role="alert">{remoteRecoveryError}</p>
            )}
            {(importRecoveryError || localRecoveryError || repairRecoveryError || cloudRecoveryError || deviceRecoveryError) && (
              <p className="preview-account-backup__error" role="alert">
                {importRecoveryError || localRecoveryError || repairRecoveryError || cloudRecoveryError || deviceRecoveryError}
              </p>
            )}
            {message && <p className="preview-account-backup__message" role="status">{message}</p>}
            {repairSyncOutcome && (
              <p className="preview-account-backup__status" role="status">
                Account sync: {repairSyncOutcome === 'waiting' && 'waiting for confirmation.'}
                {repairSyncOutcome === 'confirmed' && 'confirmed.'}
                {repairSyncOutcome === 'offline' && 'not confirmed; the device is offline. Sync will retry when available.'}
                {repairSyncOutcome === 'attention' && 'not confirmed; account sync needs attention.'}
                {repairSyncOutcome === 'conflict' && 'not confirmed; the account and device copies conflict.'}
              </p>
            )}
            {error && (
              <>
                <p className="preview-account-backup__error" role="alert">{error}</p>
                {errorIncident && <DiagnosticReportDisclosure incident={errorIncident} />}
              </>
            )}
            {missingCompletionInspection && !healthCheckInParent && !pending && (
              <p className="preview-account-backup__status" role="status">
                Workout: {missingCompletionInspection.workoutName}. Date: {missingCompletionInspection.date}.
                {' '}Matching completion for the same Rhythm/date:{' '}
                {missingCompletionInspection.matchingCompletionExists ? 'yes' : 'no'}.
              </p>
            )}
            <details className="preview-account-backup__technical">
              <summary>Account-copy technical details</summary>
              <p
                className={backupStatus.kind === 'unavailable' ? 'preview-account-backup__error' : 'preview-account-backup__status'}
                role="status"
              >
                {backupStatus.kind === 'not-checked' && 'Account copy status has not been checked.'}
                {backupStatus.kind === 'checking' && 'Checking account copy…'}
                {backupStatus.kind === 'empty' && 'No account copy is available.'}
                {backupStatus.kind === 'available'
                  && `Last updated ${formatBackupDate(backupStatus.updatedAt)} · revision ${backupStatus.revision}.`}
                {backupStatus.kind === 'unavailable' && backupStatus.message}
              </p>
              <p>Account identity: {accountId.slice(-4)}.</p>
              {backupStatusIncident && (
                <DiagnosticReportDisclosure incident={backupStatusIncident} />
              )}
              <PreviewBuildLabel />
            </details>
          </div>
          {pendingBackup && (
            <MoneyGoalDialog
              title="Replace account copy?"
              titleId="preview-account-backup-confirm-title"
              labelledBy="preview-account-backup-confirm-title"
              intro="These copies differ. This replaces the account copy with this device’s saved data; this device will not change."
              closeLabel="Close Troubleshooting"
              closeButtonId="preview-account-backup-confirm-close"
              initialFocusId="preview-account-backup-confirm-close"
              scrollableBody
              onClose={closeRecovery}
            >
              <div className="money-goal-dialog__actions">
                <button type="button" className="btn mini" disabled={busy || syncBusy} onClick={() => void confirmPending()}>
                  Replace account copy
                </button>
                <button type="button" className="btn mini ghost" disabled={busy} onClick={cancelPending}>
                  Cancel
                </button>
              </div>
            </MoneyGoalDialog>
          )}
          {pendingRestore && (
            <MoneyGoalDialog
              title="Replace this device’s data?"
              titleId="preview-account-backup-confirm-title"
              labelledBy="preview-account-backup-confirm-title"
              intro="This replaces local data with the account copy; it does not merge them. The current device data is preserved as a recovery copy before replacement."
              closeLabel="Close Troubleshooting"
              closeButtonId="preview-account-backup-confirm-close"
              initialFocusId="preview-account-backup-confirm-close"
              scrollableBody
              onClose={closeRecovery}
            >
              <div className="money-goal-dialog__actions">
                <button type="button" className="btn mini" disabled={busy || syncBusy} onClick={() => void confirmPending()}>
                  Replace this device’s data
                </button>
                <button type="button" className="btn mini ghost" disabled={busy} onClick={cancelPending}>
                  Cancel
                </button>
              </div>
            </MoneyGoalDialog>
          )}
          {pendingRepair && (
            <MoneyGoalDialog
              title="Repair this workout’s Rhythm link?"
              titleId="preview-account-backup-confirm-title"
              labelledBy="preview-account-backup-confirm-title"
              intro={`The ${repairWorkoutName} workout from ${repairWorkoutDate} will stay intact in History. Only its broken Rhythm association (rhythmId, rhythmOccurrence, completionId) will be removed. The original saved data will be preserved byte-for-byte before writing, and normal sync may upload the repaired document to the signed-in account.`}
              closeLabel="Close Troubleshooting"
              closeButtonId="preview-account-backup-confirm-close"
              initialFocusId="preview-account-backup-confirm-close"
              scrollableBody
              onClose={closeRecovery}
            >
              <div className="money-goal-dialog__actions">
                <button type="button" className="btn mini" disabled={busy || syncBusy} onClick={() => void confirmPending()}>
                  Repair this workout
                </button>
                <button type="button" className="btn mini ghost" disabled={busy} onClick={cancelPending}>
                  Cancel
                </button>
              </div>
            </MoneyGoalDialog>
          )}
        </MoneyGoalDialog>
      )}
    </>
  );
}
