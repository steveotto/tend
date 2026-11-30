import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RhythmDetailsDialog } from '../src/components/RhythmDetailsDialog.tsx';
import { createRhythmScoreInput, selectFoundationRhythmScores } from '../src/domain/foundation-scoring.ts';
import { marriageRhythms } from '../src/domain/preview-data.ts';
import type { RhythmPreview } from '../src/domain/preview-data.ts';
import { formatScore } from '../src/domain/score-display.ts';
import { rhythmHealthScore, selectRhythmScore } from '../src/domain/rhythm-scoring.ts';
import type { RhythmSchedule } from '../src/domain/rhythm-schedule.ts';
import { createRhythmSeason } from '../src/domain/rhythm-seasons.ts';
import { DEFAULT_TIME_BLOCK_SETTINGS } from '../src/domain/time-blocks.ts';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const evaluationInstant = new Date('2026-10-27T20:00:00.000Z');
const dailyRecords = [
  { id: 'completion-1', effectiveDate: '2026-10-01' },
  { id: 'completion-2', effectiveDate: '2026-10-05' },
  { id: 'completion-3', effectiveDate: '2026-10-12' }
];
const dailySchedule: RhythmSchedule = { frequency: 'daily' };
const weeklySchedule: RhythmSchedule = { frequency: 'weekly', weekdays: [1, 3, 5] };

type Scenario = {
  name: string;
  schedule: RhythmSchedule;
  trackingStartDate?: string;
  completionHistory?: RhythmPreview['completionHistory'];
  scoring?: RhythmPreview['scoring'];
};

const scenarios: readonly Scenario[] = [
  { name: 'Daily', schedule: dailySchedule, completionHistory: dailyRecords },
  {
    name: 'Weekly',
    schedule: weeklySchedule,
    completionHistory: dailyRecords
  },
  {
    name: 'Monthly',
    schedule: { frequency: 'monthly', pattern: { kind: 'dayOfMonth', day: 1 } },
    completionHistory: dailyRecords
  },
  {
    name: 'Quarterly',
    schedule: {
      frequency: 'quarterly',
      monthInQuarter: 1,
      pattern: { kind: 'dayOfMonth', day: 1 }
    },
    completionHistory: dailyRecords
  },
  {
    name: 'Yearly',
    schedule: {
      frequency: 'yearly',
      month: 9,
      pattern: { kind: 'dayOfMonth', day: 28 }
    },
    completionHistory: dailyRecords
  },
  {
    name: 'Custom days',
    schedule: { frequency: 'custom', unit: 'days', interval: 3, startDate: '2026-09-28' },
    completionHistory: dailyRecords
  },
  {
    name: 'Custom every two weeks',
    schedule: {
      frequency: 'custom',
      unit: 'weeks',
      interval: 2,
      weekdays: [1],
      startDate: '2026-09-28'
    },
    completionHistory: dailyRecords
  },
  {
    name: 'Custom months',
    schedule: {
      frequency: 'custom',
      unit: 'months',
      interval: 2,
      pattern: { kind: 'dayOfMonth', day: 1 },
      startDate: '2026-09-01'
    },
    completionHistory: dailyRecords
  },
  {
    name: 'Custom years',
    schedule: {
      frequency: 'custom',
      unit: 'years',
      interval: 1,
      month: 9,
      pattern: { kind: 'dayOfMonth', day: 28 },
      startDate: '2026-09-28'
    },
    completionHistory: dailyRecords
  },
  {
    name: 'Schedule change',
    schedule: dailySchedule,
    completionHistory: dailyRecords,
    scoring: {
      trackingStartDate: '2026-09-28',
      timeZone: 'UTC',
      scheduleHistory: [
        createRhythmSeason('score-parity', '2026-09-28', { frequency: 'weekly', weekdays: [1] }),
        createRhythmSeason('score-parity', '2026-10-12', dailySchedule)
      ]
    }
  },
  {
    name: 'Limited history',
    schedule: dailySchedule,
    trackingStartDate: '2026-10-20',
    completionHistory: [
      { id: 'recent-1', effectiveDate: '2026-10-21' },
      { id: 'recent-2', effectiveDate: '2026-10-26' }
    ],
    scoring: {
      trackingStartDate: '2026-10-20',
      timeZone: 'UTC',
      scheduleHistory: [createRhythmSeason('score-parity', '2026-10-20', dailySchedule)]
    }
  },
  {
    name: 'Zero score',
    schedule: dailySchedule,
    completionHistory: []
  },
  {
    name: 'Unavailable score',
    schedule: dailySchedule
  }
];

function makeRhythm(scenario: Scenario): RhythmPreview {
  const rhythmId = `score-parity-${scenario.name.toLowerCase().replaceAll(' ', '-')}`;
  return {
    ...marriageRhythms[0]!,
    id: rhythmId,
    title: scenario.name,
    schedule: scenario.schedule,
    createdLocalDate: scenario.trackingStartDate ?? '2026-09-28',
    createdTimeZone: 'UTC',
    completionHistory: scenario.completionHistory,
    ...(scenario.scoring === undefined ? {} : {
      scoring: {
        ...scenario.scoring,
        scheduleHistory: scenario.scoring.scheduleHistory.map(segment => ({
          ...segment,
          id: `${rhythmId}:${segment.startDate}`
        }))
      }
    })
  };
}

function scoreRhythm(rhythm: RhythmPreview) {
  return selectFoundationRhythmScores(
    [rhythm],
    [],
    rhythm.completionHistory === undefined ? new Set() : new Set([rhythm.id]),
    evaluationInstant,
    'UTC',
    DEFAULT_TIME_BLOCK_SETTINGS
  ).get(rhythm.id)!;
}

function scorePair(rhythm: RhythmPreview, result: ReturnType<typeof scoreRhythm>) {
  const scores = new Map([[rhythm.id, result]]);
  return (
    <>
      <RhythmDetailsDialog
        rhythm={rhythm}
        inline
        rhythmScores={scores}
        onClose={() => undefined}
      />
      <RhythmDetailsDialog
        rhythm={rhythm}
        rhythmScores={scores}
        completionHistoryAvailable={rhythm.completionHistory !== undefined}
        evaluationInstant={evaluationInstant}
        initialView="history"
        embedded
        onClose={() => undefined}
      />
    </>
  );
}

function expectDisplayedScoresToMatch(result: ReturnType<typeof scoreRhythm>) {
  const expected = rhythmHealthScore(result);
  const cardAction = screen.getAllByRole('button', { name: /View scores and history for/ })[0]!;
  if (expected === null) {
    expect(cardAction.getAttribute('aria-label')).toContain('Health unavailable');
    expect(screen.getByRole('img', { name: 'Health: Not enough data' })).toBeTruthy();
  } else {
    const detailsMeter = screen.getByRole('meter', { name: 'Health score' });
    expect(cardAction.getAttribute('aria-label')).toContain(`Health ${formatScore(expected)} out of 100`);
    expect(Number(detailsMeter.getAttribute('aria-valuenow'))).toBeCloseTo(expected, 6);
  }
}

describe('Rhythm card and full-detail Health parity', () => {
  it('uses the account time zone and local midnight for Anytime while surfacing a missing opening time', () => {
    const instant = new Date('2026-03-08T08:30:00.000Z');
    const rhythm: RhythmPreview = {
      ...makeRhythm({
        name: 'Daily',
        schedule: dailySchedule,
        trackingStartDate: '2026-03-07',
        completionHistory: [{ id: 'previous-day', effectiveDate: '2026-03-07' }]
      }),
      createdLocalDate: '2026-03-07',
      createdTimeZone: 'America/Los_Angeles',
      timeOfDay: 'anytime'
    };
    const input = createRhythmScoreInput({
      rhythm,
      records: rhythm.completionHistory!.map(record => ({ ...record, rhythmId: rhythm.id })),
      recordsAvailable: true,
      evaluationInstant: instant,
      localTimeZone: 'UTC'
    });

    expect(input).toMatchObject({
      timeZone: 'America/Los_Angeles',
      asOfDate: '2026-03-08',
      asOfTime: '00:30',
      dueTime: '00:00'
    });
    expect(selectRhythmScore(input).onTrack).toMatchObject({ kind: 'scored', score: 90 });

    const rhythmWithoutOpening = { ...rhythm };
    delete rhythmWithoutOpening.timeOfDay;
    delete rhythmWithoutOpening.timeLabel;
    const missingOpeningInput = createRhythmScoreInput({
      rhythm: rhythmWithoutOpening,
      records: rhythm.completionHistory!.map(record => ({ ...record, rhythmId: rhythm.id })),
      recordsAvailable: true,
      evaluationInstant: instant,
      localTimeZone: 'UTC'
    });
    expect(missingOpeningInput.asOfTime).toBe('00:30');
    expect(missingOpeningInput.dueTime).toBeUndefined();
    expect(selectRhythmScore(missingOpeningInput).onTrack).toMatchObject({
      kind: 'unscored',
      reasonCode: 'opening-time-uncertain'
    });
  });

  it.each(scenarios)('uses the same authoritative Health for $name', scenario => {
    vi.useFakeTimers();
    vi.setSystemTime(evaluationInstant);
    const rhythm = makeRhythm(scenario);
    const result = scoreRhythm(rhythm);

    if (scenario.name === 'Daily') {
      const detailInput = createRhythmScoreInput({
        rhythm,
        records: rhythm.completionHistory!.map(record => ({ ...record, rhythmId: rhythm.id })),
        recordsAvailable: true,
        evaluationInstant,
        localTimeZone: 'UTC',
        timeBlockSettings: DEFAULT_TIME_BLOCK_SETTINGS
      });
      const previousDetailScore = selectRhythmScore(detailInput);
      expect(previousDetailScore.healthScore).toBeCloseTo(rhythmHealthScore(result)!, 6);
    }
    if (scenario.name === 'Zero score') expect(rhythmHealthScore(result)).toBe(0);
    if (scenario.name === 'Unavailable score') expect(rhythmHealthScore(result)).toBeNull();

    render(scorePair(rhythm, result));
    expectDisplayedScoresToMatch(result);
  });

  it('updates both displays immediately after log/edit changes and a remount', () => {
    vi.useFakeTimers();
    vi.setSystemTime(evaluationInstant);
    const initialRhythm = makeRhythm(scenarios[0]!);
    const initialResult = scoreRhythm(initialRhythm);
    const view = render(scorePair(initialRhythm, initialResult));
    expectDisplayedScoresToMatch(initialResult);

    const loggedRhythm = {
      ...initialRhythm,
      completionHistory: [
        ...initialRhythm.completionHistory!,
        { id: 'completion-today', effectiveDate: '2026-10-27' }
      ]
    };
    const loggedResult = scoreRhythm(loggedRhythm);
    expect(rhythmHealthScore(loggedResult)).not.toBe(rhythmHealthScore(initialResult));
    view.rerender(scorePair(loggedRhythm, loggedResult));
    expectDisplayedScoresToMatch(loggedResult);

    const editedRhythm: RhythmPreview = {
      ...loggedRhythm,
      schedule: weeklySchedule,
      scoring: {
        trackingStartDate: '2026-09-28',
        timeZone: 'UTC',
        scheduleHistory: [
          createRhythmSeason(loggedRhythm.id, '2026-09-28', weeklySchedule)
        ]
      }
    };
    const editedResult = scoreRhythm(editedRhythm);
    view.rerender(scorePair(editedRhythm, editedResult));
    expectDisplayedScoresToMatch(editedResult);

    const persistedRhythm = structuredClone(editedRhythm);
    const reloadedResult = scoreRhythm(persistedRhythm);
    view.unmount();
    render(scorePair(persistedRhythm, reloadedResult));
    expectDisplayedScoresToMatch(reloadedResult);
  });
});
