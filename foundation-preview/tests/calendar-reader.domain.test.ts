import { describe, expect, it, vi } from 'vitest';
import { onRequest } from '../functions/api/calendar/read.ts';
import { handleCalendarRead } from '../src/domain/calendar-reader.ts';

const now = Date.UTC(2026, 10, 14, 12);
const source = {
  id: 'calendar-source-fixture',
  name: 'Synthetic fixture',
  url: 'webcal://p123-caldav.icloud.com/published/fixture'
};
const feed = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'PRODID:-//Tend//Synthetic Test//EN',
  'BEGIN:VEVENT',
  'UID:synthetic-event@test.invalid',
  'DTSTART:20261114T130000Z',
  'DTEND:20261114T140000Z',
  'SUMMARY:Synthetic event',
  'END:VEVENT',
  'END:VCALENDAR',
  ''
].join('\r\n');

function request(
  body: unknown,
  options: {
    origin?: string;
    method?: string;
    contentType?: string;
    requestId?: string;
    correlationId?: string;
    attemptId?: string;
  } = {}
): Request {
  const init: RequestInit = {
    method: options.method ?? 'POST',
    headers: {
      ...(options.origin ? { origin: options.origin } : { origin: 'https://tendwhatmatters.com' }),
      'content-type': options.contentType ?? 'application/json',
      ...(options.requestId ? { 'x-tend-calendar-request-id': options.requestId } : {}),
      ...(options.correlationId ? { 'x-tend-calendar-correlation-id': options.correlationId } : {}),
      ...(options.attemptId ? { 'x-tend-calendar-attempt-id': options.attemptId } : {})
    }
  };
  if (init.method !== 'GET') init.body = JSON.stringify(body);
  return new Request('https://tendwhatmatters.com/api/calendar/read', init);
}

function validBody(sourceOverride: unknown = source) {
  return {
    source: sourceOverride,
    now,
    rangeStart: now,
    rangeEnd: now + 31 * 86_400_000,
    timeZone: 'UTC'
  };
}

function calendarResponse(body = feed, headers: HeadersInit = {}): Response {
  return new Response(body, {
    status: 200,
    headers: { 'content-type': 'text/calendar; charset=utf-8', ...headers }
  });
}

describe('Cloudflare Pages Calendar reader', () => {
  it('correlates reader logs while identifying the status-observing layer', async () => {
    const requestId = 'c3b19aa7-9e44-4c5f-9f7d-26770998f56a';
    const correlationId = 'd4c20bb8-9f55-4d60-af8e-37881aa067bb';
    const attemptId = 'e5d31cc9-a066-4e71-b09f-48992bb178cc';
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async () => calendarResponse()));

    const response = await onRequest({
      request: request(validBody(), { requestId, correlationId, attemptId })
    });

    expect(response.headers.get('x-tend-calendar-request-id')).toBe(requestId);
    expect(response.headers.get('x-tend-calendar-correlation-id')).toBe(correlationId);
    expect(response.headers.get('x-tend-calendar-attempt-id')).toBe(attemptId);
    const entries = log.mock.calls.map(([entry]) => JSON.parse(String(entry)) as Record<string, unknown>);
    expect(entries.every(entry =>
      entry.requestId === requestId
      && entry.correlationId === correlationId
      && entry.attemptId === attemptId
      && entry.layer === 'reader'
    )).toBe(true);
    expect(entries).toContainEqual(expect.objectContaining({
      stage: 'upstream_fetch',
      substage: 'upstream_response_headers',
      outcome: 'completed',
      statusLayer: 'upstream',
      status: 200
    }));
    expect(entries).toContainEqual(expect.objectContaining({
      stage: 'request_complete',
      statusLayer: 'reader',
      status: 200
    }));
    const upstreamAttempt = entries.find(entry =>
      entry.substage === 'upstream_request' && entry.outcome === 'started'
    );
    expect(upstreamAttempt?.upstreamAttemptId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
    );
  });

  it('processes a larger synthetic feed within the configured feed-size bound', async () => {
    const manyEvents = Array.from({ length: 1_000 }, (_, index) => [
      'BEGIN:VEVENT',
      `UID:synthetic-${index}`,
      'DTSTART:20261114T130000Z',
      'DTEND:20261114T140000Z',
      `SUMMARY:Synthetic event ${index}`,
      'END:VEVENT'
    ].join('\r\n')).join('\r\n');
    const largerFeed = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Tend//Synthetic Test//EN',
      manyEvents,
      'END:VCALENDAR',
      ''
    ].join('\r\n');
    const fetchImpl = vi.fn<typeof fetch>(async () => calendarResponse(largerFeed));
    const response = await handleCalendarRead(request(validBody()), { fetchImpl });
    const result = await response.json() as {
      events: Array<{ title: string }>;
      issueCount: number;
    };

    expect(new TextEncoder().encode(largerFeed).byteLength).toBeLessThan(5 * 1_048_576);
    expect(response.status).toBe(200);
    expect(result.events).toHaveLength(1_000);
    expect(result.issueCount).toBe(0);
  });

  it('parses recurrence and reports malformed entries as sanitized issues', async () => {
    const mixedFeed = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Tend//Synthetic Test//EN',
      'BEGIN:VEVENT',
      'UID:daily-fixture',
      'DTSTART:20261114T130000Z',
      'DTEND:20261114T140000Z',
      'RRULE:FREQ=DAILY;COUNT=4',
      'SUMMARY:Synthetic recurring event',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:malformed-fixture',
      'DTSTART:NOT-A-DATE',
      'SUMMARY:Malformed secret entry',
      'END:VEVENT',
      'END:VCALENDAR',
      ''
    ].join('\r\n');
    const fetchImpl = vi.fn<typeof fetch>(async () => calendarResponse(mixedFeed));
    const response = await handleCalendarRead(request(validBody()), { fetchImpl });
    const responseText = await response.clone().text();
    const result = JSON.parse(responseText) as {
      events: Array<{ title: string }>;
      issueCount: number;
    };

    expect(response.status).toBe(200);
    expect(result.events.map(event => event.title)).toEqual([
      'Synthetic recurring event',
      'Synthetic recurring event',
      'Synthetic recurring event',
      'Synthetic recurring event'
    ]);
    expect(result.issueCount).toBe(1);
    expect(responseText).not.toContain('Malformed secret entry');
  });

  it('parses a synthetic iCalendar feed and normalizes webcal to HTTPS', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => calendarResponse());
    const response = await handleCalendarRead(request(validBody()), { fetchImpl });
    const result = await response.json() as {
      events: Array<{ title: string; sourceId: string; startsAt: number }>;
      issueCount: number;
    };

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(result.issueCount).toBe(0);
    expect(result.events).toEqual([expect.objectContaining({
      title: 'Synthetic event',
      sourceId: source.id,
      startsAt: Date.UTC(2026, 10, 14, 13)
    })]);
    expect(fetchImpl).toHaveBeenCalledOnce();
    const [target, init] = fetchImpl.mock.calls[0]!;
    expect(String(target)).toBe('https://p123-caldav.icloud.com/published/fixture');
    expect(init).toMatchObject({
      method: 'GET',
      redirect: 'manual',
      cache: 'no-store'
    });
  });

  it('maps the Pages Function route to the Calendar API for unsupported methods', async () => {
    const response = await onRequest({
      request: request(null, { method: 'GET' })
    });

    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('POST');
  });

  it('correlates safe stage telemetry without logging feed or event content', async () => {
    const requestId = 'c3b19aa7-9e44-4c5f-9f7d-26770998f56a';
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async () => calendarResponse()));
    const response = await onRequest({
      request: request(validBody(), { requestId })
    });
    const result = await response.json() as { events: unknown[]; issueCount: number };
    const entries = log.mock.calls.map(([entry]) => JSON.parse(String(entry)) as {
      requestId: string;
      stage?: string;
      substage?: string;
      outcome?: string;
      elapsedMs?: number;
      status?: number;
      declaredBytes?: number;
      feedBytes?: number;
      chunkCount?: number;
    });

    expect(response.headers.get('x-tend-calendar-request-id')).toBe(requestId);
    expect(result.events).toHaveLength(1);
    expect(entries.every(entry => entry.requestId === requestId)).toBe(true);
    expect(entries.map(entry => entry.stage)).toEqual(expect.arrayContaining([
      'request_validation',
      'request_body',
      'upstream_fetch',
      'feed_parse',
      'response_serialization',
      'request_complete'
    ]));
    expect(entries).toEqual(expect.arrayContaining([
      expect.objectContaining({
        requestId,
        stage: 'upstream_fetch',
        substage: 'feed_url_prepare',
        outcome: 'started'
      }),
      expect.objectContaining({
        requestId,
        stage: 'upstream_fetch',
        substage: 'feed_url_prepare',
        outcome: 'completed'
      }),
      expect.objectContaining({
        requestId,
        stage: 'upstream_fetch',
        substage: 'upstream_request',
        outcome: 'started'
      }),
      expect.objectContaining({
        requestId,
        stage: 'upstream_fetch',
        substage: 'upstream_request_prepare',
        outcome: 'completed'
      }),
      expect.objectContaining({
        requestId,
        stage: 'upstream_fetch',
        substage: 'upstream_request',
        outcome: 'completed',
        status: 200
      }),
      expect.objectContaining({
        requestId,
        stage: 'upstream_fetch',
        substage: 'upstream_response_headers',
        outcome: 'completed',
        status: 200,
        contentEncoding: 'none',
        calendarContentType: true,
        hasLocationHeader: false
      }),
      expect.objectContaining({
        requestId,
        stage: 'upstream_fetch',
        substage: 'feed_body_read',
        outcome: 'completed',
        feedBytes: new TextEncoder().encode(feed).byteLength,
        chunkCount: expect.any(Number)
      }),
      expect.objectContaining({
        requestId,
        stage: 'upstream_fetch',
        substage: 'feed_buffer_copy',
        outcome: 'completed',
        feedBytes: new TextEncoder().encode(feed).byteLength,
        chunkCount: expect.any(Number)
      }),
      expect.objectContaining({
        requestId,
        stage: 'upstream_fetch',
        substage: 'feed_decode',
        outcome: 'completed'
      })
    ]));
    const elapsedValues = entries.flatMap(entry => entry.elapsedMs === undefined ? [] : [entry.elapsedMs]);
    expect(elapsedValues.every(value => Number.isSafeInteger(value) && value >= 0)).toBe(true);
    expect(entries.find(entry => entry.stage === 'request_complete')).toMatchObject({
      outcome: 'ok',
      status: 200
    });
    expect(entries.find(entry => entry.substage === 'upstream_response_headers'))
      .not.toHaveProperty('declaredBytes');
    const loggedText = log.mock.calls.map(([entry]) => String(entry)).join('\n');
    expect(loggedText).not.toContain('Synthetic event');
    expect(loggedText).not.toContain(source.url);
  });

  it('records bounded feed-read progress without logging calendar content', async () => {
    const requestId = 'c3b19aa7-9e44-4c5f-9f7d-26770998f56a';
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const expandedFeed = feed.replace(
      'END:VEVENT',
      `${Array.from({ length: 60 }, (_, index) => `X-TEST-${index}:ok`).join('\r\n')}\r\nX-PADDING:${'x'.repeat(20_000)}\r\nEND:VEVENT`
    );
    const bytes = new TextEncoder().encode(expandedFeed);
    let offset = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (offset >= bytes.byteLength) {
          controller.close();
          return;
        }
        controller.enqueue(bytes.slice(offset, offset + 1));
        offset += 1;
      }
    });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(stream, {
      headers: {
        'content-type': 'text/calendar',
        'content-length': String(bytes.byteLength)
      }
    })));

    await onRequest({ request: request(validBody(), { requestId }) });

    const entries = log.mock.calls.map(([entry]) => JSON.parse(String(entry)) as {
      requestId: string;
      stage?: string;
      substage?: string;
      outcome?: string;
      feedBytes?: number;
      chunkCount?: number;
    });
    const progressEntries = entries.filter(entry =>
      entry.stage === 'upstream_fetch'
      && entry.substage === 'feed_body_read'
      && entry.outcome === 'progress'
    );
    expect(progressEntries.length).toBeGreaterThan(0);
    expect(progressEntries.length).toBeLessThanOrEqual(16);
    expect(progressEntries[0]).toMatchObject({
      requestId,
      feedBytes: 16,
      chunkCount: 16
    });
    expect(entries).toContainEqual(expect.objectContaining({
      stage: 'upstream_fetch',
      substage: 'upstream_response_headers',
      outcome: 'completed',
      declaredBytes: bytes.byteLength
    }));
    expect(entries).toContainEqual(expect.objectContaining({
      stage: 'upstream_fetch',
      substage: 'feed_body_read',
      outcome: 'completed',
      feedBytes: bytes.byteLength,
      chunkCount: bytes.byteLength
    }));
    const loggedText = log.mock.calls.map(([entry]) => String(entry)).join('\n');
    expect(loggedText).not.toContain('Synthetic event');
    expect(loggedText).not.toContain('X-TEST-0');
    expect(loggedText).not.toContain(source.url);
  });

  it('sanitizes response-header diagnostics and omits absent content length', async () => {
    const requestId = 'c3b19aa7-9e44-4c5f-9f7d-26770998f56a';
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async () => calendarResponse(feed, {
      'content-encoding': 'private-encoding-label',
      'content-type': 'text/calendar; private=header-value',
      location: 'https://calendar.example.invalid/private-feed-token'
    })));

    await onRequest({ request: request(validBody(), { requestId }) });

    const entries = log.mock.calls.map(([entry]) => JSON.parse(String(entry)) as Record<string, unknown>);
    const headers = entries.find(entry =>
      entry.substage === 'upstream_response_headers' && entry.outcome === 'completed'
    );
    expect(headers).toMatchObject({
      requestId,
      contentEncoding: 'other',
      calendarContentType: true,
      hasLocationHeader: true
    });
    expect(headers).not.toHaveProperty('declaredBytes');
    const loggedText = log.mock.calls.map(([entry]) => String(entry)).join('\n');
    expect(loggedText).not.toContain('private-encoding-label');
    expect(loggedText).not.toContain('private=header-value');
    expect(loggedText).not.toContain('private-feed-token');
    expect(loggedText).not.toContain(source.url);
  });

  it('retries one transient provider 503 within the Pages Function request', async () => {
    const requestId = 'c3b19aa7-9e44-4c5f-9f7d-26770998f56a';
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('temporary provider failure', { status: 503 }))
      .mockResolvedValueOnce(calendarResponse());
    vi.stubGlobal('fetch', fetchImpl);
    vi.useFakeTimers();
    try {
      const pendingResponse = onRequest({
        request: request(validBody(), { requestId })
      });
      await vi.advanceTimersByTimeAsync(500);
      const response = await pendingResponse;
      const result = await response.json() as { events: unknown[]; issueCount: number };

      expect(response.status).toBe(200);
      expect(response.headers.get('x-tend-calendar-request-id')).toBe(requestId);
      expect(result.events).toHaveLength(1);
      expect(result.issueCount).toBe(0);
      expect(fetchImpl).toHaveBeenCalledTimes(2);
      const entries = log.mock.calls.map(([entry]) => JSON.parse(String(entry)) as Record<string, unknown>);
      expect(entries).toContainEqual(expect.objectContaining({
        substage: 'retry_wait',
        outcome: 'started',
        retryAfterSource: 'missing',
        retryDelayMs: expect.any(Number),
        retryDecision: 'bounded-backoff'
      }));
      const scheduledDelay = entries.find(entry =>
        entry.substage === 'retry_wait' && entry.outcome === 'started'
      )?.retryDelayMs;
      expect(scheduledDelay).toBeGreaterThanOrEqual(200);
      expect(scheduledDelay).toBeLessThan(400);
      expect(entries).toContainEqual(expect.objectContaining({
        substage: 'retry_wait',
        outcome: 'completed',
        retryAfterSource: 'missing',
        retryDelayMs: scheduledDelay,
        retryDecision: 'executed'
      }));
      const upstreamAttemptIds = entries
        .filter(entry => entry.substage === 'upstream_request' && entry.outcome === 'started')
        .map(entry => entry.upstreamAttemptId);
      expect(upstreamAttemptIds).toHaveLength(2);
      expect(upstreamAttemptIds[0]).not.toBe(upstreamAttemptIds[1]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('treats fractional Retry-After as malformed and logs fallback separately', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('temporary provider failure', {
        status: 503,
        headers: { 'retry-after': '0.25' }
      }))
      .mockResolvedValueOnce(calendarResponse());
    vi.stubGlobal('fetch', fetchImpl);
    vi.useFakeTimers();
    try {
      const pendingResponse = onRequest({ request: request(validBody()) });
      await vi.advanceTimersByTimeAsync(200);
      const response = await pendingResponse;

      expect(response.status).toBe(200);
      expect(fetchImpl).toHaveBeenCalledTimes(2);
      const entries = log.mock.calls.map(([entry]) => JSON.parse(String(entry)) as Record<string, unknown>);
      const scheduled = entries.find(entry =>
        entry.substage === 'retry_wait' && entry.outcome === 'started'
      );
      expect(scheduled).toMatchObject({
        retryAfterSource: 'malformed',
        retryDelayMs: 200,
        retryDecision: 'bounded-backoff'
      });
      expect(scheduled).not.toHaveProperty('retryAfterDelayMs');
      expect(entries).toContainEqual(expect.objectContaining({
        substage: 'retry_wait',
        outcome: 'completed',
        retryAfterSource: 'malformed',
        retryDelayMs: 200,
        retryDecision: 'executed'
      }));
    } finally {
      vi.useRealTimers();
    }
  });

  it('distinguishes a serialized client error from a serialization failure', async () => {
    const requestId = 'c3b19aa7-9e44-4c5f-9f7d-26770998f56a';
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const response = await onRequest({
      request: request({}, { requestId, contentType: 'text/plain' })
    });
    const entries = log.mock.calls.map(([entry]) => JSON.parse(String(entry)) as {
      requestId: string;
      stage?: string;
      outcome?: string;
      status?: number;
    });

    expect(response.status).toBe(400);
    expect(entries).toContainEqual(expect.objectContaining({
      requestId,
      stage: 'response_serialization',
      outcome: 'completed'
    }));
    expect(entries).toContainEqual(expect.objectContaining({
      requestId,
      stage: 'request_complete',
      outcome: 'http_failure',
      status: 400
    }));
  });

  it('logs only the exception class for an upstream runtime error', async () => {
    const requestId = 'c3b19aa7-9e44-4c5f-9f7d-26770998f56a';
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('private upstream response detail');
    }));
    const response = await onRequest({
      request: request(validBody(), { requestId })
    });
    const entries = log.mock.calls.map(([entry]) => JSON.parse(String(entry)) as {
      requestId: string;
      stage?: string;
      substage?: string;
      outcome?: string;
      exceptionType?: string;
    });
    const exceptionEntry = entries.find(entry => entry.outcome === 'exception');
    const loggedText = log.mock.calls.map(([entry]) => String(entry)).join('\n');

    expect(response.status).toBe(502);
    expect(exceptionEntry).toMatchObject({
      requestId,
      stage: 'upstream_request',
      exceptionType: 'TypeError'
    });
    expect(entries).toContainEqual(expect.objectContaining({
      requestId,
      stage: 'upstream_fetch',
      substage: 'upstream_request',
      outcome: 'started'
    }));
    expect(entries).not.toContainEqual(expect.objectContaining({
      requestId,
      stage: 'upstream_fetch',
      substage: 'upstream_request',
      outcome: 'completed'
    }));
    expect(loggedText).not.toContain('private upstream response detail');
    expect(loggedText).not.toContain(source.url);
  });

  it('correlates privacy-safe recurrence-limit diagnostics to the reader request', async () => {
    const requestId = 'c3b19aa7-9e44-4c5f-9f7d-26770998f56a';
    const denseFeed = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:private-synthetic-uid',
      'DTSTART:20261114T120000Z',
      'DTEND:20261114T120001Z',
      'RRULE:FREQ=SECONDLY',
      'SUMMARY:private synthetic title',
      'END:VEVENT',
      'END:VCALENDAR',
      ''
    ].join('\r\n');
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async () => calendarResponse(denseFeed)));

    const response = await onRequest({
      request: request(validBody(), { requestId })
    });
    const entries = log.mock.calls.map(([entry]) => JSON.parse(String(entry)) as Record<string, unknown>);
    const diagnostic = entries.find(entry => entry.outcome === 'limit_exceeded');
    const loggedText = log.mock.calls.map(([entry]) => String(entry)).join('\n');

    expect(response.status).toBe(422);
    expect(response.headers.get('x-tend-calendar-request-id')).toBe(requestId);
    expect(diagnostic).toMatchObject({
      event: 'calendar_reader',
      requestId,
      stage: 'feed_parse',
      outcome: 'limit_exceeded',
      limitName: 'expanded-occurrences',
      configuredThreshold: 4_096,
      observedCount: 4_097,
      processingStage: 'recurrence-expansion',
      aggregateCounts: {
        eventComponents: 1,
        recurrenceValues: 1,
        expandedOccurrences: 4_097
      }
    });
    expect(loggedText).not.toContain(source.url);
    expect(loggedText).not.toContain('private-synthetic-uid');
    expect(loggedText).not.toContain('private synthetic title');
  });

  it('returns a server-generated correlation ID when the supplied ID is malformed', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const response = await onRequest({
      request: request(null, { requestId: 'private-not-an-id', method: 'GET' })
    });
    const requestId = response.headers.get('x-tend-calendar-request-id');

    expect(requestId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    expect(log.mock.calls.map(([entry]) => String(entry)).join('\n'))
      .not.toContain('private-not-an-id');
  });

  it('rejects disallowed URLs without making an upstream request or echoing private text', async () => {
    const secretUrl = 'https://calendar.example.invalid/private-secret-token.ics';
    const fetchImpl = vi.fn<typeof fetch>();
    const response = await handleCalendarRead(
      request(validBody({ ...source, url: secretUrl })),
      { fetchImpl }
    );
    const result = await response.text();

    expect(response.status).toBe(422);
    expect(result).toContain('"code":"url-not-allowed"');
    expect(result).not.toContain(secretUrl);
    expect(result).not.toContain('private-secret-token');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('rejects cross-origin redirects before fetching the redirected target', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(null, {
      status: 302,
      headers: { location: 'https://attacker.example/private.ics' }
    }));
    const response = await handleCalendarRead(request(validBody()), { fetchImpl });
    const result = await response.text();

    expect(response.status).toBe(422);
    expect(result).toContain('"code":"redirect-not-allowed"');
    expect(result).not.toContain('attacker.example');
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it('validates each redirect and follows only HTTPS iCloud destinations', async () => {
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, {
        status: 302,
        headers: { location: '/published/redirected-fixture' }
      }))
      .mockResolvedValueOnce(calendarResponse());
    const response = await handleCalendarRead(request(validBody()), { fetchImpl });

    expect(response.status).toBe(200);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(String(fetchImpl.mock.calls[1]?.[0])).toBe(
      'https://p123-caldav.icloud.com/published/redirected-fixture'
    );
  });

  it('returns a sanitized retrieval failure for upstream errors', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(
      'upstream-private-response',
      { status: 503 }
    ));
    const response = await handleCalendarRead(request(validBody()), { fetchImpl });
    const result = await response.text();

    expect(response.status).toBe(502);
    expect(result).toContain('"code":"feed-http-rejected"');
    expect(result).toContain('"upstreamStatus":503');
    expect(result).not.toContain('upstream-private-response');
    expect(result).not.toContain(source.url);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('does not retry a transient upstream response beyond its Retry-After window', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(
      'upstream-private-response',
      { status: 503, headers: { 'retry-after': '30' } }
    ));
    const stages: Array<{ substage: string; outcome: string; details?: Record<string, unknown> }> = [];
    const response = await handleCalendarRead(request(validBody()), {
      fetchImpl,
      onSubstage: (substage, outcome, details) => stages.push({
        substage,
        outcome,
        ...(details ? { details: details as Record<string, unknown> } : {})
      })
    });
    const result = await response.text();

    expect(response.status).toBe(502);
    expect(result).toContain('"code":"feed-http-rejected"');
    expect(result).not.toContain('upstream-private-response');
    expect(fetchImpl).toHaveBeenCalledOnce();
    const retryDecision = stages.find(entry => entry.substage === 'retry_wait');
    expect(retryDecision?.details?.retryDecision).toBe('skipped-over-limit');
    expect(retryDecision?.details?.retryAfterSource).toBe('delay-seconds');
    expect(retryDecision?.details?.retryAfterDelayMs).toBe(30_000);
    expect(retryDecision?.details).not.toHaveProperty('retryDelayMs');
    expect(retryDecision?.details?.upstreamAttemptId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
    );
  });

  it('records the upstream Retry-After delay when the single retry is exhausted', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('temporary provider failure', {
        status: 503,
        headers: { 'retry-after': '0' }
      }))
      .mockResolvedValueOnce(new Response('persistent provider failure', {
        status: 503,
        headers: { 'retry-after': '30' }
      }));
    vi.stubGlobal('fetch', fetchImpl);
    vi.useFakeTimers();
    try {
      const pendingResponse = onRequest({ request: request(validBody()) });
      await vi.advanceTimersByTimeAsync(500);
      const response = await pendingResponse;

      expect(response.status).toBe(502);
      expect(fetchImpl).toHaveBeenCalledTimes(2);
      const entries = log.mock.calls.map(([entry]) => JSON.parse(String(entry)) as Record<string, unknown>);
      expect(entries).toContainEqual(expect.objectContaining({
        substage: 'retry_wait',
        outcome: 'completed',
        retryAfterSource: 'delay-seconds',
        retryAfterDelayMs: 30_000,
        retryDecision: 'exhausted'
      }));
      const exhausted = entries.find(entry =>
        entry.substage === 'retry_wait'
        && entry.outcome === 'completed'
        && entry.retryDecision === 'exhausted'
      );
      expect(exhausted).not.toHaveProperty('retryDelayMs');
    } finally {
      vi.useRealTimers();
    }
  });

  it('reports parsing failures without exposing feed contents', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => calendarResponse(
      'not-a-calendar secret-event-content'
    ));
    const response = await handleCalendarRead(request(validBody()), { fetchImpl });
    const result = await response.text();

    expect(response.status).toBe(422);
    expect(result).toContain('"code":"feed-parse-failed"');
    expect(result).not.toContain('secret-event-content');
  });

  it('reports recurrence work limits without returning partial events or feed contents', async () => {
    const denseFeed = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:synthetic-secondly',
      'DTSTART:20261114T120000Z',
      'DTEND:20261114T120001Z',
      'RRULE:FREQ=SECONDLY',
      'SUMMARY:Sensitive synthetic summary',
      'END:VEVENT',
      'END:VCALENDAR',
      ''
    ].join('\r\n');
    const fetchImpl = vi.fn<typeof fetch>(async () => calendarResponse(denseFeed));
    const response = await handleCalendarRead(request(validBody()), { fetchImpl });
    const responseText = await response.text();

    expect(response.status).toBe(422);
    expect(responseText).toContain('"code":"feed-expansion-limit"');
    expect(responseText).toContain('too many events to process safely');
    expect(responseText).not.toContain('Sensitive synthetic summary');
    expect(responseText).not.toContain(source.url);
  });

  it('enforces method, origin, request-size, and range limits', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => calendarResponse());
    const methodResponse = await handleCalendarRead(request(null, { method: 'GET' }), { fetchImpl });
    const originResponse = await handleCalendarRead(
      request(validBody(), { origin: 'https://attacker.example' }),
      { fetchImpl }
    );
    const largeBody = JSON.stringify({ ...validBody(), padding: 'x'.repeat(17_000) });
    const largeResponse = await handleCalendarRead(new Request(
      'https://tendwhatmatters.com/api/calendar/read',
      {
        method: 'POST',
        headers: {
          origin: 'https://tendwhatmatters.com',
          'content-type': 'application/json'
        },
        body: largeBody
      }
    ), { fetchImpl });
    const missingOrigin = await handleCalendarRead(new Request(
      'https://tendwhatmatters.com/api/calendar/read',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(validBody())
      }
    ), { fetchImpl });
    const wideRangeResponse = await handleCalendarRead(request({
      ...validBody(),
      rangeEnd: now + 33 * 86_400_000
    }), { fetchImpl });

    expect(methodResponse.status).toBe(405);
    expect(methodResponse.headers.get('allow')).toBe('POST');
    expect(originResponse.status).toBe(403);
    expect(missingOrigin.status).toBe(403);
    expect(largeResponse.status).toBe(413);
    expect(wideRangeResponse.status).toBe(400);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('rejects overlarge feeds before reading their body', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => calendarResponse('', {
      'content-length': String(5 * 1_048_576 + 1)
    }));
    const response = await handleCalendarRead(request(validBody()), { fetchImpl });
    const result = await response.json() as { code: string; limitBytes: number };

    expect(response.status).toBe(502);
    expect(result.code).toBe('feed-too-large');
    expect(result.limitBytes).toBe(5 * 1_048_576);
  });

  it('bounds upstream fetch time and maps aborts to a safe timeout response', async () => {
    const fetchImpl = vi.fn<typeof fetch>((_input, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    }));
    const response = await handleCalendarRead(request(validBody()), {
      fetchImpl,
      timeoutMs: 1
    });
    const result = await response.json() as { code: string };

    expect(response.status).toBe(502);
    expect(result.code).toBe('upstream-timeout');
  });
});
