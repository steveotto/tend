import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { APP_DISPLAY_VERSION } from '../domain/app-version.ts';
import type { DiagnosticIncident, DiagnosticStage } from '../domain/diagnostics.ts';
import { PREVIEW_SCHEMA_VERSION } from '../domain/preview-state.ts';
import type { PreviewData, PreviewEnvelope } from '../domain/preview-state.ts';
import {
  PreviewAccountBackupError,
  createValidatedPreviewAccountDocument,
  previewEnvelopesEqual,
  validatePreviewAccountBackup
} from '../storage/preview-account-backup.ts';
import type {
  PreviewAccountBackupApi,
  PreviewAccountBackupRecord,
  PreviewAccountRecoveryArchive,
  ValidatedPreviewAccountBackup
} from '../storage/preview-account-backup.ts';
import {
  PREVIEW_STORAGE_KEY,
  preservePreviewBeforeCloudRestore,
  loadPreviewImportSyncGuard,
  resolvePreviewImportSyncGuard
} from '../storage/preview-storage.ts';
import type { PreviewStorage } from '../storage/preview-storage.ts';
import { PreviewAccountBackupControls } from './PreviewAccountBackupControls.tsx';
import { AutomaticAccountBackupPanel } from './AutomaticAccountBackupPanel.tsx';
import { DiagnosticReportDisclosure } from './DiagnosticReportDisclosure.tsx';
import type { VerifiedAccountStatus } from './PreviewAccountBackupControls.tsx';
import type { PreviewPersistenceStatus } from './PreviewDataControls.tsx';
import type { PreviewStorageDiagnostic } from '../storage/preview-storage.ts';
import { diagnosticForPreviewStorageFailure } from '../storage/preview-storage-diagnostics.ts';
import {
  backupFailureMessage,
  createBackupDiagnosticIncident
} from '../storage/preview-backup-diagnostics.ts';

import { IndexedDbPreviewImmutableRecoveryArchive } from '../storage/preview-recovery-indexeddb.ts';
import { preserveSyncRecovery, syncRecoveryPrefix } from '../storage/sync-recovery.ts';

const syncStateKey = `${PREVIEW_STORAGE_KEY}:account-sync-state`;
const syncCloudRecoveryKey = `${PREVIEW_STORAGE_KEY}:account-sync-cloud-recovery`;
const syncDeviceRecoveryKey = `${PREVIEW_STORAGE_KEY}:account-sync-device-recovery`;
const syncDebounceMs = 900;

type SyncMetadata = {
  accountId: string;
  revision: number;
  syncedEnvelope: PreviewEnvelope | null;
  syncedAt: string | null;
};

type LocalSnapshot = {
  data: PreviewData;
  raw: string | null;
  envelope: PreviewEnvelope;
};

type SyncConflict = {
  localRaw: string | null;
  localEnvelope: PreviewEnvelope;
  cloud: ValidatedPreviewAccountBackup;
  revision: number;
  updatedAt: string | null;
};

type ConflictResolutionProgress = {
  choice: 'cloud' | 'device';
  phase: 'checking' | 'preserving' | 'saving' | 'verifying' | 'restoring';
};

type ConflictReadOnlyCheckReport = {
  phase: 'account-read' | 'identity-change' | 'revision-conflict' | 'recovery-archive' | 'unexpected';
  errorCode: 'none' | 'request' | 'invalid' | 'unsupported' | 'stale' | 'recovery-conflict' | 'unknown' | 'storage-unavailable' | 'archive-invalid' | 'archive-mismatch' | 'unexpected';
  revisionMatch: 'match' | 'mismatch' | 'not-checked';
  archiveMatch: 'match' | 'mismatch' | 'missing' | 'invalid' | 'unavailable' | 'not-checked';
};

type ConflictResolutionPhase =
  | 'account-read'
  | 'identity-check'
  | 'revision-check'
  | 'device-check'
  | 'recovery-archive'
  | 'account-save'
  | 'save-verification'
  | 'post-save-bookkeeping';

type RecoveryArchiveFailureCode =
  | 'storage-unavailable'
  | 'archive-read-failed'
  | 'archive-write-failed'
  | 'archive-readback-failed'
  | 'archive-readback-missing'
  | 'archive-readback-mismatch'
  | 'archive-serialization-failed'
  | 'archive-invalid'
  | 'account-archive-write-failed'
  | 'account-archive-readback-failed'
  | 'account-archive-readback-missing'
  | 'account-archive-readback-mismatch';

class RecoveryArchivePersistenceError extends Error {
  constructor(readonly code: RecoveryArchiveFailureCode) {
    super(code);
    this.name = 'RecoveryArchivePersistenceError';
  }
}

type SyncStatus =
  | { kind: 'checking' }
  | { kind: 'device' }
  | { kind: 'pending' }
  | { kind: 'saving' }
  | { kind: 'newer-account'; revision: number; updatedAt: string | null }
  | { kind: 'account'; savedAt: string | null }
  | { kind: 'offline' }
  | { kind: 'attention'; message: string; diagnostic?: DiagnosticIncident; retryable?: boolean }
  | { kind: 'conflict' };

type PreviewAccountSyncProps = {
  children?: ReactNode;
  portalTarget: HTMLElement | null;
  recoveryPortalTarget: HTMLElement | null;
  api: PreviewAccountBackupApi | null;
  accountId: string;
  email?: string;
  authRefreshSequence: number;
  storage: PreviewStorage;
  data: PreviewData;
  localIsPristine: boolean;
  currentDate: string;
  localRaw: string | null;
  importRecoveryRaw?: string | null;
  importRecoverySourceRaw?: string | null;
  importRecoveryArchiveRaw?: string | null;
  importRecoveryError?: string | null;
  localRecoveryRaw: string | null;
  localRecoveryError: string | null;
  repairRecoveryRaw: string | null;
  repairRecoveryError: string | null;
  onRepairRecoveryChanged: () => void;
  onRecoveryArchiveChanged?: () => void;
  enabled: boolean;
  localSaveConfirmed: boolean;
  localSaveStatus: PreviewPersistenceStatus['kind'];
  localSaveDiagnostic?: PreviewStorageDiagnostic | null;
  onRetryLocalSave: () => void;
  autoSyncEnabled: boolean;
  recoveryReviewReadOnly?: boolean;
  visible: boolean;
  showHeading?: boolean;
  onAttentionChange?: (needsAttention: boolean) => void;
  onOpenRecovery: () => void;
  manualOperationLocked: boolean;
  isIdentityCurrent: () => boolean;
  onRestore: (
    data: PreviewData,
    expectedLocalRaw: string | null,
    restoreKind?: 'manual-recovery'
  ) => string | null;
  onRepair: (data: PreviewData, expectedLocalRaw: string) => string | null;
  onManualOperationLockChange: (locked: boolean) => void;
};

function syncErrorCode(error: unknown): string {
  if (error instanceof PreviewAccountBackupError) {
    if (error.kind === 'invalid' && error.diagnostic) return error.diagnostic.code;
    return `account-sync.${error.kind}`;
  }
  return 'account-sync.unknown';
}

function localSaveAttentionMessage(
  status: PreviewPersistenceStatus['kind'],
  diagnostic: PreviewStorageDiagnostic | null
): string {
  if (status === 'error') {
    if (diagnostic?.stage === 'data-validation') {
      return 'The current data failed validation before being written. It has not been synced. Keep this tab open and review the field-path diagnostic; no account data was changed.';
    }
    if (diagnostic?.safeError?.category === 'quota') {
      return 'Browser storage reported its quota as full. The current tab draft is not confirmed saved or synced. Keep this tab open; export a current-data copy before retrying. Do not clear site data or delete recovery copies.';
    }
    if (diagnostic?.safeError?.category === 'storage-denied') {
      return 'Browser storage access was denied. The current tab draft is not confirmed saved or synced. Keep this tab open; export a current-data copy before retrying. Do not clear site data or delete recovery copies.';
    }
    return 'Tend could not confirm the browser save, so these changes were not sent to your account. Keep this tab open; export a current-data copy before retrying. Do not clear site data or delete recovery copies.';
  }
  if (status === 'unavailable') {
    return 'Browser storage is unavailable, so a current device save or account sync cannot be confirmed. Keep this tab open; do not clear site data or delete recovery copies.';
  }
  if (status === 'conflict') {
    return 'The browser copy changed outside this tab. Saving and sync are paused so newer data is not overwritten; review both copies before resolving.';
  }
  if (status === 'unsupported') {
    return 'This browser copy was created by an unsupported schema version. Keep its saved source intact and review compatibility before replacing anything.';
  }
  if (status === 'corrupt') {
    return 'This browser copy did not pass validation. Keep its saved source intact and review the field-path diagnostic before replacing anything.';
  }
  return 'The browser copy needs review. Sync and restore stay paused until it is safely validated; do not replace it or clear site data.';
}

function syncFailureMessage(error: unknown, stage: DiagnosticStage): string {
  if (error instanceof PreviewAccountBackupError) {
    if (error.kind === 'invalid') {
      return 'Account data failed validation and was not applied. Review the diagnostic before taking further action.';
    }
    if (error.kind === 'stale') {
      return 'The account revision changed during sync. No account copy was overwritten; review the latest version.';
    }
    if (error.kind === 'recovery-conflict') {
      return 'A different recovery copy already exists. It was left unchanged, and no account data was replaced.';
    }
    return stage === 'cloud-upload'
      ? 'The account upload could not be confirmed. The account save status is unknown; the device copy status is shown separately.'
      : 'The account could not be checked. Its current save status is unknown.';
  }
  return `Sync failed during ${stage.replaceAll('-', ' ')}. The cause could not be confirmed; review the diagnostic before retrying.`;
}

function syncIncident(
  error: unknown,
  stage: DiagnosticStage,
  deviceSave: DiagnosticIncident['deviceSave']
): DiagnosticIncident {
  const invalid = error instanceof PreviewAccountBackupError && error.kind === 'invalid';
  const knownNoWrite = error instanceof PreviewAccountBackupError
    && (error.kind === 'stale' || error.kind === 'recovery-conflict');
  const fieldPath = error instanceof PreviewAccountBackupError ? error.diagnostic?.path : undefined;
  const code = syncErrorCode(error);
  const operation = stage === 'cloud-upload' ? 'sync-upload'
    : stage === 'cloud-download' || stage === 'data-validation' ? 'sync-download'
      : stage === 'apply-downloaded-data' ? 'apply-cloud-data'
        : 'unknown';
  return {
    code,
    stage,
    operation,
    occurredAt: new Date().toISOString(),
    appBuild: APP_DISPLAY_VERSION,
    deviceSave,
    accountSave: stage === 'data-validation' || stage === 'apply-downloaded-data'
      ? 'saved'
      : knownNoWrite || invalid ? 'rejected' : 'unknown',
    cause: {
      certainty: invalid || knownNoWrite ? 'confirmed' : 'unknown',
      code
    },
    sourceSchemaVersion: null,
    applicationSchemaVersion: PREVIEW_SCHEMA_VERSION,
    accountSchemaVersion: null,
    deviceRevision: null,
    accountRevision: null,
    safeError: error instanceof PreviewAccountBackupError && error.safeError
      ? error.safeError
      : {
      category: invalid ? 'invalid-response'
        : error instanceof PreviewAccountBackupError && error.kind === 'stale' ? 'conflict'
          : 'unknown'
      },
    fieldPaths: fieldPath ? [fieldPath] : [],
    affectedRecords: error instanceof PreviewAccountBackupError
      ? error.diagnostic?.affectedRecords ?? []
      : [],
    affectedRecordErrorCount: error instanceof PreviewAccountBackupError
      ? error.diagnostic?.affectedRecordErrorCount ?? 0
      : 0,
    affectedRecordUniqueCount: error instanceof PreviewAccountBackupError
      ? error.diagnostic?.affectedRecordUniqueCount ?? 0
      : 0,
    affectedRecordsTruncated: error instanceof PreviewAccountBackupError
      ? error.diagnostic?.affectedRecordsTruncated ?? false
      : false,
    recoveryActions: []
  };
}

function conflictResolutionFailureMessage(
  error: unknown,
  phase: ConflictResolutionPhase,
  accountSaveStarted: boolean,
  accountSaveConfirmed: boolean
): string {
  const safeMessages = new Set([
    'The new account recovery copy could not be verified. Existing recovery copies were kept; no account write was attempted.',
    'A different device recovery copy already exists. Download or preserve it before using the account version again.'
  ]);
  if (error instanceof RecoveryArchivePersistenceError) {
    switch (error.code) {
      case 'storage-unavailable':
        return 'Recovery storage is unavailable (storage-unavailable). No account write was attempted; existing archives were not changed.';
      case 'archive-read-failed':
        return 'The recovery archive could not be read (archive-read-failed). No account write was attempted; no archive was overwritten.';
      case 'archive-write-failed':
        return 'The recovery archive write failed (archive-write-failed). No account write was attempted; the archive may have been created. Do not clear it.';
      case 'archive-readback-failed':
        return 'Recovery archive read-back failed (archive-readback-failed). No account write was attempted; do not clear the archive.';
      case 'archive-readback-missing':
        return 'Recovery archive read-back was missing (archive-readback-missing). No account write was attempted; no archive was visible after writing.';
      case 'archive-readback-mismatch':
        return 'Recovery archive read-back mismatched (archive-readback-mismatch). No account write was attempted; do not clear or replace any archive.';
      case 'archive-serialization-failed':
        return 'The recovery archive could not be serialized (archive-serialization-failed). No archive or account write was attempted.';
      case 'archive-invalid':
        return 'The existing recovery archive is invalid (archive-invalid). It was left unchanged; no account write was attempted.';
      case 'account-archive-write-failed':
        return 'The previous account copy could not be preserved remotely (account-archive-write-failed). No account replacement was attempted; the archive may have been created.';
      case 'account-archive-readback-failed':
        return 'The remote recovery archive could not be read back (account-archive-readback-failed). No account replacement was attempted; do not clear any archive.';
      case 'account-archive-readback-missing':
        return 'The remote recovery archive was missing after preservation (account-archive-readback-missing). No account replacement was attempted.';
      case 'account-archive-readback-mismatch':
        return 'The remote recovery archive did not match the reviewed account copy (account-archive-readback-mismatch). No account replacement was attempted; the archive was left unchanged.';
    }
  }
  if (error instanceof Error && safeMessages.has(error.message)) return error.message;
  if (accountSaveConfirmed) {
    return 'The account copy was confirmed, but local recovery or sync bookkeeping could not be completed. Check Save & sync before retrying; no second account write was attempted.';
  }
  if (accountSaveStarted) {
    return 'The account save may have completed, but its result could not be confirmed. Check the account status before retrying; no automatic retry was made.';
  }
  if (phase === 'account-read') {
    return 'The latest account copy could not be read or validated. No recovery archive or account write was attempted; use the read-only conflict check before proceeding.';
  }
  if (phase === 'recovery-archive') {
    return 'The recovery archive could not be verified. No account write was attempted; the archive may have been created. Do not clear it; use the read-only conflict check before proceeding.';
  }
  return 'An unexpected error stopped conflict resolution before the account write. No account write was attempted; the conflict and recovery archive were left in place. Use the read-only conflict check before proceeding.';
}

function hasPreviewStorage(storage: PreviewStorage | null | undefined): storage is PreviewStorage {
  return storage !== null
    && storage !== undefined
    && typeof storage.getItem === 'function'
    && typeof storage.setItem === 'function';
}

function readRecoveryArchive(storage: PreviewStorage, key: string, readBack = false): string | null {
  if (!hasPreviewStorage(storage)) throw new RecoveryArchivePersistenceError('storage-unavailable');
  try {
    return storage.getItem(key);
  } catch {
    throw new RecoveryArchivePersistenceError(readBack ? 'archive-readback-failed' : 'archive-read-failed');
  }
}

function writeAndVerifyMissingRecoveryArchive(
  storage: PreviewStorage,
  key: string,
  raw: string
): string {
  if (!hasPreviewStorage(storage)) throw new RecoveryArchivePersistenceError('storage-unavailable');
  try {
    storage.setItem(key, raw);
  } catch {
    throw new RecoveryArchivePersistenceError('archive-write-failed');
  }
  const savedRaw = readRecoveryArchive(storage, key, true);
  if (savedRaw === null) throw new RecoveryArchivePersistenceError('archive-readback-missing');
  if (savedRaw !== raw) throw new RecoveryArchivePersistenceError('archive-readback-mismatch');
  return savedRaw;
}

function serializeRecoveryArchive(value: unknown): string {
  try {
    const raw = JSON.stringify(value);
    if (typeof raw !== 'string') throw new Error('not-serializable');
    return raw;
  } catch {
    throw new RecoveryArchivePersistenceError('archive-serialization-failed');
  }
}

function accountReadErrorCode(error: unknown): ConflictReadOnlyCheckReport['errorCode'] {
  if (error instanceof PreviewAccountBackupError) return error.kind;
  return 'unknown';
}

function compareAccountRecoveryArchive(
  priorRaw: string | null,
  accountId: string,
  latestCloud: PreviewAccountBackupRecord,
  validated: ValidatedPreviewAccountBackup,
  currentDate: string
): ConflictReadOnlyCheckReport['archiveMatch'] {
  if (priorRaw === null) return 'missing';
  try {
    const existing: unknown = JSON.parse(priorRaw);
    if (typeof existing !== 'object' || existing === null || Array.isArray(existing)) return 'invalid';
    const value = existing as Record<string, unknown>;
    const existingDocument = value.document;
    if (value.accountId !== accountId || value.revision !== latestCloud.revision) return 'mismatch';
    if (typeof existingDocument !== 'object' || existingDocument === null || Array.isArray(existingDocument)) {
      return 'invalid';
    }
    const schemaVersion = (existingDocument as { schemaVersion?: unknown }).schemaVersion;
    if (typeof schemaVersion !== 'number') return 'invalid';
    const existingRecord: PreviewAccountBackupRecord = {
      document: existingDocument,
      schemaVersion,
      revision: latestCloud.revision,
      updatedAt: latestCloud.updatedAt
    };
    const existingValidated = validatePreviewAccountBackup(existingRecord, currentDate);
    return previewEnvelopesEqual(existingValidated.envelope, validated.envelope) ? 'match' : 'mismatch';
  } catch {
    return 'invalid';
  }
}

function timestampsMatch(left: string | null, right: string): boolean {
  if (left === null) return false;
  if (left === right) return true;
  const leftTime = Date.parse(left);
  const rightTime = Date.parse(right);
  return Number.isFinite(leftTime) && leftTime === rightTime;
}

function compareRemoteAccountRecoveryArchive(
  archive: PreviewAccountRecoveryArchive | null,
  latestCloud: PreviewAccountBackupRecord,
  validated: ValidatedPreviewAccountBackup,
  currentDate: string
): ConflictReadOnlyCheckReport['archiveMatch'] {
  if (archive === null) return 'missing';
  if (archive.revision !== latestCloud.revision
    || archive.schemaVersion !== latestCloud.schemaVersion
    || !timestampsMatch(latestCloud.updatedAt, archive.updatedAt)) return 'mismatch';
  if (!Number.isFinite(Date.parse(archive.preservedAt))) return 'invalid';
  try {
    const archived = validatePreviewAccountBackup({
      document: archive.document,
      schemaVersion: archive.schemaVersion,
      revision: archive.revision,
      updatedAt: archive.updatedAt
    }, currentDate);
    return previewEnvelopesEqual(archived.envelope, validated.envelope) ? 'match' : 'mismatch';
  } catch {
    return 'invalid';
  }
}

function conflictReadOnlyCheckMessage(report: ConflictReadOnlyCheckReport): string {
  return `Read-only conflict check — phase: ${report.phase}; error code: ${report.errorCode}; revision match: ${report.revisionMatch}; archive match: ${report.archiveMatch}.`;
}

function conflictProgressMessage(progress: ConflictResolutionProgress): string {
  if (progress.phase === 'checking') return 'Checking the latest account copy…';
  if (progress.choice === 'device') {
    if (progress.phase === 'preserving') return 'Preserving the current account copy…';
    if (progress.phase === 'saving') return 'Saving this device’s copy to your account…';
    return 'Checking whether the account save completed…';
  }
  if (progress.phase === 'preserving') return 'Preserving this device’s copy…';
  return 'Applying the account copy to this device…';
}

function resolvePendingImportGuard(storage: PreviewStorage): string | null {
  const result = loadPreviewImportSyncGuard(storage);
  if (result.kind === 'error') return result.message;
  if (result.guard.kind !== 'pending') return null;
  const resolved = resolvePreviewImportSyncGuard(storage, result.guard.importedRaw);
  return resolved.kind === 'error' ? resolved.message : null;
}

function parseMetadata(
  storage: PreviewStorage,
  accountId: string,
  currentDate: string
): SyncMetadata | null {
  const raw = storage.getItem(syncStateKey);
  if (raw === null) return null;
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Saved sync information is invalid. No account data was changed.');
  }
  const value = parsed as Record<string, unknown>;
  if (value.accountId !== accountId
    || !Number.isSafeInteger(value.revision)
    || (value.revision as number) < 0
    || (value.syncedAt !== null && typeof value.syncedAt !== 'string')) {
    throw new Error('Saved sync information is invalid. No account data was changed.');
  }
  if (value.syncedEnvelope !== null) {
    const record = {
      document: value.syncedEnvelope,
      schemaVersion: (value.syncedEnvelope as { schemaVersion?: number }).schemaVersion,
      revision: Math.max(1, value.revision as number),
      updatedAt: value.syncedAt as string | null
    } as PreviewAccountBackupRecord;
    const validated = validatePreviewAccountBackup(record, currentDate);
    return {
      accountId,
      revision: value.revision as number,
      syncedEnvelope: validated.envelope,
      syncedAt: value.syncedAt as string | null
    };
  }
  if (value.revision !== 0 || value.syncedAt !== null) {
    throw new Error('Saved sync information is invalid. No account data was changed.');
  }
  return {
    accountId,
    revision: 0,
    syncedEnvelope: null,
    syncedAt: null
  };
}

function saveMetadata(storage: PreviewStorage, metadata: SyncMetadata): void {
  const serialized = JSON.stringify(metadata);
  storage.setItem(syncStateKey, serialized);
  if (storage.getItem(syncStateKey) !== serialized) {
    throw new Error('Sync progress could not be saved on this device.');
  }
}

function readLocalSnapshot(
  data: PreviewData,
  raw: string | null,
  currentDate: string
): LocalSnapshot {
  return {
    data,
    raw,
    envelope: createValidatedPreviewAccountDocument(data, currentDate)
  };
}

function formatTime(value: string | null): string | null {
  if (value === null) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
    : null;
}

export function PreviewAccountSync({
  children,
  portalTarget,
  recoveryPortalTarget,
  api,
  accountId,
  email,
  authRefreshSequence,
  storage,
  data,
  localIsPristine,
  currentDate,
  localRaw,
  importRecoveryRaw = null,
  importRecoverySourceRaw = null,
  importRecoveryArchiveRaw = null,
  importRecoveryError = null,
  localRecoveryRaw,
  localRecoveryError,
  repairRecoveryRaw,
  repairRecoveryError,
  onRepairRecoveryChanged,
  onRecoveryArchiveChanged,
  enabled,
  localSaveConfirmed,
  localSaveStatus,
  localSaveDiagnostic = null,
  onRetryLocalSave,
  autoSyncEnabled,
  recoveryReviewReadOnly = false,
  visible,
  showHeading = true,
  onAttentionChange,
  onOpenRecovery,
  manualOperationLocked,
  isIdentityCurrent,
  onRestore,
  onRepair,
  onManualOperationLockChange
}: PreviewAccountSyncProps) {
  const [status, setStatus] = useState<SyncStatus>({ kind: 'checking' });
  const localSaveIncident = useMemo(
    () => localSaveDiagnostic ? diagnosticForPreviewStorageFailure(localSaveDiagnostic) : null,
    [localSaveDiagnostic]
  );
  const statusRef = useRef(status);
  const previousAccountId = useRef(accountId);
  const [verifiedAccountStatus, setVerifiedAccountStatus] = useState<{
    accountId: string;
    status: VerifiedAccountStatus;
  } | null>(null);
  const [lastAccountCheckedAt, setLastAccountCheckedAt] = useState<string | null>(null);
  const [conflict, setConflictState] = useState<SyncConflict | null>(null);
  const [syncMessage, setSyncMessage] = useState('');
  const [manualBusy, setManualBusy] = useState(false);
  const [restoreFailure, setRestoreFailure] = useState<string | null>(null);
  const [conflictResolutionProgress, setConflictResolutionProgress] =
    useState<ConflictResolutionProgress | null>(null);
  const conflictResolutionInFlight = useRef(false);
  const [conflictReadOnlyCheckBusy, setConflictReadOnlyCheckBusy] = useState(false);
  const conflictReadOnlyCheckInFlight = useRef(false);
  const [conflictReadOnlyCheckReport, setConflictReadOnlyCheckReport] =
    useState<ConflictReadOnlyCheckReport | null>(null);
  const syncRecoveryArchive = useMemo(() => new IndexedDbPreviewImmutableRecoveryArchive(), []);
  const [syncRecoveryCopies, setSyncRecoveryCopies] = useState<readonly { key: string; raw: string }[]>([]);
  const [syncRecoveryError, setSyncRecoveryError] = useState('');
  const [cloudRecoveryRaw, setCloudRecoveryRaw] = useState<string | null>(null);
  const [cloudRecoveryError, setCloudRecoveryError] = useState('');
  const [deviceRecoveryRaw, setDeviceRecoveryRaw] = useState<string | null>(null);
  const [deviceRecoveryError, setDeviceRecoveryError] = useState('');
  const automaticBackupInitialization = useRef(new Set<string>());
  const automaticBackupInitializationInFlight = useRef(new Map<string, Promise<void>>());
  const [automaticBackupRefreshSequence, setAutomaticBackupRefreshSequence] = useState(0);
  const [automaticBackupSetupError, setAutomaticBackupSetupError] = useState('');
  const [automaticBackupSetupIncident, setAutomaticBackupSetupIncident] =
    useState<DiagnosticIncident | null>(null);
  const [automaticBackupSetupBusy, setAutomaticBackupSetupBusy] = useState(false);
  const [automaticBackupRetrySequence, setAutomaticBackupRetrySequence] = useState(0);
  useEffect(() => {
    if (!syncMessage) return;
    const timeout = window.setTimeout(() => setSyncMessage(''), 5_000);
    return () => window.clearTimeout(timeout);
  }, [syncMessage]);
  const latest = useRef({
    api,
    accountId,
    storage,
    data,
    localIsPristine,
    currentDate,
    localRaw,
    enabled,
    localSaveConfirmed,
    autoSyncEnabled,
    manualOperationLocked,
    isIdentityCurrent,
    onRestore
  });
  const controlRef = useRef<{ refresh: () => void; changed: () => void } | null>(null);
  const previousManualOperationLocked = useRef(manualOperationLocked);
  const skipNextManualUnlockRefresh = useRef(false);
  const previousLocalInputs = useRef({ data, localRaw });
  const previousAuthRefreshSequence = useRef(authRefreshSequence);
  useEffect(() => {
    setRestoreFailure(null);
    if (previousAccountId.current === accountId) return;
    previousAccountId.current = accountId;
    setLastAccountCheckedAt(null);
    setVerifiedAccountStatus(null);
    const nextStatus: SyncStatus = { kind: 'device' };
    statusRef.current = nextStatus;
    setStatus(nextStatus);
    setConflictState(null);
    setSyncMessage('');
  }, [accountId]);
  useEffect(() => {
    statusRef.current = status;
  }, [status]);
  useEffect(() => {
    onAttentionChange?.(status.kind === 'attention' || status.kind === 'conflict');
  }, [onAttentionChange, status.kind]);
  useEffect(() => {
    const automaticBackups = api?.automaticBackups;
    setAutomaticBackupSetupError('');
    setAutomaticBackupSetupIncident(null);
    if (!enabled || !automaticBackups) {
      setAutomaticBackupSetupBusy(false);
      return;
    }
    const initializationKey = `${accountId}:${authRefreshSequence}`;
    if (automaticBackupInitialization.current.has(initializationKey)) {
      setAutomaticBackupSetupBusy(false);
      return;
    }
    let active = true;
    setAutomaticBackupSetupBusy(true);
    const existingRequest = automaticBackupInitializationInFlight.current.get(initializationKey);
    const request = existingRequest ?? (async () => {
      const account = await latest.current.api?.read();
      if (account) {
        validatePreviewAccountBackup(account, latest.current.currentDate);
      }
      if (!latest.current.isIdentityCurrent()) return;
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (!timeZone) throw new Error('This browser could not determine an IANA time zone.');
      await automaticBackups.initialize(timeZone);
    })();
    if (!existingRequest) {
      automaticBackupInitializationInFlight.current.set(initializationKey, request);
    }
    void request.then(() => {
      if (!active || !latest.current.isIdentityCurrent()) return;
      automaticBackupInitialization.current.add(initializationKey);
      setAutomaticBackupRefreshSequence(sequence => sequence + 1);
    }).catch(error => {
      if (active && latest.current.isIdentityCurrent()) {
        setAutomaticBackupSetupError(backupFailureMessage(error, 'backup-history'));
        setAutomaticBackupSetupIncident(
          createBackupDiagnosticIncident(error, 'backup-history', 'backup-history')
        );
      }
    }).finally(() => {
      if (automaticBackupInitializationInFlight.current.get(initializationKey) === request) {
        automaticBackupInitializationInFlight.current.delete(initializationKey);
      }
      if (active) setAutomaticBackupSetupBusy(false);
    });
    return () => { active = false; };
  }, [api, accountId, authRefreshSequence, enabled, automaticBackupRetrySequence]);
  latest.current = {
    api,
    accountId,
    storage,
    data,
    localIsPristine,
    currentDate,
    localRaw,
    enabled,
    localSaveConfirmed,
    autoSyncEnabled,
    manualOperationLocked,
    isIdentityCurrent,
    onRestore
  };
  useEffect(() => {
    try {
      setCloudRecoveryRaw(storage.getItem(syncCloudRecoveryKey));
      setCloudRecoveryError('');
      setDeviceRecoveryRaw(storage.getItem(syncDeviceRecoveryKey));
      setDeviceRecoveryError('');
    } catch {
      setCloudRecoveryRaw(null);
      setCloudRecoveryError('A recovery copy could not be read from this device.');
      setDeviceRecoveryRaw(null);
      setDeviceRecoveryError('A recovery copy could not be read from this device.');
    }
  }, [storage, accountId]);

  useEffect(() => {
    let cancelled = false;
    setSyncRecoveryCopies([]);
    setSyncRecoveryError('');
    void syncRecoveryArchive.getAll(syncRecoveryPrefix(accountId)).then(copies => {
      if (!cancelled) setSyncRecoveryCopies(copies);
    }).catch(() => {
      if (!cancelled) setSyncRecoveryError('Preserved sync recovery copies could not be read. They were not changed.');
    });
    return () => { cancelled = true; };
  }, [accountId, syncRecoveryArchive]);

  useEffect(() => {
    if (!enabled || !autoSyncEnabled) {
      setStatus({ kind: 'device' });
      setConflictState(null);
      return;
    }
    if (!api) {
      setStatus({ kind: 'attention', message: 'Account sync is unavailable in this Preview session. Changes remain on this device.' });
      setConflictState(null);
      return;
    }

    let active = true;
    let started = false;
    let localChangedDuringStartup = false;
    let busy = false;
    let refreshRequested = false;
    let localTimer: ReturnType<typeof setTimeout> | null = null;
    let metadata: SyncMetadata | null = null;

    function current(): boolean {
      return active && latest.current.enabled && latest.current.autoSyncEnabled
        && latest.current.accountId === accountId
        && latest.current.isIdentityCurrent();
    }

    function clearLocalTimer() {
      if (localTimer !== null) clearTimeout(localTimer);
      localTimer = null;
    }

    function setAttention(error: unknown, stage: DiagnosticStage = 'unknown') {
      if (!current()) return;
      if (!navigator.onLine) setStatus({ kind: 'offline' });
      else {
        const deviceSave = stage === 'apply-downloaded-data'
          ? 'unknown'
          : latest.current.localSaveConfirmed ? 'saved' : 'unknown';
        const incident = syncIncident(error, stage, deviceSave);
        const retryable = (stage === 'cloud-download' || stage === 'cloud-upload')
          && (!(error instanceof PreviewAccountBackupError) || error.kind === 'request');
        setStatus({
          kind: 'attention',
          message: syncFailureMessage(error, stage),
          diagnostic: incident,
          retryable
        });
      }
    }

    function hasPendingLocalChanges(): boolean | null {
      if (metadata === null) return null;
      const local = readLocalSnapshot(
        latest.current.data,
        latest.current.localRaw,
        latest.current.currentDate
      );
      if (metadata.syncedEnvelope === null) return local.raw !== null;
      return !previewEnvelopesEqual(local.envelope, metadata.syncedEnvelope);
    }

    function remember(
      envelope: PreviewEnvelope | null,
      revision: number,
      savedAt: string | null
    ): void {
      const next = { accountId, revision, syncedEnvelope: envelope, syncedAt: savedAt };
      saveMetadata(storage, next);
      metadata = next;
    }

    function presentConflict(local: LocalSnapshot, cloud: PreviewAccountBackupRecord): void {
      const validated = validatePreviewAccountBackup(cloud, latest.current.currentDate);
      clearLocalTimer();
      setConflictState({
        localRaw: local.raw,
        localEnvelope: local.envelope,
        cloud: validated,
        revision: cloud.revision,
        updatedAt: cloud.updatedAt
      });
      setStatus({ kind: 'conflict' });
    }

    async function applyCloud(
      local: LocalSnapshot,
      cloud: PreviewAccountBackupRecord,
      validated: ValidatedPreviewAccountBackup,
      preserveLocalCopy = true
    ): Promise<void> {
      if (preserveLocalCopy) {
        const preserved = preservePreviewBeforeCloudRestore(storage, local.raw);
        if (preserved.kind !== 'preserved' && preserved.kind !== 'not-needed') {
          throw new Error(preserved.message);
        }
      }
      if (!current()) return;
      const applyError = latest.current.onRestore(validated.data, local.raw);
      if (applyError) throw new Error(applyError);
      remember(validated.envelope, cloud.revision, cloud.updatedAt);
      // The restore callback may not have rerendered yet; don't replay a queued read against stale props.
      refreshRequested = false;
      setConflictState(null);
      setSyncMessage('Newer account data was saved on this device.');
      setStatus({ kind: 'account', savedAt: cloud.updatedAt });
    }

    async function settleWrite(
      document: PreviewEnvelope,
      expectedRevision: number,
      local: LocalSnapshot
    ): Promise<void> {
      const currentApi = latest.current.api;
      if (!currentApi || !current()) return;
      if (latest.current.manualOperationLocked) {
        refreshRequested = true;
        return;
      }
      setStatus({ kind: 'saving' });
      try {
        const revision = await currentApi.save(document, expectedRevision);
        if (!current()) return;
        const savedAt = new Date().toISOString();
        remember(document, revision, savedAt);
        setConflictState(null);
        setStatus({ kind: 'account', savedAt });
        setSyncMessage('');
        const newest = readLocalSnapshot(
          latest.current.data,
          latest.current.localRaw,
          latest.current.currentDate
        );
        if (!previewEnvelopesEqual(newest.envelope, local.envelope)) scheduleLocalSync();
      } catch (writeError) {
        if (!current()) return;
        let retryStage: DiagnosticStage = 'cloud-download';
        try {
          const observed = await currentApi.read();
          if (!current()) return;
          if (latest.current.manualOperationLocked) {
            refreshRequested = true;
            return;
          }
          if (observed) {
            retryStage = 'data-validation';
            const validated = validatePreviewAccountBackup(observed, latest.current.currentDate);
            if (previewEnvelopesEqual(validated.envelope, document)) {
              remember(validated.envelope, observed.revision, observed.updatedAt);
              setConflictState(null);
              setStatus({ kind: 'account', savedAt: observed.updatedAt });
              setSyncMessage('');
              return;
            }
            if (observed.revision !== expectedRevision) {
              presentConflict(local, observed);
              return;
            }
          } else if (expectedRevision !== 0) {
            setConflictState({
              localRaw: local.raw,
              localEnvelope: local.envelope,
              cloud: {
                data: local.data,
                envelope: local.envelope,
                sourceSchemaVersion: local.envelope.schemaVersion
              },
              revision: 0,
              updatedAt: null
            });
            setStatus({ kind: 'attention', message: 'The account backup is no longer available. No local data was changed.' });
            return;
          }
          if (writeError instanceof Error
            && 'kind' in writeError
            && writeError.kind === 'stale') {
            retryStage = 'cloud-download';
            const latestCloud = await currentApi.read();
            if (!current()) return;
            if (latest.current.manualOperationLocked) {
              refreshRequested = true;
              return;
            }
            if (latestCloud) presentConflict(local, latestCloud);
            else setAttention(writeError, 'cloud-download');
            return;
          }
          retryStage = 'cloud-upload';
          const retryRevision = await currentApi.save(document, expectedRevision);
          if (!current()) return;
          const savedAt = new Date().toISOString();
          remember(document, retryRevision, savedAt);
          setConflictState(null);
          setStatus({ kind: 'account', savedAt });
          setSyncMessage('');
        } catch (retryError) {
          if (!current()) return;
          setAttention(retryError, retryStage);
        }
      }
    }

    async function reconcile(): Promise<void> {
      if (!current() || !api || latest.current.manualOperationLocked) return;
      if (busy) {
        refreshRequested = true;
        return;
      }
      busy = true;
      refreshRequested = false;
      clearLocalTimer();
      let failureStage: DiagnosticStage = 'cloud-download';
      try {
        setStatus({ kind: 'checking' });
        const cloud = await api.read();
        if (!current()) return;
        setLastAccountCheckedAt(new Date().toISOString());
        if (latest.current.manualOperationLocked) {
          refreshRequested = true;
          return;
        }
        failureStage = 'unknown';
        const local = readLocalSnapshot(
          latest.current.data,
          latest.current.localRaw,
          latest.current.currentDate
        );
        metadata ??= parseMetadata(storage, accountId, latest.current.currentDate);
        const importGuard = loadPreviewImportSyncGuard(storage);
        if (importGuard.kind === 'error') throw new Error(importGuard.message);
        const importPending = importGuard.guard.kind === 'pending';

        if (cloud === null) {
          setVerifiedAccountStatus({ accountId, status: { kind: 'empty' } });
          if (metadata?.revision && metadata.revision > 0) {
            setStatus({
              kind: 'attention',
              message: 'Your account backup is missing. This device was not uploaded automatically.'
            });
            return;
          }
          if (importPending) {
            setStatus({
              kind: 'attention',
              message: 'Imported Preview data is saved on this device. Choose an explicit account backup action before it can be saved to your account.'
            });
            return;
          }
          if (metadata === null) {
            remember(null, 0, null);
          }
          if (local.raw === null) {
            setStatus({ kind: 'device' });
            return;
          }
          await settleWrite(local.envelope, 0, local);
          return;
        }
        failureStage = 'data-validation';
        const cloudValidated = validatePreviewAccountBackup(cloud, latest.current.currentDate);
        setVerifiedAccountStatus({
          accountId,
          status: {
            kind: 'available',
            revision: cloud.revision,
            updatedAt: cloud.updatedAt
          }
        });
        if (previewEnvelopesEqual(local.envelope, cloudValidated.envelope)) {
          const guardError = importPending ? resolvePendingImportGuard(storage) : null;
          if (guardError) throw new Error(guardError);
          remember(cloudValidated.envelope, cloud.revision, cloud.updatedAt);
          setConflictState(null);
          setStatus({ kind: 'account', savedAt: cloud.updatedAt });
          return;
        }

        if (importPending) {
          presentConflict(local, cloud);
          return;
        }

        if (metadata === null) {
          if (local.raw === null || latest.current.localIsPristine) {
            failureStage = 'apply-downloaded-data';
            setStatus({
              kind: 'newer-account',
              revision: cloud.revision,
              updatedAt: cloud.updatedAt
            });
            await applyCloud(local, cloud, cloudValidated);
          } else {
            presentConflict(local, cloud);
          }
          return;
        }

        const localChanged = metadata.syncedEnvelope === null
          ? local.raw !== null
          : !previewEnvelopesEqual(local.envelope, metadata.syncedEnvelope);
        const cloudChanged = metadata.syncedEnvelope === null
          ? true
          : !previewEnvelopesEqual(cloudValidated.envelope, metadata.syncedEnvelope);

        if (!localChanged && cloudChanged) {
          failureStage = 'apply-downloaded-data';
          setStatus({
            kind: 'newer-account',
            revision: cloud.revision,
            updatedAt: cloud.updatedAt
          });
          await applyCloud(local, cloud, cloudValidated, false);
          return;
        }
        if (localChanged && !cloudChanged) {
          metadata = {
            accountId,
            revision: cloud.revision,
            syncedEnvelope: cloudValidated.envelope,
            syncedAt: cloud.updatedAt
          };
          await settleWrite(local.envelope, cloud.revision, local);
          return;
        }
        if (!localChanged && !cloudChanged) {
          remember(cloudValidated.envelope, cloud.revision, cloud.updatedAt);
          setStatus({ kind: 'account', savedAt: cloud.updatedAt });
          return;
        }
        presentConflict(local, cloud);
      } catch (error) {
        setAttention(error, failureStage);
      } finally {
        busy = false;
        if (active && refreshRequested && !latest.current.manualOperationLocked) {
          void reconcile();
        }
      }
    }

    function scheduleLocalSync(): void {
      if (!current() || latest.current.manualOperationLocked) return;
      if (!started) {
        localChangedDuringStartup = true;
        if (navigator.onLine) return;
      }
      clearLocalTimer();
      let hasPendingChanges: boolean | null;
      try {
        metadata ??= parseMetadata(storage, accountId, latest.current.currentDate);
        hasPendingChanges = hasPendingLocalChanges();
      } catch (error) {
        setAttention(error, 'unknown');
        return;
      }
      if (!navigator.onLine) {
        if (hasPendingChanges) setStatus({ kind: 'offline' });
        return;
      }
      if (hasPendingChanges) setStatus({ kind: 'pending' });
      localTimer = setTimeout(() => {
        localTimer = null;
        void reconcile();
      }, syncDebounceMs);
    }

    async function refreshFromLifecycle(): Promise<void> {
      if (!navigator.onLine) {
        if (current() && ['pending', 'saving'].includes(statusRef.current.kind)) {
          setStatus({ kind: 'offline' });
        } else if (current()) {
          try {
            metadata ??= parseMetadata(storage, accountId, latest.current.currentDate);
            if (hasPendingLocalChanges()) setStatus({ kind: 'offline' });
          } catch (error) {
            setAttention(error, 'unknown');
          }
        }
        return;
      }
      await reconcile();
      started = true;
      if (current() && localChangedDuringStartup) {
        localChangedDuringStartup = false;
        scheduleLocalSync();
      }
    }

    function onOnline() {
      void refreshFromLifecycle();
    }
    function onOffline() {
      clearLocalTimer();
      if (current() && ['pending', 'saving'].includes(statusRef.current.kind)) {
        setStatus({ kind: 'offline' });
      }
    }
    function onForeground() {
      if (document.visibilityState === 'visible') void refreshFromLifecycle();
    }

    void refreshFromLifecycle();
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('focus', onForeground);
    document.addEventListener('visibilitychange', onForeground);

    const control = {
      refresh: () => void refreshFromLifecycle(),
      changed: () => scheduleLocalSync()
    };
    controlRef.current = control;

    return () => {
      active = false;
      clearLocalTimer();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('focus', onForeground);
      document.removeEventListener('visibilitychange', onForeground);
      if (controlRef.current === control) controlRef.current = null;
    };
  }, [api, accountId, storage, enabled, autoSyncEnabled]);

  useEffect(() => {
    if (previousAuthRefreshSequence.current === authRefreshSequence) return;
    previousAuthRefreshSequence.current = authRefreshSequence;
    if (autoSyncEnabled) controlRef.current?.refresh();
  }, [authRefreshSequence, autoSyncEnabled]);

  useEffect(() => {
    if (!enabled || !api) return;
    if (manualOperationLocked) {
      setManualBusy(true);
      previousManualOperationLocked.current = true;
      return;
    }
    setManualBusy(false);
    const wasLocked = previousManualOperationLocked.current;
    previousManualOperationLocked.current = false;
    if (wasLocked && autoSyncEnabled) {
      if (skipNextManualUnlockRefresh.current) skipNextManualUnlockRefresh.current = false;
      else controlRef.current?.refresh();
    }
  }, [manualOperationLocked, enabled, autoSyncEnabled, api]);

  useEffect(() => {
    const changed = previousLocalInputs.current.data !== data
      || previousLocalInputs.current.localRaw !== localRaw;
    previousLocalInputs.current = { data, localRaw };
    if (!changed) return;
    if (!enabled || !autoSyncEnabled || conflict) return;
    controlRef.current?.changed();
  }, [data, localRaw, enabled, autoSyncEnabled, conflict]);

  async function checkConflictReadOnly() {
    const pending = conflict;
    const current = latest.current;
    const currentApi = current.api;
    if (conflictReadOnlyCheckInFlight.current
      || conflictResolutionInFlight.current
      || manualBusy
      || manualOperationLocked
      || !pending
      || !currentApi
      || !current.autoSyncEnabled) return;

    try {
      if (!current.isIdentityCurrent()) {
        setConflictReadOnlyCheckReport({
          phase: 'identity-change',
          errorCode: 'none',
          revisionMatch: 'not-checked',
          archiveMatch: 'not-checked'
        });
        setStatus({
          kind: 'attention',
          message: 'The signed-in account changed during conflict review. No account data was changed; reopen Save & sync for the current account.'
        });
        return;
      }
    } catch {
      setConflictReadOnlyCheckReport({
        phase: 'unexpected',
        errorCode: 'unexpected',
        revisionMatch: 'not-checked',
        archiveMatch: 'not-checked'
      });
      return;
    }

    conflictReadOnlyCheckInFlight.current = true;
    setConflictReadOnlyCheckBusy(true);
    setConflictReadOnlyCheckReport(null);
    let revisionMatch: ConflictReadOnlyCheckReport['revisionMatch'] = 'not-checked';
    let archiveMatch: ConflictReadOnlyCheckReport['archiveMatch'] = 'not-checked';
    try {
      let latestCloud: PreviewAccountBackupRecord | null;
      try {
        latestCloud = await currentApi.read();
      } catch (error) {
        setConflictReadOnlyCheckReport({
          phase: 'account-read',
          errorCode: accountReadErrorCode(error),
          revisionMatch,
          archiveMatch
        });
        return;
      }

      let identityCurrent = false;
      try {
        identityCurrent = latest.current.isIdentityCurrent();
      } catch {
        setConflictReadOnlyCheckReport({
          phase: 'unexpected',
          errorCode: 'unexpected',
          revisionMatch,
          archiveMatch
        });
        return;
      }
      if (!identityCurrent) {
        setConflictReadOnlyCheckReport({
          phase: 'identity-change',
          errorCode: 'none',
          revisionMatch,
          archiveMatch
        });
        setStatus({
          kind: 'attention',
          message: 'The signed-in account changed during conflict review. No account data was changed; reopen Save & sync for the current account.'
        });
        return;
      }

      if (!latestCloud || latestCloud.revision !== pending.revision) {
        revisionMatch = 'mismatch';
        if (latestCloud) {
          let validated: ValidatedPreviewAccountBackup;
          try {
            validated = validatePreviewAccountBackup(latestCloud, latest.current.currentDate);
          } catch (error) {
            setConflictReadOnlyCheckReport({
              phase: 'account-read',
              errorCode: accountReadErrorCode(error),
              revisionMatch,
              archiveMatch
            });
            return;
          }
          const local = readLocalSnapshot(
            latest.current.data,
            latest.current.localRaw,
            latest.current.currentDate
          );
          setConflictState({
            localRaw: local.raw,
            localEnvelope: local.envelope,
            cloud: validated,
            revision: latestCloud.revision,
            updatedAt: latestCloud.updatedAt
          });
          setStatus({
            kind: 'attention',
            message: 'The account copy changed while this conflict was open. The comparison is refreshed; choose again to use the current account revision. No overwrite was attempted.'
          });
        } else {
          setStatus({
            kind: 'attention',
            message: 'The account backup disappeared while this conflict was open. No data was changed; refresh the comparison before choosing again.'
          });
        }
        setConflictReadOnlyCheckReport({
          phase: 'revision-conflict',
          errorCode: 'none',
          revisionMatch,
          archiveMatch
        });
        return;
      }

      revisionMatch = 'match';
      let validated: ValidatedPreviewAccountBackup;
      try {
        validated = validatePreviewAccountBackup(latestCloud, latest.current.currentDate);
      } catch (error) {
        setConflictReadOnlyCheckReport({
          phase: 'account-read',
          errorCode: accountReadErrorCode(error),
          revisionMatch,
          archiveMatch
        });
        return;
      }

      let priorRecovery: string | null;
      try {
        priorRecovery = current.storage.getItem(syncCloudRecoveryKey);
      } catch {
        setConflictReadOnlyCheckReport({
          phase: 'recovery-archive',
          errorCode: 'storage-unavailable',
          revisionMatch,
          archiveMatch: 'unavailable'
        });
        return;
      }
      if (priorRecovery === null && currentApi.readRecovery) {
        let remoteRecovery: PreviewAccountRecoveryArchive | null;
        try {
          remoteRecovery = await currentApi.readRecovery(latestCloud.revision);
        } catch (error) {
          setConflictReadOnlyCheckReport({
            phase: 'recovery-archive',
            errorCode: accountReadErrorCode(error),
            revisionMatch,
            archiveMatch: 'unavailable'
          });
          return;
        }
        archiveMatch = compareRemoteAccountRecoveryArchive(
          remoteRecovery,
          latestCloud,
          validated,
          current.currentDate
        );
      } else {
        archiveMatch = compareAccountRecoveryArchive(
          priorRecovery,
          current.accountId,
          latestCloud,
          validated,
          current.currentDate
        );
      }
      if (archiveMatch === 'mismatch') {
        try {
          const archived = await syncRecoveryArchive.get(
            `${syncRecoveryPrefix(current.accountId)}${latestCloud.revision}`
          );
          archiveMatch = compareAccountRecoveryArchive(
            archived, current.accountId, latestCloud, validated, current.currentDate
          );
        } catch {
          archiveMatch = 'unavailable';
        }
      }
      setConflictReadOnlyCheckReport({
        phase: 'recovery-archive',
        errorCode: archiveMatch === 'unavailable'
          ? 'storage-unavailable'
          : archiveMatch === 'invalid'
          ? 'archive-invalid'
          : archiveMatch === 'mismatch'
            ? 'archive-mismatch'
            : 'none',
        revisionMatch,
        archiveMatch
      });
    } catch {
      setConflictReadOnlyCheckReport({
        phase: 'unexpected',
        errorCode: 'unexpected',
        revisionMatch,
        archiveMatch
      });
    } finally {
      conflictReadOnlyCheckInFlight.current = false;
      setConflictReadOnlyCheckBusy(false);
    }
  }

  async function resolveConflict(choice: 'cloud' | 'device') {
    const pending = conflict;
    const currentApi = latest.current.api;
    if (conflictResolutionInFlight.current
      || conflictReadOnlyCheckInFlight.current
      || manualOperationLocked
      || !pending
      || !currentApi
      || !latest.current.autoSyncEnabled) return;
    let identityCurrent = false;
    try {
      identityCurrent = latest.current.isIdentityCurrent();
    } catch {
      setStatus({
        kind: 'attention',
        message: 'An unexpected error prevented account identity verification. No recovery archive or account write was attempted.'
      });
      return;
    }
    if (!identityCurrent) {
      setConflictState(null);
      setStatus({
        kind: 'attention',
        message: 'The signed-in account changed during conflict review. No recovery archive or account write was attempted; reopen Save & sync for the current account.'
      });
      return;
    }
    conflictResolutionInFlight.current = true;
    setConflictResolutionProgress({ choice, phase: 'checking' });
    setConflictReadOnlyCheckReport(null);
    setManualBusy(true);
    onManualOperationLockChange(true);
    let accountSaveStarted = false;
    let accountSaveConfirmed = false;
    let phase: ConflictResolutionPhase = 'account-read';
    try {
      const latestCloud = await currentApi.read();
      phase = 'identity-check';
      if (!latest.current.isIdentityCurrent()) {
        setConflictState(null);
        setStatus({
          kind: 'attention',
          message: 'The signed-in account changed during conflict review. No recovery archive or account write was attempted; reopen Save & sync for the current account.'
        });
        return;
      }
      phase = 'revision-check';
      if (!latestCloud || latestCloud.revision !== pending.revision) {
        if (latestCloud) {
          phase = 'account-read';
          const local = readLocalSnapshot(
            latest.current.data,
            latest.current.localRaw,
            latest.current.currentDate
          );
          const validated = validatePreviewAccountBackup(latestCloud, latest.current.currentDate);
          setConflictState({
            localRaw: local.raw,
            localEnvelope: local.envelope,
            cloud: validated,
            revision: latestCloud.revision,
            updatedAt: latestCloud.updatedAt
          });
          setStatus({
            kind: 'attention',
            message: 'The account copy changed while this conflict was open. The comparison is refreshed; choose again to use the current account revision. No overwrite was attempted.'
          });
        } else {
          setStatus({
            kind: 'attention',
            message: 'The account backup disappeared while this conflict was open. No data was changed; refresh the comparison before choosing again.'
          });
        }
        return;
      }
      phase = 'account-read';
      const validated = validatePreviewAccountBackup(latestCloud, latest.current.currentDate);
      phase = 'device-check';
      const local = readLocalSnapshot(
        latest.current.data,
        latest.current.localRaw,
        latest.current.currentDate
      );
      if (local.raw !== pending.localRaw) {
        setStatus({
          kind: 'attention',
          message: 'This device changed while the conflict was open. No account write was attempted; review the current versions.'
        });
        setConflictState(null);
        controlRef.current?.refresh();
        return;
      }

      if (choice === 'cloud') {
        phase = 'recovery-archive';
        setConflictResolutionProgress({ choice, phase: 'preserving' });
        if (local.raw !== null) {
          const priorDeviceRecovery = readRecoveryArchive(storage, syncDeviceRecoveryKey);
          if (priorDeviceRecovery !== null && priorDeviceRecovery !== local.raw) {
            throw new Error('A different device recovery copy already exists. Download or preserve it before using the account version again.');
          }
          const savedDeviceRecovery = priorDeviceRecovery === null
            ? writeAndVerifyMissingRecoveryArchive(storage, syncDeviceRecoveryKey, local.raw)
            : readRecoveryArchive(storage, syncDeviceRecoveryKey, true);
          if (savedDeviceRecovery === null) throw new RecoveryArchivePersistenceError('archive-readback-missing');
          if (savedDeviceRecovery !== local.raw) throw new RecoveryArchivePersistenceError('archive-readback-mismatch');
          setDeviceRecoveryRaw(savedDeviceRecovery);
        }
        setConflictResolutionProgress({ choice, phase: 'restoring' });
        const applyError = latest.current.onRestore(validated.data, local.raw);
        if (applyError) throw new Error(applyError);
        const guardError = resolvePendingImportGuard(storage);
        if (guardError) throw new Error(guardError);
        saveMetadata(storage, {
          accountId,
          revision: latestCloud.revision,
          syncedEnvelope: validated.envelope,
          syncedAt: latestCloud.updatedAt
        });
        setConflictState(null);
        setStatus({ kind: 'account', savedAt: latestCloud.updatedAt });
        setSyncMessage('Account data was saved on this device. Your previous local copy is recoverable.');
      } else {
        phase = 'recovery-archive';
        setConflictResolutionProgress({ choice, phase: 'preserving' });
        const priorRecovery = readRecoveryArchive(storage, syncCloudRecoveryKey);
        if (priorRecovery !== null) {
          const archiveMatch = compareAccountRecoveryArchive(
            priorRecovery,
            accountId,
            latestCloud,
            validated,
            latest.current.currentDate
          );
          if (archiveMatch === 'invalid') {
            throw new RecoveryArchivePersistenceError('archive-invalid');
          }

        }
        let savedRecovery: string;
        const priorMatches = compareAccountRecoveryArchive(
          priorRecovery, accountId, latestCloud, validated, latest.current.currentDate
        ) === 'match';
        if (priorRecovery !== null && !priorMatches) {
          // Keep the old single-slot copy byte-for-byte. New copies use the
          // existing immutable IndexedDB store, scoped by account and revision.
          const raw = serializeRecoveryArchive({
            accountId, revision: latestCloud.revision, document: latestCloud.document,
            updatedAt: latestCloud.updatedAt, preservedAt: new Date().toISOString()
          });
          try {
            savedRecovery = await preserveSyncRecovery(
              syncRecoveryArchive, accountId, latestCloud.revision, raw,
              saved => compareAccountRecoveryArchive(
                saved, accountId, latestCloud, validated, latest.current.currentDate
              ) === 'match'
            );
          } catch {
            throw new Error('The new account recovery copy could not be verified. Existing recovery copies were kept; no account write was attempted.');
          }
          const copies = await syncRecoveryArchive.getAll(syncRecoveryPrefix(accountId));
          if (latest.current.isIdentityCurrent()) {
            setSyncRecoveryCopies(copies);
            setSyncRecoveryError('');
          }
        } else if (priorRecovery !== null) {
          const verifiedRecovery = readRecoveryArchive(storage, syncCloudRecoveryKey, true);
          if (verifiedRecovery === null) {
            throw new RecoveryArchivePersistenceError('archive-readback-missing');
          }
          if (verifiedRecovery !== priorRecovery) {
            throw new RecoveryArchivePersistenceError('archive-readback-mismatch');
          }
          savedRecovery = verifiedRecovery;
        } else if (currentApi.preserveRecovery && currentApi.readRecovery) {
          let archiveWriteFailed = false;
          try {
            await currentApi.preserveRecovery(latestCloud.revision);
          } catch (error) {
            if (error instanceof PreviewAccountBackupError && error.kind === 'stale') throw error;
            archiveWriteFailed = true;
          }
          let remoteRecovery: PreviewAccountRecoveryArchive | null;
          try {
            remoteRecovery = await currentApi.readRecovery(latestCloud.revision);
          } catch {
            throw new RecoveryArchivePersistenceError('account-archive-readback-failed');
          }
          if (remoteRecovery === null) {
            throw new RecoveryArchivePersistenceError(
              archiveWriteFailed
                ? 'account-archive-write-failed'
                : 'account-archive-readback-missing'
            );
          }
          const archiveMatch = compareRemoteAccountRecoveryArchive(
            remoteRecovery,
            latestCloud,
            validated,
            latest.current.currentDate
          );
          if (archiveMatch !== 'match') {
            throw new RecoveryArchivePersistenceError('account-archive-readback-mismatch');
          }
          savedRecovery = serializeRecoveryArchive({
            accountId,
            revision: remoteRecovery.revision,
            document: remoteRecovery.document,
            updatedAt: remoteRecovery.updatedAt,
            preservedAt: remoteRecovery.preservedAt
          });
        } else {
          const cloudRecovery = {
            accountId,
            revision: latestCloud.revision,
            document: latestCloud.document,
            updatedAt: latestCloud.updatedAt,
            preservedAt: new Date().toISOString()
          };
          const recoveryRaw = serializeRecoveryArchive(cloudRecovery);
          try {
            savedRecovery = writeAndVerifyMissingRecoveryArchive(storage, syncCloudRecoveryKey, recoveryRaw);
          } catch (error) {
            if (error instanceof RecoveryArchivePersistenceError) throw error;
            throw new RecoveryArchivePersistenceError('account-archive-write-failed');
          }
        }
        if (!latest.current.isIdentityCurrent()) {
          setStatus({
            kind: 'attention',
            message: 'The signed-in account changed during recovery preservation. The archive was kept, but no account replacement was attempted.'
          });
          return;
        }
        const latestLocal = readLocalSnapshot(
          latest.current.data,
          latest.current.localRaw,
          latest.current.currentDate
        );
        if (latestLocal.raw !== pending.localRaw) {
          setStatus({
            kind: 'attention',
            message: 'This device changed while its recovery copy was being preserved. The account was not replaced; review the current versions.'
          });
          setConflictState(null);
          controlRef.current?.refresh();
          return;
        }
        if (priorRecovery === null || priorMatches) setCloudRecoveryRaw(savedRecovery);
        setConflictResolutionProgress({ choice, phase: 'saving' });
        phase = 'account-save';
        accountSaveStarted = true;
        let savedRevision: number;
        let savedAt: string | null;
        try {
          savedRevision = await currentApi.save(local.envelope, latestCloud.revision);
          accountSaveConfirmed = true;
          savedAt = new Date().toISOString();
        } catch {
          setConflictResolutionProgress({ choice, phase: 'verifying' });
          phase = 'save-verification';
          let observed: PreviewAccountBackupRecord | null;
          try {
            observed = await currentApi.read();
          } catch {
            throw new Error('The account save may have completed, but its result could not be confirmed. Check the account status before retrying; no automatic retry was made.');
          }
          if (!latest.current.isIdentityCurrent()) return;
          if (observed) {
            const observedValidated = validatePreviewAccountBackup(observed, latest.current.currentDate);
            if (previewEnvelopesEqual(observedValidated.envelope, local.envelope)) {
              accountSaveConfirmed = true;
              savedRevision = observed.revision;
              savedAt = observed.updatedAt;
            } else {
              setConflictState({
                localRaw: local.raw,
                localEnvelope: local.envelope,
                cloud: observedValidated,
                revision: observed.revision,
                updatedAt: observed.updatedAt
              });
              setStatus({
                kind: 'attention',
                message: 'The account now has a different copy. No overwrite was forced; review the updated conflict.'
              });
              return;
            }
          } else {
            throw new Error('The account save may have completed, but no account copy was available to confirm it. Check the account status before retrying; no automatic retry was made.');
          }
        }
        phase = 'identity-check';
        if (!latest.current.isIdentityCurrent()) return;
        phase = 'post-save-bookkeeping';
        const guardError = resolvePendingImportGuard(storage);
        if (guardError) throw new Error(guardError);
        saveMetadata(storage, {
          accountId,
          revision: savedRevision,
          syncedEnvelope: local.envelope,
          syncedAt: savedAt
        });
        setConflictState(null);
        setStatus({ kind: 'account', savedAt });
        setSyncMessage('This device’s data is now saved to your account. The previous account version is recoverable.');
      }
    } catch (error) {
      if (phase === 'recovery-archive'
        && error instanceof PreviewAccountBackupError
        && error.kind === 'stale') {
        try {
          const refreshedCloud = await currentApi.read();
          if (!latest.current.isIdentityCurrent()) {
            setConflictState(null);
            setStatus({
              kind: 'attention',
              message: 'The signed-in account changed during recovery preservation. No account replacement was attempted; any recovery archive remains available.'
            });
            return;
          }
          if (refreshedCloud && refreshedCloud.revision !== pending.revision) {
            const refreshed = validatePreviewAccountBackup(refreshedCloud, latest.current.currentDate);
            const refreshedLocal = readLocalSnapshot(
              latest.current.data,
              latest.current.localRaw,
              latest.current.currentDate
            );
            setConflictState({
              localRaw: refreshedLocal.raw,
              localEnvelope: refreshedLocal.envelope,
              cloud: refreshed,
              revision: refreshedCloud.revision,
              updatedAt: refreshedCloud.updatedAt
            });
            setStatus({
              kind: 'attention',
              message: 'The account copy changed while its recovery archive was being created. The comparison is refreshed; choose again against the current revision. No replacement was attempted.'
            });
            return;
          }
          if (!refreshedCloud) {
            setStatus({
              kind: 'attention',
              message: 'The account backup disappeared during recovery preservation. No replacement was attempted; refresh the comparison before choosing again.'
            });
            return;
          }
        } catch {
          setStatus({
            kind: 'attention',
            message: 'The account revision changed during recovery preservation, but the latest copy could not be refreshed. No replacement was attempted; any recovery archive remains available.'
          });
          return;
        }
      }
      setStatus({
        kind: 'attention',
        message: conflictResolutionFailureMessage(error, phase, accountSaveStarted, accountSaveConfirmed)
      });
    } finally {
      conflictResolutionInFlight.current = false;
      setConflictResolutionProgress(null);
      setManualBusy(false);
      skipNextManualUnlockRefresh.current = true;
      onManualOperationLockChange(false);
    }
  }

  if (!visible || !portalTarget) return null;

  const localSaveFailed = localSaveStatus === 'error'
    || localSaveStatus === 'corrupt'
    || localSaveStatus === 'unsupported'
    || localSaveStatus === 'conflict';
  const localSaveNeedsAttention = localSaveFailed || localSaveStatus === 'unavailable';
  const localSaveDescription = localSaveNeedsAttention
    ? localSaveAttentionMessage(localSaveStatus, localSaveDiagnostic)
    : null;
  const statusText = status.kind === 'conflict'
    ? 'Both copies have changes'
    : localSaveNeedsAttention
      ? localSaveStatus === 'unavailable'
        ? 'Browser save unavailable'
        : 'Browser save needs attention'
      : status.kind === 'offline'
        ? 'Offline'
        : status.kind === 'attention'
          ? 'Couldn’t confirm sync'
          : status.kind === 'saving' || status.kind === 'checking'
            ? 'Syncing'
            : status.kind === 'newer-account'
              ? 'Newer account changes available'
              : status.kind === 'pending'
                ? 'Changes waiting to sync'
                : status.kind === 'account' && autoSyncEnabled
                  ? 'In sync'
                  : 'Status unknown or not recently checked';
  const statusDescription = localSaveDescription
    ?? (status.kind === 'attention'
      ? 'An issue prevented Tend from confirming the account sync. Review the details before retrying.'
      : status.kind === 'conflict'
        ? 'Automatic sync is paused until you choose which copy to keep.'
        : status.kind === 'offline'
          ? 'This browser’s saved data will sync when a connection is available.'
          : status.kind === 'newer-account'
            ? 'The account has newer saved changes and this browser has no local changes. Tend is applying them safely.'
            : status.kind === 'pending'
              ? 'Changes saved on this browser are waiting for normal sync.'
              : status.kind === 'checking'
                ? 'Checking saved copies and pending changes before syncing.'
                : status.kind === 'saving'
                  ? 'Saving the confirmed browser copy to your account.'
                  : !localSaveConfirmed
                    ? 'This browser’s latest changes are not confirmed saved locally.'
                    : !autoSyncEnabled
                      ? 'Automatic account sync is off; account status may be out of date.'
                      : status.kind === 'account'
                        ? 'The saved browser copy matches the confirmed account copy.'
                        : 'An account copy has not been confirmed for this browser.');
  const localCopyStatus = localSaveStatus === 'saving'
    ? 'Saving on this browser…'
    : localSaveConfirmed
      ? status.kind === 'pending'
        ? 'Saved here; waiting to sync'
        : 'Saved on this browser'
      : localSaveStatus === 'error' || localSaveStatus === 'corrupt'
        || localSaveStatus === 'unsupported' || localSaveStatus === 'conflict'
        ? 'Save failed or needs attention'
        : 'Save status not confirmed';
  const currentVerifiedStatus = verifiedAccountStatus?.accountId === accountId
    ? verifiedAccountStatus.status
    : null;
  const accountUpdatedAt = currentVerifiedStatus?.kind === 'available'
    ? currentVerifiedStatus.updatedAt
    : status.kind === 'account' ? status.savedAt : null;
  const accountCopyStatus = status.kind === 'conflict'
    ? 'Both copies have changes'
    : status.kind === 'offline'
      ? 'Offline; account status may be out of date'
      : status.kind === 'newer-account'
        ? 'Newer changes are being applied'
        : status.kind === 'checking' || status.kind === 'saving'
          ? 'Checking account…'
          : status.kind === 'attention'
            ? 'Could not confirm account status'
            : status.kind === 'account'
                ? localSaveConfirmed && autoSyncEnabled
                  ? 'Saved to your account'
                  : 'Last confirmed account copy'
              : currentVerifiedStatus?.kind === 'available'
                ? 'Account copy available'
                : currentVerifiedStatus?.kind === 'empty'
                  ? 'No account copy is available'
                  : 'Status unknown or not recently checked';
  const canSyncNow = Boolean(
    api && autoSyncEnabled && enabled && localSaveConfirmed
    && !manualBusy && !manualOperationLocked
    && status.kind !== 'checking' && status.kind !== 'saving'
    && status.kind !== 'newer-account' && status.kind !== 'conflict'
    && status.kind !== 'offline'
  );

  function restoreLocalStateIsSafe(expectedRaw: string | null): boolean {
    if (!enabled
      || !localSaveConfirmed
      || localSaveStatus !== 'saved'
      || localRaw !== expectedRaw
      || conflict
      || conflictResolutionInFlight.current
      || conflictReadOnlyCheckInFlight.current
      || statusRef.current.kind === 'checking'
      || statusRef.current.kind === 'saving'
      || statusRef.current.kind === 'pending'
      || statusRef.current.kind === 'conflict'
      || statusRef.current.kind === 'offline'
      || statusRef.current.kind === 'attention') return false;
    try {
      const local = readLocalSnapshot(data, localRaw, currentDate);
      const metadata = parseMetadata(storage, accountId, currentDate);
      if (!metadata || metadata.syncedEnvelope === null) return false;
      return previewEnvelopesEqual(local.envelope, metadata.syncedEnvelope);
    } catch {
      return false;
    }
  }

  const restoreReady = !manualOperationLocked
    && !manualBusy
    && !conflict
    && restoreLocalStateIsSafe(localRaw);

  return (
    <>
      {createPortal((
        <section
          className="settings-section preview-account-sync"
          {...(showHeading
            ? { 'aria-labelledby': 'preview-account-sync-title' }
            : { 'aria-label': 'Save & sync' })}
        >
          {showHeading && <h3 id="preview-account-sync-title">Save &amp; sync</h3>}
          <div className={`preview-account-sync__status-row preview-account-sync__status-row--${status.kind}`}>
            <span className="preview-account-sync__icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" focusable="false">
                <path d="M7.3 18.2h10.1a4.1 4.1 0 0 0 .4-8.2A6.2 6.2 0 0 0 6 8.5a4.9 4.9 0 0 0 1.3 9.7Z" />
                {status.kind === 'account'
                  ? <path d="m9.2 13.1 2.1 2.1 4.2-4.4" />
                  : status.kind === 'attention' || status.kind === 'conflict'
                    ? <path d="M12 9v4m0 2h.01" />
                    : <path d="M12 8.5v4l2.4 1.4" />}
              </svg>
            </span>
            <div className="preview-account-sync__status-copy">
              <p className="preview-account-sync__status" role="status">{statusText}</p>
              <p className="preview-account-sync__description">{statusDescription}</p>
            </div>
          {canSyncNow && (
            <button
              type="button"
              className="btn mini ghost preview-account-sync__retry"
              onClick={() => controlRef.current?.refresh()}
            >
              {status.kind === 'pending' ? 'Sync now' : 'Check again'}
            </button>
          )}
          </div>
          <div className="preview-account-sync__comparison" aria-label="Browser and account status">
            <section className="preview-account-sync__copy-card" aria-labelledby="preview-account-sync-browser-title">
              <h4 id="preview-account-sync-browser-title">This browser</h4>
              <p className="preview-account-sync__copy-status">{localCopyStatus}</p>
              {!localSaveConfirmed && <p>The latest browser changes are not confirmed saved.</p>}
            </section>
            <section className="preview-account-sync__copy-card" aria-labelledby="preview-account-sync-account-title">
              <h4 id="preview-account-sync-account-title">Your account</h4>
              <p className="preview-account-sync__copy-status">{accountCopyStatus}</p>
              {accountUpdatedAt && (
                <p>
                  Account data saved:{' '}
                  <time dateTime={accountUpdatedAt}>{formatTime(accountUpdatedAt) ?? 'Time unavailable'}</time>
                </p>
              )}
              <p>
                Last successful check:{' '}
                {lastAccountCheckedAt
                  ? <time dateTime={lastAccountCheckedAt}>{formatTime(lastAccountCheckedAt) ?? 'Time unavailable'}</time>
                  : 'Not checked in this session.'}
              </p>
              {email && <p className="preview-account-sync__email">Signed in as {email}</p>}
            </section>
          </div>
          <details className="preview-account-backup__technical">
            <summary>About timestamps and devices</summary>
            <p>This browser’s original save time is not recorded.</p>
            <p>A successful check compares this browser with your account. Other devices are not individually checked.</p>
          </details>
          <p className="preview-account-sync__explanation">
            Sync keeps your current data up to date across devices.
          </p>
          {!localSaveConfirmed && (
            <button
              type="button"
              className="btn mini ghost preview-account-sync__retry"
              disabled={localSaveStatus === 'saving' || manualBusy}
              onClick={onRetryLocalSave}
            >
              Try saving again
            </button>
          )}
          {(status.kind === 'attention' || !localSaveConfirmed) && (
            <details className="preview-account-backup__technical">
              <summary>
                {!localSaveConfirmed && status.kind === 'attention'
                  ? 'Save and sync diagnostics'
                  : !localSaveConfirmed ? 'Browser save diagnostics' : 'Sync diagnostics'}
              </summary>
              {status.kind === 'attention' && <p role="alert">{status.message}</p>}
              {!localSaveConfirmed && restoreFailure && <p role="alert">{restoreFailure}</p>}
              {status.kind === 'attention' && status.diagnostic && (
                <DiagnosticReportDisclosure incident={status.diagnostic} />
              )}
              {!localSaveConfirmed && !restoreFailure && localSaveIncident && (
                <DiagnosticReportDisclosure incident={localSaveIncident} />
              )}
              {!localSaveConfirmed && !restoreFailure && !localSaveIncident && (
                <p role="status">No structured device diagnostic is available yet.</p>
              )}
            </details>
          )}
          {syncMessage && status.kind !== 'attention' && status.kind !== 'conflict' && (
            <p className="preview-account-sync__message" role="status">{syncMessage}</p>
          )}
          {conflict && (
            <div
              className="preview-account-sync__conflict"
              role="group"
              aria-busy={conflictResolutionProgress !== null || conflictReadOnlyCheckBusy}
              aria-labelledby="preview-account-sync-conflict-title"
            >
              <h4 id="preview-account-sync-conflict-title">This device and your account have different copies</h4>
              <p>
                Automatic sync paused. Choose one version to keep; the other is preserved as a recovery copy. Tend will not merge these changes.
              </p>
              <p>
                <strong>Keep this device’s copy:</strong> save this device’s data to the account and preserve the current account copy.
              </p>
              <p>
                <strong>Use the account copy:</strong> replace this device’s data with the account version and preserve the current device copy.
              </p>
              {formatTime(conflict.updatedAt) && <p>Account copy updated: {formatTime(conflict.updatedAt)}.</p>}
              {conflictResolutionProgress && (
                <p className="preview-account-sync__message" role="status">
                  {conflictProgressMessage(conflictResolutionProgress)}
                </p>
              )}
              {conflictReadOnlyCheckBusy && (
                <p className="preview-account-sync__message" role="status">
                  Checking the current account revision and recovery archive (read-only)…
                </p>
              )}
              {conflictReadOnlyCheckReport && (
                <p className="preview-account-sync__message" role="status">
                  {conflictReadOnlyCheckMessage(conflictReadOnlyCheckReport)}
                </p>
              )}
              <div className="preview-account-sync__actions">
                <button
                  type="button"
                  className="btn mini"
                  disabled={manualBusy || manualOperationLocked || conflictReadOnlyCheckBusy}
                  onClick={() => void resolveConflict('device')}
                >
                  {conflictResolutionProgress?.choice === 'device'
                    ? conflictResolutionProgress.phase === 'verifying' ? 'Confirming save…' : 'Working…'
                    : 'Keep this device’s copy'}
                </button>
                <button
                  type="button"
                  className="btn mini ghost"
                  disabled={manualBusy || manualOperationLocked || conflictReadOnlyCheckBusy}
                  onClick={() => void resolveConflict('cloud')}
                >
                  {conflictResolutionProgress?.choice === 'cloud' ? 'Applying…' : 'Use the account copy'}
                </button>
                <button
                  type="button"
                  className="btn mini ghost"
                  disabled={manualBusy || manualOperationLocked || conflictReadOnlyCheckBusy}
                  onClick={() => void checkConflictReadOnly()}
                >
                  {conflictReadOnlyCheckBusy ? 'Checking…' : 'Check conflict state (read-only)'}
                </button>
              </div>
            </div>
          )}
          <button type="button" className="settings-link preview-account-sync__recovery-link" onClick={onOpenRecovery}>
            <span>Backup &amp; recovery</span>
            <span aria-hidden="true">›</span>
          </button>
        </section>
      ), portalTarget)}
      {recoveryPortalTarget && createPortal((
        <section className="settings-section preview-account-recovery" aria-label="Account recovery tools">
          {children && (
            <section className="preview-account-recovery__files" aria-labelledby="preview-account-recovery-files-title">
              <h3 id="preview-account-recovery-files-title">Files</h3>
              <p>
                Export downloads this browser’s current data. Import replaces this browser’s data after validation and confirmation; it does not update your account.
              </p>
              {children}
            </section>
          )}
          <AutomaticAccountBackupPanel
            key={accountId}
            api={api?.automaticBackups ?? null}
            accountId={accountId}
            authRefreshSequence={authRefreshSequence}
            refreshSequence={automaticBackupRefreshSequence}
            currentDate={currentDate}
            isIdentityCurrent={isIdentityCurrent}
            setupError={automaticBackupSetupError}
            setupIncident={automaticBackupSetupIncident}
            setupBusy={automaticBackupSetupBusy}
            onRetrySetup={() => setAutomaticBackupRetrySequence(sequence => sequence + 1)}
            restoreReady={restoreReady}
            localRaw={localRaw}
            restoreGuard={restoreLocalStateIsSafe}
            onRestoreLockChange={locked => {
              setManualBusy(locked);
              onManualOperationLockChange(locked);
            }}
          />
          <PreviewAccountBackupControls
            api={api}
            accountId={accountId}
            storage={storage}
            data={data}
            currentDate={currentDate}
            localRaw={localRaw}
            importRecoveryRaw={importRecoveryRaw}
            importRecoverySourceRaw={importRecoverySourceRaw}
            importRecoveryArchiveRaw={importRecoveryArchiveRaw}
            importRecoveryError={importRecoveryError}
            localRecoveryRaw={localRecoveryRaw}
            localRecoveryError={localRecoveryError}
            repairRecoveryRaw={repairRecoveryRaw}
            repairRecoveryError={repairRecoveryError}
            syncRecoveryCopies={syncRecoveryCopies}
            syncRecoveryError={syncRecoveryError}
            cloudRecoveryRaw={cloudRecoveryRaw}
            cloudRecoveryError={cloudRecoveryError}
            deviceRecoveryRaw={deviceRecoveryRaw}
            deviceRecoveryError={deviceRecoveryError}
            recoveryReviewReadOnly={recoveryReviewReadOnly}
            autoSyncEnabled={autoSyncEnabled}
            healthCheckInParent
            restoreInvalidDeviceAvailable={
              !localSaveConfirmed
              && localRaw !== null
              && (localSaveStatus === 'corrupt' || localSaveStatus === 'unsupported')
            }
            enabled={enabled && !manualBusy && (!autoSyncEnabled || (status.kind !== 'saving' && status.kind !== 'checking'))}
            localSaveConfirmed={localSaveConfirmed}
            localSavePending={localSaveStatus === 'loading' || localSaveStatus === 'saving'}
            recoveryOperationLocked={manualBusy || manualOperationLocked}
            syncBusy={autoSyncEnabled && (status.kind === 'saving' || status.kind === 'checking' || status.kind === 'newer-account')}
            syncStatus={status.kind}
            verifiedAccountStatus={verifiedAccountStatus?.accountId === accountId
              ? verifiedAccountStatus.status
              : null}
            isIdentityCurrent={isIdentityCurrent}
            onRestore={onRestore}
            onRestoreFailure={setRestoreFailure}
            onRepair={onRepair}
            onRepairRecoveryChanged={onRepairRecoveryChanged}
            {...(onRecoveryArchiveChanged ? { onRecoveryArchiveChanged } : {})}
            onRecoveryChanged={() => {}}
            onExclusiveChange={locked => {
              setManualBusy(locked);
              onManualOperationLockChange(locked);
            }}
            onOperationFinished={() => controlRef.current?.refresh()}
          />
        </section>
      ), recoveryPortalTarget)}
    </>
  );
}
