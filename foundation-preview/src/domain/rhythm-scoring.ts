import { isValidDate } from './money-goals.ts';
import type { RhythmCompletionRecord } from './rhythm-completion.ts';
import {
  CUSTOM_WEEKS_CONSISTENCY_WINDOW_DAYS,
  customWeeksConsistencyWindowForHistory,
  consistencyWindowForSchedule,
  rhythmOpportunityStarted,
  rhythmOpportunityGraceExpired,
  scoreClockStartDateForSchedule,
  scoreRhythm
} from '../../../src/scoring/engine.ts';
import type { RhythmScore as SharedRhythmScore } from '../../../src/scoring/engine.ts';
import { HEALTH_CONSISTENCY_WEIGHT, HEALTH_ON_TRACK_WEIGHT, calculateBlendedHealth } from './rhythm-history.ts';
import {
  addCalendarDays,
  calendarDaysInclusive,
  dateParts,
  daysInMonth,
  hasRhythmOccurrenceForCompletion,
  isPeriodBasedRhythmSchedule,
  isOnceWeeklyRhythmSchedule,
  isScheduledDate,
  rhythmOccurrencePeriod,
  rhythmSchedulesEqual
} from './rhythm-occurrences.ts';
export { addCalendarDays, localDateInTimeZone, localTimeInTimeZone } from './rhythm-occurrences.ts';
import {
  effectiveRhythmSchedule,
  isValidTimeZone,
  validateRhythmScoringMetadata
} from './rhythm-schedule.ts';
import type {
  RhythmSchedule,
  RhythmScoringMetadata,
  RhythmScheduleHistorySegment,
  RhythmTimeValue
} from './rhythm-schedule.ts';
import { rhythmSeasonForDate, rhythmSeasonInclusiveEndDate } from './rhythm-seasons.ts';
import type { PausedRhythmOccurrenceRange } from './rhythm-snooze.ts';

export type UnscoredReasonCode =
  | 'ready-for-first-tend'
  | 'unsupported-schedule'
  | 'unsupported-history'
  | 'no-eligible-occurrences'
  | 'not-started'
  | 'inactive'
  | 'history-unavailable'
  | 'opening-time-uncertain'
  | 'timezone-uncertain';

export type UnscoredMetric = {
  kind: 'unscored';
  reasonCode: UnscoredReasonCode;
  explanation: string;
};

export type ScheduledOccurrenceState = {
  date: string;
  status: 'completed' | 'not-completed';
  recordIds: readonly string[];
  periodStartDate?: string;
  eligibleEndDate?: string;
};

type ScoringOccurrence = ScheduledOccurrenceState & {
  completionDate: string | null;
  eligibleEndDate: string;
  periodStartDate: string;
  periodBased: boolean;
  onceWeeklyPeriod: boolean;
};

export type RhythmOccurrenceRangeEntry = {
  date: string;
  status: 'completed' | 'not-completed';
  recordIds: readonly string[];
  completionDate: string | null;
  eligibleEndDate: string;
  periodStartDate: string;
  schedule: RhythmSchedule;
  timeOfDay?: RhythmTimeValue;
};

export type RhythmOccurrenceRangeSelection =
  | { kind: 'available'; trackingStartDate: string | null; occurrences: readonly RhythmOccurrenceRangeEntry[] }
  | { kind: 'unavailable'; reason: string };

export type ConsistencyEvidence = {
  frequency: RhythmSchedule['frequency'];
  windowStartDate: string;
  windowEndDate: string;
  eligibleDueCount: number;
  completedCount: number;
  notCompletedCount: number;
  limitedHistoryDays: number | null;
  todayIncluded: boolean;
  currentWeeklyPeriodIncluded?: boolean;
  occurrences: readonly ScheduledOccurrenceState[];
};

export type ScoredConsistencyMetric = {
  kind: 'scored';
  score: number;
  exactPercent: number;
  evidence: ConsistencyEvidence;
};

export type OnTrackOccurrence = {
  date: string;
  status: 'completed' | 'outstanding' | 'missed' | 'today';
  score: number;
  completionDate?: string;
  periodStartDate?: string;
  eligibleEndDate?: string;
};

export type OnTrackZeroScoreSpan = {
  startDate: string;
  endDate: string;
  occurrenceCount: number;
  recentOccurrenceDates: readonly string[];
};

export type OnTrackScheduleChange = {
  date: string;
  score: number;
};

export type OnTrackEvidence = {
  lastQualifyingCompletionDate: string | null;
  missedOccurrenceCount: number;
  pointsPerMissedOccurrence: 10;
  deduction: number;
  occurrences: readonly OnTrackOccurrence[];
  repeatedZeroScoreSpans: readonly OnTrackZeroScoreSpan[];
  scheduleChanges: readonly OnTrackScheduleChange[];
};

export type ScoredOnTrackMetric = {
  kind: 'scored';
  score: number;
  evidence: OnTrackEvidence;
};

export type RhythmScoreSelection = {
  kind: 'rhythm-score';
  asOfDate: string;
  timeZone: string;
  trackingStartDate: string | null;
  consistency: ScoredConsistencyMetric | UnscoredMetric;
  onTrack: ScoredOnTrackMetric | UnscoredMetric;
  healthScore: number | null;
};

export type UnscoredRhythmSelection = {
  kind: 'unscored';
  asOfDate: string;
  timeZone: string;
  reason: UnscoredMetric;
  consistency: UnscoredMetric;
  onTrack: UnscoredMetric;
  healthScore: null;
};

export type InvalidRhythmSelection = {
  kind: 'invalid';
  asOfDate: string;
  timeZone: string;
  reason: string;
  consistency: UnscoredMetric;
  onTrack: UnscoredMetric;
  healthScore: null;
};

export type RhythmScoreResult =
  | RhythmScoreSelection
  | UnscoredRhythmSelection
  | InvalidRhythmSelection;

export function rhythmHealthScore(result: RhythmScoreResult | undefined): number | null {
  return result?.kind === 'rhythm-score' ? result.healthScore : null;
}

export type SelectRhythmScoreInput = {
  rhythmId: string;
  cadence?: string;
  schedule?: RhythmSchedule;
  scoring?: RhythmScoringMetadata;
  createdLocalDate?: string;
  createdLocalTime?: string;
  createdDueTime?: string;
  createdTimeZone?: string;
  dailyBackfillAllowed?: boolean;
  records: readonly RhythmCompletionRecord[];
  recordsAvailable: boolean;
  archived?: boolean;
  asOfDate: string;
  asOfTime?: string;
  dueTime?: string;
  pausedOccurrenceRanges?: readonly PausedRhythmOccurrenceRange[];
  timeZone: string;
};

export type UnscoredDailyRhythmSelection = UnscoredRhythmSelection;
export type InvalidDailyRhythmSelection = InvalidRhythmSelection;
export type DailyRhythmScoreResult = RhythmScoreResult;
export type SelectDailyRhythmScoreInput = SelectRhythmScoreInput;

const deductionPerMissedOccurrence = 10 as const;
const maximumCreationBoundarySearchDays = 366 * 100;

function unscored(reasonCode: UnscoredReasonCode, explanation: string): UnscoredMetric {
  return { kind: 'unscored', reasonCode, explanation };
}

function baseUnscored(
  input: Pick<SelectRhythmScoreInput, 'asOfDate' | 'timeZone'>,
  reason: UnscoredMetric
): UnscoredRhythmSelection {
  return {
    kind: 'unscored',
    asOfDate: input.asOfDate,
    timeZone: input.timeZone,
    reason,
    consistency: reason,
    onTrack: reason,
    healthScore: null
  };
}

function invalid(
  input: Pick<SelectRhythmScoreInput, 'asOfDate' | 'timeZone'>,
  reason: string
): InvalidRhythmSelection {
  const metric = unscored('unsupported-history', reason);
  return {
    kind: 'invalid',
    asOfDate: input.asOfDate,
    timeZone: input.timeZone,
    reason,
    consistency: metric,
    onTrack: metric,
    healthScore: null
  };
}

function previousDate(value: string): string {
  return addCalendarDays(value, -1);
}

function scoreClockStartDateForScheduleHistory(input: {
  startDate: string | null;
  createdDate?: string;
  createdLocalTime?: string;
  createdDueTime?: string;
  completionDates: readonly string[];
  scheduleForDate: (date: string) => RhythmSchedule | undefined;
}): string | null {
  const { createdDate, createdLocalTime, createdDueTime } = input;
  if (input.startDate === null
    || createdDate === undefined
    || createdLocalTime === undefined
    || createdDueTime === undefined
    || createdLocalTime <= createdDueTime
    || input.completionDates.some(date => date <= createdDate)) {
    return input.startDate;
  }
  const creationSchedule = input.scheduleForDate(createdDate);
  if (!creationSchedule || isScheduledDate(creationSchedule, createdDate) !== true) return input.startDate;
  for (let offset = 1; offset <= maximumCreationBoundarySearchDays; offset += 1) {
    const date = addCalendarDays(createdDate, offset);
    const schedule = input.scheduleForDate(date);
    if (!schedule) return input.startDate;
    if (isScheduledDate(schedule, date) === true) return date;
  }
  return null;
}

function firstDueDateInScheduleHistory(
  startDate: string,
  endDate: string,
  scheduleForDate: (date: string) => RhythmSchedule | undefined
): string | undefined {
  for (let date = startDate; date <= endDate; date = addCalendarDays(date, 1)) {
    const schedule = scheduleForDate(date);
    if (!schedule) return undefined;
    if (isScheduledDate(schedule, date) === true) return date;
  }
  return undefined;
}

function addCalendarMonths(value: string, amount: number): string {
  const { year, month, day } = dateParts(value);
  const monthIndex = year * 12 + month - 1 + amount;
  const nextYear = Math.floor(monthIndex / 12);
  const nextMonth = (monthIndex % 12) + 1;
  return [
    String(nextYear).padStart(4, '0'),
    String(nextMonth).padStart(2, '0'),
    String(Math.min(day, daysInMonth(nextYear, nextMonth))).padStart(2, '0')
  ].join('-');
}

function consistencyScheduleSupported(
  schedule: RhythmSchedule
): boolean {
  return schedule.frequency !== 'custom' || schedule.unit === 'weeks';
}

function isCustomWeeksSchedule(schedule: RhythmSchedule): boolean {
  return schedule.frequency === 'custom' && schedule.unit === 'weeks';
}

function maximumWindowStart(schedule: RhythmSchedule, asOfDate: string): string {
  if (isCustomWeeksSchedule(schedule)) {
    return addCalendarDays(asOfDate, -(CUSTOM_WEEKS_CONSISTENCY_WINDOW_DAYS - 1));
  }
  if (schedule.frequency === 'daily') return addCalendarDays(asOfDate, -29);
  if (schedule.frequency === 'weekly'
    && (schedule.weeklyMode === 'select-days' || schedule.weekdays.length > 1)) {
    return addCalendarDays(asOfDate, -30);
  }
  if (schedule.frequency === 'weekly') return addCalendarDays(asOfDate, -84);
  if (schedule.frequency === 'monthly') return addCalendarMonths(asOfDate, -6);
  if (schedule.frequency === 'quarterly') return addCalendarMonths(asOfDate, -12);
  return addCalendarMonths(asOfDate, -24);
}

function validateInput(input: SelectRhythmScoreInput): string | null {
  if (!input.rhythmId.trim()) return 'The Rhythm identity is missing.';
  if (!isValidDate(input.asOfDate)) return 'The scoring as-of date is invalid.';
  if (!isValidTimeZone(input.timeZone)) return 'The scoring time zone is invalid.';
  if (input.dueTime !== undefined && input.asOfTime === undefined
    || input.asOfTime !== undefined && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(input.asOfTime)
    || input.dueTime !== undefined && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(input.dueTime)) {
    return 'Rhythm scoring time metadata is invalid.';
  }
  if ((input.createdLocalDate === undefined) !== (input.createdTimeZone === undefined)
    || input.createdLocalDate !== undefined
      && (!isValidDate(input.createdLocalDate) || !isValidTimeZone(input.createdTimeZone))) {
    return 'Rhythm creation date or time zone metadata is invalid.';
  }
  if ((input.createdLocalTime === undefined) !== (input.createdDueTime === undefined)
    || input.createdLocalTime !== undefined
      && (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(input.createdLocalTime)
        || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(input.createdDueTime!))
    || input.createdLocalTime !== undefined && input.createdLocalDate === undefined) {
    return 'Rhythm creation time-block metadata is invalid.';
  }
  if (input.dailyBackfillAllowed !== undefined && typeof input.dailyBackfillAllowed !== 'boolean') {
    return 'Rhythm daily backfill metadata is invalid.';
  }
  if (!Array.isArray(input.records)) return 'Completion records are invalid.';
  const recordIds = new Set<string>();
  for (const record of input.records) {
    if (record.rhythmId !== input.rhythmId) continue;
    if (!isValidDate(record.effectiveDate) || !record.id.trim() || recordIds.has(record.id)) {
      return 'A dated completion has an invalid identity or effective local date.';
    }
    recordIds.add(record.id);
  }
  return null;
}

function failureForHistory(
  scheduleForDate: (date: string) => RhythmSchedule | undefined,
  firstDate: string,
  lastDate: string
): UnscoredMetric | null {
  for (let date = firstDate; date <= lastDate; date = addCalendarDays(date, 1)) {
    const schedule = scheduleForDate(date);
    if (!schedule) {
      return unscored('unsupported-history', 'The schedule history does not cover the full scoring window.');
    }
    if (!consistencyScheduleSupported(schedule)) {
      return unscored('unsupported-history', 'Consistency has no approved lookback policy for Custom intervals.');
    }
  }
  return null;
}

function occurrenceHistoryFailure(
  scheduleForDate: (date: string) => RhythmSchedule | undefined,
  firstDate: string,
  lastDate: string
): UnscoredMetric | null {
  for (let date = firstDate; date <= lastDate; date = addCalendarDays(date, 1)) {
    if (!scheduleForDate(date)) {
      return unscored(
        'unsupported-history',
      'The schedule history does not cover part of the On Track period, so missed occurrences cannot be reconstructed.'
      );
    }
  }
  return null;
}

function buildScoringOccurrences(input: {
  firstDueDate: string;
  lastCandidateDate: string;
  trackingStartDate: string;
  asOfDate: string;
  records: readonly RhythmCompletionRecord[];
  scheduleForDate: (date: string) => RhythmSchedule | undefined;
  segments: readonly RhythmScheduleHistorySegment[];
  pausedOccurrenceRanges?: readonly PausedRhythmOccurrenceRange[];
  includeCurrentDueDate?: boolean;
  includeCurrentOpportunity?: boolean;
}): ScoringOccurrence[] {
  const occurrences: ScoringOccurrence[] = [];
  const assignedRecordIds = new Set<string>();
  const recordsByDate = new Map<string, RhythmCompletionRecord[]>();
  for (const record of input.records) {
    if (record.effectiveDate > input.asOfDate) continue;
    const records = recordsByDate.get(record.effectiveDate) ?? [];
    records.push(record);
    recordsByDate.set(record.effectiveDate, records);
  }
  const yesterday = previousDate(input.asOfDate);

  for (let date = input.firstDueDate; date <= input.lastCandidateDate; date = addCalendarDays(date, 1)) {
    const schedule = input.scheduleForDate(date);
    if (!schedule || !isScheduledDate(schedule, date)) continue;
    const period = rhythmOccurrencePeriod(schedule, date);
    const periodBased = isPeriodBasedRhythmSchedule(schedule);
    const segment = rhythmSeasonForDate(input.segments, date);
    const segmentIndex = segment ? input.segments.findIndex(item => item.id === segment.id) : -1;
    const segmentEnd = segmentIndex >= 0
      ? rhythmSeasonInclusiveEndDate(input.segments, segmentIndex)
      : undefined;
    const startDate = [
      period.startDate,
      input.trackingStartDate,
      segment?.startDate
    ].filter((value): value is string => value !== undefined).sort().at(-1)!;
    const endDate = [
      period.endDate,
      schedule.endDate,
      segmentEnd
    ].filter((value): value is string => value !== undefined).sort()[0]!;
    if (date < startDate || date > endDate) continue;

    const matchedRecords: RhythmCompletionRecord[] = [];
    const firstRecordDate = periodBased ? startDate : date;
    const lastRecordDate = periodBased
      ? [endDate, period.endDate, input.asOfDate].sort()[0]!
      : date;
    for (let recordDate = firstRecordDate; recordDate <= lastRecordDate; recordDate = addCalendarDays(recordDate, 1)) {
      for (const record of recordsByDate.get(recordDate) ?? []) {
        if (assignedRecordIds.has(record.id)) continue;
        const recordSchedule = input.scheduleForDate(record.effectiveDate);
        if (!recordSchedule) continue;
        const recordSegment = rhythmSeasonForDate(input.segments, record.effectiveDate);
        if ((recordSegment?.id ?? null) !== (segment?.id ?? null)) continue;
        matchedRecords.push(record);
      }
    }
    for (const record of matchedRecords) assignedRecordIds.add(record.id);

    if (matchedRecords.length === 0 && input.pausedOccurrenceRanges?.some(range =>
      date >= range.startDate && date < range.endDateExclusive)) continue;

    const includeCurrentDueDate = input.includeCurrentDueDate && date === input.asOfDate;
    const currentOpportunityStartedByDate = input.includeCurrentOpportunity === true
      && startDate <= input.asOfDate
      && (date <= input.asOfDate || periodBased);
    if (matchedRecords.length === 0 && !includeCurrentDueDate
      && (date > yesterday
        || isOnceWeeklyRhythmSchedule(schedule) && endDate >= input.asOfDate)
      && !currentOpportunityStartedByDate) continue;
    const recordIds = matchedRecords.map(record => record.id);
    occurrences.push({
      date,
      status: recordIds.length > 0 ? 'completed' : 'not-completed',
      recordIds,
      completionDate: matchedRecords.map(record => record.effectiveDate).sort()[0] ?? null,
      eligibleEndDate: endDate,
      periodStartDate: startDate,
      periodBased,
      onceWeeklyPeriod: isOnceWeeklyRhythmSchedule(schedule)
    });
  }
  return occurrences;
}

export function selectRhythmOccurrencesInRange(input: SelectRhythmScoreInput & {
  firstDate: string;
  lastDate: string;
}): RhythmOccurrenceRangeSelection {
  if (!isValidDate(input.firstDate) || !isValidDate(input.lastDate) || input.firstDate > input.lastDate) {
    return { kind: 'unavailable', reason: 'The selected review week is invalid.' };
  }
  const invalidReason = validateInput(input);
  if (invalidReason) return { kind: 'unavailable', reason: invalidReason };
  if (!input.recordsAvailable) {
    return { kind: 'unavailable', reason: 'Completion history is unavailable.' };
  }

  const schedule = effectiveRhythmSchedule(input.schedule, input.cadence);
  const scoring = input.scoring;
  if (!schedule || !scoring) {
    return { kind: 'unavailable', reason: 'Schedule history is unavailable.' };
  }
  if (!validateRhythmScoringMetadata(scoring)
    || !isValidTimeZone(scoring.timeZone)
    || scoring.timeZone !== input.timeZone) {
    return { kind: 'unavailable', reason: 'Saved schedule history is invalid.' };
  }

  const segments = scoring.scheduleHistory;
  const latestSegment = segments.at(-1);
  const activeSegment = rhythmSeasonForDate(segments, input.asOfDate);
  if (!latestSegment || latestSegment.kind !== 'scheduled'
    || activeSegment?.kind === 'scheduled' && !rhythmSchedulesEqual(activeSegment.schedule, schedule)) {
    return { kind: 'unavailable', reason: 'Saved schedule history does not match the current schedule.' };
  }

  const datedRecords = input.records.filter(record => record.rhythmId === input.rhythmId
    && record.effectiveDate <= input.asOfDate);
  const oldestCompletionDate = datedRecords.map(record => record.effectiveDate).sort()[0];
  const sourceTrackingStartDate = [scoring.trackingStartDate, oldestCompletionDate]
    .filter((date): date is string => date !== undefined)
    .sort()[0] ?? null;
  const scheduleForDate = (date: string): RhythmSchedule | undefined => {
    const historicalSegment = rhythmSeasonForDate(segments, date);
    const historicalSchedule = historicalSegment?.kind === 'scheduled' ? historicalSegment.schedule : undefined;
    if (historicalSchedule) return historicalSchedule;
    const firstSegment = segments[0];
    const canUseUnchangedDailyScheduleBeforeHistory = firstSegment?.kind === 'scheduled'
      && segments.length === 1
      && firstSegment.schedule.frequency === 'daily'
      && input.dailyBackfillAllowed !== false
      && (input.createdLocalDate === firstSegment.startDate
        || scoring.trackingStartDate < input.asOfDate)
      && sourceTrackingStartDate !== null
      && date >= sourceTrackingStartDate
      && date < firstSegment.startDate;
    return canUseUnchangedDailyScheduleBeforeHistory ? firstSegment.schedule : undefined;
  };
  const trackingStartDate = scoreClockStartDateForScheduleHistory({
    startDate: sourceTrackingStartDate,
    ...(input.createdLocalDate === undefined ? {} : { createdDate: input.createdLocalDate }),
    ...(input.createdLocalTime === undefined ? {} : { createdLocalTime: input.createdLocalTime }),
    ...(input.createdDueTime === undefined ? {} : { createdDueTime: input.createdDueTime }),
    completionDates: datedRecords.map(record => record.effectiveDate),
    scheduleForDate
  });
  if (!trackingStartDate || trackingStartDate > input.lastDate) {
    return { kind: 'available', trackingStartDate, occurrences: [] };
  }

  const firstCandidateDate = input.firstDate > trackingStartDate
    ? input.firstDate
    : trackingStartDate;
  for (let date = firstCandidateDate; date <= input.lastDate; date = addCalendarDays(date, 1)) {
    if (!scheduleForDate(date)) {
      return {
        kind: 'unavailable',
        reason: 'The schedule history does not cover this review week.'
      };
    }
  }

  const occurrences = buildScoringOccurrences({
    firstDueDate: firstCandidateDate,
    lastCandidateDate: input.lastDate,
    trackingStartDate,
    asOfDate: input.asOfDate,
    records: datedRecords,
    scheduleForDate,
    segments,
    ...(input.pausedOccurrenceRanges === undefined
      ? {}
      : { pausedOccurrenceRanges: input.pausedOccurrenceRanges }),
    includeCurrentOpportunity: true
  }).map(occurrence => {
    const historicalSegment = rhythmSeasonForDate(segments, occurrence.date);
    const historicalSchedule = scheduleForDate(occurrence.date);
    if (!historicalSchedule || historicalSegment?.kind !== 'scheduled') {
      throw new Error('A selected occurrence lost its validated schedule history.');
    }
    return {
      date: occurrence.date,
      status: occurrence.status,
      recordIds: occurrence.recordIds,
      completionDate: occurrence.completionDate,
      eligibleEndDate: occurrence.eligibleEndDate,
      periodStartDate: occurrence.periodStartDate,
      schedule: historicalSchedule,
      ...(historicalSegment.timeOfDay === undefined ? {} : { timeOfDay: historicalSegment.timeOfDay })
    };
  });
  return { kind: 'available', trackingStartDate, occurrences };
}

export function selectRhythmScore(input: SelectRhythmScoreInput): RhythmScoreResult {
  const invalidReason = validateInput(input);
  if (invalidReason) return invalid(input, invalidReason);

  if (input.archived) {
    return baseUnscored(input, unscored('inactive', 'This Rhythm is inactive, so its score is not accruing.'));
  }
  const schedule = effectiveRhythmSchedule(input.schedule, input.cadence);
  if (!schedule) {
    if (input.scoring) return invalid(input, 'Scoring metadata exists without a current supported schedule.');
    return baseUnscored(input, unscored(
      'unsupported-schedule',
      'Choose a schedule to calculate On Track. Descriptive cadence alone does not define due dates.'
    ));
  }
  if (schedule.endDate !== undefined && schedule.endDate < input.asOfDate) {
    return baseUnscored(input, unscored('inactive', 'This Rhythm has ended, so its score is not accruing.'));
  }
  if (!input.recordsAvailable) {
    return baseUnscored(input, unscored('history-unavailable', 'Completion history is unavailable, so this Rhythm cannot be scored.'));
  }
  let segments: readonly RhythmScheduleHistorySegment[] = [];
  if (input.scoring) {
    const { timeZone, scheduleHistory } = input.scoring;
    if (!input.schedule || !validateRhythmScoringMetadata(input.scoring)
      || !isValidTimeZone(timeZone) || input.timeZone !== timeZone
      || scheduleHistory.length === 0
      || scheduleHistory.find(segment => segment.kind === 'scheduled')?.startDate !== input.scoring.trackingStartDate) {
      return invalid(input, 'Scoring metadata or schedule history is malformed.');
    }
    const latestSegment = scheduleHistory.at(-1);
    const activeSegment = rhythmSeasonForDate(scheduleHistory, input.asOfDate);
    if (!latestSegment) {
      return invalid(input, 'Schedule history has no current segment.');
    }
    if (latestSegment.kind !== 'scheduled') {
      return invalid(input, 'The latest saved schedule-history segment must have a known schedule.');
    }
    if (activeSegment?.kind === 'scheduled' && !rhythmSchedulesEqual(activeSegment.schedule, schedule)) {
      return invalid(input, 'The current schedule does not match the schedule effective today.');
    }
    segments = scheduleHistory;
  }

  const datedRecords = input.records.filter(record => record.rhythmId === input.rhythmId
    && record.effectiveDate <= input.asOfDate);
  const oldestCompletionDate = datedRecords.map(record => record.effectiveDate).sort()[0];
  // Explicit schedule history owns its tracking boundary; older logs still expose missing history.
  const trackingCandidates = input.scoring
    ? [input.scoring.trackingStartDate, oldestCompletionDate]
    : [input.createdLocalDate, oldestCompletionDate];
  const sourceTrackingStartDate = [
    ...trackingCandidates
  ].filter((date): date is string => date !== undefined).sort()[0] ?? null;

  const scheduleForDate = (date: string): RhythmSchedule | undefined => {
    if (!input.scoring) return sourceTrackingStartDate && date >= sourceTrackingStartDate ? schedule : undefined;
    const historicalSegment = rhythmSeasonForDate(segments, date);
    const historicalSchedule = historicalSegment?.kind === 'scheduled' ? historicalSegment.schedule : undefined;
    if (historicalSchedule) return historicalSchedule;
    const firstSegment = segments[0];
    const canUseUnchangedDailyScheduleBeforeHistory = firstSegment?.kind === 'scheduled'
      && segments.length === 1
      && firstSegment.schedule.frequency === 'daily'
      && input.dailyBackfillAllowed !== false
      && (input.createdLocalDate === firstSegment.startDate
        || input.scoring.trackingStartDate < input.asOfDate)
      && sourceTrackingStartDate !== null
      && date >= sourceTrackingStartDate
      && date < firstSegment.startDate;
    return canUseUnchangedDailyScheduleBeforeHistory ? firstSegment.schedule : undefined;
  };
  const trackingStartDate = scoreClockStartDateForScheduleHistory({
    startDate: sourceTrackingStartDate,
    ...(input.createdLocalDate === undefined ? {} : { createdDate: input.createdLocalDate }),
    ...(input.createdLocalTime === undefined ? {} : { createdLocalTime: input.createdLocalTime }),
    ...(input.createdDueTime === undefined ? {} : { createdDueTime: input.createdDueTime }),
    completionDates: datedRecords.map(record => record.effectiveDate),
    scheduleForDate
  });
  if (trackingStartDate && trackingStartDate > input.asOfDate) {
    return baseUnscored(input, unscored('not-started', 'This Rhythm’s tracking date is in the future.'));
  }
  const creationBoundaryKnown = datedRecords.length === 0
    && input.createdLocalTime !== undefined
    && input.createdDueTime !== undefined;
  const creationFirstDueDate = creationBoundaryKnown && trackingStartDate
    ? firstDueDateInScheduleHistory(
        trackingStartDate,
        input.asOfDate,
        scheduleForDate
      )
    : undefined;
  const firstDueIsScorableToday = creationBoundaryKnown
    && creationFirstDueDate === input.asOfDate
    && input.asOfTime !== undefined
    && input.dueTime !== undefined
    && input.asOfTime >= input.dueTime;
  if (creationBoundaryKnown
    && creationFirstDueDate === input.asOfDate
    && input.asOfTime !== undefined
    && input.dueTime !== undefined
    && input.asOfTime < input.dueTime) {
    return baseUnscored(input, unscored('ready-for-first-tend', 'Starts when the first scheduled time block begins.'));
  }
  const yesterday = previousDate(input.asOfDate);
  let consistency: ScoredConsistencyMetric | UnscoredMetric;
  if (!consistencyScheduleSupported(schedule)) {
    consistency = unscored(
      'unsupported-schedule',
      'Consistency for Custom intervals is unavailable because a lookback policy has not been approved.'
    );
  } else if (!trackingStartDate) {
    consistency = unscored('ready-for-first-tend', 'Ready for your first Tend.');
  } else if (trackingStartDate === input.asOfDate
    && !firstDueIsScorableToday
    && !datedRecords.some(record => {
      if (record.effectiveDate !== input.asOfDate) return false;
      const recordSchedule = scheduleForDate(record.effectiveDate);
      return recordSchedule !== undefined
        && hasRhythmOccurrenceForCompletion(recordSchedule, record.effectiveDate, trackingStartDate);
    })) {
    const todaySchedule = scheduleForDate(input.asOfDate);
    consistency = todaySchedule && isScheduledDate(todaySchedule, input.asOfDate)
      ? unscored('ready-for-first-tend', 'Ready for your first Tend.')
      : unscored('no-eligible-occurrences', 'No scheduled moments to measure yet.');
  } else {
    const completedToday = datedRecords.some(record => {
      if (record.effectiveDate !== input.asOfDate) return false;
      const recordSchedule = scheduleForDate(record.effectiveDate);
      return recordSchedule !== undefined
        && hasRhythmOccurrenceForCompletion(recordSchedule, record.effectiveDate, trackingStartDate);
    });
    const maxWindowStartDate = maximumWindowStart(schedule, input.asOfDate);
    const currentSchedule = scheduleForDate(input.asOfDate);
    const currentPeriod = currentSchedule
      ? rhythmOccurrencePeriod(currentSchedule, input.asOfDate)
      : null;
    const currentSegment = rhythmSeasonForDate(segments, input.asOfDate);
    const currentWeeklyPeriodIncluded = currentSchedule !== undefined
      && isOnceWeeklyRhythmSchedule(currentSchedule)
      && currentPeriod !== null
      && datedRecords.some(record => {
        if (record.effectiveDate < currentPeriod.startDate
          || record.effectiveDate > input.asOfDate) return false;
        const recordSchedule = scheduleForDate(record.effectiveDate);
        const recordSegment = rhythmSeasonForDate(segments, record.effectiveDate);
        return recordSchedule !== undefined
          && isOnceWeeklyRhythmSchedule(recordSchedule)
          && (recordSegment?.id ?? null) === (currentSegment?.id ?? null)
          && rhythmOccurrencePeriod(recordSchedule, record.effectiveDate).startDate === currentPeriod.startDate;
      });
    const todayIncluded = completedToday || firstDueIsScorableToday;
    const windowEndDate = todayIncluded || currentWeeklyPeriodIncluded || firstDueIsScorableToday
      ? input.asOfDate
      : yesterday;
    const historyStartDate = segments[0]?.startDate ?? trackingStartDate;
    const customWeeksWindow = isCustomWeeksSchedule(schedule)
      ? customWeeksConsistencyWindowForHistory({
          asOfDate: input.asOfDate,
          dueThroughDate: windowEndDate,
          trackingStartDate,
          historyStartDate,
          scheduleForDate
        })
      : null;
    const windowStartDate = customWeeksWindow?.startDate
      ?? (trackingStartDate > maxWindowStartDate ? trackingStartDate : maxWindowStartDate);
    if (windowStartDate > windowEndDate) {
      consistency = unscored(
        'no-eligible-occurrences',
        'No scheduled moments to measure yet.'
      );
    } else {
      const historyFailure = failureForHistory(scheduleForDate, windowStartDate, windowEndDate);
      if (historyFailure) {
        consistency = input.scoring && windowStartDate < (segments[0]?.startDate ?? input.asOfDate)
          ? unscored('unsupported-history', 'A schedule change leaves earlier dates without a known schedule; those occurrences cannot be reconstructed.')
          : historyFailure;
      } else {
        const currentSchedule = scheduleForDate(input.asOfDate);
        const currentPeriodEnd = currentSchedule
          ? rhythmOccurrencePeriod(currentSchedule, input.asOfDate).endDate
          : input.asOfDate;
        const scoringOccurrences = buildScoringOccurrences({
          firstDueDate: windowStartDate,
          lastCandidateDate: currentPeriodEnd > windowEndDate ? currentPeriodEnd : windowEndDate,
          trackingStartDate,
          asOfDate: input.asOfDate,
          records: datedRecords,
          scheduleForDate,
          segments,
          ...(input.pausedOccurrenceRanges === undefined
            ? {}
            : { pausedOccurrenceRanges: input.pausedOccurrenceRanges }),
          ...(firstDueIsScorableToday ? { includeCurrentDueDate: true } : {})
        });
        const occurrences = scoringOccurrences.filter(occurrence => {
          if (occurrence.status === 'completed') return true;
          const occurrenceSchedule = scheduleForDate(occurrence.date);
          return occurrenceSchedule !== undefined
            && rhythmOpportunityGraceExpired({
              schedule: occurrenceSchedule,
              opportunityEndDate: occurrence.eligibleEndDate,
              asOfDate: input.asOfDate,
              ...(input.asOfTime === undefined ? {} : { asOfTime: input.asOfTime }),
              ...(input.dueTime === undefined ? {} : { dueTime: input.dueTime })
            });
        });
        const completedCount = occurrences.filter(item => item.status === 'completed').length;
        if (occurrences.length === 0) {
          consistency = unscored('no-eligible-occurrences', 'No scheduled moments to measure yet.');
        } else {
          const exactPercent = (completedCount / occurrences.length) * 100;
          consistency = {
            kind: 'scored',
            score: exactPercent,
            exactPercent,
            evidence: {
              frequency: schedule.frequency,
              windowStartDate,
              windowEndDate,
              eligibleDueCount: occurrences.length,
              completedCount,
              notCompletedCount: occurrences.length - completedCount,
              limitedHistoryDays: windowStartDate > maxWindowStartDate
                ? schedule.frequency === 'daily'
                  ? occurrences.length
                  : calendarDaysInclusive(windowStartDate, windowEndDate)
                : null,
              todayIncluded,
              ...(currentWeeklyPeriodIncluded ? { currentWeeklyPeriodIncluded: true } : {}),
              occurrences: occurrences.map(occurrence => ({
                date: occurrence.date,
                status: occurrence.status,
                recordIds: occurrence.recordIds,
                ...(occurrence.periodBased
                  ? {
                      periodStartDate: occurrence.periodStartDate,
                      eligibleEndDate: occurrence.eligibleEndDate
                    }
                  : {})
              }))
            }
          };
        }
      }
    }
  }

  let onTrack: ScoredOnTrackMetric | UnscoredMetric;
  const scoringTimeZone = new Intl.DateTimeFormat('en-US', { timeZone: input.timeZone }).resolvedOptions().timeZone;
  const timezoneMismatch = !input.scoring && datedRecords.some(record => {
    if (record.rhythmId !== input.rhythmId || record.timeZone === undefined) return false;
    if (!isValidTimeZone(record.timeZone)) return true;
    return new Intl.DateTimeFormat('en-US', { timeZone: record.timeZone }).resolvedOptions().timeZone
      !== scoringTimeZone;
  });
  if (timezoneMismatch) {
    onTrack = unscored(
      'timezone-uncertain',
      'On Track is unavailable because completion time zones do not match the Rhythm’s scoring time zone.'
    );
  } else {
    if (!trackingStartDate) {
      onTrack = unscored('ready-for-first-tend', 'Starts with your first Tend.');
    } else {
      const currentSchedule = scheduleForDate(input.asOfDate);
      const currentPeriodEnd = currentSchedule
        ? rhythmOccurrencePeriod(currentSchedule, input.asOfDate).endDate
        : input.asOfDate;
      const scoringOccurrences = buildScoringOccurrences({
        firstDueDate: trackingStartDate,
        lastCandidateDate: currentPeriodEnd > input.asOfDate ? currentPeriodEnd : input.asOfDate,
        trackingStartDate,
        asOfDate: input.asOfDate,
        records: datedRecords,
        scheduleForDate,
        segments,
        ...(input.pausedOccurrenceRanges === undefined
          ? {}
          : { pausedOccurrenceRanges: input.pausedOccurrenceRanges }),
        includeCurrentOpportunity: true
      });
      const completedOccurrences = scoringOccurrences.filter(item => item.status === 'completed');
      const lastQualifyingCompletionDate = completedOccurrences
        .map(item => item.completionDate!)
        .sort()
        .at(-1) ?? null;
      const overdueStartDate = lastQualifyingCompletionDate
        ? addCalendarDays(lastQualifyingCompletionDate, 1)
        : trackingStartDate;
      const historyFailure = overdueStartDate <= yesterday
        ? occurrenceHistoryFailure(scheduleForDate, overdueStartDate, yesterday)
        : null;
      if (historyFailure) {
        onTrack = historyFailure;
      } else {
        const repeatedZeroScoreSpans: OnTrackZeroScoreSpan[] = [];
        const scheduleChanges: OnTrackScheduleChange[] = [];
        const occurrences: OnTrackOccurrence[] = [];
        const recentHistoryStartDate = addCalendarDays(input.asOfDate, -29);
        let zeroScoreSpanStart: string | null = null;
        let zeroScoreSpanEnd: string | null = null;
        let zeroScoreSpanCount = 0;
        let zeroScoreSpanRecentDates: string[] = [];
        let missedOccurrenceCount = 0;
        let previousScore = 0;
        let hasQualifyingCompletion = false;
        const flushZeroScoreSpan = () => {
          if (zeroScoreSpanStart && zeroScoreSpanEnd && zeroScoreSpanCount > 0) {
            repeatedZeroScoreSpans.push({
              startDate: zeroScoreSpanStart,
              endDate: zeroScoreSpanEnd,
              occurrenceCount: zeroScoreSpanCount,
              recentOccurrenceDates: zeroScoreSpanRecentDates
            });
          }
          zeroScoreSpanStart = null;
          zeroScoreSpanEnd = null;
          zeroScoreSpanCount = 0;
          zeroScoreSpanRecentDates = [];
        };
        type TrackEvent =
          | {
              kind: 'occurrence';
              date: string;
              occurrence: ScoringOccurrence;
              status: 'completed' | 'outstanding' | 'missed';
            }
          | { kind: 'schedule-change'; date: string };
        const events: TrackEvent[] = [];
        const openingTimeUncertain = scoringOccurrences.some(occurrence =>
          occurrence.status === 'not-completed'
          && occurrence.periodStartDate === input.asOfDate
          && input.asOfTime !== undefined
          && input.dueTime === undefined
          && rhythmOpportunityStarted({
            opportunityStartDate: occurrence.periodStartDate,
            asOfDate: input.asOfDate,
            ...(input.asOfTime === undefined ? {} : { asOfTime: input.asOfTime }),
            ...(input.dueTime === undefined ? {} : { dueTime: input.dueTime })
          }) === null
        );
        for (const occurrence of scoringOccurrences) {
          const occurrenceSchedule = scheduleForDate(occurrence.date);
          if (occurrence.status === 'completed') {
            events.push({
              kind: 'occurrence',
              date: occurrence.completionDate!,
              occurrence,
              status: 'completed'
            });
          } else if (occurrenceSchedule) {
            const started = rhythmOpportunityStarted({
              opportunityStartDate: occurrence.periodStartDate,
              asOfDate: input.asOfDate,
              ...(input.asOfTime === undefined ? {} : { asOfTime: input.asOfTime }),
              ...(input.dueTime === undefined ? {} : { dueTime: input.dueTime })
            });
            if (started === true) {
              const missed = rhythmOpportunityGraceExpired({
                schedule: occurrenceSchedule,
                opportunityEndDate: occurrence.eligibleEndDate,
                asOfDate: input.asOfDate,
                ...(input.asOfTime === undefined ? {} : { asOfTime: input.asOfTime }),
                ...(input.dueTime === undefined ? {} : { dueTime: input.dueTime })
              });
              events.push({
                kind: 'occurrence',
                date: occurrence.periodStartDate,
                occurrence,
                status: missed ? 'missed' : 'outstanding'
              });
            }
          }
        }
        for (let index = 1; index < segments.length; index += 1) {
          const previousSegment = segments[index - 1]!;
          const currentSegment = segments[index]!;
          const previousSchedule = previousSegment.kind === 'scheduled' ? previousSegment.schedule : undefined;
          const currentSegmentSchedule = currentSegment.kind === 'scheduled' ? currentSegment.schedule : undefined;
          if (currentSegment.startDate >= trackingStartDate
            && currentSegment.startDate <= input.asOfDate
            && previousSchedule !== undefined && currentSegmentSchedule !== undefined
            && !rhythmSchedulesEqual(previousSchedule, currentSegmentSchedule)) {
            events.push({ kind: 'schedule-change', date: currentSegment.startDate });
          }
        }
        events.sort((left, right) => left.date.localeCompare(right.date)
          || (left.kind === 'schedule-change' ? -1 : right.kind === 'schedule-change' ? 1 : 0));

        for (const event of events) {
          if (event.kind === 'schedule-change') {
            flushZeroScoreSpan();
            scheduleChanges.push({ date: event.date, score: previousScore });
            continue;
          }
          const { occurrence, status } = event;
          if (status === 'completed') {
            flushZeroScoreSpan();
            missedOccurrenceCount = 0;
            previousScore = 100;
            hasQualifyingCompletion = true;
            const shouldRecordCompletion = occurrence.onceWeeklyPeriod
              ? occurrence.completionDate !== input.asOfDate
              : occurrence.date !== input.asOfDate || occurrence.completionDate !== input.asOfDate;
            if (shouldRecordCompletion) {
              occurrences.push({
                date: occurrence.onceWeeklyPeriod ? occurrence.completionDate! : occurrence.date,
                status: 'completed',
                score: previousScore,
                ...(occurrence.periodBased
                  ? {
                      completionDate: occurrence.completionDate!,
                      periodStartDate: occurrence.periodStartDate,
                      eligibleEndDate: occurrence.eligibleEndDate
                    }
                  : {})
              });
            }
            continue;
          }
          if (status === 'outstanding' && !hasQualifyingCompletion) continue;
          missedOccurrenceCount += 1;
          const nextScore = hasQualifyingCompletion
            ? Math.max(0, 100 - missedOccurrenceCount * deductionPerMissedOccurrence)
            : 0;
          if (nextScore === 0 && previousScore === 0 && missedOccurrenceCount > 1) {
            zeroScoreSpanStart ??= occurrence.date;
            zeroScoreSpanEnd = occurrence.date;
            zeroScoreSpanCount += 1;
            if (occurrence.date >= recentHistoryStartDate && occurrence.date <= input.asOfDate) {
              zeroScoreSpanRecentDates.push(occurrence.date);
            }
          } else {
            flushZeroScoreSpan();
            occurrences.push({
              date: event.date,
              status,
              score: nextScore,
              ...(occurrence.periodBased
                ? { periodStartDate: occurrence.periodStartDate, eligibleEndDate: occurrence.eligibleEndDate }
                : {})
            });
          }
          previousScore = nextScore;
        }
        flushZeroScoreSpan();
        const score = previousScore;
        occurrences.push({ date: input.asOfDate, status: 'today', score });
        const dueTodayCompleted = completedOccurrences.some(item =>
          item.date === input.asOfDate && item.completionDate === input.asOfDate
        );
        if (dueTodayCompleted) {
          occurrences[occurrences.length - 1] = { date: input.asOfDate, status: 'completed', score };
        }
        const deduction = lastQualifyingCompletionDate === null
          ? 0
          : Math.min(100, missedOccurrenceCount * deductionPerMissedOccurrence);
        onTrack = openingTimeUncertain
          ? unscored(
              'opening-time-uncertain',
              'On Track is unavailable because this opportunity has no saved opening time.'
            )
          : lastQualifyingCompletionDate === null
            && missedOccurrenceCount === 0
            ? unscored('ready-for-first-tend', 'Starts with your first Tend.')
            : {
              kind: 'scored',
              score,
              evidence: {
                lastQualifyingCompletionDate,
                missedOccurrenceCount,
                pointsPerMissedOccurrence: deductionPerMissedOccurrence,
                deduction,
                occurrences,
                repeatedZeroScoreSpans,
                scheduleChanges
              }
            };
      }
    }
  }

  const healthScore = consistency.kind === 'scored' && onTrack.kind === 'scored'
    ? calculateBlendedHealth(consistency.exactPercent, onTrack.score)
    : null;
  return {
    kind: 'rhythm-score',
    asOfDate: input.asOfDate,
    timeZone: input.scoring?.timeZone ?? input.createdTimeZone ?? input.timeZone,
    trackingStartDate,
    consistency,
    onTrack,
    healthScore
  };
}

function sharedEngineUnscoredMetric(
  reason: 'missing-clock' | 'not-due-yet' | 'no-due-occurrences' | 'opening-time-uncertain'
): UnscoredMetric {
  if (reason === 'no-due-occurrences') {
    return unscored('no-eligible-occurrences', 'No scheduled moments to measure yet.');
  }
  if (reason === 'opening-time-uncertain') {
    return unscored(
      'opening-time-uncertain',
      'On Track is unavailable because this opportunity has no saved opening time.'
    );
  }
  return unscored('ready-for-first-tend', 'Starts with your first Tend.');
}

function isPeriodBasedForEngine(schedule: RhythmSchedule): boolean {
  return schedule.frequency === 'monthly'
    || schedule.frequency === 'quarterly'
    || schedule.frequency === 'yearly'
    || schedule.frequency === 'weekly'
      && schedule.weekdays.length === 1
      && schedule.weeklyMode !== 'select-days';
}

function completionDatesForEngineOccurrence(
  occurrence: SharedRhythmScore['occurrences'][number],
  schedule: RhythmSchedule,
  records: readonly RhythmCompletionRecord[]
): readonly RhythmCompletionRecord[] {
  if (!isPeriodBasedForEngine(schedule)) {
    return records.filter(record => record.effectiveDate === occurrence.dueDate);
  }
  return records.filter(record =>
    record.effectiveDate >= occurrence.periodStartDate
      && record.effectiveDate <= occurrence.periodEndDate
  );
}

function canPreserveEngineScheduleHistory(
  input: SelectRhythmScoreInput,
  schedule: RhythmSchedule,
  scoreClockStartDate: string | null
): boolean {
  if (!input.scoring) return true;
  const [segment, ...remaining] = input.scoring.scheduleHistory;
  if (!segment || remaining.length > 0 || segment.kind !== 'scheduled'
    || !rhythmSchedulesEqual(segment.schedule, schedule)) return false;
  if (!scoreClockStartDate || scoreClockStartDate >= segment.startDate) return true;
  const canBackfillDaily = schedule.frequency === 'daily'
    && input.dailyBackfillAllowed !== false
    && (input.createdLocalDate === segment.startDate
      || input.scoring.trackingStartDate < input.asOfDate);
  return canBackfillDaily;
}

function sharedEngineOnTrackMetric(
  result: SharedRhythmScore,
  schedule: RhythmSchedule,
  records: readonly RhythmCompletionRecord[],
  asOfDate: string
): ScoredOnTrackMetric | UnscoredMetric {
  if (result.onTrack.kind === 'unscored') {
    return sharedEngineUnscoredMetric(result.onTrack.reason);
  }
  const onTrackScore = result.onTrack.score;
  const events = result.onTrackOccurrences.map(occurrence => {
    const completions = completionDatesForEngineOccurrence(occurrence, schedule, records);
    return {
      occurrence,
      completionDate: completions.map(record => record.effectiveDate).sort().at(-1) ?? null
    };
  });
  const lastQualifyingCompletionDate = events
    .map(event => event.completionDate)
    .filter((date): date is string => date !== null)
    .sort()
    .at(-1) ?? null;
  let missedOccurrenceCount = 0;
  for (const event of [...events].reverse()) {
    if (event.occurrence.completed) break;
    if (event.occurrence.outstanding) missedOccurrenceCount += 1;
  }
  const occurrences: OnTrackOccurrence[] = events
    .filter(event => event.occurrence.completed || event.occurrence.outstanding)
    .map(({ occurrence, completionDate }) => ({
      date: occurrence.completed && completionDate
        ? completionDate
        : occurrence.periodStartDate,
      status: occurrence.completed ? 'completed' : occurrence.missed ? 'missed' : 'outstanding',
      score: occurrence.onTrack ?? onTrackScore,
      ...(occurrence.completed && completionDate
        ? {
            completionDate,
            ...(isPeriodBasedForEngine(schedule)
              ? {
                  periodStartDate: occurrence.periodStartDate,
                  eligibleEndDate: occurrence.periodEndDate
                }
              : {})
          }
        : occurrence.outstanding && isPeriodBasedForEngine(schedule)
          ? {
              periodStartDate: occurrence.periodStartDate,
              eligibleEndDate: occurrence.periodEndDate
            }
          : {})
    }));
  const completedToday = events.some(event =>
    event.occurrence.completed && event.completionDate === asOfDate
  );
  occurrences.push({
    date: asOfDate,
    status: completedToday ? 'completed' : 'today',
    score: onTrackScore
  });

  return {
    kind: 'scored',
    score: onTrackScore,
    evidence: {
      lastQualifyingCompletionDate,
      missedOccurrenceCount,
      pointsPerMissedOccurrence: deductionPerMissedOccurrence,
      deduction: lastQualifyingCompletionDate === null ? 0 : 100 - onTrackScore,
      occurrences,
      repeatedZeroScoreSpans: [],
      scheduleChanges: []
    }
  };
}

export function selectSharedEngineRhythmScore(input: SelectRhythmScoreInput): RhythmScoreResult {
  const invalidReason = validateInput(input);
  if (invalidReason) return invalid(input, invalidReason);
  if (input.archived) {
    return baseUnscored(input, unscored('inactive', 'This Rhythm is inactive, so its score is not accruing.'));
  }
  const schedule = effectiveRhythmSchedule(input.schedule, input.cadence);
  if (!schedule) {
    return input.scoring
      ? invalid(input, 'Scoring metadata exists without a current supported schedule.')
      : baseUnscored(input, unscored(
          'unsupported-schedule',
          'Choose a schedule to calculate On Track. Descriptive cadence alone does not define due dates.'
        ));
  }
  if (isCustomWeeksSchedule(schedule)) return selectRhythmScore(input);
  if (schedule.endDate !== undefined && schedule.endDate < input.asOfDate) {
    return baseUnscored(input, unscored('inactive', 'This Rhythm has ended, so its score is not accruing.'));
  }
  if (!input.recordsAvailable) {
    return baseUnscored(input, unscored(
      'history-unavailable',
      'Completion history is unavailable, so this Rhythm cannot be scored.'
    ));
  }
  if (input.scoring) {
    const { timeZone, scheduleHistory } = input.scoring;
    if (!input.schedule || !validateRhythmScoringMetadata(input.scoring)
      || !isValidTimeZone(timeZone) || input.timeZone !== timeZone
      || scheduleHistory.length === 0
      || scheduleHistory.find(segment => segment.kind === 'scheduled')?.startDate
        !== input.scoring.trackingStartDate) {
      return invalid(input, 'Scoring metadata or schedule history is malformed.');
    }
    const latestSegment = scheduleHistory.at(-1);
    const activeSegment = rhythmSeasonForDate(scheduleHistory, input.asOfDate);
    if (!latestSegment) return invalid(input, 'Schedule history has no current segment.');
    if (latestSegment.kind !== 'scheduled') {
      return invalid(input, 'The latest saved schedule-history segment must have a known schedule.');
    }
    if (activeSegment?.kind === 'scheduled' && !rhythmSchedulesEqual(activeSegment.schedule, schedule)) {
      return invalid(input, 'The current schedule does not match the schedule effective today.');
    }
  }
  if (input.pausedOccurrenceRanges?.length) return selectRhythmScore(input);
  const records = input.records.filter(record =>
    record.rhythmId === input.rhythmId && record.effectiveDate <= input.asOfDate
  );
  const clockDates = [
    input.createdLocalDate,
    ...records.map(record => record.effectiveDate)
  ].filter((date): date is string => date !== undefined).sort();
  const sourceScoreClockStartDate = clockDates[0] ?? input.scoring?.trackingStartDate ?? null;
  let creationSchedule: RhythmSchedule | undefined;
  if (input.createdLocalDate) {
    if (input.scoring) {
      const creationSeason = rhythmSeasonForDate(input.scoring.scheduleHistory, input.createdLocalDate);
      if (creationSeason?.kind === 'scheduled') creationSchedule = creationSeason.schedule;
    } else {
      creationSchedule = schedule;
    }
  }
  const scoreClockStartDate = creationSchedule
    && (!input.scoring || input.scoring.scheduleHistory.length === 1)
    ? scoreClockStartDateForSchedule({
        schedule: creationSchedule,
        startDate: sourceScoreClockStartDate,
        ...(input.createdLocalDate === undefined ? {} : { createdDate: input.createdLocalDate }),
        ...(input.createdLocalTime === undefined ? {} : { createdLocalTime: input.createdLocalTime }),
        ...(input.createdDueTime === undefined ? {} : { createdDueTime: input.createdDueTime }),
        completionDates: records.map(record => record.effectiveDate)
      })
    : sourceScoreClockStartDate;
  if (scoreClockStartDate && scoreClockStartDate > input.asOfDate) {
    return baseUnscored(input, unscored('not-started', 'This Rhythm’s tracking date is in the future.'));
  }
  const scoringTimeZone = new Intl.DateTimeFormat('en-US', { timeZone: input.timeZone })
    .resolvedOptions().timeZone;
  const timezoneMismatch = !input.scoring && records.some(record => {
    if (record.timeZone === undefined) return false;
    if (!isValidTimeZone(record.timeZone)) return true;
    return new Intl.DateTimeFormat('en-US', { timeZone: record.timeZone }).resolvedOptions().timeZone
      !== scoringTimeZone;
  });
  if (timezoneMismatch) return selectRhythmScore(input);
  if (!canPreserveEngineScheduleHistory(input, schedule, scoreClockStartDate)) {
    return selectRhythmScore(input);
  }

  const engineResult = scoreRhythm({
    rhythmId: input.rhythmId,
    schedule,
    ...(input.createdLocalDate ? { createdDate: input.createdLocalDate } : {}),
    ...(input.createdLocalTime ? { createdLocalTime: input.createdLocalTime } : {}),
    ...(input.createdDueTime ? { createdDueTime: input.createdDueTime } : {}),
    ...(input.scoring ? { explicitStartDate: input.scoring.trackingStartDate } : {}),
    completionDates: records.map(record => record.effectiveDate),
    asOfDate: input.asOfDate,
    ...(input.asOfTime && input.dueTime
      ? { asOfTime: input.asOfTime, dueTime: input.dueTime }
      : {})
  });
  const consistency: ScoredConsistencyMetric | UnscoredMetric = engineResult.consistency.kind === 'scored'
    ? {
        kind: 'scored',
        score: engineResult.consistency.score,
        exactPercent: engineResult.consistency.score,
        evidence: {
          frequency: schedule.frequency,
          windowStartDate: engineResult.consistencyWindow.startDate,
          windowEndDate: engineResult.consistencyWindow.endDate,
          eligibleDueCount: engineResult.occurrences.length,
          completedCount: engineResult.occurrences.filter(occurrence => occurrence.completed).length,
          notCompletedCount: engineResult.occurrences.filter(occurrence => !occurrence.completed).length,
          limitedHistoryDays: scoreClockStartDate !== null
            && scoreClockStartDate > consistencyWindowForSchedule(schedule, input.asOfDate).startDate
            ? calendarDaysInclusive(engineResult.consistencyWindow.startDate, input.asOfDate)
            : null,
          todayIncluded: engineResult.occurrences.some(occurrence => occurrence.dueDate === input.asOfDate),
          occurrences: engineResult.occurrences.map(occurrence => ({
            date: occurrence.dueDate,
            status: occurrence.completed ? 'completed' : 'not-completed',
            recordIds: completionDatesForEngineOccurrence(occurrence, schedule, records)
              .map(record => record.id),
            ...(isPeriodBasedForEngine(schedule)
              ? {
                  periodStartDate: occurrence.periodStartDate,
                  eligibleEndDate: occurrence.periodEndDate
                }
              : {})
          }))
        }
      }
    : sharedEngineUnscoredMetric(engineResult.consistency.reason);
  const onTrack = sharedEngineOnTrackMetric(engineResult, schedule, records, input.asOfDate);

  return {
    kind: 'rhythm-score',
    asOfDate: input.asOfDate,
    timeZone: input.scoring?.timeZone ?? input.createdTimeZone ?? input.timeZone,
    trackingStartDate: engineResult.scoreClockStartDate,
    consistency,
    onTrack,
    healthScore: engineResult.health
  };
}

export function selectRhythmSeasonScore(
  input: SelectRhythmScoreInput,
  season: RhythmScheduleHistorySegment,
  endDate?: string
): RhythmScoreResult {
  if (season.kind !== 'scheduled') {
    return baseUnscored(input, unscored(
      'unsupported-history',
      'Season Health is unavailable because its schedule is unknown.'
    ));
  }
  if (!input.scoring) {
    return baseUnscored(input, unscored(
      'unsupported-history',
      'Season Health is unavailable because its schedule history is not recorded.'
    ));
  }
  const historyIndex = input.scoring.scheduleHistory.findIndex(segment => segment.id === season.id);
  const savedSeason = input.scoring.scheduleHistory[historyIndex];
  if (!savedSeason || savedSeason.kind !== 'scheduled') {
    return baseUnscored(input, unscored(
      'unsupported-history',
      'Season Health is unavailable because its schedule history is unresolved.'
    ));
  }
  if (endDate !== undefined && !isValidDate(endDate)) {
    return invalid(input, 'The Season scoring end date is invalid.');
  }
  const seasonEndDate = endDate && endDate < input.asOfDate ? endDate : input.asOfDate;
  if (seasonEndDate < savedSeason.startDate) {
    return baseUnscored(input, unscored(
      'not-started',
      'This Season has not started, so it does not have a score yet.'
    ));
  }
  const evaluationDate = endDate !== undefined && savedSeason.schedule.endDate !== undefined
    && savedSeason.schedule.endDate < seasonEndDate
    ? savedSeason.schedule.endDate
    : seasonEndDate;
  const trackingStartDate = savedSeason.startDate > input.scoring.trackingStartDate
    ? savedSeason.startDate
    : input.scoring.trackingStartDate;
  if (trackingStartDate > evaluationDate) {
    return baseUnscored(input, unscored(
      'not-started',
      'This Season is outside the Rhythm’s established tracking dates.'
    ));
  }
  const scopedSeason: RhythmScheduleHistorySegment = {
    ...savedSeason,
    startDate: trackingStartDate
  };
  const scopedHistory: RhythmScheduleHistorySegment[] = [scopedSeason];
  if (evaluationDate < input.asOfDate) {
    const afterSeasonDate = addCalendarDays(evaluationDate, 1);
    if (!isValidDate(afterSeasonDate)) {
      return invalid(input, 'The Season scoring end date cannot be represented as a following calendar date.');
    }
    scopedHistory.push({
      ...scopedSeason,
      id: `season-score-end:${savedSeason.id}:${evaluationDate}`,
      startDate: afterSeasonDate
    });
  }
  return selectRhythmScore({
    ...input,
    schedule: savedSeason.schedule,
    scoring: {
      ...input.scoring,
      trackingStartDate,
      scheduleHistory: scopedHistory
    },
    records: input.records.filter(record =>
      record.rhythmId === input.rhythmId
      && record.effectiveDate >= savedSeason.startDate
      && record.effectiveDate <= evaluationDate
    ),
    asOfDate: evaluationDate
  });
}

export const selectDailyRhythmScore = selectRhythmScore;

export { HEALTH_CONSISTENCY_WEIGHT, HEALTH_ON_TRACK_WEIGHT };
