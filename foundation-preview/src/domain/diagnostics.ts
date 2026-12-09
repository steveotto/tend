export const DIAGNOSTIC_REPORT_MAX_BYTES = 16 * 1024;
export const DIAGNOSTIC_RECORD_LIMIT = 100;

export type DiagnosticStage =
  | 'device-save'
  | 'data-validation'
  | 'cloud-upload'
  | 'cloud-download'
  | 'apply-downloaded-data'
  | 'backup-capture'
  | 'backup-history'
  | 'unknown';

export type DiagnosticOperation =
  | 'save'
  | 'retry-save'
  | 'sync-upload'
  | 'sync-download'
  | 'apply-cloud-data'
  | 'backup-capture'
  | 'backup-history'
  | 'backup-restore'
  | 'data-validation'
  | 'unknown';

export type DiagnosticSaveOutcome = 'saved' | 'pending' | 'rejected' | 'unknown' | 'not-attempted';

export type DiagnosticSafeError = {
  category:
    | 'offline'
    | 'quota'
    | 'storage-denied'
    | 'authentication'
    | 'authorization'
    | 'capacity'
    | 'network'
    | 'server'
    | 'conflict'
    | 'invalid-response'
    | 'unknown';
  httpStatus?: number;
  backendCode?: string;
};

export type DiagnosticRecordType =
  | 'strength-workout'
  | 'dated-rhythm-completion'
  | 'flexibility-session'
  | 'person'
  | 'prayer'
  | 'unknown';

export type DiagnosticAffectedRecord = {
  alias: string;
  recordType: DiagnosticRecordType;
  fieldPaths: readonly string[];
  explanationCode: string;
  relatedRecordAliases?: readonly string[];
  title?: string;
  effectiveAt?: string;
  timeZone?: string;
};

export type DiagnosticIncident = {
  code: string;
  stage: DiagnosticStage;
  operation: DiagnosticOperation;
  occurredAt: string;
  appBuild: string;
  deviceSave: DiagnosticSaveOutcome;
  accountSave: DiagnosticSaveOutcome;
  cause: {
    certainty: 'confirmed' | 'unknown';
    code: string;
  };
  sourceSchemaVersion?: number | null;
  applicationSchemaVersion?: number;
  accountSchemaVersion?: number | null;
  deviceRevision?: number | null;
  accountRevision?: number | null;
  safeError?: DiagnosticSafeError;
  fieldPaths: readonly string[];
  affectedRecords: readonly DiagnosticAffectedRecord[];
  affectedRecordErrorCount: number;
  affectedRecordUniqueCount: number;
  affectedRecordsTruncated: boolean;
  recoveryActions: readonly {
    code: string;
    prerequisite: string;
  }[];
};

export type DiagnosticReportOptions = {
  includePersonalLabels?: boolean;
};

export type DiagnosticReport = {
  text: string;
  truncated: boolean;
};

export type DiagnosticSourceIssue = {
  code: string;
  path: string;
};

export type DiagnosticRecordExtraction = {
  records: DiagnosticAffectedRecord[];
  errorCount: number;
  uniqueRecordCount: number;
  truncated: boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function diagnosticData(source: unknown): Record<string, unknown> | null {
  let value = source;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value) as unknown;
    } catch {
      return null;
    }
  }
  if (!isRecord(value)) return null;
  if (isRecord(value.document)) value = value.document;
  if (!isRecord(value)) return null;
  return isRecord(value.data) ? value.data : value;
}

export function extractDiagnosticRecords(
  source: unknown,
  issue: DiagnosticSourceIssue
): DiagnosticRecordExtraction {
  const empty = { records: [], errorCount: 0, uniqueRecordCount: 0, truncated: false };
  if (issue.code !== 'preview.strength.completion-link.invalid') return empty;
  const data = diagnosticData(source);
  if (!data || !isRecord(data.strength) || !Array.isArray(data.strength.workouts)) return empty;
  const completionIds = new Set(
    (Array.isArray(data.datedRhythmCompletions) ? data.datedRhythmCompletions : [])
      .filter(isRecord)
      .map(completion => completion.id)
      .filter((id): id is string => typeof id === 'string')
  );
  const records: DiagnosticAffectedRecord[] = [];
  let errorCount = 0;
  for (const [index, rawWorkout] of data.strength.workouts.entries()) {
    if (!isRecord(rawWorkout)
      || typeof rawWorkout.completionId !== 'string'
      || completionIds.has(rawWorkout.completionId)) continue;
    errorCount++;
    if (records.length >= DIAGNOSTIC_RECORD_LIMIT) continue;
    const fieldPath = `data.strength.workouts[${index}].completionId`;
    const effectiveAt = typeof rawWorkout.startedAt === 'string'
      ? rawWorkout.startedAt
      : typeof rawWorkout.date === 'string' ? rawWorkout.date : undefined;
    records.push({
      alias: `R${records.length + 1}`,
      recordType: 'strength-workout',
      fieldPaths: [fieldPath],
      explanationCode: 'preview.strength.completion-link.missing',
      ...(typeof rawWorkout.workoutName === 'string' && rawWorkout.workoutName
        ? { title: rawWorkout.workoutName }
        : {}),
      ...(effectiveAt ? { effectiveAt } : {}),
      ...(typeof rawWorkout.timeZone === 'string' && rawWorkout.timeZone
        ? { timeZone: rawWorkout.timeZone }
        : {})
    });
  }
  return {
    records,
    errorCount,
    uniqueRecordCount: errorCount,
    truncated: errorCount > records.length
  };
}

function safeCode(value: string): string {
  const normalized = value.toLowerCase().replace(/[^a-z0-9._-]/g, '-').slice(0, 120);
  return normalized || 'diagnostic.unknown';
}

function safeTimestamp(value: string): string {
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : 'unknown';
}

function safeVersion(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function safeText(value: string, maximumLength: number): string {
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, maximumLength);
}

function safeAlias(value: string): string {
  return /^R\d{1,6}$/.test(value) ? value : 'R?';
}

function safeCount(value: number): number {
  return Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

function safeError(error: DiagnosticSafeError | undefined): DiagnosticSafeError | undefined {
  if (!error) return undefined;
  const categories: DiagnosticSafeError['category'][] = [
    'offline', 'quota', 'storage-denied', 'authentication', 'authorization',
    'capacity', 'network', 'server', 'conflict', 'invalid-response', 'unknown'
  ];
  const httpStatus = Number.isInteger(error.httpStatus) && error.httpStatus! >= 100 && error.httpStatus! <= 599
    ? error.httpStatus
    : undefined;
  const backendCode = ['PGRST202', 'PGRST301', '40001', '42501', 'P0001', '23505'].includes(error.backendCode ?? '')
    ? error.backendCode
    : undefined;
  return {
    category: categories.includes(error.category) ? error.category : 'unknown',
    ...(httpStatus === undefined ? {} : { httpStatus }),
    ...(backendCode === undefined ? {} : { backendCode })
  };
}

function utf8Size(value: string): number {
  return new TextEncoder().encode(value).length;
}

export function buildDiagnosticReport(
  incident: DiagnosticIncident,
  options: DiagnosticReportOptions = {}
): DiagnosticReport {
  const personalLabels = options.includePersonalLabels === true;
  const records = incident.affectedRecords.slice(0, DIAGNOSTIC_RECORD_LIMIT).map(record => ({
    alias: safeAlias(record.alias),
    recordType: record.recordType,
    fieldPaths: record.fieldPaths.slice(0, 24).map(path => safeText(path, 160)),
    explanationCode: safeCode(record.explanationCode),
    relatedRecordAliases: record.relatedRecordAliases?.slice(0, 20).map(safeAlias) ?? [],
    ...(personalLabels && record.title ? { title: safeText(record.title, 160) } : {}),
    ...(personalLabels && record.effectiveAt ? { effectiveAt: safeText(record.effectiveAt, 64) } : {}),
    ...(personalLabels && record.timeZone ? { timeZone: safeText(record.timeZone, 64) } : {})
  }));
  const sanitizedError = safeError(incident.safeError);
  const report = {
    format: 'tend.sync-diagnostic',
    version: 1,
    truncated: false,
    code: safeCode(incident.code),
    stage: incident.stage,
    operation: incident.operation,
    occurredAt: safeTimestamp(incident.occurredAt),
    appBuild: safeText(incident.appBuild, 40),
    saveStatus: {
      device: incident.deviceSave,
      account: incident.accountSave
    },
    cause: {
      certainty: incident.cause.certainty,
      code: safeCode(incident.cause.code)
    },
    schemaVersions: {
      source: safeVersion(incident.sourceSchemaVersion),
      application: safeVersion(incident.applicationSchemaVersion),
      account: safeVersion(incident.accountSchemaVersion)
    },
    revisions: {
      device: safeVersion(incident.deviceRevision),
      account: safeVersion(incident.accountRevision)
    },
    ...(sanitizedError ? { safeError: sanitizedError } : {}),
    fieldPaths: incident.fieldPaths.slice(0, 24).map(path => safeText(path, 160)),
    affectedRecordCounts: {
      errors: safeCount(incident.affectedRecordErrorCount),
      uniqueRecords: safeCount(incident.affectedRecordUniqueCount),
      listed: records.length,
      truncated: incident.affectedRecordsTruncated
        || incident.affectedRecords.length > records.length
    },
    affectedRecords: records,
    recoveryActions: incident.recoveryActions.slice(0, 20).map(action => ({
      code: safeCode(action.code),
      prerequisite: safeText(action.prerequisite, 240)
    }))
  };

  let text = JSON.stringify(report, null, 2);
  report.truncated = report.affectedRecordCounts.truncated
    || incident.fieldPaths.length > report.fieldPaths.length
    || incident.recoveryActions.length > report.recoveryActions.length;
  let truncated = report.truncated;
  while (utf8Size(text) > DIAGNOSTIC_REPORT_MAX_BYTES) {
    if (report.affectedRecords.length > 0) {
      report.affectedRecords.pop();
      report.affectedRecordCounts.listed = report.affectedRecords.length;
      report.affectedRecordCounts.truncated = true;
    } else if (report.fieldPaths.length > 0) {
      report.fieldPaths.pop();
    } else if (report.recoveryActions.length > 0) {
      report.recoveryActions.pop();
    } else {
      break;
    }
    truncated = true;
    report.truncated = true;
    text = JSON.stringify(report, null, 2);
  }
  if (utf8Size(text) > DIAGNOSTIC_REPORT_MAX_BYTES) {
    report.affectedRecords = [];
    report.fieldPaths = [];
    report.recoveryActions = [];
    report.affectedRecordCounts.listed = 0;
    report.affectedRecordCounts.truncated = true;
    report.truncated = true;
    text = JSON.stringify(report, null, 2);
    truncated = true;
  }
  return { text, truncated };
}
