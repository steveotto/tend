import ICAL from 'ical.js';
import type { CalendarSource } from './calendar-sources.ts';

export type CalendarEvent = {
  id: string;
  sourceId: string;
  sourceName: string;
  title: string;
  startsAt: number;
  endsAt: number;
  allDay: boolean;
  location?: string;
  description?: string;
};

export type CalendarFeedIssue = {
  eventNumber: number | null;
  kind: 'invalid-feed' | 'invalid-event' | 'unresolved-exception' | 'duration-too-long' | 'expansion-limit';
};

export type CalendarExpansionLimitDiagnostic = {
  limitName: 'event-components' | 'recurrence-values' | 'expanded-occurrences';
  configuredThreshold: number;
  observedCount: number;
  processingStage: 'feed-structure' | 'recurrence-expansion';
  aggregateCounts: {
    eventComponents: number;
    recurrenceValues: number;
    expandedOccurrences: number;
  };
};

export type CalendarFeedResult =
  | {
    valid: false;
    events: [];
    issues: [CalendarFeedIssue];
    expansionLimit?: CalendarExpansionLimitDiagnostic;
  }
  | { valid: true; events: CalendarEvent[]; issues: CalendarFeedIssue[] };

type DateParts = { year: number; month: number; day: number };
type DateTimeParts = DateParts & { hour: number; minute: number; second: number };
type CalendarQuery =
  | { kind: 'local-day'; localDate: string }
  | { kind: 'upcoming'; now: number }
  | { kind: 'range'; start: number; end: number };

export type CalendarRange = 'today' | 'week' | 'month';
export type CalendarRangeWindow = { start: number; end: number };

const maximumRecurringDurationDays = 366;
const maximumEventComponentsPerFeed = 8_192;
const maximumRecurrenceValuesPerFeed = 1_024;
const maximumExpandedOccurrencesPerFeed = 4_096;
const maximumUncountedDailyInterval = 1;
const maximumCachedTimeZoneFormatters = 16;

type TimeZoneFormatterCache = Map<string, Intl.DateTimeFormat>;

function parseLocalDate(value: string): DateParts | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return { year, month, day };
}

function localDateKey(parts: DateParts): string {
  return `${parts.year.toString().padStart(4, '0')}-${parts.month.toString().padStart(2, '0')}-${parts.day.toString().padStart(2, '0')}`;
}

function eventTextProperty(component: ICAL.Component, name: string): string | undefined {
  const value = component.getFirstPropertyValue(name);
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function shiftDate(parts: DateParts, days: number): DateParts {
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days));
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

function shiftMonth(parts: DateParts): DateParts {
  const year = parts.month === 12 ? parts.year + 1 : parts.year;
  const month = parts.month === 12 ? 1 : parts.month + 1;
  return {
    year,
    month,
    day: Math.min(parts.day, ICAL.Time.daysInMonth(month, year))
  };
}

function timeZoneFormatter(timeZone: string, cache: TimeZoneFormatterCache): Intl.DateTimeFormat {
  const cached = cache.get(timeZone);
  if (cached) {
    cache.delete(timeZone);
    cache.set(timeZone, cached);
    return cached;
  }

  const formatter = new Intl.DateTimeFormat('en-US-u-ca-gregory-nu-latn', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  });
  if (cache.size >= maximumCachedTimeZoneFormatters) {
    const oldest = cache.keys().next();
    if (!oldest.done) cache.delete(oldest.value);
  }
  cache.set(timeZone, formatter);
  return formatter;
}

function partsAt(
  instant: number,
  timeZone: string,
  formatters: TimeZoneFormatterCache
): DateTimeParts {
  const parts = timeZoneFormatter(timeZone, formatters).formatToParts(new Date(instant));
  const values = Object.fromEntries(parts.map(part => [part.type, Number(part.value)]));
  return {
    year: values.year!,
    month: values.month!,
    day: values.day!,
    hour: values.hour!,
    minute: values.minute!,
    second: values.second!
  };
}

function zonedDateTimeToInstant(
  parts: DateParts,
  timeZone: string,
  formatters: TimeZoneFormatterCache
): number {
  const target = Date.UTC(parts.year, parts.month - 1, parts.day);
  let guess = target;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const actual = partsAt(guess, timeZone, formatters);
    const represented = Date.UTC(
      actual.year,
      actual.month - 1,
      actual.day,
      actual.hour,
      actual.minute,
      actual.second
    );
    const difference = target - represented;
    if (difference === 0) return guess;
    guess += difference;
  }

  const targetDate = localDateKey(parts);
  let low = Math.floor((target - 3 * 86_400_000) / 1000);
  let high = Math.ceil((target + 3 * 86_400_000) / 1000);
  const dateAt = (seconds: number) => localDateKey(partsAt(seconds * 1000, timeZone, formatters));
  if (dateAt(low) >= targetDate || dateAt(high) < targetDate) {
    throw new RangeError('Could not resolve the local calendar day in the selected time zone.');
  }
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (dateAt(middle) >= targetDate) high = middle;
    else low = middle;
  }
  return high * 1000;
}

function zonedWallTimeToInstantWithCache(
  parts: DateTimeParts,
  timeZone: string,
  formatters: TimeZoneFormatterCache
): number {
  const target = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second
  );
  let guess = target;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const actual = partsAt(guess, timeZone, formatters);
    const represented = Date.UTC(
      actual.year,
      actual.month - 1,
      actual.day,
      actual.hour,
      actual.minute,
      actual.second
    );
    const difference = target - represented;
    if (difference === 0) return guess;
    guess += difference;
  }
  throw new RangeError('Could not resolve the local calendar time in the selected time zone.');
}

export function zonedWallTimeToInstant(parts: DateTimeParts, timeZone: string): number {
  return zonedWallTimeToInstantWithCache(parts, timeZone, new Map());
}

function eventTimeZone(
  time: ICAL.Time,
  fallbackTimeZone: string,
  component?: ICAL.Component,
  propertyName?: string
): string | null {
  if (time.zone.component) return null;
  const propertyTimeZoneValue = propertyName
    ? component?.getFirstProperty(propertyName)?.getParameter('tzid')
    : null;
  if (Array.isArray(propertyTimeZoneValue)) {
    if (propertyTimeZoneValue.length > 1
      || (propertyTimeZoneValue.length === 1 && typeof propertyTimeZoneValue[0] !== 'string')) {
      throw new RangeError('The event time zone parameter is invalid.');
    }
  } else if (propertyTimeZoneValue != null && typeof propertyTimeZoneValue !== 'string') {
    throw new RangeError('The event time zone parameter is invalid.');
  }
  const propertyTimeZone = Array.isArray(propertyTimeZoneValue)
    ? propertyTimeZoneValue[0] ?? null
    : propertyTimeZoneValue ?? null;
  if (propertyTimeZone) return propertyTimeZone;
  if (time.zone === ICAL.Timezone.localTimezone || time.zone.tzid === 'floating') {
    return fallbackTimeZone;
  }
  return time.zone.tzid;
}

function eventTimeToInstant(
  time: ICAL.Time,
  fallbackTimeZone: string,
  formatters: TimeZoneFormatterCache,
  component?: ICAL.Component,
  propertyName?: string
): number {
  const timeZone = eventTimeZone(time, fallbackTimeZone, component, propertyName);
  if (timeZone === null) return time.toJSDate().getTime();
  return zonedWallTimeToInstantWithCache({
    year: time.year,
    month: time.month,
    day: time.day,
    hour: time.hour,
    minute: time.minute,
    second: time.second
  }, timeZone, formatters);
}

function localDayRange(
  parts: DateParts,
  timeZone: string,
  formatters: TimeZoneFormatterCache
): { start: number; end: number } {
  return {
    start: zonedDateTimeToInstant(parts, timeZone, formatters),
    end: zonedDateTimeToInstant(shiftDate(parts, 1), timeZone, formatters)
  };
}

export function getCalendarRangeWindow(
  range: CalendarRange,
  now: number,
  timeZone: string
): CalendarRangeWindow {
  if (!Number.isSafeInteger(now) || !Number.isFinite(new Date(now).getTime())) {
    throw new RangeError('A valid instant is required to calculate a calendar range.');
  }
  const formatters: TimeZoneFormatterCache = new Map();
  const today = partsAt(now, timeZone, formatters);
  const start = zonedDateTimeToInstant(today, timeZone, formatters);
  const endDate = range === 'today'
    ? shiftDate(today, 1)
    : range === 'week'
      ? shiftDate(today, 7)
      : shiftMonth(today);
  return { start, end: zonedDateTimeToInstant(endDate, timeZone, formatters) };
}

export function formatCalendarRangeLabel(
  range: CalendarRange,
  window: CalendarRangeWindow,
  timeZone: string
): string {
  const formatters: TimeZoneFormatterCache = new Map();
  const shortDate = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone
  });
  if (range === 'today') {
    return `Today · ${new Intl.DateTimeFormat('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      timeZone
    }).format(window.start)}`;
  }
  const first = partsAt(window.start, timeZone, formatters);
  const last = partsAt(window.end - 1, timeZone, formatters);
  const startDate = shortDate.format(window.start);
  const endDate = first.month === last.month && first.year === last.year
    ? String(last.day)
    : shortDate.format(window.end - 1);
  const label = range === 'week' ? 'Week' : 'Month';
  return `${label} · ${startDate}–${endDate}`;
}

export function selectCalendarEventsForRange(
  events: readonly CalendarEvent[],
  window: CalendarRangeWindow
): CalendarEvent[] {
  const unique = new Map<string, CalendarEvent>();
  for (const event of events) {
    if (event.endsAt <= window.start || event.startsAt >= window.end) continue;
    unique.set(`${event.sourceId}\u0000${event.id}`, event);
  }
  return [...unique.values()].sort(
    (left, right) => left.startsAt - right.startsAt || left.id.localeCompare(right.id)
  );
}

export function selectCalendarEventsFromEnabledSources(
  events: readonly CalendarEvent[],
  sources: readonly CalendarSource[]
): CalendarEvent[] {
  const enabledSourceIds = new Set(
    sources.filter(source => source.enabled !== false).map(source => source.id)
  );
  return events.filter(event => enabledSourceIds.has(event.sourceId));
}

function dateOnlyKey(time: ICAL.Time): string {
  return `${time.year.toString().padStart(4, '0')}-${time.month.toString().padStart(2, '0')}-${time.day.toString().padStart(2, '0')}`;
}

function eventDurationDays(event: ICAL.Event): number {
  const seconds = Math.abs(event.duration.toSeconds());
  return Number.isFinite(seconds) ? Math.ceil(seconds / 86_400) : Number.POSITIVE_INFINITY;
}

function calendarStructureCounts(raw: string): {
  eventComponents: number;
  recurrenceValues: number;
} {
  const unfolded = raw.replace(/\r?\n[ \t]/g, '');
  const eventComponents = /^BEGIN:VEVENT\r?$/gim;
  let eventComponentCount = 0;
  while (eventComponents.exec(unfolded)) eventComponentCount += 1;

  const recurrenceProperties = /^(?:RRULE|RDATE|EXDATE)(?:;[^:\r\n]*)?:([^\r\n]*)/gim;
  let recurrenceValueCount = 0;
  let match: RegExpExecArray | null;
  while ((match = recurrenceProperties.exec(unfolded)) !== null) {
    recurrenceValueCount += 1;
    for (const character of match[1]!) if (character === ',') recurrenceValueCount += 1;
  }

  return {
    eventComponents: eventComponentCount,
    recurrenceValues: recurrenceValueCount
  };
}

function structureExpansionLimit(
  counts: ReturnType<typeof calendarStructureCounts>
): CalendarExpansionLimitDiagnostic | null {
  if (counts.eventComponents > maximumEventComponentsPerFeed) {
    return {
      limitName: 'event-components',
      configuredThreshold: maximumEventComponentsPerFeed,
      observedCount: counts.eventComponents,
      processingStage: 'feed-structure',
      aggregateCounts: { ...counts, expandedOccurrences: 0 }
    };
  }
  if (counts.recurrenceValues > maximumRecurrenceValuesPerFeed) {
    return {
      limitName: 'recurrence-values',
      configuredThreshold: maximumRecurrenceValuesPerFeed,
      observedCount: counts.recurrenceValues,
      processingStage: 'feed-structure',
      aggregateCounts: { ...counts, expandedOccurrences: 0 }
    };
  }
  return null;
}

function expansionLimitResult(
  eventNumber: number | null,
  expansionLimit: CalendarExpansionLimitDiagnostic
): CalendarFeedResult {
  return {
    valid: false,
    events: [],
    issues: [{ eventNumber, kind: 'expansion-limit' }],
    expansionLimit
  };
}

function isSimpleUncountedDailySeries(
  event: ICAL.Event,
  component: ICAL.Component,
  exceptions: readonly ICAL.Component[]
): boolean {
  if (!event.isRecurring()
    || component.hasProperty('rdate')
    || component.hasProperty('exdate')) return false;

  const rules = component.getAllProperties('rrule');
  if (rules.length !== 1) return false;
  const rule = rules[0]!.getFirstValue();
  if (!(rule instanceof ICAL.Recur)
    || rule.freq !== 'DAILY'
    || rule.interval !== maximumUncountedDailyInterval
    || rule.count !== null
    || rule.until !== null
    || Object.keys(rule.parts).length > 0) return false;

  const start = event.startDate;
  if (!start) return false;
  return exceptions.every(exceptionComponent => {
    const recurrenceIdProperty = exceptionComponent.getFirstProperty('recurrence-id');
    if (!recurrenceIdProperty || recurrenceIdProperty.getParameter('range')) return false;
    const recurrenceId = new ICAL.Event(exceptionComponent).recurrenceId;
    if (!recurrenceId || recurrenceId.isDate !== start.isDate) return false;
    const normalized = recurrenceId.convertToZone(start.zone);
    return normalized.compare(start) >= 0
      && (start.isDate
        || (normalized.hour === start.hour
          && normalized.minute === start.minute
          && normalized.second === start.second));
  });
}

function recurrenceKey(time: ICAL.Time): string {
  return time.convertToZone(ICAL.Timezone.utcTimezone).toString();
}

function isExactException(component: ICAL.Component): boolean {
  const recurrenceId = component.getFirstProperty('recurrence-id');
  return Boolean(recurrenceId && !recurrenceId.getParameter('range'));
}

function recurrenceSeekStart(
  event: ICAL.Event,
  component: ICAL.Component,
  queryStart: number,
  timeZone: string,
  formatters: TimeZoneFormatterCache
): ICAL.Time | null {
  const rules = component.getAllProperties('rrule');
  if (rules.length === 0 || rules.some(property => {
    const rule = property.getFirstValue();
    return !(rule instanceof ICAL.Recur)
      || rule.freq !== 'DAILY'
      || rule.interval !== maximumUncountedDailyInterval
      || rule.count !== null;
  })) {
    return null;
  }

  const start = event.startDate;
  if (!start) return null;
  const earliestPossibleStart = queryStart - Math.abs(event.duration.toSeconds()) * 1_000;
  const referenceDate = start.isDate
    ? partsAt(earliestPossibleStart, timeZone, formatters)
    : (() => {
      const startTimeZone = eventTimeZone(start, timeZone, component, 'dtstart');
      if (startTimeZone) return partsAt(earliestPossibleStart, startTimeZone, formatters);
      const localTime = ICAL.Time.fromJSDate(new Date(earliestPossibleStart), true).convertToZone(start.zone);
      return { year: localTime.year, month: localTime.month, day: localTime.day };
    })();
  const seekDate = shiftDate(referenceDate, -1);
  const seekStart = start.clone();
  seekStart.year = seekDate.year;
  seekStart.month = seekDate.month;
  seekStart.day = seekDate.day;
  return seekStart.compare(start) > 0 ? seekStart : null;
}

function isWithinLocalDay(
  start: ICAL.Time,
  end: ICAL.Time,
  allDay: boolean,
  localDate: string,
  range: { start: number; end: number },
  timedStartsAt: number,
  timedEndsAt: number
): boolean {
  if (allDay) {
    return dateOnlyKey(start) < localDateKey(shiftDate(parseLocalDate(localDate)!, 1))
      && dateOnlyKey(end) > localDate;
  }
  return timedStartsAt < range.end && timedEndsAt > range.start;
}

function isWithinQuery(
  start: ICAL.Time,
  end: ICAL.Time,
  allDay: boolean,
  query: CalendarQuery,
  timeZone: string,
  localDay: { start: number; end: number } | null,
  timedStartsAt: number,
  timedEndsAt: number,
  formatters: TimeZoneFormatterCache
): boolean {
  if (query.kind === 'local-day') {
    return isWithinLocalDay(
      start,
      end,
      allDay,
      query.localDate,
      localDay!,
      timedStartsAt,
      timedEndsAt,
    );
  }
  const startsAt = allDay ? eventStartsAt(start, allDay, timeZone, formatters) : timedStartsAt;
  const endsAt = allDay ? eventEndsAt(end, true, timeZone, formatters) : timedEndsAt;
  return query.kind === 'upcoming'
    ? endsAt > query.now
    : endsAt > query.start && startsAt < query.end;
}

function eventStartsAt(
  time: ICAL.Time,
  allDay: boolean,
  timeZone: string,
  formatters: TimeZoneFormatterCache,
  component?: ICAL.Component,
  propertyName = 'dtstart'
): number {
  return allDay
    ? zonedDateTimeToInstant(parseLocalDate(dateOnlyKey(time))!, timeZone, formatters)
    : eventTimeToInstant(time, timeZone, formatters, component, propertyName);
}

function eventEndsAt(
  time: ICAL.Time,
  allDay: boolean,
  timeZone: string,
  formatters: TimeZoneFormatterCache,
  component?: ICAL.Component,
  propertyName = component?.hasProperty('dtend') ? 'dtend' : 'dtstart'
): number {
  return allDay
    ? zonedDateTimeToInstant(parseLocalDate(dateOnlyKey(time))!, timeZone, formatters)
    : eventTimeToInstant(time, timeZone, formatters, component, propertyName);
}

function parseCalendarFeed(
  raw: string,
  source: Pick<CalendarSource, 'id' | 'name'>,
  query: CalendarQuery,
  timeZone: string
): CalendarFeedResult {
  const date = query.kind === 'local-day' ? parseLocalDate(query.localDate) : null;
  if ((query.kind === 'local-day' && !date)
    || (query.kind === 'upcoming'
      && (!Number.isSafeInteger(query.now) || !Number.isFinite(new Date(query.now).getTime())))
    || (query.kind === 'range'
      && (!Number.isSafeInteger(query.start)
        || !Number.isFinite(new Date(query.start).getTime())
        || !Number.isSafeInteger(query.end)
        || !Number.isFinite(new Date(query.end).getTime())
        || query.end <= query.start))) {
    return { valid: false, events: [], issues: [{ eventNumber: null, kind: 'invalid-feed' }] };
  }

  const structureCounts = calendarStructureCounts(raw);
  const structureLimit = structureExpansionLimit(structureCounts);
  if (structureLimit) return expansionLimitResult(null, structureLimit);

  let calendar: ICAL.Component;
  let localDay: { start: number; end: number } | null = null;
  const formatters: TimeZoneFormatterCache = new Map();
  try {
    timeZoneFormatter(timeZone, formatters).format();
    if (date) localDay = localDayRange(date, timeZone, formatters);
    calendar = ICAL.Component.fromString(raw);
    if (calendar.name !== 'vcalendar') throw new TypeError('Expected a VCALENDAR component.');
  } catch {
    return { valid: false, events: [], issues: [{ eventNumber: null, kind: 'invalid-feed' }] };
  }

  const components = calendar.getAllSubcomponents('vevent');
  const masters = components.filter(component => !component.hasProperty('recurrence-id'));
  const masterIds = new Set(masters.map(component => component.getFirstPropertyValue('uid')).filter(
    (uid): uid is string => typeof uid === 'string'
  ));
  const exceptionsByUid = new Map<string, ICAL.Component[]>();
  const componentNumbers = new Map(components.map((component, index) => [component, index + 1]));
  for (const component of components) {
    if (!component.hasProperty('recurrence-id')) continue;
    const uid = component.getFirstPropertyValue('uid');
    if (typeof uid !== 'string') continue;
    const exceptions = exceptionsByUid.get(uid) ?? [];
    exceptions.push(component);
    exceptionsByUid.set(uid, exceptions);
  }
  const issues: CalendarFeedIssue[] = [];
  components.forEach((component, index) => {
    if (component.hasProperty('recurrence-id')) {
      const uid = component.getFirstPropertyValue('uid');
      if (typeof uid !== 'string' || !masterIds.has(uid)) {
        issues.push({ eventNumber: index + 1, kind: 'unresolved-exception' });
      }
    }
  });

  const events: CalendarEvent[] = [];
  let expandedOccurrenceCount = 0;
  let expansionLimitEventNumber: number | null = null;
  let expansionLimit: CalendarExpansionLimitDiagnostic | null = null;
  for (const [componentIndex, component] of masters.entries()) {
    const eventNumber = componentNumbers.get(component) ?? componentIndex + 1;
    try {
      if (component.getFirstPropertyValue('status') === 'CANCELLED') continue;
      const uid = component.getFirstPropertyValue('uid');
      const exceptions = typeof uid === 'string' ? exceptionsByUid.get(uid) ?? [] : [];
      const event = new ICAL.Event(component, {
        exceptions: [],
        strictExceptions: true
      });
      if (!event.startDate) {
        issues.push({ eventNumber, kind: 'invalid-event' });
        continue;
      }
      const canSeekPastExactExceptions = exceptions.length > 0
        && isSimpleUncountedDailySeries(event, component, exceptions);
      const separatedExceptionKeys = new Set(
        canSeekPastExactExceptions
          ? exceptions
            .map(exception => new ICAL.Event(exception).recurrenceId)
            .filter((recurrenceId): recurrenceId is ICAL.Time => recurrenceId !== null)
            .map(recurrenceKey)
          : []
      );
      const cancelledExceptionKeys = new Set(
        exceptions
          .filter(exception => isExactException(exception)
            && exception.getFirstPropertyValue('status') === 'CANCELLED')
          .map(exception => new ICAL.Event(exception).recurrenceId)
          .filter((recurrenceId): recurrenceId is ICAL.Time => recurrenceId !== null)
          .map(recurrenceKey)
      );
      for (const exception of exceptions) {
        if (canSeekPastExactExceptions
          || (isExactException(exception) && exception.getFirstPropertyValue('status') === 'CANCELLED')) {
          continue;
        }
        event.relateException(exception);
      }
      const recurrenceDurationDays = eventDurationDays(event);
      if (event.isRecurring() && recurrenceDurationDays > maximumRecurringDurationDays) {
        issues.push({ eventNumber, kind: 'duration-too-long' });
        continue;
      }
      const queryStart = query.kind === 'local-day'
        ? localDay!.start
        : query.kind === 'upcoming'
          ? query.now
          : query.start;
      if (!event.isRecurring()) {
        const start = event.startDate;
        const end = event.endDate;
        const allDay = start.isDate;
        const startsAt = eventStartsAt(start, allDay, timeZone, formatters, component);
        const duration = eventEndsAt(end, allDay, timeZone, formatters, component) - startsAt;
        if (!isWithinQuery(
          start,
          end,
          allDay,
          query,
          timeZone,
          localDay,
          startsAt,
          startsAt + duration,
          formatters
        )) continue;
      }
      const maySeek = exceptions.length === 0 || canSeekPastExactExceptions;
      const seekStart = maySeek
        ? recurrenceSeekStart(event, component, queryStart, timeZone, formatters)
        : null;
      const iterator = event.isRecurring() ? event.iterator(seekStart ?? undefined) : null;
      if (seekStart && iterator) iterator.next();
      let occurrenceNumber = 0;
      let includedOccurrenceCount = 0;
      while (true) {
        const occurrence = iterator ? iterator.next() : occurrenceNumber === 0 ? event.startDate : null;
        if (!occurrence) break;
        occurrenceNumber += 1;
        if (expandedOccurrenceCount >= maximumExpandedOccurrencesPerFeed) {
          expansionLimitEventNumber = eventNumber;
          const observedCount = expandedOccurrenceCount + 1;
          expansionLimit = {
            limitName: 'expanded-occurrences',
            configuredThreshold: maximumExpandedOccurrencesPerFeed,
            observedCount,
            processingStage: 'recurrence-expansion',
            aggregateCounts: {
              ...structureCounts,
              expandedOccurrences: observedCount
            }
          };
          break;
        }
        expandedOccurrenceCount += 1;
        const occurrenceKey = recurrenceKey(occurrence);
        if (separatedExceptionKeys.has(occurrenceKey) || cancelledExceptionKeys.has(occurrenceKey)) continue;
        const details = event.getOccurrenceDetails(occurrence);
        if (details.item.component.getFirstPropertyValue('status') === 'CANCELLED') continue;
        const start = details.startDate;
        const end = details.endDate;
        const occurrenceAllDay = start.isDate;
        const occurrenceComponent = details.item.component;
        const startsAt = eventStartsAt(start, occurrenceAllDay, timeZone, formatters, occurrenceComponent);
        const duration = eventEndsAt(
          details.item.endDate,
          occurrenceAllDay,
          timeZone,
          formatters,
          occurrenceComponent
        ) - eventStartsAt(
          details.item.startDate,
          occurrenceAllDay,
          timeZone,
          formatters,
          occurrenceComponent
        );
        const timedEndsAt = startsAt + duration;
        const endsAt = occurrenceAllDay
          ? eventEndsAt(end, true, timeZone, formatters)
          : timedEndsAt;
        if (!Number.isFinite(startsAt) || !Number.isFinite(endsAt) || endsAt < startsAt) {
          issues.push({ eventNumber, kind: 'invalid-event' });
          continue;
        }
        const inQuery = isWithinQuery(
          start,
          end,
          occurrenceAllDay,
          query,
          timeZone,
          localDay,
          startsAt,
          timedEndsAt,
          formatters
        );
        if (!inQuery) {
          if (query.kind === 'local-day') {
            if (occurrenceAllDay
              ? dateOnlyKey(start) > localDateKey(shiftDate(date!, 1))
              : startsAt >= localDay!.end) break;
          } else if (query.kind === 'upcoming' && startsAt >= query.now) {
            break;
          } else if (query.kind === 'range' && startsAt >= query.end) {
            break;
          }
          continue;
        }
        const uid = event.uid || `event-${eventNumber}`;
        const location = eventTextProperty(occurrenceComponent, 'location');
        const description = eventTextProperty(occurrenceComponent, 'description');
        events.push({
          id: `${source.id}:${uid}:${start.toICALString()}`,
          sourceId: source.id,
          sourceName: source.name,
          title: details.item.summary || '(untitled)',
          startsAt,
          endsAt,
          allDay: occurrenceAllDay,
          ...(location ? { location } : {}),
          ...(description ? { description } : {})
        });
        includedOccurrenceCount += 1;
        if (query.kind === 'upcoming' && includedOccurrenceCount >= 3) break;
      }
      if (canSeekPastExactExceptions
        && component.getFirstPropertyValue('status') !== 'CANCELLED'
        && expansionLimitEventNumber === null) {
        for (const exceptionComponent of exceptions) {
          if (expandedOccurrenceCount >= maximumExpandedOccurrencesPerFeed) {
            expansionLimitEventNumber = eventNumber;
            const observedCount = expandedOccurrenceCount + 1;
            expansionLimit = {
              limitName: 'expanded-occurrences',
              configuredThreshold: maximumExpandedOccurrencesPerFeed,
              observedCount,
              processingStage: 'recurrence-expansion',
              aggregateCounts: {
                ...structureCounts,
                expandedOccurrences: observedCount
              }
            };
            break;
          }
          expandedOccurrenceCount += 1;
          try {
            if (exceptionComponent.getFirstPropertyValue('status') === 'CANCELLED') continue;
            const exception = new ICAL.Event(exceptionComponent);
            if (!exception.startDate) {
              issues.push({
                eventNumber: componentNumbers.get(exceptionComponent) ?? null,
                kind: 'invalid-event'
              });
              continue;
            }
            const start = exception.startDate;
            const end = exception.endDate;
            const allDay = start.isDate;
            const startsAt = eventStartsAt(start, allDay, timeZone, formatters, exceptionComponent);
            const duration = eventEndsAt(end, allDay, timeZone, formatters, exceptionComponent) - startsAt;
            const timedEndsAt = startsAt + duration;
            const endsAt = allDay
              ? eventEndsAt(end, true, timeZone, formatters)
              : timedEndsAt;
            if (!Number.isFinite(startsAt) || !Number.isFinite(endsAt) || endsAt < startsAt) {
              issues.push({
                eventNumber: componentNumbers.get(exceptionComponent) ?? null,
                kind: 'invalid-event'
              });
              continue;
            }
            if (!isWithinQuery(
              start,
              end,
              allDay,
              query,
              timeZone,
              localDay,
              startsAt,
              timedEndsAt,
              formatters
            )) continue;
            const location = eventTextProperty(exceptionComponent, 'location');
            const description = eventTextProperty(exceptionComponent, 'description');
            events.push({
              id: `${source.id}:${event.uid || `event-${eventNumber}`}:${start.toICALString()}`,
              sourceId: source.id,
              sourceName: source.name,
              title: exception.summary || '(untitled)',
              startsAt,
              endsAt,
              allDay,
              ...(location ? { location } : {}),
              ...(description ? { description } : {})
            });
          } catch {
            issues.push({
              eventNumber: componentNumbers.get(exceptionComponent) ?? null,
              kind: 'invalid-event'
            });
          }
        }
      }
    } catch {
      issues.push({ eventNumber, kind: 'invalid-event' });
    }
    if (expansionLimitEventNumber !== null) break;
  }

  if (expansionLimitEventNumber !== null && expansionLimit) {
    return expansionLimitResult(expansionLimitEventNumber, expansionLimit);
  }

  events.sort((left, right) => left.startsAt - right.startsAt);
  return {
    valid: true,
    events: query.kind === 'upcoming' ? events.slice(0, 3) : events,
    issues
  };
}

export function parseCalendarFeedForLocalDate(
  raw: string,
  source: Pick<CalendarSource, 'id' | 'name'>,
  localDate: string,
  timeZone: string
): CalendarFeedResult {
  return parseCalendarFeed(raw, source, { kind: 'local-day', localDate }, timeZone);
}

export function parseCalendarFeedForUpcoming(
  raw: string,
  source: Pick<CalendarSource, 'id' | 'name'>,
  now: number,
  timeZone: string
): CalendarFeedResult {
  return parseCalendarFeed(raw, source, { kind: 'upcoming', now }, timeZone);
}

export function parseCalendarFeedForRange(
  raw: string,
  source: Pick<CalendarSource, 'id' | 'name'>,
  start: number,
  end: number,
  timeZone: string
): CalendarFeedResult {
  return parseCalendarFeed(raw, source, { kind: 'range', start, end }, timeZone);
}
