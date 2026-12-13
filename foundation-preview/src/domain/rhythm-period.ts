import { addCalendarDays } from './rhythm-occurrences.ts';
import { isValidDate } from './money-goals.ts';

export type RhythmPeriodPreset = 'today' | 'this-week' | 'this-month' | 'indefinite' | 'custom';

export type RhythmPeriodSelection = {
  preset: RhythmPeriodPreset;
  startDate: string;
  endDateInclusive: string | null;
};

export type ResolvedRhythmPeriod = {
  startDate: string;
  endDateExclusive: string | null;
};

function mondayStart(value: string): string {
  const weekday = new Date(`${value}T00:00:00.000Z`).getUTCDay();
  return addCalendarDays(value, -((weekday + 6) % 7));
}

function lastDayOfMonth(value: string): string {
  const [year, month] = value.split('-').map(Number);
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(
    new Date(Date.UTC(year!, month!, 0)).getUTCDate()
  ).padStart(2, '0')}`;
}

export function resolveRhythmPeriod(
  selection: RhythmPeriodSelection,
  currentDate: string
): ResolvedRhythmPeriod | null {
  if (!isValidDate(currentDate)) return null;
  const startDate = selection.preset === 'custom' ? selection.startDate : currentDate;
  if (!isValidDate(startDate)) return null;

  let endDateInclusive: string | null;
  switch (selection.preset) {
    case 'today':
      endDateInclusive = currentDate;
      break;
    case 'this-week':
      endDateInclusive = addCalendarDays(mondayStart(currentDate), 6);
      break;
    case 'this-month':
      endDateInclusive = lastDayOfMonth(currentDate);
      break;
    case 'indefinite':
      endDateInclusive = null;
      break;
    case 'custom':
      endDateInclusive = selection.endDateInclusive;
      break;
  }
  if (endDateInclusive !== null
    && (!isValidDate(endDateInclusive) || endDateInclusive < startDate)) return null;
  return {
    startDate,
    endDateExclusive: endDateInclusive === null
      ? null
      : addCalendarDays(endDateInclusive, 1)
  };
}

export function presetForExistingRhythmPeriod(
  period: ResolvedRhythmPeriod,
  currentDate: string
): RhythmPeriodSelection {
  if (period.endDateExclusive === null) {
    return { preset: 'indefinite', startDate: period.startDate, endDateInclusive: null };
  }
  const inclusiveEnd = addCalendarDays(period.endDateExclusive, -1);
  const today = resolveRhythmPeriod({ preset: 'today', startDate: currentDate, endDateInclusive: currentDate }, currentDate);
  const week = resolveRhythmPeriod({ preset: 'this-week', startDate: currentDate, endDateInclusive: currentDate }, currentDate);
  const month = resolveRhythmPeriod({ preset: 'this-month', startDate: currentDate, endDateInclusive: currentDate }, currentDate);
  if (today?.startDate === period.startDate && today.endDateExclusive === period.endDateExclusive) {
    return { preset: 'today', startDate: period.startDate, endDateInclusive: inclusiveEnd };
  }
  if (week?.startDate === period.startDate && week.endDateExclusive === period.endDateExclusive) {
    return { preset: 'this-week', startDate: period.startDate, endDateInclusive: inclusiveEnd };
  }
  if (month?.startDate === period.startDate && month.endDateExclusive === period.endDateExclusive) {
    return { preset: 'this-month', startDate: period.startDate, endDateInclusive: inclusiveEnd };
  }
  return { preset: 'custom', startDate: period.startDate, endDateInclusive: inclusiveEnd };
}

export function formatRhythmPeriodDate(value: string, options: Intl.DateTimeFormatOptions = {}): string {
  if (!isValidDate(value)) throw new RangeError('A valid Rhythm period date is required.');
  const [year, month, day] = value.split('-').map(Number);
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
    ...options
  }).format(new Date(Date.UTC(year!, month! - 1, day!, 12)));
}
