import { useEffect, useId, useMemo, useState } from 'react';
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

function failureDescription(code: CalendarReadFailureCode): string {
  switch (code) {
    case 'reader-unavailable':
      return 'The Calendar reader could not be reached.';
    case 'reader-network-failed':
      return 'The browser could not connect to the Calendar reader.';
    case 'reader-timeout':
      return 'The Calendar reader request timed out.';
    case 'reader-response-invalid':
      return 'The Calendar reader returned an invalid response.';
    case 'reader-http-failed':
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

async function loadSource(
  source: CalendarSource,
  now: number,
  range: { start: number; end: number },
  timeZone: string,
  signal: AbortSignal
): Promise<{ events: CalendarEvent[]; issueCount: number }> {
  const requestController = new AbortController();
  const requestId = createCalendarRequestId();
  let timedOut = false;
  const abortForLifecycle = () => requestController.abort();
  signal.addEventListener('abort', abortForLifecycle, { once: true });
  const timeoutId = setTimeout(() => {
    timedOut = true;
    requestController.abort();
  }, 20_000);
  try {
    let response: Response;
    try {
      response = await fetch('/api/calendar/read', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-tend-calendar-request-id': requestId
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
      if (signal.aborted) throw error;
      throw new CalendarReadError(
        timedOut ? 'reader-timeout' : 'reader-network-failed',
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
    let result: unknown;
    try {
      result = await response.json();
    } catch {
      if (signal.aborted) throw new DOMException('Calendar request was cancelled.', 'AbortError');
      throw new CalendarReadError(
        timedOut
          ? 'reader-timeout'
          : response.ok
            ? 'reader-response-invalid'
            : 'reader-http-failed',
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
      const upstreamStatus = result && typeof result === 'object' && 'upstreamStatus' in result
        && typeof result.upstreamStatus === 'number'
        && Number.isInteger(result.upstreamStatus)
        && result.upstreamStatus >= 100
        && result.upstreamStatus <= 599
        ? result.upstreamStatus
        : undefined;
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
    return { events: result.events, issueCount: result.issueCount };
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
  const [state, setState] = useState<CalendarReaderState>({
    kind: 'idle',
    events: [],
    failures: [],
    issueCount: 0
  });
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);
  const now = useCurrentInstant().getTime();
  const calendarErrorDetailsId = useId();
  const enabledSources = useMemo(
    () => sources.filter(source => source.enabled !== false),
    [sources]
  );

  useEffect(() => {
    onEventsChange?.(
      showCalendarEvents && !sourcesLoading && readerEnabled
        ? selectCalendarEventsFromEnabledSources(state.events, enabledSources)
        : []
    );
  }, [enabledSources, onEventsChange, readerEnabled, showCalendarEvents, sourcesLoading, state.events]);

  useEffect(() => {
    if (!showCalendarEvents || sourcesLoading || !readerEnabled || enabledSources.length === 0) {
      setState({ kind: 'ready', events: [], failures: [], issueCount: 0 });
      setLastUpdatedAt(null);
      return;
    }

    const controller = new AbortController();
    const now = Date.now();
    const coverage = getCalendarRangeWindow('month', now, timeZone);
    setState(previous => ({
      ...previous,
      kind: 'loading',
      failures: [],
      issueCount: 0
    }));
    void Promise.all(enabledSources.map(async source => {
      try {
        return {
          source,
          result: await loadSource(source, now, coverage, timeZone, controller.signal),
          error: null
        };
      } catch (error) {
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
      if (controller.signal.aborted) return;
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
      if (results.some(result => result.result !== null)) setLastUpdatedAt(Date.now());
      setState({
        kind: events.length > 0 || failures.length === 0 ? 'ready' : 'error',
        events,
        failures,
        issueCount
      });
    });

    return () => controller.abort();
  }, [enabledSources, readerEnabled, retryCount, showCalendarEvents, sourcesLoading, timeZone]);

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
                description: failureDescription(state.failures[0]?.code ?? 'reader-unavailable')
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
        {calendarErrorDetailsOpen && state.kind === 'error' && state.failures[0] && (
          <CalendarErrorDetailsDialog
            id={calendarErrorDetailsId}
            failure={state.failures[0]}
            onClose={() => setCalendarErrorDetailsOpen(false)}
          />
        )}
        {busy && visibleEvents.length > 0 && (
          <p className="calendar-updating" role="status" aria-live="polite">
            {lastUpdatedAt === null
              ? 'Updating calendar events…'
              : `Showing stale events from ${formatLastUpdatedAt(lastUpdatedAt)} while updating.`}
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
  onClose
}: {
  id: string;
  failure: CalendarReaderState['failures'][number];
  onClose: () => void;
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
      dialogClassName="calendar-error-details-dialog"
      bodyClassName="calendar-error-details"
      onClose={onClose}
    >
      <p>{failureDescription(failure.code)}</p>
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
    </MoneyGoalDialog>
  );
}
