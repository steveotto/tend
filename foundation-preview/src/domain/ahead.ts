import type { PersonPreview, RhythmPreview } from './preview-data.ts';
import type { RhythmPlanningLeadTime } from './rhythm-editor.ts';
import { isValidDate } from './money-goals.ts';
import {
  addCalendarDays,
  dateParts,
  daysInMonth,
  isScheduledDate,
  localDateInTimeZone,
  rhythmOccurrencePeriod,
  rhythmSchedulesEqual
} from './rhythm-occurrences.ts';
import {
  effectiveRhythmSchedule,
  isValidTimeZone,
  rhythmScheduleForDate,
  validateRhythmScoringMetadata
} from './rhythm-schedule.ts';
import type { TimeBlockSettings } from './time-blocks.ts';

export type AheadRangeId = 'four-weeks' | 'three-months' | 'one-year';
export type AheadGroupId = 'ready' | 'later';

export type AheadOccurrence = {
  date: string;
  periodLabel: string;
  planningStartDate: string | null;
  isReady: boolean;
};

export type AheadRhythmPlan = {
  rhythm: RhythmPreview;
  people: readonly PersonPreview[];
  unresolvedPersonCount: number;
  occurrences: readonly AheadOccurrence[];
  group: AheadGroupId;
  unavailableReason?: string;
};

export type AheadHistoryWarning = {
  rhythmId: string;
  rhythmTitle: string;
  reason: string;
};

export type AheadSelection = {
  firstDate: string;
  lastDate: string;
  readyToPlan: readonly AheadRhythmPlan[];
  comingLater: readonly AheadRhythmPlan[];
  historyWarnings: readonly AheadHistoryWarning[];
};

function addCalendarMonths(value: string, amount: number): string {
  if (!isValidDate(value) || !Number.isInteger(amount)) {
    throw new RangeError('A valid date and whole-month offset are required.');
  }
  const { year, month, day } = dateParts(value);
  const monthIndex = year * 12 + month - 1 + amount;
  const targetYear = Math.floor(monthIndex / 12);
  const targetMonth = (monthIndex % 12 + 12) % 12 + 1;
  const targetDay = Math.min(day, daysInMonth(targetYear, targetMonth));
  return `${String(targetYear).padStart(4, '0')}-${String(targetMonth).padStart(2, '0')}-${String(targetDay).padStart(2, '0')}`;
}

export function aheadRangeEndDate(firstDate: string, range: AheadRangeId): string {
  if (!isValidDate(firstDate)) throw new RangeError('A valid local date is required.');
  if (range === 'four-weeks') return addCalendarDays(firstDate, 27);
  const endExclusive = addCalendarMonths(firstDate, range === 'three-months' ? 3 : 12);
  return addCalendarDays(endExclusive, -1);
}

export function planningStartDate(
  occurrenceDate: string,
  leadTime: RhythmPlanningLeadTime | null | undefined
): string | null {
  if (!leadTime) return null;
  if (leadTime === 'same-day') return occurrenceDate;
  if (leadTime === '3-days') return addCalendarDays(occurrenceDate, -3);
  if (leadTime === '1-week') return addCalendarDays(occurrenceDate, -7);
  if (leadTime === '1-month') return addCalendarMonths(occurrenceDate, -1);
  return addCalendarDays(occurrenceDate, -leadTime.days);
}

export function aheadPeriodLabel(schedule: NonNullable<ReturnType<typeof effectiveRhythmSchedule>>,
  occurrenceDate: string, today: string): string {
  if (schedule.frequency === 'monthly' || schedule.frequency === 'custom' && schedule.unit === 'months') {
    return new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' })
      .format(new Date(`${occurrenceDate}T00:00:00Z`));
  }
  if (schedule.frequency === 'quarterly') {
    const occurrence = dateParts(occurrenceDate);
    const current = dateParts(today);
    const quarter = Math.floor((occurrence.month - 1) / 3);
    const currentQuarter = Math.floor((current.month - 1) / 3);
    if (occurrence.year === current.year && quarter === currentQuarter) return 'This quarter';
    const next = addCalendarMonths(today, 3);
    const nextParts = dateParts(next);
    if (occurrence.year === nextParts.year && quarter === Math.floor((nextParts.month - 1) / 3)) {
      return 'Next quarter';
    }
    return `Q${quarter + 1} ${occurrence.year}`;
  }
  if (schedule.frequency === 'yearly' || schedule.frequency === 'custom' && schedule.unit === 'years') {
    const year = dateParts(occurrenceDate).year;
    const thisYear = dateParts(today).year;
    if (year === thisYear) return 'This year';
    if (year === thisYear + 1) return 'Next year';
    return String(year);
  }
  if (schedule.frequency === 'weekly' && schedule.weekdays.length === 1) {
    const period = rhythmOccurrencePeriod(schedule, occurrenceDate);
    return `Week of ${formatDate(period.startDate)}`;
  }
  return formatDate(occurrenceDate);
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('en', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC'
  }).format(new Date(`${value}T00:00:00Z`));
}

export function selectAhead(input: {
  rhythms: readonly RhythmPreview[];
  people: readonly PersonPreview[];
  archivedRhythmIds?: ReadonlySet<string>;
  firstDate: string;
  range: AheadRangeId;
  evaluationInstant: Date;
  localTimeZone: string;
  timeBlockSettings: TimeBlockSettings;
}): AheadSelection {
  if (!isValidDate(input.firstDate) || !Number.isFinite(input.evaluationInstant.getTime())) {
    throw new RangeError('Ahead requires a valid local date and evaluation instant.');
  }
  const displayLastDate = aheadRangeEndDate(input.firstDate, input.range);
  const archived = input.archivedRhythmIds ?? new Set<string>();
  const peopleById = new Map(input.people.map(person => [person.id, person]));
  const readyToPlan: AheadRhythmPlan[] = [];
  const comingLater: AheadRhythmPlan[] = [];
  const historyWarnings: AheadHistoryWarning[] = [];

  for (const rhythm of input.rhythms) {
    if (archived.has(rhythm.id)) continue;
    const timeZone = rhythm.scoring?.timeZone ?? rhythm.createdTimeZone ?? input.localTimeZone;
    const scoring = rhythm.scoring;
    const schedule = effectiveRhythmSchedule(rhythm.schedule, rhythm.cadence);
    const addUnavailablePlan = (reason: string) => {
      historyWarnings.push({ rhythmId: rhythm.id, rhythmTitle: rhythm.title, reason });
      comingLater.push({
        rhythm,
        people: (rhythm.personIds ?? []).map(id => peopleById.get(id))
          .filter((person): person is PersonPreview => person !== undefined),
        unresolvedPersonCount: (rhythm.personIds ?? []).filter(id => !peopleById.has(id)).length,
        occurrences: [],
        group: 'later',
        unavailableReason: reason
      });
    };
    if (!scoring) {
      addUnavailablePlan('Schedule history is unavailable.');
      continue;
    }
    if (!isValidTimeZone(timeZone) || !validateRhythmScoringMetadata(scoring)) {
      addUnavailablePlan('Saved schedule history is invalid.');
      continue;
    }
    if (!schedule) {
      addUnavailablePlan('Schedule history is unavailable.');
      continue;
    }

    const today = localDateInTimeZone(input.evaluationInstant, timeZone);
    const rhythmLastDate = aheadRangeEndDate(today, input.range);
    const latestSegment = scoring.scheduleHistory.at(-1);
    const activeSegment = scoring.scheduleHistory
      .filter(segment => segment.startDate <= today)
      .at(-1);
    const currentSchedule = schedule;
    const historyMismatch = !latestSegment || latestSegment.kind !== 'scheduled'
      || activeSegment?.kind === 'scheduled' && currentSchedule !== undefined
        && !rhythmSchedulesEqual(activeSegment.schedule, currentSchedule);
    if (historyMismatch) {
      const reason = 'Saved schedule history does not match the current schedule.';
      historyWarnings.push({ rhythmId: rhythm.id, rhythmTitle: rhythm.title, reason });
      const personIds = rhythm.personIds ?? [];
      const associatedPeople = personIds
        .map(id => peopleById.get(id))
        .filter((person): person is PersonPreview => person !== undefined);
      comingLater.push({
        rhythm,
        people: associatedPeople,
        unresolvedPersonCount: personIds.length - associatedPeople.length,
        occurrences: [],
        group: 'later',
        unavailableReason: reason
      });
      continue;
    }
    const personIds = rhythm.personIds ?? [];
    const associatedPeople = personIds
      .map(id => peopleById.get(id))
      .filter((person): person is PersonPreview => person !== undefined);
    const firstOccurrenceDate = scoring.trackingStartDate > today
      ? scoring.trackingStartDate
      : today;
    const occurrences: AheadOccurrence[] = [];
    for (let date = firstOccurrenceDate; date <= rhythmLastDate; date = addCalendarDays(date, 1)) {
      const occurrenceSchedule = rhythmScheduleForDate(rhythm, date);
      if (!occurrenceSchedule) {
        const reason = 'The schedule history does not cover this time range.';
        addUnavailablePlan(reason);
        break;
      }
      if (!isScheduledDate(occurrenceSchedule, date)) continue;
      const start = planningStartDate(date, rhythm.planningLeadTime);
      occurrences.push({
        date,
        periodLabel: aheadPeriodLabel(occurrenceSchedule, date, today),
        planningStartDate: start,
        isReady: start !== null && start <= today
      });
    }
    if (comingLater.some(plan => plan.rhythm.id === rhythm.id && plan.unavailableReason)) continue;
    if (occurrences.length === 0) continue;

    const firstOccurrence = occurrences[0]!;
    const group: AheadGroupId = firstOccurrence.isReady ? 'ready' : 'later';
    const plan: AheadRhythmPlan = {
      rhythm,
      people: associatedPeople,
      unresolvedPersonCount: personIds.length - associatedPeople.length,
      occurrences,
      group
    };
    (group === 'ready' ? readyToPlan : comingLater).push(plan);
  }

  const sortByNextOccurrence = (left: AheadRhythmPlan, right: AheadRhythmPlan) =>
    (left.occurrences[0]?.date ?? displayLastDate).localeCompare(right.occurrences[0]?.date ?? displayLastDate)
      || left.rhythm.title.localeCompare(right.rhythm.title);
  readyToPlan.sort(sortByNextOccurrence);
  comingLater.sort(sortByNextOccurrence);
  historyWarnings.sort((left, right) => left.rhythmTitle.localeCompare(right.rhythmTitle));
  return {
    firstDate: input.firstDate,
    lastDate: displayLastDate,
    readyToPlan,
    comingLater,
    historyWarnings
  };
}
