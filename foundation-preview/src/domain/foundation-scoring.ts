import { averageScores } from '../../../src/scoring/engine.ts';
import type { RhythmPreview } from './preview-data.ts';
import { foundationRhythmIds } from './foundation-rhythm-associations.ts';
import {
  localDateInTimeZone,
  localTimeInTimeZone,
  selectSharedEngineRhythmScore
} from './rhythm-scoring.ts';
import type {
  RhythmScoreResult,
  SelectRhythmScoreInput,
  ScoredConsistencyMetric,
  ScoredOnTrackMetric
} from './rhythm-scoring.ts';
import {
  effectiveRhythmSchedule,
  isValidTimeZone,
  rhythmScheduleForDate,
  rhythmTimeValueFromLabel
} from './rhythm-schedule.ts';
import type { RhythmTimeValue } from './rhythm-schedule.ts';
import {
  DEFAULT_TIME_BLOCK_SETTINGS,
  timeBlockIdFromRhythmValue
} from './time-blocks.ts';
import type { TimeBlockSettings } from './time-blocks.ts';
import { zonedWallTimeToInstant } from './calendar-events.ts';
import {
  activeRhythmSnooze,
  endInstantForSnooze,
  pausedOccurrenceRanges
} from './rhythm-snooze.ts';
import type { RhythmSnoozePeriod } from './rhythm-snooze.ts';

export type FoundationScoreSelection = {
  foundationId: string;
  linkedRhythmIds: readonly string[];
  activeLinkedRhythmIds: readonly string[];
  eligibleRhythmIds: readonly string[];
  archivedRhythmIds: readonly string[];
  unresolvedRhythmIds: readonly string[];
  excludedRhythms: readonly {
    rhythmId: string;
    score: RhythmScoreResult;
  }[];
  consistency: number | null;
  onTrack: number | null;
  health: number | null;
};

export function rhythmDueTimeForValue(
  rhythmTimeValue: RhythmTimeValue | undefined,
  timeBlockSettings: TimeBlockSettings
): string | undefined {
  if (rhythmTimeValue === 'anytime' || rhythmTimeValue === 'all-day') return '00:00';
  const timeBlockId = rhythmTimeValue
    ? timeBlockIdFromRhythmValue(rhythmTimeValue)
    : undefined;
  return timeBlockId
    ? timeBlockSettings.blocks.find(block => block.id === timeBlockId)?.start
    : undefined;
}

export function createRhythmScoreInput({
  rhythm,
  records,
  recordsAvailable,
  archived = false,
  evaluationInstant,
  localTimeZone,
  timeBlockSettings = DEFAULT_TIME_BLOCK_SETTINGS
}: {
  rhythm: RhythmPreview;
  records: SelectRhythmScoreInput['records'];
  recordsAvailable: boolean;
  archived?: boolean;
  evaluationInstant: Date;
  localTimeZone: string;
  timeBlockSettings?: TimeBlockSettings;
}): SelectRhythmScoreInput {
  const timeZone = rhythm.scoring?.timeZone
    ?? rhythm.createdTimeZone
    ?? localTimeZone;
  const dateTimeZone = isValidTimeZone(timeZone) ? timeZone : localTimeZone;
  const asOfDate = localDateInTimeZone(evaluationInstant, dateTimeZone);
  const schedule = effectiveRhythmSchedule(rhythm.schedule, rhythm.cadence);
  const activeTimeSegment = rhythm.scoring?.scheduleHistory
    .filter(segment => segment.startDate <= asOfDate)
    .at(-1);
  const rhythmTimeValue = activeTimeSegment?.kind === 'unknown'
    ? undefined
    : activeTimeSegment?.kind === 'scheduled' && activeTimeSegment.timeOfDay !== undefined
      ? activeTimeSegment.timeOfDay
      : rhythm.timeOfDay ?? rhythmTimeValueFromLabel(rhythm.timeLabel ?? '');
  const dueTime = rhythmDueTimeForValue(rhythmTimeValue, timeBlockSettings);
  const asOfTime = localTimeInTimeZone(evaluationInstant, dateTimeZone);

  return {
    rhythmId: rhythm.id,
    ...(rhythm.cadence ? { cadence: rhythm.cadence } : {}),
    ...(schedule ? { schedule } : {}),
    ...(rhythm.scoring ? { scoring: rhythm.scoring } : {}),
    ...(rhythm.createdLocalDate ? { createdLocalDate: rhythm.createdLocalDate } : {}),
    ...(rhythm.createdLocalTime ? { createdLocalTime: rhythm.createdLocalTime } : {}),
    ...(rhythm.createdDueTime ? { createdDueTime: rhythm.createdDueTime } : {}),
    ...(rhythm.createdTimeZone ? { createdTimeZone: rhythm.createdTimeZone } : {}),
    ...(rhythm.dailyBackfillAllowed === undefined ? {} : { dailyBackfillAllowed: rhythm.dailyBackfillAllowed }),
    records,
    recordsAvailable,
    archived,
    asOfDate,
    asOfTime,
    ...(dueTime !== undefined ? { dueTime } : {}),
    timeZone
  };
}

export function selectFoundationRhythmScores(
  rhythms: readonly RhythmPreview[],
  archivedRhythmIds: readonly string[],
  historyAvailableRhythmIds: ReadonlySet<string>,
  evaluationInstant: Date,
  localTimeZone: string,
  timeBlockSettings: TimeBlockSettings = DEFAULT_TIME_BLOCK_SETTINGS
): ReadonlyMap<string, RhythmScoreResult> {
  const archived = new Set(archivedRhythmIds);
  return new Map(rhythms.map(rhythm => {
    const records = (rhythm.completionHistory ?? []).map(record => ({
      ...record,
      rhythmId: rhythm.id
    }));
    const scoreInput = createRhythmScoreInput({
      rhythm,
      records,
      recordsAvailable: rhythm.completionHistory !== undefined || historyAvailableRhythmIds.has(rhythm.id),
      archived: archived.has(rhythm.id),
      evaluationInstant,
      localTimeZone,
      timeBlockSettings
    });
    const activeSnooze = activeRhythmSnooze(rhythm.snoozePeriods, evaluationInstant);
    if (activeSnooze) {
      if (activeSnooze.scoreSnapshot) {
        return [rhythm.id, activeSnooze.scoreSnapshot.score] as const;
      }
      return [
        rhythm.id,
        scoreRhythmAtSnoozeStart({
          rhythm,
          period: activeSnooze,
          records,
          recordsAvailable: scoreInput.recordsAvailable,
          archived: archived.has(rhythm.id),
          localTimeZone,
          timeBlockSettings
        })
      ] as const;
    }
    return [
      rhythm.id,
      selectSharedEngineRhythmScore({
        ...scoreInput,
        pausedOccurrenceRanges: pausedOccurrenceRanges(rhythm.snoozePeriods, scoreInput.asOfDate)
      })
    ] as const;
  }));
}

export function scoreRhythmAtSnoozeStart(input: {
  rhythm: RhythmPreview;
  period: RhythmSnoozePeriod;
  records?: SelectRhythmScoreInput['records'];
  recordsAvailable?: boolean;
  archived?: boolean;
  localTimeZone: string;
  timeBlockSettings?: TimeBlockSettings;
}): RhythmScoreResult {
  const capturedAt = new Date(input.period.startsAt);
  if (!Number.isFinite(capturedAt.getTime())) {
    throw new RangeError('The Snooze start instant is invalid.');
  }
  const captureDate = localDateInTimeZone(capturedAt, input.period.timeZone);
  const records = (input.records ?? (input.rhythm.completionHistory ?? []).map(record => ({
    ...record,
    rhythmId: input.rhythm.id
  }))).filter(record => {
    if (record.completedAt) {
      const completedAt = Date.parse(record.completedAt);
      return Number.isFinite(completedAt) && completedAt <= capturedAt.getTime();
    }
    return record.effectiveDate < captureDate;
  });
  const scoreInput = createRhythmScoreInput({
    rhythm: input.rhythm,
    records,
    recordsAvailable: input.recordsAvailable ?? input.rhythm.completionHistory !== undefined,
    ...(input.archived === undefined ? {} : { archived: input.archived }),
    evaluationInstant: capturedAt,
    localTimeZone: input.localTimeZone,
    ...(input.timeBlockSettings ? { timeBlockSettings: input.timeBlockSettings } : {})
  });
  const priorPeriods = input.rhythm.snoozePeriods?.filter(period => {
    if (period.id === input.period.id || Date.parse(period.startsAt) >= capturedAt.getTime()) return false;
    const endedAt = period.endedAt ? Date.parse(period.endedAt) : null;
    const endsAt = endInstantForSnooze(period);
    return endedAt !== null && endedAt <= capturedAt.getTime()
      || endsAt !== null && endsAt <= capturedAt.getTime();
  });
  return selectSharedEngineRhythmScore({
    ...scoreInput,
    pausedOccurrenceRanges: pausedOccurrenceRanges(priorPeriods, scoreInput.asOfDate)
  });
}

export function selectFoundationRhythmScoresAtLocalDate(
  rhythms: readonly RhythmPreview[],
  archivedRhythmIds: readonly string[],
  historyAvailableRhythmIds: ReadonlySet<string>,
  evaluationDate: string,
  localTimeZone: string,
  timeBlockSettings: TimeBlockSettings = DEFAULT_TIME_BLOCK_SETTINGS
): ReadonlyMap<string, RhythmScoreResult> {
  const [year, month, day] = evaluationDate.split('-').map(Number);
  if (!year || !month || !day) throw new RangeError('A valid local scoring date is required.');

  const scores = new Map<string, RhythmScoreResult>();
  for (const rhythm of rhythms) {
    const timeZone = rhythm.scoring?.timeZone ?? rhythm.createdTimeZone ?? localTimeZone;
    if (!isValidTimeZone(timeZone)) continue;
    const schedule = rhythmScheduleForDate(rhythm, evaluationDate);
    if (!schedule) continue;
    const historyThroughDate = rhythm.scoring?.scheduleHistory
      .filter(segment => segment.startDate <= evaluationDate);
    if (rhythm.scoring && historyThroughDate?.at(-1)?.kind !== 'scheduled') continue;
    const evaluationInstant = new Date(zonedWallTimeToInstant({
      year,
      month,
      day,
      hour: 23,
      minute: 59,
      second: 59
    }, timeZone));
    const historicalRhythm = {
      ...rhythm,
      schedule,
      ...(rhythm.scoring && historyThroughDate
        ? { scoring: { ...rhythm.scoring, scheduleHistory: historyThroughDate } }
        : {})
    };
    const selected = selectFoundationRhythmScores(
      [historicalRhythm],
      archivedRhythmIds,
      historyAvailableRhythmIds,
      evaluationInstant,
      localTimeZone,
      timeBlockSettings
    ).get(rhythm.id);
    if (selected) scores.set(rhythm.id, selected);
  }
  return scores;
}

function isScoredConsistency(
  metric: RhythmScoreResult['consistency']
): metric is ScoredConsistencyMetric {
  return metric.kind === 'scored';
}

function isScoredOnTrack(
  metric: RhythmScoreResult['onTrack']
): metric is ScoredOnTrackMetric {
  return metric.kind === 'scored';
}

export function selectFoundationScore(
  foundationId: string,
  rhythms: readonly RhythmPreview[],
  rhythmScores: ReadonlyMap<string, RhythmScoreResult>,
  archivedRhythmIds: readonly string[]
): FoundationScoreSelection {
  const archived = new Set(archivedRhythmIds);
  const seen = new Set<string>();
  const linkedRhythmIds: string[] = [];

  for (const rhythm of rhythms) {
    if (seen.has(rhythm.id) || !foundationRhythmIds(rhythm).includes(foundationId)) continue;
    seen.add(rhythm.id);
    linkedRhythmIds.push(rhythm.id);
  }

  const activeLinkedRhythmIds = linkedRhythmIds.filter(id => !archived.has(id));
  const archivedLinkedRhythmIds = linkedRhythmIds.filter(id => archived.has(id));
  const eligible: { rhythmId: string; consistency: number; onTrack: number }[] = [];
  const unresolvedRhythmIds: string[] = [];
  const excludedRhythms: { rhythmId: string; score: RhythmScoreResult }[] = [];

  for (const rhythmId of activeLinkedRhythmIds) {
    const score = rhythmScores.get(rhythmId);
    if (!score) {
      unresolvedRhythmIds.push(rhythmId);
      continue;
    }
    if (score.kind !== 'rhythm-score'
      || !isScoredConsistency(score.consistency)
      || !isScoredOnTrack(score.onTrack)) {
      excludedRhythms.push({ rhythmId, score });
      continue;
    }
    eligible.push({
      rhythmId,
      consistency: score.consistency.score,
      onTrack: score.onTrack.score
    });
  }

  const averages = averageScores(eligible);
  if (averages.health === null) {
    return {
      foundationId,
      linkedRhythmIds,
      activeLinkedRhythmIds,
      eligibleRhythmIds: [],
      archivedRhythmIds: archivedLinkedRhythmIds,
      unresolvedRhythmIds,
      excludedRhythms,
      consistency: null,
      onTrack: null,
      health: null
    };
  }

  return {
    foundationId,
    linkedRhythmIds,
    activeLinkedRhythmIds,
    eligibleRhythmIds: eligible.map(item => item.rhythmId),
    archivedRhythmIds: archivedLinkedRhythmIds,
    unresolvedRhythmIds,
    excludedRhythms,
    consistency: averages.consistency,
    onTrack: averages.onTrack,
    health: averages.health
  };
}

export function foundationScoreEvidence(score: FoundationScoreSelection): string {
  if (score.linkedRhythmIds.length === 0) return 'No linked Rhythms';
  if (score.activeLinkedRhythmIds.length === 0) return 'No active linked Rhythms';
  if (score.eligibleRhythmIds.length < score.activeLinkedRhythmIds.length) {
    return `${score.eligibleRhythmIds.length} of ${score.activeLinkedRhythmIds.length} linked Rhythms scored`;
  }
  return `${score.eligibleRhythmIds.length} linked Rhythm${score.eligibleRhythmIds.length === 1 ? '' : 's'} scored`;
}
