import type { RhythmPreview } from './preview-data.ts';
import type { RhythmSchedule } from './rhythm-schedule.ts';
import { isValidTimeZone, rhythmScheduleForDate } from './rhythm-schedule.ts';
import { zonedWallTimeToInstant } from './calendar-events.ts';
import {
  addCalendarDays,
  rhythmOccurrencePeriod
} from './rhythm-occurrences.ts';
import { createRhythmScoreInput } from './foundation-scoring.ts';
import type { TimeBlockSettings } from './time-blocks.ts';
import type { RhythmScoreResult } from './rhythm-scoring.ts';
import { localDateInTimeZone, selectRhythmOccurrencesInRange } from './rhythm-scoring.ts';
import type { WeeklyReviewSelection } from './weekly-review.ts';

export type SurveyReviewScope = 'week' | 'month';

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
  tendedCount: number;
  eligibleCount: number;
  score: number | null;
  previousScore: number | null;
  delta: number | null;
  unavailableReason?: string;
};

export type SurveyWorthALook = {
  item: SurveyPeriodRhythm;
  missedCount: number;
  closedCount: number;
};

function monthStart(value: string): string {
  return `${value.slice(0, 7)}-01`;
}

function monthEnd(value: string): string {
  const [year, month] = value.slice(0, 7).split('-').map(Number);
  const nextMonth = month === 12 ? `${year! + 1}-01-01` : `${year}-${String(month! + 1).padStart(2, '0')}-01`;
  return addCalendarDays(nextMonth, -1);
}

export function selectSurveyMonthRange(
  weekEndDate: string,
  currentDate: string
): SurveyMonthRange {
  const firstDate = monthStart(weekEndDate);
  const calendarMonthEnd = monthEnd(weekEndDate);
  const partial = firstDate.slice(0, 7) === currentDate.slice(0, 7);
  const lastDate = partial && currentDate < calendarMonthEnd ? currentDate : calendarMonthEnd;
  const label = new Intl.DateTimeFormat(undefined, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC'
  }).format(new Date(`${firstDate}T12:00:00Z`));
  return { firstDate, lastDate, label, partial };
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
  weeklySelection?: WeeklyReviewSelection;
}): readonly SurveyPeriodRhythm[] {
  const weeklyOccurrences = new Map<string, WeeklyReviewSelection['tended'][number][]>();
  if (input.weeklySelection) {
    for (const occurrence of [
      ...input.weeklySelection.tended,
      ...input.weeklySelection.missed,
      ...input.weeklySelection.open
    ]) {
      const current = weeklyOccurrences.get(occurrence.rhythmId) ?? [];
      current.push(occurrence);
      weeklyOccurrences.set(occurrence.rhythmId, current);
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
      if (broadSchedule) {
        items.push({
          rhythm,
          firstDate: input.firstDate,
          lastDate: input.lastDate,
          occurrenceDates: [],
          tendedCount: 0,
          eligibleCount: 0,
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
    if (occurrences.length === 0 && !broadSchedule) continue;

    const reviewOccurrences = weeklyOccurrences.get(rhythm.id) ?? [];
    const eligibleCount = input.scope === 'week' && input.weeklySelection
      ? reviewOccurrences.filter(occurrence => occurrences.some(item => item.date === occurrence.date)).length
      : occurrences.length;
    const tendedCount = input.scope === 'week' && input.weeklySelection
      ? reviewOccurrences.filter(occurrence =>
          occurrence.status === 'tended' && occurrences.some(item => item.date === occurrence.date)
        ).length
      : occurrences.filter(occurrence => occurrence.status === 'completed').length;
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
      tendedCount,
      eligibleCount,
      score,
      previousScore,
      delta: score !== null && previousScore !== null ? score - previousScore : null
    });
  }

  return items.sort((left, right) =>
    left.rhythm.title.localeCompare(right.rhythm.title) || left.rhythm.id.localeCompare(right.rhythm.id)
  );
}

export function selectSurveyWorthALook(
  selection: WeeklyReviewSelection,
  periodRhythms: readonly SurveyPeriodRhythm[]
): readonly SurveyWorthALook[] {
  const closedByRhythm = new Map<string, { missedCount: number; closedCount: number }>();
  for (const occurrence of selection.tended) {
    const counts = closedByRhythm.get(occurrence.rhythmId) ?? { missedCount: 0, closedCount: 0 };
    counts.closedCount += 1;
    closedByRhythm.set(occurrence.rhythmId, counts);
  }
  for (const occurrence of selection.missed) {
    const counts = closedByRhythm.get(occurrence.rhythmId) ?? { missedCount: 0, closedCount: 0 };
    counts.missedCount += 1;
    counts.closedCount += 1;
    closedByRhythm.set(occurrence.rhythmId, counts);
  }

  return periodRhythms
    .map(item => {
      const counts = closedByRhythm.get(item.rhythm.id);
      return counts ? { item, ...counts } : null;
    })
    .filter((entry): entry is SurveyWorthALook =>
      entry !== null && entry.item.score !== null && entry.missedCount >= 2
    )
    .sort((left, right) =>
      right.missedCount - left.missedCount
      || left.item.rhythm.title.localeCompare(right.item.rhythm.title)
      || left.item.rhythm.id.localeCompare(right.item.rhythm.id)
    )
    .slice(0, 3);
}
