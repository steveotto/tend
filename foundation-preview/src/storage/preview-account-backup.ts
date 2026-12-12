import {
  createPreviewEnvelope,
  parsePreviewBackup,
  PREVIEW_SCHEMA_VERSION
} from '../domain/preview-state.ts';
import type {
  PreviewData,
  PreviewEnvelope,
  PreviewValidationDiagnostic
} from '../domain/preview-state.ts';
import type { DiagnosticSafeError } from '../domain/diagnostics.ts';
import { extractDiagnosticRecords } from '../domain/diagnostics.ts';

export type PreviewAccountBackupRecord = {
  document: unknown;
  schemaVersion: number;
  revision: number;
  updatedAt: string | null;
  canonicalStructure?: {
    people: number;
    prayers: number;
    prayerLogs: number;
    prayersWithNullPersonId: number;
    embeddedPreview?: {
      present: boolean;
      schemaVersion: number | null;
      people: number;
      personDetails: number;
      personPhotos: number;
      personNotes: number;
      personSparks: number;
      prayerRequests: number;
      prayerLogs: number;
      savedRhythms: number;
      datedRhythmCompletions: number;
      activeRhythmCompletions: number;
      rhythmCompletionOverrides: number;
      rhythmHistoryIds: number;
      strengthWorkouts: number;
      weightWeighIns: number;
      cardioRuns: number;
      flexibilitySessions: number;
      categoryPreferenceKeys: number;
      foundationPreferenceKeys: number;
    };
  };
};

export type PreviewAccountRecoveryArchive = {
  document: unknown;
  schemaVersion: number;
  revision: number;
  updatedAt: string;
  preservedAt: string;
};

export type AutomaticAccountBackupSettings = {
  timeZone: string;
  timeZoneUpdatedAt: string;
  timeZoneSource: 'first-browser' | 'user-selected';
};

export type AutomaticAccountBackupStatus = {
  state: 'waiting' | 'ready' | 'unavailable' | 'error';
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastBoundaryAt: string | null;
  lastErrorCode: string | null;
  latestAccountRevision: number | null;
  latestSourceRevision: number | null;
  latestCaptureGapErrorCode: string | null;
  hasUnresolvedCaptureGap: boolean;
};

export type AutomaticAccountBackupLabel = {
  id: string;
  kind: 'daily' | 'block' | 'pre-restore';
  localDate: string;
  blockId: string | null;
  timeZone: string;
  boundaryAt: string;
  sourceRevision: number | null;
  sourceSchemaVersion: number | null;
  archiveFormatVersion: number | null;
  status: 'ready' | 'unavailable';
  unavailableReason: string | null;
  protected: boolean;
  restoreRequestId?: string | null;
  restoreSourceLabelId?: string | null;
  restoreSourceRevision?: number | null;
  restoredRevision?: number | null;
};

export type AutomaticAccountBackupList = {
  settings: AutomaticAccountBackupSettings | null;
  status: AutomaticAccountBackupStatus;
  labels: AutomaticAccountBackupLabel[];
};

export type AutomaticAccountBackupPreview = AutomaticAccountBackupLabel & {
  sourceState: unknown;
  sourcePayloadHash: string;
};

export type AutomaticAccountBackupRestoreResult = {
  requestId: string;
  sourceRevision: number;
  sourcePayloadHash: string;
  restoredRevision: number;
  safetyLabelId: string;
};

export type AutomaticAccountBackupApi = {
  initialize: (timeZone: string) => Promise<AutomaticAccountBackupSettings>;
  setTimeZone: (timeZone: string) => Promise<AutomaticAccountBackupSettings>;
  list: () => Promise<AutomaticAccountBackupList>;
  preview: (labelId: string) => Promise<AutomaticAccountBackupPreview>;
  restore: (
    labelId: string,
    expectedRevision: number,
    expectedSourceRevision: number,
    expectedPayloadHash: string,
    requestId: string
  ) => Promise<AutomaticAccountBackupRestoreResult>;
  restoreUpgraded?: (
    labelId: string,
    expectedRevision: number,
    expectedSourceRevision: number,
    expectedPayloadHash: string,
    requestId: string,
    upgradedState: Record<string, unknown>
  ) => Promise<AutomaticAccountBackupRestoreResult>;
};

export type PreviewAccountBackupApi = {
  read: () => Promise<PreviewAccountBackupRecord | null>;
  save: (document: PreviewEnvelope, expectedRevision: number) => Promise<number>;
  preserveRecovery?: (expectedRevision: number) => Promise<number>;
  readRecovery?: (sourceRevision: number) => Promise<PreviewAccountRecoveryArchive | null>;
  listRecoveries?: () => Promise<PreviewAccountRecoveryArchive[]>;
  automaticBackups?: AutomaticAccountBackupApi;
};

type SupabaseResult = {
  data: unknown;
  error: unknown;
};

export type PreviewAccountBackupSupabaseClient = {
  from: (table: 'tend_preview_backups') => {
    select: (columns: 'document,revision,schema_version,updated_at') => {
      maybeSingle: () => PromiseLike<SupabaseResult>;
    };
  };
  rpc: {
    (
      functionName: 'tend_save_preview_backup',
      parameters: {
        p_document: PreviewEnvelope;
        p_expected_revision: number;
        p_schema_version: number;
      }
    ): PromiseLike<SupabaseResult>;
    (
      functionName: 'tend_preserve_preview_backup',
      parameters: { p_expected_revision: number }
    ): PromiseLike<SupabaseResult>;
    (
      functionName: 'tend_read_preview_backup_recovery',
      parameters: { p_source_revision: number }
    ): PromiseLike<SupabaseResult>;
    (
      functionName: 'tend_list_preview_backup_recoveries',
      parameters: Record<string, never>
    ): PromiseLike<SupabaseResult>;
  };
};

export type AutomaticAccountBackupSupabaseClient = {
  rpc: {
    (
      functionName: 'tend_initialize_account_backups',
      parameters: { p_initial_time_zone: string }
    ): PromiseLike<SupabaseResult>;
    (
      functionName: 'tend_set_backup_time_zone',
      parameters: { p_time_zone: string }
    ): PromiseLike<SupabaseResult>;
    (
      functionName: 'tend_list_account_backups',
      parameters: Record<string, never>
    ): PromiseLike<SupabaseResult>;
    (
      functionName: 'tend_preview_account_backup',
      parameters: { p_label_id: string }
    ): PromiseLike<SupabaseResult>;
    (
      functionName: 'tend_restore_account_backup',
      parameters: {
        p_label_id: string;
        p_expected_revision: number;
        p_expected_source_revision: number;
        p_expected_payload_hash: string;
        p_request_id: string;
      }
    ): PromiseLike<SupabaseResult>;
    (
      functionName: 'tend_restore_account_backup_upgrade',
      parameters: {
        p_label_id: string;
        p_expected_revision: number;
        p_expected_source_revision: number;
        p_expected_payload_hash: string;
        p_request_id: string;
        p_upgraded_state: Record<string, unknown>;
      }
    ): PromiseLike<SupabaseResult>;
  };
};

export class PreviewAccountBackupError extends Error {
  constructor(
    readonly kind: 'stale' | 'request' | 'invalid' | 'unsupported' | 'recovery-conflict',
    message: string,
    readonly diagnostic?: PreviewValidationDiagnostic,
    readonly safeError?: DiagnosticSafeError
  ) {
    super(message);
    this.name = 'PreviewAccountBackupError';
  }
}

export type ValidatedPreviewAccountBackup = {
  data: PreviewData;
  envelope: PreviewEnvelope;
  sourceSchemaVersion: number;
};

export function createPreviewAccountBackupApi(
  client: PreviewAccountBackupSupabaseClient
): PreviewAccountBackupApi {
  let inFlightRead: Promise<PreviewAccountBackupRecord | null> | null = null;
  async function readFromClient(): Promise<PreviewAccountBackupRecord | null> {
    const { data, error } = await client
      .from('tend_preview_backups')
      .select('document,revision,schema_version,updated_at')
      .maybeSingle();
    if (error !== null) {
      throw new PreviewAccountBackupError(
        'request',
        'The account backup could not be read. Its current status is unknown.',
        undefined,
        safeServiceError(error)
      );
    }
    if (data === null) return null;
    if (!isRecord(data)
      || !Number.isSafeInteger(data.revision)
      || (data.revision as number) < 1
      || !Number.isSafeInteger(data.schema_version)
      || (data.schema_version as number) < 1
      || (data.updated_at !== null && typeof data.updated_at !== 'string')) {
      throw new PreviewAccountBackupError(
        'invalid',
        'The account backup record is incomplete or invalid. No data was changed.'
      );
    }
    return {
      document: data.document,
      revision: data.revision as number,
      schemaVersion: data.schema_version as number,
      updatedAt: data.updated_at as string | null
    };
  }

  function assertRevision(revision: number, label: string) {
    if (!Number.isSafeInteger(revision) || revision < 1) {
      throw new PreviewAccountBackupError(
        'invalid',
        `The ${label} revision is invalid. No account data was changed.`
      );
    }
  }

  function throwRecoveryRpcError(error: unknown, action: 'preserve' | 'read'): never {
    const code = errorCode(error);
    const message = isRecord(error) && typeof error.message === 'string'
      ? error.message
      : '';
    if (code === 'P0001' && message === 'Stale Preview backup revision') {
      throw new PreviewAccountBackupError(
        'stale',
        'The account backup changed before its recovery copy was preserved. No replacement was attempted; review the latest copy.'
      );
    }
    if (code === 'P0001' && message === 'Preview recovery archive conflict') {
      throw new PreviewAccountBackupError(
        'recovery-conflict',
        'A different recovery copy already exists for this account revision. It was left unchanged; no account data was replaced.'
      );
    }
    throw new PreviewAccountBackupError(
      'request',
      action === 'preserve'
        ? 'The previous account copy could not be preserved. No account replacement was attempted.'
        : 'The preserved account copy could not be read. No account replacement was attempted.',
      undefined,
      safeServiceError(error)
    );
  }

  function parseRecoveryArchive(value: unknown): PreviewAccountRecoveryArchive {
    if (!isRecord(value)
      || !Number.isSafeInteger(value.revision)
      || (value.revision as number) < 1
      || !Number.isSafeInteger(value.schemaVersion)
      || (value.schemaVersion as number) < 1
      || typeof value.updatedAt !== 'string'
      || typeof value.preservedAt !== 'string'
      || !('document' in value)) {
      throw new PreviewAccountBackupError(
        'invalid',
        'The preserved account copy is incomplete or invalid. No account data was replaced.'
      );
    }
    return {
      document: value.document,
      schemaVersion: value.schemaVersion as number,
      revision: value.revision as number,
      updatedAt: value.updatedAt,
      preservedAt: value.preservedAt
    };
  }

  return {
    read() {
      if (inFlightRead) return inFlightRead;
      const request = readFromClient();
      inFlightRead = request;
      const release = () => {
        if (inFlightRead === request) inFlightRead = null;
      };
      void request.then(release, release);
      return request;
    },
    async save(document, expectedRevision) {
      if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
        throw new PreviewAccountBackupError(
          'invalid',
          'The account backup revision is invalid. No data was changed.'
        );
      }
      const { data, error } = await client.rpc('tend_save_preview_backup', {
        p_document: document,
        p_expected_revision: expectedRevision,
        p_schema_version: PREVIEW_SCHEMA_VERSION
      });
      if (error !== null) {
        if (errorCode(error) === '40001'
          || (errorCode(error) === 'P0001'
            && isRecord(error)
            && error.message === 'Stale Preview backup revision')) {
          throw new PreviewAccountBackupError(
            'stale',
            'The account backup changed after you reviewed it. No data was replaced; review the latest copy and try again.'
          );
        }
        throw new PreviewAccountBackupError(
          'request',
          'The account backup could not be saved. Its current status is unknown.',
          undefined,
          safeServiceError(error)
        );
      }
      const revision = typeof data === 'number' ? data : Number(data);
      if (!Number.isSafeInteger(revision) || revision < 1) {
        throw new PreviewAccountBackupError(
          'invalid',
          'The backup service returned an invalid revision. Check the account backup before continuing.'
        );
      }
      return revision;
    },
    async preserveRecovery(expectedRevision) {
      assertRevision(expectedRevision, 'account backup');
      const { data, error } = await client.rpc('tend_preserve_preview_backup', {
        p_expected_revision: expectedRevision
      });
      if (error !== null) throwRecoveryRpcError(error, 'preserve');
      const revision = typeof data === 'number' ? data : Number(data);
      if (!Number.isSafeInteger(revision) || revision !== expectedRevision) {
        throw new PreviewAccountBackupError(
          'invalid',
          'The recovery service returned an unexpected revision. No account replacement was attempted.'
        );
      }
      return revision;
    },
    async readRecovery(sourceRevision) {
      assertRevision(sourceRevision, 'recovery archive');
      const { data, error } = await client.rpc('tend_read_preview_backup_recovery', {
        p_source_revision: sourceRevision
      });
      if (error !== null) throwRecoveryRpcError(error, 'read');
      return data === null ? null : parseRecoveryArchive(data);
    },
    async listRecoveries() {
      const { data, error } = await client.rpc('tend_list_preview_backup_recoveries', {});
      if (error !== null) throwRecoveryRpcError(error, 'read');
      if (!Array.isArray(data)) {
        throw new PreviewAccountBackupError(
          'invalid',
          'The account recovery archive list is incomplete or invalid.'
        );
      }
      return data.map(parseRecoveryArchive);
    }
  };
}

type AutomaticBackupRestoreCall =
  | {
    kind: 'ordinary';
    parameters: {
      p_label_id: string;
      p_expected_revision: number;
      p_expected_source_revision: number;
      p_expected_payload_hash: string;
      p_request_id: string;
    };
  }
  | {
    kind: 'upgrade';
    parameters: {
      p_label_id: string;
      p_expected_revision: number;
      p_expected_source_revision: number;
      p_expected_payload_hash: string;
      p_request_id: string;
      p_upgraded_state: Record<string, unknown>;
    };
  };

export function createAutomaticAccountBackupApi(
  client: AutomaticAccountBackupSupabaseClient
): AutomaticAccountBackupApi {
  async function restore(
    call: AutomaticBackupRestoreCall,
    expected: {
      requestId: string;
      sourceRevision: number;
      sourcePayloadHash: string;
      currentRevision: number;
      upgrade: boolean;
    }
  ): Promise<AutomaticAccountBackupRestoreResult> {
    let response: SupabaseResult;
    try {
      if (call.kind === 'upgrade') {
        response = await client.rpc('tend_restore_account_backup_upgrade', call.parameters);
      } else {
        response = await client.rpc('tend_restore_account_backup', call.parameters);
      }
    } catch (error) {
      throw new PreviewAccountBackupError(
        'request',
        'The restore request could not be confirmed. Its outcome is unknown; refresh backup history before trying again.',
        undefined,
        safeServiceError(error)
      );
    }
    if (response.error !== null) {
      const code = errorCode(response.error);
      const serverMessage = isRecord(response.error) && typeof response.error.message === 'string'
        ? response.error.message
        : '';
      if (serverMessage.startsWith('TEND_COMPATIBILITY:')) {
        throw new PreviewAccountBackupError(
          'unsupported',
          'This backup or account format is not supported by this restore path. Update Tend and reload before retrying. No restore was applied.'
        );
      }
      if (code === '40001' || serverMessage === 'Stale account revision') {
        throw new PreviewAccountBackupError(
          'stale',
          'The account changed after review. No restore was applied; refresh history and resolve sync before trying again.',
          undefined,
          { category: 'conflict', backendCode: code ?? '40001' }
        );
      }
      if (code === 'P0002') {
        throw new PreviewAccountBackupError(
          'request',
          'The selected checkpoint is no longer available or ready. Refresh backup history and preview it again.',
          undefined,
          safeServiceError(response.error)
        );
      }
      if (code === '54000' || code === '53100') {
        throw new PreviewAccountBackupError(
          'request',
          'The protected safety copy or restore could not fit within the existing backup capacity. No account data was changed.',
          undefined,
          safeServiceError(response.error)
        );
      }
      if (code === '0A000' || code === '22000' || code === '22023') {
        throw new PreviewAccountBackupError(
          'invalid',
          'The selected checkpoint failed format, schema, or integrity validation. No account data was changed.',
          undefined,
          safeServiceError(response.error)
        );
      }
      throw new PreviewAccountBackupError(
        'request',
        code === '42501'
          ? 'Restore access was denied. No account data was changed.'
          : 'The restore request failed. Its outcome could not be confirmed; refresh backup history before trying again.',
        undefined,
        safeServiceError(response.error)
      );
    }
    const result = response.data;
    if (!isRecord(result)
      || result.requestId !== expected.requestId
      || !Number.isSafeInteger(result.sourceRevision)
      || result.sourceRevision !== expected.sourceRevision
      || result.sourcePayloadHash !== expected.sourcePayloadHash
      || !Number.isSafeInteger(result.restoredRevision)
      || (result.restoredRevision as number) <= expected.currentRevision
      || !isUuid(result.safetyLabelId)
      || (expected.upgrade && result.upgradeApplied !== true)) {
      throw new PreviewAccountBackupError(
        'invalid',
        'The restore service returned an incomplete result. Check backup history before retrying.'
      );
    }
    return {
      requestId: expected.requestId,
      sourceRevision: result.sourceRevision as number,
      sourcePayloadHash: result.sourcePayloadHash as string,
      restoredRevision: result.restoredRevision as number,
      safetyLabelId: result.safetyLabelId
    };
  }

  const api: AutomaticAccountBackupApi = {
    initialize: async timeZone => parseAutomaticBackupSettings(
      await automaticBackupRpc(
        'initialize',
        () => client.rpc('tend_initialize_account_backups', { p_initial_time_zone: timeZone })
      )
    ),
    setTimeZone: async timeZone => parseAutomaticBackupSettings(
      await automaticBackupRpc(
        'change the time zone',
        () => client.rpc('tend_set_backup_time_zone', { p_time_zone: timeZone })
      )
    ),
    list: async () => parseAutomaticAccountBackupList(
      await automaticBackupRpc(
        'read backup history',
        () => client.rpc('tend_list_account_backups', {})
      )
    ),
    preview: async labelId => {
      if (!isUuid(labelId)) {
        throw new PreviewAccountBackupError('invalid', 'The selected backup identifier is invalid.');
      }
      return parseAutomaticAccountBackupPreview(await automaticBackupRpc(
        'preview this backup',
        () => client.rpc('tend_preview_account_backup', { p_label_id: labelId })
      ));
    },
    restore: async (labelId, expectedRevision, expectedSourceRevision, expectedPayloadHash, requestId) => {
      if (!isUuid(labelId) || !isUuid(requestId)
        || !Number.isSafeInteger(expectedRevision) || expectedRevision < 1
        || !Number.isSafeInteger(expectedSourceRevision) || expectedSourceRevision < 1
        || !isSha256Hex(expectedPayloadHash)) {
        throw new PreviewAccountBackupError(
          'invalid',
          'The selected backup restore request is invalid. No account data was changed.'
        );
      }
      return restore({
        kind: 'ordinary',
        parameters: {
          p_label_id: labelId,
          p_expected_revision: expectedRevision,
          p_expected_source_revision: expectedSourceRevision,
          p_expected_payload_hash: expectedPayloadHash,
          p_request_id: requestId
        }
      }, {
        requestId,
        sourceRevision: expectedSourceRevision,
        sourcePayloadHash: expectedPayloadHash,
        currentRevision: expectedRevision,
        upgrade: false
      });
    },
    restoreUpgraded: async (
      labelId,
      expectedRevision,
      expectedSourceRevision,
      expectedPayloadHash,
      requestId,
      upgradedState
    ) => {
      const envelope = isRecord(upgradedState)
        ? upgradedState.tend2AuthenticatedEnvelope
        : null;
      if (!isUuid(labelId) || !isUuid(requestId)
        || !Number.isSafeInteger(expectedRevision) || expectedRevision < 1
        || !Number.isSafeInteger(expectedSourceRevision) || expectedSourceRevision < 1
        || !isSha256Hex(expectedPayloadHash)
        || !isRecord(upgradedState)
        || !isRecord(envelope)
        || envelope.format !== 'tend.synthetic-preview'
        || envelope.schemaVersion !== PREVIEW_SCHEMA_VERSION
        || !isRecord(envelope.data)
        || Object.keys(envelope).length !== 3) {
        throw new PreviewAccountBackupError(
          'invalid',
          'The upgraded backup restore request is invalid. No account data was changed.'
        );
      }
      return restore({
        kind: 'upgrade',
        parameters: {
          p_label_id: labelId,
          p_expected_revision: expectedRevision,
          p_expected_source_revision: expectedSourceRevision,
          p_expected_payload_hash: expectedPayloadHash,
          p_request_id: requestId,
          p_upgraded_state: upgradedState
        }
      }, {
        requestId,
        sourceRevision: expectedSourceRevision,
        sourcePayloadHash: expectedPayloadHash,
        currentRevision: expectedRevision,
        upgrade: true
      });
    }
  };
  return api;
}

export function validatePreviewAccountBackup(
  record: PreviewAccountBackupRecord,
  currentDate: string
): ValidatedPreviewAccountBackup {
  const documentSchemaVersion = isRecord(record.document)
    ? record.document.schemaVersion
    : null;
  if (documentSchemaVersion !== record.schemaVersion) {
    const diagnostic = {
      code: 'preview.account-backup.schema-mismatch',
      path: 'schemaVersion'
    };
    throw new PreviewAccountBackupError(
      'invalid',
      `The account backup schema does not match its stored version. Diagnostic: ${formatDiagnostic(diagnostic)}. No local data was changed.`,
      diagnostic
    );
  }
  const parsed = parsePreviewBackup(JSON.stringify(record.document), currentDate);
  if (!parsed.valid) {
    const baseDiagnostic = parsed.diagnostic ?? {
      code: 'preview.validation.failed',
      path: 'document'
    };
    const extracted = extractDiagnosticRecords(record.document, baseDiagnostic);
    const diagnostic = {
      ...baseDiagnostic,
      affectedRecords: extracted.records,
      affectedRecordErrorCount: extracted.errorCount,
      affectedRecordUniqueCount: extracted.uniqueRecordCount,
      affectedRecordsTruncated: extracted.truncated
    };
    throw new PreviewAccountBackupError(
      'invalid',
      `${parsed.kind === 'unsupported'
        ? 'The account backup schema is not supported.'
        : 'The account backup could not be validated.'} Diagnostic: ${formatDiagnostic(diagnostic)}. No local data was changed.`,
      diagnostic
    );
  }
  return {
    data: parsed.envelope.data,
    envelope: parsed.envelope,
    sourceSchemaVersion: parsed.sourceSchemaVersion
  };
}

export function createValidatedPreviewAccountDocument(
  data: PreviewData,
  currentDate: string
): PreviewEnvelope {
  const envelope = createPreviewEnvelope(data);
  const parsed = parsePreviewBackup(JSON.stringify(envelope), currentDate);
  if (!parsed.valid || parsed.sourceSchemaVersion !== PREVIEW_SCHEMA_VERSION) {
    const baseDiagnostic = !parsed.valid
      ? parsed.diagnostic ?? { code: 'preview.validation.failed', path: 'document' }
      : { code: 'preview.backup.schema-mismatch', path: 'schemaVersion' };
    const extracted = extractDiagnosticRecords(envelope, baseDiagnostic);
    const diagnostic = {
      ...baseDiagnostic,
      affectedRecords: extracted.records,
      affectedRecordErrorCount: extracted.errorCount,
      affectedRecordUniqueCount: extracted.uniqueRecordCount,
      affectedRecordsTruncated: extracted.truncated
    };
    throw new PreviewAccountBackupError(
      'invalid',
      `This browser’s preview data could not be validated for backup. Diagnostic: ${formatDiagnostic(diagnostic)}. No account data was changed.`,
      diagnostic
    );
  }
  return parsed.envelope;
}

export function previewEnvelopesEqual(left: PreviewEnvelope, right: PreviewEnvelope): boolean {
  return stableJson(left) === stableJson(right);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (isRecord(value)) {
    return `{${Object.keys(value).sort()
      .map(key => `${JSON.stringify(key)}:${stableJson(value[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

function errorCode(value: unknown): string | null {
  return isRecord(value) && typeof value.code === 'string' ? value.code : null;
}

function safeServiceError(value: unknown): DiagnosticSafeError {
  const statusValue = isRecord(value)
    ? typeof value.status === 'number' ? value.status : value.statusCode
    : undefined;
  const httpStatus = typeof statusValue === 'number'
    && Number.isInteger(statusValue)
    && statusValue >= 100
    && statusValue <= 599
    ? statusValue
    : undefined;
  const code = errorCode(value);
  const category: DiagnosticSafeError['category'] = code === 'PGRST301' || httpStatus === 401
    ? 'authentication'
    : code === '42501' || httpStatus === 403
      ? 'authorization'
      : httpStatus === 429
        ? 'capacity'
        : statusValue === 0
          ? 'network'
        : code === '40001'
          ? 'conflict'
          : code === 'PGRST202'
            ? 'invalid-response'
            : httpStatus !== undefined && httpStatus >= 500
            ? 'server'
            : 'unknown';
  const backendCode = ['42501', 'PGRST202', 'PGRST301', '40001', 'P0001', '23505'].includes(code ?? '')
    ? code ?? undefined
    : undefined;
  const capacityFailure = code === '54000' || code === '53100';
  const resolvedBackendCode = backendCode ?? (capacityFailure ? code : undefined);
  return {
    category: capacityFailure ? 'capacity' : category,
    ...(httpStatus === undefined ? {} : { httpStatus }),
    ...(resolvedBackendCode ? { backendCode: resolvedBackendCode } : {})
  };
}

function formatDiagnostic(diagnostic: PreviewValidationDiagnostic): string {
  const counts = diagnostic.strengthCompletionLinks;
  if (!counts) return `${diagnostic.code} at ${diagnostic.path}`;
  return `${diagnostic.code} at ${diagnostic.path}; workout relationships: ${counts.workouts} total, `
    + `${counts.linked} linked, ${counts.unlinked} unlinked, ${counts.invalid} invalid `
    + `(incomplete ${counts.incompleteLink}, missing Rhythm ${counts.missingRhythm}, `
    + `non-Health Rhythm ${counts.nonHealthRhythm}, missing completion ${counts.missingCompletion}, `
    + `Rhythm mismatch ${counts.rhythmMismatch}, date mismatch ${counts.dateMismatch}, `
    + `repeated completion ${counts.repeatedCompletion}, archived Rhythm ${counts.archivedRhythm})`;
}

async function automaticBackupRpc(
  action: string,
  request: () => PromiseLike<SupabaseResult>
): Promise<unknown> {
  const { data, error } = await request();
  if (error !== null) {
    const code = errorCode(error);
    const serverMessage = isRecord(error) && typeof error.message === 'string'
      ? error.message
      : '';
    if (serverMessage.startsWith('TEND_COMPATIBILITY:')) {
      throw new PreviewAccountBackupError(
        'unsupported',
        `Could not ${action}: this backup schema is not supported by the current service. Update Tend before continuing; no account data was changed.`,
        undefined,
        safeServiceError(error)
      );
    }
    const message = code === '42501'
      ? `Could not ${action}: the backup service denied authorization (42501).`
      : code === 'PGRST202'
        ? `Could not ${action}: the backup API response was not recognized (PGRST202).`
        : code === 'PGRST301'
          ? `Could not ${action}: authentication could not be verified (PGRST301).`
          : `Could not ${action}: the cause is unknown.`;
    throw new PreviewAccountBackupError(
      'request',
      message,
      undefined,
      safeServiceError(error)
    );
  }
  return data;
}

function parseAutomaticAccountBackupList(value: unknown): AutomaticAccountBackupList {
  if (!isRecord(value) || !Array.isArray(value.labels)) {
    throw new PreviewAccountBackupError(
      'invalid',
      'The automatic backup history response is incomplete.',
      { code: 'backup.history.response.invalid', path: 'labels' }
    );
  }
  const settings = value.settings === null ? null : parseAutomaticBackupSettings(value.settings);
  const status = parseAutomaticBackupStatus(value.status);
  return {
    settings,
    status,
    labels: value.labels.map((label, index) => parseAutomaticBackupLabel(label, `labels[${index}]`))
  };
}

function parseAutomaticBackupSettings(value: unknown): AutomaticAccountBackupSettings {
  if (!isRecord(value)
    || typeof value.timeZone !== 'string'
    || !value.timeZone
    || typeof value.timeZoneUpdatedAt !== 'string'
    || (value.timeZoneSource !== 'first-browser' && value.timeZoneSource !== 'user-selected')) {
    throw new PreviewAccountBackupError(
      'invalid',
      'The automatic backup time-zone settings are invalid.',
      { code: 'backup.history.time-zone.invalid', path: 'settings.timeZone' }
    );
  }
  return {
    timeZone: value.timeZone,
    timeZoneUpdatedAt: value.timeZoneUpdatedAt,
    timeZoneSource: value.timeZoneSource
  };
}

function parseAutomaticBackupStatus(value: unknown): AutomaticAccountBackupStatus {
  if (!isRecord(value)
    || (value.state !== 'waiting'
      && value.state !== 'ready'
      && value.state !== 'unavailable'
      && value.state !== 'error')
    || !nullableString(value.lastAttemptAt)
    || !nullableString(value.lastSuccessAt)
    || !nullableString(value.lastBoundaryAt)
    || !nullableString(value.lastErrorCode)
    || !nullableNumber(value.latestAccountRevision)
    || !nullableNumber(value.latestSourceRevision)
    || !nullableString(value.latestCaptureGapErrorCode)
    || typeof value.hasUnresolvedCaptureGap !== 'boolean') {
    throw new PreviewAccountBackupError(
      'invalid',
      'The automatic backup status is invalid.',
      { code: 'backup.history.status.invalid', path: 'status' }
    );
  }
  return {
    state: value.state,
    lastAttemptAt: value.lastAttemptAt,
    lastSuccessAt: value.lastSuccessAt,
    lastBoundaryAt: value.lastBoundaryAt,
    lastErrorCode: value.lastErrorCode,
    latestAccountRevision: value.latestAccountRevision,
    latestSourceRevision: value.latestSourceRevision,
    latestCaptureGapErrorCode: value.latestCaptureGapErrorCode,
    hasUnresolvedCaptureGap: value.hasUnresolvedCaptureGap
  };
}

function parseAutomaticBackupLabel(
  value: unknown,
  path = 'label'
): AutomaticAccountBackupLabel {
  if (!isRecord(value)
    || !isUuid(value.id)
    || (value.kind !== 'daily' && value.kind !== 'block' && value.kind !== 'pre-restore')
    || typeof value.localDate !== 'string'
    || !/^\d{4}-\d{2}-\d{2}$/.test(value.localDate)
    || !nullableString(value.blockId)
    || typeof value.timeZone !== 'string'
    || !value.timeZone
    || typeof value.boundaryAt !== 'string'
    || !nullableNumber(value.sourceRevision)
    || !nullableNumber(value.sourceSchemaVersion)
    || !nullableNumber(value.archiveFormatVersion)
    || (value.status !== 'ready' && value.status !== 'unavailable')
    || !nullableString(value.unavailableReason)
    || typeof value.protected !== 'boolean'
    || !(value.restoreRequestId === undefined
      || value.restoreRequestId === null
      || isUuid(value.restoreRequestId))
    || !(value.restoreSourceLabelId === undefined
      || value.restoreSourceLabelId === null
      || isUuid(value.restoreSourceLabelId))
    || !(value.restoreSourceRevision === undefined || nullableNumber(value.restoreSourceRevision))
    || !(value.restoredRevision === undefined || nullableNumber(value.restoredRevision))) {
    throw new PreviewAccountBackupError(
      'invalid',
      'An automatic backup history entry is invalid.',
      { code: 'backup.history.label.invalid', path: automaticBackupLabelInvalidPath(value, path) }
    );
  }
  if (value.status === 'ready'
    && (value.sourceRevision === null
      || value.sourceSchemaVersion === null
      || value.archiveFormatVersion === null
      || value.unavailableReason !== null)) {
    throw new PreviewAccountBackupError(
      'invalid',
      'A ready automatic backup entry is incomplete.',
      { code: 'backup.history.label.incomplete', path }
    );
  }
  const hasRestoreMetadata = value.restoreRequestId != null
    || value.restoreSourceLabelId != null
    || value.restoreSourceRevision != null
    || value.restoredRevision != null;
  if (hasRestoreMetadata
    && (value.kind !== 'pre-restore'
      || !(
        (value.status === 'ready' && value.protected)
        || (
          value.status === 'unavailable'
          && !value.protected
          && value.unavailableReason === 'retention-rotation'
        )
      )
      || !isUuid(value.restoreRequestId)
      || !isUuid(value.restoreSourceLabelId)
      || !nullableNumber(value.restoreSourceRevision)
      || !nullableNumber(value.restoredRevision))) {
    throw new PreviewAccountBackupError(
      'invalid',
      'A pre-restore safety copy has incomplete restore metadata.',
      { code: 'backup.history.restore-metadata.invalid', path }
    );
  }
  return {
    id: value.id,
    kind: value.kind,
    localDate: value.localDate,
    blockId: value.blockId,
    timeZone: value.timeZone,
    boundaryAt: value.boundaryAt,
    sourceRevision: value.sourceRevision,
    sourceSchemaVersion: value.sourceSchemaVersion,
    archiveFormatVersion: value.archiveFormatVersion,
    status: value.status,
    unavailableReason: value.unavailableReason,
    protected: value.protected,
    restoreRequestId: value.restoreRequestId ?? null,
    restoreSourceLabelId: value.restoreSourceLabelId ?? null,
    restoreSourceRevision: value.restoreSourceRevision ?? null,
    restoredRevision: value.restoredRevision ?? null
  };
}

function automaticBackupLabelInvalidPath(value: unknown, path: string): string {
  if (!isRecord(value)) return path;
  if (!isUuid(value.id)) return `${path}.id`;
  if (value.kind !== 'daily' && value.kind !== 'block' && value.kind !== 'pre-restore') {
    return `${path}.kind`;
  }
  if (typeof value.localDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.localDate)) {
    return `${path}.localDate`;
  }
  if (!nullableString(value.blockId)) return `${path}.blockId`;
  if (typeof value.timeZone !== 'string' || !value.timeZone) return `${path}.timeZone`;
  if (typeof value.boundaryAt !== 'string') return `${path}.boundaryAt`;
  if (!nullableNumber(value.sourceRevision)) return `${path}.sourceRevision`;
  if (!nullableNumber(value.sourceSchemaVersion)) return `${path}.sourceSchemaVersion`;
  if (!nullableNumber(value.archiveFormatVersion)) return `${path}.archiveFormatVersion`;
  if (value.status !== 'ready' && value.status !== 'unavailable') return `${path}.status`;
  if (!nullableString(value.unavailableReason)) return `${path}.unavailableReason`;
  if (typeof value.protected !== 'boolean') return `${path}.protected`;
  if (!(value.restoreRequestId === undefined
    || value.restoreRequestId === null
    || isUuid(value.restoreRequestId))) return `${path}.restoreRequestId`;
  if (!(value.restoreSourceLabelId === undefined
    || value.restoreSourceLabelId === null
    || isUuid(value.restoreSourceLabelId))) return `${path}.restoreSourceLabelId`;
  if (!(value.restoreSourceRevision === undefined || nullableNumber(value.restoreSourceRevision))) {
    return `${path}.restoreSourceRevision`;
  }
  if (!(value.restoredRevision === undefined || nullableNumber(value.restoredRevision))) {
    return `${path}.restoredRevision`;
  }
  return path;
}

function parseAutomaticAccountBackupPreview(value: unknown): AutomaticAccountBackupPreview {
  if (!isRecord(value) || !('sourceState' in value)) {
    throw new PreviewAccountBackupError(
      'invalid',
      'The selected backup preview is incomplete.',
      { code: 'backup.preview.response.invalid', path: 'sourceState' }
    );
  }
  if (!isSha256Hex(value.sourcePayloadHash)) {
    throw new PreviewAccountBackupError(
      'invalid',
      'The selected backup preview is incomplete.',
      { code: 'backup.preview.response.invalid', path: 'sourcePayloadHash' }
    );
  }
  return {
    ...parseAutomaticBackupLabel(value, 'preview.label'),
    sourceState: value.sourceState,
    sourcePayloadHash: value.sourcePayloadHash
  };
}

function nullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function nullableNumber(value: unknown): value is number | null {
  return value === null || (Number.isSafeInteger(value) && (value as number) > 0);
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string'
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function isSha256Hex(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
}
