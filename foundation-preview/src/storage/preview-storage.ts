import { createPreviewEnvelope, parsePreviewBackup, PREVIEW_SCHEMA_VERSION } from '../domain/preview-state.ts';
import type { PreviewData, PreviewValidationDiagnostic } from '../domain/preview-state.ts';
import type { DiagnosticAffectedRecord, DiagnosticSafeError } from '../domain/diagnostics.ts';
import { extractDiagnosticRecords } from '../domain/diagnostics.ts';
import { APP_DISPLAY_VERSION } from '../domain/app-version.ts';
import { migratePreviewToProposedV4 } from '../domain/preview-v4-migration.ts';
import {
  DEVELOPMENT_PREVIEW_IDENTITY,
  validatePreviewIdentity
} from '../domain/preview-identity.ts';
import type { PreviewIdentityState } from '../domain/preview-identity.ts';
import {
  PREVIEW_STORAGE_KEY,
  PREVIEW_RAW_RECOVERY_KEY,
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
  PREVIEW_V13_RECOVERY_KEY,
  PREVIEW_V14_RECOVERY_KEY,
  PREVIEW_V15_RECOVERY_KEY,
  PREVIEW_V16_RECOVERY_KEY,
  PREVIEW_V17_RECOVERY_KEY,
  PREVIEW_V18_RECOVERY_KEY,
  PREVIEW_V19_RECOVERY_KEY,
  PREVIEW_V20_RECOVERY_KEY,
  PREVIEW_V21_RECOVERY_KEY,
  PREVIEW_V22_RECOVERY_KEY,
  PREVIEW_V23_RECOVERY_KEY,
  PREVIEW_V24_RECOVERY_KEY,
  PREVIEW_V25_RECOVERY_KEY,
  PREVIEW_V26_RECOVERY_KEY,
  PREVIEW_V27_RECOVERY_KEY,
  PREVIEW_V28_RECOVERY_KEY,
  PREVIEW_V29_RECOVERY_KEY,
  PREVIEW_V30_RECOVERY_KEY,
  PREVIEW_V31_RECOVERY_KEY,
  PREVIEW_V32_RECOVERY_KEY,
  PREVIEW_V33_RECOVERY_KEY,
  PREVIEW_V34_RECOVERY_KEY,
  PREVIEW_V35_RECOVERY_KEY,
  PREVIEW_V36_RECOVERY_KEY,
  PREVIEW_V37_RECOVERY_KEY,
  PREVIEW_V38_RECOVERY_KEY,
  PREVIEW_V39_RECOVERY_KEY,
  PREVIEW_V40_RECOVERY_KEY,
  PREVIEW_V41_RECOVERY_KEY,
  PREVIEW_V42_RECOVERY_KEY,
  PREVIEW_V43_RECOVERY_KEY,
  PREVIEW_V44_RECOVERY_KEY,
  PREVIEW_V45_RECOVERY_KEY,
  PREVIEW_V46_RECOVERY_KEY,
  PREVIEW_V47_RECOVERY_KEY,
  PREVIEW_V48_RECOVERY_KEY,
  PREVIEW_V50_RECOVERY_KEY,
  PREVIEW_V54_RECOVERY_KEY,
  PREVIEW_V55_RECOVERY_KEY,
  PREVIEW_V56_RECOVERY_KEY,
  PREVIEW_V57_RECOVERY_KEY,
  PREVIEW_V58_RECOVERY_KEY,
  PREVIEW_V59_RECOVERY_KEY,
  PREVIEW_V60_RECOVERY_KEY,
  PREVIEW_V61_RECOVERY_KEY,
  PREVIEW_V62_RECOVERY_KEY,
  PREVIEW_V63_RECOVERY_KEY,
  PREVIEW_V64_RECOVERY_KEY,
  PREVIEW_V65_RECOVERY_KEY,
  PREVIEW_V66_RECOVERY_KEY,
  PREVIEW_V67_RECOVERY_KEY,
  PREVIEW_V68_RECOVERY_KEY,
  preserveProposedV4SourceRecovery,
  proposedV4RecoveryKeyForRaw,
  proposedV4SourceVersionForRaw
} from './preview-v4-recovery.ts';
import {
  IndexedDbPreviewImmutableRecoveryArchive
} from './preview-recovery-indexeddb.ts';
import type {
  PreviewImmutableRecoveryArchive
} from './preview-recovery-indexeddb.ts';

export {
  PREVIEW_STORAGE_KEY,
  PREVIEW_RAW_RECOVERY_KEY,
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
  PREVIEW_V13_RECOVERY_KEY,
  PREVIEW_V14_RECOVERY_KEY,
  PREVIEW_V15_RECOVERY_KEY,
  PREVIEW_V16_RECOVERY_KEY,
  PREVIEW_V17_RECOVERY_KEY,
  PREVIEW_V18_RECOVERY_KEY,
  PREVIEW_V19_RECOVERY_KEY,
  PREVIEW_V20_RECOVERY_KEY,
  PREVIEW_V21_RECOVERY_KEY,
  PREVIEW_V22_RECOVERY_KEY,
  PREVIEW_V23_RECOVERY_KEY,
  PREVIEW_V24_RECOVERY_KEY,
  PREVIEW_V25_RECOVERY_KEY,
  PREVIEW_V26_RECOVERY_KEY,
  PREVIEW_V27_RECOVERY_KEY,
  PREVIEW_V28_RECOVERY_KEY,
  PREVIEW_V29_RECOVERY_KEY,
  PREVIEW_V30_RECOVERY_KEY,
  PREVIEW_V31_RECOVERY_KEY,
  PREVIEW_V32_RECOVERY_KEY,
  PREVIEW_V33_RECOVERY_KEY,
  PREVIEW_V34_RECOVERY_KEY,
  PREVIEW_V35_RECOVERY_KEY,
  PREVIEW_V36_RECOVERY_KEY,
  PREVIEW_V37_RECOVERY_KEY,
  PREVIEW_V38_RECOVERY_KEY,
  PREVIEW_V39_RECOVERY_KEY,
  PREVIEW_V40_RECOVERY_KEY,
  PREVIEW_V41_RECOVERY_KEY,
  PREVIEW_V42_RECOVERY_KEY,
  PREVIEW_V43_RECOVERY_KEY,
  PREVIEW_V44_RECOVERY_KEY,
  PREVIEW_V45_RECOVERY_KEY,
  PREVIEW_V46_RECOVERY_KEY,
  PREVIEW_V47_RECOVERY_KEY,
  PREVIEW_V48_RECOVERY_KEY,
  PREVIEW_V50_RECOVERY_KEY,
  PREVIEW_V54_RECOVERY_KEY,
  PREVIEW_V55_RECOVERY_KEY,
  PREVIEW_V56_RECOVERY_KEY,
  PREVIEW_V57_RECOVERY_KEY,
  PREVIEW_V58_RECOVERY_KEY,
  PREVIEW_V59_RECOVERY_KEY,
  PREVIEW_V60_RECOVERY_KEY,
  PREVIEW_V61_RECOVERY_KEY,
  PREVIEW_V62_RECOVERY_KEY,
  PREVIEW_V63_RECOVERY_KEY,
  PREVIEW_V64_RECOVERY_KEY,
  PREVIEW_V65_RECOVERY_KEY,
  PREVIEW_V66_RECOVERY_KEY,
  PREVIEW_V67_RECOVERY_KEY,
  PREVIEW_V68_RECOVERY_KEY
};

export const PREVIEW_CATEGORY_RECOVERY_KEY = `${PREVIEW_STORAGE_KEY}:v32-category-recovery`;
export const PREVIEW_CLOUD_RESTORE_RECOVERY_KEY = `${PREVIEW_STORAGE_KEY}:cloud-restore-recovery`;
export const PREVIEW_STRENGTH_REPAIR_RECOVERY_KEY = `${PREVIEW_STORAGE_KEY}:strength-repair-recovery`;
export const PREVIEW_IMPORT_RECOVERY_KEY = `${PREVIEW_STORAGE_KEY}:import-recovery`;
export const PREVIEW_IMPORT_SYNC_GUARD_KEY = `${PREVIEW_STORAGE_KEY}:import-sync-guard`;
export const PREVIEW_ACCOUNT_STORAGE_PREFIX = 'tend2:preview:account';
const previewImportRecoveryFormat = 'tend.preview-import-recovery';
const previewImportSyncGuardFormat = 'tend.preview-import-sync-guard';

export type PreviewStorage = Pick<Storage, 'getItem' | 'setItem'> & Partial<Pick<Storage, 'removeItem'>> & {
  prepareImmutableRecoveryCopy?: (
    raw: string
  ) => PreviewRecoveryPreparationResult | Promise<PreviewRecoveryPreparationResult>;
  loadImmutableRecoveryCopies?: () => void | Promise<void>;
};
export type PreviewStorageScope = {
  key: string;
  storage: PreviewStorage;
};

export type PreviewLoadResult =
  | { kind: 'missing' }
  | { kind: 'loaded'; data: PreviewData; raw: string }
  | {
      kind: 'loaded-with-warnings';
      data: PreviewData;
      raw: string;
      warning: PreviewValidationDiagnostic;
      message: string;
    }
  | { kind: 'corrupt'; raw: string; message: string }
  | { kind: 'unsupported'; raw: string; message: string }
  | { kind: 'unavailable'; message: string };

export type PreviewWriteResult =
  | { kind: 'saved'; raw: string }
  | { kind: 'conflict'; actualRaw: string | null }
  | { kind: 'error'; message: string; diagnostic?: PreviewStorageDiagnostic };

export type RecoveryCopyReadResult =
  | { kind: 'loaded'; raw: string | null }
  | { kind: 'error'; message: string };

export type PreviewRecoveryPreservationResult =
  | { kind: 'preserved' }
  | { kind: 'not-needed' }
  | { kind: 'conflict'; message: string }
  | { kind: 'error'; message: string };

export type PreviewImportRecoveryReadResult =
  | { kind: 'loaded'; latestRaw: string | null; latestSourceRaw: string | null; archiveRaw: string | null }
  | { kind: 'error'; message: string };

export type PreviewImportSyncGuard =
  | { kind: 'none' }
  | { kind: 'pending'; importedRaw: string }
  | { kind: 'resolved'; importedRaw: string };

export type PreviewImportSyncGuardReadResult =
  | { kind: 'loaded'; guard: PreviewImportSyncGuard }
  | { kind: 'error'; message: string };

export type PreviewImportSyncGuardResolveResult =
  | { kind: 'resolved' }
  | { kind: 'error'; message: string };

export type PreviewWriteOptions = {
  allowUnrecoverableReplacement?: boolean;
  allowTargetedRepair?: boolean;
  currentDate?: string;
  importSourceRaw?: string;
  operation?: 'save' | 'import' | 'reset' | 'replace' | 'repair' | 'cloud-restore';
};

export type PreviewStorageDiagnostic = {
  code: string;
  stage: 'device-save' | 'data-validation';
  occurredAt: string;
  appBuild: string;
  operation: NonNullable<PreviewWriteOptions['operation']>;
  sourceSchemaVersion: number | null;
  applicationSchemaVersion: number;
  rejectedRule: string;
  recoveryKeyLookup: 'exact-copy-present' | 'available-not-created' | 'conflicting-copy' | 'no-supported-key' | 'not-required' | 'unavailable';
  migrationValidation: 'valid' | 'invalid' | 'not-run';
  concurrentModification: 'detected' | 'not-detected' | 'not-checked';
  latestDraft: 'failed';
  failurePath?: string;
  sourceValidationCode?: string;
  sourceValidationPath?: string;
  affectedRecords: readonly DiagnosticAffectedRecord[];
  affectedRecordErrorCount: number;
  affectedRecordUniqueCount: number;
  affectedRecordsTruncated: boolean;
  failureDetail?: string;
  recoveryFailure?: PreviewRecoveryFailure;
  safeError?: DiagnosticSafeError;
};

export type PreviewRecoveryErrorName =
  | 'QuotaExceededError'
  | 'SecurityError'
  | 'InvalidStateError'
  | 'UnknownError';

export type PreviewRecoveryFailure =
  | { kind: 'backup-write-exception'; errorName: PreviewRecoveryErrorName }
  | { kind: 'read-back-exception'; errorName: PreviewRecoveryErrorName }
  | { kind: 'storage-read-exception'; errorName: PreviewRecoveryErrorName }
  | { kind: 'exact-byte-mismatch' };

export type PreviewRecoveryPreparationResult =
  | { kind: 'not-needed' }
  | { kind: 'prepared' }
  | { kind: 'conflict' }
  | { kind: 'error'; failure: PreviewRecoveryFailure };

export function createPreviewStorageScope(
  storage: PreviewStorage,
  identity: PreviewIdentityState
): PreviewStorageScope | null {
  const validatedIdentity = validatePreviewIdentity(identity);
  if (validatedIdentity.kind === 'development') return { key: PREVIEW_STORAGE_KEY, storage };
  if (validatedIdentity.kind !== 'authenticated') return null;

  const accountRoot = `${PREVIEW_ACCOUNT_STORAGE_PREFIX}:${validatedIdentity.accountId}`;
  const mapKey = (key: string) => key === PREVIEW_STORAGE_KEY
    ? accountRoot
    : key.startsWith(`${PREVIEW_STORAGE_KEY}:`)
      ? `${accountRoot}${key.slice(PREVIEW_STORAGE_KEY.length)}`
      : key;
  return {
    key: accountRoot,
    storage: {
      getItem: key => storage.getItem(mapKey(key)),
      setItem: (key, value) => storage.setItem(mapKey(key), value),
      ...(storage.removeItem ? { removeItem: (key: string) => storage.removeItem?.(mapKey(key)) } : {})
    }
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Browser storage is unavailable.';
}

function parseImportRecoveryArchive(raw: string): { copies: string[]; sources: string[] } {
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('The saved import recovery archive is invalid and was not changed.');
  }
  const archive = parsed as Record<string, unknown>;
  if (archive.format !== previewImportRecoveryFormat
    || archive.schemaVersion !== 1
    || !Array.isArray(archive.copies)
    || !archive.copies.every(copy => typeof copy === 'string')
    || !Array.isArray(archive.sources)
    || !archive.sources.every(source => typeof source === 'string')
    || Object.keys(archive).some(key => !['format', 'schemaVersion', 'copies', 'sources'].includes(key))) {
    throw new Error('The saved import recovery archive is invalid and was not changed.');
  }
  return { copies: archive.copies, sources: archive.sources };
}

function serializeImportSyncGuard(guard: PreviewImportSyncGuard): string {
  return JSON.stringify({
    format: previewImportSyncGuardFormat,
    schemaVersion: 1,
    ...guard
  });
}

function parseImportSyncGuard(raw: string): PreviewImportSyncGuard {
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('The saved import sync guard is invalid. Account sync was paused.');
  }
  const guard = parsed as Record<string, unknown>;
  const expectedKeys = guard.kind === 'none'
    ? ['format', 'schemaVersion', 'kind']
    : ['format', 'schemaVersion', 'kind', 'importedRaw'];
  if (guard.format !== previewImportSyncGuardFormat
    || guard.schemaVersion !== 1
    || !['none', 'pending', 'resolved'].includes(String(guard.kind))
    || (guard.kind !== 'none' && typeof guard.importedRaw !== 'string')
    || Object.keys(guard).some(key => !expectedKeys.includes(key))) {
    throw new Error('The saved import sync guard is invalid. Account sync was paused.');
  }
  if (guard.kind === 'none') return { kind: 'none' };
  return {
    kind: guard.kind as 'pending' | 'resolved',
    importedRaw: guard.importedRaw as string
  };
}

export function loadPreviewImportSyncGuard(storage: PreviewStorage): PreviewImportSyncGuardReadResult {
  try {
    const raw = storage.getItem(PREVIEW_IMPORT_SYNC_GUARD_KEY);
    return { kind: 'loaded', guard: raw === null ? { kind: 'none' } : parseImportSyncGuard(raw) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function resolvePreviewImportSyncGuard(
  storage: PreviewStorage,
  expectedImportedRaw: string
): PreviewImportSyncGuardResolveResult {
  try {
    const loaded = loadPreviewImportSyncGuard(storage);
    if (loaded.kind === 'error') return loaded;
    if (loaded.guard.kind === 'resolved' && loaded.guard.importedRaw === expectedImportedRaw) {
      return { kind: 'resolved' };
    }
    if (loaded.guard.kind !== 'pending' || loaded.guard.importedRaw !== expectedImportedRaw) {
      return {
        kind: 'error',
        message: 'The imported preview changed before its sync choice was saved. Account sync remains paused.'
      };
    }
    const serialized = serializeImportSyncGuard({ kind: 'resolved', importedRaw: expectedImportedRaw });
    storage.setItem(PREVIEW_IMPORT_SYNC_GUARD_KEY, serialized);
    if (storage.getItem(PREVIEW_IMPORT_SYNC_GUARD_KEY) !== serialized) {
      return {
        kind: 'error',
        message: 'The imported preview sync choice could not be verified. Account sync remains paused.'
      };
    }
    return { kind: 'resolved' };
  } catch (error) {
    return {
      kind: 'error',
      message: `The imported preview sync choice could not be saved: ${errorMessage(error)}`
    };
  }
}

function restoreImportMetadata(
  storage: PreviewStorage,
  key: string,
  previousRaw: string | null,
  emptyRaw: string
): void {
  if (previousRaw !== null) {
    storage.setItem(key, previousRaw);
  } else if (storage.removeItem) {
    storage.removeItem(key);
  } else {
    storage.setItem(key, emptyRaw);
  }
}

export function loadPreviewImportRecovery(storage: PreviewStorage): PreviewImportRecoveryReadResult {
  try {
    const archiveRaw = storage.getItem(PREVIEW_IMPORT_RECOVERY_KEY);
    if (archiveRaw === null) {
      return { kind: 'loaded', latestRaw: null, latestSourceRaw: null, archiveRaw: null };
    }
    const archive = parseImportRecoveryArchive(archiveRaw);
    return {
      kind: 'loaded',
      latestRaw: archive.copies.length > 0 ? archive.copies[archive.copies.length - 1]! : null,
      latestSourceRaw: archive.sources.length > 0 ? archive.sources[archive.sources.length - 1]! : null,
      archiveRaw
    };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

type RawRecoveryResult =
  | { kind: 'preserved' }
  | { kind: 'conflict' }
  | { kind: 'active-conflict' }
  | { kind: 'error'; message: string };

function preserveUnclassifiedSourceRecovery(storage: PreviewStorage, raw: string): RawRecoveryResult {
  try {
    if (storage.getItem(PREVIEW_STORAGE_KEY) !== raw) return { kind: 'active-conflict' };
    const existing = storage.getItem(PREVIEW_RAW_RECOVERY_KEY);
    if (existing !== null && existing !== raw) return { kind: 'conflict' };
    if (existing === null) storage.setItem(PREVIEW_RAW_RECOVERY_KEY, raw);
    if (storage.getItem(PREVIEW_STORAGE_KEY) !== raw) return { kind: 'active-conflict' };
    if (storage.getItem(PREVIEW_RAW_RECOVERY_KEY) !== raw) {
      return { kind: 'error', message: 'The exact raw recovery copy could not be verified.' };
    }
    return { kind: 'preserved' };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

function diagnosticForWriteFailure(
  storage: PreviewStorage,
  sourceRaw: string | null,
  currentDate: string | undefined,
  operation: NonNullable<PreviewWriteOptions['operation']>,
  rejectedRule: string,
  concurrentModification: PreviewStorageDiagnostic['concurrentModification'],
  failureDetail?: string,
  recoveryFailure?: PreviewRecoveryFailure,
  failureErrorName?: PreviewRecoveryErrorName
): PreviewStorageDiagnostic {
  let sourceSchemaVersion: number | null = null;
  if (sourceRaw !== null) {
    try {
      const source: unknown = JSON.parse(sourceRaw);
      if (typeof source === 'object' && source !== null && !Array.isArray(source)
        && 'schemaVersion' in source && typeof source.schemaVersion === 'number') {
        sourceSchemaVersion = source.schemaVersion;
      }
    } catch {
      sourceSchemaVersion = null;
    }
  }
  const validation = sourceRaw !== null && currentDate
    ? parsePreviewBackup(sourceRaw, currentDate)
    : null;
  const sourceValidation = validation && !validation.valid ? validation.diagnostic : undefined;
  const affected = sourceRaw !== null && sourceValidation
    ? extractDiagnosticRecords(sourceRaw, sourceValidation)
    : { records: [], errorCount: 0, uniqueRecordCount: 0, truncated: false };
  const mappedRecoveryKey = sourceRaw === null ? null : proposedV4RecoveryKeyForRaw(sourceRaw);
  const recoveryKey = operation === 'repair'
    ? PREVIEW_STRENGTH_REPAIR_RECOVERY_KEY
    : mappedRecoveryKey
      ?? (sourceRaw === null
        ? null
        : validation?.valid ? null : PREVIEW_RAW_RECOVERY_KEY);
  const stage = sourceValidation ? 'data-validation' : 'device-save';
  const safeError: DiagnosticSafeError | undefined = failureErrorName === 'QuotaExceededError'
    ? { category: 'quota' }
    : failureErrorName === 'SecurityError'
      ? { category: 'storage-denied' }
      : failureErrorName ? { category: 'unknown' } : undefined;
  let recoveryKeyLookup: PreviewStorageDiagnostic['recoveryKeyLookup'] = 'not-required';
  if (recoveryKey !== null && sourceRaw !== null) {
    try {
      const existing = storage.getItem(recoveryKey);
      recoveryKeyLookup = existing === sourceRaw
        ? 'exact-copy-present'
        : existing === null
          ? 'available-not-created'
          : 'conflicting-copy';
    } catch {
      recoveryKeyLookup = 'unavailable';
    }
  } else if (sourceRaw !== null && sourceSchemaVersion !== PREVIEW_SCHEMA_VERSION) {
    recoveryKeyLookup = 'no-supported-key';
  }
  return {
    code: sourceValidation?.code ?? `device-save.${rejectedRule}`,
    stage,
    occurredAt: new Date().toISOString(),
    appBuild: APP_DISPLAY_VERSION,
    operation,
    sourceSchemaVersion,
    applicationSchemaVersion: PREVIEW_SCHEMA_VERSION,
    rejectedRule,
    recoveryKeyLookup,
    migrationValidation: validation === null ? 'not-run' : validation.valid ? 'valid' : 'invalid',
    concurrentModification,
    latestDraft: 'failed',
    ...(rejectedRule.startsWith('immutable-recovery-')
      ? { failurePath: 'schemaVersion' }
      : rejectedRule === 'source-validation-failed' && sourceValidation
        ? { failurePath: sourceValidation.path }
        : {}),
    ...(sourceValidation
      ? {
          sourceValidationCode: sourceValidation.code,
          sourceValidationPath: sourceValidation.path
        }
      : {}),
    affectedRecords: affected.records,
    affectedRecordErrorCount: affected.errorCount,
    affectedRecordUniqueCount: affected.uniqueRecordCount,
    affectedRecordsTruncated: affected.truncated,
    ...(failureDetail ? { failureDetail } : {}),
    ...(recoveryFailure ? { recoveryFailure } : {}),
    ...(safeError ? { safeError } : {})
  };
}

export function loadPreview(storage: PreviewStorage, currentDate: string): PreviewLoadResult {
  let raw: string | null;
  try {
    raw = storage.getItem(PREVIEW_STORAGE_KEY);
  } catch (error) {
    return { kind: 'unavailable', message: errorMessage(error) };
  }
  if (raw === null) return { kind: 'missing' };

  const parsed = migratePreviewToProposedV4(raw, currentDate, { readOnlyRecovery: true });
  if (!parsed.valid) {
    return parsed.kind === 'unsupported'
      ? { kind: 'unsupported', raw, message: parsed.message }
      : { kind: 'corrupt', raw, message: parsed.message };
  }
  if (parsed.warning) {
    const links = parsed.warning.strengthCompletionLinks;
    const message = links
      ? `Strength workout links need review: ${links.workouts} total, ${links.linked} linked, ${links.unlinked} unlinked, ${links.invalid} invalid; ${links.missingCompletion} reference missing completion records.`
      : 'Strength workout links need review.';
    return {
      kind: 'loaded-with-warnings',
      data: parsed.envelope.data,
      raw,
      warning: parsed.warning,
      message: `${message} The saved data is available for review; automatic saving and account sync are paused.`
    };
  }
  return { kind: 'loaded', data: parsed.envelope.data, raw };
}

export function loadRawRecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_RAW_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadCloudRestoreRecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_CLOUD_RESTORE_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadStrengthRepairRecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_STRENGTH_REPAIR_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

type RecoveryPreservationMessages = {
  sourceChangedBefore: string;
  conflictingCopy: string;
  sourceChangedDuring: string;
  unverifiedCopy: string;
  writeFailed: (message: string, writeAttempted: boolean) => string;
};

function preservePreviewInRecoverySlot(
  storage: PreviewStorage,
  expectedRaw: string | null,
  recoveryKey: string,
  messages: RecoveryPreservationMessages
): PreviewRecoveryPreservationResult {
  let writeAttempted = false;
  try {
    if (storage.getItem(PREVIEW_STORAGE_KEY) !== expectedRaw) {
      return { kind: 'conflict', message: messages.sourceChangedBefore };
    }
    if (expectedRaw === null) return { kind: 'not-needed' };

    const existing = storage.getItem(recoveryKey);
    if (existing !== null && existing !== expectedRaw) {
      return { kind: 'conflict', message: messages.conflictingCopy };
    }
    if (existing === null) {
      writeAttempted = true;
      storage.setItem(recoveryKey, expectedRaw);
    }
    if (storage.getItem(PREVIEW_STORAGE_KEY) !== expectedRaw) {
      return { kind: 'conflict', message: messages.sourceChangedDuring };
    }
    if (storage.getItem(recoveryKey) !== expectedRaw) {
      return { kind: 'error', message: messages.unverifiedCopy };
    }
    return { kind: 'preserved' };
  } catch (error) {
    return { kind: 'error', message: messages.writeFailed(errorMessage(error), writeAttempted) };
  }
}

export function preservePreviewBeforeCloudRestore(
  storage: PreviewStorage,
  expectedRaw: string | null
): PreviewRecoveryPreservationResult {
  const slotMessages: RecoveryPreservationMessages = {
    sourceChangedBefore: 'This browser’s preview changed before it could be preserved. Nothing was restored.',
    conflictingCopy: 'An earlier pre-restore recovery copy contains different data. Download or preserve that copy before trying another restore.',
    sourceChangedDuring: 'This browser’s preview changed while its recovery copy was being made. Nothing was restored.',
    unverifiedCopy: 'The exact pre-restore recovery copy could not be verified. Nothing was restored.',
    writeFailed: message => `The pre-restore recovery copy could not be saved: ${message}`
  };
  try {
    if (storage.getItem(PREVIEW_STORAGE_KEY) !== expectedRaw) {
      return { kind: 'conflict', message: slotMessages.sourceChangedBefore };
    }
    if (expectedRaw === null) return { kind: 'not-needed' };

    const existing = storage.getItem(PREVIEW_CLOUD_RESTORE_RECOVERY_KEY);
    if (existing === null) {
      return preservePreviewInRecoverySlot(
        storage,
        expectedRaw,
        PREVIEW_CLOUD_RESTORE_RECOVERY_KEY,
        slotMessages
      );
    }
    if (existing === expectedRaw) {
      if (storage.getItem(PREVIEW_STORAGE_KEY) !== expectedRaw
        || storage.getItem(PREVIEW_CLOUD_RESTORE_RECOVERY_KEY) !== expectedRaw) {
        return { kind: 'conflict', message: slotMessages.sourceChangedDuring };
      }
      return { kind: 'preserved' };
    }

    const previousArchiveRaw = storage.getItem(PREVIEW_IMPORT_RECOVERY_KEY);
    const archive = previousArchiveRaw === null
      ? { copies: [] as string[], sources: [] as string[] }
      : parseImportRecoveryArchive(previousArchiveRaw);
    const alreadyPreserved = archive.copies.includes(expectedRaw);
    const nextArchiveRaw = previousArchiveRaw !== null && alreadyPreserved
      ? previousArchiveRaw
      : JSON.stringify({
          format: previewImportRecoveryFormat,
          schemaVersion: 1,
          copies: [...archive.copies, expectedRaw],
          sources: archive.sources
        });

    if (storage.getItem(PREVIEW_STORAGE_KEY) !== expectedRaw
      || storage.getItem(PREVIEW_CLOUD_RESTORE_RECOVERY_KEY) !== existing
      || storage.getItem(PREVIEW_IMPORT_RECOVERY_KEY) !== previousArchiveRaw) {
      return {
        kind: 'conflict',
        message: 'The device source or an earlier recovery copy changed during preservation. Nothing was restored.'
      };
    }
    if (!alreadyPreserved) storage.setItem(PREVIEW_IMPORT_RECOVERY_KEY, nextArchiveRaw);

    const verifiedArchiveRaw = storage.getItem(PREVIEW_IMPORT_RECOVERY_KEY);
    if (verifiedArchiveRaw === null || verifiedArchiveRaw !== nextArchiveRaw) {
      return {
        kind: 'error',
        message: 'The device source could not be verified in the append-only recovery archive. The earlier pre-restore copy was left unchanged; nothing was restored.'
      };
    }
    if (!parseImportRecoveryArchive(verifiedArchiveRaw).copies.includes(expectedRaw)) {
      return {
        kind: 'error',
        message: 'The device source could not be verified in the append-only recovery archive. The earlier pre-restore copy was left unchanged; nothing was restored.'
      };
    }
    if (storage.getItem(PREVIEW_STORAGE_KEY) !== expectedRaw
      || storage.getItem(PREVIEW_CLOUD_RESTORE_RECOVERY_KEY) !== existing) {
      return {
        kind: 'conflict',
        message: 'The device source or earlier pre-restore copy changed during preservation. Nothing was restored.'
      };
    }
    return { kind: 'preserved' };
  } catch (error) {
    return {
      kind: 'error',
      message: `The earlier pre-restore copy was left unchanged, but the additional recovery copy could not be verified. Nothing was restored. ${errorMessage(error)}`
    };
  }
}

function isCloudRestoreSourcePreserved(storage: PreviewStorage, expectedRaw: string): boolean {
  if (storage.getItem(PREVIEW_CLOUD_RESTORE_RECOVERY_KEY) === expectedRaw) return true;
  const archiveRaw = storage.getItem(PREVIEW_IMPORT_RECOVERY_KEY);
  return archiveRaw !== null && parseImportRecoveryArchive(archiveRaw).copies.includes(expectedRaw);
}

export function preservePreviewBeforeStrengthRepair(
  storage: PreviewStorage,
  expectedRaw: string | null
): PreviewRecoveryPreservationResult {
  return preservePreviewInRecoverySlot(storage, expectedRaw, PREVIEW_STRENGTH_REPAIR_RECOVERY_KEY, {
    sourceChangedBefore: 'The saved preview changed before its repair recovery copy could be made. No repair or recovery write was made.',
    conflictingCopy: 'The repair-specific recovery archive already contains different data. It was left unchanged; no workout repair was written. Download or preserve that archive before retrying.',
    sourceChangedDuring: 'The saved preview changed while its repair recovery copy was being made. The repair archive may now exist; no workout repair was written.',
    unverifiedCopy: 'The repair recovery copy could not be verified. No workout repair was written; the archive may have been created and was not cleared.',
    writeFailed: (message, writeAttempted) => writeAttempted
      ? `The repair recovery copy could not be verified after a storage error. No workout repair was written; the archive may have been created and was not cleared. ${message}`
      : `Repair recovery storage could not be read. No workout repair was written and no recovery copy was changed. ${message}`
  });
}

export function writePreview(
  storage: PreviewStorage,
  data: PreviewData,
  expectedRaw: string | null,
  options: PreviewWriteOptions = {}
): PreviewWriteResult {
  const operation = options.operation ?? 'save';
  let rawRecoveryExpected: string | null = null;
  let activeSourceCompared = false;
  let repairRaw: string | null = null;
  try {
    const actualRaw = storage.getItem(PREVIEW_STORAGE_KEY);
    if (actualRaw !== expectedRaw) return { kind: 'conflict', actualRaw };
    activeSourceCompared = true;
    if (operation === 'repair' && (expectedRaw === null || options.allowTargetedRepair !== true)) {
      return {
        kind: 'error',
        message: 'A targeted repair requires an approved action and an exact saved source.',
        diagnostic: diagnosticForWriteFailure(
          storage,
          expectedRaw,
          options.currentDate,
          operation,
          'targeted-repair-not-approved',
          'not-detected'
        )
      };
    }
    const raw = JSON.stringify(createPreviewEnvelope(data));
    let cloudRestoreArchiveVerified = false;
    if (operation === 'cloud-restore') {
      if (!options.currentDate || !parsePreviewBackup(raw, options.currentDate).valid) {
        return {
          kind: 'error',
          message: 'The account copy did not pass local validation. The device data was not replaced.',
          diagnostic: diagnosticForWriteFailure(
            storage,
            expectedRaw,
            options.currentDate,
            operation,
            'cloud-restore-target-invalid',
            'not-detected'
          )
        };
      }
      if (expectedRaw !== null) {
        if (!isCloudRestoreSourcePreserved(storage, expectedRaw)) {
          return {
            kind: 'error',
            message: 'The exact device source was not verified in a recovery copy. No device data was replaced.',
            diagnostic: diagnosticForWriteFailure(
              storage,
              expectedRaw,
              options.currentDate,
              operation,
              'cloud-restore-source-not-preserved',
              'not-detected'
            )
          };
        }
        cloudRestoreArchiveVerified = true;
      }
    }
    if (operation === 'repair') {
      repairRaw = raw;
      const repaired = options.currentDate
        ? parsePreviewBackup(raw, options.currentDate)
        : { valid: false as const, message: 'A current date is required for repair validation.' };
      if (!repaired.valid) {
        return {
          kind: 'error',
          message: 'The repaired preview did not pass validation. The active preview was not written.',
          diagnostic: diagnosticForWriteFailure(
            storage,
            expectedRaw,
            options.currentDate,
            operation,
            'targeted-repair-result-invalid',
            'not-detected',
            repaired.message
          )
        };
      }
    }

    if (expectedRaw !== null) {
      const sourceVersion = proposedV4SourceVersionForRaw(expectedRaw);
      const source = options.currentDate
        ? parsePreviewBackup(expectedRaw, options.currentDate)
        : { valid: false as const, diagnostic: undefined };
      const sourceDiagnostic = source.valid ? undefined : source.diagnostic;
      const linkCounts = sourceDiagnostic?.strengthCompletionLinks;
      const targetedRepair = operation === 'repair'
        && options.allowTargetedRepair === true
        && options.currentDate !== undefined
        && source.valid === false
        && sourceDiagnostic?.code === 'preview.strength.completion-link.invalid'
        && sourceDiagnostic.path === 'data.strength.workouts[*].completionId'
        && linkCounts?.invalid === 1
        && linkCounts.missingCompletion === 1
        && linkCounts.incompleteLink === 0
        && linkCounts.missingRhythm === 0
        && linkCounts.nonHealthRhythm === 0
        && linkCounts.rhythmMismatch === 0
        && linkCounts.dateMismatch === 0
        && linkCounts.repeatedCompletion === 0
        && linkCounts.archivedRhythm === 0
        && storage.getItem(PREVIEW_STRENGTH_REPAIR_RECOVERY_KEY) === expectedRaw;
      if (operation === 'repair' && !targetedRepair) {
        return {
          kind: 'error',
          message: 'The active preview was not written because the diagnosed validation failure and exact repair archive could not be verified.',
          diagnostic: diagnosticForWriteFailure(
            storage,
            expectedRaw,
            options.currentDate,
            operation,
            'targeted-repair-not-approved',
            'not-detected'
          )
        };
      }
      const allowInvalidSource = options.allowUnrecoverableReplacement === true
        || targetedRepair
        || cloudRestoreArchiveVerified;
      if (!source.valid && !allowInvalidSource) {
        return {
          kind: 'error',
          message: sourceVersion === 9 || sourceVersion === 10 || sourceVersion === 11
            ? 'The active preview data is malformed and cannot be replaced without an explicit raw backup.'
            : 'The saved preview could not be verified, so no changes were written. Download its raw recovery before explicitly replacing it.',
          diagnostic: diagnosticForWriteFailure(
            storage,
            expectedRaw,
            options.currentDate,
            operation,
            'source-validation-failed',
            'not-detected'
          )
        };
      }
      if (!source.valid && sourceVersion === null && allowInvalidSource && operation !== 'cloud-restore') {
        const recovery = preserveUnclassifiedSourceRecovery(storage, expectedRaw);
        if (recovery.kind !== 'preserved') {
          return {
            kind: 'error',
            message: 'The saved preview could not be safely replaced because its exact source could not be preserved.',
            diagnostic: diagnosticForWriteFailure(
              storage,
              expectedRaw,
              options.currentDate,
              operation,
              recovery.kind === 'conflict'
                ? 'raw-recovery-copy-conflict'
                : recovery.kind === 'active-conflict'
                  ? 'source-changed-during-raw-recovery'
                  : 'raw-recovery-copy-failed',
              recovery.kind === 'active-conflict' ? 'detected' : 'not-detected',
              recovery.kind === 'error' ? recovery.message : undefined
            )
          };
        }
        rawRecoveryExpected = expectedRaw;
      }
      if (sourceVersion !== null && sourceVersion < PREVIEW_SCHEMA_VERSION) {
        const recovery = preserveProposedV4SourceRecovery(storage, expectedRaw);
        if (recovery.kind !== 'preserved') {
          return {
            kind: 'error',
            message: recovery.kind === 'conflict'
              ? `The original v${sourceVersion} recovery copy already contains different data. No schema write was made.`
              : recovery.kind === 'active-conflict'
                ? 'Preview storage changed before its recovery copy was made. No schema write was made.'
                : recovery.kind === 'unsupported'
                  ? recovery.message
                  : 'The original preview could not be preserved, so no changes were written.',
            diagnostic: diagnosticForWriteFailure(
              storage,
              expectedRaw,
              options.currentDate,
              operation,
              recovery.kind === 'conflict'
                ? 'immutable-recovery-copy-conflict'
                : recovery.kind === 'active-conflict'
                  ? 'source-changed-during-recovery'
                  : recovery.kind === 'unsupported'
                    ? 'immutable-recovery-key-unavailable'
                    : 'immutable-recovery-copy-failed',
              recovery.kind === 'active-conflict' ? 'detected' : 'not-detected',
              undefined,
              recovery.kind === 'error' ? recovery.failure : undefined
            )
          };
        }
        if (source.valid && source.resolvedPersonCategories > 0) {
          const categoryRecovery = storage.getItem(PREVIEW_CATEGORY_RECOVERY_KEY);
          if (categoryRecovery !== null && categoryRecovery !== expectedRaw) {
            return {
              kind: 'error',
              message: 'The original preview could not be preserved, so no changes were written.',
              diagnostic: diagnosticForWriteFailure(
                storage,
                expectedRaw,
                options.currentDate,
                operation,
                'category-recovery-copy-conflict',
                'not-detected',
                'An existing immutable category-resolution recovery copy differs from the current source.'
              )
            };
          }
          if (categoryRecovery === null) {
            storage.setItem(PREVIEW_CATEGORY_RECOVERY_KEY, expectedRaw);
            if (storage.getItem(PREVIEW_CATEGORY_RECOVERY_KEY) !== expectedRaw) {
              return {
                kind: 'error',
                message: 'The original preview could not be preserved, so no changes were written.',
                diagnostic: diagnosticForWriteFailure(
                  storage,
                  expectedRaw,
                  options.currentDate,
                  operation,
                  'category-recovery-copy-failed',
                  'not-detected'
                )
              };
            }
          }
        }
      } else if (source.valid && source.resolvedPersonCategories > 0) {
        const recovery = storage.getItem(PREVIEW_CATEGORY_RECOVERY_KEY);
        if (recovery !== null && recovery !== expectedRaw) {
          return {
            kind: 'error',
            message: 'The original preview could not be preserved, so no changes were written.',
            diagnostic: diagnosticForWriteFailure(
              storage,
              expectedRaw,
              options.currentDate,
              operation,
              'category-recovery-copy-conflict',
              'not-detected',
              'An existing immutable category-resolution recovery copy differs from the current source.'
            )
          };
        }
        if (recovery === null) {
          storage.setItem(PREVIEW_CATEGORY_RECOVERY_KEY, expectedRaw);
          if (storage.getItem(PREVIEW_CATEGORY_RECOVERY_KEY) !== expectedRaw) {
            return {
              kind: 'error',
              message: 'The original preview could not be preserved, so no changes were written.',
              diagnostic: diagnosticForWriteFailure(
                storage,
                expectedRaw,
                options.currentDate,
                operation,
                'category-recovery-copy-failed',
                'not-detected'
              )
            };
          }
        }
      } else if (sourceVersion === null
        && (!source.valid || source.sourceSchemaVersion !== PREVIEW_SCHEMA_VERSION)
        && !allowInvalidSource) {
        return {
          kind: 'error',
          message: 'The saved preview could not be safely updated, so no changes were written. Download its raw recovery before explicitly replacing it.',
          diagnostic: diagnosticForWriteFailure(
            storage,
            expectedRaw,
            options.currentDate,
            operation,
            'immutable-recovery-key-unavailable',
            'not-detected'
          )
        };
      }
    }
    const finalRaw = storage.getItem(PREVIEW_STORAGE_KEY);
    if (finalRaw !== expectedRaw) return { kind: 'conflict', actualRaw: finalRaw };
    if (rawRecoveryExpected !== null && storage.getItem(PREVIEW_RAW_RECOVERY_KEY) !== rawRecoveryExpected) {
      return {
        kind: 'error',
        message: 'The exact raw recovery copy changed before replacement, so no changes were written.',
        diagnostic: diagnosticForWriteFailure(
          storage,
          expectedRaw,
          options.currentDate,
          operation,
          'raw-recovery-copy-changed-before-replacement',
          'not-detected'
        )
      };
    }
    if (operation === 'import') {
      const sourceRaw = options.importSourceRaw;
      if (sourceRaw === undefined || !options.currentDate) {
        return {
          kind: 'error',
          message: 'The selected backup could not be verified, so no changes were written.',
          diagnostic: diagnosticForWriteFailure(
            storage,
            expectedRaw,
            options.currentDate,
            operation,
            'import-source-missing',
            'not-detected'
          )
        };
      }
      const imported = parsePreviewBackup(sourceRaw, options.currentDate);
      if (!imported.valid || JSON.stringify(imported.envelope.data) !== JSON.stringify(data)) {
        return {
          kind: 'error',
          message: 'The selected backup could not be verified, so no changes were written.',
          diagnostic: diagnosticForWriteFailure(
            storage,
            expectedRaw,
            options.currentDate,
            operation,
            'import-source-validation-failed',
            'not-detected',
            imported.valid ? 'Parsed backup data did not match the requested import.' : imported.message
          )
        };
      }
      const previousGuard = loadPreviewImportSyncGuard(storage);
      if (previousGuard.kind === 'error') {
        return {
          kind: 'error',
          message: previousGuard.message,
          diagnostic: diagnosticForWriteFailure(
            storage,
            expectedRaw,
            options.currentDate,
            operation,
            'import-sync-guard-invalid',
            'not-detected'
          )
        };
      }
      if (previousGuard.guard.kind === 'pending') {
        return {
          kind: 'error',
          message: 'Choose how to handle the previous imported preview before importing another backup.',
          diagnostic: diagnosticForWriteFailure(
            storage,
            expectedRaw,
            options.currentDate,
            operation,
            'previous-import-sync-choice-pending',
            'not-detected'
          )
        };
      }
      const previousGuardRaw = storage.getItem(PREVIEW_IMPORT_SYNC_GUARD_KEY);
      const previousArchiveRaw = storage.getItem(PREVIEW_IMPORT_RECOVERY_KEY);
      const archive = previousArchiveRaw === null
        ? { copies: [] as string[], sources: [] as string[] }
        : parseImportRecoveryArchive(previousArchiveRaw);
      if (expectedRaw !== null) archive.copies.push(expectedRaw);
      archive.sources.push(sourceRaw);
      const nextArchiveRaw = JSON.stringify({
        format: previewImportRecoveryFormat,
        schemaVersion: 1,
        copies: archive.copies,
        sources: archive.sources
      });
      const nextGuardRaw = serializeImportSyncGuard({ kind: 'pending', importedRaw: raw });
      const emptyArchiveRaw = JSON.stringify({
        format: previewImportRecoveryFormat,
        schemaVersion: 1,
        copies: [],
        sources: []
      });
      const emptyGuardRaw = serializeImportSyncGuard({ kind: 'none' });
      try {
        storage.setItem(PREVIEW_IMPORT_RECOVERY_KEY, nextArchiveRaw);
        storage.setItem(PREVIEW_IMPORT_SYNC_GUARD_KEY, nextGuardRaw);
      } catch (error) {
        restoreImportMetadata(storage, PREVIEW_IMPORT_RECOVERY_KEY, previousArchiveRaw, emptyArchiveRaw);
        restoreImportMetadata(storage, PREVIEW_IMPORT_SYNC_GUARD_KEY, previousGuardRaw, emptyGuardRaw);
        throw error;
      }
      if (storage.getItem(PREVIEW_IMPORT_RECOVERY_KEY) !== nextArchiveRaw
        || storage.getItem(PREVIEW_IMPORT_SYNC_GUARD_KEY) !== nextGuardRaw
        || storage.getItem(PREVIEW_STORAGE_KEY) !== expectedRaw) {
        restoreImportMetadata(storage, PREVIEW_IMPORT_RECOVERY_KEY, previousArchiveRaw, emptyArchiveRaw);
        restoreImportMetadata(storage, PREVIEW_IMPORT_SYNC_GUARD_KEY, previousGuardRaw, emptyGuardRaw);
        return {
          kind: 'conflict',
          actualRaw: storage.getItem(PREVIEW_STORAGE_KEY)
        };
      }
      try {
        storage.setItem(PREVIEW_STORAGE_KEY, raw);
      } catch (error) {
        restoreImportMetadata(storage, PREVIEW_IMPORT_RECOVERY_KEY, previousArchiveRaw, emptyArchiveRaw);
        restoreImportMetadata(storage, PREVIEW_IMPORT_SYNC_GUARD_KEY, previousGuardRaw, emptyGuardRaw);
        throw error;
      }
      if (storage.getItem(PREVIEW_STORAGE_KEY) !== raw) {
        restoreImportMetadata(storage, PREVIEW_IMPORT_RECOVERY_KEY, previousArchiveRaw, emptyArchiveRaw);
        restoreImportMetadata(storage, PREVIEW_IMPORT_SYNC_GUARD_KEY, previousGuardRaw, emptyGuardRaw);
        return {
          kind: 'conflict',
          actualRaw: storage.getItem(PREVIEW_STORAGE_KEY)
        };
      }
    } else {
      storage.setItem(PREVIEW_STORAGE_KEY, raw);
      if (storage.getItem(PREVIEW_STORAGE_KEY) !== raw) {
        return {
          kind: 'conflict',
          actualRaw: storage.getItem(PREVIEW_STORAGE_KEY)
        };
      }
    }
    return { kind: 'saved', raw };
  } catch (error) {
    if (operation === 'repair') {
      try {
        const actualRaw = storage.getItem(PREVIEW_STORAGE_KEY);
        if (repairRaw !== null && actualRaw === repairRaw) return { kind: 'saved', raw: repairRaw };
        if (actualRaw !== expectedRaw) return { kind: 'conflict', actualRaw };
        return {
          kind: 'error',
          message: 'The workout repair was not written. The original remains the active preview and is preserved in the repair-specific recovery archive. Account sync was not started.',
          diagnostic: diagnosticForWriteFailure(
            storage,
            expectedRaw,
            options.currentDate,
            operation,
            'storage-operation-failed',
            activeSourceCompared ? 'not-detected' : 'not-checked',
            errorMessage(error),
            undefined,
            previewRecoveryErrorName(error)
          )
        };
      } catch {
        return {
          kind: 'error',
          message: 'The repair write outcome could not be verified. Account sync was not started; run Check data before any retry.',
          diagnostic: diagnosticForWriteFailure(
            storage,
            expectedRaw,
            options.currentDate,
            operation,
            'storage-operation-failed',
            activeSourceCompared ? 'not-detected' : 'not-checked',
            errorMessage(error),
            undefined,
            previewRecoveryErrorName(error)
          )
        };
      }
    }
    return {
      kind: 'error',
      message: 'The preview could not be saved on this device. Your changes remain in this tab; retry before leaving.',
      diagnostic: diagnosticForWriteFailure(
        storage,
        expectedRaw,
        options.currentDate,
        operation,
        'storage-operation-failed',
        activeSourceCompared ? 'not-detected' : 'not-checked',
        errorMessage(error),
        undefined,
        previewRecoveryErrorName(error)
      )
    };
  }
}

function previewRecoveryErrorName(error: unknown): PreviewRecoveryErrorName {
  let name: unknown;
  try {
    name = typeof error === 'object' && error !== null && 'name' in error
      ? error.name
      : null;
  } catch {
    name = null;
  }
  switch (name) {
    case 'QuotaExceededError':
    case 'SecurityError':
    case 'InvalidStateError':
    case 'UnknownError':
      return name;
    default:
      return 'UnknownError';
  }
}

function preparationError(failure: PreviewRecoveryFailure): PreviewRecoveryPreparationResult {
  return { kind: 'error', failure };
}

function createPreparationArchiveKey(scopeKey: string, recoveryKey: string): string {
  return `${scopeKey}${recoveryKey.slice(PREVIEW_STORAGE_KEY.length)}`;
}

function writeAndVerifyLocalRecoveryCopy(
  scopedStorage: PreviewStorage,
  recoveryKey: string,
  raw: string
): PreviewRecoveryPreparationResult {
  try {
    scopedStorage.setItem(recoveryKey, raw);
  } catch (error) {
    return preparationError({
      kind: 'backup-write-exception',
      errorName: previewRecoveryErrorName(error)
    });
  }

  let actualRawAfterCopy: string | null;
  let recoveryRaw: string | null;
  try {
    actualRawAfterCopy = scopedStorage.getItem(PREVIEW_STORAGE_KEY);
    recoveryRaw = scopedStorage.getItem(recoveryKey);
  } catch (error) {
    return preparationError({
      kind: 'read-back-exception',
      errorName: previewRecoveryErrorName(error)
    });
  }
  if (actualRawAfterCopy !== raw) return { kind: 'conflict' };
  if (recoveryRaw !== raw) {
    if (recoveryRaw !== null) return { kind: 'conflict' };
    return preparationError({ kind: 'exact-byte-mismatch' });
  }
  return { kind: 'prepared' };
}

function isBackupWriteFailure(
  result: PreviewRecoveryPreparationResult
): result is Extract<PreviewRecoveryPreparationResult, { kind: 'error' }> {
  return result.kind === 'error' && result.failure.kind === 'backup-write-exception';
}

function createPreviewRecoveryPreparation(
  scopedStorage: PreviewStorage,
  scopeKey: string,
  recoveryArchive: PreviewImmutableRecoveryArchive | null,
  recoveryCache: Map<string, string>
): (raw: string) => PreviewRecoveryPreparationResult | Promise<PreviewRecoveryPreparationResult> {
  return raw => {
    const sourceVersion = proposedV4SourceVersionForRaw(raw);
    if (sourceVersion === null || sourceVersion === PREVIEW_SCHEMA_VERSION) {
      return { kind: 'not-needed' };
    }
    const recoveryKey = proposedV4RecoveryKeyForRaw(raw);
    if (!recoveryKey) return { kind: 'not-needed' };

    let activeRaw: string | null;
    let existingLocalRaw: string | null;
    try {
      activeRaw = scopedStorage.getItem(PREVIEW_STORAGE_KEY);
      if (activeRaw !== raw) return { kind: 'conflict' };
      existingLocalRaw = scopedStorage.getItem(recoveryKey);
    } catch (error) {
      return preparationError({
        kind: 'storage-read-exception',
        errorName: previewRecoveryErrorName(error)
      });
    }
    if (existingLocalRaw === raw) return { kind: 'prepared' };
    if (existingLocalRaw !== null) return { kind: 'conflict' };
    if (!recoveryArchive) {
      return writeAndVerifyLocalRecoveryCopy(scopedStorage, recoveryKey, raw);
    }

    const archiveKey = createPreparationArchiveKey(scopeKey, recoveryKey);
    return (async () => {
      let existingArchiveRaw: string | null;
      try {
        existingArchiveRaw = await recoveryArchive.get(archiveKey);
      } catch (error) {
        return preparationError({
          kind: 'storage-read-exception',
          errorName: previewRecoveryErrorName(error)
        });
      }
      if (existingArchiveRaw !== null) {
        if (existingArchiveRaw !== raw) return { kind: 'conflict' };
        try {
          if (scopedStorage.getItem(PREVIEW_STORAGE_KEY) !== raw) return { kind: 'conflict' };
        } catch (error) {
          return preparationError({
            kind: 'read-back-exception',
            errorName: previewRecoveryErrorName(error)
          });
        }
        recoveryCache.set(recoveryKey, raw);
        return { kind: 'prepared' };
      }

      const localResult = writeAndVerifyLocalRecoveryCopy(scopedStorage, recoveryKey, raw);
      if (!isBackupWriteFailure(localResult)) return localResult;

      let writeResult: 'added' | 'exists';
      try {
        writeResult = await recoveryArchive.addIfAbsent(archiveKey, raw);
      } catch (error) {
        return preparationError({
          kind: 'backup-write-exception',
          errorName: previewRecoveryErrorName(error)
        });
      }

      let recoveryRaw: string | null;
      try {
        recoveryRaw = await recoveryArchive.get(archiveKey);
      } catch (error) {
        return preparationError({
          kind: 'read-back-exception',
          errorName: previewRecoveryErrorName(error)
        });
      }
      if (writeResult === 'exists' && recoveryRaw !== raw) return { kind: 'conflict' };
      if (recoveryRaw !== raw) {
        return preparationError({ kind: 'exact-byte-mismatch' });
      }
      try {
        if (scopedStorage.getItem(PREVIEW_STORAGE_KEY) !== raw) return { kind: 'conflict' };
      } catch (error) {
        return preparationError({
          kind: 'read-back-exception',
          errorName: previewRecoveryErrorName(error)
        });
      }
      recoveryCache.set(recoveryKey, raw);
      return { kind: 'prepared' };
    })();
  };
}

export function createPreviewBrowserStorage(
  storage: PreviewStorage,
  identity: PreviewIdentityState,
  recoveryArchive?: PreviewImmutableRecoveryArchive | null
): PreviewStorage {
  const scope = createPreviewStorageScope(storage, identity);
  if (!scope) throw new Error('Preview storage is unavailable without an authenticated identity.');
  const archive = recoveryArchive === undefined
    ? typeof globalThis.indexedDB === 'undefined'
      ? null
      : new IndexedDbPreviewImmutableRecoveryArchive(globalThis.indexedDB)
    : recoveryArchive;
  const recoveryCache = new Map<string, string>();
  let recoveryArchiveReadError: DOMException | null = null;
  const adapter: PreviewStorage = {
    getItem: key => {
      const cachedRaw = recoveryCache.get(key);
      let localRaw: string | null;
      try {
        localRaw = scope.storage.getItem(key);
      } catch (error) {
        if (cachedRaw !== undefined) return cachedRaw;
        if (recoveryArchiveReadError && /^tend2:synthetic-preview:v\d+-recovery$/.test(key)) {
          throw recoveryArchiveReadError;
        }
        throw error;
      }
      if (localRaw !== null) return localRaw;
      if (cachedRaw !== undefined) return cachedRaw;
      if (recoveryArchiveReadError && /^tend2:synthetic-preview:v\d+-recovery$/.test(key)) {
        throw recoveryArchiveReadError;
      }
      return null;
    },
    setItem: (key, value) => scope.storage.setItem(key, value),
    ...(scope.storage.removeItem
      ? { removeItem: (key: string) => scope.storage.removeItem?.(key) }
      : {}),
    prepareImmutableRecoveryCopy: createPreviewRecoveryPreparation(
      scope.storage,
      scope.key,
      archive,
      recoveryCache
    ),
    loadImmutableRecoveryCopies: () => {
      if (!archive) return;
      return archive.getAll(`${scope.key}:v`).then(entries => {
        for (const entry of entries) {
          const suffix = entry.key.slice(scope.key.length);
          if (/^:v\d+-recovery$/.test(suffix)) {
            recoveryCache.set(`${PREVIEW_STORAGE_KEY}${suffix}`, entry.raw);
          }
        }
        recoveryArchiveReadError = null;
      }).catch(error => {
        recoveryArchiveReadError = new DOMException(
          'Immutable recovery archive is unavailable.',
          previewRecoveryErrorName(error)
        );
      });
    }
  };
  return adapter;
}

export function browserPreviewStorage(
  identity: PreviewIdentityState = DEVELOPMENT_PREVIEW_IDENTITY,
  recoveryArchive?: PreviewImmutableRecoveryArchive | null
): PreviewStorage {
  return createPreviewBrowserStorage({
    getItem: key => window.localStorage.getItem(key),
    setItem: (key, value) => window.localStorage.setItem(key, value)
  }, identity, recoveryArchive);
}

export function loadV1RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V1_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV2RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V2_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV3RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V3_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV4RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V4_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV5RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V5_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV6RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V6_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV7RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V7_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV8RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V8_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV9RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V9_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV10RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V10_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV11RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V11_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV12RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V12_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV13RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V13_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV14RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V14_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV15RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V15_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV16RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V16_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV17RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V17_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV18RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V18_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV19RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V19_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV20RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V20_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV21RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V21_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV22RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V22_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV23RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V23_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV24RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V24_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV25RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V25_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV26RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V26_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV27RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V27_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV28RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V28_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV29RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V29_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV30RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V30_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV31RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V31_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV32RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V32_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV33RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V33_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV34RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V34_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV35RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V35_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV36RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V36_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV39RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V39_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV40RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V40_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV41RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V41_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV42RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V42_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV43RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V43_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV44RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V44_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV45RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V45_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV46RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V46_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV47RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V47_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV48RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V48_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV50RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V50_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV54RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V54_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV55RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V55_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV56RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V56_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV57RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V57_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV58RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V58_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV59RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V59_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV60RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V60_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV61RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V61_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV62RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V62_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV63RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V63_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function loadV64RecoveryCopy(storage: PreviewStorage): RecoveryCopyReadResult {
  try {
    return { kind: 'loaded', raw: storage.getItem(PREVIEW_V64_RECOVERY_KEY) };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export function listenForPreviewChanges(
  listener: (newValue: string | null) => void,
  identity: PreviewIdentityState = DEVELOPMENT_PREVIEW_IDENTITY
): () => void {
  const scope = createPreviewStorageScope(browserPreviewStorageBase(), identity);
  if (!scope) return () => undefined;
  const activeKey = scope.key;
  function handleStorageChange(event: StorageEvent) {
    if (event.key === null) {
      listener(null);
      return;
    }
    if (event.key === activeKey) listener(event.newValue);
  }
  window.addEventListener('storage', handleStorageChange);
  return () => window.removeEventListener('storage', handleStorageChange);
}

function browserPreviewStorageBase(): PreviewStorage {
  return {
    getItem: key => window.localStorage.getItem(key),
    setItem: (key, value) => window.localStorage.setItem(key, value),
    removeItem: key => window.localStorage.removeItem(key)
  };
}
