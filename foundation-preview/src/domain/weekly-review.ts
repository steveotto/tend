import { rhythmOpportunityGraceExpired, rhythmOpportunityStarted } from '../../../src/scoring/engine.ts';
import type { PersonPreview, RhythmPreview } from './preview-data.ts';
import { isValidDate } from './money-goals.ts';
import { createRhythmScoreInput, rhythmDueTimeForValue } from './foundation-scoring.ts';
import {
  addCalendarDays,
  isPeriodBasedRhythmSchedule,
  localDateInTimeZone,
  localTimeInTimeZone
} from './rhythm-occurrences.ts';
import { rhythmSeasonForDate } from './rhythm-seasons.ts';
import { rhythmTimeLabel } from './rhythm-schedule.ts';
import type { RhythmTimeValue } from './rhythm-schedule.ts';
import { rhythmTimeOptionsForBlocks } from './time-blocks.ts';
import { selectRhythmOccurrencesInRange } from './rhythm-scoring.ts';
import type { RhythmCompletionRecord } from './rhythm-completion.ts';
import type { TimeBlockSettings } from './time-blocks.ts';

export type WeeklyReviewStatus = 'tended' | 'missed' | 'open';

export type WeeklyReviewOccurrence = {
  rhythmId: string;
  rhythmTitle: string;
  date: string;
  completionDate: string | null;
  status: WeeklyReviewStatus;
  recordIds: readonly string[];
  completionTimeLabel?: string;
  timeOfDay?: RhythmTimeValue;
  timeLabel?: string;
  personNames: readonly string[];
  unresolvedPersonCount: number;
};

export type WeeklyReviewHistoryWarning = {
  rhythmId: string;
  rhythmTitle: string;
  reason: string;
};

export type SurveyReviewOccurrenceSelection = {
  firstDate: string;
  lastDate: string;
  tended: readonly WeeklyReviewOccurrence[];
  missed: readonly WeeklyReviewOccurrence[];
  open: readonly WeeklyReviewOccurrence[];
  historyWarnings: readonly WeeklyReviewHistoryWarning[];
  followThroughPercent: number | null;
};

export type WeeklyReviewSelection = SurveyReviewOccurrenceSelection & {
  weekStartDate: string;
  weekEndDate: string;
};

export function mondayWeekStartForDate(date: string): string {
  if (!isValidDate(date)) throw new RangeError('A valid local date is required.');
  const weekday = new Date(`${date}T00:00:00.000Z`).getUTCDay();
  return addCalendarDays(date, -((weekday + 6) % 7));
}

function completionTimeLabel(value: string | undefined): string | undefined {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value ?? '');
  if (!match) return undefined;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC'
  }).format(new Date(Date.UTC(2020, 0, 1, hour, minute)));
}

export function selectSurveyReviewOccurrences(input: {
  rhythms: readonly RhythmPreview[];
  people: readonly PersonPreview[];
  archivedRhythmIds?: ReadonlySet<string>;
  recordsAvailableRhythmIds: ReadonlySet<string>;
  firstDate: string;
  lastDate: string;
  evaluationInstant: Date;
  localTimeZone: string;
  timeBlockSettings: TimeBlockSettings;
}): SurveyReviewOccurrenceSelection {
  if (!isValidDate(input.firstDate) || !isValidDate(input.lastDate)
    || input.firstDate > input.lastDate) {
    throw new RangeError('The selected review period must contain valid ascending local dates.');
  }
  if (!Number.isFinite(input.evaluationInstant.getTime())) {
    throw new RangeError('The review evaluation instant is invalid.');
  }

  const archived = input.archivedRhythmIds ?? new Set<string>();
  const peopleById = new Map(input.people.map(person => [person.id, person.displayName]));
  const tended: WeeklyReviewOccurrence[] = [];
  const missed: WeeklyReviewOccurrence[] = [];
  const open: WeeklyReviewOccurrence[] = [];
  const historyWarnings: WeeklyReviewHistoryWarning[] = [];

  for (const rhythm of input.rhythms) {
    if (archived.has(rhythm.id)) continue;
    const recordsAvailable = input.recordsAvailableRhythmIds.has(rhythm.id)
      || rhythm.completionHistory !== undefined;
    const records: RhythmCompletionRecord[] = (rhythm.completionHistory ?? []).map(record => ({
      id: record.id,
      rhythmId: rhythm.id,
      effectiveDate: record.effectiveDate,
      ...(record.localTime === undefined ? {} : { localTime: record.localTime }),
      ...(record.timeZone === undefined ? {} : { timeZone: record.timeZone }),
      ...(record.completedAt === undefined ? {} : { completedAt: record.completedAt }),
      ...(record.recordedAt === undefined ? {} : { recordedAt: record.recordedAt }),
      ...(record.memory === undefined ? {} : { memory: record.memory })
    }));
    const scoreInput = createRhythmScoreInput({
      rhythm,
      records,
      recordsAvailable,
      evaluationInstant: input.evaluationInstant,
      localTimeZone: input.localTimeZone,
      timeBlockSettings: input.timeBlockSettings
    });
    const selection = selectRhythmOccurrencesInRange({
      ...scoreInput,
      firstDate: input.firstDate,
      lastDate: input.lastDate
    });
    if (selection.kind === 'unavailable') {
      historyWarnings.push({
        rhythmId: rhythm.id,
        rhythmTitle: rhythm.title,
        reason: selection.reason
      });
      continue;
    }

    for (const occurrence of selection.occurrences) {
      const currentLocalDate = localDateInTimeZone(input.evaluationInstant, scoreInput.timeZone);
      const currentSegment = rhythm.scoring
        ? rhythmSeasonForDate(rhythm.scoring.scheduleHistory, currentLocalDate)
        : undefined;
      const occurrenceSegment = rhythm.scoring
        ? rhythmSeasonForDate(rhythm.scoring.scheduleHistory, occurrence.date)
        : undefined;
      const timeOfDay = occurrence.timeOfDay
        ?? (currentSegment?.kind === 'scheduled'
          && occurrenceSegment?.id === currentSegment.id
          ? rhythm.timeOfDay ?? undefined
          : undefined);
      const dueTime = rhythmDueTimeForValue(timeOfDay, input.timeBlockSettings);
      let status: WeeklyReviewStatus;

      if (occurrence.status === 'completed') {
        status = 'tended';
      } else {
        const asOfDate = localDateInTimeZone(input.evaluationInstant, scoreInput.timeZone);
        const asOfTime = localTimeInTimeZone(input.evaluationInstant, scoreInput.timeZone);
        const started = rhythmOpportunityStarted({
          opportunityStartDate: occurrence.periodStartDate,
          asOfDate,
          asOfTime,
          ...(dueTime === undefined ? {} : { dueTime })
        });
        if (started === null) {
          historyWarnings.push({
            rhythmId: rhythm.id,
            rhythmTitle: rhythm.title,
            reason: `The due time for ${occurrence.date} is unavailable.`
          });
          continue;
        }
        if (!started) continue;

        const deadlineNeedsDueTime = !isPeriodBasedRhythmSchedule(occurrence.schedule)
          && occurrence.eligibleEndDate === addCalendarDays(asOfDate, -1)
          && dueTime === undefined;
        if (deadlineNeedsDueTime) {
          historyWarnings.push({
            rhythmId: rhythm.id,
            rhythmTitle: rhythm.title,
            reason: `The deadline time for ${occurrence.date} is unavailable.`
          });
          continue;
        }
        status = rhythmOpportunityGraceExpired({
          schedule: occurrence.schedule,
          opportunityEndDate: occurrence.eligibleEndDate,
          asOfDate,
          asOfTime,
          ...(dueTime === undefined ? {} : { dueTime })
        }) ? 'missed' : 'open';
      }

      const personIds = rhythm.personIds ?? [];
      const personNames = personIds
        .map(personId => peopleById.get(personId))
        .filter((name): name is string => name !== undefined);
      const completionTime = occurrence.recordIds
        .map(recordId => records.find(record => record.id === recordId)?.localTime)
        .find((value): value is string => value !== undefined);
      const completedAtTimeLabel = completionTimeLabel(completionTime);
      const entry: WeeklyReviewOccurrence = {
        rhythmId: rhythm.id,
        rhythmTitle: rhythm.title,
        date: occurrence.date,
        completionDate: occurrence.completionDate,
        status,
        recordIds: occurrence.recordIds,
        ...(completedAtTimeLabel ? { completionTimeLabel: completedAtTimeLabel } : {}),
        ...(timeOfDay === undefined ? {} : { timeOfDay }),
        ...(timeOfDay === undefined
          ? {}
          : { timeLabel: rhythmTimeLabel(timeOfDay, rhythmTimeOptionsForBlocks(input.timeBlockSettings)) }),
        personNames,
        unresolvedPersonCount: personIds.length - personNames.length
      };
      if (status === 'tended') tended.push(entry);
      else if (status === 'missed') missed.push(entry);
      else open.push(entry);
    }
  }

  const sortByDateAndTitle = (left: WeeklyReviewOccurrence, right: WeeklyReviewOccurrence) =>
    left.date.localeCompare(right.date) || left.rhythmTitle.localeCompare(right.rhythmTitle);
  tended.sort(sortByDateAndTitle);
  missed.sort(sortByDateAndTitle);
  open.sort(sortByDateAndTitle);
  const eligibleCount = tended.length + missed.length;
  return {
    firstDate: input.firstDate,
    lastDate: input.lastDate,
    tended,
    missed,
    open,
    historyWarnings,
    followThroughPercent: eligibleCount === 0 ? null : tended.length / eligibleCount * 100
  };
}

export function selectWeeklyReview(input: {
  rhythms: readonly RhythmPreview[];
  people: readonly PersonPreview[];
  archivedRhythmIds?: ReadonlySet<string>;
  recordsAvailableRhythmIds: ReadonlySet<string>;
  weekStartDate: string;
  evaluationInstant: Date;
  localTimeZone: string;
  timeBlockSettings: TimeBlockSettings;
}): WeeklyReviewSelection {
  if (!isValidDate(input.weekStartDate)
    || new Date(`${input.weekStartDate}T00:00:00.000Z`).getUTCDay() !== 1) {
    throw new RangeError('The selected review week must start on Monday.');
  }
  const weekEndDate = addCalendarDays(input.weekStartDate, 6);
  const selection = selectSurveyReviewOccurrences({
    ...input,
    firstDate: input.weekStartDate,
    lastDate: weekEndDate
  });
  return {
    ...selection,
    weekStartDate: input.weekStartDate,
    weekEndDate
  };
}
