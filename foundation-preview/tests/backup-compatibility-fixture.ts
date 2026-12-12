import {
  createEmptyPreviewData,
  createPreviewEnvelope,
  PREVIEW_SCHEMA_VERSION
} from '../src/domain/preview-state.ts';
import { createRhythmSnoozePeriod, scoreSnapshotFromResult } from '../src/domain/rhythm-snooze.ts';
import type { RhythmScoreSelection } from '../src/domain/rhythm-scoring.ts';

export const SUPPORTED_AUTOMATIC_BACKUP_SCHEMAS = [65, 66, 67, 68] as const;
export type SupportedAutomaticBackupSchema = typeof SUPPORTED_AUTOMATIC_BACKUP_SCHEMAS[number];

const rhythmId = 'user-rhythm-00000000-0000-4000-8000-000000000012';
const sparkId = 'spark-backup-compatibility';
const currentDate = '2026-12-12';
const activeAt = '2026-12-12T12:00:00.000Z';

const score: RhythmScoreSelection = {
  kind: 'rhythm-score',
  asOfDate: currentDate,
  timeZone: 'UTC',
  trackingStartDate: '2026-12-01',
  consistency: {
    kind: 'scored',
    score: 80,
    exactPercent: 80,
    evidence: {
      frequency: 'daily',
      windowStartDate: '2026-12-01',
      windowEndDate: currentDate,
      eligibleDueCount: 10,
      completedCount: 8,
      notCompletedCount: 2,
      limitedHistoryDays: null,
      todayIncluded: true,
      occurrences: []
    }
  },
  onTrack: {
    kind: 'scored',
    score: 70,
    evidence: {
      lastQualifyingCompletionDate: '2026-12-11',
      missedOccurrenceCount: 3,
      pointsPerMissedOccurrence: 10,
      deduction: 30,
      occurrences: [],
      repeatedZeroScoreSpans: [],
      scheduleChanges: []
    }
  },
  healthScore: 77.5
};

const activeSnooze = createRhythmSnoozePeriod({
  id: 'snooze-active-backup-compatibility',
  period: { startDate: currentDate, endDateExclusive: '2026-12-14' },
  timeZone: 'UTC',
  now: new Date(activeAt),
  currentDate,
  currentTime: '12:00',
  scoreSnapshot: scoreSnapshotFromResult(score, activeAt)
});

const futureSnooze = createRhythmSnoozePeriod({
  id: 'snooze-future-backup-compatibility',
  period: { startDate: '2026-12-15', endDateExclusive: '2026-12-17' },
  timeZone: 'UTC',
  now: new Date(activeAt),
  currentDate,
  currentTime: '12:00'
});

export function createBackupCompatibilityEnvelope(version: SupportedAutomaticBackupSchema): Record<string, unknown> {
  if (!SUPPORTED_AUTOMATIC_BACKUP_SCHEMAS.includes(version)
    || version > PREVIEW_SCHEMA_VERSION) {
    throw new RangeError(`Unsupported automatic-backup fixture schema: ${version}`);
  }

  const data = createEmptyPreviewData();
  data.people = [{ id: 'person-backup-compatibility', displayName: 'Synthetic account fixture' }];
  data.personSparks = [{
    id: sparkId,
    ownerId: 'person-backup-compatibility',
    title: 'Choose a shared evening',
    sharedWith: [],
    archived: false,
    completed: false,
    completionHistory: []
  }];
  data.savedRhythms = [{
    id: rhythmId,
    title: 'Daily connection',
    cadence: 'Daily',
    timeLabel: 'Anytime',
    timeOfDay: 'anytime',
    personIds: ['person-backup-compatibility'],
    categoryIds: [],
    schedule: { frequency: 'daily' },
    snoozePeriods: [activeSnooze, futureSnooze]
  }];
  data.planningSettings = [{
    id: `planning-setting:rhythm:${rhythmId}`,
    sourceKind: 'rhythm',
    sourceId: rhythmId,
    leadTime: { kind: 'one-week' }
  }];
  data.planningPlans = [
    {
      id: `planning-plan:rhythm:${rhythmId}:2026-12-20`,
      sourceKind: 'rhythm',
      sourceId: rhythmId,
      occurrenceDate: '2026-12-20',
      firstStep: 'Choose a shared evening',
      revisitDate: '2026-12-15',
      linkedSparkId: sparkId
    },
    {
      id: `planning-plan:rhythm:${rhythmId}:2027-01-03`,
      sourceKind: 'rhythm',
      sourceId: rhythmId,
      occurrenceDate: '2027-01-03',
      firstStep: 'Set aside time together',
      revisitDate: '2026-12-28'
    }
  ];

  const envelope = JSON.parse(JSON.stringify(createPreviewEnvelope(data))) as {
    format: string;
    schemaVersion: number;
    data: Record<string, unknown> & { savedRhythms: Array<Record<string, unknown>> };
  };
  envelope.schemaVersion = version;
  if (version < 67) delete envelope.data.savedRhythms[0]?.snoozePeriods;
  if (version < 68) {
    delete envelope.data.planningSettings;
    delete envelope.data.planningPlans;
  }
  return envelope;
}

export function compatibilityFixtureRhythmId(): string {
  return rhythmId;
}

export function compatibilityFixtureSparkId(): string {
  return sparkId;
}

export function compatibilityFixtureActiveAt(): string {
  return activeAt;
}
