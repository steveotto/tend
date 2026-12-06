import { APP_DISPLAY_VERSION } from '../domain/app-version.ts';
import type { DiagnosticIncident, DiagnosticOperation, DiagnosticStage } from '../domain/diagnostics.ts';
import { PREVIEW_SCHEMA_VERSION } from '../domain/preview-state.ts';
import { PreviewAccountBackupError } from './preview-account-backup.ts';

export function createBackupDiagnosticIncident(
  error: unknown,
  stage: DiagnosticStage,
  operation: DiagnosticOperation,
  codeOverride?: string
): DiagnosticIncident {
  const backupError = error instanceof PreviewAccountBackupError ? error : null;
  const validation = backupError?.diagnostic;
  const code = codeOverride ?? validation?.code ?? `backup.${stage}.failed`;
  return {
    code,
    stage,
    operation,
    occurredAt: new Date().toISOString(),
    appBuild: APP_DISPLAY_VERSION,
    deviceSave: 'not-attempted',
    accountSave: stage === 'backup-capture' ? 'rejected' : 'unknown',
    cause: {
      certainty: codeOverride || validation || (backupError && backupError.kind !== 'request')
        ? 'confirmed'
        : 'unknown',
      code
    },
    sourceSchemaVersion: null,
    applicationSchemaVersion: PREVIEW_SCHEMA_VERSION,
    accountSchemaVersion: null,
    deviceRevision: null,
    accountRevision: null,
    ...(backupError?.safeError
      ? { safeError: backupError.safeError }
      : { safeError: { category: backupError?.kind === 'invalid' ? 'invalid-response' : 'unknown' } }),
    fieldPaths: validation ? [validation.path] : [],
    affectedRecords: validation?.affectedRecords ?? [],
    affectedRecordErrorCount: validation?.affectedRecordErrorCount ?? 0,
    affectedRecordUniqueCount: validation?.affectedRecordUniqueCount ?? 0,
    affectedRecordsTruncated: validation?.affectedRecordsTruncated ?? false,
    recoveryActions: []
  };
}

export function backupFailureMessage(error: unknown, stage: DiagnosticStage): string {
  const category = error instanceof PreviewAccountBackupError ? error.safeError?.category : undefined;
  if (stage === 'data-validation') {
    return 'The backup failed source-data validation and was not loaded.';
  }
  if (category === 'authentication') return 'Authentication could not be verified; backup status is unknown.';
  if (category === 'authorization') return 'Access to this backup operation was denied; its result is unknown.';
  if (category === 'capacity') return 'The backup service reported a capacity limit; the operation was not confirmed.';
  if (category === 'network') return 'The backup service could not be reached; the operation result is unknown.';
  if (category === 'server') return 'The backup service returned an error; the operation result is unknown.';
  if (category === 'invalid-response' || error instanceof PreviewAccountBackupError && error.kind === 'invalid') {
    return 'The backup response failed validation and was not used.';
  }
  if (stage === 'cloud-upload') {
    return 'The account save result is unknown; check the current account copy before retrying.';
  }
  if (stage === 'cloud-download') {
    return 'The account copy could not be read; no device data was changed.';
  }
  if (stage === 'apply-downloaded-data') {
    return 'The downloaded account copy was not applied to this device.';
  }
  return `Backup ${stage === 'backup-history' ? 'history access' : 'processing'} failed; the cause is unknown.`;
}
