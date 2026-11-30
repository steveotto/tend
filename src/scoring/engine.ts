import type { RhythmSchedule, RhythmWeekday } from '../../foundation-preview/src/domain/rhythm-schedule.ts';

export const CONSISTENCY_WEIGHT = 0.75;
export const ON_TRACK_WEIGHT = 0.25;
export const POINTS_PER_CONSECUTIVE_MISS = 10;
export const CUSTOM_WEEKS_CONSISTENCY_WINDOW_DAYS = 84;

export type ScoreMetric =
  | { kind: 'scored'; score: number }
  | {
      kind: 'unscored';
      reason: 'missing-clock' | 'not-due-yet' | 'no-due-occurrences' | 'opening-time-uncertain';
    };

export type RhythmScore = {
  kind: 'rhythm-score';
  rhythmId: string;
  scoreClockStartDate: string | null;
  consistencyWindow: { startDate: string; endDate: string };
  onTrackOccurrences: readonly {
    dueDate: string;
    periodStartDate: string;
    periodEndDate: string;
    completed: boolean;
    outstanding: boolean;
    missed: boolean;
    onTrack: number | null;
  }[];
  occurrences: readonly {
    dueDate: string;
    periodStartDate: string;
    periodEndDate: string;
    completed: boolean;
    missed: boolean;
    onTrack: number | null;
  }[];
  consistency: ScoreMetric;
  onTrack: ScoreMetric;
  health: number | null;
};

export type RhythmScoreInput = {
  rhythmId: string;
  schedule: RhythmSchedule;
  createdDate?: string;
  createdLocalTime?: string;
  createdDueTime?: string;
  explicitStartDate?: string;
  completionDates: readonly string[];
  asOfDate: string;
  asOfTime?: string;
  dueTime?: string;
};

export type ScoreComponents = {
  consistency: number;
  onTrack: number;
};

export type RollupScore = {
  consistency: number | null;
  onTrack: number | null;
  health: number | null;
  scoredCount: number;
  totalCount: number;
};

export type ConsistencyWindow = {
  startDate: string;
  endDate: string;
  dueDates: readonly string[];
};

type DueOccurrence = {
  dueDate: string;
  periodStartDate: string;
  periodEndDate: string;
};

type WindowLength = { days?: number; months?: number };

const DAY_MS = 86_400_000;
const MAX_SCHEDULE_SEARCH_DAYS = 366 * 100;

export function isValidLocalDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function addDays(value: string, amount: number): string {
  assertDate(value);
  if (!Number.isInteger(amount)) throw new RangeError('A whole-day offset is required.');
  return new Date(Date.parse(`${value}T00:00:00.000Z`) + amount * DAY_MS)
    .toISOString().slice(0, 10);
}

export function rhythmOpportunityGraceExpired(input: {
  schedule: RhythmSchedule;
  opportunityEndDate: string;
  asOfDate: string;
  asOfTime?: string;
  dueTime?: string;
}): boolean {
  if (input.opportunityEndDate >= input.asOfDate) return false;
  const isPeriodBased = isPeriodBasedSchedule(input.schedule);
  if (isPeriodBased
    || input.asOfTime === undefined
    || input.dueTime === undefined
    || input.opportunityEndDate !== addDays(input.asOfDate, -1)) {
    return true;
  }
  return input.asOfTime >= input.dueTime;
}

export function rhythmOpportunityStarted(input: {
  opportunityStartDate: string;
  asOfDate: string;
  asOfTime?: string;
  dueTime?: string;
}): boolean | null {
  if (input.opportunityStartDate < input.asOfDate) return true;
  if (input.opportunityStartDate > input.asOfDate) return false;
  if (input.asOfTime === undefined || input.dueTime === undefined) return null;
  return input.asOfTime >= input.dueTime;
}

function isPeriodBasedSchedule(schedule: RhythmSchedule): boolean {
  return schedule.frequency === 'monthly'
    || schedule.frequency === 'quarterly'
    || schedule.frequency === 'yearly'
    || schedule.frequency === 'weekly'
      && schedule.weekdays.length === 1
      && schedule.weeklyMode !== 'select-days';
}

function assertDate(value: string): void {
  if (!isValidLocalDate(value)) throw new RangeError(`Invalid local date: ${value}`);
}

function weekday(value: string): RhythmWeekday {
  return new Date(`${value}T00:00:00.000Z`).getUTCDay() as RhythmWeekday;
}

function monthParts(value: string): { year: number; month: number; day: number } {
  const [year, month, day] = value.split('-').map(Number);
  return { year: year!, month: month!, day: day! };
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function addMonths(value: string, amount: number): string {
  const { year, month, day } = monthParts(value);
  const index = year * 12 + month - 1 + amount;
  const nextYear = Math.floor(index / 12);
  const nextMonth = index % 12 + 1;
  return [
    String(nextYear).padStart(4, '0'),
    String(nextMonth).padStart(2, '0'),
    String(Math.min(day, daysInMonth(nextYear, nextMonth))).padStart(2, '0')
  ].join('-');
}

function startOfWeek(value: string): string {
  return addDays(value, -((weekday(value) + 6) % 7));
}

function monthIndex(value: string): number {
  const { year, month } = monthParts(value);
  return year * 12 + month - 1;
}

function patternMatches(
  pattern: Extract<RhythmSchedule, { frequency: 'monthly' }>['pattern'],
  value: string
): boolean {
  const { year, month, day } = monthParts(value);
  if (pattern.kind === 'dayOfMonth') {
    return pattern.day === 'last'
      ? day === daysInMonth(year, month)
      : day === pattern.day;
  }
  const dayOfWeek = weekday(value);
  if (dayOfWeek !== pattern.weekday) return false;
  if (pattern.ordinal === 'last') return day + 7 > daysInMonth(year, month);
  return Math.floor((day - 1) / 7) + 1 === pattern.ordinal;
}

function isScheduledDate(schedule: RhythmSchedule, date: string): boolean {
  if (schedule.endDate !== undefined && date > schedule.endDate) return false;
  const { year, month } = monthParts(date);
  if (schedule.frequency === 'daily') return true;
  if (schedule.frequency === 'weekly') return schedule.weekdays.includes(weekday(date));
  if (schedule.frequency === 'monthly') return patternMatches(schedule.pattern, date);
  if (schedule.frequency === 'quarterly') {
    return (month - 1) % 3 + 1 === schedule.monthInQuarter
      && patternMatches(schedule.pattern, date);
  }
  if (schedule.frequency === 'yearly') {
    return month === schedule.month && patternMatches(schedule.pattern, date);
  }

  if (date < schedule.startDate) return false;
  if (schedule.unit === 'days') {
    return dateDifference(schedule.startDate, date) % schedule.interval === 0;
  }
  if (schedule.unit === 'weeks') {
    const weekOffset = Math.floor(dateDifference(startOfWeek(schedule.startDate), startOfWeek(date)) / 7);
    return weekOffset >= 0
      && weekOffset % schedule.interval === 0
      && schedule.weekdays.includes(weekday(date));
  }
  if (schedule.unit === 'months') {
    return (monthIndex(date) - monthIndex(schedule.startDate)) % schedule.interval === 0
      && patternMatches(schedule.pattern, date);
  }
  return (year - monthParts(schedule.startDate).year) % schedule.interval === 0
    && month === schedule.month
    && patternMatches(schedule.pattern, date);
}

function dateDifference(start: string, end: string): number {
  return Math.floor((Date.parse(`${end}T00:00:00.000Z`) - Date.parse(`${start}T00:00:00.000Z`)) / DAY_MS);
}

function occurrencePeriod(schedule: RhythmSchedule, dueDate: string): DueOccurrence {
  const boundedPeriod = (periodStartDate: string, periodEndDate: string): DueOccurrence => ({
    dueDate,
    periodStartDate,
    periodEndDate: schedule.endDate !== undefined && schedule.endDate < periodEndDate
      ? schedule.endDate
      : periodEndDate
  });
  if (schedule.frequency === 'weekly' && schedule.weekdays.length === 1
    && schedule.weeklyMode !== 'select-days') {
    const periodStartDate = startOfWeek(dueDate);
    return boundedPeriod(periodStartDate, addDays(periodStartDate, 6));
  }
  if (schedule.frequency === 'monthly') {
    const { year, month } = monthParts(dueDate);
    const periodStartDate = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01`;
    return boundedPeriod(
      periodStartDate,
      `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(daysInMonth(year, month)).padStart(2, '0')}`
    );
  }
  if (schedule.frequency === 'quarterly') {
    const { year, month } = monthParts(dueDate);
    const firstMonth = Math.floor((month - 1) / 3) * 3 + 1;
    return boundedPeriod(
      `${String(year).padStart(4, '0')}-${String(firstMonth).padStart(2, '0')}-01`,
      `${String(year).padStart(4, '0')}-${String(firstMonth + 2).padStart(2, '0')}-${String(daysInMonth(year, firstMonth + 2)).padStart(2, '0')}`
    );
  }
  if (schedule.frequency === 'yearly') {
    const { year } = monthParts(dueDate);
    return boundedPeriod(`${String(year).padStart(4, '0')}-01-01`, `${String(year).padStart(4, '0')}-12-31`);
  }
  return { dueDate, periodStartDate: dueDate, periodEndDate: dueDate };
}

function completedCurrentPeriodDueOccurrences(
  schedule: RhythmSchedule,
  asOfDate: string,
  scoreClockStartDate: string,
  completionDates: ReadonlySet<string>
): DueOccurrence[] {
  if (!isPeriodBasedSchedule(schedule)) return [];
  const currentPeriod = occurrencePeriod(schedule, asOfDate);
  if (currentPeriod.periodEndDate <= asOfDate
    || currentPeriod.periodEndDate < scoreClockStartDate
    || ![...completionDates].some(date =>
      date >= currentPeriod.periodStartDate
      && date <= asOfDate
      && date >= scoreClockStartDate
    )) {
    return [];
  }
  return dueOccurrencesBetween(schedule, addDays(asOfDate, 1), currentPeriod.periodEndDate)
    .filter(occurrence =>
      occurrence.periodStartDate === currentPeriod.periodStartDate
      && occurrence.periodEndDate === currentPeriod.periodEndDate
      && occurrence.periodEndDate >= scoreClockStartDate
    );
}

function windowLength(schedule: RhythmSchedule): WindowLength {
  if (schedule.frequency === 'daily') return { days: 30 };
  if (schedule.frequency === 'weekly') return { days: 84 };
  if (schedule.frequency === 'monthly') return { months: 6 };
  if (schedule.frequency === 'quarterly') return { months: 12 };
  if (schedule.frequency === 'yearly') return { months: 24 };
  if (schedule.unit === 'days') return { days: 30 };
  if (schedule.unit === 'weeks') return { days: CUSTOM_WEEKS_CONSISTENCY_WINDOW_DAYS };
  if (schedule.unit === 'months') return { months: 6 };
  return { months: 24 };
}

function subtractWindow(value: string, length: WindowLength): string {
  return length.days === undefined
    ? addMonths(value, -length.months!)
    : addDays(value, -(length.days - 1));
}

function isCustom(schedule: RhythmSchedule): boolean {
  return schedule.frequency === 'custom';
}

function scheduleHasEnd(schedule: RhythmSchedule, date: string): boolean {
  return schedule.endDate === undefined || date <= schedule.endDate;
}

function dueOccurrencesBetween(
  schedule: RhythmSchedule,
  startDate: string,
  endDate: string
): DueOccurrence[] {
  const result: DueOccurrence[] = [];
  for (let date = startDate; date <= endDate; date = addDays(date, 1)) {
    if (!scheduleHasEnd(schedule, date) || !isScheduledDate(schedule, date)) continue;
    if (schedule.frequency === 'weekly' && schedule.weekdays.length === 1
      && schedule.weeklyMode !== 'select-days') {
      const periodStart = startOfWeek(date);
      if (periodStart < startDate && result.at(-1)?.periodStartDate === periodStart) continue;
    }
    if (schedule.frequency === 'monthly' || schedule.frequency === 'quarterly'
      || schedule.frequency === 'yearly') {
      const period = occurrencePeriod(schedule, date);
      if (result.at(-1)?.periodStartDate === period.periodStartDate) continue;
      result.push(period);
      continue;
    }
    result.push(occurrencePeriod(schedule, date));
  }
  return result;
}

function getScoreClockStart(input: RhythmScoreInput): string | null {
  const firstCompletion = [...input.completionDates].sort()[0];
  const knownDates = [input.createdDate, firstCompletion].filter(
    (value): value is string => value !== undefined
  );
  if (knownDates.length > 0) return knownDates.sort()[0]!;
  return input.explicitStartDate ?? null;
}

export function scoreClockStartDateForSchedule(input: {
  schedule: RhythmSchedule;
  startDate: string | null;
  createdDate?: string;
  createdLocalTime?: string;
  createdDueTime?: string;
  completionDates: readonly string[];
}): string | null {
  const { createdDate, createdLocalTime, createdDueTime } = input;
  if (input.startDate === null
    || createdDate === undefined
    || createdLocalTime === undefined
    || createdDueTime === undefined
    || createdLocalTime <= createdDueTime
    || input.completionDates.some(date => date <= createdDate)
    || dueOccurrencesBetween(input.schedule, createdDate, createdDate).length === 0) {
    return input.startDate;
  }
  const nextSearchEnd = addDays(createdDate, MAX_SCHEDULE_SEARCH_DAYS);
  return dueOccurrencesBetween(input.schedule, addDays(createdDate, 1), nextSearchEnd)[0]?.dueDate ?? null;
}

export function firstDueDateForSchedule(
  schedule: RhythmSchedule,
  startDate: string,
  endDate: string
): string | undefined {
  return dueOccurrencesBetween(schedule, startDate, endDate)[0]?.dueDate;
}

function consistencyWindow(
  schedule: RhythmSchedule,
  asOfDate: string,
  scoreClockStartDate: string | null,
  includeAsOfDate: boolean
): { startDate: string; endDate: string; dueOccurrences: DueOccurrence[] } {
  const start = subtractWindow(asOfDate, windowLength(schedule));
  const dueThroughDate = includeAsOfDate ? asOfDate : addDays(asOfDate, -1);
  let startDate = scoreClockStartDate && scoreClockStartDate > start ? scoreClockStartDate : start;
  let dueOccurrences = dueOccurrencesBetween(schedule, startDate, dueThroughDate);

  if (isCustom(schedule) && dueOccurrences.length < 2) {
    const searchStart = addDays(asOfDate, -MAX_SCHEDULE_SEARCH_DAYS);
    const historicalOccurrences = dueOccurrencesBetween(schedule, searchStart, dueThroughDate);
    if (historicalOccurrences.length >= 2) {
      startDate = historicalOccurrences.at(-2)!.dueDate;
      if (scoreClockStartDate && startDate < scoreClockStartDate) startDate = scoreClockStartDate;
      dueOccurrences = dueOccurrencesBetween(schedule, startDate, dueThroughDate);
    }
  }

  return { startDate, endDate: asOfDate, dueOccurrences };
}

export function consistencyWindowForSchedule(
  schedule: RhythmSchedule,
  asOfDate: string,
  scoreClockStartDate: string | null = null
): ConsistencyWindow {
  assertDate(asOfDate);
  if (scoreClockStartDate !== null) assertDate(scoreClockStartDate);
  const window = consistencyWindow(schedule, asOfDate, scoreClockStartDate, true);
  return {
    startDate: window.startDate,
    endDate: window.endDate,
    dueDates: window.dueOccurrences.map(occurrence => occurrence.dueDate)
  };
}

export function customWeeksConsistencyWindowForHistory(input: {
  asOfDate: string;
  dueThroughDate: string;
  trackingStartDate: string;
  historyStartDate: string;
  scheduleForDate: (date: string) => RhythmSchedule | undefined;
}): ConsistencyWindow {
  assertDate(input.asOfDate);
  assertDate(input.dueThroughDate);
  assertDate(input.trackingStartDate);
  assertDate(input.historyStartDate);
  if (input.dueThroughDate > input.asOfDate) {
    throw new RangeError('The consistency window cannot include a future date.');
  }

  const boundary = input.trackingStartDate > input.historyStartDate
    ? input.trackingStartDate
    : input.historyStartDate;
  const rollingStart = subtractWindow(input.asOfDate, { days: CUSTOM_WEEKS_CONSISTENCY_WINDOW_DAYS });
  let startDate = boundary > rollingStart ? boundary : rollingStart;
  const dueDates: string[] = [];
  const appendDueDates = (firstDate: string, lastDate: string) => {
    for (let date = firstDate; date <= lastDate; date = addDays(date, 1)) {
      const schedule = input.scheduleForDate(date);
      if (schedule && isScheduledDate(schedule, date)) dueDates.push(date);
    }
  };
  appendDueDates(startDate, input.dueThroughDate);

  let extendedDays = 0;
  while (dueDates.length < 2 && startDate > boundary
    && extendedDays < MAX_SCHEDULE_SEARCH_DAYS) {
    startDate = addDays(startDate, -1);
    const schedule = input.scheduleForDate(startDate);
    if (schedule && isScheduledDate(schedule, startDate)) dueDates.unshift(startDate);
    extendedDays += 1;
  }

  return { startDate, endDate: input.asOfDate, dueDates };
}

function occurrenceCompleted(
  occurrence: DueOccurrence,
  schedule: RhythmSchedule,
  completionDates: ReadonlySet<string>
): boolean {
  if (schedule.frequency === 'weekly' && schedule.weekdays.length === 1
    && schedule.weeklyMode !== 'select-days') {
    for (const date of completionDates) {
      if (date >= occurrence.periodStartDate && date <= occurrence.periodEndDate) return true;
    }
    return false;
  }
  if (schedule.frequency === 'monthly' || schedule.frequency === 'quarterly'
    || schedule.frequency === 'yearly') {
    for (const date of completionDates) {
      if (date >= occurrence.periodStartDate && date <= occurrence.periodEndDate) return true;
    }
    return false;
  }
  return completionDates.has(occurrence.dueDate);
}

function validateInput(input: RhythmScoreInput): void {
  if (!input.rhythmId.trim()) throw new TypeError('A Rhythm ID is required.');
  assertDate(input.asOfDate);
  if (input.dueTime !== undefined && input.asOfTime === undefined) {
    throw new TypeError('The current local time is required when an occurrence due time is provided.');
  }
  for (const time of [input.asOfTime, input.dueTime]) {
    if (time !== undefined && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) {
      throw new RangeError(`Invalid local time: ${time}`);
    }
  }
  if (input.createdDate !== undefined) assertDate(input.createdDate);
  if (input.explicitStartDate !== undefined) assertDate(input.explicitStartDate);
  for (const time of [input.createdLocalTime, input.createdDueTime]) {
    if (time !== undefined && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) {
      throw new RangeError(`Invalid creation local time: ${time}`);
    }
  }
  if ((input.createdLocalTime === undefined) !== (input.createdDueTime === undefined)) {
    throw new TypeError('Both the creation local time and creation due time are required.');
  }
  if (input.createdLocalTime !== undefined && input.createdDate === undefined) {
    throw new TypeError('Creation time-block metadata requires a creation date.');
  }
  for (const date of input.completionDates) assertDate(date);
  if (!Number.isInteger(input.schedule.frequency === 'custom' ? input.schedule.interval : 1)
    || input.schedule.frequency === 'custom' && input.schedule.interval < 1) {
    throw new RangeError('A custom Rhythm interval must be a positive whole number.');
  }
}

export function scoreRhythm(input: RhythmScoreInput): RhythmScore {
  validateInput(input);
  const rawScoreClockStartDate = getScoreClockStart(input);
  const scoreClockStartDate = scoreClockStartDateForSchedule({
    schedule: input.schedule,
    startDate: rawScoreClockStartDate,
    ...(input.createdDate === undefined ? {} : { createdDate: input.createdDate }),
    ...(input.createdLocalTime === undefined ? {} : { createdLocalTime: input.createdLocalTime }),
    ...(input.createdDueTime === undefined ? {} : { createdDueTime: input.createdDueTime }),
    completionDates: input.completionDates
  });
  const knownCreationBoundary = input.createdLocalTime !== undefined
    && input.createdDueTime !== undefined
    && input.completionDates.length === 0;
  const firstDueDate = scoreClockStartDate === null
    ? undefined
    : firstDueDateForSchedule(input.schedule, scoreClockStartDate, input.asOfDate);
  const firstOccurrenceNotDue = input.asOfTime !== undefined
    && input.dueTime !== undefined
    && input.asOfTime < input.dueTime
    && !input.completionDates.some(date => date <= input.asOfDate)
    && (knownCreationBoundary
      ? firstDueDate === input.asOfDate
      : input.createdDate === input.asOfDate);
  const includeAsOfDate = !firstOccurrenceNotDue;
  const dueThroughDate = includeAsOfDate ? input.asOfDate : addDays(input.asOfDate, -1);
  const window = consistencyWindow(input.schedule, input.asOfDate, scoreClockStartDate, includeAsOfDate);
  if (scoreClockStartDate === null) {
    const unscored: ScoreMetric = { kind: 'unscored', reason: 'missing-clock' };
    return {
      kind: 'rhythm-score',
      rhythmId: input.rhythmId,
      scoreClockStartDate: null,
      consistencyWindow: { startDate: window.startDate, endDate: window.endDate },
      onTrackOccurrences: [],
      occurrences: [],
      consistency: unscored,
      onTrack: unscored,
      health: null
    };
  }
  const completionDates = new Set(input.completionDates.filter(date => date <= input.asOfDate));
  const currentPeriodCompletions = completedCurrentPeriodDueOccurrences(
    input.schedule,
    input.asOfDate,
    scoreClockStartDate,
    completionDates
  );
  const scoredOccurrences = [...new Map(
    [...window.dueOccurrences, ...currentPeriodCompletions]
      .map(occurrence => [occurrence.dueDate, occurrence] as const)
  ).values()]
    .filter(occurrence => occurrence.periodEndDate >= scoreClockStartDate)
    .map(occurrence => {
      const completed = occurrenceCompleted(occurrence, input.schedule, completionDates);
      return {
        ...occurrence,
        completed,
        missed: !completed && rhythmOpportunityGraceExpired({
          schedule: input.schedule,
          opportunityEndDate: occurrence.periodEndDate,
          asOfDate: input.asOfDate,
          ...(input.asOfTime === undefined ? {} : { asOfTime: input.asOfTime }),
          ...(input.dueTime === undefined ? {} : { dueTime: input.dueTime })
        })
      };
    });

  const eligibleConsistencyOccurrences = scoredOccurrences.filter(occurrence =>
    occurrence.completed || occurrence.missed
  );
  const completedCount = eligibleConsistencyOccurrences.filter(occurrence => occurrence.completed).length;
  const firstDueIsPending = firstOccurrenceNotDue
    && dueOccurrencesBetween(input.schedule, input.asOfDate, input.asOfDate).length > 0;
  const consistency: ScoreMetric = eligibleConsistencyOccurrences.length === 0
    ? {
        kind: 'unscored',
        reason: firstDueIsPending || scoredOccurrences.length > 0 ? 'not-due-yet' : 'no-due-occurrences'
      }
    : { kind: 'scored', score: completedCount / eligibleConsistencyOccurrences.length * 100 };

  const onTrackDueOccurrences = [...new Map(
    [
      ...dueOccurrencesBetween(
        input.schedule,
        scoreClockStartDate,
        [
          dueThroughDate,
          occurrencePeriod(input.schedule, input.asOfDate).periodEndDate
        ].sort().at(-1)!
      ),
      ...currentPeriodCompletions
    ].map(occurrence => [occurrence.dueDate, occurrence] as const)
  ).values()]
    .filter(occurrence => occurrence.periodEndDate >= scoreClockStartDate)
    .map(occurrence => {
      const completed = occurrenceCompleted(occurrence, input.schedule, completionDates);
      const opportunityStartDate = occurrence.periodStartDate < scoreClockStartDate
        ? scoreClockStartDate
        : occurrence.periodStartDate;
      const started = rhythmOpportunityStarted({
        opportunityStartDate,
        asOfDate: input.asOfDate,
        ...(input.asOfTime === undefined ? {} : { asOfTime: input.asOfTime }),
        ...(input.dueTime === undefined ? {} : { dueTime: input.dueTime })
      });
      return {
        ...occurrence,
        completed,
        outstanding: !completed && started === true,
        missed: !completed && rhythmOpportunityGraceExpired({
          schedule: input.schedule,
          opportunityEndDate: occurrence.periodEndDate,
          asOfDate: input.asOfDate,
          ...(input.asOfTime === undefined ? {} : { asOfTime: input.asOfTime }),
          ...(input.dueTime === undefined ? {} : { dueTime: input.dueTime })
        }),
        openingTimeUncertain: !completed
          && input.asOfTime !== undefined
          && input.dueTime === undefined
          && started === null
      };
    });
  const openingTimeUncertain = onTrackDueOccurrences.some(occurrence => occurrence.openingTimeUncertain);
  let onTrackValue = 0;
  let hasOnTrackEvidence = false;
  let hasQualifyingCompletion = false;
  const onTrackOccurrences = onTrackDueOccurrences.map(occurrence => {
    if (occurrence.completed) {
      onTrackValue = 100;
      hasOnTrackEvidence = true;
      hasQualifyingCompletion = true;
    } else if (occurrence.missed || occurrence.outstanding && hasQualifyingCompletion) {
      onTrackValue = hasQualifyingCompletion
        ? Math.max(0, onTrackValue - POINTS_PER_CONSECUTIVE_MISS)
        : 0;
      hasOnTrackEvidence = true;
    }
    return {
      ...occurrence,
      onTrack: hasOnTrackEvidence ? onTrackValue : null
    };
  });
  const onTrackByDueDate = new Map(onTrackOccurrences.map(occurrence =>
    [occurrence.dueDate, occurrence.onTrack] as const
  ));
  const occurrences = eligibleConsistencyOccurrences.map(occurrence => ({
    ...occurrence,
    onTrack: onTrackByDueDate.get(occurrence.dueDate) ?? null
  }));
  const onTrack: ScoreMetric = openingTimeUncertain
    ? { kind: 'unscored', reason: 'opening-time-uncertain' }
    : hasOnTrackEvidence
      ? { kind: 'scored', score: onTrackValue }
      : { kind: 'unscored', reason: 'not-due-yet' };
  const health = consistency.kind === 'scored' && onTrack.kind === 'scored'
    ? blendScores(consistency.score, onTrack.score)
    : null;

  return {
    kind: 'rhythm-score',
    rhythmId: input.rhythmId,
    scoreClockStartDate,
    consistencyWindow: { startDate: window.startDate, endDate: window.endDate },
    onTrackOccurrences,
    occurrences,
    consistency,
    onTrack,
    health
  };
}

export function blendScores(consistency: number, onTrack: number): number {
  assertScore(consistency);
  assertScore(onTrack);
  return consistency * CONSISTENCY_WEIGHT + onTrack * ON_TRACK_WEIGHT;
}

export function averageScores(scores: readonly (ScoreComponents | null)[]): RollupScore {
  const scored = scores.filter((score): score is ScoreComponents =>
    score !== null
      && Number.isFinite(score.consistency)
      && Number.isFinite(score.onTrack)
  );
  const totalCount = scores.length;
  if (scored.length === 0) {
    return { consistency: null, onTrack: null, health: null, scoredCount: 0, totalCount };
  }
  const consistency = scored.reduce((sum, score) => sum + score.consistency, 0) / scored.length;
  const onTrack = scored.reduce((sum, score) => sum + score.onTrack, 0) / scored.length;
  return {
    consistency,
    onTrack,
    health: blendScores(consistency, onTrack),
    scoredCount: scored.length,
    totalCount
  };
}

function assertScore(value: number): void {
  if (!Number.isFinite(value) || value < 0 || value > 100) {
    throw new RangeError('Scores must be finite values from 0 through 100.');
  }
}
