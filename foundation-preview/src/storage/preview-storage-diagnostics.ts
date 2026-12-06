import type { DiagnosticIncident, DiagnosticSafeError } from '../domain/diagnostics.ts';
import type { PreviewStorageDiagnostic } from './preview-storage.ts';

function safeStorageError(diagnostic: PreviewStorageDiagnostic): DiagnosticSafeError | undefined {
  if (diagnostic.safeError) return diagnostic.safeError;
  const failure = diagnostic.recoveryFailure;
  if (!failure || !('errorName' in failure)) return undefined;
  switch (failure.errorName) {
    case 'QuotaExceededError':
      return { category: 'quota' };
    case 'SecurityError':
      return { category: 'storage-denied' };
    case 'InvalidStateError':
    case 'UnknownError':
      return { category: 'unknown' };
  }
}

export function diagnosticForPreviewStorageFailure(
  diagnostic: PreviewStorageDiagnostic
): DiagnosticIncident {
  const fieldPaths = [...new Set([
    diagnostic.failurePath,
    diagnostic.sourceValidationPath
  ].filter((path): path is string => path !== undefined))];
  const recoveryActions = diagnostic.recoveryKeyLookup === 'exact-copy-present'
    ? [{
        code: 'review-existing-recovery-copy',
        prerequisite: 'Verify the exact recovery copy before any separate recovery decision.'
      }]
    : [];
  const safeError = safeStorageError(diagnostic);
  return {
    code: diagnostic.code,
    stage: diagnostic.stage,
    operation: diagnostic.operation === 'repair' ? 'retry-save' : 'save',
    occurredAt: diagnostic.occurredAt,
    appBuild: diagnostic.appBuild,
    deviceSave: 'rejected',
    accountSave: 'not-attempted',
    cause: {
      certainty: diagnostic.rejectedRule === 'storage-operation-failed' ? 'unknown' : 'confirmed',
      code: diagnostic.sourceValidationCode ?? diagnostic.rejectedRule
    },
    sourceSchemaVersion: diagnostic.sourceSchemaVersion,
    applicationSchemaVersion: diagnostic.applicationSchemaVersion,
    accountSchemaVersion: null,
    deviceRevision: null,
    accountRevision: null,
    ...(safeError ? { safeError } : {}),
    fieldPaths,
    affectedRecords: diagnostic.affectedRecords,
    affectedRecordErrorCount: diagnostic.affectedRecordErrorCount,
    affectedRecordUniqueCount: diagnostic.affectedRecordUniqueCount,
    affectedRecordsTruncated: diagnostic.affectedRecordsTruncated,
    recoveryActions
  };
}
