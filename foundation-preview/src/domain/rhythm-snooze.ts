import { isValidDate } from './money-goals.ts';
import { addCalendarDays, localDateInTimeZone } from './rhythm-occurrences.ts';
import { zonedWallTimeToInstant } from './calendar-events.ts';
import { isValidTimeZone } from './rhythm-schedule.ts';
import type {
  ConsistencyEvidence,
  OnTrackEvidence,
  RhythmScoreResult,
  ScheduledOccurrenceState
} from './rhythm-scoring.ts';
import type { RhythmPriorityPeriod } from './rhythm-priority.ts';
import type { ResolvedRhythmPeriod } from './rhythm-period.ts';

export type RhythmScoreSnapshot = {
  capturedAt: string;
  score: RhythmScoreResult;
};

export type RhythmSnoozePeriod = {
  id: string;
  startDate: string;
  endDateExclusive: string | null;
  timeZone: string;
  startsAt: string;
  endedAt?: string;
  scorePauseStartDate: string;
  scorePauseEndDateExclusive?: string;
  scoreSnapshot?: RhythmScoreSnapshot;
};

export type PausedRhythmOccurrenceRange = {
  startDate: string;
  endDateExclusive: string;
};

export function rhythmPeriodsOverlap(
  left: Pick<ResolvedRhythmPeriod, 'startDate' | 'endDateExclusive'>,
  right: Pick<ResolvedRhythmPeriod, 'startDate' | 'endDateExclusive'>
): boolean {
  const leftEnd = left.endDateExclusive ?? '9999-12-31';
  const rightEnd = right.endDateExclusive ?? '9999-12-31';
  return left.startDate < rightEnd && right.startDate < leftEnd;
}

export function rhythmPriorityOverlapsSnooze(
  priority: RhythmPriorityPeriod | undefined,
  snooze: Pick<ResolvedRhythmPeriod, 'startDate' | 'endDateExclusive'>
): boolean {
  return priority !== undefined && rhythmPeriodsOverlap(priority, snooze);
}

export function createRhythmSnoozePeriod(input: {
  id: string;
  period: ResolvedRhythmPeriod;
  timeZone: string;
  now: Date;
  currentDate: string;
  currentTime: string;
  dueTime?: string;
  scoreSnapshot?: RhythmScoreSnapshot;
}): RhythmSnoozePeriod {
  if (!input.id || !isValidTimeZone(input.timeZone)
    || !isValidDate(input.currentDate) || !isValidDate(input.period.startDate)
    || input.period.endDateExclusive !== null
      && (!isValidDate(input.period.endDateExclusive)
        || input.period.startDate >= input.period.endDateExclusive)
    || input.period.startDate < input.currentDate
    || Number.isNaN(input.now.getTime())) {
    throw new RangeError('The selected Snooze period is invalid.');
  }
  const startsAt = input.period.startDate <= input.currentDate
    ? input.now.toISOString()
    : new Date(localMidnight(input.period.startDate, input.timeZone)).toISOString();
  const score = input.scoreSnapshot?.score;
  const currentOccurrenceStillOpen = score?.kind === 'rhythm-score'
    && score.onTrack.kind === 'scored'
    && score.onTrack.evidence.occurrences.some(occurrence =>
      occurrence.date === input.currentDate
      && (occurrence.status === 'today' || occurrence.status === 'outstanding'));
  const pauseStartDate = input.period.startDate > input.currentDate
    ? input.period.startDate
    : input.period.startDate === input.currentDate
      && ((!input.dueTime || input.currentTime < input.dueTime) || currentOccurrenceStillOpen)
      ? input.currentDate
      : addCalendarDays(input.currentDate, 1);
  return {
    id: input.id,
    startDate: input.period.startDate,
    endDateExclusive: input.period.endDateExclusive,
    timeZone: input.timeZone,
    startsAt,
    scorePauseStartDate: pauseStartDate,
    ...(input.scoreSnapshot ? { scoreSnapshot: input.scoreSnapshot } : {})
  };
}

export function endRhythmSnoozePeriod(
  period: RhythmSnoozePeriod,
  input: { endedAt: Date; currentDate: string; currentTime: string; dueTime?: string }
): RhythmSnoozePeriod {
  if (Number.isNaN(input.endedAt.getTime()) || !isValidDate(input.currentDate)) {
    throw new RangeError('A valid local end time is required.');
  }
  if (input.endedAt.getTime() < Date.parse(period.startsAt)
    || input.currentDate < period.startDate) {
    return {
      ...period,
      endedAt: input.endedAt.toISOString(),
      scorePauseEndDateExclusive: period.scorePauseStartDate
    };
  }
  const beforeDueTime = input.dueTime !== undefined && input.currentTime < input.dueTime;
  const scorePauseEndDateExclusive = beforeDueTime
    ? input.currentDate
    : addCalendarDays(input.currentDate, 1);
  return {
    ...period,
    endedAt: input.endedAt.toISOString(),
    scorePauseEndDateExclusive
  };
}

const unscoredReasonCodes = new Set([
  'ready-for-first-tend', 'unsupported-schedule', 'unsupported-history',
  'no-eligible-occurrences', 'not-started', 'inactive',
  'history-unavailable', 'opening-time-uncertain', 'timezone-uncertain'
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(record: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(record).every(key => keys.includes(key));
}

function isCanonicalTimestamp(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return false;
  const canonical = date.toISOString();
  return canonical === value || canonical.replace(/\.000Z$/, 'Z') === value;
}

function isUnscoredMetric(value: unknown): boolean {
  return isRecord(value)
    && hasOnlyKeys(value, ['kind', 'reasonCode', 'explanation'])
    && value.kind === 'unscored'
    && typeof value.reasonCode === 'string'
    && unscoredReasonCodes.has(value.reasonCode)
    && typeof value.explanation === 'string'
    && value.explanation.length <= 500;
}

function isScheduledOccurrence(value: unknown): value is ScheduledOccurrenceState {
  return isRecord(value)
    && hasOnlyKeys(value, ['date', 'status', 'recordIds', 'periodStartDate', 'eligibleEndDate'])
    && typeof value.date === 'string'
    && isValidDate(value.date)
    && (value.status === 'completed' || value.status === 'not-completed')
    && Array.isArray(value.recordIds)
    && value.recordIds.every(id => typeof id === 'string' && id.length > 0)
    && (value.periodStartDate === undefined
      || typeof value.periodStartDate === 'string' && isValidDate(value.periodStartDate))
    && (value.eligibleEndDate === undefined
      || typeof value.eligibleEndDate === 'string' && isValidDate(value.eligibleEndDate));
}

function isConsistencyEvidence(value: unknown): value is ConsistencyEvidence {
  return isRecord(value)
    && hasOnlyKeys(value, [
      'frequency', 'windowStartDate', 'windowEndDate', 'eligibleDueCount', 'completedCount',
      'notCompletedCount', 'limitedHistoryDays', 'todayIncluded', 'currentWeeklyPeriodIncluded',
      'occurrences'
    ])
    && ['daily', 'weekly', 'monthly', 'quarterly', 'yearly', 'custom'].includes(String(value.frequency))
    && typeof value.windowStartDate === 'string'
    && isValidDate(value.windowStartDate)
    && typeof value.windowEndDate === 'string'
    && isValidDate(value.windowEndDate)
    && value.windowStartDate <= value.windowEndDate
    && Number.isInteger(value.eligibleDueCount)
    && Number(value.eligibleDueCount) >= 0
    && Number.isInteger(value.completedCount)
    && Number(value.completedCount) >= 0
    && Number.isInteger(value.notCompletedCount)
    && Number(value.notCompletedCount) >= 0
    && Number(value.completedCount) + Number(value.notCompletedCount) === Number(value.eligibleDueCount)
    && (value.limitedHistoryDays === null
      || Number.isInteger(value.limitedHistoryDays) && Number(value.limitedHistoryDays) >= 0)
    && typeof value.todayIncluded === 'boolean'
    && (value.currentWeeklyPeriodIncluded === undefined
      || typeof value.currentWeeklyPeriodIncluded === 'boolean')
    && Array.isArray(value.occurrences)
    && value.occurrences.every(isScheduledOccurrence);
}

function isOnTrackEvidence(value: unknown): value is OnTrackEvidence {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    'lastQualifyingCompletionDate', 'missedOccurrenceCount', 'pointsPerMissedOccurrence',
    'deduction', 'occurrences', 'repeatedZeroScoreSpans', 'scheduleChanges'
  ])) return false;
  const validOccurrences = Array.isArray(value.occurrences) && value.occurrences.every(item =>
    isRecord(item)
    && hasOnlyKeys(item, ['date', 'status', 'score', 'completionDate', 'periodStartDate', 'eligibleEndDate'])
    && typeof item.date === 'string'
    && isValidDate(item.date)
    && ['completed', 'outstanding', 'missed', 'today'].includes(String(item.status))
    && typeof item.score === 'number'
    && Number.isFinite(item.score)
    && item.score >= 0
    && item.score <= 100
    && (item.completionDate === undefined
      || typeof item.completionDate === 'string' && isValidDate(item.completionDate))
    && (item.periodStartDate === undefined
      || typeof item.periodStartDate === 'string' && isValidDate(item.periodStartDate))
    && (item.eligibleEndDate === undefined
      || typeof item.eligibleEndDate === 'string' && isValidDate(item.eligibleEndDate)));
  const validSpans = Array.isArray(value.repeatedZeroScoreSpans)
    && value.repeatedZeroScoreSpans.every(item =>
      isRecord(item)
      && hasOnlyKeys(item, ['startDate', 'endDate', 'occurrenceCount', 'recentOccurrenceDates'])
      && typeof item.startDate === 'string'
      && isValidDate(item.startDate)
      && typeof item.endDate === 'string'
      && isValidDate(item.endDate)
      && item.startDate <= item.endDate
      && Number.isInteger(item.occurrenceCount)
      && Number(item.occurrenceCount) > 0
      && Array.isArray(item.recentOccurrenceDates)
      && item.recentOccurrenceDates.every(date => typeof date === 'string' && isValidDate(date)));
  const validScheduleChanges = Array.isArray(value.scheduleChanges)
    && value.scheduleChanges.every(item =>
      isRecord(item)
      && hasOnlyKeys(item, ['date', 'score'])
      && typeof item.date === 'string'
      && isValidDate(item.date)
      && typeof item.score === 'number'
      && Number.isFinite(item.score)
      && item.score >= 0
      && item.score <= 100);
  return (value.lastQualifyingCompletionDate === null
      || typeof value.lastQualifyingCompletionDate === 'string' && isValidDate(value.lastQualifyingCompletionDate))
    && Number.isInteger(value.missedOccurrenceCount)
    && Number(value.missedOccurrenceCount) >= 0
    && value.pointsPerMissedOccurrence === 10
    && typeof value.deduction === 'number'
    && Number.isFinite(value.deduction)
    && value.deduction >= 0
    && validOccurrences
    && validSpans
    && validScheduleChanges;
}

function isScoredMetric(value: unknown, consistency: boolean): boolean {
  if (!isRecord(value)) return false;
  return value.kind === 'scored'
    && hasOnlyKeys(value, consistency
      ? ['kind', 'score', 'exactPercent', 'evidence']
      : ['kind', 'score', 'evidence'])
    && typeof value.score === 'number'
    && Number.isFinite(value.score)
    && value.score >= 0
    && value.score <= 100
    && (!consistency || typeof value.exactPercent === 'number'
      && Number.isFinite(value.exactPercent)
      && value.exactPercent >= 0
      && value.exactPercent <= 100)
    && (consistency || value.exactPercent === undefined
      || typeof value.exactPercent === 'number'
        && Number.isFinite(value.exactPercent)
        && value.exactPercent >= 0
        && value.exactPercent <= 100)
    && (consistency
      ? isConsistencyEvidence(value.evidence)
      : isOnTrackEvidence(value.evidence));
}

function isRhythmScoreResult(value: unknown): value is RhythmScoreResult {
  if (!isRecord(value)) return false;
  if (value.kind === 'rhythm-score') {
    return hasOnlyKeys(value, [
      'kind', 'asOfDate', 'timeZone', 'trackingStartDate', 'consistency', 'onTrack', 'healthScore'
    ])
      && typeof value.asOfDate === 'string'
      && isValidDate(value.asOfDate)
      && typeof value.timeZone === 'string'
      && isValidTimeZone(value.timeZone)
      && (value.trackingStartDate === null
        || typeof value.trackingStartDate === 'string' && isValidDate(value.trackingStartDate))
      && (isUnscoredMetric(value.consistency)
        || isScoredMetric(value.consistency, true))
      && (isUnscoredMetric(value.onTrack)
        || isScoredMetric(value.onTrack, false))
      && (value.healthScore === null
        || typeof value.healthScore === 'number'
          && Number.isFinite(value.healthScore)
          && value.healthScore >= 0
          && value.healthScore <= 100);
  }
  if (value.kind === 'unscored') {
    return hasOnlyKeys(value, ['kind', 'asOfDate', 'timeZone', 'reason', 'consistency', 'onTrack', 'healthScore'])
      && typeof value.asOfDate === 'string'
      && isValidDate(value.asOfDate)
      && typeof value.timeZone === 'string'
      && isValidTimeZone(value.timeZone)
      && isUnscoredMetric(value.reason)
      && isUnscoredMetric(value.consistency)
      && isUnscoredMetric(value.onTrack)
      && value.healthScore === null;
  }
  return value.kind === 'invalid'
    && hasOnlyKeys(value, ['kind', 'asOfDate', 'timeZone', 'reason', 'consistency', 'onTrack', 'healthScore'])
    && typeof value.asOfDate === 'string'
    && isValidDate(value.asOfDate)
    && typeof value.timeZone === 'string'
    && isValidTimeZone(value.timeZone)
    && typeof value.reason === 'string'
    && value.reason.length <= 500
    && isUnscoredMetric(value.consistency)
    && isUnscoredMetric(value.onTrack)
    && value.healthScore === null;
}

export function isRhythmScoreSnapshot(value: unknown): value is RhythmScoreSnapshot {
  return isRecord(value)
    && hasOnlyKeys(value, ['capturedAt', 'score'])
    && isCanonicalTimestamp(value.capturedAt)
    && isRhythmScoreResult(value.score);
}

export function isRhythmSnoozePeriod(value: unknown): value is RhythmSnoozePeriod {
  if (!isRecord(value)
    || !hasOnlyKeys(value, [
      'id', 'startDate', 'endDateExclusive', 'timeZone', 'startsAt', 'endedAt',
      'scorePauseStartDate', 'scorePauseEndDateExclusive', 'scoreSnapshot'
    ])
    || typeof value.id !== 'string'
    || value.id.length === 0
    || value.id.length > 100
    || typeof value.startDate !== 'string'
    || !isValidDate(value.startDate)
    || !(value.endDateExclusive === null
      || typeof value.endDateExclusive === 'string'
        && isValidDate(value.endDateExclusive)
        && value.startDate < value.endDateExclusive)
    || typeof value.timeZone !== 'string'
    || !isValidTimeZone(value.timeZone)
    || !isCanonicalTimestamp(value.startsAt)
    || localDateInTimeZone(new Date(value.startsAt), value.timeZone) !== value.startDate
    || typeof value.scorePauseStartDate !== 'string'
    || !isValidDate(value.scorePauseStartDate)
    || value.scorePauseStartDate < value.startDate
    || (value.endedAt !== undefined
      && !isCanonicalTimestamp(value.endedAt))
    || (value.scorePauseEndDateExclusive !== undefined
      && (typeof value.scorePauseEndDateExclusive !== 'string'
        || !isValidDate(value.scorePauseEndDateExclusive)
        || value.scorePauseEndDateExclusive < value.scorePauseStartDate
        || value.endDateExclusive !== null && value.scorePauseEndDateExclusive > value.endDateExclusive))
    || (value.endDateExclusive !== null && value.scorePauseStartDate > value.endDateExclusive)
    || (value.endedAt !== undefined && value.endDateExclusive !== null
      && Date.parse(value.endedAt) > localMidnight(value.endDateExclusive, value.timeZone))
    || (value.scoreSnapshot !== undefined
      && (!isRhythmScoreSnapshot(value.scoreSnapshot)
        || value.scoreSnapshot.capturedAt !== value.startsAt))) return false;
  return true;
}

export function scoreSnapshotFromResult(
  result: RhythmScoreResult,
  capturedAt: string
): RhythmScoreSnapshot {
  return { capturedAt, score: result };
}

export function rhythmScoreFromSnapshot(snapshot: RhythmScoreSnapshot): RhythmScoreResult {
  return snapshot.score;
}

function localMidnight(date: string, timeZone: string): number {
  const [year, month, day] = date.split('-').map(Number);
  return zonedWallTimeToInstant({ year: year!, month: month!, day: day!, hour: 0, minute: 0, second: 0 }, timeZone);
}

export function endInstantForSnooze(period: RhythmSnoozePeriod): number | null {
  return period.endDateExclusive === null ? null : localMidnight(period.endDateExclusive, period.timeZone);
}

export function isRhythmSnoozedAt(periods: readonly RhythmSnoozePeriod[] | undefined, instant: Date): boolean {
  if (!periods) return false;
  const now = instant.getTime();
  return periods.some(period => {
    const start = Date.parse(period.startsAt);
    const end = endInstantForSnooze(period);
    const ended = period.endedAt ? Date.parse(period.endedAt) : null;
    return Number.isFinite(start)
      && start <= now
      && (end === null || now < end)
      && (ended === null || now < ended);
  });
}

export function activeRhythmSnooze(
  periods: readonly RhythmSnoozePeriod[] | undefined,
  instant: Date
): RhythmSnoozePeriod | undefined {
  return periods?.find(period => {
    const start = Date.parse(period.startsAt);
    const end = endInstantForSnooze(period);
    const ended = period.endedAt ? Date.parse(period.endedAt) : null;
    const now = instant.getTime();
    return Number.isFinite(start) && start <= now
      && (end === null || now < end)
      && (ended === null || now < ended);
  });
}

export function pausedOccurrenceRanges(
  periods: readonly RhythmSnoozePeriod[] | undefined,
  asOfDate: string
): readonly PausedRhythmOccurrenceRange[] {
  return (periods ?? [])
    .map(period => ({
      startDate: period.scorePauseStartDate,
      endDateExclusive: period.scorePauseEndDateExclusive
        ?? period.endDateExclusive
        ?? addCalendarDays(asOfDate, 1)
    }))
    .filter(period => period.startDate < period.endDateExclusive)
    .sort((left, right) => left.startDate.localeCompare(right.startDate));
}

export function formatSnoozeResumeLabel(
  period: Pick<RhythmSnoozePeriod, 'endDateExclusive'> & Partial<Pick<RhythmSnoozePeriod, 'timeZone'>>,
  now = new Date()
): string {
  if (period.endDateExclusive === null) return 'Until you turn it off';
  const [year, month, day] = period.endDateExclusive.split('-').map(Number);
  const resumeDate = new Date(Date.UTC(year!, month! - 1, day!, 12));
  const timeZone = period.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const currentYear = Number(new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    timeZone
  }).format(now));
  const yearOptions = year !== currentYear ? { year: 'numeric' as const } : {};
  const date = new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    ...yearOptions,
    timeZone: 'UTC'
  }).format(resumeDate);
  return `Resumes ${date}`;
}

export function formatSnoozeSummary(
  period: Pick<RhythmSnoozePeriod, 'endDateExclusive'> & Partial<Pick<RhythmSnoozePeriod, 'timeZone'>>,
  now = new Date()
): string {
  return `Snoozed. ${formatSnoozeResumeLabel(period, now)}.`;
}
