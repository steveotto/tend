import type { PersonPreview, RhythmPreview } from './preview-data.ts';
import type { RhythmSchedule } from './rhythm-schedule.ts';
import { isValidTimeZone, rhythmScheduleForDate } from './rhythm-schedule.ts';
import { zonedWallTimeToInstant } from './calendar-events.ts';
import {
  addCalendarDays,
  isScheduledDate,
  rhythmOccurrencePeriod
} from './rhythm-occurrences.ts';
import { createRhythmScoreInput } from './foundation-scoring.ts';
import type { TimeBlockSettings } from './time-blocks.ts';
import type { RhythmScoreResult } from './rhythm-scoring.ts';
import { localDateInTimeZone, selectRhythmOccurrencesInRange } from './rhythm-scoring.ts';
import {
  mondayWeekStartForDate,
  selectSurveyReviewOccurrences
} from './weekly-review.ts';
import type { SurveyReviewOccurrenceSelection } from './weekly-review.ts';

export type SurveyReviewScope = 'day' | 'week' | 'month';

export type SurveyMonthRange = {
  firstDate: string;
  lastDate: string;
  label: string;
  partial: boolean;
};

export type SurveyPeriodRhythm = {
  rhythm: RhythmPreview;
  firstDate: string;
  lastDate: string;
  occurrenceDates: readonly string[];
  scheduledOccurrenceCount: number;
  tendedCount: number;
  eligibleCount: number;
  missedCount: number;
  openCount: number;
  score: number | null;
  previousScore: number | null;
  delta: number | null;
  unavailableReason?: string;
};

export type SurveyReviewTrendPoint = {
  firstDate: string;
  lastDate: string;
  label: string;
  axisLabel: string;
  partial: boolean;
  tendedCount: number;
  missedCount: number;
  eligibleCount: number;
  followThroughPercent: number | null;
  historyWarningCount: number;
};

function monthStart(value: string): string {
  return `${value.slice(0, 7)}-01`;
}

function monthEnd(value: string): string {
  const [year, month] = value.slice(0, 7).split('-').map(Number);
  const nextMonth = month === 12 ? `${year! + 1}-01-01` : `${year}-${String(month! + 1).padStart(2, '0')}-01`;
  return addCalendarDays(nextMonth, -1);
}

export function selectSurveyPreviousEvaluationDate(input: {
  scope: SurveyReviewScope;
  firstDate: string;
  lastDate: string;
  currentDate: string;
}): string {
  if (input.scope === 'day') return addCalendarDays(input.firstDate, -1);
  if (input.scope === 'week') {
    const currentWeekStart = mondayWeekStartForDate(input.currentDate);
    return input.firstDate === currentWeekStart
        ? addCalendarDays(input.currentDate, -7)
        : addCalendarDays(input.firstDate, -1);
  }
  const isCurrentPartialMonth = input.firstDate.slice(0, 7) === input.currentDate.slice(0, 7)
    && input.lastDate === input.currentDate;
  if (isCurrentPartialMonth) {
    const previousMonth = shiftSurveyMonth(input.firstDate, -1);
    const elapsedDay = Number(input.lastDate.slice(8, 10));
    const sameDay = `${previousMonth.slice(0, 7)}-${String(elapsedDay).padStart(2, '0')}`;
    return sameDay <= monthEnd(previousMonth) ? sameDay : monthEnd(previousMonth);
  }
  return addCalendarDays(input.firstDate, -1);
}

function instantAtLocalClock(reference: Date, localDate: string, timeZone: string): Date {
  const clock = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  }).formatToParts(reference);
  const values = new Map(clock.map(part => [part.type, Number(part.value)]));
  const [year, month, day] = localDate.split('-').map(Number);
  return new Date(zonedWallTimeToInstant({
    year: year!,
    month: month!,
    day: day!,
    hour: values.get('hour') ?? 0,
    minute: values.get('minute') ?? 0,
    second: values.get('second') ?? 0
  }, timeZone));
}

function trendPeriodLabel(
  scope: SurveyReviewScope,
  firstDate: string,
  currentDate: string,
  partial: boolean
): string {
  if (scope === 'day') {
    if (firstDate === currentDate) return partial ? 'Today so far' : 'Today';
    const [year, month, day] = firstDate.split('-').map(Number);
    return new Intl.DateTimeFormat(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC'
    }).format(new Date(Date.UTC(year!, month! - 1, day!, 12)));
  }
  if (scope === 'week') {
    if (firstDate === mondayWeekStartForDate(currentDate)) {
      return partial ? 'This week so far' : 'This week';
    }
    const [year, month, day] = firstDate.split('-').map(Number);
    const date = new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC'
    }).format(new Date(Date.UTC(year!, month! - 1, day!, 12)));
    return `Week of ${date}`;
  }
  if (firstDate.slice(0, 7) === currentDate.slice(0, 7)) {
    return partial ? 'This month so far' : 'This month';
  }
  const [year, month] = firstDate.slice(0, 7).split('-').map(Number);
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC'
  }).format(new Date(Date.UTC(year!, month! - 1, 1, 12)));
}

function trendAxisLabel(scope: SurveyReviewScope, firstDate: string, currentDate: string): string {
  const [year, month, day] = firstDate.split('-').map(Number);
  if (scope === 'day') {
    return new Intl.DateTimeFormat(undefined, {
      weekday: 'short',
      day: 'numeric',
      timeZone: 'UTC'
    }).format(new Date(Date.UTC(year!, month! - 1, day!, 12)));
  }
  if (scope === 'week') {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC'
    }).format(new Date(Date.UTC(year!, month! - 1, day!, 12)));
  }
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    year: firstDate.slice(0, 4) === currentDate.slice(0, 4) ? undefined : '2-digit',
    timeZone: 'UTC'
  }).format(new Date(Date.UTC(year!, month! - 1, 1, 12)));
}

export function selectSurveyReviewTrend(input: {
  rhythms: readonly RhythmPreview[];
  people: readonly PersonPreview[];
  archivedRhythmIds: ReadonlySet<string>;
  recordsAvailableRhythmIds: ReadonlySet<string>;
  scope: SurveyReviewScope;
  firstDate: string;
  currentDate: string;
  evaluationInstant: Date;
  localTimeZone: string;
  timeBlockSettings: TimeBlockSettings;
}): readonly SurveyReviewTrendPoint[] {
  const selectedFirstDate = input.scope === 'day'
    ? input.firstDate
    : input.scope === 'week'
      ? mondayWeekStartForDate(input.firstDate)
      : monthStart(input.firstDate);
  const selectedCalendarLastDate = input.scope === 'day'
    ? selectedFirstDate
    : input.scope === 'week'
      ? addCalendarDays(selectedFirstDate, 6)
      : monthEnd(selectedFirstDate);
  const selectedIsPartial = input.currentDate >= selectedFirstDate
    && input.currentDate <= selectedCalendarLastDate;
  const selectedElapsedDays = Math.max(0, Math.round(
    (Date.parse(`${input.currentDate}T00:00:00Z`) - Date.parse(`${selectedFirstDate}T00:00:00Z`))
      / (24 * 60 * 60 * 1000)
  ));
  const points: SurveyReviewTrendPoint[] = [];

  for (let offset = 11; offset >= 0; offset -= 1) {
    const firstDate = input.scope === 'day'
      ? addCalendarDays(selectedFirstDate, -offset)
      : input.scope === 'week'
        ? addCalendarDays(selectedFirstDate, -7 * offset)
        : shiftSurveyMonth(selectedFirstDate, -offset);
    const calendarLastDate = input.scope === 'day'
      ? firstDate
      : input.scope === 'week'
        ? addCalendarDays(firstDate, 6)
        : monthEnd(firstDate);
    const isCurrentPeriod = input.currentDate >= firstDate && input.currentDate <= calendarLastDate;
    const comparePartial = offset === 1 && selectedIsPartial;
    const partial = (isCurrentPeriod && input.currentDate <= calendarLastDate) || comparePartial;
    const lastDate = isCurrentPeriod
      ? input.currentDate
      : comparePartial
        ? (input.scope === 'day' ? firstDate : addCalendarDays(firstDate, selectedElapsedDays))
        : calendarLastDate;
    const selection = selectSurveyReviewOccurrences({
      rhythms: input.rhythms,
      people: input.people,
      archivedRhythmIds: input.archivedRhythmIds,
      recordsAvailableRhythmIds: input.recordsAvailableRhythmIds,
      firstDate,
      lastDate,
      evaluationInstant: comparePartial
        ? instantAtLocalClock(input.evaluationInstant, lastDate, input.localTimeZone)
        : input.evaluationInstant,
      localTimeZone: input.localTimeZone,
      timeBlockSettings: input.timeBlockSettings
    });
    const eligibleCount = selection.tended.length + selection.missed.length;

    points.push({
      firstDate,
      lastDate,
      label: trendPeriodLabel(input.scope, firstDate, input.currentDate, partial),
      axisLabel: trendAxisLabel(input.scope, firstDate, input.currentDate),
      partial,
      tendedCount: selection.tended.length,
      missedCount: selection.missed.length,
      eligibleCount,
      followThroughPercent: selection.historyWarnings.length === 0
        ? selection.followThroughPercent
        : null,
      historyWarningCount: selection.historyWarnings.length
    });
  }

  return points;
}

export function selectSurveyMonthRange(
  monthAnchorDate: string,
  currentDate: string
): SurveyMonthRange {
  const firstDate = monthStart(monthAnchorDate);
  const calendarMonthEnd = monthEnd(monthAnchorDate);
  const partial = firstDate.slice(0, 7) === currentDate.slice(0, 7);
  const lastDate = partial && currentDate < calendarMonthEnd ? currentDate : calendarMonthEnd;
  const label = new Intl.DateTimeFormat(undefined, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC'
  }).format(new Date(`${firstDate}T12:00:00Z`));
  return { firstDate, lastDate, label, partial };
}

export function shiftSurveyMonth(monthAnchorDate: string, amount: number): string {
  const start = monthStart(monthAnchorDate);
  const [year, month] = start.split('-').map(Number);
  const date = new Date(Date.UTC(year!, month! - 1 + amount, 1, 12));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-01`;
}

export function selectSurveyScheduledOccurrenceCounts(
  rhythms: readonly RhythmPreview[],
  firstDate: string,
  lastDate: string
): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const rhythm of rhythms) {
    const trackingStartDate = [
      rhythm.scoring?.trackingStartDate,
      rhythm.createdLocalDate,
      ...(rhythm.completionHistory ?? []).map(record => record.effectiveDate)
    ].filter((date): date is string => date !== undefined).sort()[0] ?? firstDate;
    let count = 0;
    for (let date = firstDate; date <= lastDate; date = addCalendarDays(date, 1)) {
      if (date < trackingStartDate) continue;
      const schedule = rhythmScheduleForDate(rhythm, date);
      if (schedule && isScheduledDate(schedule, date)) count += 1;
    }
    counts.set(rhythm.id, count);
  }
  return counts;
}

function isShortFrequency(schedule: RhythmSchedule): boolean {
  return schedule.frequency === 'daily'
    || schedule.frequency === 'weekly'
    || schedule.frequency === 'custom' && (schedule.unit === 'days' || schedule.unit === 'weeks');
}

function hasBroadSchedulePeriod(
  rhythm: RhythmPreview,
  firstDate: string,
  lastDate: string
): boolean {
  for (let date = firstDate; date <= lastDate; date = addCalendarDays(date, 1)) {
    const schedule = rhythmScheduleForDate(rhythm, date);
    if (!schedule) continue;
    const broad = schedule.frequency === 'monthly'
      || schedule.frequency === 'quarterly'
      || schedule.frequency === 'yearly'
      || schedule.frequency === 'custom' && (schedule.unit === 'months' || schedule.unit === 'years');
    if (!broad) continue;
    const period = rhythmOccurrencePeriod(schedule, date);
    if (period.startDate <= lastDate && period.endDate >= firstDate) return true;
  }
  return false;
}

function healthScore(score: RhythmScoreResult | undefined): number | null {
  return score?.kind === 'rhythm-score' ? score.healthScore : null;
}

function evaluationContextForPeriod(
  rhythm: RhythmPreview,
  periodEndDate: string,
  evaluationInstant: Date,
  localTimeZone: string
): { rhythm: RhythmPreview; evaluationInstant: Date } {
  const timeZone = rhythm.scoring?.timeZone ?? rhythm.createdTimeZone ?? localTimeZone;
  if (!isValidTimeZone(timeZone)
    || periodEndDate >= localDateInTimeZone(evaluationInstant, timeZone)) {
    return { rhythm, evaluationInstant };
  }

  const schedule = rhythmScheduleForDate(rhythm, periodEndDate);
  const history = rhythm.scoring?.scheduleHistory
    .filter(segment => segment.startDate <= periodEndDate);
  const [year, month, day] = periodEndDate.split('-').map(Number);
  const periodEndInstant = new Date(zonedWallTimeToInstant({
    year: year!,
    month: month!,
    day: day!,
    hour: 23,
    minute: 59,
    second: 59
  }, timeZone));
  const historicalRhythm = {
    ...rhythm,
    cadence: schedule?.frequency,
    ...(schedule ? { schedule } : {})
  };
  if (!schedule) delete historicalRhythm.schedule;
  return {
    rhythm: {
      ...historicalRhythm,
      ...(rhythm.scoring && history
        ? { scoring: { ...rhythm.scoring, scheduleHistory: history } }
        : {})
    },
    evaluationInstant: periodEndInstant
  };
}

export function selectSurveyPeriodRhythms(input: {
  rhythms: readonly RhythmPreview[];
  archivedRhythmIds: ReadonlySet<string>;
  recordsAvailableRhythmIds: ReadonlySet<string>;
  scope: SurveyReviewScope;
  firstDate: string;
  lastDate: string;
  evaluationInstant: Date;
  localTimeZone: string;
  timeBlockSettings: TimeBlockSettings;
  scores: ReadonlyMap<string, RhythmScoreResult>;
  previousScores: ReadonlyMap<string, RhythmScoreResult>;
  reviewSelection?: SurveyReviewOccurrenceSelection;
  scheduledOccurrenceCounts?: ReadonlyMap<string, number>;
}): readonly SurveyPeriodRhythm[] {
  const reviewOccurrences = new Map<string, SurveyReviewOccurrenceSelection['tended'][number][]>();
  if (input.reviewSelection) {
    for (const occurrence of [
      ...input.reviewSelection.tended,
      ...input.reviewSelection.missed,
      ...input.reviewSelection.open
    ]) {
      const current = reviewOccurrences.get(occurrence.rhythmId) ?? [];
      current.push(occurrence);
      reviewOccurrences.set(occurrence.rhythmId, current);
    }
  }

  const items: SurveyPeriodRhythm[] = [];
  for (const rhythm of input.rhythms) {
    if (input.archivedRhythmIds.has(rhythm.id)) continue;
    const evaluationContext = evaluationContextForPeriod(
      rhythm,
      input.lastDate,
      input.evaluationInstant,
      input.localTimeZone
    );
    const selection = selectRhythmOccurrencesInRange({
      ...createRhythmScoreInput({
        rhythm: evaluationContext.rhythm,
        records: (evaluationContext.rhythm.completionHistory ?? []).map(record => ({
          ...record,
          rhythmId: evaluationContext.rhythm.id
        })),
        recordsAvailable: evaluationContext.rhythm.completionHistory !== undefined
          || input.recordsAvailableRhythmIds.has(rhythm.id),
        evaluationInstant: evaluationContext.evaluationInstant,
        localTimeZone: input.localTimeZone,
        timeBlockSettings: input.timeBlockSettings
      }),
      firstDate: input.firstDate,
      lastDate: input.lastDate
    });

    if (selection.kind === 'unavailable') {
      const broadSchedule = input.scope === 'month'
        && hasBroadSchedulePeriod(rhythm, input.firstDate, input.lastDate);
      const scheduledOccurrenceCount = input.scheduledOccurrenceCounts?.get(rhythm.id) ?? 0;
      if (broadSchedule || scheduledOccurrenceCount > 0) {
        items.push({
          rhythm,
          firstDate: input.firstDate,
          lastDate: input.lastDate,
          occurrenceDates: [],
          scheduledOccurrenceCount,
          tendedCount: 0,
          eligibleCount: 0,
          missedCount: 0,
          openCount: 0,
          score: null,
          previousScore: null,
          delta: null,
          unavailableReason: selection.reason
        });
      }
      continue;
    }

    const occurrences = input.scope === 'week'
      ? selection.occurrences.filter(occurrence => isShortFrequency(occurrence.schedule))
      : selection.occurrences;
    const broadSchedule = input.scope === 'month'
      && hasBroadSchedulePeriod(rhythm, input.firstDate, input.lastDate);
    const scheduledOccurrenceCount = input.scheduledOccurrenceCounts?.get(rhythm.id) ?? occurrences.length;
    if (occurrences.length === 0 && !broadSchedule && scheduledOccurrenceCount === 0) continue;

    const rhythmReviewOccurrences = reviewOccurrences.get(rhythm.id) ?? [];
    const matchedReviewOccurrences = rhythmReviewOccurrences.filter(occurrence =>
      occurrences.some(item => item.date === occurrence.date)
    );
    const tendedCount = input.reviewSelection
      ? matchedReviewOccurrences.filter(occurrence => occurrence.status === 'tended').length
      : occurrences.filter(occurrence => occurrence.status === 'completed').length;
    const missedCount = matchedReviewOccurrences.filter(occurrence => occurrence.status === 'missed').length;
    const openCount = matchedReviewOccurrences.filter(occurrence => occurrence.status === 'open').length;
    const eligibleCount = input.reviewSelection
      ? tendedCount + missedCount
      : occurrences.length;
    const periodStarted = input.firstDate <= localDateInTimeZone(
      evaluationContext.evaluationInstant,
      evaluationContext.rhythm.scoring?.timeZone
        ?? evaluationContext.rhythm.createdTimeZone
        ?? input.localTimeZone
    );
    const score = occurrences.length > 0 && periodStarted
      ? healthScore(input.scores.get(rhythm.id))
      : null;
    const previousScore = occurrences.length > 0 && periodStarted
      ? healthScore(input.previousScores.get(rhythm.id))
      : null;
    items.push({
      rhythm,
      firstDate: input.firstDate,
      lastDate: input.lastDate,
      occurrenceDates: occurrences.map(occurrence => occurrence.date),
      scheduledOccurrenceCount,
      tendedCount,
      eligibleCount,
      missedCount,
      openCount,
      score,
      previousScore,
      delta: score !== null && previousScore !== null ? score - previousScore : null
    });
  }

  return items.sort((left, right) =>
    left.rhythm.title.localeCompare(right.rhythm.title) || left.rhythm.id.localeCompare(right.rhythm.id)
  );
}
