import { describe, expect, it } from 'vitest';
import {
  appendCalendarDiagnostic,
  CALENDAR_DIAGNOSTICS_MAX_AGE_MS,
  CALENDAR_DIAGNOSTICS_MAX_BYTES,
  CALENDAR_DIAGNOSTICS_MAX_ENTRIES,
  CALENDAR_DIAGNOSTICS_STORAGE_KEY,
  clearCalendarDiagnostics,
  formatCalendarDiagnosticsExport,
  readCalendarDiagnostics
} from '../src/storage/calendar-diagnostics.ts';
import type { CalendarDiagnosticInput } from '../src/storage/calendar-diagnostics.ts';

class MemoryStorage {
  values = new Map<string, string>();
  failReads = false;
  failWrites = false;
  failRemovals = false;

  getItem(key: string): string | null {
    if (this.failReads) throw new DOMException('Storage unavailable', 'SecurityError');
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    if (this.failWrites) throw new DOMException('Storage unavailable', 'QuotaExceededError');
    this.values.set(key, value);
  }

  removeItem(key: string): void {
    if (this.failRemovals) throw new DOMException('Storage unavailable', 'SecurityError');
    this.values.delete(key);
  }
}

const requestId = 'c3b19aa7-9e44-4c5f-9f7d-26770998f56a';

function diagnostic(timestamp: string): CalendarDiagnosticInput {
  return {
    event: 'request_failed',
    layer: 'browser',
    timestamp,
    timeZone: 'America/New_York',
    correlationId: requestId,
    attemptId: requestId,
    requestId,
    selectionId: 'cal_123456abcdef',
    attemptNumber: 1,
    durationMs: 42,
    errorCode: 'reader-http-failed',
    browserHttpStatus: 502,
    upstreamHttpStatus: 503,
    retryAfterSource: 'delay-seconds',
    retryAfterDelayMs: 1_000,
    retryDelayMs: 1_000,
    retryDecision: 'scheduled'
  };
}

describe('local Calendar diagnostics', () => {
  it('stores only allowlisted technical fields and exports a readable event log', () => {
    const storage = new MemoryStorage();
    storage.setItem('tend2:synthetic-preview', 'preserve this unrelated preview key');
    const now = Date.now();
    const secretUrl = 'https://p123-caldav.icloud.com/private-path?token=SECRET_TOKEN_789';
    const input = {
      ...diagnostic(new Date(now).toISOString()),
      selectionId: secretUrl,
      buildId: secretUrl,
      errorCode: secretUrl,
      title: 'SECRET_EVENT_TITLE',
      responseBody: 'SECRET_RESPONSE_BODY',
      cookie: 'SECRET_COOKIE_VALUE'
    } as unknown as CalendarDiagnosticInput;

    const result = appendCalendarDiagnostic(input, storage, now);
    const stored = storage.getItem(CALENDAR_DIAGNOSTICS_STORAGE_KEY) ?? '';
    const exported = formatCalendarDiagnosticsExport(result.entries);

    expect(result.status).toBe('ok');
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0]?.selectionId).toBeUndefined();
    expect(result.entries[0]?.errorCode).toBeUndefined();
    expect(result.entries[0]?.buildId).not.toContain('https');
    expect(stored).not.toContain(secretUrl);
    expect(stored).not.toContain('SECRET_EVENT_TITLE');
    expect(stored).not.toContain('SECRET_RESPONSE_BODY');
    expect(stored).not.toContain('SECRET_COOKIE_VALUE');
    expect(exported).toContain('Technical request and cache diagnostics only');
    expect(exported).toContain('browserHttp=502 (observed by browser)');
    expect(exported).toContain('upstreamHttp=503 (reported by reader)');
    expect(exported).not.toContain('SECRET_');
    expect(storage.getItem('tend2:synthetic-preview')).toBe('preserve this unrelated preview key');
  });

  it('prunes entries by age, count, and encoded size', () => {
    const storage = new MemoryStorage();
    const now = Date.now();
    storage.setItem(CALENDAR_DIAGNOSTICS_STORAGE_KEY, JSON.stringify({
      version: 1,
      entries: [{
        ...diagnostic(new Date(now - CALENDAR_DIAGNOSTICS_MAX_AGE_MS - 1).toISOString())
      }]
    }));
    expect(readCalendarDiagnostics(storage, now).entries).toHaveLength(0);

    let result = readCalendarDiagnostics(storage, now);
    for (let index = 0; index < CALENDAR_DIAGNOSTICS_MAX_ENTRIES + 5; index += 1) {
      result = appendCalendarDiagnostic({
        event: 'request_started',
        layer: 'browser',
        timeZone: 'UTC',
        timestamp: new Date(now).toISOString()
      }, storage, now);
    }

    const stored = storage.getItem(CALENDAR_DIAGNOSTICS_STORAGE_KEY) ?? '';
    expect(result.entries).toHaveLength(CALENDAR_DIAGNOSTICS_MAX_ENTRIES);
    expect(new TextEncoder().encode(stored).length).toBeLessThanOrEqual(CALENDAR_DIAGNOSTICS_MAX_BYTES);

    storage.values.clear();
    for (let index = 0; index < CALENDAR_DIAGNOSTICS_MAX_ENTRIES + 5; index += 1) {
      result = appendCalendarDiagnostic(diagnostic(new Date(now).toISOString()), storage, now);
    }
    const byteBounded = storage.getItem(CALENDAR_DIAGNOSTICS_STORAGE_KEY) ?? '';
    expect(result.entries.length).toBeLessThanOrEqual(CALENDAR_DIAGNOSTICS_MAX_ENTRIES);
    expect(new TextEncoder().encode(byteBounded).length).toBeLessThanOrEqual(CALENDAR_DIAGNOSTICS_MAX_BYTES);
  });

  it('preserves long server-requested delays separately from scheduled wait bounds', () => {
    const storage = new MemoryStorage();
    const now = Date.now();
    const requestedDelayMs = CALENDAR_DIAGNOSTICS_MAX_AGE_MS + 1_000;
    const result = appendCalendarDiagnostic({
      ...diagnostic(new Date(now).toISOString()),
      retryAfterDelayMs: requestedDelayMs,
      retryDelayMs: undefined,
      retryDecision: 'skipped-over-limit'
    }, storage, now);
    const exported = formatCalendarDiagnosticsExport(result.entries);

    expect(result.entries[0]?.retryAfterDelayMs).toBe(requestedDelayMs);
    expect(result.entries[0]?.retryDelayMs).toBeUndefined();
    expect(exported).toContain(`retryAfterDelayMs=${requestedDelayMs}`);
    expect(exported).not.toContain('retryDelayMs=');
  });

  it('clears only its own namespaced key and recovers from corrupted history', () => {
    const storage = new MemoryStorage();
    storage.setItem('tend2:synthetic-preview', 'keep');
    storage.setItem(CALENDAR_DIAGNOSTICS_STORAGE_KEY, '{broken');

    expect(readCalendarDiagnostics(storage).status).toBe('recovered');
    expect(storage.getItem(CALENDAR_DIAGNOSTICS_STORAGE_KEY)).toBeNull();
    appendCalendarDiagnostic(diagnostic(new Date().toISOString()), storage);
    expect(clearCalendarDiagnostics(storage)).toEqual({ status: 'ok', entries: [] });
    expect(storage.getItem(CALENDAR_DIAGNOSTICS_STORAGE_KEY)).toBeNull();
    expect(storage.getItem('tend2:synthetic-preview')).toBe('keep');
  });

  it('fails open when local storage is unavailable or full', () => {
    const storage = new MemoryStorage();
    storage.failReads = true;
    expect(readCalendarDiagnostics(storage).status).toBe('unavailable');
    expect(appendCalendarDiagnostic(diagnostic(new Date().toISOString()), storage).status).toBe('unavailable');
    storage.failReads = false;
    storage.failWrites = true;
    expect(appendCalendarDiagnostic(diagnostic(new Date().toISOString()), storage).status).toBe('unavailable');
    storage.failRemovals = true;
    expect(clearCalendarDiagnostics(storage).status).toBe('unavailable');
  });
});
