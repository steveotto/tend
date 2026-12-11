import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  formatCalendarRangeLabel,
  getCalendarRangeWindow,
  selectCalendarEventsForRange,
  selectCalendarEventsFromEnabledSources
} from '../domain/calendar-events.ts';
import type { CalendarEvent, CalendarRange } from '../domain/calendar-events.ts';
import { calendarLocalDateKey } from '../domain/calendar-event-presentation.ts';
import type { PersonDetails } from '../domain/person-details.ts';
import type { PersonPickerGroup, PersonPreview } from '../domain/preview-data.ts';
import { selectUpcomingPersonOccasions } from '../domain/person-occasions.ts';
import type { CalendarSource } from '../domain/calendar-sources.ts';
import type { PersonId } from '../domain/preview-data.ts';
import { useCurrentInstant } from './useCurrentInstant.ts';
import {
  CalendarOutlineIcon,
  CalendarMonthIcon,
  CalendarTodayIcon,
  CalendarWeekIcon
} from './CalendarRangeIcons.tsx';
import { CalendarEventRow } from './CalendarEventRow.tsx';
import { HealthScoreInfoButton } from './HealthScoreBreakdown.tsx';
import { MoneyGoalDialog } from './MoneyGoalDialog.tsx';
import { downloadText } from './preview-download.ts';
import {
  appendCalendarDiagnostic,
  clearCalendarDiagnostics,
  formatCalendarDiagnosticsExport,
  readCalendarDiagnostics
} from '../storage/calendar-diagnostics.ts';
import type {
  CalendarDiagnosticEntry,
  CalendarDiagnosticInput
} from '../storage/calendar-diagnostics.ts';

type CalendarReaderState = {
  kind: 'idle' | 'loading' | 'ready' | 'error';
  events: CalendarEvent[];
  failures: Array<{
    sourceName: string;
    code: CalendarReadFailureCode;
    httpStatus?: number;
    upstreamStatus?: number;
    feedBytes?: number;
    limitBytes?: number;
    cloudflareRayId?: string;
    requestId?: string;
  }>;
  issueCount: number;
  queryKey: string | null;
  lastUpdatedAt: number | null;
};

type CalendarReadFailureCode =
  | 'reader-unavailable'
  | 'reader-network-failed'
  | 'reader-timeout'
  | 'reader-response-invalid'
  | 'reader-http-failed'
  | 'reader-internal-error'
  | 'invalid-request'
  | 'url-not-allowed'
  | 'redirect-not-allowed'
  | 'url-target-not-public'
  | 'dns-resolution-failed'
  | 'upstream-timeout'
  | 'upstream-tls-failed'
  | 'upstream-network-failed'
  | 'feed-http-rejected'
  | 'feed-type-rejected'
  | 'feed-too-large'
  | 'redirect-limit'
  | 'feed-retrieval-failed'
  | 'feed-parse-failed'
  | 'feed-expansion-limit';

class CalendarReadError extends Error {
  constructor(
    readonly code: CalendarReadFailureCode,
    readonly httpStatus?: number,
    readonly upstreamStatus?: number,
    readonly feedBytes?: number,
    readonly limitBytes?: number,
    readonly cloudflareRayId?: string,
    readonly requestId?: string
  ) {
    super(code);
  }
}

function isCalendarReadFailureCode(value: unknown): value is CalendarReadFailureCode {
  return value === 'reader-unavailable'
    || value === 'reader-network-failed'
    || value === 'reader-timeout'
    || value === 'reader-response-invalid'
    || value === 'reader-http-failed'
    || value === 'reader-internal-error'
    || value === 'invalid-request'
    || value === 'url-not-allowed'
    || value === 'redirect-not-allowed'
    || value === 'url-target-not-public'
    || value === 'dns-resolution-failed'
    || value === 'upstream-timeout'
    || value === 'upstream-tls-failed'
    || value === 'upstream-network-failed'
    || value === 'feed-http-rejected'
    || value === 'feed-type-rejected'
    || value === 'feed-too-large'
    || value === 'redirect-limit'
    || value === 'feed-retrieval-failed'
    || value === 'feed-parse-failed'
    || value === 'feed-expansion-limit';
}

function failureDescription(
  failure: Pick<CalendarReaderState['failures'][number], 'code' | 'httpStatus' | 'upstreamStatus'>
): string {
  switch (failure.code) {
    case 'reader-unavailable':
      return 'The Calendar reader could not be reached.';
    case 'reader-network-failed':
      return 'The browser could not connect to the Calendar reader.';
    case 'reader-timeout':
      return 'The Calendar reader request timed out.';
    case 'reader-response-invalid':
      return 'The Calendar reader returned an invalid response.';
    case 'reader-http-failed':
      if (failure.httpStatus === 401 || failure.httpStatus === 403) {
        return 'The Calendar reader request was not authorized.';
      }
      if (failure.httpStatus !== undefined && failure.httpStatus >= 500) {
        return 'The Calendar service returned a temporary server error.';
      }
      return 'The Calendar reader returned an unsuccessful response.';
    case 'reader-internal-error':
      return 'The Calendar reader encountered an internal error.';
    case 'invalid-request':
      return 'The calendar request was rejected as invalid.';
    case 'url-not-allowed':
      return 'The saved link is not an allowed public iCloud feed URL.';
    case 'redirect-not-allowed':
      return 'The feed redirected outside the allowed public iCloud host policy.';
    case 'url-target-not-public':
      return 'The feed host resolved to a non-public network address and was blocked.';
    case 'dns-resolution-failed':
      return 'The allowed feed host could not be resolved on this network.';
    case 'upstream-timeout':
      return 'The calendar server did not respond before the reader timed out.';
    case 'upstream-tls-failed':
      return 'A secure connection to the calendar server could not be established.';
    case 'upstream-network-failed':
      return 'The calendar server could not be reached from this network.';
    case 'feed-http-rejected':
      if (failure.upstreamStatus === 401 || failure.upstreamStatus === 403) {
        return 'The calendar server denied access to this feed. Check the saved link or its access settings.';
      }
      if (failure.upstreamStatus !== undefined && failure.upstreamStatus >= 500) {
        return 'The calendar server returned a temporary server error.';
      }
      return 'The calendar server returned an unsuccessful HTTP response.';
    case 'feed-type-rejected':
      return 'The calendar server response was not identified as a calendar feed.';
    case 'feed-too-large':
      return 'The calendar feed exceeded the reader size limit.';
    case 'redirect-limit':
      return 'The feed exceeded the redirect limit.';
    case 'feed-retrieval-failed':
      return 'The reader was reached, but the calendar feed could not be retrieved.';
    case 'feed-parse-failed':
      return 'The feed was retrieved, but its calendar data could not be parsed.';
    case 'feed-expansion-limit':
      return 'The calendar feed contains too many events to process safely for this date range.';
  }
}

function isCalendarEvent(value: unknown): value is CalendarEvent {
  if (!value || typeof value !== 'object') return false;
  const event = value as Record<string, unknown>;
  return typeof event.id === 'string'
    && typeof event.sourceId === 'string'
    && typeof event.sourceName === 'string'
    && typeof event.title === 'string'
    && typeof event.startsAt === 'number'
    && Number.isFinite(event.startsAt)
    && typeof event.endsAt === 'number'
    && Number.isFinite(event.endsAt)
    && typeof event.allDay === 'boolean';
}

function getCloudflareRayId(response: Response): string | undefined {
  const rayId = response.headers.get('cf-ray');
  return rayId && /^[0-9a-f]{16}(?:-[A-Z]{3})?$/.test(rayId)
    ? rayId
    : undefined;
}

function getCalendarRequestId(response: Response): string | undefined {
  const requestId = response.headers.get('x-tend-calendar-request-id');
  return requestId && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)
    ? requestId
    : undefined;
}

function createCalendarRequestId(): string {
  const crypto = globalThis.crypto;
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();

  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = [...bytes].map(value => value.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const maximumReaderRetries = 1;
const maximumRetryAfterMs = 1_000;
const httpMonths = new Map([
  ['Jan', 0], ['Feb', 1], ['Mar', 2], ['Apr', 3], ['May', 4], ['Jun', 5],
  ['Jul', 6], ['Aug', 7], ['Sep', 8], ['Oct', 9], ['Nov', 10], ['Dec', 11]
]);
const httpWeekdays = new Map([
  ['Sun', 0], ['Mon', 1], ['Tue', 2], ['Wed', 3], ['Thu', 4], ['Fri', 5], ['Sat', 6]
]);
const fullHttpWeekdays: Record<string, string> = {
  Sunday: 'Sun',
  Monday: 'Mon',
  Tuesday: 'Tue',
  Wednesday: 'Wed',
  Thursday: 'Thu',
  Friday: 'Fri',
  Saturday: 'Sat'
};

function retryableReaderStatus(status: number): boolean {
  return status === 408 || status === 429 || status === 500 || status === 503 || status === 504;
}

function defaultReaderRetryDelayMs(): number {
  return 200 + Math.floor(Math.random() * 200);
}

function httpDateTimestamp(
  weekday: string,
  day: string,
  month: string,
  year: number,
  time: string
): number | undefined {
  const monthIndex = httpMonths.get(month);
  const weekdayIndex = httpWeekdays.get(weekday);
  const [hours, minutes, seconds] = time.split(':').map(Number);
  const dayNumber = Number(day);
  if (monthIndex === undefined || weekdayIndex === undefined
    || !Number.isInteger(year)
    || dayNumber < 1 || dayNumber > 31
    || hours === undefined || hours < 0 || hours > 23
    || minutes === undefined || minutes < 0 || minutes > 59
    || seconds === undefined || seconds < 0 || seconds > 59) {
    return undefined;
  }
  const date = new Date(0);
  date.setUTCFullYear(year, monthIndex, dayNumber);
  date.setUTCHours(hours, minutes, seconds, 0);
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === monthIndex
    && date.getUTCDate() === dayNumber
    && date.getUTCDay() === weekdayIndex
    ? date.getTime()
    : undefined;
}

function parseHttpDate(value: string): number | undefined {
  const imfFixdate = value.match(
    /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), (\d{2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{4}) (\d{2}:\d{2}:\d{2}) GMT$/
  );
  if (imfFixdate) {
    return httpDateTimestamp(imfFixdate[1]!, imfFixdate[2]!, imfFixdate[3]!, Number(imfFixdate[4]), imfFixdate[5]!);
  }

  const rfc850Date = value.match(
    /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), (\d{2})-(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-(\d{2}) (\d{2}:\d{2}:\d{2}) GMT$/
  );
  if (rfc850Date) {
    const currentYear = new Date().getUTCFullYear();
    let year = Math.floor(currentYear / 100) * 100 + Number(rfc850Date[4]);
    if (year > currentYear + 50) year -= 100;
    return httpDateTimestamp(
      fullHttpWeekdays[rfc850Date[1]!]!,
      rfc850Date[2]!,
      rfc850Date[3]!,
      year,
      rfc850Date[5]!
    );
  }

  const asctimeDate = value.match(
    /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) ( [1-9]|\d{2}) (\d{2}:\d{2}:\d{2}) (\d{4})$/
  );
  if (asctimeDate) {
    return httpDateTimestamp(
      asctimeDate[1]!,
      asctimeDate[3]!.trim(),
      asctimeDate[2]!,
      Number(asctimeDate[5]),
      asctimeDate[4]!
    );
  }
  return undefined;
}

type ReaderRetryDelay = {
  source: 'delay-seconds' | 'http-date' | 'missing' | 'malformed';
  delayMs: number | null;
  retryAfterDelayMs?: number;
};

function retryDelay(response: Response): ReaderRetryDelay {
  const retryAfter = response.headers.get('retry-after');
  if (retryAfter === null) return { source: 'missing', delayMs: defaultReaderRetryDelayMs() };
  const value = retryAfter.trim();
  if (value.length === 0) return { source: 'malformed', delayMs: defaultReaderRetryDelayMs() };
  if (/^\d+$/.test(value)) {
    const requestedDelay = Number(value) * 1_000;
    return {
      source: 'delay-seconds',
      delayMs: Number.isFinite(requestedDelay) && requestedDelay <= maximumRetryAfterMs
        ? requestedDelay
        : null,
      ...(Number.isSafeInteger(requestedDelay) && requestedDelay >= 0
        ? { retryAfterDelayMs: requestedDelay }
        : {})
    };
  }
  const retryAt = parseHttpDate(value);
  if (retryAt === undefined) return { source: 'malformed', delayMs: defaultReaderRetryDelayMs() };
  const requestedDelay = Math.max(0, retryAt - Date.now());
  return {
    source: 'http-date',
    delayMs: Number.isFinite(requestedDelay) && requestedDelay <= maximumRetryAfterMs
      ? requestedDelay
      : null,
    ...(Number.isSafeInteger(requestedDelay) && requestedDelay >= 0
      ? { retryAfterDelayMs: requestedDelay }
      : {})
  };
}

function waitForReaderRetry(signal: AbortSignal, delayMs: number): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise(resolve => {
    let timeoutId: ReturnType<typeof setTimeout>;
    const finish = () => {
      clearTimeout(timeoutId);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    timeoutId = setTimeout(finish, delayMs);
    signal.addEventListener('abort', finish, { once: true });
  });
}

function upstreamStatusFrom(value: unknown): number | undefined {
  if (!value || typeof value !== 'object' || !('upstreamStatus' in value)) return undefined;
  const upstreamStatus = value.upstreamStatus;
  return typeof upstreamStatus === 'number'
    && Number.isInteger(upstreamStatus)
    && upstreamStatus >= 100
    && upstreamStatus <= 599
    ? upstreamStatus
    : undefined;
}

async function loadSource(
  source: CalendarSource,
  now: number,
  range: { start: number; end: number },
  timeZone: string,
  signal: AbortSignal,
  diagnostic: {
    correlationId: string;
    selectionId: string;
    record: (input: CalendarDiagnosticInput) => void;
  }
): Promise<{ events: CalendarEvent[]; issueCount: number }> {
  const requestController = new AbortController();
  let requestId: string;
  let timedOut = false;
  const abortForLifecycle = () => requestController.abort();
  signal.addEventListener('abort', abortForLifecycle, { once: true });
  const timeoutId = setTimeout(() => {
    timedOut = true;
    requestController.abort();
  }, 20_000);
  try {
    let retries = 0;
    let retryStarted = false;
    let attemptId: string;
    while (true) {
      requestId = createCalendarRequestId();
      attemptId = createCalendarRequestId();
      const attemptNumber = retries + 1;
      const attemptStartedAt = Date.now();
      if (retryStarted) {
        diagnostic.record({
          event: 'retry_started',
          layer: 'browser',
          timeZone,
          selectionId: diagnostic.selectionId,
          correlationId: diagnostic.correlationId,
          attemptId,
          requestId,
          attemptNumber
        });
        retryStarted = false;
      }
      diagnostic.record({
        event: 'request_started',
        layer: 'browser',
        timeZone,
        selectionId: diagnostic.selectionId,
        correlationId: diagnostic.correlationId,
        attemptId,
        requestId,
        attemptNumber
      });
      let response: Response;
      try {
        response = await fetch('/api/calendar/read', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-tend-calendar-request-id': requestId,
            'x-tend-calendar-correlation-id': diagnostic.correlationId,
            'x-tend-calendar-attempt-id': attemptId
          },
          body: JSON.stringify({
            source,
            now,
            rangeStart: range.start,
            rangeEnd: range.end,
            timeZone
          }),
          signal: requestController.signal
        });
      } catch (error) {
        const durationMs = Math.max(0, Date.now() - attemptStartedAt);
        if (signal.aborted) {
          diagnostic.record({
            event: 'request_cancelled',
            layer: 'browser',
            timeZone,
            selectionId: diagnostic.selectionId,
            correlationId: diagnostic.correlationId,
            attemptId,
            requestId,
            attemptNumber,
            durationMs
          });
          throw error;
        }
        if (timedOut) {
          diagnostic.record({
            event: 'request_timeout',
            layer: 'browser',
            timeZone,
            selectionId: diagnostic.selectionId,
            correlationId: diagnostic.correlationId,
            attemptId,
            requestId,
            attemptNumber,
            durationMs,
            errorCode: 'reader-timeout'
          });
          throw new CalendarReadError('reader-timeout', undefined, undefined, undefined, undefined, undefined, requestId);
        }
        if (!timedOut && error instanceof TypeError && retries < maximumReaderRetries) {
          diagnostic.record({
            event: 'request_failed',
            layer: 'browser',
            timeZone,
            selectionId: diagnostic.selectionId,
            correlationId: diagnostic.correlationId,
            attemptId,
            requestId,
            attemptNumber,
            durationMs,
            errorCode: 'reader-network-failed'
          });
          retries += 1;
          const delayMs = defaultReaderRetryDelayMs();
          diagnostic.record({
            event: 'retry_scheduled',
            layer: 'browser',
            timeZone,
            selectionId: diagnostic.selectionId,
            correlationId: diagnostic.correlationId,
            attemptId,
            requestId,
            attemptNumber,
            retryAfterSource: 'not-applicable',
            retryDelayMs: delayMs,
            retryDecision: 'bounded-backoff'
          });
          retryStarted = true;
          await waitForReaderRetry(requestController.signal, delayMs);
          if (signal.aborted) {
            diagnostic.record({
              event: 'request_cancelled',
              layer: 'browser',
              timeZone,
              selectionId: diagnostic.selectionId,
              correlationId: diagnostic.correlationId,
              attemptId,
              requestId,
              attemptNumber
            });
            throw new DOMException('Calendar request was cancelled.', 'AbortError');
          }
          if (timedOut) {
            diagnostic.record({
              event: 'request_timeout',
              layer: 'browser',
              timeZone,
              selectionId: diagnostic.selectionId,
              correlationId: diagnostic.correlationId,
              attemptId,
              requestId,
              attemptNumber,
              errorCode: 'reader-timeout'
            });
            throw new CalendarReadError('reader-timeout', undefined, undefined, undefined, undefined, undefined, requestId);
          }
          continue;
        }
        if (error instanceof TypeError) {
          diagnostic.record({
            event: 'request_failed',
            layer: 'browser',
            timeZone,
            selectionId: diagnostic.selectionId,
            correlationId: diagnostic.correlationId,
            attemptId,
            requestId,
            attemptNumber,
            durationMs,
            errorCode: 'reader-network-failed'
          });
          if (retries >= maximumReaderRetries) {
            diagnostic.record({
              event: 'retry_exhausted',
              layer: 'browser',
              timeZone,
              selectionId: diagnostic.selectionId,
              correlationId: diagnostic.correlationId,
              attemptId,
              requestId,
              attemptNumber,
              retryAfterSource: 'not-applicable',
              retryDecision: 'exhausted'
            });
          }
        }
        throw new CalendarReadError(
          'reader-network-failed',
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          requestId
        );
      }

      const cloudflareRayId = getCloudflareRayId(response);
      const responseRequestId = getCalendarRequestId(response) ?? requestId;
      const responseDurationMs = Math.max(0, Date.now() - attemptStartedAt);
      let result: unknown;
      try {
        result = await response.json();
      } catch {
        if (signal.aborted) {
          diagnostic.record({
            event: 'request_cancelled',
            layer: 'browser',
            timeZone,
            selectionId: diagnostic.selectionId,
            correlationId: diagnostic.correlationId,
            attemptId,
            requestId: responseRequestId,
            attemptNumber,
            durationMs: responseDurationMs,
            browserHttpStatus: response.status,
            rayId: cloudflareRayId
          });
          throw new DOMException('Calendar request was cancelled.', 'AbortError');
        }
        if (timedOut) {
          diagnostic.record({
            event: 'request_timeout',
            layer: 'browser',
            timeZone,
            selectionId: diagnostic.selectionId,
            correlationId: diagnostic.correlationId,
            attemptId,
            requestId: responseRequestId,
            attemptNumber,
            durationMs: responseDurationMs,
            browserHttpStatus: response.status,
            rayId: cloudflareRayId,
            errorCode: 'reader-timeout'
          });
          throw new CalendarReadError(
            'reader-timeout', response.status, undefined, undefined, undefined, cloudflareRayId, responseRequestId
          );
        }
        if (retries < maximumReaderRetries && retryableReaderStatus(response.status)) {
          const retry = retryDelay(response);
          if (retry.delayMs !== null) {
            diagnostic.record({
              event: 'request_failed',
              layer: 'browser',
              timeZone,
              selectionId: diagnostic.selectionId,
              correlationId: diagnostic.correlationId,
              attemptId,
              requestId: responseRequestId,
              attemptNumber,
              durationMs: responseDurationMs,
              browserHttpStatus: response.status,
              rayId: cloudflareRayId,
              errorCode: 'reader-response-invalid'
            });
            diagnostic.record({
              event: 'retry_scheduled',
              layer: 'browser',
              timeZone,
              selectionId: diagnostic.selectionId,
              correlationId: diagnostic.correlationId,
              attemptId,
              requestId: responseRequestId,
              attemptNumber,
              retryAfterSource: retry.source,
              retryAfterDelayMs: retry.retryAfterDelayMs,
              retryDelayMs: retry.delayMs,
              retryDecision: retry.source === 'missing' || retry.source === 'malformed'
                ? 'bounded-backoff'
                : 'scheduled'
            });
            retries += 1;
            retryStarted = true;
            await waitForReaderRetry(requestController.signal, retry.delayMs);
            if (signal.aborted) {
              diagnostic.record({
                event: 'request_cancelled',
                layer: 'browser',
                timeZone,
                selectionId: diagnostic.selectionId,
                correlationId: diagnostic.correlationId,
                attemptId,
                requestId: responseRequestId,
                attemptNumber,
                browserHttpStatus: response.status,
                rayId: cloudflareRayId
              });
              throw new DOMException('Calendar request was cancelled.', 'AbortError');
            }
            if (timedOut) {
              diagnostic.record({
                event: 'request_timeout',
                layer: 'browser',
                timeZone,
                selectionId: diagnostic.selectionId,
                correlationId: diagnostic.correlationId,
                attemptId,
                requestId: responseRequestId,
                attemptNumber,
                browserHttpStatus: response.status,
                rayId: cloudflareRayId,
                errorCode: 'reader-timeout'
              });
              throw new CalendarReadError(
                'reader-timeout', undefined, undefined, undefined, undefined, cloudflareRayId, responseRequestId
              );
            }
            continue;
          }
          diagnostic.record({
            event: 'retry_skipped',
            layer: 'browser',
            timeZone,
            selectionId: diagnostic.selectionId,
            correlationId: diagnostic.correlationId,
            attemptId,
            requestId: responseRequestId,
            attemptNumber,
            browserHttpStatus: response.status,
            rayId: cloudflareRayId,
            retryAfterSource: retry.source,
            retryAfterDelayMs: retry.retryAfterDelayMs,
            retryDecision: 'skipped-over-limit'
          });
        }
        diagnostic.record({
          event: 'request_failed',
          layer: 'browser',
          timeZone,
          selectionId: diagnostic.selectionId,
          correlationId: diagnostic.correlationId,
          attemptId,
          requestId: responseRequestId,
          attemptNumber,
          durationMs: responseDurationMs,
          browserHttpStatus: response.status,
          rayId: cloudflareRayId,
          errorCode: response.ok ? 'reader-response-invalid' : 'reader-http-failed'
        });
        if (retries >= maximumReaderRetries && retryableReaderStatus(response.status)) {
          diagnostic.record({
            event: 'retry_exhausted',
            layer: 'browser',
            timeZone,
            selectionId: diagnostic.selectionId,
            correlationId: diagnostic.correlationId,
            attemptId,
            requestId: responseRequestId,
            attemptNumber,
            browserHttpStatus: response.status,
            retryDecision: 'exhausted'
          });
        }
        throw new CalendarReadError(
          response.ok ? 'reader-response-invalid' : 'reader-http-failed',
          response.status,
          undefined,
          undefined,
          undefined,
          cloudflareRayId,
          responseRequestId
        );
      }
      if (!response.ok) {
        const code = result && typeof result === 'object' && 'code' in result && isCalendarReadFailureCode(result.code)
          ? result.code
          : 'reader-http-failed';
        const upstreamStatus = upstreamStatusFrom(result);
        const feedBytes = result && typeof result === 'object' && 'feedBytes' in result
          && typeof result.feedBytes === 'number'
          && Number.isSafeInteger(result.feedBytes)
          && result.feedBytes >= 0
          ? result.feedBytes
          : undefined;
        const limitBytes = result && typeof result === 'object' && 'limitBytes' in result
          && typeof result.limitBytes === 'number'
          && Number.isSafeInteger(result.limitBytes)
          && result.limitBytes > 0
          ? result.limitBytes
          : undefined;
        const authenticationFailure = upstreamStatus === 401 || upstreamStatus === 403;
        if (!authenticationFailure && retries < maximumReaderRetries && retryableReaderStatus(response.status)) {
          const retry = retryDelay(response);
          if (retry.delayMs !== null) {
            diagnostic.record({
              event: 'request_failed',
              layer: 'browser',
              timeZone,
              selectionId: diagnostic.selectionId,
              correlationId: diagnostic.correlationId,
              attemptId,
              requestId: responseRequestId,
              attemptNumber,
              durationMs: responseDurationMs,
              browserHttpStatus: response.status,
              upstreamHttpStatus: upstreamStatus,
              rayId: cloudflareRayId,
              errorCode: code
            });
            diagnostic.record({
              event: 'retry_scheduled',
              layer: 'browser',
              timeZone,
              selectionId: diagnostic.selectionId,
              correlationId: diagnostic.correlationId,
              attemptId,
              requestId: responseRequestId,
              attemptNumber,
              browserHttpStatus: response.status,
              upstreamHttpStatus: upstreamStatus,
              retryAfterSource: retry.source,
              retryAfterDelayMs: retry.retryAfterDelayMs,
              retryDelayMs: retry.delayMs,
              retryDecision: retry.source === 'missing' || retry.source === 'malformed'
                ? 'bounded-backoff'
                : 'scheduled'
            });
            retries += 1;
            retryStarted = true;
            await waitForReaderRetry(requestController.signal, retry.delayMs);
            if (signal.aborted) {
              diagnostic.record({
                event: 'request_cancelled',
                layer: 'browser',
                timeZone,
                selectionId: diagnostic.selectionId,
                correlationId: diagnostic.correlationId,
                attemptId,
                requestId: responseRequestId,
                attemptNumber,
                browserHttpStatus: response.status,
                upstreamHttpStatus: upstreamStatus,
                rayId: cloudflareRayId
              });
              throw new DOMException('Calendar request was cancelled.', 'AbortError');
            }
            if (timedOut) {
              diagnostic.record({
                event: 'request_timeout',
                layer: 'browser',
                timeZone,
                selectionId: diagnostic.selectionId,
                correlationId: diagnostic.correlationId,
                attemptId,
                requestId: responseRequestId,
                attemptNumber,
                browserHttpStatus: response.status,
                upstreamHttpStatus: upstreamStatus,
                rayId: cloudflareRayId,
                errorCode: 'reader-timeout'
              });
              throw new CalendarReadError(
                'reader-timeout', undefined, undefined, undefined, undefined, cloudflareRayId, responseRequestId
              );
            }
            continue;
          }
          diagnostic.record({
            event: 'retry_skipped',
            layer: 'browser',
            timeZone,
            selectionId: diagnostic.selectionId,
            correlationId: diagnostic.correlationId,
            attemptId,
            requestId: responseRequestId,
            attemptNumber,
            browserHttpStatus: response.status,
            upstreamHttpStatus: upstreamStatus,
            rayId: cloudflareRayId,
            retryAfterSource: retry.source,
            retryAfterDelayMs: retry.retryAfterDelayMs,
            retryDecision: 'skipped-over-limit'
          });
        } else if (!authenticationFailure && retries >= maximumReaderRetries && retryableReaderStatus(response.status)) {
          diagnostic.record({
            event: 'retry_exhausted',
            layer: 'browser',
            timeZone,
            selectionId: diagnostic.selectionId,
            correlationId: diagnostic.correlationId,
            attemptId,
            requestId: responseRequestId,
            attemptNumber,
            browserHttpStatus: response.status,
            upstreamHttpStatus: upstreamStatus,
            retryDecision: 'exhausted'
          });
        } else if (authenticationFailure && retryableReaderStatus(response.status)) {
          diagnostic.record({
            event: 'retry_skipped',
            layer: 'browser',
            timeZone,
            selectionId: diagnostic.selectionId,
            correlationId: diagnostic.correlationId,
            attemptId,
            requestId: responseRequestId,
            attemptNumber,
            browserHttpStatus: response.status,
            upstreamHttpStatus: upstreamStatus,
            rayId: cloudflareRayId,
            retryAfterSource: 'not-applicable',
            retryDecision: 'not-retried'
          });
        }
        diagnostic.record({
          event: 'request_failed',
          layer: 'browser',
          timeZone,
          selectionId: diagnostic.selectionId,
          correlationId: diagnostic.correlationId,
          attemptId,
          requestId: responseRequestId,
          attemptNumber,
          durationMs: responseDurationMs,
          browserHttpStatus: response.status,
          upstreamHttpStatus: upstreamStatus,
          rayId: cloudflareRayId,
          errorCode: code
        });
        throw new CalendarReadError(
          code,
          response.status,
          upstreamStatus,
          feedBytes,
          limitBytes,
          cloudflareRayId,
          responseRequestId
        );
      }
      if (!result
        || typeof result !== 'object'
        || !('events' in result)
        || !Array.isArray(result.events)
        || !result.events.every(isCalendarEvent)
        || !('issueCount' in result)
        || typeof result.issueCount !== 'number'
        || !Number.isSafeInteger(result.issueCount)
        || result.issueCount < 0) {
          diagnostic.record({
            event: 'request_failed',
            layer: 'browser',
            timeZone,
            selectionId: diagnostic.selectionId,
            correlationId: diagnostic.correlationId,
            attemptId,
            requestId: responseRequestId,
            attemptNumber,
            durationMs: responseDurationMs,
            browserHttpStatus: response.status,
            rayId: cloudflareRayId,
            errorCode: 'reader-response-invalid'
          });
        throw new CalendarReadError(
          'reader-response-invalid',
          response.status,
          undefined,
          undefined,
          undefined,
          cloudflareRayId,
          responseRequestId
        );
      }
      diagnostic.record({
        event: 'request_completed',
        layer: 'browser',
        timeZone,
        selectionId: diagnostic.selectionId,
        correlationId: diagnostic.correlationId,
        attemptId,
        requestId: responseRequestId,
        attemptNumber,
        durationMs: responseDurationMs,
        browserHttpStatus: response.status,
        rayId: cloudflareRayId
      });
      return { events: result.events, issueCount: result.issueCount };
    }
  } finally {
    clearTimeout(timeoutId);
    signal.removeEventListener('abort', abortForLifecycle);
  }
}

function failureDiagnostic(
  failure: Pick<CalendarReaderState['failures'][number], 'code' | 'httpStatus' | 'cloudflareRayId' | 'requestId'>
): string {
  return [
    `Code: ${failure.code}`,
    ...(failure.httpStatus === undefined ? [] : [`HTTP ${failure.httpStatus}`]),
    ...(failure.cloudflareRayId ? [`Ray ID: ${failure.cloudflareRayId}`] : []),
    ...(failure.requestId ? [`Request ID: ${failure.requestId}`] : [])
  ].join(' · ');
}

function formatLastUpdatedAt(timestamp: number): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short'
  }).format(timestamp);
}

function formatAge(timestamp: number, now: number): string {
  const minutes = Math.max(0, Math.floor((now - timestamp) / 60_000));
  if (minutes === 0) return 'just now';
  if (minutes === 1) return '1 minute ago';
  if (minutes < 60) return `${minutes} minutes ago`;
  const hours = Math.floor(minutes / 60);
  if (hours === 1) return '1 hour ago';
  if (hours < 24) return `${hours} hours ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? '1 day ago' : `${days} days ago`;
}

function calendarQueryScope(queryKey: string | null): {
  sourceIds: string[];
  timeZone: string;
  rangeStart: number;
  rangeEnd: number;
} | undefined {
  if (!queryKey) return undefined;
  try {
    const value: unknown = JSON.parse(queryKey);
    if (!value || typeof value !== 'object') return undefined;
    const query = value as Record<string, unknown>;
    if (!Array.isArray(query.sources)
      || !query.sources.every(source =>
        Array.isArray(source)
        && typeof source[0] === 'string'
        && typeof source[1] === 'string'
        && typeof source[2] === 'string'
      )
      || typeof query.timeZone !== 'string'
      || typeof query.rangeStart !== 'number'
      || typeof query.rangeEnd !== 'number') {
      return undefined;
    }
    return {
      sourceIds: query.sources.map(source => source[0] as string).sort(),
      timeZone: query.timeZone,
      rangeStart: query.rangeStart,
      rangeEnd: query.rangeEnd
    };
  } catch {
    return undefined;
  }
}

export function CalendarAgendaSection({
  sources,
  timeZone,
  readerEnabled,
  showCalendarEvents,
  sourcesLoading,
  people,
  personDetails,
  peopleGroups,
  onPersonSelect,
  onOpenSetup,
  onEventsChange
}: {
  sources: readonly CalendarSource[];
  timeZone: string;
  readerEnabled: boolean;
  showCalendarEvents: boolean;
  sourcesLoading: boolean;
  people: readonly PersonPreview[];
  personDetails: readonly PersonDetails[];
  peopleGroups: readonly PersonPickerGroup[];
  onPersonSelect: (personId: PersonId) => void;
  onOpenSetup?: () => void;
  onEventsChange?: (events: readonly CalendarEvent[]) => void;
}) {
  const [retryCount, setRetryCount] = useState(0);
  const [calendarErrorDetailsOpen, setCalendarErrorDetailsOpen] = useState(false);
  const [selectedRange, setSelectedRange] = useState<CalendarRange>('today');
  const [diagnosticEntries, setDiagnosticEntries] = useState<CalendarDiagnosticEntry[]>([]);
  const [diagnosticsStorageUnavailable, setDiagnosticsStorageUnavailable] = useState(false);
  const [diagnosticsActionMessage, setDiagnosticsActionMessage] = useState('');
  const selectionAliases = useRef(new Map<string, string>());
  const [state, setState] = useState<CalendarReaderState>({
    kind: 'idle',
    events: [],
    failures: [],
    issueCount: 0,
    queryKey: null,
    lastUpdatedAt: null
  });
  const stateRef = useRef(state);
  stateRef.current = state;
  const recordDiagnostic = useCallback((input: CalendarDiagnosticInput) => {
    try {
      const result = appendCalendarDiagnostic(input);
      setDiagnosticEntries(result.entries);
      setDiagnosticsStorageUnavailable(result.status === 'unavailable');
    } catch {
      setDiagnosticsStorageUnavailable(true);
    }
  }, []);
  const now = useCurrentInstant().getTime();
  const calendarErrorDetailsId = useId();
  const enabledSources = useMemo(
    () => sources.filter(source => source.enabled !== false),
    [sources]
  );

  useEffect(() => {
    const result = readCalendarDiagnostics();
    setDiagnosticEntries(result.entries);
    setDiagnosticsStorageUnavailable(result.status === 'unavailable');
    if (result.status === 'recovered') {
      setDiagnosticsActionMessage('Unreadable diagnostic history was cleared.');
    }
  }, []);

  useEffect(() => {
    onEventsChange?.(
      showCalendarEvents && !sourcesLoading && readerEnabled
        ? selectCalendarEventsFromEnabledSources(state.events, enabledSources)
        : []
    );
  }, [enabledSources, onEventsChange, readerEnabled, showCalendarEvents, sourcesLoading, state.events]);

  useEffect(() => {
    if (!showCalendarEvents || sourcesLoading || !readerEnabled || enabledSources.length === 0) {
      setState({
        kind: 'ready',
        events: [],
        failures: [],
        issueCount: 0,
        queryKey: null,
        lastUpdatedAt: null
      });
      return;
    }

    const controller = new AbortController();
    const now = Date.now();
    const coverage = getCalendarRangeWindow('month', now, timeZone);
    const queryKey = JSON.stringify({
      sources: enabledSources.map(source => [source.id, source.name, source.url]),
      timeZone,
      rangeStart: coverage.start,
      rangeEnd: coverage.end
    });
    const selectionKey = JSON.stringify(enabledSources.map(source => source.id).sort());
    let selectionId = selectionAliases.current.get(selectionKey);
    if (!selectionId) {
      selectionId = `cal_${createCalendarRequestId().replaceAll('-', '')}`;
      selectionAliases.current.set(selectionKey, selectionId);
    }
    const correlationId = createCalendarRequestId();
    const previousState = stateRef.current;
    const previousScope = calendarQueryScope(previousState.queryKey);
    const selectionScopeMatched = previousScope !== undefined
      && JSON.stringify(previousScope.sourceIds) === selectionKey;
    const timeZoneScopeMatched = previousScope?.timeZone === timeZone;
    const coverageScopeMatched = previousScope?.rangeStart === coverage.start
      && previousScope.rangeEnd === coverage.end;
    const cacheScopeMatched = previousState.queryKey === queryKey && previousState.lastUpdatedAt !== null;
    const cacheAgeMs = previousState.lastUpdatedAt !== null
      ? Math.max(0, now - previousState.lastUpdatedAt)
      : undefined;
    recordDiagnostic({
      event: 'cache_checked',
      layer: 'cache',
      timeZone,
      selectionId,
      correlationId,
      cacheScopeMatched,
      selectionScopeMatched,
      timeZoneScopeMatched,
      coverageScopeMatched,
      ...(cacheAgeMs !== undefined ? { cacheAgeMs } : {})
    });
    if (cacheScopeMatched) {
      recordDiagnostic({
        event: 'cache_used',
        layer: 'cache',
        timeZone,
        selectionId,
        correlationId,
        cacheScopeMatched: true,
        selectionScopeMatched,
        timeZoneScopeMatched,
        coverageScopeMatched,
        ...(cacheAgeMs !== undefined ? { cacheAgeMs } : {})
      });
    }
    setState(previous => ({
      kind: 'loading',
      events: previous.queryKey === queryKey ? previous.events : [],
      failures: [],
      issueCount: previous.queryKey === queryKey ? previous.issueCount : 0,
      queryKey,
      lastUpdatedAt: previous.queryKey === queryKey ? previous.lastUpdatedAt : null
    }));
    void Promise.all(enabledSources.map(async source => {
      try {
        return {
          source,
          result: await loadSource(source, now, coverage, timeZone, controller.signal, {
            correlationId,
            selectionId,
            record: recordDiagnostic
          }),
          error: null
        };
      } catch (error) {
        if (!(error instanceof CalendarReadError)
          && !(error instanceof DOMException && error.name === 'AbortError')
          && !controller.signal.aborted) {
          recordDiagnostic({
            event: 'request_failed',
            layer: 'browser',
            timeZone,
            selectionId,
            correlationId,
            errorCode: 'reader-unavailable'
          });
        }
        return {
          source,
          result: null,
          error: error instanceof CalendarReadError
            ? {
              code: error.code,
              httpStatus: error.httpStatus,
              upstreamStatus: error.upstreamStatus,
              feedBytes: error.feedBytes,
              limitBytes: error.limitBytes,
              cloudflareRayId: error.cloudflareRayId,
              requestId: error.requestId
            }
            : { code: 'reader-unavailable' as const }
        };
      }
    })).then(results => {
      if (controller.signal.aborted) {
        recordDiagnostic({
          event: 'obsolete_result_rejected',
          layer: 'browser',
          timeZone,
          selectionId,
          correlationId,
          durationMs: Math.max(0, Date.now() - now)
        });
        return;
      }
      const failures = results
        .filter(result => result.result === null)
        .map(result => ({
          sourceName: result.source.name,
          code: result.error?.code ?? 'reader-unavailable',
          ...(result.error?.httpStatus !== undefined ? { httpStatus: result.error.httpStatus } : {}),
          ...(result.error?.upstreamStatus ? { upstreamStatus: result.error.upstreamStatus } : {}),
          ...(result.error?.feedBytes !== undefined ? { feedBytes: result.error.feedBytes } : {}),
          ...(result.error?.limitBytes !== undefined ? { limitBytes: result.error.limitBytes } : {}),
          ...(result.error?.cloudflareRayId ? { cloudflareRayId: result.error.cloudflareRayId } : {}),
          ...(result.error?.requestId ? { requestId: result.error.requestId } : {})
        }));
      const events = results.flatMap(result => result.result?.events ?? [])
        .sort((left, right) => left.startsAt - right.startsAt);
      const issueCount = results.reduce((count, result) => count + (result.result?.issueCount ?? 0), 0);
      setState({
        kind: events.length > 0 || failures.length === 0 ? 'ready' : 'error',
        events,
        failures,
        issueCount,
        queryKey,
        lastUpdatedAt: results.some(result => result.result !== null) ? Date.now() : null
      });
    });

    return () => controller.abort();
  }, [enabledSources, readerEnabled, recordDiagnostic, retryCount, showCalendarEvents, sourcesLoading, timeZone]);

  const hasConfiguredSources = sources.length > 0;
  const hasEnabledSources = enabledSources.length > 0;
  const canDisplayCalendarEvents = showCalendarEvents
    && !sourcesLoading
    && readerEnabled
    && hasEnabledSources;
  const busy = canDisplayCalendarEvents
    && (state.kind === 'idle' || state.kind === 'loading');
  const selectedWindow = getCalendarRangeWindow(selectedRange, now, timeZone);
  const visibleEvents = useMemo(
    () => canDisplayCalendarEvents
      ? selectCalendarEventsFromEnabledSources(
        selectCalendarEventsForRange(state.events, selectedWindow),
        enabledSources
      )
      : [],
    [canDisplayCalendarEvents, enabledSources, selectedWindow.start, selectedWindow.end, state.events]
  );
  const today = calendarLocalDateKey(now, timeZone);
  const rangeEndDate = calendarLocalDateKey(selectedWindow.end - 1, timeZone);
  const visibleOccasions = useMemo(
    () => selectUpcomingPersonOccasions(
      people,
      personDetails,
      peopleGroups,
      today,
      rangeEndDate
    ),
    [people, personDetails, peopleGroups, rangeEndDate, today]
  );
  const peopleById = useMemo(
    () => new Map(people.map(person => [person.id, person])),
    [people]
  );
  const agendaItems = useMemo(() => {
    const items = [
      ...visibleOccasions.map((occasion, order) => ({
        kind: 'occasion' as const,
        key: occasion.id,
        date: occasion.occurrenceDate,
        allDay: true,
        order,
        occasion
      })),
      ...visibleEvents.map((event, order) => ({
        kind: 'event' as const,
        key: `${event.sourceId}:${event.id}`,
        date: calendarLocalDateKey(event.startsAt, timeZone),
        allDay: event.allDay,
        order,
        event
      }))
    ];
    return items.sort((left, right) =>
      left.date.localeCompare(right.date)
      || (left.allDay === right.allDay ? 0 : left.allDay ? -1 : 1)
      || left.order - right.order
    );
  }, [timeZone, visibleEvents, visibleOccasions]);
  const rangeLabel = formatCalendarRangeLabel(selectedRange, selectedWindow, timeZone);
  const statusContent = sourcesLoading
    ? {
      title: 'Loading calendar sources…',
      description: ''
    }
    : hasConfiguredSources && !hasEnabledSources
      ? {
        title: 'No calendars are enabled',
        description: 'Manage saved calendars to choose which events appear.',
        action: 'Manage calendars'
      }
      : !showCalendarEvents
        ? null
        : hasEnabledSources && !readerEnabled
          ? {
            title: 'Calendar events are unavailable',
            description: 'Calendar reading is available only in the isolated local preview.'
          }
          : busy
            ? {
              title: 'Loading calendar events…',
              description: ''
            }
            : state.kind === 'error'
              ? {
                title: 'Calendar events could not be loaded.',
                description: failureDescription(state.failures[0] ?? { code: 'reader-unavailable' })
              }
              : null;
  const canShowEmptyState = agendaItems.length === 0
    && !busy
    && !sourcesLoading
    && state.kind !== 'error'
    && state.failures.length === 0
    && state.issueCount === 0
    && !(showCalendarEvents && hasEnabledSources && !readerEnabled);
  const emptyLabel = showCalendarEvents
    ? 'No upcoming occasions or calendar events in this range.'
    : 'No upcoming occasions in this range.';

  return (
    <section className="today-calendar-section" aria-labelledby="coming-up-heading">
      <div className="sectiontitle calendar-section-title">
        <div className="calendar-heading-row">
          <h2 id="coming-up-heading" className="today-plan__heading">Coming Up</h2>
          <div className="calendar-range-control" role="group" aria-label="Coming Up date range">
            {([
              ['today', 'Today'],
              ['week', 'Week'],
              ['month', 'Month']
            ] as const).map(([range, label]) => (
              <button
                type="button"
                className="calendar-range-control__button"
                aria-label={label}
                aria-pressed={selectedRange === range}
                title={label}
                key={range}
                onClick={() => setSelectedRange(range)}
              >
                {range === 'today'
                  ? <CalendarTodayIcon />
                  : range === 'week'
                    ? <CalendarWeekIcon />
                    : <CalendarMonthIcon />}
              </button>
            ))}
          </div>
        </div>
        <p className="calendar-range-label" aria-live="polite">{rangeLabel}</p>
      </div>
      <div className="calendar-agenda-content" aria-busy={busy || sourcesLoading}>
        {agendaItems.length > 0 && (
          <ol className="calendar-events" aria-label={`Coming Up items for ${selectedRange}`}>
            {agendaItems.map(item => item.kind === 'occasion'
              ? (
                <CalendarEventRow
                  key={item.key}
                  occasion={item.occasion}
                  person={peopleById.get(item.occasion.personIds[0]!)}
                  now={now}
                  timeZone={timeZone}
                  onPersonSelect={onPersonSelect}
                />
              )
              : (
                <CalendarEventRow
                  key={item.key}
                  event={item.event}
                  now={now}
                  timeZone={timeZone}
                />
              ))}
          </ol>
        )}
        {canShowEmptyState && (
          <p className="empty calendar-agenda-empty" role="status" aria-live="polite">
            {emptyLabel}
          </p>
        )}
        {statusContent && !(busy && visibleEvents.length > 0) && (
          <div
            className={`calendar-event calendar-event--status${busy ? ' calendar-event--loading' : ''}`}
            role="status"
            aria-live="polite"
          >
            <span className="calendar-event__date-tile calendar-event__date-tile--status" aria-hidden="true">
              <CalendarOutlineIcon />
            </span>
            <span className="calendar-event__details">
              {busy
                ? <span className="calendar-event__loading-label">{statusContent.title}</span>
                : state.kind === 'error' ? null : <strong>{statusContent.title}</strong>}
              {statusContent.description && state.kind !== 'error' && (
                <span className="calendar-event__date-time">{statusContent.description}</span>
              )}
              {state.kind === 'error' && state.failures[0] && (
                <span className="calendar-event__status-heading">
                  <strong>{statusContent.title}</strong>
                  <HealthScoreInfoButton
                    label="Calendar error details"
                    expanded={calendarErrorDetailsOpen}
                    controls={calendarErrorDetailsId}
                    className="calendar-error-details-trigger"
                    onClick={() => setCalendarErrorDetailsOpen(true)}
                  />
                </span>
              )}
              {'action' in statusContent && onOpenSetup && (
                <button
                  type="button"
                  className="btn mini ghost calendar-manage-button"
                  onClick={onOpenSetup}
                >
                  {statusContent.action}
                </button>
              )}
              {state.kind === 'error' && (
                <button
                  type="button"
                  className="btn mini ghost calendar-retry-button"
                  onClick={() => setRetryCount(count => count + 1)}
                >
                  Retry
                </button>
              )}
            </span>
          </div>
        )}
        {calendarErrorDetailsOpen && state.failures[0] && (
          <CalendarErrorDetailsDialog
            id={calendarErrorDetailsId}
            failure={state.failures[0]}
            onClose={() => setCalendarErrorDetailsOpen(false)}
            diagnosticEntries={diagnosticEntries}
            diagnosticsStorageUnavailable={diagnosticsStorageUnavailable}
            diagnosticsActionMessage={diagnosticsActionMessage}
            onExport={() => {
              const error = downloadText(
                'tend-calendar-diagnostics.txt',
                formatCalendarDiagnosticsExport(diagnosticEntries),
                'text/plain;charset=utf-8'
              );
              setDiagnosticsActionMessage(error ?? 'Calendar diagnostics exported.');
            }}
            onClear={() => {
              const result = clearCalendarDiagnostics();
              setDiagnosticEntries(result.entries);
              setDiagnosticsStorageUnavailable(result.status === 'unavailable');
              setDiagnosticsActionMessage(result.status === 'unavailable'
                ? 'Diagnostics could not be cleared because local storage is unavailable.'
                : 'Calendar diagnostics cleared.');
            }}
          />
        )}
        {busy && visibleEvents.length > 0 && state.lastUpdatedAt !== null && (
          <p className="calendar-updating" role="status" aria-live="polite">
            Showing stale events · last updated {formatAge(state.lastUpdatedAt, now)}
            {' '}({formatLastUpdatedAt(state.lastUpdatedAt)}) while updating.
          </p>
        )}
        {showCalendarEvents && state.issueCount > 0 && (
          <p className="calendar-feed-issue" role="status">
            Some calendar entries could not be read.
          </p>
        )}
        {showCalendarEvents && state.failures.length > 0 && state.kind !== 'error' && (
          <div className="calendar-partial-failure" role="status">
            <p className="calendar-feed-failure calendar-feed-failure--partial">
              Some calendars could not be loaded.
            </p>
            <HealthScoreInfoButton
              label="Calendar error details"
              expanded={calendarErrorDetailsOpen}
              controls={calendarErrorDetailsId}
              className="calendar-error-details-trigger"
              onClick={() => setCalendarErrorDetailsOpen(true)}
            />
            {state.failures[0] && (
              <span className="calendar-feed-diagnostic">
                {failureDiagnostic(state.failures[0])}
              </span>
            )}
            <button
              type="button"
              className="btn mini ghost calendar-retry-button"
              onClick={() => setRetryCount(count => count + 1)}
            >
              Retry calendars
            </button>
          </div>
        )}
        {!sourcesLoading && !hasConfiguredSources && onOpenSetup && (
          <button type="button" className="calendar-add-card" onClick={onOpenSetup}>
            <CalendarOutlineIcon />
            <span>
              <strong>Add calendars</strong>
              <span>Connect a calendar to see events here.</span>
            </span>
          </button>
        )}
      </div>
    </section>
  );
}

function CalendarErrorDetailsDialog({
  id,
  failure,
  onClose,
  diagnosticEntries,
  diagnosticsStorageUnavailable,
  diagnosticsActionMessage,
  onExport,
  onClear
}: {
  id: string;
  failure: CalendarReaderState['failures'][number];
  onClose: () => void;
  diagnosticEntries: readonly CalendarDiagnosticEntry[];
  diagnosticsStorageUnavailable: boolean;
  diagnosticsActionMessage: string;
  onExport: () => void;
  onClear: () => void;
}) {
  const titleId = `${id}-title`;
  return (
    <MoneyGoalDialog
      title="Calendar error details"
      labelledBy={titleId}
      titleId={titleId}
      dialogId={id}
      initialFocusId={titleId}
      closeLabel="Close Calendar error details"
      closeOnEscape
      stopEscapePropagation
      trapFocus
      portalToBody
      scrollableBody
      dialogClassName="calendar-error-details-dialog"
      bodyClassName="calendar-error-details"
      onClose={onClose}
    >
      <p>{failureDescription(failure)}</p>
      <dl className="calendar-error-details__diagnostics">
        <div>
          <dt>Error code</dt>
          <dd>{failure.code}</dd>
        </div>
        {failure.httpStatus !== undefined && (
          <div>
            <dt>HTTP status</dt>
            <dd>{failure.httpStatus}</dd>
          </div>
        )}
        {failure.upstreamStatus !== undefined && failure.upstreamStatus !== failure.httpStatus && (
          <div>
            <dt>Calendar server HTTP status</dt>
            <dd>{failure.upstreamStatus}</dd>
          </div>
        )}
        {failure.cloudflareRayId && (
          <div>
            <dt>Cloudflare Ray ID</dt>
            <dd>{failure.cloudflareRayId}</dd>
          </div>
        )}
        {failure.requestId && (
          <div>
            <dt>Request ID</dt>
            <dd>{failure.requestId}</dd>
          </div>
        )}
      </dl>
      <section className="calendar-error-details__history" aria-label="Recent Calendar diagnostics">
        <h3>Recent technical timeline</h3>
        {diagnosticEntries.length === 0
          ? <p>No diagnostic events recorded.</p>
          : (
            <ol>
              {diagnosticEntries.slice(-6).reverse().map((entry, index) => (
                <li key={`${entry.timestamp}-${entry.event}-${index}`}>
                  <time dateTime={entry.timestamp}>
                    {new Intl.DateTimeFormat(undefined, {
                      hour: 'numeric',
                      minute: '2-digit',
                      timeZone: entry.timeZone === 'unknown' ? undefined : entry.timeZone
                    }).format(new Date(entry.timestamp))}
                  </time>
                  <span>{entry.event.replaceAll('_', ' ')} · {entry.layer}</span>
                  {entry.browserHttpStatus !== undefined && <span>HTTP {entry.browserHttpStatus}</span>}
                  {entry.errorCode && <span>{entry.errorCode}</span>}
                </li>
              ))}
            </ol>
          )}
        <p>Technical diagnostics stay on this device unless exported. Exported logs contain no calendar events.</p>
        {diagnosticsStorageUnavailable && (
          <p role="status">Local diagnostics storage is unavailable; Calendar loading is unaffected.</p>
        )}
        {diagnosticsActionMessage && <p role="status">{diagnosticsActionMessage}</p>}
        <div className="calendar-error-details__actions">
          <button type="button" className="btn mini ghost" onClick={onExport}>
            Export calendar diagnostics
          </button>
          <button type="button" className="btn mini ghost" onClick={onClear}>
            Clear diagnostics
          </button>
        </div>
      </section>
    </MoneyGoalDialog>
  );
}
