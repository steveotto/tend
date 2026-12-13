import { isValidDate } from './money-goals.ts';
import {
  addCalendarDays,
  dateParts,
  monthIndex,
  rhythmOccurrencePeriod,
  isScheduledDate
} from './rhythm-occurrences.ts';
import { isValidTimeZone } from './rhythm-schedule.ts';
import type { RhythmSchedule } from './rhythm-schedule.ts';

export type RhythmPriorityPeriod = {
  startDate: string;
  endDateExclusive: string | null;
  timeZone?: string;
};

function mondayStart(value: string): string {
  const weekday = new Date(`${value}T00:00:00.000Z`).getUTCDay();
  return addCalendarDays(value, -((weekday + 6) % 7));
}

function monthStart(index: number): string {
  const year = Math.floor(index / 12);
  const month = (index % 12 + 12) % 12 + 1;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01`;
}

function yearStart(year: number): string {
  return `${String(year).padStart(4, '0')}-01-01`;
}

function maximumDate(left: string, right: string): string {
  return left > right ? left : right;
}

export function isRhythmPriorityPeriod(value: unknown): value is RhythmPriorityPeriod {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return Object.keys(record).every(key =>
    key === 'startDate' || key === 'endDateExclusive' || key === 'timeZone')
    && typeof record.startDate === 'string'
    && isValidDate(record.startDate)
    && (record.endDateExclusive === null
      || typeof record.endDateExclusive === 'string'
        && isValidDate(record.endDateExclusive)
        && record.startDate < record.endDateExclusive)
    && (record.timeZone === undefined
      || typeof record.timeZone === 'string' && isValidTimeZone(record.timeZone));
}

export function isRhythmPriorityActiveOnDate(
  priority: RhythmPriorityPeriod | undefined,
  date: string
): boolean {
  return priority !== undefined
    && isValidDate(date)
    && date >= priority.startDate
    && (priority.endDateExclusive === null || date < priority.endDateExclusive);
}

export function requiresCustomPriorityEndDate(schedule: RhythmSchedule): boolean {
  return schedule.frequency === 'custom'
    && schedule.unit === 'days'
    && schedule.interval > 1;
}

export function defaultCustomPriorityEndDate(occurrenceDate: string): string {
  return addCalendarDays(mondayStart(occurrenceDate), 6);
}

export function rhythmPriorityPeriodForOccurrence(input: {
  schedule: RhythmSchedule;
  occurrenceDate: string;
  currentDate: string;
  customEndDate?: string;
}): RhythmPriorityPeriod | null {
  const { schedule, occurrenceDate, currentDate, customEndDate } = input;
  if (!isValidDate(occurrenceDate) || !isValidDate(currentDate)
    || occurrenceDate < currentDate || !isScheduledDate(schedule, occurrenceDate)) return null;

  let startDate: string;
  let endDateExclusive: string;
  if (schedule.frequency === 'daily' || schedule.frequency === 'weekly'
    || schedule.frequency === 'custom' && (
      schedule.unit === 'weeks'
      || schedule.unit === 'days' && schedule.interval === 1
      || schedule.unit === 'days' && customEndDate !== undefined
    )) {
    if (schedule.frequency === 'custom' && schedule.unit === 'weeks') {
      const anchorWeek = mondayStart(schedule.startDate);
      const occurrenceWeek = mondayStart(occurrenceDate);
      const elapsedWeeks = Math.floor(
        (Date.parse(`${occurrenceWeek}T00:00:00Z`) - Date.parse(`${anchorWeek}T00:00:00Z`))
        / 604_800_000
      );
      startDate = addCalendarDays(
        anchorWeek,
        Math.floor(elapsedWeeks / schedule.interval) * schedule.interval * 7
      );
      endDateExclusive = addCalendarDays(startDate, schedule.interval * 7);
    } else {
      startDate = mondayStart(occurrenceDate);
      endDateExclusive = addCalendarDays(startDate, 7);
    }
    if (requiresCustomPriorityEndDate(schedule)) {
      if (!customEndDate || !isValidDate(customEndDate)
        || customEndDate < occurrenceDate) return null;
      endDateExclusive = addCalendarDays(customEndDate, 1);
    }
  } else if (schedule.frequency === 'monthly') {
    const period = rhythmOccurrencePeriod(schedule, occurrenceDate);
    startDate = period.startDate;
    endDateExclusive = addCalendarDays(period.endDate, 1);
  } else if (schedule.frequency === 'quarterly') {
    const period = rhythmOccurrencePeriod(schedule, occurrenceDate);
    startDate = period.startDate;
    endDateExclusive = addCalendarDays(period.endDate, 1);
  } else if (schedule.frequency === 'yearly') {
    const period = rhythmOccurrencePeriod(schedule, occurrenceDate);
    startDate = period.startDate;
    endDateExclusive = addCalendarDays(period.endDate, 1);
  } else if (schedule.unit === 'months') {
    const anchorMonth = monthIndex(schedule.startDate);
    const occurrenceMonth = monthIndex(occurrenceDate);
    const cycleStartMonth = anchorMonth
      + Math.floor((occurrenceMonth - anchorMonth) / schedule.interval) * schedule.interval;
    startDate = monthStart(cycleStartMonth);
    endDateExclusive = monthStart(cycleStartMonth + schedule.interval);
  } else if (schedule.unit === 'years') {
    const anchorYear = dateParts(schedule.startDate).year;
    const occurrenceYear = dateParts(occurrenceDate).year;
    const cycleStartYear = anchorYear
      + Math.floor((occurrenceYear - anchorYear) / schedule.interval) * schedule.interval;
    startDate = yearStart(cycleStartYear);
    endDateExclusive = yearStart(cycleStartYear + schedule.interval);
  } else {
    return null;
  }

  startDate = maximumDate(startDate, currentDate);
  if (startDate >= endDateExclusive || occurrenceDate < startDate
    || occurrenceDate >= endDateExclusive) return null;
  return { startDate, endDateExclusive };
}

export function formatRhythmPriorityDate(value: string, options: Intl.DateTimeFormatOptions = {}): string {
  if (!isValidDate(value)) throw new RangeError('A valid priority date is required.');
  const [year, month, day] = value.split('-').map(Number);
  return new Intl.DateTimeFormat(undefined, {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
    ...options
  }).format(new Date(Date.UTC(year!, month! - 1, day!, 12)));
}

export function inclusivePriorityEndDate(period: RhythmPriorityPeriod): string | null {
  return period.endDateExclusive === null ? null : addCalendarDays(period.endDateExclusive, -1);
}
