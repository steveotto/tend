import { TEND_BUILD_ID } from '../build-info.ts';

export const CALENDAR_DIAGNOSTICS_STORAGE_KEY = 'tend2:local-calendar-diagnostics:v1';
export const CALENDAR_DIAGNOSTICS_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1_000;
export const CALENDAR_DIAGNOSTICS_MAX_ENTRIES = 200;
export const CALENDAR_DIAGNOSTICS_MAX_BYTES = 96 * 1_024;

const storageVersion = 1;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const selectionIdPattern = /^cal_(?:[0-9a-f]{12}|[0-9a-f]{32})$/;
const rayIdPattern = /^[0-9a-f]{16}(?:-[A-Z]{3})?$/;
const failureCodes = new Set([
  'reader-unavailable',
  'reader-network-failed',
  'reader-timeout',
  'reader-response-invalid',
  'reader-http-failed',
  'reader-internal-error',
  'invalid-request',
  'url-not-allowed',
  'redirect-not-allowed',
  'url-target-not-public',
  'dns-resolution-failed',
  'upstream-timeout',
  'upstream-tls-failed',
  'upstream-network-failed',
  'feed-http-rejected',
  'feed-type-rejected',
  'feed-too-large',
  'redirect-limit',
  'feed-retrieval-failed',
  'feed-parse-failed',
  'feed-expansion-limit'
]);

export type CalendarDiagnosticKind =
  | 'request_started'
  | 'request_completed'
  | 'request_failed'
  | 'request_timeout'
  | 'request_cancelled'
  | 'obsolete_result_rejected'
  | 'retry_scheduled'
  | 'retry_started'
  | 'retry_skipped'
  | 'retry_exhausted'
  | 'cache_checked'
  | 'cache_used';

export type CalendarDiagnosticLayer = 'browser' | 'reader' | 'upstream' | 'cache';
export type CalendarRetryAfterSource = 'delay-seconds' | 'http-date' | 'missing' | 'malformed' | 'not-applicable';
export type CalendarRetryDecision =
  | 'scheduled'
  | 'skipped-over-limit'
  | 'skipped-invalid-delay'
  | 'bounded-backoff'
  | 'exhausted'
  | 'not-retried';

export type CalendarDiagnosticEntry = {
  timestamp: string;
  timeZone: string;
  buildId: string;
  event: CalendarDiagnosticKind;
  layer: CalendarDiagnosticLayer;
  selectionId?: string;
  correlationId?: string;
  attemptId?: string;
  requestId?: string;
  attemptNumber?: number;
  durationMs?: number;
  errorCode?: string;
  browserHttpStatus?: number;
  upstreamHttpStatus?: number;
  rayId?: string;
  retryAfterSource?: CalendarRetryAfterSource;
  retryAfterDelayMs?: number;
  retryDelayMs?: number;
  retryDecision?: CalendarRetryDecision;
  cacheScopeMatched?: boolean;
  selectionScopeMatched?: boolean;
  timeZoneScopeMatched?: boolean;
  coverageScopeMatched?: boolean;
  cacheAgeMs?: number;
};

type OptionalFields<T> = { [K in keyof T]?: T[K] | undefined };
type OptionalEntryFields = Omit<
  CalendarDiagnosticEntry,
  'timestamp' | 'buildId' | 'event' | 'layer' | 'timeZone'
>;

export type CalendarDiagnosticInput = Pick<CalendarDiagnosticEntry, 'event' | 'layer' | 'timeZone'>
  & OptionalFields<OptionalEntryFields>
  & Partial<Pick<CalendarDiagnosticEntry, 'timestamp' | 'buildId'>>;

export type CalendarDiagnosticsResult = {
  status: 'ok' | 'unavailable' | 'recovered';
  entries: CalendarDiagnosticEntry[];
};

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function browserStorage(): StorageLike | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

function validEnum<T extends string>(value: unknown, values: readonly T[]): value is T {
  return typeof value === 'string' && values.includes(value as T);
}

function validStatus(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 100 && value <= 599;
}

function validDuration(value: unknown): value is number {
  return typeof value === 'number'
    && Number.isSafeInteger(value)
    && value >= 0
    && value <= CALENDAR_DIAGNOSTICS_MAX_AGE_MS;
}

function validRequestedDelay(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function safeTimeZone(value: unknown): string {
  if (typeof value !== 'string' || value.length > 100) return 'unknown';
  try {
    return new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions().timeZone;
  } catch {
    return 'unknown';
  }
}

function safeTimestamp(value: unknown, now: number): string | undefined {
  if (typeof value !== 'string' || value.length > 40) return undefined;
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed) || parsed > now + 60_000 || parsed < now - CALENDAR_DIAGNOSTICS_MAX_AGE_MS) {
    return undefined;
  }
  return new Date(parsed).toISOString();
}

function sanitizeEntry(value: unknown, now: number): CalendarDiagnosticEntry | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const candidate = value as Record<string, unknown>;
  const events: readonly CalendarDiagnosticKind[] = [
    'request_started', 'request_completed', 'request_failed', 'request_timeout',
    'request_cancelled', 'obsolete_result_rejected', 'retry_scheduled',
    'retry_started', 'retry_skipped', 'retry_exhausted', 'cache_checked', 'cache_used'
  ];
  const layers: readonly CalendarDiagnosticLayer[] = ['browser', 'reader', 'upstream', 'cache'];
  if (!validEnum(candidate.event, events) || !validEnum(candidate.layer, layers)) return undefined;
  const timestamp = safeTimestamp(candidate.timestamp, now);
  if (!timestamp) return undefined;

  const entry: CalendarDiagnosticEntry = {
    timestamp,
    timeZone: safeTimeZone(candidate.timeZone),
    buildId: typeof candidate.buildId === 'string' && /^[A-Za-z0-9._-]{1,64}$/.test(candidate.buildId)
      ? candidate.buildId
      : TEND_BUILD_ID.replace(/[^A-Za-z0-9._-]/g, '').slice(0, 64) || 'unknown',
    event: candidate.event,
    layer: candidate.layer
  };
  if (typeof candidate.selectionId === 'string' && selectionIdPattern.test(candidate.selectionId)) {
    entry.selectionId = candidate.selectionId;
  }
  for (const key of ['correlationId', 'attemptId', 'requestId'] as const) {
    if (typeof candidate[key] === 'string' && uuidPattern.test(candidate[key])) {
      entry[key] = candidate[key];
    }
  }
  if (typeof candidate.attemptNumber === 'number'
    && Number.isInteger(candidate.attemptNumber)
    && candidate.attemptNumber >= 1
    && candidate.attemptNumber <= 10) {
    entry.attemptNumber = candidate.attemptNumber;
  }
  if (validDuration(candidate.durationMs)) entry.durationMs = candidate.durationMs;
  if (typeof candidate.errorCode === 'string' && failureCodes.has(candidate.errorCode)) {
    entry.errorCode = candidate.errorCode;
  }
  if (validStatus(candidate.browserHttpStatus)) entry.browserHttpStatus = candidate.browserHttpStatus;
  if (validStatus(candidate.upstreamHttpStatus)) entry.upstreamHttpStatus = candidate.upstreamHttpStatus;
  if (typeof candidate.rayId === 'string' && rayIdPattern.test(candidate.rayId)) entry.rayId = candidate.rayId;

  const retrySources: readonly CalendarRetryAfterSource[] = [
    'delay-seconds', 'http-date', 'missing', 'malformed', 'not-applicable'
  ];
  const retryDecisions: readonly CalendarRetryDecision[] = [
    'scheduled', 'skipped-over-limit', 'skipped-invalid-delay', 'bounded-backoff', 'exhausted', 'not-retried'
  ];
  if (validEnum(candidate.retryAfterSource, retrySources)) entry.retryAfterSource = candidate.retryAfterSource;
  if (validRequestedDelay(candidate.retryAfterDelayMs)) {
    entry.retryAfterDelayMs = candidate.retryAfterDelayMs;
  }
  if (validDuration(candidate.retryDelayMs)) entry.retryDelayMs = candidate.retryDelayMs;
  if (validEnum(candidate.retryDecision, retryDecisions)) entry.retryDecision = candidate.retryDecision;
  if (typeof candidate.cacheScopeMatched === 'boolean') entry.cacheScopeMatched = candidate.cacheScopeMatched;
  if (typeof candidate.selectionScopeMatched === 'boolean') {
    entry.selectionScopeMatched = candidate.selectionScopeMatched;
  }
  if (typeof candidate.timeZoneScopeMatched === 'boolean') {
    entry.timeZoneScopeMatched = candidate.timeZoneScopeMatched;
  }
  if (typeof candidate.coverageScopeMatched === 'boolean') {
    entry.coverageScopeMatched = candidate.coverageScopeMatched;
  }
  if (validDuration(candidate.cacheAgeMs)) entry.cacheAgeMs = candidate.cacheAgeMs;
  return entry;
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

function parseStored(raw: string | null, now: number): { entries: CalendarDiagnosticEntry[]; corrupt: boolean } {
  if (raw === null) return { entries: [], corrupt: false };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { entries: [], corrupt: true };
    }
    const envelope = parsed as Record<string, unknown>;
    if (envelope.version !== storageVersion || !Array.isArray(envelope.entries)) {
      return { entries: [], corrupt: true };
    }
    const entries = envelope.entries
      .map(entry => sanitizeEntry(entry, now))
      .filter((entry): entry is CalendarDiagnosticEntry => entry !== undefined);
    return { entries, corrupt: false };
  } catch {
    return { entries: [], corrupt: true };
  }
}

function prune(entries: CalendarDiagnosticEntry[]): CalendarDiagnosticEntry[] {
  const retained = entries.slice(-CALENDAR_DIAGNOSTICS_MAX_ENTRIES);
  while (retained.length > 0) {
    const encoded = JSON.stringify({ version: storageVersion, entries: retained });
    if (byteLength(encoded) <= CALENDAR_DIAGNOSTICS_MAX_BYTES) break;
    retained.shift();
  }
  return retained;
}

function readWithStorage(storage: StorageLike | undefined, now: number): CalendarDiagnosticsResult {
  if (!storage) return { status: 'unavailable', entries: [] };
  try {
    const raw = storage.getItem(CALENDAR_DIAGNOSTICS_STORAGE_KEY);
    const parsed = parseStored(raw, now);
    if (parsed.corrupt) {
      storage.removeItem(CALENDAR_DIAGNOSTICS_STORAGE_KEY);
      return { status: 'recovered', entries: [] };
    }
    const entries = prune(parsed.entries);
    if (raw !== null && raw !== JSON.stringify({ version: storageVersion, entries })) {
      storage.setItem(CALENDAR_DIAGNOSTICS_STORAGE_KEY, JSON.stringify({ version: storageVersion, entries }));
    }
    return { status: 'ok', entries };
  } catch {
    return { status: 'unavailable', entries: [] };
  }
}

export function readCalendarDiagnostics(
  storage: StorageLike | undefined = browserStorage(),
  now = Date.now()
): CalendarDiagnosticsResult {
  return readWithStorage(storage, now);
}

export function appendCalendarDiagnostic(
  input: CalendarDiagnosticInput,
  storage: StorageLike | undefined = browserStorage(),
  now = Date.now()
): CalendarDiagnosticsResult {
  const current = readWithStorage(storage, now);
  if (current.status === 'unavailable' || !storage) return current;
  const sanitized = sanitizeEntry({
    ...input,
    timestamp: input.timestamp ?? new Date(now).toISOString(),
    buildId: input.buildId ?? TEND_BUILD_ID
  }, now);
  if (!sanitized) return current;
  const entries = prune([...current.entries, sanitized]);
  try {
    storage.setItem(CALENDAR_DIAGNOSTICS_STORAGE_KEY, JSON.stringify({ version: storageVersion, entries }));
    return { status: current.status, entries };
  } catch {
    return { status: 'unavailable', entries: current.entries };
  }
}

export function clearCalendarDiagnostics(
  storage: StorageLike | undefined = browserStorage()
): CalendarDiagnosticsResult {
  if (!storage) return { status: 'unavailable', entries: [] };
  try {
    storage.removeItem(CALENDAR_DIAGNOSTICS_STORAGE_KEY);
    return { status: 'ok', entries: [] };
  } catch {
    return { status: 'unavailable', entries: [] };
  }
}

export function formatCalendarDiagnosticsExport(entries: readonly CalendarDiagnosticEntry[]): string {
  const safeEntries = entries
    .map(entry => sanitizeEntry(entry, Date.now()))
    .filter((entry): entry is CalendarDiagnosticEntry => entry !== undefined);
  const lines = [
    'Tend Calendar diagnostics',
    'Technical request and cache diagnostics only; this file does not contain calendar events.',
    `Retention: up to ${CALENDAR_DIAGNOSTICS_MAX_AGE_MS / (24 * 60 * 60 * 1_000)} days, `
      + `${CALENDAR_DIAGNOSTICS_MAX_ENTRIES} entries, and ${CALENDAR_DIAGNOSTICS_MAX_BYTES} bytes.`,
    ''
  ];
  if (safeEntries.length === 0) lines.push('No diagnostic events recorded.');
  for (const entry of safeEntries) {
    const details = [
      entry.event,
      `layer=${entry.layer}`,
      ...(entry.selectionId ? [`selection=${entry.selectionId}`] : []),
      ...(entry.correlationId ? [`correlation=${entry.correlationId}`] : []),
      ...(entry.attemptId ? [`attemptId=${entry.attemptId}`] : []),
      ...(entry.attemptNumber ? [`attempt=${entry.attemptNumber}`] : []),
      ...(entry.requestId ? [`request=${entry.requestId}`] : []),
      ...(entry.durationMs !== undefined ? [`durationMs=${entry.durationMs}`] : []),
      ...(entry.errorCode ? [`error=${entry.errorCode}`] : []),
      ...(entry.browserHttpStatus !== undefined ? [`browserHttp=${entry.browserHttpStatus} (observed by browser)`] : []),
      ...(entry.upstreamHttpStatus !== undefined
        ? [`upstreamHttp=${entry.upstreamHttpStatus} (reported by reader)`]
        : []),
      ...(entry.rayId ? [`ray=${entry.rayId}`] : []),
      ...(entry.retryAfterSource ? [`retryAfter=${entry.retryAfterSource}`] : []),
      ...(entry.retryAfterDelayMs !== undefined ? [`retryAfterDelayMs=${entry.retryAfterDelayMs}`] : []),
      ...(entry.retryDelayMs !== undefined ? [`retryDelayMs=${entry.retryDelayMs}`] : []),
      ...(entry.retryDecision ? [`retryDecision=${entry.retryDecision}`] : []),
      ...(entry.cacheScopeMatched !== undefined ? [`cacheScopeMatched=${entry.cacheScopeMatched}`] : []),
      ...(entry.selectionScopeMatched !== undefined
        ? [`selectionScopeMatched=${entry.selectionScopeMatched}`]
        : []),
      ...(entry.timeZoneScopeMatched !== undefined
        ? [`timeZoneScopeMatched=${entry.timeZoneScopeMatched}`]
        : []),
      ...(entry.coverageScopeMatched !== undefined
        ? [`coverageScopeMatched=${entry.coverageScopeMatched}`]
        : []),
      ...(entry.cacheAgeMs !== undefined ? [`cacheAgeMs=${entry.cacheAgeMs}`] : []),
      `build=${entry.buildId}`
    ];
    lines.push(`${entry.timestamp} [${entry.timeZone}] ${details.join(' ')}`);
  }
  return lines.join('\n');
}
