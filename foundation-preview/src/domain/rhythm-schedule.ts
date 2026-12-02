import { isValidDate } from './money-goals.ts';
import { rhythmSeasonForDate } from './rhythm-seasons.ts';
import type { RhythmPreview } from './preview-data.ts';

export const rhythmTimeOptions = [
  { value: 'anytime', label: 'Anytime' },
  { value: 'all-day', label: 'All day' },
  { value: 'early-morning', label: 'Early morning' },
  { value: 'morning', label: 'Morning' },
  { value: 'lunch', label: 'Lunch' },
  { value: 'afternoon', label: 'Afternoon' },
  { value: 'way-home', label: 'Way home' },
  { value: 'evening', label: 'Evening' },
  { value: 'bedtime', label: 'Bedtime' }
] as const;

export type CustomTimeBlockValue = `custom-time-block:${string}`;
export type RhythmTimeValue = (typeof rhythmTimeOptions)[number]['value'] | CustomTimeBlockValue;
export type RhythmTimeLabel = string;
export type RhythmTimeOption = { value: RhythmTimeValue; label: string };
export type RhythmLocalDate = string;
export type RhythmWeekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export type RhythmMonth = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;

export type RhythmPattern =
  | { kind: 'dayOfMonth'; day: number | 'last' }
  | { kind: 'ordinalWeekday'; ordinal: 1 | 2 | 3 | 4 | 'last'; weekday: RhythmWeekday };

type ScheduleDates = { endDate?: RhythmLocalDate };

export const rhythmSeasonPaletteTokens = [
  'fern',
  'sage',
  'sky',
  'ocean',
  'plum',
  'clay'
] as const;

export type RhythmSeasonPaletteToken = (typeof rhythmSeasonPaletteTokens)[number];

export const rhythmSeasonPaletteCycleTokens = [
  'fern',
  'sage',
  'sky',
  'ocean',
  'plum'
] as const satisfies readonly RhythmSeasonPaletteToken[];

export type RhythmSchedule =
  | ({ frequency: 'daily' } & ScheduleDates)
  | ({ frequency: 'weekly'; weekdays: RhythmWeekday[]; weeklyMode?: 'select-days' } & ScheduleDates)
  | ({ frequency: 'monthly'; pattern: RhythmPattern } & ScheduleDates)
  | ({ frequency: 'quarterly'; monthInQuarter: 1 | 2 | 3; pattern: RhythmPattern } & ScheduleDates)
  | ({ frequency: 'yearly'; month: RhythmMonth; pattern: RhythmPattern } & ScheduleDates)
  | { frequency: 'custom'; unit: 'days'; interval: number; startDate: RhythmLocalDate; endDate?: RhythmLocalDate }
  | { frequency: 'custom'; unit: 'weeks'; interval: number; weekdays: RhythmWeekday[]; startDate: RhythmLocalDate; endDate?: RhythmLocalDate }
  | { frequency: 'custom'; unit: 'months'; interval: number; pattern: RhythmPattern; startDate: RhythmLocalDate; endDate?: RhythmLocalDate }
  | { frequency: 'custom'; unit: 'years'; interval: number; month: RhythmMonth; pattern: RhythmPattern; startDate: RhythmLocalDate; endDate?: RhythmLocalDate };

export type RhythmFrequencyRecommendation =
  | 'daily'
  | 'weekly'
  | 'select-days'
  | 'every-two-weeks'
  | 'monthly'
  | 'quarterly'
  | 'every-three-months'
  | 'yearly';

export function effectiveRhythmSchedule(
  schedule: RhythmSchedule | undefined,
  cadence?: string
): RhythmSchedule | undefined {
  if (schedule) return schedule;
  return cadence === 'Daily' ? { frequency: 'daily' } : undefined;
}

export function rhythmScheduleForDate(
  rhythm: Pick<RhythmPreview, 'schedule' | 'cadence' | 'scoring'>,
  date: string
): RhythmSchedule | undefined {
  if (!isValidDate(date)) return undefined;
  if (rhythm.scoring) {
    const season = rhythmSeasonForDate(rhythm.scoring.scheduleHistory, date);
    return season?.kind === 'scheduled' ? season.schedule : undefined;
  }
  return effectiveRhythmSchedule(rhythm.schedule, rhythm.cadence);
}

export type RhythmScheduleSegment = {
  kind: 'scheduled';
  id: string;
  startDate: RhythmLocalDate;
  schedule: RhythmSchedule;
  timeOfDay?: RhythmTimeValue;
  contextCadence?: string;
  name?: string;
  note?: string;
  paletteToken: RhythmSeasonPaletteToken;
};

export type UnknownRhythmScheduleSegment = {
  kind: 'unknown';
  id: string;
  startDate: RhythmLocalDate;
  endDate?: RhythmLocalDate;
  descriptiveCadence?: string;
  paletteToken: RhythmSeasonPaletteToken;
};

export type RhythmScheduleHistorySegment = RhythmScheduleSegment | UnknownRhythmScheduleSegment;

export type RhythmScheduleSegmentV8 = {
  startDate: RhythmLocalDate;
  endDate?: RhythmLocalDate;
  schedule: RhythmSchedule;
};

export type RhythmScoringMetadataV8 = {
  trackingStartDate: RhythmLocalDate;
  timeZone: string;
  scheduleHistory: RhythmScheduleSegmentV8[];
};

export type RhythmScoringMetadata = {
  trackingStartDate: RhythmLocalDate;
  timeZone: string;
  scheduleHistory: RhythmScheduleHistorySegment[];
};

export type RhythmScheduleValidation =
  | { valid: true; schedule: RhythmSchedule }
  | { valid: false; errors: string[] };

const timeValueByLabel = new Map<string, RhythmTimeValue>(
  rhythmTimeOptions.map(option => [option.label, option.value])
);
const labelByTimeValue: Record<(typeof rhythmTimeOptions)[number]['value'], RhythmTimeLabel> = {
  anytime: 'Anytime',
  'all-day': 'All day',
  'early-morning': 'Early morning',
  morning: 'Morning',
  lunch: 'Lunch',
  afternoon: 'Afternoon',
  'way-home': 'Way home',
  evening: 'Evening',
  bedtime: 'Bedtime'
};
const legacyTimeValues = new Map<string, RhythmTimeValue>([
  ['Anytime', 'anytime'],
  ['Morning', 'morning'],
  ['Afternoon', 'afternoon'],
  ['Evening', 'evening']
]);
const historicalTimeValueAliases = new Map<string, RhythmTimeValue>([
  ['All-day', 'all-day']
]);
const weekdays = new Set([0, 1, 2, 3, 4, 5, 6]);
const months = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
const commonKeys = ['frequency', 'endDate'];
const customKeys = ['frequency', 'unit', 'interval', 'startDate', 'endDate'];
const patternKeys = {
  dayOfMonth: ['kind', 'day'],
  ordinalWeekday: ['kind', 'ordinal', 'weekday']
} as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).every(key => keys.includes(key));
}

function isWeekday(value: unknown): value is RhythmWeekday {
  return typeof value === 'number' && Number.isInteger(value) && weekdays.has(value);
}

function isWeekdayList(value: unknown): value is RhythmWeekday[] {
  if (!Array.isArray(value) || value.length === 0) return false;
  const selected = new Set<number>();
  for (const weekday of value) {
    if (!isWeekday(weekday) || selected.has(weekday)) return false;
    selected.add(weekday);
  }
  return true;
}

function isMonth(value: unknown): value is RhythmMonth {
  return typeof value === 'number' && Number.isInteger(value) && months.has(value);
}

function isPattern(value: unknown): value is RhythmPattern {
  if (!isRecord(value) || typeof value.kind !== 'string') return false;
  if (value.kind === 'dayOfMonth') {
    return hasOnlyKeys(value, patternKeys.dayOfMonth)
      && (value.day === 'last'
        || typeof value.day === 'number' && Number.isInteger(value.day) && value.day >= 1 && value.day <= 31);
  }
  if (value.kind === 'ordinalWeekday') {
    return hasOnlyKeys(value, patternKeys.ordinalWeekday)
      && (value.ordinal === 1 || value.ordinal === 2 || value.ordinal === 3 || value.ordinal === 4 || value.ordinal === 'last')
      && isWeekday(value.weekday);
  }
  return false;
}

function isValidOptionalEndDate(record: Record<string, unknown>): boolean {
  if (record.endDate === undefined) return true;
  if (typeof record.endDate !== 'string' || !isValidDate(record.endDate)) return false;
  if (record.startDate !== undefined) {
    return typeof record.startDate === 'string'
      && isValidDate(record.startDate)
      && record.endDate >= record.startDate;
  }
  return true;
}

export function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > 100) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format(0);
    return true;
  } catch {
    return false;
  }
}

function isRhythmSchedule(value: unknown, allowWeeklyMode = true): value is RhythmSchedule {
  if (!isRecord(value) || typeof value.frequency !== 'string') {
    return false;
  }

  let valid = false;
  if (value.frequency === 'daily') {
    valid = hasOnlyKeys(value, commonKeys) && isValidOptionalEndDate(value);
  } else if (value.frequency === 'weekly') {
    valid = hasOnlyKeys(value, [...commonKeys, 'weekdays', ...(allowWeeklyMode ? ['weeklyMode'] : [])])
      && isWeekdayList(value.weekdays)
      && (value.weeklyMode === undefined
        || value.weeklyMode === 'select-days')
      && isValidOptionalEndDate(value);
  } else if (value.frequency === 'monthly') {
    valid = hasOnlyKeys(value, [...commonKeys, 'pattern'])
      && isPattern(value.pattern)
      && isValidOptionalEndDate(value);
  } else if (value.frequency === 'quarterly') {
    valid = hasOnlyKeys(value, [...commonKeys, 'monthInQuarter', 'pattern'])
      && (value.monthInQuarter === 1 || value.monthInQuarter === 2 || value.monthInQuarter === 3)
      && isPattern(value.pattern)
      && isValidOptionalEndDate(value);
  } else if (value.frequency === 'yearly') {
    valid = hasOnlyKeys(value, [...commonKeys, 'month', 'pattern'])
      && isMonth(value.month)
      && isPattern(value.pattern)
      && isValidOptionalEndDate(value);
  } else if (value.frequency === 'custom') {
    const commonValid = Number.isInteger(value.interval)
      && typeof value.interval === 'number'
      && value.interval >= 1
      && value.interval <= 365
      && typeof value.startDate === 'string'
      && isValidDate(value.startDate)
      && isValidOptionalEndDate(value);
    if (commonValid && value.unit === 'days') {
      valid = hasOnlyKeys(value, customKeys);
    } else if (commonValid && value.unit === 'weeks') {
      valid = hasOnlyKeys(value, [...customKeys, 'weekdays']) && isWeekdayList(value.weekdays);
    } else if (commonValid && value.unit === 'months') {
      valid = hasOnlyKeys(value, [...customKeys, 'pattern']) && isPattern(value.pattern);
    } else if (commonValid && value.unit === 'years') {
      valid = hasOnlyKeys(value, [...customKeys, 'month', 'pattern'])
        && isMonth(value.month)
        && isPattern(value.pattern);
    }
  }

  return valid;
}

export function validateRhythmSchedule(value: unknown, allowWeeklyMode = true): RhythmScheduleValidation {
  if (isRhythmSchedule(value, allowWeeklyMode)) return { valid: true, schedule: value };
  return {
    valid: false,
    errors: [isRecord(value) ? 'The schedule contains missing, invalid, or unsupported fields.' : 'Choose a supported schedule.']
  };
}

export function validateRhythmScoringMetadata(
  value: unknown,
  allowWeeklyMode = true
): value is RhythmScoringMetadata {
  if (!isRecord(value) || !hasOnlyKeys(value, ['trackingStartDate', 'timeZone', 'scheduleHistory'])
    || typeof value.trackingStartDate !== 'string' || !isValidDate(value.trackingStartDate)
    || !isValidTimeZone(value.timeZone) || !Array.isArray(value.scheduleHistory)
    || value.scheduleHistory.length === 0) return false;

  const seasonIds = new Set<string>();
  let previousStart = '';
  for (let index = 0; index < value.scheduleHistory.length; index += 1) {
    const segment: unknown = value.scheduleHistory[index];
    if (!isRecord(segment) || !hasOnlyKeys(segment, [
      'kind', 'id', 'startDate', 'endDate', 'schedule', 'timeOfDay', 'contextCadence', 'descriptiveCadence', 'name', 'note', 'paletteToken'
    ]) || typeof segment.id !== 'string' || segment.id.trim().length === 0
      || segment.id.length > 160 || seasonIds.has(segment.id)
      || typeof segment.startDate !== 'string' || !isValidDate(segment.startDate)
      || (segment.endDate !== undefined
        && (typeof segment.endDate !== 'string' || !isValidDate(segment.endDate) || segment.endDate < segment.startDate))
      || (index > 0 && segment.startDate <= previousStart)
      || typeof segment.paletteToken !== 'string'
      || !rhythmSeasonPaletteTokens.includes(segment.paletteToken as RhythmSeasonPaletteToken)) return false;
    const knownSegment = segment.kind === 'scheduled'
      && validateRhythmSchedule(segment.schedule, allowWeeklyMode).valid
      && segment.endDate === undefined
      && (segment.timeOfDay === undefined || isRhythmTimeValue(segment.timeOfDay))
      && segment.descriptiveCadence === undefined
      && (segment.contextCadence === undefined
        || typeof segment.contextCadence === 'string' && segment.contextCadence.length <= 160);
    const unknownSegment = segment.kind === 'unknown'
      && segment.schedule === undefined
      && segment.timeOfDay === undefined
      && segment.contextCadence === undefined
      && segment.name === undefined
      && segment.note === undefined
      && (segment.descriptiveCadence === undefined
        || typeof segment.descriptiveCadence === 'string' && segment.descriptiveCadence.length <= 160);
    if ((!knownSegment && !unknownSegment)
      || (segment.kind === 'scheduled'
        && (segment.name !== undefined
          && (typeof segment.name !== 'string' || segment.name.length > 80)
          || segment.note !== undefined
          && (typeof segment.note !== 'string' || segment.note.length > 1000)))) return false;
    seasonIds.add(segment.id);
    previousStart = segment.startDate;
  }
  const history = value.scheduleHistory as unknown as RhythmScheduleHistorySegment[];
  const firstKnownIndex = history.findIndex(segment => segment.kind === 'scheduled');
  if (firstKnownIndex < 0 || history.at(-1)?.kind !== 'scheduled'
    || (firstKnownIndex === 0
      ? history[0]?.startDate !== value.trackingStartDate
      : history[firstKnownIndex]?.startDate !== value.trackingStartDate)) return false;
  for (let index = 0; index < history.length; index += 1) {
    const segment = history[index];
    const next = history[index + 1];
    const endDate = segment?.kind === 'scheduled' ? segment.schedule.endDate : segment?.endDate;
    if (endDate !== undefined && next && endDate >= next.startDate) return false;
  }
  return true;
}

export function validateRhythmScoringMetadataV8(value: unknown): value is RhythmScoringMetadataV8 {
  if (!isRecord(value) || !hasOnlyKeys(value, ['trackingStartDate', 'timeZone', 'scheduleHistory'])
    || typeof value.trackingStartDate !== 'string' || !isValidDate(value.trackingStartDate)
    || !isValidTimeZone(value.timeZone) || !Array.isArray(value.scheduleHistory)
    || value.scheduleHistory.length === 0) return false;

  let expectedStart = value.trackingStartDate;
  for (let index = 0; index < value.scheduleHistory.length; index += 1) {
    const segment: unknown = value.scheduleHistory[index];
    if (!isRecord(segment) || !hasOnlyKeys(segment, ['startDate', 'endDate', 'schedule'])
      || segment.startDate !== expectedStart || typeof segment.startDate !== 'string'
      || !isValidDate(segment.startDate)       || !validateRhythmSchedule(segment.schedule, false).valid) return false;
    const isLast = index === value.scheduleHistory.length - 1;
    if (isLast !== (segment.endDate === undefined)) return false;
    if (segment.endDate !== undefined) {
      if (typeof segment.endDate !== 'string' || !isValidDate(segment.endDate)
        || segment.endDate < segment.startDate) return false;
      const [year, month, day] = segment.endDate.split('-').map(Number);
      const nextDate = new Date(0);
      nextDate.setUTCFullYear(year!, month! - 1, day! + 1);
      nextDate.setUTCHours(0, 0, 0, 0);
      expectedStart = [
        String(nextDate.getUTCFullYear()).padStart(4, '0'),
        String(nextDate.getUTCMonth() + 1).padStart(2, '0'),
        String(nextDate.getUTCDate()).padStart(2, '0')
      ].join('-');
    }
  }
  return true;
}

export function validateRhythmScoringMetadataV10(value: unknown): value is RhythmScoringMetadata {
  if (!isRecord(value) || !hasOnlyKeys(value, ['trackingStartDate', 'timeZone', 'scheduleHistory'])
    || typeof value.trackingStartDate !== 'string' || !isValidDate(value.trackingStartDate)
    || !isValidTimeZone(value.timeZone) || !Array.isArray(value.scheduleHistory)
    || value.scheduleHistory.length === 0) return false;

  const ids = new Set<string>();
  let previousStart = '';
  for (let index = 0; index < value.scheduleHistory.length; index += 1) {
    const segment: unknown = value.scheduleHistory[index];
    if (!isRecord(segment)) return false;
    const schedule = segment.schedule;
    if (!isRecord(segment) || !hasOnlyKeys(segment, [
      'kind', 'id', 'startDate', 'schedule', 'contextCadence', 'name', 'note', 'paletteToken'
    ]) || segment.kind !== 'scheduled'
      || typeof segment.id !== 'string' || !segment.id.trim() || segment.id.length > 160 || ids.has(segment.id)
      || typeof segment.startDate !== 'string' || !isValidDate(segment.startDate)
      || (index > 0 && segment.startDate <= previousStart)
      || !validateRhythmSchedule(schedule, false).valid
      || typeof segment.paletteToken !== 'string'
      || !rhythmSeasonPaletteTokens.includes(segment.paletteToken as RhythmSeasonPaletteToken)
      || (segment.contextCadence !== undefined
        && (typeof segment.contextCadence !== 'string' || segment.contextCadence.length > 160))
      || (segment.name !== undefined && (typeof segment.name !== 'string' || segment.name.length > 80))
      || (segment.note !== undefined && (typeof segment.note !== 'string' || segment.note.length > 1000))) return false;
    ids.add(segment.id);
    previousStart = segment.startDate;
    if (isRecord(schedule) && typeof schedule.endDate === 'string') {
      const next: unknown = value.scheduleHistory[index + 1];
      if (isRecord(next) && typeof next.startDate === 'string' && schedule.endDate >= next.startDate) return false;
    }
  }
  return value.scheduleHistory[0]?.startDate === value.trackingStartDate;
}

export function validateRhythmScoringMetadataV11(value: unknown): value is RhythmScoringMetadata {
  return validateRhythmScoringMetadata(value, false);
}

export function isRhythmTimeValue(value: unknown): value is RhythmTimeValue {
  return typeof value === 'string'
    && (rhythmTimeOptions.some(option => option.value === value)
      || /^custom-time-block:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value));
}

export function rhythmTimeLabel(
  value: RhythmTimeValue,
  options: readonly RhythmTimeOption[] = rhythmTimeOptions
): RhythmTimeLabel {
  return options.find(option => option.value === value)?.label
    ?? (value in labelByTimeValue
      ? labelByTimeValue[value as keyof typeof labelByTimeValue]
      : 'Time block unavailable');
}

export function rhythmTimeValueFromLabel(
  label: string,
  options: readonly RhythmTimeOption[] = rhythmTimeOptions
): RhythmTimeValue | undefined {
  return options.find(option => option.label === label)?.value
    ?? timeValueByLabel.get(label)
    ?? historicalTimeValueAliases.get(label);
}

export function rhythmTimeValueFromLegacyLabel(label: string): RhythmTimeValue | undefined {
  return legacyTimeValues.get(label)
    ?? timeValueByLabel.get(label)
    ?? historicalTimeValueAliases.get(label);
}

export function rhythmWeekdayName(weekday: RhythmWeekday): string {
  return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][weekday]!;
}

function monthName(month: RhythmMonth): string {
  return ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][month - 1]!;
}

function ordinalWord(ordinal: number | 'last'): string {
  if (ordinal === 'last') return 'last';
  return ['first', 'second', 'third', 'fourth'][ordinal - 1] ?? `${ordinal}th`;
}

function dayOrdinal(day: number): string {
  const remainder = day % 100;
  const suffix = remainder >= 11 && remainder <= 13
    ? 'th'
    : day % 10 === 1 ? 'st' : day % 10 === 2 ? 'nd' : day % 10 === 3 ? 'rd' : 'th';
  return `${day}${suffix}`;
}

function patternDescription(pattern: RhythmPattern): string {
  return pattern.kind === 'dayOfMonth'
    ? pattern.day === 'last' ? 'last day' : `${dayOrdinal(pattern.day)} day`
    : `${ordinalWord(pattern.ordinal)} ${rhythmWeekdayName(pattern.weekday)}`;
}

function naturalList(items: readonly string[]): string {
  if (items.length < 2) return items[0] ?? '';
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, and ${items.at(-1)}`;
}

function weekdayListSummary(selected: readonly RhythmWeekday[]): string {
  return naturalList([...selected].sort((left, right) => left - right).map(rhythmWeekdayName));
}

function shortWeekdayName(weekday: RhythmWeekday): string {
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][weekday]!;
}

function compactPatternSummary(
  pattern: RhythmPattern,
  weekdayName: (weekday: RhythmWeekday) => string = shortWeekdayName
): string {
  if (pattern.kind === 'dayOfMonth') {
    return pattern.day === 'last' ? 'Last day' : dayOrdinal(pattern.day);
  }
  const ordinal = pattern.ordinal === 'last'
    ? 'Last'
    : ['First', 'Second', 'Third', 'Fourth'][pattern.ordinal - 1]!;
  return `${ordinal} ${weekdayName(pattern.weekday)}`;
}

function compactWeekdaysSummary(selected: readonly RhythmWeekday[]): string {
  const sorted = [...selected].sort((left, right) => left - right);
  if (sorted.length === 7) return 'Daily';
  if (sorted.join(',') === '1,2,3,4,5') return 'Weekdays';
  if (sorted.join(',') === '0,6') return 'Weekends';
  if (sorted.length === 1) return rhythmWeekdayName(sorted[0]!);
  return sorted.map(shortWeekdayName).join(' · ');
}

function cardFooterWeekdayName(weekday: RhythmWeekday): string {
  return ['Su', 'M', 'T', 'W', 'R', 'F', 'S'][weekday]!;
}

function cardFooterWeekdaysSummary(selected: readonly RhythmWeekday[]): string {
  const sorted = [...selected].sort((left, right) => left - right);
  if (sorted.length === 7) return 'Daily';
  if (sorted.length === 1) return rhythmWeekdayName(sorted[0]!);
  return sorted.map(cardFooterWeekdayName).join(' · ');
}

function formatLocalDate(value: RhythmLocalDate): string {
  const [year, month, day] = value.split('-').map(Number);
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric'
  }).format(new Date(year!, month! - 1, day!));
}

export function formatRhythmSchedule(
  schedule: RhythmSchedule,
  mode: 'compact' | 'card-footer' | 'detailed' = 'detailed'
): string {
  if (mode !== 'detailed') {
    const cardFooter = mode === 'card-footer';
    let compact: string;
    switch (schedule.frequency) {
      case 'daily':
        compact = 'Daily';
        break;
      case 'weekly':
        compact = schedule.weeklyMode === 'select-days'
          ? `Select days · ${schedule.weekdays.map(cardFooter ? cardFooterWeekdayName : shortWeekdayName).join(' · ')}`
          : cardFooter
            ? cardFooterWeekdaysSummary(schedule.weekdays)
            : compactWeekdaysSummary(schedule.weekdays);
        break;
      case 'monthly':
        compact = `Monthly · ${compactPatternSummary(
          schedule.pattern,
          cardFooter ? cardFooterWeekdayName : shortWeekdayName
        )}`;
        break;
      case 'quarterly':
        compact = 'Quarterly';
        break;
      case 'yearly':
        compact = schedule.pattern.kind === 'dayOfMonth'
          ? `Yearly · ${monthName(schedule.month).slice(0, 3)} ${schedule.pattern.day === 'last' ? 'Last day' : schedule.pattern.day}`
          : `Yearly · ${schedule.pattern.ordinal === 'last'
            ? `Last ${(cardFooter ? cardFooterWeekdayName : shortWeekdayName)(schedule.pattern.weekday)}`
            : `${dayOrdinal(schedule.pattern.ordinal)} ${(cardFooter ? cardFooterWeekdayName : shortWeekdayName)(schedule.pattern.weekday)}`} · ${monthName(schedule.month).slice(0, 3)}`;
        break;
      case 'custom':
        if (schedule.unit === 'days') {
          compact = `Every ${schedule.interval} ${schedule.interval === 1 ? 'day' : 'days'}`;
        } else if (schedule.unit === 'weeks') {
          compact = `Every ${schedule.interval} ${schedule.interval === 1 ? 'week' : 'weeks'}`
            + (schedule.weekdays.length ? ` · ${schedule.weekdays
              .slice().sort((left, right) => left - right)
              .map(cardFooter ? cardFooterWeekdayName : shortWeekdayName)
              .join(' · ')}` : '');
        } else if (schedule.unit === 'months') {
          compact = `Every ${schedule.interval} ${schedule.interval === 1 ? 'month' : 'months'} · ${compactPatternSummary(
            schedule.pattern,
            cardFooter ? cardFooterWeekdayName : shortWeekdayName
          )}`;
        } else {
          compact = `Every ${schedule.interval} ${schedule.interval === 1 ? 'year' : 'years'} · ${monthName(schedule.month).slice(0, 3)} ${compactPatternSummary(
            schedule.pattern,
            cardFooter ? cardFooterWeekdayName : shortWeekdayName
          )}`;
        }
        break;
    }
    return compact;
  }

  let summary: string;
  switch (schedule.frequency) {
    case 'daily':
      summary = 'Every day';
      break;
    case 'weekly':
      summary = schedule.weeklyMode === 'select-days'
        ? `Selected days: ${weekdayListSummary(schedule.weekdays)}`
        : schedule.weekdays.length
          ? `Every week on ${weekdayListSummary(schedule.weekdays)}`
          : 'Every week';
      break;
    case 'monthly':
      summary = `The ${patternDescription(schedule.pattern)} of every month`;
      break;
    case 'quarterly':
      summary = `The ${patternDescription(schedule.pattern)} of the ${ordinalWord(schedule.monthInQuarter)} month of every quarter`;
      break;
    case 'yearly':
      summary = `The ${patternDescription(schedule.pattern)} of ${monthName(schedule.month)} every year`;
      break;
    case 'custom':
      if (schedule.unit === 'days') {
        summary = `Every ${schedule.interval} ${schedule.interval === 1 ? 'day' : 'days'}`;
      } else if (schedule.unit === 'weeks') {
        summary = `Every ${schedule.interval} ${schedule.interval === 1 ? 'week' : 'weeks'}`
          + (schedule.weekdays.length ? ` on ${weekdayListSummary(schedule.weekdays)}` : '');
      } else if (schedule.unit === 'months') {
        summary = `Every ${schedule.interval} ${schedule.interval === 1 ? 'month' : 'months'} on ${patternDescription(schedule.pattern)}`;
      } else {
        summary = `Every ${schedule.interval} ${schedule.interval === 1 ? 'year' : 'years'} in ${monthName(schedule.month)} on ${patternDescription(schedule.pattern)}`;
      }
      summary += `, starting ${formatLocalDate(schedule.startDate)}`;
      break;
  }
  if (schedule.endDate) summary += `${schedule.frequency === 'custom' ? ' and ending' : ', ending'} ${formatLocalDate(schedule.endDate)}`;
  return `${summary}.`;
}

export function rhythmScheduleSummary(schedule: RhythmSchedule): string {
  return formatRhythmSchedule(schedule, 'detailed');
}

export function rhythmSummary(schedule: RhythmSchedule, timeOfDay: RhythmTimeValue): string {
  return `${rhythmScheduleSummary(schedule).replace(/\.$/, '')} · ${rhythmTimeLabel(timeOfDay)}.`;
}
