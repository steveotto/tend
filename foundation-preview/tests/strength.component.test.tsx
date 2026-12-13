import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FitnessScoreSummary } from '../src/components/FitnessScoreSummary.tsx';
import { StrengthExerciseResults } from '../src/components/StrengthExerciseResults.tsx';
import { StrengthView } from '../src/components/StrengthView.tsx';
import { useCurrentInstant } from '../src/components/useCurrentInstant.ts';
import { localDateString } from '../src/domain/money-goals.ts';
import type { CategoryScoreSelection } from '../src/domain/category-scoring.ts';
import {
  createStrengthData,
  createStrengthGuidedSession,
  confirmStrengthSessionSet,
  createStrengthWorkoutSuggestionExercises,
  moveStrengthSessionToSet,
  saveStrengthScoringSetup,
  selectStrengthMuscleScores,
  skipStrengthSessionSet,
  strengthMuscleName,
  strengthWorkoutSuggestions
} from '../src/domain/strength.ts';
import type {
  StrengthData,
  StrengthMode,
  StrengthSavedWorkout,
  StrengthWorkoutExerciseSnapshot,
  StrengthWorkoutLog
} from '../src/domain/strength.ts';
import type { StrengthRhythmSetting } from '../src/domain/strength-rhythm-linking.ts';
import { todayRhythms } from '../src/domain/preview-data.ts';
import type { CategoryId } from '../src/domain/preview-data.ts';
import type { RhythmSchedule } from '../src/domain/rhythm-schedule.ts';
import type { DatedRhythmCompletion } from '../src/domain/rhythm-completion.ts';

const testRestorers: Array<() => void> = [];
type StrengthWorkoutSets = NonNullable<StrengthWorkoutLog['exercises']>[number]['sets'];

afterEach(() => {
  cleanup();
  document.querySelectorAll('[data-test-rhythm-opener]').forEach(element => element.remove());
  vi.useRealTimers();
  vi.unstubAllGlobals();
  for (const restore of testRestorers.splice(0)) restore();
});

function renderStrength(
  data = createStrengthData(),
  mode: StrengthMode = 'recommended',
  saveError: string | null = null,
  workoutId?: string,
  startRhythmLog = false,
  evaluationDate = '2026-10-22',
  healthScore?: CategoryScoreSelection
) {
  const onChange = vi.fn((_next: StrengthData) => saveError);
  const rhythm = {
    ...todayRhythms[0]!,
    id: 'health-strength-rhythm',
    title: 'Strength training',
    categoryIds: ['health'] as CategoryId[],
    primaryFoundationId: 'health-strength',
    healthLogCapability: 'workout' as const,
    schedule: { frequency: 'daily' as const }
  };
  const opener = startRhythmLog ? document.createElement('button') : undefined;
  if (opener) {
    opener.dataset.testRhythmOpener = 'true';
    document.body.append(opener);
  }
  const result = render(
    <StrengthView
      data={data}
      {...(healthScore ? { healthScore } : {})}
      rhythms={[{ rhythm, mode, ...(workoutId ? { workoutId } : {}) }]}
      evaluationDate={evaluationDate}
      onChange={onChange}
      {...(opener
        ? { pendingRhythmLog: { requestId: 1, rhythm, mode, ...(workoutId ? { workoutId } : {}), opener } }
        : {})}
    />
  );
  return { ...result, onChange, rhythm, opener };
}

function strengthWorkoutRhythm(
  id: string,
  title: string,
  schedule: RhythmSchedule
): StrengthRhythmSetting {
  return {
    rhythm: {
      ...todayRhythms[0]!,
      id,
      title,
      categoryIds: ['health'],
      primaryFoundationId: 'health-strength',
      healthLogCapability: 'workout',
      schedule
    },
    mode: 'recommended'
  };
}

function confirmedWorkoutLog(
  date: string,
  id: string,
  muscleIds: StrengthWorkoutLog['muscleIds'] = ['chest']
): StrengthWorkoutLog {
  return {
    id,
    date,
    muscleIds,
    exercises: muscleIds.map(muscleId => ({
      id: `${id}-${muscleId}-exercise`,
      name: muscleId === 'chest' ? 'Bench Press' : `${strengthMuscleName(muscleId)} exercise`,
      muscleIds: [muscleId],
      equipment: 'Barbell',
      loadMeaning: 'total',
      restDurationSeconds: 60,
      sets: [{
        id: `${id}-${muscleId}-set`,
        targetReps: 8,
        status: 'performed',
        actualReps: 8,
        confirmedAt: `${date}T12:00:00.000Z`
      }]
    }))
  };
}

function progressExercise(
  id: string,
  sets: Array<{ weight: number; reps: number; unit?: 'lb' | 'kg' }>,
  name = 'Bench Press',
  equipment = 'Barbell',
  loadMeaning: 'total' | 'per-dumbbell' | 'per-side' = 'total'
): StrengthWorkoutExerciseSnapshot {
  return {
    id,
    name,
    muscleIds: ['chest'],
    equipment,
    loadMeaning,
    restDurationSeconds: 180,
    sets: sets.map((set, index) => ({
      id: `${id}-set-${index + 1}`,
      targetReps: set.reps,
      status: 'performed',
      actualReps: set.reps,
      actualLoad: { kind: 'external', meaning: loadMeaning, value: set.weight, unit: set.unit ?? 'lb' },
      confirmedAt: `2026-10-20T10:${String(index + 1).padStart(2, '0')}:00.000Z`
    }))
  };
}

function progressLog(
  id: string,
  date: string,
  exercise: StrengthWorkoutExerciseSnapshot
): StrengthWorkoutLog {
  return {
    id,
    date,
    finishedAt: `${date}T10:30:00.000Z`,
    muscleIds: ['chest'],
    exercises: [exercise]
  };
}

function renderExerciseProgress(
  exercise: StrengthWorkoutExerciseSnapshot,
  previousSets: Array<{ weight: number; reps: number; unit?: 'lb' | 'kg' }> | null,
  presentation: 'history' | 'review' = 'history',
  preferredWeightUnit: 'lb' | 'kg' = 'lb'
) {
  const workouts = previousSets
    ? [progressLog(
      'progress-previous',
      '2026-10-20',
      progressExercise(
        exercise.id,
        previousSets,
        exercise.name,
        exercise.equipment,
        exercise.loadMeaning === 'per-dumbbell' || exercise.loadMeaning === 'per-side'
          ? exercise.loadMeaning
          : 'total'
      )
    )]
    : [];
  return render(
    <StrengthExerciseResults
      exercise={exercise}
      workouts={workouts}
      reference={{ id: 'progress-current', date: '2026-10-22', startedAt: '2026-10-22T11:00:00.000Z' }}
      preferredWeightUnit={preferredWeightUnit}
      presentation={presentation}
    />
  );
}

function renderStatefulStrength(
  initialData = createStrengthData(),
  rhythmSettings?: readonly StrengthRhythmSetting[],
  datedRhythmCompletions: readonly DatedRhythmCompletion[] = [],
  historyAfterLoad?: readonly StrengthWorkoutLog[]
) {
  const changes: StrengthData[] = [];
  const rhythm = {
    ...todayRhythms[0]!,
    id: 'health-strength-rhythm',
    title: 'Strength training',
    categoryIds: ['health'] as CategoryId[],
    primaryFoundationId: 'health-strength',
    healthLogCapability: 'workout' as const,
    schedule: { frequency: 'daily' as const }
  };
  function StatefulStrength() {
    const [data, setData] = useState(initialData);
    return (
      <>
        {historyAfterLoad && (
          <button type="button" onClick={() => setData(current => ({ ...current, workouts: [...historyAfterLoad] }))}>
            Load workout history
          </button>
        )}
        <StrengthView
          data={data}
          rhythms={rhythmSettings ?? [{ rhythm, mode: 'recommended' }]}
          datedRhythmCompletions={datedRhythmCompletions}
          evaluationDate="2026-10-22"
          onChange={next => {
            changes.push(next);
            setData(next);
            return null;
          }}
        />
      </>
    );
  }
  return { ...render(<StatefulStrength />), changes };
}

function expectStrengthStatus(
  muscleId: string,
  muscleName: string,
  tone: 'current' | 'due' | 'overdue' | 'unavailable',
  label: string
) {
  const mapPath = document.querySelector(
    `.strength-body-svg[data-event-type="strength"] path[data-muscle="${muscleId}"]`
  );
  expect(mapPath?.getAttribute('data-status-tone')).toBe(tone);
  expect(mapPath?.getAttribute('aria-label')).toContain(`Training status: ${label}`);
  expect(mapPath?.getAttribute('aria-pressed')).toBe('true');

  const row = screen.getByRole('button', { name: new RegExp(`${muscleName}\\. Training status: ${label}`) });
  expect(row.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe(`Training status: ${label}`);
  const legend = screen.getByRole('list', { name: 'Training status legend' });
  expect(within(legend).getAllByRole('listitem').map(item => item.textContent?.trim()))
    .toEqual(['On schedule', 'Due', 'Overdue', 'No history']);
}

function guidedCopyFixtureData(previousSets?: StrengthWorkoutSets) {
  const data = createStrengthData();
  data.savedWorkouts = [{
    id: 'guided-copy-template',
    name: 'Copy test workout',
    muscleIds: ['chest'],
    sharedWith: [],
    exercises: [{
      id: 'guided-copy-bench',
      name: 'Bench Press',
      muscleIds: ['chest'],
      equipment: 'Barbell',
      loadMeaning: 'total',
      restDurationSeconds: 60,
      sets: [
        { id: 'guided-copy-set-1', targetReps: 8, targetLoad: { kind: 'external', meaning: 'total', value: 100, unit: 'lb' } },
        { id: 'guided-copy-set-2', targetReps: 10, targetLoad: { kind: 'external', meaning: 'total', value: 110, unit: 'lb' } }
      ]
    }]
  }];
  data.workouts = previousSets ? [{
    id: 'guided-copy-history',
    date: '2026-10-20',
    muscleIds: ['chest'],
    savedWorkoutId: 'guided-copy-template',
    workoutName: 'Copy test workout',
    startedAt: '2026-10-20T10:00:00.000Z',
    finishedAt: '2026-10-20T10:30:00.000Z',
    timeZone: 'UTC',
    exercises: [{
      id: 'guided-copy-bench',
      name: 'Bench Press',
      muscleIds: ['chest'],
      equipment: 'Barbell',
      restDurationSeconds: 60,
      sets: previousSets
    }]
  }] : [];
  return data;
}

function configureGuidedCopyTargets(
  data: StrengthData,
  pairs: readonly { weight: number | null; reps: number }[]
) {
  const template = data.savedWorkouts[0]!;
  const exercise = template.exercises![0]!;
  data.savedWorkouts[0] = {
    ...template,
    exercises: [{
      ...exercise,
      sets: pairs.map((pair, index) => ({
        id: `guided-copy-set-${index + 1}`,
        targetReps: pair.reps,
        targetLoad: pair.weight === null
          ? { kind: 'bodyweight' as const }
          : { kind: 'external' as const, meaning: 'total' as const, value: pair.weight, unit: 'lb' as const }
      }))
    }]
  };
  return data;
}

function renderFoundationStrength(
  initialData = createStrengthData(),
  quickStartRequest?: { requestId: number; opener: HTMLButtonElement }
) {
  const changes: StrengthData[] = [];
  const rhythm = {
    ...todayRhythms[0]!,
    id: 'health-strength-rhythm',
    title: 'Strength training',
    categoryIds: ['health'] as CategoryId[],
    primaryFoundationId: 'health-strength',
    healthLogCapability: 'workout' as const,
    schedule: { frequency: 'daily' as const }
  };
  function ReopenableFoundation() {
    const [data, setData] = useState(initialData);
    const [active, setActive] = useState(true);
    const [refreshCount, setRefreshCount] = useState(0);
    return (
      <>
        <button type="button" onClick={() => setActive(false)}>Leave Strength</button>
        <button type="button" onClick={() => setActive(true)}>Reopen Strength</button>
        <button type="button" onClick={() => setRefreshCount(count => count + 1)}>
          Refresh active view {refreshCount}
        </button>
        <StrengthView
          data={data}
          rhythms={[{ rhythm, mode: 'recommended' }]}
          evaluationDate="2026-10-22"
          onChange={next => {
            changes.push(next);
            setData(next);
            return null;
          }}
          foundationNavigation
          foundationActive={active}
          {...(quickStartRequest ? { quickStartRequest } : {})}
        />
      </>
    );
  }
  return { ...render(<ReopenableFoundation />), changes };
}

function startGuidedWorkoutFromChoice(
  button = screen.getByRole('button', { name: 'Workout' }),
  skipWarmup = true
) {
  fireEvent.click(button);
  const choice = screen.getByRole('dialog');
  fireEvent.click(within(choice).getByRole('button', { name: /Full workout/ }));
  if (skipWarmup) {
    const session = screen.getByRole('dialog');
    const skipButton = within(session).queryByRole('button', { name: 'Skip warmup' });
    if (skipButton) fireEvent.click(skipButton);
  }
}

async function acknowledgeWorkoutOnly(user: ReturnType<typeof userEvent.setup>) {
  const confirmation = screen.queryByRole('dialog', { name: 'Save without a Rhythm?' });
  if (!confirmation) return;
  await user.click(within(confirmation).getByRole('button', { name: 'Save workout only' }));
}

async function openCreateWorkout(user: ReturnType<typeof userEvent.setup>) {
  const addButton = screen.getByRole('button', { name: 'Add workout' });
  await user.click(addButton);
  const browser = screen.getByRole('dialog', { name: 'Add workout' });
  await user.click(within(browser).getByRole('button', { name: 'Create workout' }));
  return screen.getByRole('dialog', { name: 'Create workout' });
}

function guidedReplacementData(): StrengthData {
  const data = createStrengthData();
  const currentWorkout: StrengthSavedWorkout = {
    id: 'existing-guided-template',
    name: 'Current workout name',
    muscleIds: ['chest'],
    sharedWith: [],
    includeWarmup: false,
    exercises: [{
      id: 'existing-guided-exercise',
      name: 'Bench Press',
      muscleIds: ['chest'],
      equipment: 'Barbell',
      loadMeaning: 'total',
      restDurationSeconds: 60,
      sets: [{ id: 'existing-guided-set', targetReps: 8 }]
    }]
  };
  data.savedWorkouts = [{
    id: 'replacement-guided-template',
    name: 'Next workout name',
    muscleIds: ['back'],
    sharedWith: [],
    exercises: [{
      id: 'replacement-guided-exercise',
      name: 'Row',
      muscleIds: ['back'],
      equipment: 'Dumbbells',
      loadMeaning: 'per-dumbbell',
      restDurationSeconds: 60,
      sets: [{ id: 'replacement-guided-set', targetReps: 8 }]
    }]
  }];
  const draft = createStrengthGuidedSession(currentWorkout, {
    id: 'existing-guided-session',
    date: '2026-10-22',
    startedAt: '2026-10-22T10:00:00.000Z',
    timeZone: 'UTC'
  });
  if (!draft.valid) throw new Error(draft.error);
  data.guidedSessionDraft = draft.session;
  return data;
}

function guidedReviewSummaryData(sharedWith: string[] = []): StrengthData {
  const workout: StrengthSavedWorkout = {
    id: 'review-summary-workout',
    name: 'Review summary workout',
    muscleIds: ['chest'],
    sharedWith,
    includeWarmup: false,
    exercises: Array.from({ length: 3 }, (_, exerciseIndex) => ({
      id: `review-summary-exercise-${exerciseIndex + 1}`,
      name: `Review exercise ${exerciseIndex + 1}`,
      muscleIds: ['chest'],
      equipment: 'Barbell',
      loadMeaning: 'total',
      restDurationSeconds: 60,
      sets: Array.from({ length: 4 }, (_, setIndex) => ({
        id: `review-summary-set-${exerciseIndex + 1}-${setIndex + 1}`,
        targetReps: 8,
        targetLoad: { kind: 'external' as const, meaning: 'total' as const, value: 100, unit: 'lb' as const }
      }))
    }))
  };
  const created = createStrengthGuidedSession(workout, {
    id: 'review-summary-session',
    date: '2026-10-22',
    startedAt: '2026-10-22T10:00:00.000Z',
    timeZone: 'UTC'
  });
  if (!created.valid) throw new Error(created.error);

  let session = created.session;
  const setReferences = session.exercises.flatMap(exercise =>
    exercise.sets.map(set => ({ exerciseId: exercise.id, setId: set.id }))
  );
  for (const [index, reference] of setReferences.entries()) {
    if (index < 9) {
      const result = confirmStrengthSessionSet(
        session,
        reference.exerciseId,
        reference.setId,
        8,
        `2026-10-22T10:${String(index + 1).padStart(2, '0')}:00.000Z`,
        { kind: 'external', meaning: 'total', value: 100, unit: 'lb' }
      );
      if (!result.valid) throw new Error(result.error);
      session = result.session;
    } else if (index === 9) {
      const result = skipStrengthSessionSet(session, reference.exerciseId, reference.setId);
      if (!result.valid) throw new Error(result.error);
      session = result.session;
    }
  }

  const data = createStrengthData();
  data.savedWorkouts = [workout];
  data.guidedSessionDraft = session;
  return data;
}

async function openSavedWorkoutMenu(
  user: ReturnType<typeof userEvent.setup>,
  workoutName: string
): Promise<HTMLElement> {
  const card = screen.getByRole('heading', { name: workoutName }).closest('article');
  if (!card) throw new Error(`Saved workout card not found: ${workoutName}`);
  const summary = card.querySelector('.strength-template__menu > summary');
  if (!(summary instanceof HTMLElement)) throw new Error(`Saved workout actions not found: ${workoutName}`);
  await user.click(summary);
  return card;
}

async function expandMuscleDisclosure(
  user: ReturnType<typeof userEvent.setup>,
  container: HTMLElement
) {
  const disclosure = container.querySelector<HTMLDetailsElement>('.strength-muscle-disclosure');
  if (disclosure && !disclosure.open) {
    const summary = disclosure.querySelector('summary');
    if (summary) await user.click(summary);
  }
}

function getSettingsMuscleSummary(dialog: HTMLElement, muscleName: string): HTMLElement {
  const summary = Array.from(dialog.querySelectorAll<HTMLElement>('.strength-setting-muscle__summary'))
    .find(element => element.querySelector('.strength-setting-muscle__name')?.textContent === muscleName);
  if (!summary) throw new Error(`Missing ${muscleName} settings summary`);
  return summary;
}

describe('Strength preview presentation', () => {
  it('shows rep gains in the headline and every corresponding set chip', () => {
    const exercise = progressExercise('bench-progress', [
      { weight: 140, reps: 11 },
      { weight: 130, reps: 9 }
    ]);
    renderExerciseProgress(exercise, [
      { weight: 140, reps: 10 },
      { weight: 130, reps: 8 }
    ]);

    expect(screen.getByLabelText('Estimated one-rep maximum is 4 pounds higher than the previous session.')).toBeTruthy();
    expect(screen.getAllByText('▲ +1 rep')).toHaveLength(2);
    expect(screen.getAllByLabelText(/up 1 rep$/)).toHaveLength(2);
    const volume = screen.getByRole('group', { name: 'Exercise volume comparison' });
    expect(within(volume).getByText('2,440 lb')).toBeTruthy();
    expect(within(volume).getByText('2,710 lb')).toBeTruthy();
    expect(within(volume).getByText('▲ +270 lb')).toBeTruthy();
  });

  it('shows weight-only gains against the previous session', () => {
    const exercise = progressExercise('bench-weight-up', [{ weight: 145, reps: 10 }]);
    renderExerciseProgress(exercise, [{ weight: 140, reps: 10 }]);

    expect(screen.getByText('▲ +6 lb vs. last')).toBeTruthy();
    expect(screen.getByLabelText('Estimated one-rep maximum is 6 pounds higher than the previous session.')).toBeTruthy();
    expect(screen.getByText('▲ +5 lb')).toBeTruthy();
    expect(screen.getByLabelText('Set 1: up 5 pounds')).toBeTruthy();
  });

  it('combines weight and rep gains in one set chip', () => {
    const exercise = progressExercise('bench-weight-reps-up', [{ weight: 145, reps: 12 }]);
    renderExerciseProgress(exercise, [{ weight: 140, reps: 10 }]);

    expect(screen.getByText('▲ +16 lb vs. last')).toBeTruthy();
    expect(screen.getByLabelText('Estimated one-rep maximum is 16 pounds higher than the previous session.')).toBeTruthy();
    expect(screen.getByText('▲ +5 lb · +2 rep')).toBeTruthy();
    expect(screen.getByLabelText('Set 1: up 5 pounds and up 2 reps')).toBeTruthy();
  });

  it('labels unchanged performance as the same', () => {
    const exercise = progressExercise('bench-plateau', [{ weight: 140, reps: 10 }]);
    renderExerciseProgress(exercise, [{ weight: 140, reps: 10 }]);

    expect(screen.getByText('Same as last')).toBeTruthy();
    expect(screen.getByLabelText(
      'Estimated one-rep maximum is 187 pounds, same as the previous session.'
    )).toBeTruthy();
    const volume = screen.getByRole('group', { name: 'Exercise volume comparison' });
    expect(within(volume).getByText('Same')).toBeTruthy();
    expect(screen.getByLabelText('Set 1: same as last session')).toBeTruthy();
  });

  it('keeps regression chips muted instead of alarming red', () => {
    const exercise = progressExercise('bench-regression', [{ weight: 130, reps: 8 }]);
    renderExerciseProgress(exercise, [{ weight: 140, reps: 10 }]);

    const headline = screen.getByLabelText(
      'Estimated one-rep maximum is 22 pounds lower than the previous session.'
    );
    expect(screen.getByText('▼ −22 lb vs. last')).toBeTruthy();
    const chip = screen.getByText('▼ -10 lb · -2 rep');
    expect(headline.classList.contains('strength-exercise-results__headline-delta--muted')).toBe(true);
    expect(chip.classList.contains('strength-exercise-results__set-delta--muted')).toBe(true);
    expect(chip.className).not.toContain('negative');
  });

  it('marks a first log as the baseline and omits unavailable session volume', () => {
    const exercise = progressExercise('bench-first-log', [{ weight: 140, reps: 10 }]);
    renderExerciseProgress(exercise, null);

    expect(screen.getByText('Baseline')).toBeTruthy();
    expect(screen.getByLabelText(
      'Estimated one-rep maximum is 187 pounds; baseline with no previous session.'
    )).toBeTruthy();
    expect(screen.getByText('First log')).toBeTruthy();
    const volume = screen.getByRole('group', { name: 'Exercise volume comparison' });
    expect(within(volume).getByText('Volume')).toBeTruthy();
    expect(within(volume).getByText('No previous session')).toBeTruthy();
    expect(within(volume).getByText('1,400 lb')).toBeTruthy();
    expect(within(volume).queryByText(/▲|▼|Same/)).toBeNull();
  });

  it('counts performed, unfinished, and skipped sets separately and omits empty participants', async () => {
    const user = userEvent.setup();
    renderStatefulStrength(guidedReviewSummaryData());

    await user.click(screen.getByRole('button', { name: 'Resume' }));
    const workout = screen.getByRole('dialog', { name: 'Review summary workout' });
    await user.click(within(workout).getByRole('button', { name: '1 of 3' }));
    await user.click(screen.getByRole('menuitem', { name: 'Finish & review' }));
    const review = screen.getByRole('dialog', { name: 'Finish & review' });
    const summary = within(review).getByRole('group', { name: 'Workout summary' });
    await user.click(within(review).getByRole('button', { name: /Edit workout date and time/ }));
    const dateTimeFields = review.querySelector('.strength-guided__review-metadata');
    expect(dateTimeFields?.querySelector('input[type="date"]')).toBeTruthy();
    expect(dateTimeFields?.querySelector('input[type="time"]')).toBeTruthy();
    const metrics = [...summary.querySelectorAll('.strength-guided__summary-metric')]
      .map(metric =>
        `${metric.querySelector('.strength-guided__summary-count')?.textContent} `
        + `${metric.querySelector('.strength-guided__summary-label')?.textContent}`
      );

    expect(metrics).toEqual([
      '3 exercises',
      '9 sets',
      '2 sets unfinished',
      '1 set skipped'
    ]);
    expect(within(summary).getByText(
      'Sets counts include performed sets only; unfinished and skipped sets are counted separately.'
    )).toBeTruthy();
    expect(within(review).queryByText('Participants:')).toBeNull();
    expect(within(review).queryByText('None')).toBeNull();
  });

  it('preserves participant badges in Finish & review when participants are present', async () => {
    const user = userEvent.setup();
    renderStatefulStrength(guidedReviewSummaryData(['sample-person-avery']));

    await user.click(screen.getByRole('button', { name: 'Resume' }));
    const workout = screen.getByRole('dialog', { name: 'Review summary workout' });
    await user.click(within(workout).getByRole('button', { name: '1 of 3' }));
    await user.click(screen.getByRole('menuitem', { name: 'Finish & review' }));
    const review = screen.getByRole('dialog', { name: 'Finish & review' });

    expect(within(review).getByText('Participants:')).toBeTruthy();
    expect(within(review).getByRole('img', { name: 'Avery Brooks' })).toBeTruthy();
  });

  it('shows a structured volume increase with a per-dumbbell convention', () => {
    const exercise = progressExercise(
      'volume-dumbbell-up',
      [{ weight: 88, reps: 10 }],
      'Dumbbell Press',
      'Dumbbells',
      'per-dumbbell'
    );
    renderExerciseProgress(exercise, [{ weight: 87, reps: 10 }]);
    const volume = screen.getByRole('group', { name: 'Exercise volume comparison' });

    expect(within(volume).getByText('Volume (per dumbbell)')).toBeTruthy();
    expect(within(volume).getByText('Last session')).toBeTruthy();
    expect(within(volume).getByText('This session')).toBeTruthy();
    expect(within(volume).getByText('870 lb')).toBeTruthy();
    expect(within(volume).getByText('880 lb')).toBeTruthy();
    expect(within(volume).getByText('▲ +10 lb')).toBeTruthy();
    expect(within(volume).getByLabelText(
      'Exercise volume is 10 pounds per dumbbell higher than the previous session.'
    )).toBeTruthy();
  });

  it('shows volume decreases and unchanged values with the shared muted chip style', () => {
    const exercise = progressExercise('volume-down', [{ weight: 87, reps: 10 }]);
    renderExerciseProgress(exercise, [{ weight: 88, reps: 10 }]);
    const downVolume = screen.getByRole('group', { name: 'Exercise volume comparison' });
    const down = within(downVolume).getByText('▼ -10 lb');
    expect(down.classList.contains('strength-exercise-results__set-delta--muted')).toBe(true);

    cleanup();
    const sameExercise = progressExercise('volume-same', [{ weight: 87, reps: 10 }]);
    renderExerciseProgress(sameExercise, [{ weight: 87, reps: 10 }]);
    const sameVolume = screen.getByRole('group', { name: 'Exercise volume comparison' });
    const same = within(sameVolume).getByText('Same');
    expect(same.classList.contains('strength-exercise-results__set-delta--muted')).toBe(true);
  });

  it('shows kilogram volume comparisons and retains the per-side convention', () => {
    const exercise = progressExercise(
      'volume-kg-up',
      [{ weight: 88, reps: 10, unit: 'kg' }],
      'Barbell Squat',
      'Barbell',
      'per-side'
    );
    renderExerciseProgress(
      exercise,
      [{ weight: 87, reps: 10, unit: 'kg' }],
      'history',
      'kg'
    );
    const volume = screen.getByRole('group', { name: 'Exercise volume comparison' });

    expect(within(volume).getByText('Volume (per side)')).toBeTruthy();
    expect(within(volume).getByText('870 kg')).toBeTruthy();
    expect(within(volume).getByText('880 kg')).toBeTruthy();
    expect(within(volume).getByText('▲ +10 kg')).toBeTruthy();
  });

  it('keeps unavailable bodyweight volume distinct from a missing previous session', () => {
    const externalExercise = progressExercise('volume-bodyweight', [{ weight: 0, reps: 10 }]);
    const exercise: StrengthWorkoutExerciseSnapshot = {
      ...externalExercise,
      equipment: 'Bodyweight',
      loadMeaning: 'bodyweight',
      sets: externalExercise.sets.map(set => ({
        ...set,
        actualLoad: { kind: 'bodyweight' }
      }))
    };
    renderExerciseProgress(exercise, null);
    const volume = screen.getByRole('group', { name: 'Exercise volume comparison' });

    expect(within(volume).getByText('Unavailable')).toBeTruthy();
    expect(within(volume).getByText('No previous session')).toBeTruthy();
    expect(within(volume).queryByText(/▲|▼|Same/)).toBeNull();

    cleanup();
    renderExerciseProgress(exercise, null, 'review');
    const results = screen.getByRole('region', { name: /set summary/ });
    expect(results.querySelector('.strength-exercise-results__equipment')?.textContent).toBe('Bodyweight');
    expect(within(results).queryByText(/Bodyweight · bodyweight/i)).toBeNull();
  });

  it('reports an earlier but non-comparable volume without claiming there is no history', () => {
    const externalExercise = progressExercise('volume-non-comparable', [{ weight: 140, reps: 10 }]);
    const bodyweightExercise: StrengthWorkoutExerciseSnapshot = {
      ...externalExercise,
      loadMeaning: 'bodyweight',
      sets: externalExercise.sets.map(set => ({
        ...set,
        actualLoad: { kind: 'bodyweight' }
      }))
    };
    const previous = progressLog(
      'volume-non-comparable-previous',
      '2026-10-20',
      externalExercise
    );
    render(
      <StrengthExerciseResults
        exercise={bodyweightExercise}
        workouts={[previous]}
        reference={{ id: 'volume-non-comparable-current', date: '2026-10-22' }}
        preferredWeightUnit="lb"
        presentation="history"
      />
    );
    const volume = screen.getByRole('group', { name: 'Exercise volume comparison' });

    expect(within(volume).getByText('No comparable previous session')).toBeTruthy();
    expect(within(volume).getByText('Unavailable')).toBeTruthy();
  });

  it('renders the same two-session progress card in Finish & review and logged-workout details', async () => {
    const user = userEvent.setup();
    const exerciseId = 'incline-dumbbell-press';
    const exerciseName = 'Incline Dumbbell Press';
    const previousLog = progressLog(
      'incline-previous-session',
      '2026-10-20',
      progressExercise(exerciseId, [{ weight: 135, reps: 10 }], exerciseName, 'Dumbbells', 'per-dumbbell')
    );
    const data = createStrengthData();
    data.workouts = [previousLog];
    data.savedWorkouts = [{
      id: 'incline-progress-template',
      name: 'Incline Press Progress',
      muscleIds: ['chest'],
      sharedWith: [],
      exercises: [{
        id: exerciseId,
        name: exerciseName,
        muscleIds: ['chest'],
        equipment: 'Dumbbells',
        loadMeaning: 'per-dumbbell',
        restDurationSeconds: 60,
        sets: [{
          id: 'incline-progress-set',
          targetReps: 10,
          targetLoad: { kind: 'external', meaning: 'per-dumbbell', value: 135, unit: 'lb' }
        }]
      }]
    }];
    const { changes } = renderStatefulStrength(data);
    startGuidedWorkoutFromChoice();

    let session = screen.getByRole('dialog', { name: 'Incline Press Progress' });
    const weight = within(session).getByRole('spinbutton', { name: 'Per dumbbell (lb)' });
    await user.clear(weight);
    await user.type(weight, '140');
    await user.click(within(session).getByRole('button', { name: 'Log set 1' }));
    await user.click(within(session).getByRole('button', { name: 'Finish & review' }));

    const expectProgressCard = (results: HTMLElement) => {
      expect(within(results).getByText('EST. 1RM')).toBeTruthy();
      expect(within(results).getByText('187')).toBeTruthy();
      expect(within(results).getByText('lb per dumbbell')).toBeTruthy();
      expect(within(results).getByText('▲ +7 lb vs. last')).toBeTruthy();
      expect(within(results).getByLabelText(
        'Estimated one-rep maximum is 7 pounds per dumbbell higher than the previous session.'
      )).toBeTruthy();
      expect(within(results).getByText('Dumbbells')).toBeTruthy();
      const setRow = [...results.querySelectorAll('tbody tr')][0];
      if (setRow) expect(setRow.textContent).toContain('140 lb × 10 reps');
      expect(within(results).getByText('▲ +5 lb')).toBeTruthy();
      const volume = within(results).getByRole('group', { name: 'Exercise volume comparison' });
      expect(within(volume).getByText('Volume (per dumbbell)')).toBeTruthy();
      expect(within(volume).getByText('1,350 lb')).toBeTruthy();
      expect(within(volume).getByText('1,400 lb')).toBeTruthy();
      expect(within(volume).getByText('▲ +50 lb')).toBeTruthy();
      expect(within(results).queryByText('Performed')).toBeNull();
      expect(results.querySelector('table time')).toBeNull();
    };

    const reviewResults = within(session).getByRole('region', {
      name: 'Incline Dumbbell Press set summary'
    });
    expect(reviewResults.querySelector('.strength-exercise-results__headline')).toBeTruthy();
    expectProgressCard(reviewResults);
    expect(within(session).getByRole('heading', { name: 'Session summary' })).toBeTruthy();

    await user.click(within(session).getByRole('button', { name: 'Finish & save' }));
    await acknowledgeWorkoutOnly(user);
    expect(document.body.style.position).toBe('');
    expect(changes.at(-1)?.workouts).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: /View Incline Press Progress/ }));

    const details = screen.getByRole('dialog', { name: 'Incline Press Progress' });
    const historyResults = within(details).getByRole('region', {
      name: 'Incline Dumbbell Press results'
    });
    expect(historyResults.querySelector('.strength-exercise-results__headline')).toBeTruthy();
    expectProgressCard(historyResults);
    expect(within(details).getByRole('heading', { name: 'Muscles trained' })).toBeTruthy();
  });

  it('keeps per-set changes positional while the headline uses the best set', () => {
    const exercise = progressExercise('bench-mixed', [
      { weight: 145, reps: 10 },
      { weight: 130, reps: 8 },
      { weight: 115, reps: 6 }
    ]);
    renderExerciseProgress(exercise, [
      { weight: 140, reps: 10 },
      { weight: 130, reps: 8 },
      { weight: 120, reps: 6 }
    ]);

    expect(screen.getByText('▲ +6 lb vs. last')).toBeTruthy();
    expect(screen.getByLabelText('Estimated one-rep maximum is 6 pounds higher than the previous session.')).toBeTruthy();
    expect(screen.getByText('▲ +5 lb')).toBeTruthy();
    expect(screen.getByText('Same')).toBeTruthy();
    expect(screen.getByText('▼ -5 lb')).toBeTruthy();
    expect(screen.getByLabelText('Set 1: up 5 pounds')).toBeTruthy();
    expect(screen.getByLabelText('Set 2: same as last session')).toBeTruthy();
    expect(screen.getByLabelText('Set 3: down 5 pounds')).toBeTruthy();
  });

  it('shows positive kilogram estimates and comparisons per dumbbell', () => {
    const exercise = progressExercise(
      'bench-kg-up',
      [{ weight: 70, reps: 10, unit: 'kg' }],
      'Dumbbell Press',
      'Dumbbells',
      'per-dumbbell'
    );
    renderExerciseProgress(
      exercise,
      [{ weight: 65, reps: 10, unit: 'kg' }],
      'history',
      'kg'
    );

    expect(screen.getByText('93')).toBeTruthy();
    expect(screen.getByText('kg per dumbbell')).toBeTruthy();
    expect(screen.getByText('▲ +6 kg vs. last')).toBeTruthy();
    expect(screen.getByLabelText(
      'Estimated one-rep maximum is 6 kilograms per dumbbell higher than the previous session.'
    )).toBeTruthy();
    const setValue = document.querySelector('.strength-exercise-results__set-value');
    expect(setValue?.textContent).toBe('70 kg × 10 reps');
    expect(setValue?.getAttribute('aria-label')).toBe('70 kg per dumbbell × 10 reps');
  });

  it('shows negative kilogram estimates with an explicit unit', () => {
    const exercise = progressExercise(
      'bench-kg-down',
      [{ weight: 65, reps: 10, unit: 'kg' }],
      'Bench Press',
      'Barbell',
      'total'
    );
    renderExerciseProgress(
      exercise,
      [{ weight: 70, reps: 10, unit: 'kg' }],
      'history',
      'kg'
    );

    expect(screen.getByText('▼ −6 kg vs. last')).toBeTruthy();
    expect(screen.getByLabelText(
      'Estimated one-rep maximum is 6 kilograms lower than the previous session.'
    )).toBeTruthy();
  });

  it('marks high-rep estimates and additional sets as rough first logs', () => {
    const exercise = progressExercise('bench-high-rep', [
      { weight: 140, reps: 10 },
      { weight: 200, reps: 20 },
      { weight: 90, reps: 12 }
    ]);
    renderExerciseProgress(exercise, [
      { weight: 140, reps: 10 },
      { weight: 200, reps: 20 }
    ]);

    expect(screen.getByText('EST. 1RM*')).toBeTruthy();
    expect(screen.getByText('* rough estimate at high rep ranges')).toBeTruthy();
    expect(screen.getAllByText('First log')).toHaveLength(1);
  });

  it('opens the Strength foundation on Insights and resets only when the foundation is reopened', async () => {
    const user = userEvent.setup();
    renderFoundationStrength();
    const tabs = screen.getByRole('tablist', { name: 'Strength sections' });
    const insights = within(tabs).getByRole('tab', { name: 'Insights' });
    const workouts = within(tabs).getByRole('tab', { name: 'Workouts' });
    const rhythms = within(tabs).getByRole('tab', { name: 'Rhythms' });
    expect(insights.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tabpanel', { name: 'Insights' }).hidden).toBe(false);

    await user.click(workouts);
    await user.click(screen.getByRole('button', { name: /Refresh active view/ }));
    expect(workouts.getAttribute('aria-selected')).toBe('true');
    await user.click(rhythms);
    await user.click(screen.getByRole('button', { name: /Refresh active view/ }));
    expect(rhythms.getAttribute('aria-selected')).toBe('true');

    await user.click(screen.getByRole('button', { name: 'Leave Strength' }));
    await user.click(screen.getByRole('button', { name: 'Reopen Strength' }));
    expect(insights.getAttribute('aria-selected')).toBe('true');
  });

  it('preserves an explicitly opened guided workout when Strength is reopened', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    const workout: StrengthSavedWorkout = {
      id: 'foundation-active-session-template',
      name: 'Active foundation workout',
      muscleIds: ['chest'],
      sharedWith: [],
      includeWarmup: false,
      exercises: [{
        id: 'foundation-active-session-exercise',
        name: 'Bench Press',
        muscleIds: ['chest'],
        equipment: 'Barbell',
        loadMeaning: 'total',
        restDurationSeconds: 60,
        sets: [{ id: 'foundation-active-session-set', targetReps: 8 }]
      }]
    };
    const started = createStrengthGuidedSession(workout, {
      id: 'foundation-active-guided-session',
      date: '2026-10-22',
      startedAt: '2026-10-22T09:00:00.000Z',
      timeZone: 'UTC'
    });
    expect(started.valid).toBe(true);
    if (!started.valid) return;
    data.guidedSessionDraft = started.session;
    const opener = document.createElement('button');
    opener.dataset.testRhythmOpener = 'true';
    document.body.append(opener);
    renderFoundationStrength(data, { requestId: 1, opener });

    const tabs = screen.getByRole('tablist', { name: 'Strength sections' });
    expect(within(tabs).getByRole('tab', { name: 'Workouts' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('dialog', { name: 'Active foundation workout' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Leave Strength' }));
    await user.click(screen.getByRole('button', { name: 'Reopen Strength' }));
    expect(within(tabs).getByRole('tab', { name: 'Workouts' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('dialog', { name: 'Active foundation workout' })).toBeTruthy();
  });

  it('renders the consolidated Workouts page and keeps the Add draft across Back navigation', async () => {
    const user = userEvent.setup();
    const empty = renderStrength();
    const savedWorkouts = screen.getByRole('region', { name: 'My workouts' });
    expect(savedWorkouts.querySelector(':scope > .card')).toBeNull();
    expect(within(savedWorkouts).getByText(/No workouts saved yet\./)).toBeTruthy();
    expect(within(savedWorkouts).getByText(/Use \+ Add to create a workout or browse suggested workouts\./))
      .toBeTruthy();
    expect(within(savedWorkouts).getByText(/Suggested routines are only saved when you choose to add them\./))
      .toBeTruthy();
    expect(within(savedWorkouts).queryByText('Tap Workout to choose how to record it.')).toBeNull();
    const historyRegion = screen.getByRole('region', { name: 'History' });
    expect(within(historyRegion).getByRole('heading', { name: 'History' })).toBeTruthy();
    expect(within(historyRegion).getByText('Your completed workouts.')).toBeTruthy();
    expect(within(historyRegion).getByText('No workouts recorded yet.')).toBeTruthy();
    expect(screen.queryByRole('tablist', { name: 'Strength workouts' })).toBeNull();
    expect(screen.queryByText('Personalized recommendations based on your recent training.')).toBeNull();
    const addButton = screen.getByRole('button', { name: 'Add workout' });
    expect(addButton.textContent).toContain('+');
    expect(within(savedWorkouts).getByText('Your routines, ready when you are.')).toBeTruthy();
    const quickLog = within(historyRegion).getByRole('button', { name: 'Log workout' });
    expect(quickLog.textContent).toContain('+');
    expect(screen.queryByRole('heading', { name: 'Quick log' })).toBeNull();
    expect(screen.queryByText('Record a workout you already completed.')).toBeNull();
    expect(within(historyRegion).queryByRole('button', { name: 'View all' })).toBeNull();
    await user.click(addButton);
    let browser = screen.getByRole('dialog', { name: 'Add workout' });
    expect(browser.classList.contains('dialog--phone-fullscreen')).toBe(true);
    expect(within(browser).getByRole('heading', { name: 'Create workout' })).toBeTruthy();
    expect(within(browser).getByText('Choose exercises, sets, and reps.')).toBeTruthy();
    expect(within(browser).getByRole('region', { name: 'Browse suggested workouts' })).toBeTruthy();
    expect(within(browser).getByRole('heading', { name: 'Browse suggested workouts' })).toBeTruthy();
    const createButton = within(browser).getByRole('button', { name: 'Create workout' });
    expect(createButton.className).toContain('mini');
    expect(createButton.className).toContain('ghost');
    await user.click(createButton);
    let editor = screen.getByRole('dialog', { name: 'Create workout' });
    const nameInput = within(editor).getByRole('textbox', { name: 'Workout name' });
    await user.clear(nameInput);
    await user.type(nameInput, 'Draft held across browser');
    await user.click(within(editor).getByRole('button', { name: 'Back to Add workout' }));
    browser = screen.getByRole('dialog', { name: 'Add workout' });
    await user.click(within(browser).getByRole('button', { name: 'Continue editing' }));
    editor = screen.getByRole('dialog', { name: 'Create workout' });
    expect(within(editor).getByRole('textbox', { name: 'Workout name' }))
      .toHaveProperty('value', 'Draft held across browser');
    await user.click(within(editor).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(quickLog).toBeTruthy();
    expect(empty.onChange).not.toHaveBeenCalled();
    empty.unmount();

    const data = createStrengthData();
    data.savedWorkouts = [{
      id: 'populated-saved-workout',
      name: 'Synthetic upper body',
      muscleIds: ['chest', 'back'],
      sharedWith: []
    }];
    renderStrength(data);
    const populatedWorkouts = screen.getByRole('region', { name: 'My workouts' });
    expect(populatedWorkouts.querySelector(':scope > .card')).toBeNull();
    expect(within(populatedWorkouts).getByRole('button', { name: 'Add workout' })).toBeTruthy();
    expect(within(populatedWorkouts).getByRole('heading', { name: 'Synthetic upper body' })).toBeTruthy();
    expect(within(populatedWorkouts).queryByText(/No workouts saved yet\./)).toBeNull();
  });

  it('resumes or cancels an in-progress workout using its actual session name', async () => {
    const user = userEvent.setup();
    const data = guidedReplacementData();
    const { onChange } = renderStrength(data);
    startGuidedWorkoutFromChoice();

    const dialog = screen.getByRole('dialog', { name: 'Workout in progress' });
    expect(within(dialog).getByText(/Current workout name is in progress/)).toBeTruthy();
    expect(within(dialog).queryByRole('alert')).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Resume' }));
    expect(screen.getByRole('dialog', { name: 'Current workout name' })).toBeTruthy();
    expect(data.guidedSessionDraft?.workoutName).toBe('Current workout name');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('cancels the replacement choice without changing the saved session draft', async () => {
    const user = userEvent.setup();
    const data = guidedReplacementData();
    const currentDraft = data.guidedSessionDraft;
    const { onChange } = renderStrength(data);
    startGuidedWorkoutFromChoice();

    const dialog = screen.getByRole('dialog', { name: 'Workout in progress' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(data.guidedSessionDraft).toBe(currentDraft);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('replaces the choice screen with a named confirmation and keeps the draft on Keep workout', async () => {
    const user = userEvent.setup();
    const data = guidedReplacementData();
    const currentDraft = data.guidedSessionDraft;
    const { onChange } = renderStrength(data);
    startGuidedWorkoutFromChoice();

    const dialog = screen.getByRole('dialog', { name: 'Workout in progress' });
    expect(within(dialog).queryByText('Next workout name')).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Discard and start…' }));

    expect(screen.getByRole('dialog', { name: 'Discard Current workout name?' })).toBe(dialog);
    expect(within(dialog).getByText('Next workout name')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Discard and start' })).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Keep workout' }));

    expect(screen.getByRole('dialog', { name: 'Workout in progress' })).toBe(dialog);
    expect(data.guidedSessionDraft).toBe(currentDraft);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('starts the named replacement only after confirmation and preserves the old draft on failure', async () => {
    const user = userEvent.setup();
    const success = renderStatefulStrength(guidedReplacementData());
    startGuidedWorkoutFromChoice();
    let dialog = screen.getByRole('dialog', { name: 'Workout in progress' });
    await user.click(within(dialog).getByRole('button', { name: 'Discard and start…' }));
    dialog = screen.getByRole('dialog', { name: 'Discard Current workout name?' });
    expect(within(dialog).getByText('Next workout name')).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Discard and start' }));

    expect(screen.getByRole('dialog', { name: 'Next workout name' })).toBeTruthy();
    expect(success.changes.at(-1)?.guidedSessionDraft?.workoutName).toBe('Next workout name');

    cleanup();
    const failedData = guidedReplacementData();
    const currentDraft = failedData.guidedSessionDraft;
    const failed = renderStrength(failedData, 'recommended', 'synthetic persistence failure');
    startGuidedWorkoutFromChoice();
    dialog = screen.getByRole('dialog', { name: 'Workout in progress' });
    expect(within(dialog).queryByRole('alert')).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Discard and start…' }));
    dialog = screen.getByRole('dialog', { name: 'Discard Current workout name?' });
    await user.click(within(dialog).getByRole('button', { name: 'Discard and start' }));

    expect(screen.getByRole('dialog', { name: 'Discard Current workout name?' })).toBe(dialog);
    expect(within(dialog).getByRole('alert').textContent)
      .toBe('Could not start the new workout. Your current workout is unchanged.');
    expect(failedData.guidedSessionDraft).toBe(currentDraft);
    expect(failed.onChange).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog', { name: 'Next workout name' })).toBeNull();
  });

  it('uses the shared full-screen workout-log frame without saving on Cancel or Close', async () => {
    const user = userEvent.setup();
    const { onChange } = renderStrength();
    const logButton = screen.getByRole('button', { name: 'Log workout' });

    await user.click(logButton);
    let dialog = screen.getByRole('dialog', { name: 'Log workout' });
    expect(dialog.classList.contains('dialog--phone-fullscreen')).toBe(true);
    expect(dialog.classList.contains('money-goal-dialog--scrollable-body')).toBe(true);
    expect(dialog.classList.contains('money-goal-dialog--fitness-log')).toBe(true);
    expect(within(dialog).getByRole('region', { name: 'Log workout content' })).toBeTruthy();
    expect(within(dialog).getByLabelText('Workout date')).toHaveProperty('id', 'strength-log-date');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(document.activeElement).toBe(logButton);
    expect(onChange).not.toHaveBeenCalled();

    await user.click(logButton);
    dialog = screen.getByRole('dialog', { name: 'Log workout' });
    await user.click(within(dialog).getByRole('button', { name: 'Close workout log' }));
    expect(document.activeElement).toBe(logButton);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('keeps recommendations out of the consolidated page and exposes standalone Quick log', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.savedWorkouts = [{
      id: 'recommendation-logic-stays-available',
      name: 'Upper body',
      muscleIds: ['chest', 'back'],
      sharedWith: []
    }];
    const { onChange } = renderStrength(data);
    expect(screen.queryByText('Personalized recommendations based on your recent training.')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'For you' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Browse routines' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Log workout' }));
    const dialog = screen.getByRole('dialog', { name: 'Log workout' });
    expect(dialog.classList.contains('dialog--phone-fullscreen')).toBe(true);
    expect(dialog.classList.contains('money-goal-dialog--scrollable-body')).toBe(true);
    expect(within(dialog).getByRole('region', { name: 'Log workout content' })).toBeTruthy();
    expect(within(dialog).getByLabelText('Saved workout (optional)')).toHaveProperty('value', '');
    expect(within(dialog).getByLabelText('Workout date')).toHaveProperty('value', '2026-10-22');
    expect(within(dialog).getByRole('checkbox', { name: 'Chest' })).toHaveProperty('checked', false);
    expect(within(dialog).getByLabelText('Notes')).toBeTruthy();
    const rhythmSelect = within(dialog).getByRole('combobox', { name: 'Link to a Rhythm (optional)' });
    expect(rhythmSelect).toHaveProperty('value', '');
    expect(within(dialog).getByText('Saved to workout history. Won’t contribute to Strength Health.')).toBeTruthy();
    expect(within(dialog).queryByRole('radio')).toBeNull();
    expect([...dialog.querySelectorAll('.money-goal-dialog__actions button')]
      .map(button => button.textContent?.trim()))
      .toEqual(['Save workout', 'Cancel']);
    await user.type(within(dialog).getByLabelText('Notes'), 'Already completed');
    await user.click(within(dialog).getByRole('checkbox', { name: 'Chest' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save workout' }));
    expect(onChange).not.toHaveBeenCalled();
    const confirmation = screen.getByRole('dialog', { name: 'Save without a Rhythm?' });
    expect(within(confirmation).getByText(/won’t count toward Strength Health/)).toBeTruthy();
    await user.click(within(confirmation).getByRole('button', { name: 'Save workout only' }));
    expect(onChange.mock.calls[0]?.[0].workouts).toEqual([
      expect.objectContaining({ date: '2026-10-22', muscleIds: ['chest'], notes: 'Already completed' })
    ]);
    expect(onChange.mock.calls[0]?.[0].workouts[0]?.rhythmId).toBeUndefined();
    expect(onChange.mock.calls[0]?.[0].savedWorkouts).toEqual(data.savedWorkouts);
  });

  it('lets a standalone quick log select a Rhythm for its recorded date before saving', async () => {
    const user = userEvent.setup();
    const { onChange, rhythm } = renderStrength();
    await user.click(screen.getByRole('button', { name: 'Log workout' }));
    let dialog = screen.getByRole('dialog', { name: 'Log workout' });
    fireEvent.change(within(dialog).getByLabelText('Workout date'), { target: { value: '2026-10-19' } });
    dialog = screen.getByRole('dialog', { name: 'Log workout' });
    const rhythmSelect = within(dialog).getByRole('combobox', { name: 'Link to a Rhythm (optional)' });
    await user.selectOptions(rhythmSelect, rhythm.id);
    expect(within(dialog).getByText('Also records a completion for Strength training.')).toBeTruthy();
    await user.click(within(dialog).getByRole('checkbox', { name: 'Chest' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save workout' }));

    expect(screen.queryByRole('dialog', { name: 'Save without a Rhythm?' })).toBeNull();
    expect(onChange).toHaveBeenCalledOnce();
    expect(onChange.mock.calls[0]?.[0].workouts[0]).toMatchObject({
      date: '2026-10-19',
      muscleIds: ['chest'],
      rhythmId: rhythm.id,
      rhythmOccurrence: '2026-10-19'
    });
    expect(onChange.mock.calls[0]?.[0].workouts[0]?.completionId).toBeTruthy();
  });

  it('lists multiple eligible Rhythms in the native dropdown without selecting one by default', async () => {
    const user = userEvent.setup();
    const weekday = strengthWorkoutRhythm('weekday-workout', 'Weekday Workout', { frequency: 'daily' });
    const weekend = strengthWorkoutRhythm('weekend-workout', 'Weekend Workout', { frequency: 'daily' });
    render(
      <StrengthView
        data={createStrengthData()}
        rhythms={[weekday, weekend]}
        evaluationDate="2026-10-22"
        onChange={vi.fn(() => null)}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Log workout' }));
    const dialog = screen.getByRole('dialog', { name: 'Log workout' });
    const rhythmSelect = within(dialog).getByRole('combobox', { name: 'Link to a Rhythm (optional)' });
    expect(rhythmSelect).toHaveProperty('value', '');
    expect(within(rhythmSelect).getAllByRole('option').map(option => option.textContent?.trim()))
      .toEqual(['Don’t link to a Rhythm', 'Weekday Workout', 'Weekend Workout']);

    await user.selectOptions(rhythmSelect, weekday.rhythm.id);
    expect(rhythmSelect).toHaveProperty('value', weekday.rhythm.id);
    expect(within(dialog).getByText('Also records a completion for Weekday Workout.')).toBeTruthy();
    await user.selectOptions(rhythmSelect, weekend.rhythm.id);
    expect(rhythmSelect).toHaveProperty('value', weekend.rhythm.id);
    expect(within(dialog).getByText('Also records a completion for Weekend Workout.')).toBeTruthy();
    await user.selectOptions(rhythmSelect, '');
    expect(rhythmSelect).toHaveProperty('value', '');
    expect(within(dialog).getByText('Saved to workout history. Won’t contribute to Strength Health.')).toBeTruthy();
  });

  it('clears a Rhythm selection with an explanation when the workout date makes it ineligible', async () => {
    const user = userEvent.setup();
    const weekday = strengthWorkoutRhythm(
      'monday-workout',
      'Monday Workout',
      { frequency: 'weekly', weekdays: [1] }
    );
    const daily = strengthWorkoutRhythm('daily-workout', 'Daily Workout', { frequency: 'daily' });
    render(
      <StrengthView
        data={createStrengthData()}
        rhythms={[weekday, daily]}
        datedRhythmCompletions={[{
          id: 'existing-monday-workout-completion',
          rhythmId: weekday.rhythm.id,
          effectiveDate: '2026-10-20',
          localTime: '12:00',
          timeZone: 'UTC',
          completedAt: '2026-10-20T12:00:00.000Z',
          recordedAt: '2026-10-20T12:00:00.000Z'
        }]}
        evaluationDate="2026-10-22"
        onChange={vi.fn(() => null)}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Log workout' }));
    let dialog = screen.getByRole('dialog', { name: 'Log workout' });
    fireEvent.change(within(dialog).getByLabelText('Workout date'), { target: { value: '2026-10-19' } });
    dialog = screen.getByRole('dialog', { name: 'Log workout' });
    const rhythmSelect = within(dialog).getByRole('combobox', { name: 'Link to a Rhythm (optional)' });
    await user.selectOptions(rhythmSelect, weekday.rhythm.id);
    expect(rhythmSelect).toHaveProperty('value', weekday.rhythm.id);

    fireEvent.change(within(dialog).getByLabelText('Workout date'), { target: { value: '2026-10-20' } });
    dialog = screen.getByRole('dialog', { name: 'Log workout' });
    const updatedSelect = within(dialog).getByRole('combobox', { name: 'Link to a Rhythm (optional)' });
    expect(updatedSelect).toHaveProperty('value', '');
    expect(within(dialog).getByRole('status').textContent)
      .toBe('Monday Workout is no longer available for the selected date, so the link was cleared.');
    expect(within(dialog).getByText('Saved to workout history. Won’t contribute to Strength Health.')).toBeTruthy();
    expect(within(dialog).queryByText('Also records a completion for Daily Workout.')).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  });

  it('restores a quick-log Rhythm choice on date-editor cancel but keeps it cleared after Done', async () => {
    const user = userEvent.setup();
    const friday = strengthWorkoutRhythm(
      'friday-workout',
      'Friday Workout',
      { frequency: 'weekly', weekdays: [5] }
    );
    const data = createStrengthData();
    data.trackingStartDate = '2026-10-01';
    data.savedWorkouts = [{
      id: 'friday-template',
      name: 'Friday Template',
      muscleIds: ['chest'],
      sharedWith: []
    }];
    const onChange = vi.fn(() => null);
    render(
      <StrengthView
        data={data}
        rhythms={[friday]}
        datedRhythmCompletions={[{
          id: 'existing-friday-workout-completion',
          rhythmId: friday.rhythm.id,
          effectiveDate: '2026-10-22',
          localTime: '12:00',
          timeZone: 'UTC',
          completedAt: '2026-10-22T12:00:00.000Z',
          recordedAt: '2026-10-22T12:00:00.000Z'
        }]}
        evaluationDate="2026-10-23"
        onChange={onChange}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Workout' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Friday Template' }))
      .getByRole('button', { name: /Quick log/ }));
    let dialog = screen.getByRole('dialog', { name: 'Friday Template' });
    const rhythmSelect = within(dialog).getByRole('combobox', { name: 'Link to a Rhythm (optional)' });
    await user.selectOptions(rhythmSelect, friday.rhythm.id);
    expect(rhythmSelect).toHaveProperty('value', friday.rhythm.id);

    await user.click(within(dialog).getByRole('button', { name: /Date/ }));
    let editor = screen.getByRole('dialog', { name: 'Choose workout date' });
    fireEvent.change(within(editor).getByLabelText('Workout date'), { target: { value: '2026-10-22' } });
    await user.click(within(editor).getByRole('button', { name: 'Cancel' }));
    dialog = screen.getByRole('dialog', { name: 'Friday Template' });
    expect(within(dialog).getByRole('button', { name: /Date.*Today, October 23/ })).toBeTruthy();
    expect(within(dialog).getByRole('combobox', { name: 'Link to a Rhythm (optional)' }))
      .toHaveProperty('value', friday.rhythm.id);
    expect(within(dialog).queryByRole('status')).toBeNull();

    await user.click(within(dialog).getByRole('button', { name: /Date/ }));
    editor = screen.getByRole('dialog', { name: 'Choose workout date' });
    fireEvent.change(within(editor).getByLabelText('Workout date'), { target: { value: '2026-10-22' } });
    await user.click(within(editor).getByRole('button', { name: 'Done' }));
    dialog = screen.getByRole('dialog', { name: 'Friday Template' });
    expect(within(dialog).getByRole('button', { name: /Date.*October 22/ })).toBeTruthy();
    expect(within(dialog).queryByRole('combobox', { name: 'Link to a Rhythm (optional)' })).toBeNull();
    expect(within(dialog).getByText('No workout Rhythms are available for this date.')).toBeTruthy();
    expect(within(dialog).getByRole('status').textContent)
      .toBe('Friday Workout is no longer available for the selected date, so the link was cleared.');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('offers Rhythm creation when no workout Rhythm is eligible and keeps the quick-log draft', async () => {
    const user = userEvent.setup();
    const onAddLinkedRhythm = vi.fn();
    const data = createStrengthData();
    const createdRhythm = strengthWorkoutRhythm(
      'created-strength-rhythm',
      'New Strength Rhythm',
      { frequency: 'daily' }
    );
    const onChange = vi.fn(() => null);
    const mounted = render(
      <StrengthView
        data={data}
        rhythms={[]}
        evaluationDate="2026-10-22"
        onChange={onChange}
        onAddLinkedRhythm={onAddLinkedRhythm}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Log workout' }));
    let dialog = screen.getByRole('dialog', { name: 'Log workout' });
    expect(within(dialog).getByText('No workout Rhythms are set up yet.')).toBeTruthy();
    await user.click(within(dialog).getByRole('checkbox', { name: 'Chest' }));
    await user.type(within(dialog).getByLabelText('Notes'), 'Keep this draft intact');
    expect(within(dialog).getByText(
      'Your workout will still be saved to history and update Body insights. To contribute to Strength Health, link it to an eligible Rhythm.'
    )).toBeTruthy();
    expect(within(dialog).queryByRole('combobox', { name: 'Link to a Rhythm (optional)' })).toBeNull();
    expect(within(dialog).queryByRole('radio')).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Stretch after?' })).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Create a Rhythm' }));

    expect(onAddLinkedRhythm).toHaveBeenCalledOnce();
    expect(onAddLinkedRhythm.mock.calls[0]?.[0]).toBe('health-strength');
    dialog = screen.getByRole('dialog', { name: 'Log workout' });
    expect(within(dialog).getByRole('checkbox', { name: 'Chest' })).toHaveProperty('checked', true);
    expect(within(dialog).getByLabelText('Notes')).toHaveProperty('value', 'Keep this draft intact');
    expect(onChange).not.toHaveBeenCalled();

    mounted.rerender(
      <StrengthView
        data={data}
        rhythms={[createdRhythm]}
        evaluationDate="2026-10-22"
        onChange={onChange}
        onAddLinkedRhythm={onAddLinkedRhythm}
      />
    );
    dialog = screen.getByRole('dialog', { name: 'Log workout' });
    const rhythmSelect = within(dialog).getByRole('combobox', { name: 'Link to a Rhythm (optional)' });
    expect(rhythmSelect).toHaveProperty('value', '');
    expect(within(rhythmSelect).getByRole('option', { name: 'New Strength Rhythm' })).toBeTruthy();
    expect(within(dialog).getByRole('checkbox', { name: 'Chest' })).toHaveProperty('checked', true);
    expect(within(dialog).getByLabelText('Notes')).toHaveProperty('value', 'Keep this draft intact');
    expect(within(dialog).getByText('Saved to workout history. Won’t contribute to Strength Health.')).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('distinguishes existing workout Rhythms that are unavailable on the selected date', async () => {
    const user = userEvent.setup();
    const rhythm = {
      ...todayRhythms[0]!,
      id: 'weekday-strength',
      title: 'Weekday Workout',
      categoryIds: ['health'] as CategoryId[],
      primaryFoundationId: 'health-strength',
      healthLogCapability: 'workout' as const,
      schedule: { frequency: 'daily' as const }
    };
    const onAddLinkedRhythm = vi.fn();
    render(
      <StrengthView
        data={createStrengthData()}
        rhythms={[{ rhythm, mode: 'recommended' }]}
        datedRhythmCompletions={[{
          id: 'existing-weekday-strength-completion',
          rhythmId: rhythm.id,
          effectiveDate: '2026-10-22',
          localTime: '12:00',
          timeZone: 'UTC',
          completedAt: '2026-10-22T12:00:00.000Z',
          recordedAt: '2026-10-22T12:00:00.000Z'
        }]}
        evaluationDate="2026-10-22"
        onChange={vi.fn(() => null)}
        onAddLinkedRhythm={onAddLinkedRhythm}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Log workout' }));
    const dialog = screen.getByRole('dialog', { name: 'Log workout' });
    expect(within(dialog).getByText('No workout Rhythms are available for this date.')).toBeTruthy();
    expect(within(dialog).queryByRole('combobox', { name: 'Link to a Rhythm (optional)' })).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Create a Rhythm' })).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Create a Rhythm' }));
    expect(onAddLinkedRhythm).toHaveBeenCalledOnce();
  });

  it('ignores repeated quick-log submissions while the linked workout save is in flight', async () => {
    const user = userEvent.setup();
    const state = renderStatefulStrength();
    await user.click(screen.getByRole('button', { name: 'Log workout' }));
    const dialog = screen.getByRole('dialog', { name: 'Log workout' });
    await user.selectOptions(
      within(dialog).getByRole('combobox', { name: 'Link to a Rhythm (optional)' }),
      'health-strength-rhythm'
    );
    await user.click(within(dialog).getByRole('checkbox', { name: 'Chest' }));
    const form = dialog.querySelector('form');
    expect(form).not.toBeNull();
    act(() => {
      fireEvent.submit(form!);
      fireEvent.submit(form!);
    });

    expect(state.changes).toHaveLength(1);
    expect(state.changes[0]?.workouts).toHaveLength(1);
    expect(state.changes[0]?.workouts[0]?.completionId).toBeTruthy();
  });

  it('preserves a full guided workout draft while choosing its Rhythm at completion', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.savedWorkouts = [{
      id: 'guided-linking-template',
      name: 'Guided linking',
      muscleIds: ['chest'],
      sharedWith: [],
      exercises: [{
        id: 'guided-linking-bench',
        name: 'Bench Press',
        muscleIds: ['chest'],
        equipment: 'Barbell',
        loadMeaning: 'total',
        restDurationSeconds: 60,
        sets: [{
          id: 'guided-linking-set',
          targetReps: 8,
          targetLoad: { kind: 'external', meaning: 'total', value: 100, unit: 'lb' }
        }]
      }]
    }];
    const state = renderStatefulStrength(data);
    startGuidedWorkoutFromChoice();
    const session = screen.getByRole('dialog', { name: 'Guided linking' });
    await user.click(within(session).getByRole('button', { name: 'Log set 1' }));
    await user.click(within(session).getByRole('button', { name: 'Finish & review' }));
    const rhythmGroup = within(session).getByRole('group', { name: 'Count toward a Rhythm' });
    const workoutOnly = within(rhythmGroup).getByRole('checkbox', { name: /Workout only/ });
    const rhythmSelect = within(rhythmGroup).getByRole('combobox', { name: 'Count toward a Rhythm' });
    expect(workoutOnly).toHaveProperty('checked', true);
    expect(rhythmSelect).toHaveProperty('disabled', true);
    await user.click(workoutOnly);
    workoutOnly.focus();
    await user.keyboard(' ');
    expect(workoutOnly).toHaveProperty('checked', true);
    expect(rhythmSelect).toHaveProperty('disabled', true);
    workoutOnly.focus();
    await user.keyboard(' ');
    expect(workoutOnly).toHaveProperty('checked', false);
    expect(rhythmSelect).toHaveProperty('disabled', false);
    await user.click(within(session).getByRole('button', { name: 'Finish & save' }));
    expect(within(session).getByRole('alert').textContent)
      .toBe('Choose a Rhythm or select Workout only before saving.');
    expect(state.changes.at(-1)?.workouts).toHaveLength(0);
    await user.selectOptions(rhythmSelect, 'health-strength-rhythm');
    expect(workoutOnly).toHaveProperty('checked', false);
    expect(state.changes.at(-1)?.guidedSessionDraft?.rhythmId).toBe('health-strength-rhythm');
    expect(state.changes.at(-1)?.guidedSessionDraft?.exercises[0]?.sets[0]?.status).toBe('performed');
    await user.click(within(session).getByRole('button', { name: 'Return to workout' }));
    await user.click(within(session).getByRole('button', { name: 'Finish & review' }));
    expect(within(session).getByRole('combobox', { name: 'Count toward a Rhythm' }))
      .toHaveProperty('value', 'health-strength-rhythm');
    expect(within(session).getByRole('checkbox', { name: /Workout only/ }))
      .toHaveProperty('checked', false);
    await user.click(within(session).getByRole('button', { name: 'Finish & save' }));

    expect(state.changes.at(-1)?.workouts).toHaveLength(1);
    expect(state.changes.at(-1)?.workouts[0]).toMatchObject({
      rhythmId: 'health-strength-rhythm',
      rhythmOccurrence: '2026-10-22',
      muscleIds: ['chest'],
      exercises: [{ sets: [{ status: 'performed', actualReps: 8 }] }]
    });
    expect(state.changes.at(-1)?.workouts[0]?.completionId).toBeTruthy();
    expect(state.changes.at(-1)?.guidedSessionDraft).toBeUndefined();
  });

  it('saves guided workouts directly when no Rhythms are eligible for the date', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.savedWorkouts = [{
      id: 'guided-workout-only-template',
      name: 'Workout only',
      muscleIds: ['chest'],
      sharedWith: [],
      exercises: [{
        id: 'guided-workout-only-bench',
        name: 'Bench Press',
        muscleIds: ['chest'],
        equipment: 'Barbell',
        loadMeaning: 'total',
        restDurationSeconds: 60,
        sets: [{
          id: 'guided-workout-only-set',
          targetReps: 8,
          targetLoad: { kind: 'external', meaning: 'total', value: 100, unit: 'lb' }
        }]
      }]
    }];
    const alreadyCompletedRhythm = strengthWorkoutRhythm(
      'already-completed-workout-rhythm',
      'Already completed today',
      { frequency: 'daily' }
    );
    const existingCompletion: DatedRhythmCompletion = {
      id: 'existing-guided-workout-completion',
      rhythmId: alreadyCompletedRhythm.rhythm.id,
      effectiveDate: '2026-10-22',
      localTime: '12:00',
      timeZone: 'UTC',
      completedAt: '2026-10-22T12:00:00.000Z',
      recordedAt: '2026-10-22T12:00:00.000Z'
    };
    const state = renderStatefulStrength(data, [alreadyCompletedRhythm], [existingCompletion]);
    startGuidedWorkoutFromChoice();
    const session = screen.getByRole('dialog', { name: 'Workout only' });
    await user.click(within(session).getByRole('button', { name: 'Log set 1' }));
    await user.click(within(session).getByRole('button', { name: 'Finish & review' }));

    const rhythmGroup = within(session).getByRole('group', { name: 'Count toward a Rhythm' });
    expect(within(rhythmGroup).queryByRole('combobox')).toBeNull();
    expect(within(rhythmGroup).getByText('Saving as a standalone workout')).toBeTruthy();
    expect(within(rhythmGroup).getByText('No Rhythm will be marked complete.')).toBeTruthy();
    expect(within(rhythmGroup).queryByRole('checkbox')).toBeNull();
    await user.click(within(session).getByRole('button', { name: 'Finish & save' }));

    const finished = state.changes.at(-1)!;
    expect(finished.workouts).toHaveLength(1);
    expect(finished.workouts[0]?.rhythmId).toBeUndefined();
    expect(finished.workouts[0]?.completionId).toBeUndefined();
    expect(screen.queryByRole('dialog', { name: 'Save without a Rhythm?' })).toBeNull();
  });

  it('keeps Saved Workout cards on full-width rows with one Workout action and template management', async () => {
    const data = createStrengthData();
    data.savedWorkouts = [
      {
        id: 'long-saved-card',
        name: 'A deliberately long saved workout title that wraps naturally',
        muscleIds: ['chest', 'back', 'biceps', 'triceps', 'shoulders', 'abs', 'quads', 'hamstrings', 'calves'],
        sharedWith: [],
        exercises: [{
          id: 'saved-card-exercise',
          name: 'Bench Press',
          muscleIds: ['chest'],
          equipment: 'Barbell',
          loadMeaning: 'total',
          restDurationSeconds: 180,
          sets: [{ id: 'saved-card-set-1', targetReps: 10 }, { id: 'saved-card-set-2', targetReps: 10 }, { id: 'saved-card-set-3', targetReps: 10 }]
        }]
      },
      {
        id: 'empty-saved-card',
        name: 'Exercise-free template',
        muscleIds: ['back', 'biceps'],
        sharedWith: []
      }
    ];
    const user = userEvent.setup();
    const { onChange } = renderStrength(data);
    const savedRegion = screen.getByRole('region', { name: 'My workouts' });
    const longCard = within(savedRegion)
      .getByRole('heading', { name: 'A deliberately long saved workout title that wraps naturally' })
      .closest('article')!;
    expect(longCard.classList.contains('strength-template')).toBe(true);
    expect(longCard.querySelector('.strength-template__content')).toBeTruthy();
    expect(within(longCard).getByText(strengthMuscleName('chest') + ' · Back · Biceps · Triceps · Shoulders · Abs · Quads · Hamstrings · Calves'))
      .toBeTruthy();
    expect(within(longCard).getByText('1 exercise · 3 sets')).toBeTruthy();
    expect(within(longCard).getByLabelText('Estimated duration: 19 minutes').textContent).toBe('19 min');
    expect(within(longCard).getAllByRole('button', { name: 'Workout' })).toHaveLength(1);
    expect(within(longCard).queryByRole('button', { name: /Start workout|Log workout/ })).toBeNull();
    expect(longCard.querySelector<HTMLDetailsElement>('.strength-template__menu')?.open).toBe(false);
    await user.click(longCard.querySelector('.strength-template__menu > summary')!);
    expect(within(longCard).getByRole('button', { name: 'Edit workout' })).toBeTruthy();
    expect(within(longCard).getByRole('button', { name: 'Duplicate workout' })).toBeTruthy();
    expect(within(longCard).getByRole('button', { name: 'Delete workout' })).toBeTruthy();
    expect([...longCard.querySelectorAll('.strength-template__menu-items button')]
      .map(button => button.textContent?.trim()))
      .toEqual(['Edit workout', 'Duplicate workout', 'Delete workout']);
    await user.click(within(longCard).getByRole('button', { name: 'Duplicate workout' }));
    expect(onChange).toHaveBeenCalledOnce();
    expect(onChange.mock.calls[0]?.[0].savedWorkouts).toHaveLength(3);
    expect(onChange.mock.calls[0]?.[0].savedWorkouts[2]?.name)
      .toBe('A deliberately long saved workout title that wraps naturally (copy)');
    expect(within(savedRegion).getByRole('status').textContent).toContain('duplicated.');

    const emptyCard = within(savedRegion).getByRole('heading', { name: 'Exercise-free template' }).closest('article')!;
    expect(within(emptyCard).getAllByRole('button', { name: 'Workout' })).toHaveLength(1);
    await user.click(within(emptyCard).getByRole('button', { name: 'Workout' }));
    const choices = screen.getByRole('dialog', { name: 'Exercise-free template' });
    expect(within(choices).queryByText(/Estimated duration/)).toBeNull();
    await user.click(within(choices).getByRole('button', { name: /Full workout/ }));
    const fallback = screen.getByRole('dialog', { name: 'Exercise-free template' });
    expect(within(fallback).getByText(/does not have a complete exercise plan/)).toBeTruthy();
    expect(within(fallback).getByRole('button', { name: /Muscle groups.*Back · Biceps/ })).toBeTruthy();
    expect(within(fallback).queryByLabelText(/Set/)).toBeNull();
    await user.click(within(fallback).getByRole('button', { name: 'Cancel' }));
  });

  it('shows estimated duration before a workout but omits it from the active session', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.savedWorkouts = [{
      id: 'duration-card-workout',
      name: 'Duration card workout',
      muscleIds: ['chest'],
      sharedWith: [],
      exercises: [{
        id: 'duration-card-exercise',
        name: 'Bench Press',
        muscleIds: ['chest'],
        equipment: 'Barbell',
        loadMeaning: 'total',
        restDurationSeconds: 180,
        sets: [
          { id: 'duration-card-set-1', targetReps: 8 },
          { id: 'duration-card-set-2', targetReps: 8 },
          { id: 'duration-card-set-3', targetReps: 8 }
        ]
      }]
    }];
    renderStatefulStrength(data);

    const card = within(screen.getByRole('region', { name: 'My workouts' }))
      .getByRole('heading', { name: 'Duration card workout' }).closest('article')!;
    expect(within(card).getByText('1 exercise · 3 sets')).toBeTruthy();
    expect(within(card).getByLabelText('Estimated duration: 19 minutes').textContent).toBe('19 min');

    await user.click(within(card).getByRole('button', { name: 'Workout' }));
    const choice = screen.getByRole('dialog', { name: 'Duration card workout' });
    expect(within(choice).getByText('Estimated duration: 19 minutes')).toBeTruthy();
    await user.click(within(choice).getByRole('button', { name: /Full workout/ }));
    const guided = screen.getByRole('dialog', { name: 'Duration card workout' });
    expect(within(guided).queryByText(/Estimated duration/)).toBeNull();
    expect(within(guided).getByRole('region', { name: 'Warmup timer' })).toBeTruthy();
    expect(within(guided).queryByRole('button', { name: 'Log set 1' })).toBeNull();
  });

  it('saves the default warmup, preserves a custom duration when disabled, and restores it while editing', async () => {
    const user = userEvent.setup();
    const { changes } = renderStatefulStrength();
    await user.click(screen.getByRole('button', { name: 'Add workout' }));
    const browser = screen.getByRole('dialog', { name: 'Add workout' });
    const plank = within(browser).getByRole('heading', { name: 'Plank' }).closest('article')!;
    await user.click(within(plank).getByRole('button', { name: 'Customize' }));

    let editor = screen.getByRole('dialog', { name: 'Create workout' });
    const includeWarmup = within(editor).getByRole('checkbox', { name: 'Include warmup' });
    const minutes = within(editor).getByRole('spinbutton', { name: 'Minutes' });
    expect(includeWarmup).toHaveProperty('checked', true);
    expect(minutes.getAttribute('aria-valuenow')).toBe('10');
    fireEvent.keyDown(minutes, { key: 'ArrowDown' });
    expect(minutes.getAttribute('aria-valuenow')).toBe('11');
    await user.click(includeWarmup);
    expect(includeWarmup).toHaveProperty('checked', false);
    expect(minutes.getAttribute('aria-disabled')).toBe('true');
    expect(minutes.getAttribute('tabindex')).toBe('-1');
    fireEvent.keyDown(minutes, { key: 'ArrowDown' });
    expect(minutes.getAttribute('aria-valuenow')).toBe('11');
    await user.click(includeWarmup);
    expect(minutes.getAttribute('aria-valuenow')).toBe('11');
    await user.click(within(editor).getByRole('button', { name: 'Save workout' }));

    const saved = changes.at(-1)?.savedWorkouts[0];
    expect(saved).toMatchObject({ includeWarmup: true, warmupDurationMinutes: 11 });
    const card = within(screen.getByRole('region', { name: 'My workouts' }))
      .getByRole('heading', { name: 'Plank' }).closest('article')!;
    expect(within(card).getByLabelText('Estimated duration: 14 minutes').textContent).toBe('14 min');

    await user.click(card.querySelector('.strength-template__menu > summary')!);
    await user.click(within(card).getByRole('button', { name: 'Edit workout' }));
    editor = screen.getByRole('dialog', { name: 'Edit saved workout' });
    expect(within(editor).getByRole('checkbox', { name: 'Include warmup' })).toHaveProperty('checked', true);
    expect(within(editor).getByRole('spinbutton', { name: 'Minutes' }).getAttribute('aria-valuenow')).toBe('11');
    expect(changes).toHaveLength(1);
  });

  it('opens legacy routines with the default warmup without persisting an edit', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.savedWorkouts = [{
      id: 'legacy-editor-routine',
      name: 'Legacy editor routine',
      muscleIds: ['chest'],
      sharedWith: [],
      exercises: [{
        id: 'legacy-editor-exercise',
        name: 'Bench Press',
        muscleIds: ['chest'],
        equipment: 'Barbell',
        loadMeaning: 'total',
        restDurationSeconds: 60,
        sets: [{ id: 'legacy-editor-set', targetReps: 8 }]
      }]
    }];
    const { onChange } = renderStrength(data);
    const card = within(screen.getByRole('region', { name: 'My workouts' }))
      .getByRole('heading', { name: 'Legacy editor routine' }).closest('article')!;
    await user.click(card.querySelector('.strength-template__menu > summary')!);
    await user.click(within(card).getByRole('button', { name: 'Edit workout' }));
    const editor = screen.getByRole('dialog', { name: 'Edit saved workout' });
    expect(within(editor).getByRole('checkbox', { name: 'Include warmup' })).toHaveProperty('checked', true);
    expect(within(editor).getByRole('spinbutton', { name: 'Minutes' }).getAttribute('aria-valuenow')).toBe('10');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('preserves a legacy routine’s explicit warmup choice and custom duration without saving on open', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.savedWorkouts = [{
      id: 'legacy-explicit-warmup-choice',
      name: 'Legacy explicit warmup choice',
      muscleIds: ['chest'],
      sharedWith: [],
      includeWarmup: false,
      warmupDurationMinutes: 7,
      exercises: [{
        id: 'legacy-explicit-exercise',
        name: 'Bench Press',
        muscleIds: ['chest'],
        equipment: 'Barbell',
        loadMeaning: 'total',
        restDurationSeconds: 60,
        sets: [{ id: 'legacy-explicit-set', targetReps: 8 }]
      }]
    }];
    const { onChange } = renderStrength(data);
    const card = within(screen.getByRole('region', { name: 'My workouts' }))
      .getByRole('heading', { name: 'Legacy explicit warmup choice' }).closest('article')!;
    await user.click(card.querySelector('.strength-template__menu > summary')!);
    await user.click(within(card).getByRole('button', { name: 'Edit workout' }));
    const editor = screen.getByRole('dialog', { name: 'Edit saved workout' });
    expect(within(editor).getByRole('checkbox', { name: 'Include warmup' })).toHaveProperty('checked', false);
    expect(within(editor).getByRole('spinbutton', { name: 'Minutes' }).getAttribute('aria-valuenow')).toBe('7');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('saves every suggestion with its editable load meaning and only declared supersets', async () => {
    const user = userEvent.setup();
    const { changes } = renderStatefulStrength();
    await user.click(screen.getByRole('button', { name: 'Add workout' }));

    for (const [index, suggestion] of strengthWorkoutSuggestions.entries()) {
      if (index > 0) await user.click(screen.getByRole('button', { name: 'Add workout' }));
      const picker = screen.getByRole('dialog', { name: 'Add workout' });
      const row = within(picker).getByRole('heading', { name: suggestion.name }).closest('article')!;
      await user.click(within(row).getByRole('button', { name: 'Customize' }));
      const editor = screen.getByRole('dialog', { name: 'Create workout' });
      expect(within(editor).getByText(/Estimated duration: \d+ minutes/)).toBeTruthy();
      expect(within(editor).queryByText('Set a load meaning for every exercise before saving this workout.')).toBeNull();
      await user.click(within(editor).getByRole('button', { name: 'Save workout' }));
      const saved = changes.at(-1)?.savedWorkouts.find(item => item.suggestionSourceId === suggestion.sourceId);
      expect(saved).toBeTruthy();
      expect(saved?.exercises?.every(exercise => exercise.loadMeaning !== undefined)).toBe(true);
      expect(saved?.exercises?.flatMap(exercise => exercise.sets).every(set => set.targetLoad === undefined)).toBe(true);
      expect(saved?.supersetGroups).toHaveLength(suggestion.sourceId === 'strength.power-abs' ? 1 : 0);
    }

    expect(changes).toHaveLength(strengthWorkoutSuggestions.length);
    expect(changes.at(-1)?.workouts).toHaveLength(0);
  });

  it('keeps pairing in the exercise overflow menu and summarizes repeated targets once', async () => {
    const user = userEvent.setup();
    const { changes } = renderStatefulStrength();
    await user.click(screen.getByRole('button', { name: 'Add workout' }));
    const picker = screen.getByRole('dialog', { name: 'Add workout' });
    const suggestion = strengthWorkoutSuggestions.find(item => item.sourceId === 'strength.arms-shoulders')!;
    await user.click(within(within(picker).getByRole('heading', { name: suggestion.name }).closest('article')!)
      .getByRole('button', { name: 'Customize' }));
    const editor = screen.getByRole('dialog', { name: 'Create workout' });
    const firstExercise = within(editor).getByRole('button', { name: /Edit Dumbbell Overhead Press/ });
    expect(firstExercise.textContent).toContain('Dumbbells · 3 × 10 reps · Rest 2:00');
    expect(editor.querySelector('.strength-exercises__pair')).toBeNull();
    expect(editor.querySelectorAll('.strength-exercises__superset-badge')).toHaveLength(0);

    const firstMenu = editor.querySelector('.strength-exercises__menu > summary')!;
    await user.click(firstMenu);
    await user.click(within(firstExercise.closest('li')!)
      .getByRole('button', { name: 'Pair with next' }));
    expect(editor.querySelectorAll('.strength-exercises__superset-badge')).toHaveLength(2);
    expect(editor.querySelectorAll('.strength-exercises__superset-controls')).toHaveLength(1);
    await user.click(editor.querySelector('.strength-exercises__menu > summary')!);
    await user.click(within(editor).getByRole('button', { name: 'Unpair Dumbbell Overhead Press and Incline Dumbbell Curl' }));
    expect(editor.querySelectorAll('.strength-exercises__superset-badge')).toHaveLength(0);
    expect(changes).toHaveLength(0);
  });

  it('renders the interactive body map and changes selected muscle by keyboard', async () => {
    const user = userEvent.setup();
    renderStrength();
    await user.click(screen.getByRole('tab', { name: /^Insights$/ }));

    expect(screen.getByRole('group', { name: 'Front muscle training status map' })).toBeTruthy();
    const map = screen.getByRole('group', { name: 'Front muscle training status map' }) as HTMLElement;
    const chest = within(map).getByRole('button', { name: 'Chest, Training status: No history' });
    chest.focus();
    await user.keyboard('{Enter}');
    expect(chest.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('heading', { name: 'Chest details' })).toBeTruthy();
    const muscleList = screen.getByRole('group', { name: 'Muscle training status' });
    const frontRows = within(muscleList).getAllByRole('button');
    expect(frontRows.map(row => row.querySelector('strong')?.textContent))
      .toEqual(['Chest', 'Biceps', 'Shoulders', 'Abs', 'Quads']);
    expect([...map.querySelectorAll<SVGPathElement>('[data-muscle]')].map(path => path.dataset.muscle).sort())
      .toEqual(['abs', 'biceps', 'chest', 'quads', 'shoulders']);
    expect(map.querySelector('[data-muscle="back"]')).toBeNull();
    expect(map.querySelector('[data-muscle="calves"]')).toBeNull();
    expect(map.querySelector('[data-muscle="chest"]')?.getAttribute('d'))
      .toContain('M81 89Q96 80');
    expect(map.querySelector('[data-muscle="abs"]')?.getAttribute('d'))
      .toContain('M89 139L107 137');
    expect(map.querySelector('[data-muscle="quads"]')?.getAttribute('d'))
      .toContain('M73 206L105 205');

    await user.click(screen.getByRole('button', { name: 'Back' }));
    const backMap = screen.getByRole('group', { name: 'Back muscle training status map' });
    const backRows = within(muscleList).getAllByRole('button');
    expect(backRows.map(row => row.querySelector('strong')?.textContent))
      .toEqual(['Back', 'Triceps', 'Shoulders', 'Hamstrings', 'Calves']);
    expect(backMap.querySelector('[data-muscle="chest"]')).toBeNull();
    expect(backMap.querySelector('[data-muscle="quads"]')).toBeNull();
    expect(backMap.querySelector('[data-muscle="back"]')?.getAttribute('d'))
      .toContain('M81 89L107 81L107 178');
    expect(backMap.querySelector('[data-muscle="hamstrings"]')?.getAttribute('d'))
      .toContain('M73 213L105 214');
    expect(backMap.querySelector('[data-muscle="calves"]')?.getAttribute('d'))
      .toContain('M79 284L100 279');
    const backRow = within(muscleList).getByRole('button', { name: /Back\. Training status: No history/ });
    expect(backRow.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('heading', { name: 'Back details' })).toBeTruthy();
    expect(backMap.querySelector('[data-muscle="back"]')?.getAttribute('aria-pressed')).toBe('true');

    await user.click(within(muscleList).getByRole('button', { name: /Shoulders\. Training status: No history/ }));
    await user.click(screen.getByRole('button', { name: 'Front' }));
    expect(screen.getByRole('heading', { name: 'Shoulders details' })).toBeTruthy();
    expect(within(muscleList).getByRole('button', { name: /Shoulders\. Training status: No history/ })
      .getAttribute('aria-pressed')).toBe('true');

    await user.click(screen.getByRole('button', { name: 'Back' }));
    const backCalvesPath = screen.getByRole('group', { name: 'Back muscle training status map' })
      .querySelector('[data-muscle="calves"]');
    if (!backCalvesPath) throw new Error('Back calves body-map path missing');
    await user.click(backCalvesPath);
    expect(screen.getByRole('heading', { name: 'Calves details' })).toBeTruthy();
    expect(within(muscleList).getByRole('button', { name: /Calves\. Training status: No history/ })
      .getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('group', { name: 'Back muscle training status map' })
      .querySelector('[data-muscle="calves"]')?.getAttribute('aria-pressed')).toBe('true');
    await user.click(screen.getByRole('button', { name: 'Front' }));
    expect(screen.getByRole('heading', { name: 'Chest details' })).toBeTruthy();
    expect(within(muscleList).getByRole('button', { name: /Chest\. Training status: No history/ })
      .getAttribute('aria-pressed')).toBe('true');
  });

  it('uses the same schedule statuses for the map and list on both body views', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.settings.muscleIntervals.chest = 7;
    data.settings.preferredRestDays.chest = 1;
    data.settings.muscleIntervals.back = 7;
    data.settings.muscleIntervals.biceps = 7;
    data.settings.muscleIntervals.abs = 3;
    data.settings.muscleIntervals.quads = 7;
    data.settings.muscleIntervals.calves = 3;
    data.workouts = [
      { id: 'chest-today', date: '2026-10-22', muscleIds: ['chest'] },
      { id: 'back-due', date: '2026-10-15', muscleIds: ['back'] },
      { id: 'biceps-overdue', date: '2026-10-13', muscleIds: ['biceps'] },
      { id: 'abs-overdue', date: '2026-10-18', muscleIds: ['abs'] },
      { id: 'quads-due', date: '2026-10-15', muscleIds: ['quads'] },
      { id: 'calves-overdue', date: '2026-10-18', muscleIds: ['calves'] }
    ];
    await renderStrength(data);
    await user.click(screen.getByRole('tab', { name: /^Insights$/ }));

    expect(screen.getByRole('list', { name: 'Training status legend' }).textContent)
      .toContain('On schedule');
    expect(screen.getByRole('list', { name: 'Training status legend' }).textContent)
      .toContain('No history');
    expect(screen.getByText('Schedule status only—not a medical assessment of recovery or safety.'))
      .toBeTruthy();

    const front = screen.getByRole('group', { name: 'Front muscle training status map' });
    const list = screen.getByRole('group', { name: 'Muscle training status' });
    const assertStatus = (map: HTMLElement, id: string, tone: string, label: RegExp) => {
      const path = map.querySelector(`[data-muscle="${id}"]`);
      expect(path?.getAttribute('data-status-tone')).toBe(tone);
      expect(path?.getAttribute('fill')).toBeNull();
      expect(within(list).getByRole('button', { name: label })
        .querySelector(`.strength-muscle-row__status--${tone}`)).toBeTruthy();
      return path as SVGPathElement;
    };

    const selectedChest = assertStatus(front, 'chest', 'current', /Chest\. Training status: On schedule/);
    expect(within(list).getByRole('button', { name: /Chest\. Training status: On schedule/ }).textContent)
      .toContain('Resting · ready in 2 days');
    assertStatus(front, 'biceps', 'overdue', /Biceps\. Training status: Overdue by 2 days/);
    assertStatus(front, 'abs', 'overdue', /Abs\. Training status: Overdue by 1 day/);
    assertStatus(front, 'quads', 'due', /Quads\. Training status: Due today/);
    assertStatus(front, 'shoulders', 'unavailable', /Shoulders\. Training status: No history/);

    await user.click(within(list).getByRole('button', { name: /Quads\. Training status: Due today/ }));
    expect(selectedChest.getAttribute('aria-pressed')).toBe('false');
    expect(front.querySelector('[data-muscle="quads"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(front.querySelector('[data-muscle="quads"]')?.getAttribute('data-status-tone')).toBe('due');

    await user.click(screen.getByRole('button', { name: 'Back' }));
    const back = screen.getByRole('group', { name: 'Back muscle training status map' });
    assertStatus(back, 'back', 'due', /Back\. Training status: Due today/);
    assertStatus(back, 'calves', 'overdue', /Calves\. Training status: Overdue by 1 day/);
    assertStatus(back, 'hamstrings', 'unavailable', /Hamstrings\. Training status: No history/);
    expect(back.querySelector('[data-muscle="chest"]')).toBeNull();
    expect(back.querySelector('[data-muscle="quads"]')).toBeNull();
  });

  it('shows compact Strength gauges and opens scoring details in a modal', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.workouts = [{ id: 'legacy-chest', date: '2026-10-21', muscleIds: ['chest'] }];
    renderStrength(data);
    await user.click(screen.getByRole('tab', { name: /^Insights$/ }));

    expect(screen.getByRole('heading', { name: 'Chest details' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Strength Health' })).toBeTruthy();
    const overallScores = document.querySelector('.strength-page > .fitness-score-summary') as HTMLElement;
    expect(overallScores.classList.contains('rhythm-history-view__score-card')).toBe(true);
    expect(within(overallScores).getByRole('img', { name: 'Strength Health: Not enough data' })).toBeTruthy();
    const measureToggle = within(overallScores).getByRole('button', {
      name: 'Show Strength Health Consistency and On Track breakdown'
    });
    expect(measureToggle.getAttribute('aria-expanded')).toBe('false');
    const measuresPanel = document.getElementById(measureToggle.getAttribute('aria-controls')!);
    expect(measuresPanel?.hidden).toBe(true);
    expect(within(overallScores).queryByRole('img', { name: 'Consistency: Score unavailable' })).toBeNull();
    await user.click(measureToggle);
    expect(measureToggle.getAttribute('aria-expanded')).toBe('true');
    expect(within(overallScores).getByRole('img', { name: 'Consistency: Score unavailable' })).toBeTruthy();
    expect(within(overallScores).getByRole('img', { name: 'On Track: Score unavailable' })).toBeTruthy();
    expect(within(overallScores).queryByText('No approved overall Strength Health aggregate is available.')).toBeNull();
    expect(screen.queryByText(/effective-dated settings/i)).toBeNull();

    const details = within(overallScores).getByRole('button', { name: 'Show Strength Health scoring details' });
    expect(details.getAttribute('aria-expanded')).toBe('false');
    await user.click(details);
    const dialog = screen.getByRole('dialog', { name: 'Strength Health details' });
    expect(dialog.classList.contains('dialog--phone-fullscreen')).toBe(true);
    const explanation = within(dialog).getByRole('region', { name: 'Strength Health scoring details' });
    expect(within(explanation).getByRole('img', { name: 'Strength Health: Not enough data' })).toBeTruthy();
    const breakdown = within(explanation).getByRole('region', { name: 'Strength Health scoring details score summary' });
    expect(within(breakdown).getByRole('img', { name: 'Consistency: Score unavailable' })).toBeTruthy();
    expect(within(breakdown).getByRole('img', { name: 'On Track: Score unavailable' })).toBeTruthy();
    expect(breakdown.querySelector('.rhythm-history-view__health-weight-score')).toBeNull();
    const scoringToggle = within(explanation)
      .getByRole('button', { name: 'How this Strength Foundation was scored' });
    expect(scoringToggle.getAttribute('aria-expanded')).toBe('false');
    await user.click(scoringToggle);
    expect(within(explanation).getByRole('heading', { name: 'How Health is calculated' })).toBeTruthy();
    expect(within(explanation).getByText('75%')).toBeTruthy();
    expect(within(explanation).getByText('25%')).toBeTruthy();
    expect(within(explanation).getByRole('heading', { name: 'How this Strength Foundation contributes' })).toBeTruthy();
    await user.click(within(explanation).getByRole('button', { name: 'How this Strength Foundation contributes' }));
    expect(within(explanation).getByRole('heading', { name: 'Linked Rhythms' })).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'About Strength scoring' }));
    const scoringDialog = screen.getByRole('dialog', { name: 'Strength scoring' });
    expect(within(scoringDialog).getByText(/Strength Health reflects eligible Strength-linked Rhythm scores/)).toBeTruthy();
    await user.click(within(scoringDialog).getByRole('button', { name: 'Close scoring explanation' }));
    await user.click(within(dialog).getByRole('button', { name: 'Close Health details' }));

    const settingsButtons = screen.getAllByRole('button', { name: 'Strength settings' });
    expect(settingsButtons).toHaveLength(1);
    expect(settingsButtons[0]?.getAttribute('aria-expanded')).toBe('false');
    await user.click(settingsButtons[0]!);
    expect(screen.getByRole('dialog', { name: 'Strength settings' })).toBeTruthy();
    expect(settingsButtons[0]?.getAttribute('aria-expanded')).toBe('true');
  });

  it('keeps the overall score once and shows actual measures in Fitness Health details', async () => {
    const user = userEvent.setup();
    render(
      <FitnessScoreSummary
        category="Strength"
        health={81.5}
        consistency={75}
        onTrack={100}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Show Strength Health scoring details' }));
    const details = screen.getByRole('region', { name: 'Strength Health scoring details' });
    const scores = within(details).getByRole('region', { name: 'Strength Health scoring details score summary' });
    expect(within(scores).getByRole('meter', { name: 'Strength Health score' }).getAttribute('aria-valuenow')).toBe('81.5');
    expect(within(scores).getByRole('meter', { name: 'Consistency score' }).getAttribute('aria-valuenow')).toBe('75');
    expect(within(scores).getByRole('meter', { name: 'On Track score' }).getAttribute('aria-valuenow')).toBe('100');
    expect(scores.querySelector('.rhythm-history-view__health-weight-score')).toBeNull();
    await user.click(within(details).getByRole('button', { name: 'How this Strength Foundation was scored' }));
    expect(within(details).getByRole('heading', { name: 'How Health is calculated' })).toBeTruthy();
  });

  it('keeps unavailable overall Strength Health separate from muscle On Track scores', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.settings.muscleIntervals.chest = 7;
    const configured = saveStrengthScoringSetup(data, '2026-09-01', '2026-09-01');
    configured.workouts = [
      confirmedWorkoutLog('2026-09-01', 'score-first-window'),
      confirmedWorkoutLog('2026-09-08', 'score-second-window'),
      confirmedWorkoutLog('2026-09-20', 'score-third-window')
    ];
    renderStrength(configured, 'recommended', null, undefined, false, '2026-09-28');
    await user.click(screen.getByRole('tab', { name: /^Insights$/ }));

    const overall = document.querySelector('.strength-page > .fitness-score-summary') as HTMLElement;
    expect(within(overall).getByRole('img', { name: 'Strength Health: Not enough data' })).toBeTruthy();
    expect(within(overall).getByRole('button', { name: 'Show Strength Health scoring details' })).toBeTruthy();
    const muscleList = screen.getByRole('group', { name: 'Muscle training status' });
    expect(within(muscleList).getByRole('button', { name: /Chest\. Training status: Overdue by 1 day/ })).toBeTruthy();
    const muscleDetail = document.querySelector('.strength-muscle-detail') as HTMLElement;
    expect(within(muscleDetail).queryByRole('meter')).toBeNull();
    expect(within(muscleDetail).queryByRole('button', { name: 'Show Strength Health scoring details' })).toBeNull();
    expect(within(muscleDetail).queryByRole('heading', { name: 'Consistency' })).toBeNull();
    expect(within(muscleDetail).queryByRole('heading', { name: 'On Track' })).toBeNull();
  });

  it('keeps Strength Health separate when muscle-grid scoring inputs change', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.settings.muscleIntervals.chest = 7;
    const configured = saveStrengthScoringSetup(data, '2026-09-01', '2026-09-01');
    configured.workouts = [
      confirmedWorkoutLog('2026-09-01', 'separate-first-window'),
      confirmedWorkoutLog('2026-09-08', 'separate-second-window'),
      confirmedWorkoutLog('2026-09-20', 'separate-third-window')
    ];
    const healthScore: CategoryScoreSelection = {
      foundationIds: ['health-strength'],
      eligibleFoundationIds: ['health-strength'],
      excludedFoundationIds: [],
      unresolvedFoundationIds: [],
      consistency: 40,
      onTrack: 100,
      health: 55
    };
    const view =     renderStrength(configured, 'recommended', null, undefined, false, '2026-09-28', healthScore);
    await user.click(screen.getByRole('tab', { name: /^Insights$/ }));
    const summary = document.querySelector('.strength-page > .fitness-score-summary') as HTMLElement;
    const healthMeter = within(summary).getByRole('meter', { name: 'Strength Health score' });
    const muscleList = screen.getByRole('group', { name: 'Muscle training status' });

    expect(healthMeter.getAttribute('aria-valuenow')).toBe('55');
    expect(within(muscleList).getByRole('button', { name: /Chest\. Training status: Overdue by 1 day/ })).toBeTruthy();

    const changedMuscleSetup = createStrengthData();
    view.rerender(
      <StrengthView
        data={changedMuscleSetup}
        healthScore={healthScore}
        rhythms={[{ rhythm: view.rhythm, mode: 'recommended' }]}
        evaluationDate="2026-09-28"
        onChange={view.onChange}
      />
    );
    expect(within(summary).getByRole('meter', { name: 'Strength Health score' }).getAttribute('aria-valuenow'))
      .toBe('55');
    expect(within(muscleList).getByRole('button', { name: /Chest\. Training status: No history/ })).toBeTruthy();
  });

  it('shows selected muscle details in full-width rows and updates them when selection changes', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.settings.muscleIntervals.chest = 7;
    data.settings.muscleIntervals.back = 14;
    data.settings.preferredRestDays.back = 2;
    data.workouts = [
      { id: 'legacy-chest', date: '2026-10-20', muscleIds: ['chest'] },
      { id: 'legacy-back', date: '2026-10-20', muscleIds: ['back'] }
    ];
    renderStrength(data);
    await user.click(screen.getByRole('tab', { name: /^Insights$/ }));

    const facts = document.querySelector('.strength-muscle-facts') as HTMLElement;
    expect(screen.getByRole('heading', { name: 'Chest details' })).toBeTruthy();
    expect(within(facts).getByText('Training interval')).toBeTruthy();
    expect(within(facts).getByText('Every 7 days')).toBeTruthy();
    expect(within(facts).getByText('Rest between workouts')).toBeTruthy();
    expect(within(facts).getByText('1 day')).toBeTruthy();
    expect(within(facts).getByText('Readiness')).toBeTruthy();
    expect(within(facts).getByText('Ready')).toBeTruthy();
    expect(within(facts).getByText('Last logged')).toBeTruthy();
    expect(within(facts).getByText('Oct 20, 2026')).toBeTruthy();
    expect(facts.querySelectorAll(':scope > div')).toHaveLength(4);

    const muscleDetail = document.querySelector('.strength-muscle-detail') as HTMLElement;
    expect(within(muscleDetail).queryByRole('meter')).toBeNull();
    expect(within(muscleDetail).queryByRole('button')).toBeNull();
    const muscleList = screen.getByRole('group', { name: 'Muscle training status' });
    expect(within(muscleList).getByRole('button', { name: /Chest\. Training status: On schedule/ })).toBeTruthy();
    expect(within(muscleList).getByRole('button', { name: /Chest\. Training status: On schedule/ }).textContent)
      .toContain('Next lift in 5d');

    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('heading', { name: 'Back details' })).toBeTruthy();
    expect(within(facts).getByText('Every 14 days')).toBeTruthy();
    expect(within(facts).getByText('2 days')).toBeTruthy();
    expect(within(facts).getByText('Ready tomorrow')).toBeTruthy();
    expect(within(facts).getByText('Oct 20, 2026')).toBeTruthy();
    expect(within(muscleList).getByRole('button', { name: /Back\. Training status: On schedule/ }).textContent)
      .toContain('Next lift in 12d');
    await user.click(within(muscleList).getByRole('button', { name: /Shoulders\. Training status: No history/ }));
    expect(screen.getByRole('heading', { name: 'Shoulders details' })).toBeTruthy();
    expect(within(facts).getAllByText('Not logged yet')).toHaveLength(2);
  });

  it('shows status colors, last-workout labels, and next due dates for synthetic workouts', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    for (const muscle of ['chest', 'triceps', 'back', 'biceps', 'shoulders'] as const) {
      data.settings.muscleIntervals[muscle] = 7;
    }
    const configured = saveStrengthScoringSetup(data, '2026-10-20', '2026-10-20');
    configured.workouts = [
      confirmedWorkoutLog('2026-10-22', 'today-chest-triceps', ['chest', 'triceps']),
      confirmedWorkoutLog('2026-10-15', 'due-today-back', ['back']),
      confirmedWorkoutLog('2026-10-14', 'overdue-biceps', ['biceps']),
      confirmedWorkoutLog('2026-09-22', 'zero-shoulders', ['shoulders'])
    ];
    const scores = selectStrengthMuscleScores(configured, '2026-10-22');
    expect(scores.find(score => score.id === 'chest')?.consistency).toBeNull();
    expect(scores.find(score => score.id === 'chest')?.onTrack).toBe(100);
    renderStrength(configured);
    await user.click(screen.getByRole('tab', { name: /^Insights$/ }));

    const muscleList = screen.getByRole('group', { name: 'Muscle training status' });
    const current = within(muscleList).getByRole('button', { name: /Chest\. Training status: On schedule/ });
    const frontNoLog = within(muscleList).getByRole('button', { name: /Abs\. Training status: No history/ });
    expect(current.textContent).toContain('Chest');
    expect(current.textContent).toContain('Today');
    expect(current.textContent).toContain('Next lift in 7d');
    expect(frontNoLog.textContent).toContain('No log yet');
    expect(frontNoLog.textContent).toContain('—');
    const overdue = within(muscleList).getByRole('button', { name: /Biceps\. Training status: Overdue by 1 day/ });
    expect(overdue.textContent).toContain('8d ago');
    expect(overdue.textContent).toContain('Overdue by 1d');

    await user.click(screen.getByRole('button', { name: 'Back' }));
    const due = within(muscleList).getByRole('button', { name: /Back\. Training status: Due today/ });
    const noLog = within(muscleList).getByRole('button', { name: /Hamstrings\. Training status: No history/ });
    expect(due.textContent).toContain('7d ago');
    expect(due.textContent).toContain('Due today');
    expect(noLog.textContent).toContain('No log yet');
    expect(noLog.textContent).toContain('—');
    expect(current.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe('Training status: On schedule');
    expect(due.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe('Training status: Due today');
    expect(overdue.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe('Training status: Overdue by 1 day');
    expect(noLog.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe('Training status: No history');
    expect(current.querySelector('.strength-muscle-row__status')?.classList.contains('strength-muscle-row__status--current'))
      .toBe(true);
    expect(due.querySelector('.strength-muscle-row__status')?.classList.contains('strength-muscle-row__status--due'))
      .toBe(true);
    expect(overdue.querySelector('.strength-muscle-row__status')?.classList.contains('strength-muscle-row__status--overdue'))
      .toBe(true);
    expect(noLog.querySelector('.strength-muscle-row__status')?.classList.contains('strength-muscle-row__status--unavailable'))
      .toBe(true);
    for (const row of [current, due, overdue, noLog]) {
      expect(row.querySelector('.strength-muscle-row__score')).toBeNull();
      expect(row.querySelector('.strength-muscle-row__track')).toBeNull();
      expect(row.querySelector('small')).toBeNull();
    }
    expect(screen.getAllByRole('button', { name: 'Show Strength Health scoring details' })).toHaveLength(1);
  });

  it('refreshes muscle timing after a workout is logged', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.settings.muscleIntervals.chest = 7;
    data.workouts = [{ id: 'previous-chest', date: '2026-10-15', muscleIds: ['chest'] }];
    const { changes } = renderStatefulStrength(data);
    await user.click(screen.getByRole('tab', { name: /^Insights$/ }));
    const muscleList = screen.getByRole('group', { name: 'Muscle training status' });
    const chest = within(muscleList).getByRole('button', { name: /Chest\. Training status: Due today/ });
    expect(chest.textContent).toContain('7d ago');
    expect(chest.textContent).toContain('Due today');

    await user.click(screen.getByRole('tab', { name: /^Workouts$/ }));
    await user.click(screen.getByRole('button', { name: 'Log workout' }));
    const dialog = screen.getByRole('dialog', { name: 'Log workout' });
    await user.click(within(dialog).getByRole('checkbox', { name: 'Chest' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save workout' }));
    await acknowledgeWorkoutOnly(user);

    expect(changes).toHaveLength(1);
    await user.click(screen.getByRole('tab', { name: /^Insights$/ }));
    const refreshedChest = within(muscleList).getByRole('button', { name: /Chest\. Training status: On schedule/ });
    expect(refreshedChest.textContent).toContain('Today');
    expect(refreshedChest.textContent).toContain('Next lift in 7d');
    expect(within(document.querySelector('.strength-muscle-facts') as HTMLElement)
      .getByText('Oct 22, 2026')).toBeTruthy();
  });

  it('updates diagram, list, and legend at local midnight and after returning from the background', () => {
    const previousTimezone = process.env.TZ;
    process.env.TZ = 'America/New_York';
    try {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-03-08T04:59:30.000Z'));
      const data = createStrengthData();
      data.settings.muscleIntervals.chest = 2;
      data.settings.preferredRestDays.chest = 1;
      data.workouts = [confirmedWorkoutLog('2026-03-06', 'midnight-chest', ['chest'])];

      function ClockStrength() {
        return (
          <StrengthView
            data={data}
            rhythms={[]}
            evaluationDate={localDateString(useCurrentInstant())}
            onChange={() => null}
          />
        );
      }

      render(<ClockStrength />);
      fireEvent.click(screen.getByRole('tab', { name: /^Insights$/ }));
      expectStrengthStatus('chest', 'Chest', 'current', 'On schedule');

      act(() => { vi.advanceTimersByTime(30_000); });
      expectStrengthStatus('chest', 'Chest', 'due', 'Due today');

      act(() => {
        vi.setSystemTime(new Date('2026-03-08T07:01:00.000Z'));
        window.dispatchEvent(new Event('focus'));
      });
      expectStrengthStatus('chest', 'Chest', 'due', 'Due today');

      act(() => {
        vi.setSystemTime(new Date('2026-03-09T04:05:00.000Z'));
        document.dispatchEvent(new Event('visibilitychange'));
      });
      expectStrengthStatus('chest', 'Chest', 'overdue', 'Overdue by 1 day');
    } finally {
      if (previousTimezone === undefined) delete process.env.TZ;
      else process.env.TZ = previousTimezone;
    }
  });

  it('updates Body insights immediately when workout history is synchronized', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.settings.muscleIntervals.chest = 7;
    const syncedHistory = [confirmedWorkoutLog('2026-10-15', 'synced-chest', ['chest'])];
    renderStatefulStrength(data, undefined, [], syncedHistory);
    await user.click(screen.getByRole('tab', { name: /^Insights$/ }));
    expectStrengthStatus('chest', 'Chest', 'unavailable', 'No history');

    await user.click(screen.getByRole('button', { name: 'Load workout history' }));
    expectStrengthStatus('chest', 'Chest', 'due', 'Due today');
  });

  it('recalculates Body insights after editing and deleting a qualifying workout', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.settings.muscleIntervals.chest = 7;
    data.workouts = [confirmedWorkoutLog('2026-10-15', 'editable-chest', ['chest'])];
    renderStatefulStrength(data);
    await user.click(screen.getByRole('tab', { name: /^Insights$/ }));
    expectStrengthStatus('chest', 'Chest', 'due', 'Due today');

    await user.click(screen.getByRole('tab', { name: /^Workouts$/ }));
    await user.click(screen.getByRole('button', { name: /View Custom workout, Oct 15, 2026/ }));
    let details = screen.getByRole('dialog', { name: 'Custom workout' });
    await user.click(within(details).getByRole('button', { name: 'Edit' }));
    const editor = screen.getByRole('dialog', { name: 'Edit workout log' });
    const dateInput = within(editor).getByLabelText('Workout date');
    await user.clear(dateInput);
    await user.type(dateInput, '2026-10-22');
    await user.click(within(editor).getByRole('button', { name: 'Save workout' }));

    await user.click(screen.getByRole('tab', { name: /^Insights$/ }));
    expectStrengthStatus('chest', 'Chest', 'current', 'On schedule');

    await user.click(screen.getByRole('tab', { name: /^Workouts$/ }));
    await user.click(screen.getByRole('button', { name: /View Custom workout, Oct 22, 2026/ }));
    details = screen.getByRole('dialog', { name: 'Custom workout' });
    await user.click(within(details).getByRole('button', { name: 'Delete' }));
    const confirmation = within(details).getByRole('alertdialog', { name: 'Delete this workout?' });
    await user.click(within(confirmation).getByRole('button', { name: 'Delete workout' }));

    await user.click(screen.getByRole('tab', { name: /^Insights$/ }));
    expectStrengthStatus('chest', 'Chest', 'unavailable', 'No history');
  });

  it('keeps muscle training statuses separate from unavailable Fitness Health', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.settings.muscleIntervals.chest = 1;
    data.workouts = [{ id: 'old-chest', date: '2026-10-01', muscleIds: ['chest'] }];
    renderStrength(data);
    await user.click(screen.getByRole('tab', { name: /^Insights$/ }));

    expect(screen.queryByRole('meter', { name: 'Strength training status score' })).toBeNull();
    const muscleList = screen.getByRole('group', { name: 'Muscle training status' });
    expect(within(muscleList).getByRole('button', { name: /Chest\. Training status: Overdue by 20 days/ })).toBeTruthy();
    expect(within(muscleList).getByRole('button', { name: /Abs\. Training status: No history/ })).toBeTruthy();
  });

  it('saves training goals with validation and returns focus to the opener on cancel', async () => {
    const user = userEvent.setup();
    const { onChange } = renderStrength();
    await user.click(screen.getByRole('tab', { name: /^Insights$/ }));
    const opener = document.querySelector('.strength-map-card .settings-icon-button') as HTMLElement;
    await user.click(opener);
    const dialog = screen.getByRole('dialog', { name: 'Strength settings' });
    await user.click(getSettingsMuscleSummary(dialog, 'Chest'));
    const chestInterval = within(dialog).getByRole('spinbutton', { name: 'Chest training interval in days' });
    const chestRest = within(dialog).getByRole('spinbutton', { name: 'Chest preferred rest days' });
    await user.clear(chestInterval);
    await user.type(chestInterval, '1');
    await user.clear(chestRest);
    await user.type(chestRest, '1');
    await user.click(within(dialog).getByRole('button', { name: 'Save settings' }));
    expect(within(dialog).getByRole('alert').textContent).toMatch(/interval must exceed/i);
    expect(onChange).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(document.activeElement).toBe(opener);
  });

  it('uses the same staged settings editor from the gear', async () => {
    const user = userEvent.setup();
    const { changes } = renderStatefulStrength();
    await user.click(screen.getByRole('tab', { name: /^Insights$/ }));
    const opener = document.querySelector('.strength-map-card .settings-icon-button') as HTMLElement;

    await user.click(opener);
    let dialog = screen.getByRole('dialog', { name: 'Strength settings' });
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Close Strength settings' }));
    expect(within(dialog).getByLabelText('Effective date')).toHaveProperty('value', '2026-10-22');
    expect(within(dialog).getByLabelText('Weight unit')).toHaveProperty('value', 'lb');
    expect(within(dialog).getByRole('heading', { name: 'Muscle groups' })).toBeTruthy();
    expect(within(dialog).getByText('Rest days guide recommendations. You can log anytime.')).toBeTruthy();
    expect(within(dialog).queryByText(/Tracking started/)).toBeNull();
    const chestRow = getSettingsMuscleSummary(dialog, 'Chest').closest('details')!;
    expect(chestRow.open).toBe(false);
    expect(getSettingsMuscleSummary(dialog, 'Chest').tagName).toBe('SUMMARY');
    expect(changes).toHaveLength(0);
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(changes).toHaveLength(0);

    await user.click(opener);
    dialog = screen.getByRole('dialog', { name: 'Strength settings' });
    fireEvent.change(within(dialog).getByLabelText('Effective date'), { target: { value: '2026-10-01' } });
    await user.selectOptions(within(dialog).getByLabelText('Weight unit'), 'kg');
    await user.click(within(dialog).getByRole('button', { name: 'Save settings' }));

    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      trackingStartDate: '2026-10-01',
      settings: { weightUnit: 'kg' },
      scoringSettingsHistory: [expect.objectContaining({ effectiveDate: '2026-10-01' })]
    });
  });

  it('keeps muscle edits through collapse and reopen, reflects summaries, and saves the open row values', async () => {
    const user = userEvent.setup();
    const { changes } = renderStatefulStrength();
    await user.click(screen.getByRole('tab', { name: /^Insights$/ }));
    const opener = document.querySelector('.strength-map-card .settings-icon-button') as HTMLElement;
    await user.click(opener);
    const dialog = screen.getByRole('dialog', { name: 'Strength settings' });
    const chestSummary = getSettingsMuscleSummary(dialog, 'Chest');
    const chestRow = chestSummary.closest('details')!;

    expect(chestRow.open).toBe(false);
    expect(chestSummary.tagName).toBe('SUMMARY');
    expect(chestSummary.textContent).toContain('Every 7 days');
    expect(chestSummary.textContent).toContain('1 rest day');
    await user.click(chestSummary);

    const interval = within(chestRow).getByRole('spinbutton', { name: 'Chest training interval in days' });
    const restDays = within(chestRow).getByRole('spinbutton', { name: 'Chest preferred rest days' });
    const betweenSets = within(chestRow).getByRole('combobox', { name: 'Chest rest between sets' });
    await user.clear(interval);
    await user.type(interval, '10');
    await user.clear(restDays);
    await user.type(restDays, '2');
    await user.selectOptions(betweenSets, 'custom');
    const customRest = within(chestRow).getByRole('spinbutton', { name: 'Chest custom rest between sets in seconds' });
    await user.clear(customRest);
    await user.type(customRest, '240');

    await user.click(chestSummary);
    expect(chestRow.open).toBe(false);
    expect(chestSummary.textContent).toContain('Every 10 days');
    expect(chestSummary.textContent).toContain('2 rest days');
    await user.click(chestSummary);
    expect(within(chestRow).getByRole('spinbutton', { name: 'Chest training interval in days' })).toHaveProperty('value', '10');
    expect(within(chestRow).getByRole('spinbutton', { name: 'Chest preferred rest days' })).toHaveProperty('value', '2');
    expect(within(chestRow).getByRole('combobox', { name: 'Chest rest between sets' })).toHaveProperty('value', 'custom');
    expect(within(chestRow).getByRole('spinbutton', { name: 'Chest custom rest between sets in seconds' })).toHaveProperty('value', '240');

    await user.click(within(dialog).getByRole('button', { name: 'Save settings' }));
    expect(changes).toHaveLength(1);
    expect(changes[0]?.settings).toMatchObject({
      muscleIntervals: { chest: 10 },
      preferredRestDays: { chest: 2 },
      betweenSetRestSeconds: { chest: 240 }
    });

    await user.click(opener);
    const cancelledDialog = screen.getByRole('dialog', { name: 'Strength settings' });
    expect(within(cancelledDialog).getByText('Tracking started Oct 22, 2026.')).toBeTruthy();
    await user.selectOptions(within(cancelledDialog).getByLabelText('Weight unit'), 'kg');
    await user.click(within(cancelledDialog).getByRole('button', { name: 'Cancel' }));
    expect(changes).toHaveLength(1);
  });

  it('edits per-muscle between-set preferences without changing saved workouts or history', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.savedWorkouts = [{
      id: 'preserved-workout',
      name: 'Existing Chest',
      muscleIds: ['chest'],
      sharedWith: [],
      exercises: [{
        id: 'preserved-exercise',
        name: 'Bench Press',
        muscleIds: ['chest'],
        equipment: 'Barbell',
        restDurationSeconds: 75,
        restDurationOverridden: true,
        sets: [{ id: 'preserved-set', targetReps: 8 }]
      }]
    }];
    data.workouts = [{ id: 'preserved-history', date: '2026-10-20', muscleIds: ['chest'] }];
    const savedWorkouts = structuredClone(data.savedWorkouts);
    const workouts = structuredClone(data.workouts);
    const { onChange } = renderStrength(data);

    await user.click(screen.getByRole('tab', { name: /^Insights$/ }));
    await user.click(document.querySelector('.strength-map-card .settings-icon-button') as HTMLElement);
    const dialog = screen.getByRole('dialog', { name: 'Strength settings' });
    await user.click(getSettingsMuscleSummary(dialog, 'Chest'));
    await user.click(getSettingsMuscleSummary(dialog, 'Abs'));
    const chestRest = within(dialog).getByRole('combobox', { name: 'Chest rest between sets' });
    const absRest = within(dialog).getByRole('combobox', { name: 'Abs rest between sets' });
    expect(chestRest).toHaveProperty('value', '180');
    expect(absRest).toHaveProperty('value', '120');

    await user.selectOptions(chestRest, 'custom');
    const customChest = within(dialog).getByRole('spinbutton', { name: 'Chest custom rest between sets in seconds' });
    await user.clear(customChest);
    await user.type(customChest, '240');
    await user.selectOptions(absRest, '90');
    await user.click(within(dialog).getByRole('button', { name: 'Save settings' }));

    expect(onChange).toHaveBeenCalledOnce();
    const next = onChange.mock.calls[0]![0];
    expect(next.settings.betweenSetRestSeconds).toMatchObject({ chest: 240, abs: 90 });
    expect(next.savedWorkouts).toEqual(savedWorkouts);
    expect(next.workouts).toEqual(workouts);
  });

  it('follows muscle defaults for new exercises until the user explicitly overrides rest', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.settings.betweenSetRestSeconds.chest = 240;
    const { changes } = renderStatefulStrength(data);
    await openCreateWorkout(user);
    const workoutDialog = screen.getByRole('dialog', { name: 'Create workout' });
    await user.type(within(workoutDialog).getByRole('textbox', { name: 'Workout name' }), 'Chest draft');
    await user.click(within(workoutDialog).getByRole('checkbox', { name: 'Chest' }));
    await user.click(within(workoutDialog).getByRole('button', { name: 'Add exercise' }));
    const exerciseDialog = screen.getByRole('dialog', { name: 'Add exercise' });
    await user.type(within(exerciseDialog).getByRole('textbox', { name: 'Exercise name' }), 'Press');
    await user.type(within(exerciseDialog).getByRole('textbox', { name: 'Equipment' }), 'Barbell');
    await user.click(within(exerciseDialog).getByRole('checkbox', { name: 'Chest' }));
    await user.selectOptions(within(exerciseDialog).getByLabelText('Load meaning'), 'total');
    expect(within(exerciseDialog).getByRole('combobox', { name: 'Rest duration' })).toHaveProperty('value', 'custom');
    expect(within(exerciseDialog).getByRole('spinbutton', { name: 'Custom rest duration in seconds' })).toHaveProperty('value', '240');

    await user.selectOptions(within(exerciseDialog).getByRole('combobox', { name: 'Rest duration' }), '90');
    await user.click(within(exerciseDialog).getByRole('checkbox', { name: 'Chest' }));
    await user.click(within(exerciseDialog).getByRole('checkbox', { name: 'Biceps' }));
    expect(within(exerciseDialog).getByRole('combobox', { name: 'Rest duration' })).toHaveProperty('value', '90');
    await user.type(within(exerciseDialog).getByRole('spinbutton', { name: 'Set 1 reps' }), '8');
    await user.click(within(exerciseDialog).getByRole('button', { name: 'Done' }));
    await user.click(within(workoutDialog).getByRole('button', { name: 'Save workout' }));
    expect(changes[0]?.savedWorkouts[0]?.exercises?.[0]).toMatchObject({
      restDurationSeconds: 90,
      restDurationOverridden: true,
      muscleIds: ['biceps']
    });
  });

  it('opens a linked workout log from a dispatched Rhythm request and restores focus on cancellation', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.savedWorkouts = [{
      id: 'rhythm-close-test',
      name: 'Close test workout',
      muscleIds: ['chest'],
      sharedWith: []
    }];
    const { onChange, opener } = renderStrength(data, 'recommended', null, undefined, true);
    const picker = await screen.findByRole('dialog', { name: 'Choose Recommended Workout' });
    expect(within(picker).getByRole('button', { name: 'Close recommended workout chooser' })).toBeTruthy();
    expect(within(picker).queryByRole('button', { name: 'Quick log' })).toBeNull();
    await user.click(within(picker).getByRole('button', { name: 'Choose workout' }));
    const quickLogChoice = await screen.findByRole('button', { name: /Quick log/ });
    const workoutChoice = quickLogChoice.closest('dialog')!;
    expect(within(workoutChoice).getByRole('button', { name: /Quick log/ })).toBeTruthy();
    await user.click(within(workoutChoice).getByRole('button', { name: /Quick log/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Close test workout' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    const returnedChoiceButton = await screen.findByRole('button', { name: /Quick log/ });
    const returnedChoice = returnedChoiceButton.closest('dialog')!;
    await user.click(within(returnedChoice).getByRole('button', { name: 'Cancel' }));
    const returnedPickerAfterLog = await screen.findByRole('dialog', { name: 'Choose Recommended Workout' });
    await user.click(within(returnedPickerAfterLog).getByRole('button', { name: 'Close recommended workout chooser' }));
    expect(onChange).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(opener);
  });

  it('shows compact saved workout summaries and preserves nested Rhythm workout choices', async () => {
    const data = createStrengthData();
    data.savedWorkouts = [
      { id: 'rhythm-pick-1', name: 'Chest plan', muscleIds: ['chest'], sharedWith: [] },
      {
        id: 'rhythm-pick-2',
        name: 'Back plan',
        muscleIds: ['back'],
        sharedWith: [],
        exercises: [{
          id: 'rhythm-pick-back-exercise',
          name: 'Row',
          muscleIds: ['back'],
          equipment: 'Dumbbell',
          restDurationSeconds: 60,
          sets: [{ id: 'rhythm-pick-back-set', targetReps: 8 }]
        }]
      },
      { id: 'rhythm-pick-3', name: 'Leg plan', muscleIds: ['quads'], sharedWith: [] },
      { id: 'rhythm-pick-4', name: 'Extra plan', muscleIds: ['calves'], sharedWith: [] }
    ];
    const user = userEvent.setup();
    const { onChange } = renderStrength(data, 'recommended', null, undefined, true);

    const picker = await screen.findByRole('dialog', { name: 'Choose Recommended Workout' });
    expect(picker.classList.contains('dialog--phone-fullscreen')).toBe(true);
    expect(picker.classList.contains('money-goal-dialog--scrollable-body')).toBe(true);
    const header = picker.querySelector<HTMLElement>('.money-goal-dialog__persistent-header')!;
    const scrollRegion = within(picker).getByRole('region', { name: 'Choose Recommended Workout content' });
    expect(header.contains(scrollRegion)).toBe(false);
    expect(within(header).getByRole('button', { name: 'Close recommended workout chooser' })).toBeTruthy();
    expect(within(picker).queryByText('Choose a current recommendation or use Quick log.')).toBeNull();
    expect(within(picker).queryByRole('button', { name: 'Quick log' })).toBeNull();
    expect(within(picker).queryByRole('button', { name: 'Cancel' })).toBeNull();
    expect(document.body.style.overflow).toBe('hidden');
    const recommendations = picker.querySelectorAll<HTMLElement>('.strength-rhythm-workout-choice');
    expect(recommendations).toHaveLength(4);
    Object.defineProperties(scrollRegion, {
      clientHeight: { configurable: true, value: 120 },
      scrollHeight: { configurable: true, value: 800 }
    });
    fireEvent.keyDown(scrollRegion, { key: 'End' });
    expect(scrollRegion.scrollTop).toBe(680);
    const backRecommendation = [...recommendations].find(card =>
      card.querySelector('h3')?.textContent === 'Back plan'
    )!;
    expect(within(backRecommendation).getByText(/1 exercise · 1 set/)).toBeTruthy();
    expect(within(backRecommendation).getByText('11 min')).toBeTruthy();
    expect(backRecommendation.querySelectorAll('p')).toHaveLength(2);
    expect(within(backRecommendation).getByRole('button', { name: 'Choose workout' })).toBeTruthy();
    await user.click(within(backRecommendation).getByRole('button', { name: 'Choose workout' }));

    const choiceDialog = await screen.findByRole('dialog', { name: 'Back plan' });
    expect(within(choiceDialog).getByRole('button', { name: /Full workout/ })).toBeTruthy();
    await user.click(within(choiceDialog).getByRole('button', { name: 'Cancel' }));
    const returnedPicker = await screen.findByRole('dialog', { name: 'Choose Recommended Workout' });
    expect(onChange).not.toHaveBeenCalled();
    const returnedBackPlan = [...returnedPicker.querySelectorAll<HTMLElement>('.strength-rhythm-workout-choice')]
      .find(card => card.querySelector('h3')?.textContent === 'Back plan')!;
    await user.click(within(returnedBackPlan).getByRole('button', { name: 'Choose workout' }));
    const reopenedChoice = await screen.findByRole('dialog', { name: 'Back plan' });
    await user.click(within(reopenedChoice).getByRole('button', { name: /Quick log/ }));

    const workoutDialog = await screen.findByRole('dialog', { name: 'Back plan' });
    expect(workoutDialog.classList.contains('dialog--phone-fullscreen')).toBe(true);
    await user.click(within(workoutDialog).getByRole('button', { name: 'Cancel' }));
    const returnedChoice = await screen.findByRole('dialog', { name: 'Back plan' });
    await user.click(within(returnedChoice).getByRole('button', { name: 'Cancel' }));
    const returnedPickerAfterLog = await screen.findByRole('dialog', { name: 'Choose Recommended Workout' });
    await user.click(within(returnedPickerAfterLog).getByRole('button', { name: 'Close recommended workout chooser' }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('keeps Close in the recommended chooser when no saved workouts qualify', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.savedWorkouts = [];
    renderStrength(data, 'recommended', null, undefined, true);

    const picker = await screen.findByRole('dialog', { name: 'Choose Recommended Workout' });
    expect(within(picker).getByRole('status').textContent).toBe('No recommended workouts are available right now.');
    expect(within(picker).getByRole('button', { name: 'Close recommended workout chooser' })).toBeTruthy();
    expect(within(picker).queryByRole('button', { name: 'Choose workout' })).toBeNull();
    expect(within(picker).queryByRole('button', { name: 'Quick log' })).toBeNull();
    expect(within(picker).queryByRole('button', { name: 'Cancel' })).toBeNull();

    await user.click(within(picker).getByRole('button', { name: 'Close recommended workout chooser' }));
    expect(screen.queryByRole('dialog', { name: 'Choose Recommended Workout' })).toBeNull();
  });

  it('preselects a contextual workout and lets the user edit the actual muscles trained', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.savedWorkouts = [{
      id: 'saved-upper',
      name: 'Upper Body',
      muscleIds: ['chest', 'back', 'biceps', 'triceps', 'shoulders'],
      sharedWith: []
    }];
    data.trackingStartDate = '2026-10-01';
    const { onChange } = renderStrength(data);
    const opener = screen.getByRole('button', { name: 'Workout' });
    await user.click(opener);
    const choices = screen.getByRole('dialog', { name: 'Upper Body' });
    expect(within(choices).getByText('How do you want to record this workout?')).toBeTruthy();
    expect(onChange).not.toHaveBeenCalled();
    await user.click(within(choices).getByRole('button', { name: /Quick log/ }));
    const dialog = screen.getByRole('dialog', { name: 'Upper Body' });
    expect(within(dialog).queryByLabelText('Saved workout (optional)')).toBeNull();
    expect(within(dialog).getByRole('button', { name: /Date.*Today, October 22/ })).toBeTruthy();
    const dateRow = within(dialog).getByRole('button', { name: /Date/ });
    await user.click(dateRow);
    let editor = screen.getByRole('dialog', { name: 'Choose workout date' });
    const workoutDate = within(editor).getByLabelText('Workout date');
    expect(workoutDate).toHaveProperty('value', '2026-10-22');
    expect(workoutDate).toHaveProperty('min', '2026-10-01');
    expect(workoutDate).toHaveProperty('max', '2026-10-22');
    fireEvent.change(workoutDate, { target: { value: '2026-10-23' } });
    expect(within(editor).getByRole('button', { name: 'Done' })).toHaveProperty('disabled', true);
    fireEvent.change(workoutDate, { target: { value: '2026-10-21' } });
    expect(within(dialog).getByRole('button', { name: /Date.*Yesterday, October 21/ })).toBeTruthy();
    await user.click(within(editor).getByRole('button', { name: 'Done' }));
    expect(within(dialog).getByRole('button', { name: /Date.*Yesterday, October 21/ })).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: /Date/ }));
    editor = screen.getByRole('dialog', { name: 'Choose workout date' });
    fireEvent.change(within(editor).getByLabelText('Workout date'), { target: { value: '2026-10-20' } });
    await user.click(within(editor).getByRole('button', { name: 'Done' }));
    expect(within(dialog).getByRole('button', { name: /Date.*Tuesday, October 20/ })).toBeTruthy();
    expect(onChange).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: /Muscle groups/ }));
    editor = screen.getByRole('dialog', { name: 'Choose muscle groups' });
    expect(within(editor).getByRole('group', { name: 'Muscle groups' })).toBeTruthy();
    expect(within(dialog).queryByLabelText('Notes')).toBeNull();
    expect(within(dialog).queryByLabelText(/Set/)).toBeNull();
    for (const muscle of ['Chest', 'Back', 'Biceps', 'Triceps', 'Shoulders']) {
      expect(within(editor).getByRole('checkbox', { name: muscle })).toHaveProperty('checked', true);
    }
    expect(within(editor).getAllByRole('checkbox')).toHaveLength(9);
    for (const muscle of ['Chest', 'Back', 'Biceps', 'Triceps', 'Shoulders']) {
      await user.click(within(editor).getByRole('checkbox', { name: muscle }));
    }
    expect(within(editor).getByRole('button', { name: 'Apply' })).toHaveProperty('disabled', true);
    expect(within(editor).getByRole('status').textContent).toBe('Select at least one muscle group to apply.');
    for (const muscle of ['Chest', 'Back', 'Biceps', 'Triceps', 'Shoulders']) {
      await user.click(within(editor).getByRole('checkbox', { name: muscle }));
    }
    await user.click(within(editor).getByRole('checkbox', { name: 'Chest' }));
    await user.click(within(editor).getByRole('checkbox', { name: 'Back' }));
    await user.click(within(editor).getByRole('checkbox', { name: 'Abs' }));
    const triceps = within(editor).getByRole('checkbox', { name: 'Triceps' });
    triceps.focus();
    await user.keyboard(' ');
    expect(triceps).toHaveProperty('checked', false);
    expect(within(editor).getByRole('checkbox', { name: 'Abs' })).toHaveProperty('checked', true);
    expect(within(editor).getByRole('button', { name: 'Apply' })).toHaveProperty('disabled', false);
    await user.click(within(editor).getByRole('button', { name: 'Apply' }));
    expect(within(dialog).getByRole('button', { name: /Muscle groups.*Biceps · Shoulders · Abs/ })).toBeTruthy();

    expect(onChange).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Save workout' }));
    await acknowledgeWorkoutOnly(user);
    const saved = onChange.mock.calls[0]?.[0];
    expect(onChange).toHaveBeenCalledOnce();
    expect(saved?.workouts[0]).toMatchObject({
      savedWorkoutId: 'saved-upper',
      workoutName: 'Upper Body',
      muscleIds: ['biceps', 'shoulders', 'abs'],
      date: '2026-10-20'
    });
    expect(saved?.workouts[0]?.notes).toBeUndefined();
    expect(saved?.workouts[0]?.exercises).toBeUndefined();
    expect(saved?.savedWorkouts[0]?.muscleIds).toEqual(['chest', 'back', 'biceps', 'triceps', 'shoulders']);
    expect(data.savedWorkouts[0]?.muscleIds).toEqual(['chest', 'back', 'biceps', 'triceps', 'shoulders']);
  });

  it('discards date and muscle-picker edits when either editor or Quick log is canceled', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.savedWorkouts = [{
      id: 'saved-upper',
      name: 'Upper Body',
      muscleIds: ['chest', 'back'],
      sharedWith: []
    }];
    const { onChange } = renderStrength(data);
    const openQuickLog = async () => {
      await user.click(screen.getByRole('button', { name: 'Workout' }));
      await user.click(within(screen.getByRole('dialog', { name: 'Upper Body' }))
        .getByRole('button', { name: /Quick log/ }));
      return screen.getByRole('dialog', { name: 'Upper Body' });
    };

    let dialog = await openQuickLog();
    await user.click(within(dialog).getByRole('button', { name: /Date/ }));
    let editor = screen.getByRole('dialog', { name: 'Choose workout date' });
    fireEvent.change(within(editor).getByLabelText('Workout date'), { target: { value: '2026-10-20' } });
    await user.click(within(editor).getByRole('button', { name: 'Cancel' }));
    expect(within(dialog).getByRole('button', { name: /Date.*Today, October 22/ })).toBeTruthy();

    await user.click(within(dialog).getByRole('button', { name: /Muscle groups/ }));
    editor = screen.getByRole('dialog', { name: 'Choose muscle groups' });
    await user.click(within(editor).getByRole('checkbox', { name: 'Chest' }));
    await user.click(within(editor).getByRole('button', { name: 'Cancel' }));
    expect(within(dialog).getByRole('button', { name: /Muscle groups.*Chest · Back/ })).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(onChange).not.toHaveBeenCalled();

    dialog = await openQuickLog();
    expect(within(dialog).getByRole('button', { name: /Date.*Today, October 22/ })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: /Muscle groups.*Chest · Back/ })).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('keeps a specific Strength Rhythm linked when its workout selection is adjusted', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.savedWorkouts = [{
      id: 'saved-upper',
      name: 'Upper Body',
      muscleIds: ['chest', 'back', 'biceps', 'triceps', 'shoulders'],
      sharedWith: []
    }];
    const { onChange, rhythm } = renderStrength(data, 'specific', null, 'saved-upper', true);
    const choice = await screen.findByRole('dialog', { name: 'Upper Body' });
    await user.click(within(choice).getByRole('button', { name: /Quick log/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Upper Body' });
    const rhythmSelect = within(dialog).getByRole('combobox', { name: 'Link to a Rhythm (optional)' });
    expect(rhythmSelect).toHaveProperty('value', rhythm.id);
    expect(within(dialog).getByText('Also records a completion for Strength training.')).toBeTruthy();
    expect(within(dialog).getByText('Upper Body')).toBeTruthy();
    expect(within(dialog).queryByLabelText('Saved workout (optional)')).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: /Muscle groups/ }));
    const muscleEditor = screen.getByRole('dialog', { name: 'Choose muscle groups' });
    await user.click(within(muscleEditor).getByRole('checkbox', { name: 'Chest' }));
    await user.click(within(muscleEditor).getByRole('button', { name: 'Apply' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save workout' }));
    expect(onChange.mock.calls[0]?.[0].workouts[0]).toMatchObject({
      savedWorkoutId: 'saved-upper',
      muscleIds: ['back', 'biceps', 'triceps', 'shoulders'],
      rhythmId: rhythm.id,
      rhythmOccurrence: '2026-10-22'
    });
    expect(onChange.mock.calls[0]?.[0].workouts[0]?.completionId).toBeTruthy();
  });

  it('edits only the logged muscle snapshot and preserves the template and other history rows', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.savedWorkouts = [{
      id: 'saved-upper',
      name: 'Upper Body',
      muscleIds: ['chest', 'back', 'shoulders'],
      sharedWith: []
    }];
    data.workouts = [
      { id: 'edit-this-log', date: '2026-10-22', muscleIds: ['chest'], savedWorkoutId: 'saved-upper', workoutName: 'Upper Body' },
      { id: 'keep-this-log', date: '2026-10-21', muscleIds: ['abs'], savedWorkoutId: 'saved-upper', workoutName: 'Upper Body' }
    ];
    const { onChange } = renderStrength(data);
    const row = screen.getByRole('button', { name: /View Upper Body, Oct 22, 2026/ });
    await user.click(row);
    const details = screen.getByRole('dialog', { name: 'Upper Body' });
    await user.click(within(details).getByRole('button', { name: 'Edit' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit workout log' });
    expect(within(dialog).getByRole('checkbox', { name: 'Chest' })).toHaveProperty('checked', true);
    expect(within(dialog).getByRole('checkbox', { name: 'Back' })).toHaveProperty('checked', false);
    await user.click(within(dialog).getByRole('checkbox', { name: 'Chest' }));
    await user.click(within(dialog).getByText('Abs'));
    await user.click(within(dialog).getByRole('button', { name: 'Save workout' }));

    const saved = onChange.mock.calls[0]?.[0];
    expect(saved?.workouts).toEqual([
      expect.objectContaining({ id: 'edit-this-log', muscleIds: ['abs'], savedWorkoutId: 'saved-upper' }),
      data.workouts[1]
    ]);
    expect(saved?.savedWorkouts[0]?.muscleIds).toEqual(['chest', 'back', 'shoulders']);
  });

  it('provides keyboard-accessible Strength tabs and an empty History state with correct counts', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    const template: StrengthSavedWorkout = {
      id: 'tab-state-template',
      name: 'Tab state',
      muscleIds: ['chest'],
      sharedWith: [],
      includeWarmup: false,
      exercises: [{
        id: 'tab-state-exercise',
        name: 'Bench Press',
        muscleIds: ['chest'],
        equipment: 'Barbell',
        restDurationSeconds: 180,
        sets: [{ id: 'tab-state-set', targetReps: 8, targetLoad: { kind: 'external', meaning: 'total', value: 100, unit: 'lb' } }]
      }]
    };
    const draft = createStrengthGuidedSession(template, {
      id: 'tab-state-session',
      date: '2026-10-30',
      startedAt: '2026-10-30T12:00:00.000Z',
      timeZone: 'UTC'
    });
    expect(draft.valid).toBe(true);
    if (!draft.valid) return;
    data.guidedSessionDraft = draft.session;
    renderFoundationStrength(data);
    expect(screen.getByRole('heading', { name: 'Strength Health' }).tagName).toBe('H3');
    expect(screen.queryByRole('heading', { name: 'Your body, at a glance' })).toBeNull();
    const banner = screen.getByRole('complementary', { name: 'Workout in progress' });
    expect(within(banner).getByText('Tab state')).toBeTruthy();
    expect(within(banner).getByText('Workout in progress').classList.contains('fitness-session-resume-banner__status'))
      .toBe(true);
    expect(within(banner).getByText('Pick up where you left off.')).toBeTruthy();
    expect(within(banner).queryByText(/confirmed sets are saved/)).toBeNull();
    expect(within(banner).getByRole('button', { name: 'Resume' })).toBeTruthy();
    const sectionTabs = screen.getByRole('tablist', { name: 'Strength sections' });
    const workoutsSection = within(sectionTabs).getByRole('tab', { name: 'Workouts' });
    const insightsSection = within(sectionTabs).getByRole('tab', { name: 'Insights' });
    const rhythmsSection = within(sectionTabs).getByRole('tab', { name: 'Rhythms' });
    expect([...sectionTabs.querySelectorAll('[role="tab"]')].map(tab => tab.textContent?.trim()))
      .toEqual(['Insights', 'Workouts', 'Rhythms']);
    expect(insightsSection.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tabpanel', { name: 'Insights' }).hidden).toBe(false);
    expect(document.getElementById('strength-panel-body')?.hidden).toBe(false);

    insightsSection.focus();
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(workoutsSection);
    expect(workoutsSection.getAttribute('aria-selected')).toBe('true');
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(rhythmsSection);
    expect(rhythmsSection.getAttribute('aria-selected')).toBe('true');
    await user.keyboard('{Home}');
    expect(document.activeElement).toBe(insightsSection);
    expect(insightsSection.getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByRole('heading', { name: 'Body overview' })).toBeNull();
    const bodyInsights = screen.getByRole('region', { name: 'Body insights' });
    expect(within(bodyInsights).getByText('See which muscles you’ve trained and what’s ready next.')).toBeTruthy();
    expect(within(bodyInsights).getByText('Your linked Rhythms determine Strength Health.')).toBeTruthy();
    expect(within(bodyInsights).getByRole('button', { name: 'Strength settings' })).toBeTruthy();
    expect(within(bodyInsights).getByRole('group', { name: 'Body map view' })).toBeTruthy();
    expect(within(bodyInsights).getByRole('group', { name: 'Muscle training status' })).toBeTruthy();
    expect(within(bodyInsights).queryByRole('heading', { name: 'Your body, at a glance' })).toBeNull();
    expect(screen.queryByRole('meter', { name: 'Strength training status score' })).toBeNull();
    await user.keyboard('{End}');
    expect(document.activeElement).toBe(rhythmsSection);
    expect(rhythmsSection.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tabpanel', { name: 'Rhythms' }).hidden).toBe(false);
    await user.keyboard('{Home}');
    expect(document.activeElement).toBe(insightsSection);
    expect(insightsSection.getAttribute('aria-selected')).toBe('true');
    await user.click(workoutsSection);
    expect(workoutsSection.getAttribute('aria-selected')).toBe('true');

    expect(within(banner).getByRole('button', { name: 'Resume' })).toBeTruthy();
    expect(data.guidedSessionDraft).toEqual(draft.session);
    expect(screen.getByRole('region', { name: 'My workouts' })).toBeTruthy();
    expect(screen.getByText('Your routines, ready when you are.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Log workout' })).toBeTruthy();
    const historyRegion = screen.getByRole('region', { name: 'History' });
    expect(within(historyRegion).getByRole('heading', { name: 'History' })).toBeTruthy();
    expect(within(historyRegion).getByText('Your completed workouts.')).toBeTruthy();
    expect(within(historyRegion).getByRole('button', { name: 'Log workout' })).toBeTruthy();
    expect(screen.getByText('No workouts recorded yet.')).toBeTruthy();
    expect(within(historyRegion).queryByRole('button', { name: 'View all' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Quick log' })).toBeNull();
    expect(screen.queryByText('Record a workout you already completed.')).toBeNull();
    expect(screen.queryByRole('tablist', { name: 'Strength workouts' })).toBeNull();
  });

  it('keeps linked Rhythm actions and association editing in the shared Foundation presentation', async () => {
    const user = userEvent.setup();
    const linkedRhythm = {
      ...todayRhythms[0]!,
      id: 'user-rhythm-00000000-0000-4000-8000-000000000001',
      title: 'Strength connection',
      categoryIds: ['health'] as CategoryId[],
      primaryFoundationId: 'health-strength',
      secondaryFoundationIds: []
    };
    const otherHealthRhythm = {
      ...todayRhythms[1]!,
      id: 'user-rhythm-00000000-0000-4000-8000-000000000002',
      title: 'Cardio connection',
      categoryIds: ['health'] as CategoryId[],
      primaryFoundationId: 'health-cardio',
      secondaryFoundationIds: []
    };
    const onAddLinkedRhythm = vi.fn();
    const onSaveFoundationAssociations = vi.fn(() => null);
    const onTend = vi.fn();
    const onRhythmHistory = vi.fn();
    const onChange = vi.fn(() => null);

    render(
      <StrengthView
        data={createStrengthData()}
        rhythms={[
          { rhythm: linkedRhythm, mode: 'recommended' },
          { rhythm: otherHealthRhythm, mode: 'recommended' }
        ]}
        evaluationDate="2026-10-22"
        onChange={onChange}
        onAddLinkedRhythm={onAddLinkedRhythm}
        onSaveFoundationAssociations={onSaveFoundationAssociations}
        onTend={onTend}
        onRhythmHistory={onRhythmHistory}
      />
    );

    const sectionTabs = screen.getByRole('tablist', { name: 'Strength sections' });
    const workoutsTab = within(sectionTabs).getByRole('tab', { name: 'Workouts' });
    workoutsTab.focus();
    await user.keyboard('{ArrowRight}');
    const rhythmsTab = within(sectionTabs).getByRole('tab', { name: 'Rhythms' });
    expect(document.activeElement).toBe(rhythmsTab);
    expect(rhythmsTab.getAttribute('aria-selected')).toBe('true');

    expect(screen.getByRole('heading', { name: 'Linked Rhythms · 1' })).toBeTruthy();
    const linkedRhythmsHeading = screen.getByRole('heading', { name: 'Linked Rhythms · 1' });
    const linkedRhythmsHeader = linkedRhythmsHeading.closest('.strength-section-heading');
    expect(linkedRhythmsHeader?.querySelector('.strength-section-heading__subtitle')?.textContent)
      .toBe('Your routines for building strength.');
    expect(linkedRhythmsHeader?.querySelector('.strength-linked-rhythms-count')?.textContent).toBe('1');
    expect([...linkedRhythmsHeader!.querySelectorAll('.strength-section-heading__actions button')]
      .map(button => button.textContent?.trim())).toEqual(['Manage links', 'Add Rhythm']);
    expect(screen.getByText('Strength connection')).toBeTruthy();
    const logButton = screen.getByRole('button', { name: 'Log workout Strength connection' });
    await user.click(logButton);
    expect(onTend).toHaveBeenCalledWith('user-rhythm-00000000-0000-4000-8000-000000000001', expect.anything());
    await user.click(screen.getByRole('button', { name: /View scores and history for Strength connection/ }));
    expect(onRhythmHistory).toHaveBeenCalledWith(linkedRhythm.id, expect.anything());
    await user.click(screen.getByRole('button', { name: 'Add Rhythm' }));
    expect(onAddLinkedRhythm).toHaveBeenCalledWith('health-strength', expect.anything());

    await user.click(screen.getByRole('button', { name: 'Manage links' }));
    const dialog = screen.getByRole('dialog', { name: 'Linked Rhythms' });
    await user.click(within(dialog).getByRole('checkbox', { name: /Cardio connection/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(onSaveFoundationAssociations).toHaveBeenCalledWith('health-strength', [
      { rhythmId: 'user-rhythm-00000000-0000-4000-8000-000000000001', linked: true },
      { rhythmId: 'user-rhythm-00000000-0000-4000-8000-000000000002', linked: true }
    ]);
  });

  it('shows a card for an empty Strength Rhythm list', async () => {
    const user = userEvent.setup();
    render(
      <StrengthView
        data={createStrengthData()}
        rhythms={[]}
        evaluationDate="2026-10-22"
        onChange={() => null}
      />
    );

    await user.click(screen.getByRole('tab', { name: 'Rhythms' }));
    const emptyState = screen.getByText('No Rhythms are linked to Strength yet.').parentElement;
    expect(emptyState?.classList.contains('strength-rhythms-empty')).toBe(true);
    expect(emptyState?.closest<HTMLElement>('.strength-section-panel')?.hidden).toBe(false);
  });

  it('shows the latest three workouts and opens the complete history on View all', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.workouts = [
      ...Array.from({ length: 12 }, (_, index) => ({
        id: `jan-${String(index).padStart(2, '0')}`,
        date: `2026-01-${String(31 - index).padStart(2, '0')}`,
        muscleIds: ['chest'] as ('chest')[],
        ...(index === 0 ? {
          workoutName: 'An exceptionally long workout name that should wrap naturally without truncation',
          notes: 'A full note that remains available in the details view. '.repeat(8)
        } : { workoutName: 'January session' })
      })),
      ...Array.from({ length: 10 }, (_, index) => ({
        id: `dec-${String(index).padStart(2, '0')}`,
        date: `2025-12-${String(31 - index).padStart(2, '0')}`,
        muscleIds: ['back'] as ('back')[],
        workoutName: 'December session'
      })),
      ...Array.from({ length: 3 }, (_, index) => ({
        id: `nov-${String(index).padStart(2, '0')}`,
        date: `2025-11-${String(30 - index).padStart(2, '0')}`,
        muscleIds: ['abs'] as ('abs')[],
        workoutName: 'November session'
      }))
    ];
    renderStrength(data);
    const historyRegion = screen.getByRole('region', { name: 'History' });
    expect(within(historyRegion).getByText('Your completed workouts.')).toBeTruthy();
    expect(within(historyRegion).getByRole('button', { name: 'Log workout' })).toBeTruthy();
    expect(within(historyRegion).queryByText('Review your past workouts and the muscle groups you trained.')).toBeNull();
    expect(within(historyRegion).queryByText(/^\d+ workouts? logged$/)).toBeNull();
    expect(historyRegion.querySelectorAll('.strength-history-row')).toHaveLength(3);
    expect(within(historyRegion).getByRole('button', { name: /View An exceptionally long workout name/ })
      .closest('li')?.classList.contains('strength-history-card')).toBe(true);
    const januaryHeading = within(historyRegion).getByRole('heading', { name: 'January 2026' });
    expect(within(historyRegion).getAllByRole('heading', { name: 'January 2026' })).toHaveLength(1);
    expect(januaryHeading.nextElementSibling?.tagName).toBe('OL');
    expect((januaryHeading.nextElementSibling as HTMLElement).querySelector('button')?.getAttribute('aria-label'))
      .toMatch(/^View /);
    expect(within(historyRegion).queryByRole('heading', { name: 'December 2025' })).toBeNull();
    expect(historyRegion.querySelector('.strength-history')?.nextElementSibling?.classList)
      .toContain('strength-history-page__actions');
    await user.click(within(historyRegion).getByRole('button', { name: 'View all' }));
    const allHistory = screen.getByRole('region', { name: 'History' });
    expect(allHistory.querySelectorAll('.strength-history-row')).toHaveLength(25);
    expect(within(allHistory).getByRole('heading', { name: 'December 2025' })).toBeTruthy();
    expect(within(allHistory).getByRole('heading', { name: 'November 2025' })).toBeTruthy();
    expect(within(allHistory).getByRole('button', { name: 'Back to Workouts' })).toBeTruthy();
    const firstRow = within(allHistory).getByRole('button', { name: /exceptionally long workout name/ });
    await user.click(firstRow);
    const details = screen.getByRole('dialog', { name: /exceptionally long workout name/ });
    expect(within(details).getByText(/full note that remains available in the details view/)).toBeTruthy();
    expect(within(details).getByText('Chest')).toBeTruthy();
    await user.click(within(details).getByRole('button', { name: 'Close workout details' }));
    expect(document.activeElement).toBe(firstRow);
  });

  it('uses the logged muscle snapshot in History even when its saved template has changed', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.savedWorkouts = [{
      id: 'template-edited-after-log',
      name: 'Upper Body',
      muscleIds: ['quads'],
      sharedWith: []
    }];
    data.workouts = [{
      id: 'historical-snapshot',
      date: '2026-10-22',
      muscleIds: ['chest', 'back'],
      savedWorkoutId: 'template-edited-after-log',
      workoutName: 'Upper Body',
      startedAt: '2026-10-22T13:15:00.000Z',
      finishedAt: '2026-10-22T14:00:00.000Z',
      timeZone: 'America/New_York'
    }];
    renderStrength(data);
    const row = screen.getByRole('button', { name: 'View Upper Body, Oct 22, 2026' });
    expect(within(row).getByText('Upper Body')).toBeTruthy();
    expect(within(row).getByText('Oct 22, 2026')).toBeTruthy();
    expect(within(row).queryByText('Chest · Back')).toBeNull();
    expect(row.textContent).not.toContain('Quads');
    await user.click(row);
    const details = screen.getByRole('dialog', { name: 'Upper Body' });
    expect(within(details).getByText('Chest · Back')).toBeTruthy();
    expect(within(details).queryByText('Quads')).toBeNull();
    expect(within(details).getByText('Exercise details were not recorded for this workout.')).toBeTruthy();
    expect(within(details).getByText('Oct 22, 2026 · 9:15 AM–10:00 AM')).toBeTruthy();
  });

  it('keeps recommendations in My workouts, preserves Body insights, and starts the selected routine', async () => {
    const data = createStrengthData();
    const guidedWorkout = guidedCopyFixtureData().savedWorkouts[0]!;
    if (!guidedWorkout.exercises) throw new Error('Guided workout fixture must include exercises.');
    data.savedWorkouts = [
      { id: 'no-target-before', name: 'Saved routine without targets', muscleIds: [], sharedWith: [] },
      { id: 'duplicate-core', name: 'Duplicate core backup', muscleIds: ['abs'], sharedWith: [] },
      { id: 'zulu-back', name: 'Zulu back', muscleIds: ['back'], sharedWith: [] },
      {
        ...guidedWorkout,
        id: 'recommended-arms',
        name: 'Bravo arms',
        muscleIds: ['biceps'],
        exercises: guidedWorkout.exercises.map(exercise => ({ ...exercise, muscleIds: ['biceps'] }))
      },
      { id: 'alpha-core', name: 'Alpha core', muscleIds: ['abs'], sharedWith: [] },
      { id: 'no-target-after', name: 'Saved routine without targets after', muscleIds: [], sharedWith: [] }
    ];
    const { changes } = renderStatefulStrength(data);
    fireEvent.click(screen.getByRole('tab', { name: 'Workouts' }));

    const library = screen.getByRole('region', { name: 'My workouts' });
    const cards = [...library.querySelectorAll<HTMLElement>('.strength-template')];
    expect(cards.map(card => card.querySelector('h3')?.textContent)).toEqual([
      'Duplicate core backup',
      'Alpha core',
      'Zulu back',
      'Bravo arms',
      'Saved routine without targets',
      'Saved routine without targets after'
    ]);
    const recommendedCards = cards.filter(card =>
      card.querySelector('.strength-template__recommendation-badge')
    );
    expect(recommendedCards.map(card => card.querySelector('h3')?.textContent))
      .toEqual(['Duplicate core backup', 'Alpha core', 'Zulu back', 'Bravo arms']);
    expect(within(recommendedCards[3]!).getByLabelText(/Estimated duration: \d+ minutes/)).toBeTruthy();
    for (const card of cards) {
      expect(within(card).getAllByRole('heading').length).toBe(1);
    }
    const badge = recommendedCards[3]!.querySelector('.strength-template__recommendation-badge');
    expect(badge).toBeTruthy();
    expect(badge?.textContent).toMatch(/Not trained yet|Ready|Due today|Overdue/);
    expect(badge?.tagName).toBe('SPAN');
    expect(badge?.closest('button, a')).toBeNull();
    expect(library.querySelectorAll('.strength-template__recommendation-badge')).toHaveLength(4);
    expect(library.querySelectorAll('.strength-template')).toHaveLength(6);
    expect(document.querySelector('.strength-recommended-workout')).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: 'Insights' }));
    const bodyPanel = screen.getByRole('tabpanel', { name: 'Insights' });
    expect(bodyPanel.querySelector('.strength-map-card')).not.toBeNull();
    expect(bodyPanel.querySelector('.strength-recommended-workout')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Workouts' }));

    const selectedCard = within(library).getByRole('heading', { name: 'Bravo arms' }).closest('article')!;
    startGuidedWorkoutFromChoice(within(selectedCard).getByRole('button', { name: 'Workout' }));
    expect(screen.getByRole('dialog', { name: 'Bravo arms' })).toBeTruthy();
    expect(changes.at(-1)?.guidedSessionDraft).toMatchObject({
      templateId: 'recommended-arms',
      workoutName: 'Bravo arms'
    });

    cleanup();
    const noRecommendation = createStrengthData();
    noRecommendation.savedWorkouts = [{
      id: 'non-recommended',
      name: 'Saved routine',
      muscleIds: [],
      sharedWith: []
    }];
    renderStrength(noRecommendation);
    const normalLibrary = screen.getByRole('region', { name: 'My workouts' });
    const normalCard = within(normalLibrary).getByRole('heading', { name: 'Saved routine' }).closest('article')!;
    expect(normalCard.querySelector('.strength-template__recommendation-badge')).toBeNull();
    expect(within(normalCard).getByRole('button', { name: 'Workout' }).hasAttribute('disabled')).toBe(false);
    expect(normalLibrary.textContent?.toLowerCase()).not.toMatch(/prohibited|not allowed|can't work out/);
  });

  it('updates Abs recommendations when history loads and keeps suppressed workouts manually startable', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.settings.muscleIntervals.abs = 1;
    data.settings.preferredRestDays.abs = 0;
    data.savedWorkouts = [
      { id: 'abs-a', name: 'Abs A', muscleIds: ['abs'], sharedWith: [] },
      { id: 'abs-b', name: 'Abs B', muscleIds: ['abs'], sharedWith: [] }
    ];
    renderStatefulStrength(
      data,
      undefined,
      [],
      [confirmedWorkoutLog('2026-10-22', 'abs-trained-today', ['abs'])]
    );
    await user.click(screen.getByRole('tab', { name: 'Workouts' }));

    const library = screen.getByRole('region', { name: 'My workouts' });
    const absCard = within(library).getByRole('heading', { name: 'Abs A' }).closest('article')!;
    expect(within(absCard).getByText('Not trained yet')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Load workout history' }));
    await waitFor(() => expect(within(absCard).queryByText(/Ready|Due today|Overdue|Not trained yet/)).toBeNull());
    const startButton = within(absCard).getByRole('button', { name: 'Workout' });
    expect(startButton.hasAttribute('disabled')).toBe(false);
    await user.click(startButton);
    expect(await screen.findByRole('dialog', { name: 'Abs A' })).toBeTruthy();
  });

  it('removes the standalone recommendation while retaining the unchanged Body insights panel', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.savedWorkouts = [{
      id: 'recommended-chest-workout',
      name: 'Chest routine',
      muscleIds: ['chest'],
      sharedWith: []
    }];
    const { onChange } = renderStrength(data);
    await user.click(screen.getByRole('tab', { name: 'Insights' }));

    const bodyPanel = screen.getByRole('tabpanel', { name: 'Insights' });
    const insights = bodyPanel.querySelector('.strength-map-card');
    expect(insights).toBeTruthy();
    expect(bodyPanel.querySelector('.strength-recommended-workout')).toBeNull();
    expect(within(bodyPanel).getByText('Body insights')).toBeTruthy();
    expect(onChange).not.toHaveBeenCalled();

    cleanup();
    const unavailable = createStrengthData();
    unavailable.savedWorkouts = [{
      id: 'unavailable-recommendation',
      name: 'Unavailable routine',
      muscleIds: [],
      sharedWith: []
    }];
    renderStrength(unavailable);
    await user.click(screen.getByRole('tab', { name: 'Insights' }));
    expect(document.querySelector('.strength-recommended-workout')).toBeNull();
  });

  it('opens all History when editing a recent workout moves it outside the latest three', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.workouts = Array.from({ length: 11 }, (_, index) => ({
      id: `history-${index}`,
      date: `2026-10-${String(22 - index).padStart(2, '0')}`,
      muscleIds: ['chest'] as ('chest')[],
      workoutName: `Workout ${index}`
    }));
    const { changes } = renderStatefulStrength(data);
    const firstRow = screen.getByRole('button', { name: /View Workout 0/ });
    await user.click(firstRow);
    const details = screen.getByRole('dialog', { name: 'Workout 0' });
    await user.click(within(details).getByRole('button', { name: 'Edit' }));
    const editor = screen.getByRole('dialog', { name: 'Edit workout log' });
    const dateInput = within(editor).getByLabelText('Workout date');
    await user.clear(dateInput);
    await user.type(dateInput, '2026-01-01');
    await user.click(within(editor).getByRole('button', { name: 'Save workout' }));
    expect(changes.at(-1)?.workouts.find(log => log.id === 'history-0')?.date).toBe('2026-01-01');
    expect(document.querySelector('.strength-history-page [role="status"]')?.textContent)
      .toBe('Workout updated. It is outside the latest three entries.');
    expect(screen.getByRole('button', { name: 'Back to Workouts' })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Back to Workouts' }));
  });

  it('requires delete confirmation, restores focus on cancel, and returns focus to Add after deleting the only entry', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.workouts = [{ id: 'only-log', date: '2026-10-22', muscleIds: ['chest'], notes: 'Keep history accurate' }];
    const { changes } = renderStatefulStrength(data);
    expect(screen.queryByText('Review your past workouts and the muscle groups you trained.')).toBeNull();
    const row = screen.getByRole('button', { name: /View Custom workout/ });
    await user.click(row);
    let details = screen.getByRole('dialog', { name: 'Custom workout' });
    const deleteAction = within(details).getByRole('button', { name: 'Delete' });
    await user.click(deleteAction);
    const confirmation = within(details).getByRole('alertdialog', { name: 'Delete this workout?' });
    await user.click(within(confirmation).getByRole('button', { name: 'Cancel' }));
    const restoredDeleteAction = within(details).getByRole('button', { name: 'Delete' });
    expect(document.activeElement).toBe(restoredDeleteAction);

    await user.click(restoredDeleteAction);
    details = screen.getByRole('dialog', { name: 'Custom workout' });
    const deleteConfirmation = within(details).getByRole('alertdialog', { name: 'Delete this workout?' });
    await user.click(within(deleteConfirmation).getByRole('button', { name: 'Delete workout' }));
    expect(changes.at(-1)?.workouts).toEqual([]);
    expect(screen.queryByRole('dialog', { name: 'Custom workout' })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add workout' }));
    expect(screen.queryByText('Review your past workouts and the muscle groups you trained.')).toBeNull();
    expect(screen.getByText('No workouts recorded yet.')).toBeTruthy();
  });

  it('keeps general logging selectable, reinitializes muscles when the template changes, and supports custom work', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.savedWorkouts = [
      { id: 'upper', name: 'Upper Body', muscleIds: ['chest', 'back', 'shoulders'], sharedWith: [] },
      { id: 'lower', name: 'Lower Body', muscleIds: ['quads', 'hamstrings', 'calves'], sharedWith: [] }
    ];
    const { onChange } = renderStrength(data);
    await user.click(screen.getByRole('button', { name: 'Log workout' }));
    let dialog = screen.getByRole('dialog', { name: 'Log workout' });
    const workoutSelect = within(dialog).getByLabelText('Saved workout (optional)');
    expect(workoutSelect).toHaveProperty('value', '');
    await user.selectOptions(workoutSelect, 'upper');
    for (const muscle of ['Chest', 'Back', 'Shoulders']) {
      expect(within(dialog).getByRole('checkbox', { name: muscle })).toHaveProperty('checked', true);
    }
    await user.selectOptions(workoutSelect, 'lower');
    for (const muscle of ['Quads', 'Hamstrings', 'Calves']) {
      expect(within(dialog).getByRole('checkbox', { name: muscle })).toHaveProperty('checked', true);
    }
    expect(within(dialog).getByRole('checkbox', { name: 'Chest' })).toHaveProperty('checked', false);

    await user.selectOptions(workoutSelect, '');
    expect(within(dialog).getByRole('checkbox', { name: 'Quads' })).toHaveProperty('checked', false);
    await user.click(within(dialog).getByText('Abs'));
    await user.type(within(dialog).getByRole('textbox', { name: 'Notes' }), 'Custom session');
    expect(within(dialog).getByRole('checkbox', { name: 'Abs' })).toHaveProperty('checked', true);
    await user.click(within(dialog).getByRole('button', { name: 'Save workout' }));
    await acknowledgeWorkoutOnly(user);
    expect(onChange.mock.calls[0]?.[0].workouts[0]).toMatchObject({
      muscleIds: ['abs'],
      notes: 'Custom session'
    });
    expect(onChange.mock.calls[0]?.[0].workouts[0]?.savedWorkoutId).toBeUndefined();
  });

  it('allows manually logging a muscle that is currently resting', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.workouts = [{ id: 'chest-today', date: '2026-10-22', muscleIds: ['chest'] }];
    data.settings.preferredRestDays.chest = 5;
    renderStrength(data);
    await user.click(screen.getByRole('button', { name: 'Log workout' }));
    const dialog = screen.getByRole('dialog', { name: 'Log workout' });
    const chest = within(dialog).getByRole('checkbox', { name: 'Chest' });
    expect(chest).toHaveProperty('disabled', false);
    await user.click(chest);
    expect(chest).toHaveProperty('checked', true);
  });

  it('keeps a failed log draft open and cancels without creating a workout', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.savedWorkouts = [{
      id: 'saved-upper',
      name: 'Upper Body',
      muscleIds: ['chest', 'back', 'biceps', 'triceps', 'shoulders'],
      sharedWith: []
    }];
    const { onChange } = renderStrength(data, 'recommended', 'Preview storage failed.');
    const opener = screen.getByRole('button', { name: 'Workout' });
    await user.click(opener);
    const choices = screen.getByRole('dialog', { name: 'Upper Body' });
    expect(onChange).not.toHaveBeenCalled();
    await user.click(within(choices).getByRole('button', { name: /Quick log/ }));
    let dialog = screen.getByRole('dialog', { name: 'Upper Body' });
    await user.click(within(dialog).getByRole('button', { name: /Muscle groups/ }));
    const editor = screen.getByRole('dialog', { name: 'Choose muscle groups' });
    await user.click(within(editor).getByRole('checkbox', { name: 'Chest' }));
    await user.click(within(editor).getByRole('button', { name: 'Apply' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save workout' }));
    const warning = screen.getByRole('dialog', { name: 'Save without a Rhythm?' });
    await user.click(within(warning).getByRole('button', { name: 'Save workout only' }));
    expect(within(warning).getByRole('alert').textContent).toBe('Preview storage failed.');
    await user.click(within(warning).getByRole('button', { name: 'Choose a Rhythm' }));
    dialog = screen.getByRole('dialog', { name: 'Upper Body' });
    expect(within(dialog).getByRole('alert').textContent).toBe('Preview storage failed.');
    expect(within(dialog).getByRole('button', { name: /Muscle groups.*Back · Biceps · Triceps · Shoulders/ })).toBeTruthy();
    expect(onChange).toHaveBeenCalledOnce();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(onChange).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(opener);
  });

  it('closes the workout log with Escape and restores focus without saving', async () => {
    const user = userEvent.setup();
    const { onChange } = renderStrength();
    const opener = screen.getByRole('button', { name: 'Log workout' });
    await user.click(opener);
    const dialog = screen.getByRole('dialog', { name: 'Log workout' });
    await user.click(within(dialog).getByRole('checkbox', { name: 'Chest' }));
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    expect(screen.queryByRole('dialog', { name: 'Log workout' })).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(opener);
  });

  it('keeps reusable templates separate from shared Rhythm content', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.savedWorkouts = [{
      id: 'saved-upper',
      name: 'Upper body',
      muscleIds: ['chest', 'back'],
      sharedWith: ['sample-person-avery']
    }];
    const { onChange } = renderStrength(data);
    expect(screen.getByRole('heading', { name: 'Upper body' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'My workouts' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'History' })).toBeTruthy();

    expect(screen.getByRole('img', { name: 'Avery Brooks' })).toBeTruthy();
    const savedCard = await openSavedWorkoutMenu(user, 'Upper body');
    await user.click(within(savedCard).getByRole('button', { name: 'Edit workout' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit saved workout' });
    await user.clear(within(dialog).getByRole('textbox', { name: 'Workout name' }));
    await user.type(within(dialog).getByRole('textbox', { name: 'Workout name' }), 'Renamed upper');
    await user.click(within(dialog).getByRole('button', { name: 'Save workout' }));
    expect(onChange.mock.calls.at(-1)?.[0].savedWorkouts[0]).toMatchObject({ id: 'saved-upper', name: 'Renamed upper' });
  });

  it('uses the shared People row and picker for add drafts without saving on Done or Cancel', async () => {
    const user = userEvent.setup();
    const { onChange } = renderStrength();
    const createWorkout = screen.getByRole('button', { name: 'Add workout' });
    await openCreateWorkout(user);
    const editor = screen.getByRole('dialog', { name: 'Create workout' });
    await user.type(within(editor).getByRole('textbox', { name: 'Workout name' }), 'My workout');
    await expandMuscleDisclosure(user, editor);
    const chest = within(editor).getByLabelText('Chest') as HTMLInputElement;
    await user.click(chest);
    expect(chest.checked).toBe(true);
    editor.scrollTop = 137;
    const peopleRow = within(editor).getByRole('button', { name: 'Choose people' });

    expect(within(editor).getByText('People')).toBeTruthy();
    expect(within(peopleRow).getByText('Choose people')).toBeTruthy();
    expect(within(peopleRow).getByText('›')).toBeTruthy();

    await user.click(peopleRow);
    let picker = screen.getByRole('dialog', { name: 'Choose people' });
    expect(screen.getAllByRole('dialog')).toHaveLength(2);
    expect(editor.isConnected).toBe(true);
    expect(document.activeElement?.closest('dialog')).toBe(picker);
    expect(editor.scrollTop).toBe(137);
    await user.click(within(picker).getByRole('button', { name: 'Jordan Bell' }));
    await user.click(within(picker).getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('dialog', { name: 'Create workout' })).toBe(editor);
    expect(document.activeElement).toBe(peopleRow);
    expect(within(editor).queryByRole('img', { name: 'Jordan Bell' })).toBeNull();
    expect(within(editor).getByRole('textbox', { name: 'Workout name' })).toHaveProperty('value', 'My workout');
    expect(within(editor).getByRole('checkbox', { name: 'Chest' })).toHaveProperty('checked', true);
    expect(editor.scrollTop).toBe(137);
    expect(onChange).not.toHaveBeenCalled();

    await user.click(peopleRow);
    picker = screen.getByRole('dialog', { name: 'Choose people' });
    await user.click(within(picker).getByRole('button', { name: 'Avery Brooks' }));
    await user.click(within(picker).getByRole('button', { name: 'Select Parenting people' }));
    expect(within(picker).getByRole('button', { name: 'Avery Brooks' }).getAttribute('aria-pressed')).toBe('true');
    await user.click(within(picker).getByRole('button', { name: 'Done' }));
    expect(document.activeElement).toBe(within(editor).getByRole('button', { name: 'Choose people, Avery Brooks and Jordan Bell' }));
    expect(within(editor).getAllByRole('img').map(badge => badge.getAttribute('aria-label')))
      .toEqual(['Avery Brooks', 'Jordan Bell']);
    expect(editor.scrollTop).toBe(137);
    expect(onChange).not.toHaveBeenCalled();

    await user.click(within(editor).getByRole('button', { name: 'Save workout' }));
    expect(onChange).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(createWorkout);
    expect(onChange.mock.calls[0]?.[0].savedWorkouts[0]).toMatchObject({
      name: 'My workout',
      muscleIds: ['chest'],
      sharedWith: ['sample-person-avery', 'sample-person-jordan']
    });

    cleanup();
    const savedData = onChange.mock.calls[0]![0];
    const reloaded = renderStrength(savedData);
    expect(screen.getByRole('img', { name: 'Avery Brooks' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Jordan Bell' })).toBeTruthy();
    expect(reloaded.onChange).not.toHaveBeenCalled();
  });

  it('keeps the existing People associations selected while editing and saves explicit changes', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.savedWorkouts = [{
      id: 'saved-with-people',
      name: 'Partner session',
      muscleIds: ['back'],
      sharedWith: ['sample-person-morgan']
    }];
    const { onChange } = renderStrength(data);
    const savedCard = await openSavedWorkoutMenu(user, 'Partner session');
    await user.click(within(savedCard).getByRole('button', { name: 'Edit workout' }));
    const editor = screen.getByRole('dialog', { name: 'Edit saved workout' });
    const peopleRow = within(editor).getByRole('button', { name: 'Choose people, Morgan Reed' });
    expect(within(peopleRow).getByRole('img', { name: 'Morgan Reed' })).toBeTruthy();

    await user.click(peopleRow);
    const picker = screen.getByRole('dialog', { name: 'Choose people' });
    expect(within(picker).getByRole('button', { name: 'Morgan Reed' }).getAttribute('aria-pressed')).toBe('true');
    await user.click(within(picker).getByRole('button', { name: 'Morgan Reed' }));
    await user.click(within(picker).getByRole('button', { name: 'Avery Brooks' }));
    await user.click(within(picker).getByRole('button', { name: 'Done' }));
    expect(within(editor).getByRole('img', { name: 'Avery Brooks' })).toBeTruthy();
    expect(within(editor).queryByRole('img', { name: 'Morgan Reed' })).toBeNull();
    expect(onChange).not.toHaveBeenCalled();

    await user.click(within(editor).getByRole('button', { name: 'Save workout' }));
    expect(onChange.mock.calls[0]?.[0].savedWorkouts[0]).toMatchObject({
      id: 'saved-with-people',
      muscleIds: ['back'],
      sharedWith: ['sample-person-avery']
    });
  });

  it('closes only the foreground People picker on Escape and cancels the unsaved workout draft', async () => {
    const user = userEvent.setup();
    const { onChange } = renderStrength();
    const createWorkout = screen.getByRole('button', { name: 'Add workout' });
    await openCreateWorkout(user);
    const editor = screen.getByRole('dialog', { name: 'Create workout' });
    const peopleRow = within(editor).getByRole('button', { name: 'Choose people' });
    await user.click(peopleRow);
    const picker = screen.getByRole('dialog', { name: 'Choose people' });
    await user.click(within(picker).getByRole('button', { name: 'Avery Brooks' }));
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog', { name: 'Choose people' })).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Create workout' })).toBe(editor);
    expect(document.activeElement).toBe(peopleRow);
    expect(within(editor).queryByRole('img', { name: 'Avery Brooks' })).toBeNull();
    await user.click(within(editor).getByRole('button', { name: 'Cancel' }));
    expect(onChange).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(createWorkout);
  });

  it('previews the actual starter routines and cancels customization without saving', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.savedWorkouts = [{
      id: 'manual-shoulders-squats',
      name: 'Shoulders & Squats',
      muscleIds: ['shoulders', 'quads'],
      sharedWith: []
    }];
    const { changes } = renderStatefulStrength(data);
    await user.click(screen.getByRole('button', { name: 'Add workout' }));
    const picker = screen.getByRole('dialog', { name: 'Add workout' });
    expect(within(picker).getByRole('heading', { name: 'Create workout' })).toBeTruthy();
    expect(within(picker).getByText('Choose exercises, sets, and reps.')).toBeTruthy();
    for (const suggestion of strengthWorkoutSuggestions) {
      const row = within(picker).getByRole('heading', { name: suggestion.name }).closest('article');
      expect(row).toBeTruthy();
      expect(within(row!).getByText(suggestion.muscleIds.map(strengthMuscleName).join(' · '))).toBeTruthy();
      expect(within(row!).getByRole('button', { name: 'Customize' })).toBeTruthy();
      expect(within(row!).getByText('Preview routine')).toBeTruthy();
    }
    expect(within(within(picker).getByRole('heading', { name: 'Power Abs' }).closest('article')!)
      .getByText(/Superset/)).toBeTruthy();
    expect(within(within(picker).getByRole('heading', { name: 'Plank' }).closest('article')!)
      .getByText(/1 timed set/)).toBeTruthy();

    const upperRow = within(picker).getByRole('heading', { name: 'Upper Body' }).closest('article')!;
    await user.click(within(upperRow).getByText('Preview routine'));
    const upperSuggestion = strengthWorkoutSuggestions.find(item => item.sourceId === 'strength.upper-body')!;
    expect(within(upperRow).getByText(upperSuggestion.exercises[0]!.name)).toBeTruthy();
    expect(changes).toHaveLength(0);
    await user.click(within(upperRow).getByRole('button', { name: 'Customize' }));
    let editor = screen.getByRole('dialog', { name: 'Create workout' });
    expect(within(editor).getByRole('textbox', { name: 'Workout name' })).toHaveProperty('value', 'Upper Body');
    await expandMuscleDisclosure(user, editor);
    for (const muscle of ['Chest', 'Back', 'Biceps', 'Triceps', 'Shoulders']) {
      expect(within(editor).getByRole('checkbox', { name: muscle })).toHaveProperty('checked', true);
    }
    expect(within(editor).getByRole('button', { name: 'Choose people' })).toBeTruthy();
    await user.click(within(editor).getByRole('button', { name: 'Cancel' }));
    expect(changes).toHaveLength(0);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Shoulders & Squats' })).toBeTruthy();
  });

  it('uses the full equipment names as defaults without saving suggestions automatically', async () => {
    const user = userEvent.setup();
    const { changes } = renderStatefulStrength();
    const suggestions = strengthWorkoutSuggestions.filter(item =>
      item.sourceId.startsWith('strength.kettlebell-')
    );

    for (const suggestion of suggestions) {
      await user.click(screen.getByRole('button', { name: 'Add workout' }));
      const picker = screen.getByRole('dialog', { name: 'Add workout' });
      const row = within(picker).getByRole('heading', { name: suggestion.name }).closest('article')!;
      await user.click(within(row).getByRole('button', { name: 'Customize' }));
      const editor = screen.getByRole('dialog', { name: 'Create workout' });
      expect(within(editor).getByRole('textbox', { name: 'Workout name' }))
        .toHaveProperty('value', suggestion.name);
      await user.click(within(editor).getByRole('button', { name: 'Cancel' }));
      expect(changes).toHaveLength(0);
    }
  });

  it('preserves customized suggestion names and historical workout-name snapshots', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    const suggestion = strengthWorkoutSuggestions.find(item =>
      item.sourceId === 'strength.kettlebell-push'
    )!;
    let exerciseId = 0;
    const savedWorkout: StrengthSavedWorkout = {
      id: 'custom-saved-kettlebell-push',
      name: 'My customized push day',
      muscleIds: [...suggestion.muscleIds],
      sharedWith: [],
      suggestionSourceId: suggestion.sourceId,
      exercises: createStrengthWorkoutSuggestionExercises(
        suggestion,
        () => `custom-push-${++exerciseId}`,
        data.settings
      )
    };
    const historicalLog: StrengthWorkoutLog = {
      id: 'custom-push-history',
      date: '2026-10-20',
      muscleIds: [...suggestion.muscleIds],
      savedWorkoutId: savedWorkout.id,
      workoutName: 'Push as originally logged'
    };
    data.savedWorkouts = [savedWorkout];
    data.workouts = [historicalLog];
    const { changes } = renderStatefulStrength(data);

    await user.click(screen.getByRole('button', { name: 'Add workout' }));
    const row = within(screen.getByRole('dialog', { name: 'Add workout' }))
      .getByRole('heading', { name: suggestion.name }).closest('article')!;
    await user.click(within(row).getByRole('button', { name: 'Edit' }));
    const editor = screen.getByRole('dialog', { name: 'Edit saved workout' });
    const workoutName = within(editor).getByRole('textbox', { name: 'Workout name' });
    expect(workoutName).toHaveProperty('value', 'My customized push day');
    await user.clear(workoutName);
    await user.type(workoutName, 'My renamed push day');
    await user.click(within(editor).getByRole('button', { name: 'Save workout' }));

    expect(changes).toHaveLength(1);
    expect(changes[0]!.savedWorkouts.find(workout => workout.id === savedWorkout.id)?.name)
      .toBe('My renamed push day');
    expect(changes[0]!.workouts).toEqual([historicalLog]);
  });

  it('shows paired-side targets, requires explicit save, and guides the saved kettlebell Core plan', async () => {
    const user = userEvent.setup();
    const initialData = createStrengthData();
    const existingWorkout: StrengthSavedWorkout = {
      id: 'existing-kettlebell-test-workout',
      name: 'Existing workout',
      muscleIds: ['chest'],
      sharedWith: []
    };
    const existingLog: StrengthWorkoutLog = {
      id: 'existing-kettlebell-test-log',
      date: '2026-10-20',
      muscleIds: ['chest'],
      savedWorkoutId: existingWorkout.id,
      workoutName: existingWorkout.name
    };
    initialData.savedWorkouts = [existingWorkout];
    initialData.workouts = [existingLog];
    const { changes } = renderStatefulStrength(initialData);

    await user.click(screen.getByRole('button', { name: 'Add workout' }));
    const picker = screen.getByRole('dialog', { name: 'Add workout' });
    const coreSuggestion = strengthWorkoutSuggestions.find(item =>
      item.sourceId === 'strength.kettlebell-core'
    )!;
    const coreRow = within(picker).getByRole('heading', { name: coreSuggestion.name }).closest('article')!;
    expect(within(coreRow).getByText('5 exercises · 10 total sets, including 4 timed sets')).toBeTruthy();
    await user.click(within(coreRow).getByText('Preview routine'));
    expect(within(coreRow).getAllByText(/10 reps per side/)).toHaveLength(2);
    expect(within(coreRow).getByText(/0:30 per side · 1:00 total/)).toBeTruthy();
    const deadBugPreview = within(coreRow).getByText('Dead Bug', { selector: 'strong' }).closest('li')!;
    expect(within(deadBugPreview).getByText(
      'Complete the target on the left and right before marking this set complete.'
    )).toBeTruthy();
    expect(changes).toHaveLength(0);
    expect(initialData.savedWorkouts).toEqual([existingWorkout]);
    expect(initialData.workouts).toEqual([existingLog]);

    await user.click(within(coreRow).getByRole('button', { name: 'Customize' }));
    let editor = screen.getByRole('dialog', { name: 'Create workout' });
    expect(within(editor).getByRole('textbox', { name: 'Workout name' }))
      .toHaveProperty('value', coreSuggestion.name);
    expect(changes).toHaveLength(0);
    await user.click(within(editor).getByRole('button', { name: 'Edit Dead Bug' }));
    let exerciseEditor = screen.getByRole('dialog', { name: 'Edit exercise' });
    expect(within(exerciseEditor).getByRole('spinbutton', { name: 'Set 1 reps' })).toHaveProperty('value', '10');
    expect(within(exerciseEditor).getByRole('textbox', { name: 'Set 1 label' })).toHaveProperty('value', 'Per side');
    await user.click(within(exerciseEditor).getByRole('button', { name: 'Done' }));
    editor = screen.getByRole('dialog', { name: 'Create workout' });
    await user.click(within(editor).getByRole('button', { name: 'Save workout' }));

    expect(changes).toHaveLength(1);
    const created = changes[0]!.savedWorkouts.find(workout =>
      workout.suggestionSourceId === 'strength.kettlebell-core'
    )!;
    expect(created.exercises).toHaveLength(5);
    expect(created.exercises?.every(exercise => exercise.sets.length === 2)).toBe(true);
    expect(created.exercises?.flatMap(exercise => exercise.sets)
      .every(set => set.targetLoad?.kind !== 'external')).toBe(true);
    expect(created.exercises?.find(exercise => exercise.name === 'Side Plank')?.sets.map(set => [
      set.label,
      set.measurement
    ])).toEqual([
      ['Per side', { kind: 'duration', targetDurationSeconds: 60 }],
      ['Per side', { kind: 'duration', targetDurationSeconds: 60 }]
    ]);

    await user.click(screen.getByRole('button', { name: 'Add workout' }));
    const savedCoreRow = within(screen.getByRole('dialog', { name: 'Add workout' }))
      .getByRole('heading', { name: coreSuggestion.name }).closest('article')!;
    await user.click(within(savedCoreRow).getByRole('button', { name: 'Edit' }));
    editor = screen.getByRole('dialog', { name: 'Edit saved workout' });
    await user.click(within(editor).getByRole('button', { name: 'Edit Dead Bug' }));
    exerciseEditor = screen.getByRole('dialog', { name: 'Edit exercise' });
    await user.clear(within(exerciseEditor).getByRole('spinbutton', { name: 'Set 1 reps' }));
    await user.type(within(exerciseEditor).getByRole('spinbutton', { name: 'Set 1 reps' }), '12');
    await user.click(within(exerciseEditor).getByRole('button', { name: 'Done' }));
    editor = screen.getByRole('dialog', { name: 'Edit saved workout' });
    await user.click(within(editor).getByRole('button', { name: 'Save workout' }));

    expect(changes).toHaveLength(2);
    expect(changes[1]!.savedWorkouts.find(workout => workout.id === existingWorkout.id)).toEqual(existingWorkout);
    expect(changes[1]!.workouts).toEqual([existingLog]);
    const edited = changes[1]!.savedWorkouts.find(workout => workout.id === created.id)!;
    expect(edited.exercises?.find(exercise => exercise.name === 'Dead Bug')?.sets).toMatchObject([
      { label: 'Per side', targetReps: 12 },
      { label: 'Per side', targetReps: 10 }
    ]);

    const savedCard = within(screen.getByRole('region', { name: 'My workouts' }))
      .getByRole('heading', { name: coreSuggestion.name }).closest('article')!;
    startGuidedWorkoutFromChoice(within(savedCard).getByRole('button', { name: 'Workout' }));
    let session = screen.getByRole('dialog', { name: coreSuggestion.name });
    expect(within(session).getByRole('heading', { name: 'Kettlebell Overhead March' })).toBeTruthy();
    expect(within(session).getByText('Paired reps')).toBeTruthy();
    expect(within(session).getByText(
      'One left knee lift plus one right knee lift counts as one paired rep.'
    )).toBeTruthy();

    const workoutNavigation = within(session).getByRole('button', { name: /\d+ of \d+/ });
    await user.click(workoutNavigation);
    await user.click(within(session).getByRole('menuitem', { name: 'Dead Bug' }));
    expect(within(session).getByText(
      'Complete the target on the left and right before marking this set complete.'
    )).toBeTruthy();
    expect(within(session).getByRole('spinbutton', { name: 'Reps per side' })).toHaveProperty('value', '12');

    await user.click(within(session).getByRole('button', { name: /\d+ of \d+/ }));
    await user.click(within(session).getByRole('menuitem', { name: 'Side Plank' }));
    expect(within(session).getByText('Target · 00:30 per side · 01:00 total')).toBeTruthy();
    expect(within(session).getByText(/the timer tracks 1:00 total, not the side change/)).toBeTruthy();
  });

  it('uses the exact Start time label in Finish & review without exposing the timezone', async () => {
    const user = userEvent.setup();
    renderStatefulStrength(guidedCopyFixtureData());
    startGuidedWorkoutFromChoice();
    const workout = screen.getByRole('dialog', { name: 'Copy test workout' });
    await user.click(within(workout).getByRole('button', { name: '2 of 2' }));
    await user.click(screen.getByRole('menuitem', { name: 'Finish & review' }));

    const review = screen.getByRole('dialog', { name: 'Finish & review' });
    await user.click(within(review).getByRole('button', { name: /Edit workout date and time/ }));
    const startTime = within(review).getByLabelText('Start time') as HTMLInputElement;
    expect(startTime.type).toBe('time');
    expect(startTime.value).toMatch(/^\d{2}:\d{2}$/);
    expect(within(review).queryByText(/Start time \(/)).toBeNull();
    expect(review.textContent).not.toContain('America/New_York');
  });

  it('previews, customizes, and guides the labeled P90X Ab Ripper sets', async () => {
    const user = userEvent.setup();
    const { changes } = renderStatefulStrength();
    await user.click(screen.getByRole('button', { name: 'Add workout' }));
    const picker = screen.getByRole('dialog', { name: 'Add workout' });
    const p90x = within(picker).getByRole('heading', { name: 'P90X Ab Ripper' }).closest('article')!;
    await user.click(within(p90x).getByText('Preview routine'));
    expect(within(p90x).getByText(/Forward · 25 reps/)).toBeTruthy();
    expect(within(p90x).getByText(/Reverse · 25 reps/)).toBeTruthy();
    expect(within(p90x).getByText(/Left · 25 reps/)).toBeTruthy();
    expect(within(p90x).getByText(/Right · 25 reps/)).toBeTruthy();
    await user.click(within(p90x).getByRole('button', { name: 'Customize' }));

    let editor = screen.getByRole('dialog', { name: 'Create workout' });
    await user.click(within(editor).getByRole('button', { name: 'Edit Bicycles' }));
    const exerciseEditor = screen.getByRole('dialog', { name: 'Edit exercise' });
    expect(within(exerciseEditor).getByRole('textbox', { name: 'Set 1 label' })).toHaveProperty('value', 'Forward');
    expect(within(exerciseEditor).getByRole('textbox', { name: 'Set 2 label' })).toHaveProperty('value', 'Reverse');
    await user.click(within(exerciseEditor).getByRole('button', { name: 'Done' }));
    await user.click(within(editor).getByRole('button', { name: 'Save workout' }));

    const saved = changes.at(-1)?.savedWorkouts[0]!;
    expect(saved.exercises?.map(exercise => exercise.restDurationSeconds)).toEqual(Array(11).fill(0));
    expect(saved.exercises?.find(exercise => exercise.name === 'Bicycles')?.sets
      .map(set => [set.label, set.targetReps])).toEqual([['Forward', 25], ['Reverse', 25]]);
    const savedCard = within(screen.getByRole('region', { name: 'My workouts' }))
      .getByRole('heading', { name: 'P90X Ab Ripper' }).closest('article')!;
    startGuidedWorkoutFromChoice(within(savedCard).getByRole('button', { name: 'Workout' }), false);
    const session = screen.getByRole('dialog', { name: 'P90X Ab Ripper' });
    await user.click(within(session).getByRole('button', { name: 'Skip warmup' }));
    const timer = within(session).getByRole('region', { name: 'Rest timer' });
    expect(changes.at(-1)?.guidedSessionDraft).toMatchObject({
      autoStartRest: false,
      restTimer: { status: 'idle', durationSeconds: 0 },
      exercises: saved.exercises?.map(exercise => ({
        restDurationSeconds: exercise.restDurationSeconds
      }))
    });
    expect(within(timer).getByRole('button', { name: 'Rest timer settings' })).toBeTruthy();
    await user.click(within(session).getByRole('button', { name: '2 of 12' }));
    await user.click(within(session).getByRole('menuitem', { name: 'Bicycles' }));
    expect(within(session).getByText('Forward', { selector: '.strength-guided__side-indicator' })).toBeTruthy();
    await user.click(within(session).getByRole('button', { name: 'Set 2, Reverse, pending' }));
    expect(within(session).getByText('Reverse', { selector: '.strength-guided__side-indicator' })).toBeTruthy();
    await user.click(within(session).getByRole('button', { name: 'Set 1, Forward, pending' }));
    await user.click(within(session).getByRole('button', { name: 'Log set 1' }));
    expect(changes.at(-1)?.guidedSessionDraft).toMatchObject({
      autoStartRest: false,
      restTimer: { status: 'idle', durationSeconds: 0 }
    });
    expect(within(session).queryByText(/Resting · Tap to pause/)).toBeNull();
    await user.click(within(timer).getByRole('button', { name: 'Rest timer settings' }));
    const restSettings = screen.getByRole('dialog', { name: 'Rest settings' });
    expect(within(restSettings).getByRole('checkbox', { name: 'Auto-start rest' })).toHaveProperty('checked', false);
    await user.click(within(restSettings).getByRole('button', { name: '1:00' }));
    await user.click(within(restSettings).getByRole('button', { name: 'Apply' }));
    expect(changes.at(-1)?.guidedSessionDraft?.restTimer).toMatchObject({ status: 'idle', durationSeconds: 60 });
    await user.click(within(timer).getByRole('button', { name: 'Start rest timer' }));
    expect(changes.at(-1)?.guidedSessionDraft?.restTimer).toMatchObject({ status: 'running', durationSeconds: 60 });
    await user.click(within(session).getByRole('button', { name: '3 of 12' }));
    await user.click(within(session).getByRole('menuitem', { name: 'Finish & review' }));
    expect(within(session).getByText((_, element) =>
      Boolean(element?.classList.contains('strength-exercise-results__set-label')
        && element.textContent === ' · Forward')
    )).toBeTruthy();
    expect(within(session).getByText((_, element) =>
      Boolean(element?.classList.contains('strength-exercise-results__set-label')
        && element.textContent === ' · Reverse')
    )).toBeTruthy();
  });

  it('saves and starts the Power Abs draft with alternating pair order and pair rest', async () => {
    const user = userEvent.setup();
    const { changes } = renderStatefulStrength();
    await user.click(screen.getByRole('button', { name: 'Add workout' }));
    const picker = screen.getByRole('dialog', { name: 'Add workout' });
    const powerAbs = within(picker).getByRole('heading', { name: 'Power Abs' }).closest('article')!;
    expect(within(powerAbs).getByText(/Superset/)).toBeTruthy();
    await user.click(within(powerAbs).getByRole('button', { name: 'Customize' }));

    const editor = screen.getByRole('dialog', { name: 'Create workout' });
    expect(editor.querySelectorAll('.strength-exercises__superset-badge')).toHaveLength(2);
    const pairRest = within(editor).getByRole('combobox', { name: 'Rest after Weighted Decline Sit-Up superset round' });
    expect(pairRest).toHaveProperty('value', '120');
    await user.selectOptions(pairRest, '150');
    await user.click(within(editor).getByRole('button', { name: 'Edit Weighted Decline Sit-Up' }));
    const exerciseEditor = screen.getByRole('dialog', { name: 'Edit exercise' });
    await user.selectOptions(within(exerciseEditor).getByLabelText('Load meaning'), 'total');
    await user.click(within(exerciseEditor).getByRole('button', { name: 'Done' }));
    await user.click(within(editor).getByRole('button', { name: 'Save workout' }));

    const savedRegion = screen.getByRole('region', { name: 'My workouts' });
    const savedCard = within(savedRegion).getByRole('heading', { name: 'Power Abs' }).closest('article')!;
    startGuidedWorkoutFromChoice(within(savedCard).getByRole('button', { name: 'Workout' }), false);
    const session = screen.getByRole('dialog', { name: 'Power Abs' });
    await user.click(within(session).getByRole('button', { name: 'Skip warmup' }));
    expect(within(session).getByText('2 of 3')).toBeTruthy();
    expect(within(session).queryByRole('button', { name: 'Edit date and time' })).toBeNull();
    expect(within(session).queryByText(/Estimated duration/)).toBeNull();
    const supersetInfo = within(session).getByLabelText('Superset');
    await user.click(supersetInfo);
    expect((supersetInfo.closest('details') as HTMLDetailsElement).open).toBe(true);
    expect(within(session).getByText('Round 1 of 3 · Next: Roman Chair Leg Raise')).toBeTruthy();
    await user.click(supersetInfo);
    expect((supersetInfo.closest('details') as HTMLDetailsElement).open).toBe(false);
    await user.click(within(session).getByRole('button', { name: 'Log set 1' }));
    expect(within(session).getByRole('heading', { name: 'Roman Chair Leg Raise' })).toBeTruthy();
    const partnerInfo = within(session).getByLabelText('Superset');
    await user.click(partnerInfo);
    expect(within(session).getByText('Round 1 of 3 · Next: Weighted Decline Sit-Up')).toBeTruthy();
    await user.click(partnerInfo);
    expect(within(session).getByText('Tap to start')).toBeTruthy();
    await user.click(within(session).getByRole('button', { name: 'Log set 1' }));
    const nextRoundInfo = within(session).getByLabelText('Superset');
    await user.click(nextRoundInfo);
    expect(within(session).getByText(/Round 2 of 3/)).toBeTruthy();
    expect(within(session).getByText(/Resting · Tap to pause/)).toBeTruthy();
    expect(changes.at(-1)?.workouts).toEqual([]);
    expect(changes.at(-1)?.guidedSessionDraft?.exercises.flatMap(item => item.sets)
      .filter(item => item.status === 'performed')).toHaveLength(2);
    const saved = changes.at(-1)?.savedWorkouts[0]!;
    expect(saved.supersetGroups?.[0]).toMatchObject({
      restDurationSeconds: 150,
      restDurationOverridden: true
    });
    expect(saved.supersetGroups?.[0]?.exerciseIds).toEqual(saved.exercises?.map(item => item.id));
    expect(new Set([
      saved.id,
      saved.supersetGroups?.[0]?.id,
      ...saved.exercises!.map(item => item.id),
      ...saved.exercises!.flatMap(item => item.sets.map(set => set.id))
    ]).size).toBe(10);

    await user.click(within(session).getByRole('button', { name: '2 of 3' }));
    await user.click(screen.getByRole('menuitem', { name: 'Finish & review' }));
    const review = within(session).getByRole('heading', { name: 'Session summary' })
      .closest('.strength-guided__review') as HTMLElement;
    await user.click(within(review).getByRole('button', { name: /Edit workout date and time/ }));
    const workoutDate = within(review).getByLabelText('Workout date') as HTMLInputElement;
    const startTime = within(review).getByLabelText('Start time') as HTMLInputElement;
    expect(workoutDate.value).toBeTruthy();
    expect(startTime.value).toBeTruthy();
    fireEvent.change(workoutDate, { target: { value: '2026-10-25' } });
    expect(changes.at(-1)?.guidedSessionDraft?.date).toBe('2026-10-25');
  });

  it('edits the Plank time target and resumes explicit early-duration logging', async () => {
    const user = userEvent.setup();
    const { changes } = renderStatefulStrength();
    await user.click(screen.getByRole('button', { name: 'Add workout' }));
    const picker = screen.getByRole('dialog', { name: 'Add workout' });
    const plank = within(picker).getByRole('heading', { name: 'Plank' }).closest('article')!;
    expect(within(plank).getByText(/1 timed set/)).toBeTruthy();
    await user.click(within(plank).getByRole('button', { name: 'Customize' }));
    let editor = screen.getByRole('dialog', { name: 'Create workout' });
    await user.click(within(editor).getByRole('button', { name: 'Edit Plank' }));
    const exerciseEditor = screen.getByRole('dialog', { name: 'Edit exercise' });
    expect(within(exerciseEditor).getByRole('combobox', { name: 'Set measurement' })).toHaveProperty('value', 'duration');
    expect((within(exerciseEditor).getByRole('spinbutton', { name: 'Set 1 target minutes' }) as HTMLInputElement).value).toBe('3');
    expect((within(exerciseEditor).getByRole('spinbutton', { name: 'Set 1 target seconds' }) as HTMLInputElement).value).toBe('0');
    await user.click(within(exerciseEditor).getByRole('button', { name: 'Done' }));
    editor = screen.getByRole('dialog', { name: 'Create workout' });
    await user.click(within(editor).getByRole('button', { name: 'Save workout' }));
    const savedRegion = screen.getByRole('region', { name: 'My workouts' });
    const savedCard = within(savedRegion).getByRole('heading', { name: 'Plank' }).closest('article')!;
    startGuidedWorkoutFromChoice(within(savedCard).getByRole('button', { name: 'Workout' }), false);

    let session = screen.getByRole('dialog', { name: 'Plank' });
    await user.click(within(session).getByRole('button', { name: 'Skip warmup' }));
    expect(within(session).getByText('Target · 03:00')).toBeTruthy();
    const timer = within(session).getByRole('region', { name: 'Timed exercise' });
    await user.click(within(timer).getByRole('button', { name: 'Start' }));
    expect(changes.at(-1)?.guidedSessionDraft?.exercises[0]?.sets[0]?.status).toBe('pending');
    await user.click(within(timer).getByRole('button', { name: 'Pause' }));
    const resumedData = changes.at(-1)!;
    expect(resumedData.guidedSessionDraft?.exerciseTimer?.status).toBe('paused');
    cleanup();

    const resumed = renderStatefulStrength(resumedData);
    await user.click(screen.getByRole('button', { name: 'Resume' }));
    session = screen.getByRole('dialog', { name: 'Plank' });
    const resumedTimer = within(session).getByRole('region', { name: 'Timed exercise' });
    await user.click(within(resumedTimer).getByRole('button', { name: 'Resume' }));
    await user.clear(within(resumedTimer).getByRole('spinbutton', { name: 'Actual minutes' }));
    await user.clear(within(resumedTimer).getByRole('spinbutton', { name: 'Actual seconds' }));
    await user.type(within(resumedTimer).getByRole('spinbutton', { name: 'Actual seconds' }), '40');
    await user.click(within(session).getByRole('button', { name: 'Log set 1' }));
    expect(resumed.changes.at(-1)?.guidedSessionDraft?.exercises[0]?.sets[0]).toMatchObject({
      status: 'performed',
      actualDurationSeconds: 40
    });
    await user.click(within(session).getByRole('button', { name: 'Finish & review' }));
    const plankResults = within(session).getByRole('region', { name: 'Plank set summary' });
    expect(within(plankResults).getByRole('cell', { name: '1' })).toBeTruthy();
    expect(within(plankResults).getByText('0:40')).toBeTruthy();
    expect(within(plankResults).getByText('First log')).toBeTruthy();
    const plankVolume = within(plankResults).getByRole('group', { name: 'Exercise volume comparison' });
    expect(within(plankVolume).getByText('Volume')).toBeTruthy();
    expect(within(plankVolume).getByText('Unavailable')).toBeTruthy();
    expect(within(plankResults).queryByText('Performed')).toBeNull();
    await user.click(within(session).getByRole('button', { name: 'Finish & save' }));
    await acknowledgeWorkoutOnly(user);
    expect(resumed.changes.at(-1)?.workouts).toHaveLength(1);
    expect(resumed.changes.at(-1)?.workouts[0]?.exercises?.[0]?.sets[0]).toMatchObject({
      measurement: { kind: 'duration', targetDurationSeconds: 180 },
      actualDurationSeconds: 40
    });
  });

  it('saves an editable suggestion plan with independent IDs and leaves the catalogue unchanged', async () => {
    const user = userEvent.setup();
    const upperSuggestion = strengthWorkoutSuggestions.find(item => item.sourceId === 'strength.upper-body')!;
    const originalCatalogueExercises = structuredClone(upperSuggestion.exercises);
    const initialData = createStrengthData();
    initialData.savedWorkouts = [{
      id: 'existing-manual-workout',
      name: 'Existing manual workout',
      muscleIds: ['chest'],
      sharedWith: []
    }];
    initialData.workouts = [{
      id: 'existing-history-record',
      date: '2026-10-20',
      muscleIds: ['chest'],
      workoutName: 'Previously logged session'
    }];
    const { changes } = renderStatefulStrength(initialData);
    await user.click(screen.getByRole('button', { name: 'Add workout' }));

    const picker = screen.getByRole('dialog', { name: 'Add workout' });
    const upperRow = within(picker).getByRole('heading', { name: 'Upper Body' }).closest('article')!;
    expect(within(upperRow).getByText('5 exercises · 15 total sets')).toBeTruthy();
    expect(within(upperRow).getByLabelText(/Estimated duration: \d+ minutes/)).toBeTruthy();
    await user.click(within(upperRow).getByRole('button', { name: 'Customize' }));

    let editor = screen.getByRole('dialog', { name: 'Create workout' });
    const durationBeforeRestEdit = within(editor).getByText(/Estimated duration: \d+ minutes/).textContent;
    const names = [...editor.querySelectorAll('.strength-exercises__name')].map(element => element.textContent);
    expect(names).toEqual(upperSuggestion.exercises.map(exercise => exercise.name));
    const bench = within(editor).getByRole('button', { name: 'Edit Bench Press' });
    await user.click(bench);
    let exerciseEditor = screen.getByRole('dialog', { name: 'Edit exercise' });
    expect(within(exerciseEditor).getByRole('spinbutton', { name: 'Set 1 reps' })).toHaveProperty('value', '12');
    expect(within(exerciseEditor).getByRole('spinbutton', { name: 'Set 2 reps' })).toHaveProperty('value', '10');
    expect(within(exerciseEditor).getByRole('spinbutton', { name: 'Set 3 reps' })).toHaveProperty('value', '8');
    expect(within(exerciseEditor).getByRole('spinbutton', { name: 'Set 1 weight in lb' })).toHaveProperty('value', '');
    await user.selectOptions(within(exerciseEditor).getByRole('combobox', { name: 'Rest duration' }), '60');
    await user.click(within(exerciseEditor).getByRole('button', { name: 'Done' }));
    expect(within(editor).getByText(/Estimated duration: \d+ minutes/).textContent)
      .not.toBe(durationBeforeRestEdit);
    await user.click(within(editor).getByRole('button', { name: 'Save workout' }));

    expect(changes).toHaveLength(1);
    expect(changes[0]!.savedWorkouts.find(workout => workout.id === 'existing-manual-workout'))
      .toEqual(initialData.savedWorkouts[0]);
    expect(changes[0]!.workouts).toEqual(initialData.workouts);
    const saved = changes[0]!.savedWorkouts.find(workout =>
      workout.suggestionSourceId === upperSuggestion.sourceId
    )!;
    expect(saved.exercises?.map(exercise => exercise.name)).toEqual(upperSuggestion.exercises.map(exercise => exercise.name));
    expect(saved.exercises?.map(exercise => exercise.sets.map(set => set.targetReps))).toEqual(
      upperSuggestion.exercises.map(exercise => exercise.sets.map(set => 'targetReps' in set ? set.targetReps : undefined))
    );
    expect(saved.exercises?.flatMap(exercise => exercise.sets).every(set => set.targetLoad === undefined)).toBe(true);
    const identities = [
      saved.id,
      ...(saved.exercises ?? []).map(exercise => exercise.id),
      ...(saved.exercises ?? []).flatMap(exercise => exercise.sets.map(set => set.id))
    ];
    expect(new Set(identities).size).toBe(identities.length);
    expect(upperSuggestion.exercises).toEqual(originalCatalogueExercises);

    const savedWorkout = screen.getByRole('heading', { name: 'Upper Body' }).closest('article')!;
    expect(within(savedWorkout).getAllByRole('button', { name: 'Workout' })).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Add workout' }));
    const savedSuggestionRow = within(screen.getByRole('dialog', { name: 'Add workout' }))
      .getByRole('heading', { name: 'Upper Body' }).closest('article')!;
    await user.click(within(savedSuggestionRow).getByRole('button', { name: 'Edit' }));
    editor = screen.getByRole('dialog', { name: 'Edit saved workout' });
    await user.click(within(editor).getByRole('button', { name: 'Edit Bench Press' }));
    exerciseEditor = screen.getByRole('dialog', { name: 'Edit exercise' });
    const exerciseName = within(exerciseEditor).getByRole('textbox', { name: 'Exercise name' });
    await user.clear(exerciseName);
    await user.type(exerciseName, 'Changed draft only');
    await user.click(within(exerciseEditor).getByRole('button', { name: 'Done' }));
    await user.click(within(editor).getByRole('button', { name: 'Cancel' }));

    expect(changes).toHaveLength(1);
    expect(changes[0]!.savedWorkouts.find(workout => workout.id === saved.id)?.exercises?.[0]?.name)
      .toBe('Bench Press');
    expect(upperSuggestion.exercises).toEqual(originalCatalogueExercises);
  });

  it('saves a suggestion with source identity, then edits the actual saved template without losing its source', async () => {
    const user = userEvent.setup();
    const { changes } = renderStatefulStrength();
    const browse = screen.getByRole('button', { name: 'Add workout' });
    await user.click(browse);
    const picker = screen.getByRole('dialog', { name: 'Add workout' });
    const upperRow = within(picker).getByRole('heading', { name: 'Upper Body' }).closest('article')!;
    await user.click(within(upperRow).getByRole('button', { name: 'Customize' }));
    let editor = screen.getByRole('dialog', { name: 'Create workout' });
    await user.clear(within(editor).getByRole('textbox', { name: 'Workout name' }));
    await user.type(within(editor).getByRole('textbox', { name: 'Workout name' }), 'My upper session');
    await expandMuscleDisclosure(user, editor);
    await user.click(within(editor).getByRole('checkbox', { name: 'Back' }));
    await user.dblClick(within(editor).getByRole('button', { name: 'Save workout' }));

    expect(changes).toHaveLength(1);
    const saved = changes[0]!.savedWorkouts.find(workout =>
      workout.suggestionSourceId === 'strength.upper-body'
    )!;
    expect(saved).toMatchObject({
      name: 'My upper session',
      muscleIds: ['chest', 'biceps', 'triceps', 'shoulders'],
      sharedWith: [],
      suggestionSourceId: 'strength.upper-body'
    });
    await user.click(screen.getByRole('button', { name: 'Add workout' }));
    const addedPicker = screen.getByRole('dialog', { name: 'Add workout' });
    const addedRow = within(addedPicker).getByRole('heading', { name: 'Upper Body' }).closest('article')!;
    expect(within(addedRow).getByRole('status').textContent).toContain('Added');
    await user.click(within(addedRow).getByRole('button', { name: 'Edit' }));
    editor = screen.getByRole('dialog', { name: 'Edit saved workout' });
    expect(within(editor).getByRole('textbox', { name: 'Workout name' })).toHaveProperty('value', 'My upper session');
    await expandMuscleDisclosure(user, editor);
    expect(within(editor).getByRole('checkbox', { name: 'Back' })).toHaveProperty('checked', false);
    expect(within(editor).getByRole('checkbox', { name: 'Chest' })).toHaveProperty('checked', true);
    await user.clear(within(editor).getByRole('textbox', { name: 'Workout name' }));
    await user.type(within(editor).getByRole('textbox', { name: 'Workout name' }), 'Renamed upper');
    await user.click(within(editor).getByRole('button', { name: 'Save workout' }));
    expect(changes).toHaveLength(2);
    expect(changes[1]!.savedWorkouts.find(workout => workout.id === saved.id)).toMatchObject({
      name: 'Renamed upper',
      suggestionSourceId: 'strength.upper-body'
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('offers an explicit instance choice for multiple source-linked templates and reopens deleted suggestions', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.savedWorkouts = [
      {
        id: 'arms-one',
        name: 'Arm day A',
        muscleIds: ['biceps', 'triceps'],
        sharedWith: [],
        suggestionSourceId: 'strength.arms'
      },
      {
        id: 'arms-two',
        name: 'Arm day B',
        muscleIds: ['biceps', 'triceps'],
        sharedWith: [],
        suggestionSourceId: 'strength.arms'
      }
    ];
    const { changes } = renderStatefulStrength(data);
    await user.click(screen.getByRole('button', { name: 'Add workout' }));
    let picker = screen.getByRole('dialog', { name: 'Add workout' });
    let armsRow = within(picker).getByRole('heading', { name: 'Arms' }).closest('article')!;
    expect(within(armsRow).getByRole('status').textContent).toContain('2 added');
    await user.click(within(armsRow).getByRole('button', { name: 'Edit' }));
    const choices = within(armsRow).getByRole('group', { name: 'Choose a saved Arms workout to edit' });
    expect(within(choices).getByText('Arm day A')).toBeTruthy();
    expect(within(choices).getByText('Arm day B')).toBeTruthy();
    await user.click(within(choices).getAllByRole('button', { name: 'Edit' })[1]!);
    const editor = screen.getByRole('dialog', { name: 'Edit saved workout' });
    expect(within(editor).getByRole('textbox', { name: 'Workout name' })).toHaveProperty('value', 'Arm day B');
    await user.click(within(editor).getByRole('button', { name: 'Back to Add workout' }));
    picker = screen.getByRole('dialog', { name: 'Add workout' });
    expect(changes).toHaveLength(0);

    cleanup();
    const singleLinked = createStrengthData();
    singleLinked.savedWorkouts = [data.savedWorkouts[0]!];
    const { changes: deleteChanges } = renderStatefulStrength(singleLinked);
    const savedCard = await openSavedWorkoutMenu(user, 'Arm day A');
    await user.click(within(savedCard).getByRole('button', { name: 'Delete workout' }));
    expect(deleteChanges).toHaveLength(1);
    expect(deleteChanges[0]?.savedWorkouts).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Add workout' }));
    picker = screen.getByRole('dialog', { name: 'Add workout' });
    armsRow = within(picker).getByRole('heading', { name: 'Arms' }).closest('article')!;
    expect(within(armsRow).queryByRole('status')).toBeNull();
    expect(within(armsRow).getByRole('button', { name: 'Customize' })).toBeTruthy();
  });

  it('creates ordered exercises and planned sets with independent load meanings and stable IDs', async () => {
    const user = userEvent.setup();
    const { changes } = renderStatefulStrength();
    await openCreateWorkout(user);
    let workoutDialog = screen.getByRole('dialog', { name: 'Create workout' });
    await user.type(within(workoutDialog).getByRole('textbox', { name: 'Workout name' }), 'Upper strength');
    await user.click(within(workoutDialog).getByRole('checkbox', { name: 'Chest' }));
    await user.click(within(workoutDialog).getByRole('button', { name: 'Add exercise' }));

    let exerciseDialog = screen.getByRole('dialog', { name: 'Add exercise' });
    await user.type(within(exerciseDialog).getByRole('textbox', { name: 'Exercise name' }), 'Bench Press');
    await user.type(within(exerciseDialog).getByRole('textbox', { name: 'Equipment' }), 'Barbell');
    await user.click(within(exerciseDialog).getByRole('checkbox', { name: 'Chest' }));
    await user.selectOptions(within(exerciseDialog).getByLabelText('Load meaning'), 'total');
    const benchWeights = [135, 155, 175, 195, 205];
    for (const [index, weight] of benchWeights.entries()) {
      if (index > 0) await user.click(within(exerciseDialog).getByRole('button', { name: 'Add set' }));
      await user.type(within(exerciseDialog).getByRole('spinbutton', { name: `Set ${index + 1} weight in lb` }), String(weight));
      await user.type(within(exerciseDialog).getByRole('spinbutton', { name: `Set ${index + 1} reps` }), '10');
    }
    await user.selectOptions(within(exerciseDialog).getByLabelText('Rest duration'), '180');
    await user.type(within(exerciseDialog).getByRole('textbox', { name: /^Exercise notes/ }), 'Smooth tempo');
    const exerciseOpener = within(workoutDialog).getByRole('button', { name: 'Add exercise' });
    await user.click(within(exerciseDialog).getByRole('button', { name: 'Done' }));
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(document.activeElement).toBe(exerciseOpener);
    expect(changes).toHaveLength(0);

    await user.click(within(workoutDialog).getByRole('button', { name: 'Add exercise' }));
    exerciseDialog = screen.getByRole('dialog', { name: 'Add exercise' });
    await user.type(within(exerciseDialog).getByRole('textbox', { name: 'Exercise name' }), 'Tricep Extensions');
    await user.type(within(exerciseDialog).getByRole('textbox', { name: 'Equipment' }), 'Dumbbells');
    await user.click(within(exerciseDialog).getByRole('checkbox', { name: 'Triceps' }));
    await user.selectOptions(within(exerciseDialog).getByLabelText('Load meaning'), 'per-dumbbell');
    await user.type(within(exerciseDialog).getByRole('spinbutton', { name: 'Set 1 weight in lb' }), '40');
    await user.type(within(exerciseDialog).getByRole('spinbutton', { name: 'Set 1 reps' }), '10');
    await user.click(within(exerciseDialog).getByRole('button', { name: 'Add set' }));
    await user.type(within(exerciseDialog).getByRole('spinbutton', { name: 'Set 2 weight in lb' }), '40');
    await user.type(within(exerciseDialog).getByRole('spinbutton', { name: 'Set 2 reps' }), '10');
    await user.click(within(exerciseDialog).getByRole('button', { name: 'Add set' }));
    await user.type(within(exerciseDialog).getByRole('spinbutton', { name: 'Set 3 weight in lb' }), '40');
    await user.type(within(exerciseDialog).getByRole('spinbutton', { name: 'Set 3 reps' }), '8');
    await user.selectOptions(within(exerciseDialog).getByLabelText('Rest duration'), '120');
    await user.click(within(exerciseDialog).getByRole('button', { name: 'Done' }));

    await user.click(within(workoutDialog).getByRole('button', { name: 'Move Bench Press down' }));
    await user.click(within(workoutDialog).getByRole('button', { name: 'Save workout' }));
    expect(changes).toHaveLength(1);
    const saved = changes[0]!.savedWorkouts[0]!;
    expect(saved).toMatchObject({
      name: 'Upper strength',
      muscleIds: ['chest'],
      sharedWith: [],
      exercises: [
        {
          name: 'Tricep Extensions',
          equipment: 'Dumbbells',
          muscleIds: ['triceps'],
          restDurationSeconds: 120,
          sets: [
            { targetReps: 10, targetLoad: { kind: 'external', meaning: 'per-dumbbell', value: 40, unit: 'lb' } },
            { targetReps: 10, targetLoad: { kind: 'external', meaning: 'per-dumbbell', value: 40, unit: 'lb' } },
            { targetReps: 8, targetLoad: { kind: 'external', meaning: 'per-dumbbell', value: 40, unit: 'lb' } }
          ]
        },
        {
          name: 'Bench Press',
          equipment: 'Barbell',
          notes: 'Smooth tempo',
          restDurationSeconds: 180,
          sets: benchWeights.map(value => ({
            targetReps: 10,
            targetLoad: { kind: 'external', meaning: 'total', value, unit: 'lb' }
          }))
        }
      ]
    });
    expect(new Set(saved.exercises?.map(exercise => exercise.id)).size).toBe(2);
    expect(new Set(saved.exercises?.flatMap(exercise => exercise.sets.map(set => set.id))).size).toBe(8);
    expect(saved.exercises?.[1]?.sets.map(set => set.id)).toHaveLength(5);

    cleanup();
    const reopened = renderStatefulStrength(changes[0]!);
    let savedCard = await openSavedWorkoutMenu(user, 'Upper strength');
    await user.click(within(savedCard).getByRole('button', { name: 'Edit workout' }));
    workoutDialog = screen.getByRole('dialog', { name: 'Edit saved workout' });
    const benchRow = within(workoutDialog).getByRole('heading', { name: 'Bench Press' }).closest('li')!;
    await user.click(within(benchRow).getByRole('button', { name: 'Edit' }));
    exerciseDialog = screen.getByRole('dialog', { name: 'Edit exercise' });
    expect(within(exerciseDialog).getByRole('spinbutton', { name: 'Set 1 weight in lb' })).toHaveProperty('value', '135');
    expect(within(exerciseDialog).getByRole('spinbutton', { name: 'Set 5 reps' })).toHaveProperty('value', '10');
    await user.clear(within(exerciseDialog).getByRole('spinbutton', { name: 'Set 1 weight in lb' }));
    await user.type(within(exerciseDialog).getByRole('spinbutton', { name: 'Set 1 weight in lb' }), '140');
    await user.click(within(exerciseDialog).getByRole('button', { name: 'Remove set 5' }));
    const originalBenchId = saved.exercises?.[1]?.id;
    const originalFirstSetId = saved.exercises?.[1]?.sets[0]?.id;
    await user.click(within(exerciseDialog).getByRole('button', { name: 'Done' }));
    expect(document.activeElement).toBe(within(benchRow).getByRole('button', { name: 'Edit' }));
    await user.click(within(workoutDialog).getByRole('button', { name: 'Remove Tricep Extensions' }));
    await user.click(within(workoutDialog).getByRole('button', { name: 'Save workout' }));
    expect(reopened.changes).toHaveLength(1);
    const edited = reopened.changes[0]!.savedWorkouts[0]!;
    expect(edited.exercises).toHaveLength(1);
    expect(edited.exercises?.[0]?.id).toBe(originalBenchId);
    expect(edited.exercises?.[0]?.sets).toHaveLength(4);
    expect(edited.exercises?.[0]?.sets[0]).toMatchObject({
      id: originalFirstSetId,
      targetLoad: { kind: 'external', meaning: 'total', value: 140, unit: 'lb' }
    });
    expect(changes).toHaveLength(1);
    savedCard = await openSavedWorkoutMenu(user, 'Upper strength');
    await user.click(within(savedCard).getByRole('button', { name: 'Edit workout' }));
    workoutDialog = screen.getByRole('dialog', { name: 'Edit saved workout' });
    await user.click(within(workoutDialog).getByRole('button', { name: 'Remove Bench Press' }));
    await user.click(within(workoutDialog).getByRole('button', { name: 'Save workout' }));
    expect(reopened.changes).toHaveLength(2);
    expect(reopened.changes[1]!.savedWorkouts[0]).not.toHaveProperty('exercises');
  });

  it('keeps exercise drafts isolated across child Escape, bodyweight validation, and parent Cancel', async () => {
    const user = userEvent.setup();
    const { onChange } = renderStrength();
    const createWorkout = screen.getByRole('button', { name: 'Add workout' });
    await openCreateWorkout(user);
    let workoutDialog = screen.getByRole('dialog', { name: 'Create workout' });
    const workoutName = within(workoutDialog).getByRole('textbox', { name: 'Workout name' });
    await user.type(workoutName, 'Bodyweight day');
    const addExercise = within(workoutDialog).getByRole('button', { name: /Add exercise/ });
    await user.click(addExercise);
    let exerciseDialog = screen.getByRole('dialog', { name: 'Add exercise' });
    await user.type(within(exerciseDialog).getByRole('textbox', { name: 'Exercise name' }), 'Push-up');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Add exercise' })).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Create workout' })).toBe(workoutDialog);
    expect(document.activeElement).toBe(addExercise);
    expect(within(workoutDialog).getByRole('textbox', { name: 'Workout name' })).toHaveProperty('value', 'Bodyweight day');
    expect(onChange).not.toHaveBeenCalled();

    await user.click(addExercise);
    exerciseDialog = screen.getByRole('dialog', { name: 'Add exercise' });
    await user.type(within(exerciseDialog).getByRole('textbox', { name: 'Exercise name' }), 'Draft only');
    await user.click(within(exerciseDialog).getByRole('button', { name: 'Cancel' }));
    expect(document.activeElement).toBe(addExercise);
    expect(within(workoutDialog).queryByRole('heading', { name: 'Draft only' })).toBeNull();

    await user.click(addExercise);
    exerciseDialog = screen.getByRole('dialog', { name: 'Add exercise' });
    await user.type(within(exerciseDialog).getByRole('textbox', { name: 'Exercise name' }), 'Push-up');
    await user.type(within(exerciseDialog).getByRole('textbox', { name: 'Equipment' }), 'Bodyweight');
    await user.click(within(exerciseDialog).getByRole('checkbox', { name: 'Chest' }));
    await user.selectOptions(within(exerciseDialog).getByLabelText('Load meaning'), 'total');
    await user.selectOptions(within(exerciseDialog).getByLabelText('Load meaning'), 'bodyweight');
    expect(within(exerciseDialog).queryByRole('spinbutton', { name: /weight/i })).toBeNull();
    await user.click(within(exerciseDialog).getByRole('button', { name: 'Done' }));
    exerciseDialog = screen.getByRole('dialog', { name: 'Add exercise' });
    expect(within(exerciseDialog).getByText(/1 to 1000/)).toBeTruthy();
    await user.type(within(exerciseDialog).getByRole('spinbutton', { name: /Set 1 reps/ }), '12');
    await user.selectOptions(within(exerciseDialog).getByLabelText('Rest duration'), 'custom');
    await user.clear(within(exerciseDialog).getByRole('spinbutton', { name: 'Custom rest duration in seconds' }));
    await user.type(within(exerciseDialog).getByRole('spinbutton', { name: 'Custom rest duration in seconds' }), '240');
    await user.type(within(exerciseDialog).getByRole('textbox', { name: /^Exercise notes/ }), 'Pause at the bottom');
    await user.click(within(exerciseDialog).getByRole('button', { name: 'Done' }));
    expect(onChange).not.toHaveBeenCalled();
    expect(within(workoutDialog).getByRole('heading', { name: 'Push-up' })).toBeTruthy();
    await user.click(within(workoutDialog).getByRole('button', { name: 'Cancel' }));
    expect(onChange).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(createWorkout);
  });

  it('keeps exercise-free saved workouts valid and does not change completed history when editing a template', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.savedWorkouts = [{
      id: 'legacy-template',
      name: 'Legacy Bench',
      muscleIds: ['chest'],
      sharedWith: ['sample-person-morgan']
    }];
    data.workouts = [{
      id: 'completed-bench',
      date: '2026-10-21',
      muscleIds: ['chest'],
      savedWorkoutId: 'legacy-template',
      workoutName: 'Legacy Bench',
      startedAt: '2026-10-21T10:00:00.000Z',
      finishedAt: '2026-10-21T10:30:00.000Z',
      timeZone: 'UTC',
      exercises: [{
        id: 'historical-bench',
        name: 'Bench Press',
        muscleIds: ['chest'],
        equipment: 'Barbell',
        restDurationSeconds: 180,
        sets: [{
          id: 'historical-bench-set',
          targetReps: 10,
          targetLoad: { kind: 'external', meaning: 'total', value: 135, unit: 'lb' },
          status: 'performed',
          actualReps: 10,
          actualLoad: { kind: 'external', meaning: 'total', value: 135, unit: 'lb' },
          confirmedAt: '2026-10-21T10:10:00.000Z'
        }]
      }]
    }];
    const historyBefore = structuredClone(data.workouts);
    const { onChange } = renderStrength(data);
    const savedCard = await openSavedWorkoutMenu(user, 'Legacy Bench');
    await user.click(within(savedCard).getByRole('button', { name: 'Edit workout' }));
    let workoutDialog = screen.getByRole('dialog', { name: 'Edit saved workout' });
    await user.clear(within(workoutDialog).getByRole('textbox', { name: 'Workout name' }));
    await user.type(within(workoutDialog).getByRole('textbox', { name: 'Workout name' }), 'Renamed Bench');
    expect(within(workoutDialog).getByRole('button', { name: 'Choose people, Morgan Reed' })).toBeTruthy();
    await user.click(within(workoutDialog).getByRole('button', { name: 'Add exercise' }));
    let exerciseDialog = screen.getByRole('dialog', { name: 'Add exercise' });
    await user.type(within(exerciseDialog).getByRole('textbox', { name: 'Exercise name' }), 'Bench Press');
    await user.type(within(exerciseDialog).getByRole('textbox', { name: 'Equipment' }), 'Barbell');
    await user.click(within(exerciseDialog).getByRole('checkbox', { name: 'Chest' }));
    await user.selectOptions(within(exerciseDialog).getByLabelText('Load meaning'), 'total');
    expect(within(exerciseDialog).getByText('Muscle groups', { selector: '.strength-muscle-disclosure__label' })).toBeTruthy();
    expect(within(exerciseDialog).getByText('Exercise details', { selector: 'summary > span:first-child' })).toBeTruthy();
    expect(within(exerciseDialog).queryByLabelText('Weight unit')).toBeNull();
    await user.type(within(exerciseDialog).getByRole('spinbutton', { name: /Set 1 weight in /i }), '70');
    await user.type(within(exerciseDialog).getByRole('spinbutton', { name: 'Set 1 reps' }), '8');
    await user.click(within(exerciseDialog).getByRole('button', { name: 'Done' }));
    await user.click(within(workoutDialog).getByRole('button', { name: 'Save workout' }));
    expect(onChange).toHaveBeenCalledOnce();
    const next = onChange.mock.calls[0]![0];
    expect(next.savedWorkouts[0]).toMatchObject({
      id: 'legacy-template',
      name: 'Renamed Bench',
      sharedWith: ['sample-person-morgan'],
      exercises: [{
        name: 'Bench Press',
        sets: [{ targetLoad: { kind: 'external', meaning: 'total', value: 70, unit: data.settings.weightUnit } }]
      }]
    });
    expect(next.workouts).toEqual(historyBefore);
    expect(next.workouts[0]?.workoutName).toBe('Legacy Bench');
  });

  it('copies the current workout last set into the current inputs without logging or advancing', async () => {
    const user = userEvent.setup();
    const data = guidedCopyFixtureData();
    const { changes } = renderStatefulStrength(data);
    startGuidedWorkoutFromChoice();
    const dialog = screen.getByRole('dialog', { name: 'Copy test workout' });

    await user.click(within(dialog).getByRole('button', { name: 'Log set 1' }));
    await user.click(within(dialog).getByRole('button', { name: 'Set 2, pending' }));
    const changeCount = changes.length;
    const historyBefore = structuredClone(data.workouts);
    const restTimer = within(dialog).getByRole('region', { name: 'Rest timer' });
    const restActionName = within(restTimer).getByRole('button', { name: /Start rest timer|Pause rest timer/ }).getAttribute('aria-label')
      ?? within(restTimer).getByRole('button', { name: /Start rest timer|Pause rest timer/ }).textContent
      ?? '';

    await user.click(within(dialog).getByRole('button', {
      name: "Copy values from this workout's last set, Bench Press, to the current set"
    }));

    expect((within(dialog).getByRole('spinbutton', { name: 'Weight (lb)' }) as HTMLInputElement).value).toBe('100');
    expect((within(dialog).getByRole('spinbutton', { name: 'Reps' }) as HTMLInputElement).value).toBe('8');
    expect(within(dialog).getByText('Copied')).toBeTruthy();
    expect(changes).toHaveLength(changeCount);
    expect(changes.at(-1)?.guidedSessionDraft?.exercises[0]?.sets.map(set => set.status))
      .toEqual(['performed', 'pending']);
    expect(within(dialog).getByRole('heading', { name: 'Bench Press' })).toBeTruthy();
    expect(data.workouts).toEqual(historyBefore);
    await user.click(within(restTimer).getByRole('button', { name: restActionName }));
    expect((within(dialog).getByRole('spinbutton', { name: 'Weight (lb)' }) as HTMLInputElement).value).toBe('100');
    expect((within(dialog).getByRole('spinbutton', { name: 'Reps' }) as HTMLInputElement).value).toBe('8');
  });

  it('copies the exact previous workout set and preserves a valid zero load', async () => {
    const user = userEvent.setup();
    const data = guidedCopyFixtureData([
      {
        id: 'guided-copy-history-set-1',
        targetReps: 8,
        targetLoad: { kind: 'external', meaning: 'total', value: 100, unit: 'lb' },
        status: 'performed',
        actualReps: 5,
        actualLoad: { kind: 'external', meaning: 'total', value: 77, unit: 'lb' },
        confirmedAt: '2026-10-20T10:10:00.000Z'
      },
      {
        id: 'guided-copy-history-set-2',
        targetReps: 10,
        targetLoad: { kind: 'external', meaning: 'total', value: 110, unit: 'lb' },
        status: 'performed',
        actualReps: 9,
        actualLoad: { kind: 'external', meaning: 'total', value: 0, unit: 'lb' },
        confirmedAt: '2026-10-20T10:20:00.000Z'
      }
    ]);
    const { changes } = renderStatefulStrength(data);
    startGuidedWorkoutFromChoice();
    const dialog = screen.getByRole('dialog', { name: 'Copy test workout' });
    await user.click(within(dialog).getByRole('button', { name: 'Set 2, pending' }));
    const changeCount = changes.length;
    const historyBefore = structuredClone(data.workouts);

    const copyButton = within(dialog).getByRole('button', {
      name: 'Copy values from last workout, set 2 for Bench Press, to the current set'
    });
    copyButton.focus();
    await user.keyboard('{Enter}');

    expect((within(dialog).getByRole('spinbutton', { name: 'Weight (lb)' }) as HTMLInputElement).value).toBe('0');
    expect((within(dialog).getByRole('spinbutton', { name: 'Reps' }) as HTMLInputElement).value).toBe('9');
    expect(within(dialog).getByText('Copied')).toBeTruthy();
    expect(changes).toHaveLength(changeCount);
    expect(changes.at(-1)?.guidedSessionDraft?.exercises[0]?.sets[1]?.status).toBe('pending');
    expect(data.workouts).toEqual(historyBefore);
  });

  it('keeps reference tiles informational when the previous load is incompatible or missing', async () => {
    const user = userEvent.setup();
    const data = guidedCopyFixtureData([{
      id: 'guided-copy-history-set-1',
      targetReps: 8,
      targetLoad: { kind: 'external', meaning: 'total', value: 100, unit: 'lb' },
      status: 'performed',
      actualReps: 7,
      actualLoad: { kind: 'external', meaning: 'per-dumbbell', value: 25, unit: 'lb' },
      confirmedAt: '2026-10-20T10:10:00.000Z'
    }, {
      id: 'guided-copy-history-set-2',
      targetReps: 10,
      targetLoad: { kind: 'external', meaning: 'total', value: 110, unit: 'lb' },
      status: 'performed',
      actualReps: 6,
      confirmedAt: '2026-10-20T10:20:00.000Z'
    }]);
    renderStatefulStrength(data);
    startGuidedWorkoutFromChoice();
    const dialog = screen.getByRole('dialog', { name: 'Copy test workout' });
    expect(within(dialog).queryByRole('button', {
      name: 'Copy values from last workout, set 1 for Bench Press, to the current set'
    })).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Set 2, pending' }));
    expect(within(dialog).getByText('6 reps')).toBeTruthy();
    expect(within(dialog).queryByRole('button', {
      name: 'Copy values from last workout, set 2 for Bench Press, to the current set'
    })).toBeNull();
  });

  it('does not offer a previous-workout shortcut when equipment differs', async () => {
    const data = guidedCopyFixtureData([{
      id: 'guided-copy-history-equipment-set',
      targetReps: 8,
      targetLoad: { kind: 'external', meaning: 'total', value: 100, unit: 'lb' },
      status: 'performed',
      actualReps: 8,
      actualLoad: { kind: 'external', meaning: 'total', value: 90, unit: 'lb' },
      confirmedAt: '2026-10-20T10:10:00.000Z'
    }]);
    data.workouts[0]!.exercises![0]!.equipment = 'Dumbbells';
    renderStatefulStrength(data);
    startGuidedWorkoutFromChoice();
    const dialog = screen.getByRole('dialog', { name: 'Copy test workout' });

    expect(within(dialog).getByText('90 lb × 8 reps')).toBeTruthy();
    expect(within(dialog).queryByRole('button', {
      name: 'Copy values from last workout, set 1 for Bench Press, to the current set'
    })).toBeNull();
  });

  it('keeps reference tiles inactive when no usable performance is available', async () => {
    renderStatefulStrength(guidedCopyFixtureData());
    startGuidedWorkoutFromChoice();
    const dialog = screen.getByRole('dialog', { name: 'Copy test workout' });

    expect(within(dialog).getByText('No previous set')).toBeTruthy();
    expect(within(dialog).getByText('No previous performance')).toBeTruthy();
    expect(within(dialog).queryByText(/Estimated duration/)).toBeNull();
    expect(within(dialog).queryByText('Edit date and time')).toBeNull();
    expect(within(dialog).queryByRole('button', { name: /Copy values from this workout/ })).toBeNull();
    expect(within(dialog).queryByRole('button', { name: /Copy values from last workout/ })).toBeNull();
  });

  it('starts, resumes, skips, adds an extra set, reviews, and saves one immutable guided workout', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.savedWorkouts = [{
      id: 'guided-workout-template',
      name: 'Upper body',
      muscleIds: ['chest', 'triceps'],
      sharedWith: ['sample-person-avery'],
      exercises: [
        {
          id: 'guided-bench',
          name: 'Bench Press',
          muscleIds: ['chest'],
          equipment: 'Barbell',
          loadMeaning: 'total',
          restDurationSeconds: 180,
          sets: [135, 155, 175, 195, 205].map((weight, index) => ({
            id: `guided-bench-set-${index + 1}`,
            targetReps: 10,
            targetLoad: { kind: 'external' as const, meaning: 'total' as const, value: weight, unit: 'lb' as const }
          }))
        },
        {
          id: 'guided-triceps',
          name: 'Tricep Extensions',
          muscleIds: ['triceps'],
          equipment: 'Dumbbells',
          loadMeaning: 'per-dumbbell',
          restDurationSeconds: 120,
          sets: [10, 10, 8].map((reps, index) => ({
            id: `guided-triceps-set-${index + 1}`,
            targetReps: reps,
            targetLoad: { kind: 'external' as const, meaning: 'per-dumbbell' as const, value: 40, unit: 'lb' as const }
          }))
        }
      ]
    }];
    data.workouts = [{
      id: 'guided-previous-workout',
      date: '2026-10-20',
      muscleIds: ['chest'],
      savedWorkoutId: 'guided-workout-template',
      workoutName: 'Upper body',
      startedAt: '2026-10-20T10:00:00.000Z',
      finishedAt: '2026-10-20T10:30:00.000Z',
      timeZone: 'UTC',
      exercises: [{
        id: 'guided-bench',
        name: 'Bench Press',
        muscleIds: ['chest'],
        equipment: 'Barbell',
        restDurationSeconds: 180,
        sets: [{
          id: 'guided-bench-set-1',
          targetReps: 10,
          targetLoad: { kind: 'external', meaning: 'total', value: 135, unit: 'lb' },
          status: 'performed',
          actualReps: 8,
          actualLoad: { kind: 'external', meaning: 'total', value: 120, unit: 'lb' },
          confirmedAt: '2026-10-20T10:10:00.000Z'
        }]
      }]
    }];
    const { changes } = renderStatefulStrength(data);
    const startButton = screen.getByRole('button', { name: 'Workout' });
    startGuidedWorkoutFromChoice(startButton);

    let dialog = screen.getByRole('dialog', { name: 'Upper body' });
    expect(within(dialog).queryByText(/Previous matching workout/)).toBeNull();
    expect(within(dialog).getByText('Last workout · Set 1')).toBeTruthy();
    expect(within(dialog).getByText('120 lb × 8 reps')).toBeTruthy();
    expect(within(dialog).queryByText(/Oct 20, 2026/)).toBeNull();
    const exerciseChoice = within(dialog).getByRole('button', { name: '2 of 3' });
    expect(exerciseChoice).toBeTruthy();
    await user.click(exerciseChoice);
    const navigationMenu = screen.getByRole('menu', { name: 'Workout navigation' });
    expect(navigationMenu.style.position).toBe('fixed');
    const benchMenuItem = within(navigationMenu).getByRole('menuitem', { name: /Bench Press/ });
    expect(benchMenuItem.getAttribute('aria-current')).toBe('true');
    const warmupMenuItem = within(navigationMenu).getByRole('menuitem', { name: /Warmup · 10 min/ });
    expect(document.activeElement).toBe(warmupMenuItem);
    await user.click(within(dialog).getByRole('spinbutton', { name: 'Weight (lb)' }));
    expect(screen.queryByRole('menu', { name: 'Workout navigation' })).toBeNull();
    expect(document.activeElement).toBe(within(dialog).getByRole('spinbutton', { name: 'Weight (lb)' }));
    await user.click(exerciseChoice);
    const reopenedNavigationMenu = screen.getByRole('menu', { name: 'Workout navigation' });
    const reopenedWarmupMenuItem = within(reopenedNavigationMenu)
      .getByRole('menuitem', { name: /Warmup · 10 min/ });
    expect(document.activeElement).toBe(reopenedWarmupMenuItem);
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(within(reopenedNavigationMenu).getByRole('menuitem', { name: /Bench Press/ }));
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(within(reopenedNavigationMenu).getByRole('menuitem', { name: /Tricep Extensions/ }));
    await user.keyboard('{Home}');
    expect(document.activeElement).toBe(reopenedWarmupMenuItem);
    await user.click(within(reopenedNavigationMenu).getByRole('menuitem', { name: /Tricep Extensions/ }));
    expect(document.activeElement).toBe(exerciseChoice);
    expect(within(dialog).getByRole('heading', { name: 'Tricep Extensions' })).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: '3 of 3' }));
    await user.click(screen.getByRole('menuitem', { name: /Bench Press/ }));
    const progress = within(dialog).getByRole('group', { name: 'Bench Press set progress' });
    const firstSet = within(progress).getByRole('button', { name: 'Set 1, pending' });
    expect(firstSet.getAttribute('aria-current')).toBe('step');
    expect(firstSet.textContent).toBe('1');
    await user.click(within(dialog).getByRole('button', { name: 'Increase weight by 5 lb' }));
    expect((within(dialog).getByRole('spinbutton', { name: 'Weight (lb)' }) as HTMLInputElement).value).toBe('140');
    await user.clear(within(dialog).getByRole('spinbutton', { name: 'Weight (lb)' }));
    await user.type(within(dialog).getByRole('spinbutton', { name: 'Weight (lb)' }), '140');
    await user.clear(within(dialog).getByRole('spinbutton', { name: 'Reps' }));
    await user.type(within(dialog).getByRole('spinbutton', { name: 'Reps' }), '8');
    await user.click(within(dialog).getByRole('button', { name: 'Log set 1' }));
    expect(within(dialog).getByText('140 lb × 8 reps')).toBeTruthy();
    expect(within(dialog).getByText('Previous set')).toBeTruthy();
    expect(within(progress).getByRole('button', { name: /Set 1, performed/ }).textContent).toBe('✓');
    expect(changes.at(-1)?.guidedSessionDraft?.exercises[0]?.sets[0]).toMatchObject({
      status: 'performed',
      actualReps: 8,
      actualLoad: { value: 140, unit: 'lb', meaning: 'total' }
    });
    expect((within(dialog).getByRole('spinbutton', { name: 'Weight (lb)' }) as HTMLInputElement).value).toBe('155');
    await user.clear(within(dialog).getByRole('spinbutton', { name: 'Weight (lb)' }));
    await user.type(within(dialog).getByRole('spinbutton', { name: 'Weight (lb)' }), '145');
    await user.click(within(progress).getByRole('button', { name: 'Set 1, performed, 140 lb total × 8 reps' }));
    expect(within(dialog).queryByRole('button', { name: 'Save correction' })).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Save changes' })).toBeNull();
    await user.click(within(progress).getByRole('button', { name: 'Set 2, pending' }));
    expect((within(dialog).getByRole('spinbutton', { name: 'Weight (lb)' }) as HTMLInputElement).value).toBe('145');

    const resumedData = changes.at(-1)!;
    cleanup();
    const { changes: resumedChanges } = renderStatefulStrength(resumedData);
    const resume = screen.getByRole('button', { name: 'Resume' });
    await user.click(resume);
    dialog = screen.getByRole('dialog', { name: 'Upper body' });
    expect(within(dialog).getByRole('button', { name: 'Set 2, pending' })).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Skip set' }));
    expect(within(dialog).getByRole('button', { name: 'Set 2, skipped' }).textContent).toBe('×');
    await user.click(within(dialog).getByRole('button', { name: 'Next exercise' }));
    expect(within(dialog).getByRole('heading', { name: 'Tricep Extensions' })).toBeTruthy();
    expect(dialog.querySelector('.strength-guided__performance-context')?.textContent?.replace(/\s+/g, ' ').trim())
      .toBe('Bench Press');
    expect(within(dialog).getByText('140 lb × 8 reps')).toBeTruthy();
    expect((within(dialog).getByRole('spinbutton', { name: 'Per dumbbell (lb)' }) as HTMLInputElement).value).toBe('40');
    await user.click(within(dialog).getByRole('button', { name: 'Set 3, pending' }));
    await user.click(within(dialog).getByRole('button', { name: 'Add set' }));
    expect(within(dialog).getByRole('button', { name: 'Set 4, pending' })).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Notes' }));
    const notesDialog = screen.getByRole('dialog', { name: 'Workout notes' });
    await user.type(within(notesDialog).getByRole('textbox', { name: 'Notes for Tricep Extensions' }), 'Keep elbows steady.');
    await user.type(within(notesDialog).getByRole('textbox', { name: 'Workout notes' }), 'Steady session.');
    await user.click(within(notesDialog).getByRole('button', { name: 'Cancel' }));
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Notes' }));
    await user.click(within(dialog).getByRole('button', { name: 'Notes' }));
    const reopenedNotes = screen.getByRole('dialog', { name: 'Workout notes' });
    expect((within(reopenedNotes).getByRole('textbox', { name: 'Notes for Tricep Extensions' }) as HTMLTextAreaElement).value).toBe('');
    expect((within(reopenedNotes).getByRole('textbox', { name: 'Workout notes' }) as HTMLTextAreaElement).value).toBe('');
    await user.type(within(reopenedNotes).getByRole('textbox', { name: 'Notes for Tricep Extensions' }), 'Keep elbows steady.');
    await user.type(within(reopenedNotes).getByRole('textbox', { name: 'Workout notes' }), 'Steady session.');
    await user.click(within(reopenedNotes).getByRole('button', { name: 'Done' }));
    await user.click(within(dialog).getByRole('button', { name: '3 of 3' }));
    await user.click(screen.getByRole('menuitem', { name: 'Finish & review' }));
    expect(within(dialog).getByRole('heading', { name: 'Session summary' })).toBeTruthy();
    const summary = within(dialog).getByRole('group', { name: 'Workout summary' });
    expect([...summary.querySelectorAll('.strength-guided__summary-metric')]
      .map(metric =>
        `${metric.querySelector('.strength-guided__summary-count')?.textContent} `
        + `${metric.querySelector('.strength-guided__summary-label')?.textContent}`
      ))
      .toEqual(['2 exercises', '1 set', '7 sets unfinished', '1 set skipped']);
    expect(within(dialog).getByRole('group', { name: 'Workout participants' }).textContent).toContain('Avery');
    await user.click(within(dialog).getByRole('button', { name: 'Finish & save' }));
    await acknowledgeWorkoutOnly(user);

    const finished = resumedChanges.at(-1)!;
    expect(finished.guidedSessionDraft).toBeUndefined();
    expect(finished.workouts).toHaveLength(2);
    expect(finished.workouts[0]).toMatchObject({ id: 'guided-previous-workout' });
    expect(finished.workouts[1]).toMatchObject({
      savedWorkoutId: 'guided-workout-template',
      workoutName: 'Upper body',
      sharedWith: ['sample-person-avery'],
      notes: 'Steady session.',
      muscleIds: ['chest']
    });
    expect(finished.workouts[1]?.exercises?.[0]?.sets.map(set => set.status))
      .toEqual(['performed', 'skipped', 'pending', 'pending', 'pending']);
    expect(finished.workouts[1]?.exercises?.[0]?.sets[0]).toMatchObject({
      actualReps: 8,
      actualLoad: { value: 140, unit: 'lb', meaning: 'total' }
    });
    expect(finished.workouts[1]?.exercises?.[1]).toMatchObject({
      id: 'guided-triceps',
      notes: 'Keep elbows steady.'
    });
    expect(finished.workouts[1]?.exercises?.[1]?.sets.map(set => set.status))
      .toEqual(['pending', 'pending', 'pending', 'pending']);
    expect(finished.savedWorkouts[0]?.exercises?.[0]?.sets[0]?.targetLoad).toEqual({
      kind: 'external', meaning: 'total', value: 135, unit: 'lb'
    });
  });

  it('shows the configured exercise details in an accessible modal and restores focus on Escape', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.savedWorkouts = [{
      id: 'exercise-details-workout',
      name: 'Exercise details workout',
      muscleIds: ['chest', 'back'],
      sharedWith: [],
      exercises: [
        {
          id: 'exercise-details-dumbbells',
          name: 'Dumbbell Bench Press',
          muscleIds: ['chest'],
          equipment: 'Dumbbells',
          loadMeaning: 'per-dumbbell',
          restDurationSeconds: 60,
          sets: [1, 2].map(index => ({
            id: `exercise-details-press-${index}`,
            targetReps: 10,
            targetLoad: { kind: 'external' as const, meaning: 'per-dumbbell' as const, value: 25, unit: 'kg' as const }
          }))
        },
        {
          id: 'exercise-details-row',
          name: 'Cable Row',
          muscleIds: ['back'],
          equipment: 'Cable machine',
          loadMeaning: 'total',
          restDurationSeconds: 60,
          sets: [1, 2].map(index => ({
            id: `exercise-details-row-${index}`,
            targetReps: 12,
            targetLoad: { kind: 'external' as const, meaning: 'total' as const, value: 40, unit: 'kg' as const }
          }))
        }
      ],
      supersetGroups: [{
        id: 'exercise-details-superset',
        exerciseIds: ['exercise-details-dumbbells', 'exercise-details-row'],
        restDurationSeconds: 60,
        restDurationOverridden: false
      }]
    }];
    renderStatefulStrength(data);
    startGuidedWorkoutFromChoice();

    const workout = screen.getByRole('dialog', { name: 'Exercise details workout' });
    const detailsButton = within(workout).getByRole('button', { name: 'Exercise details' });
    expect(within(workout).getByRole('spinbutton', { name: 'Per dumbbell (lb)' })).toBeTruthy();
    expect(within(workout).queryByText(/Dumbbells · per dumbbell/)).toBeNull();

    detailsButton.focus();
    await user.keyboard('{Enter}');
    const details = screen.getByRole('dialog', { name: 'Exercise details' });
    expect(within(details).getByText('Dumbbells')).toBeTruthy();
    expect(within(details).getByText('per dumbbell')).toBeTruthy();
    expect(within(details).getByText('lb')).toBeTruthy();
    expect(within(details).getByText('Cable Row')).toBeTruthy();
    expect(within(details).getByText('01:00')).toBeTruthy();
    expect(within(workout).getByText(/Round 1 of 2/)).toBeTruthy();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Exercise details' })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(detailsButton));
  });

  it('keeps Close as the final workout-menu action and resumes the same workout draft', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.savedWorkouts = [{
      id: 'menu-close-workout',
      name: 'Menu close workout',
      muscleIds: ['chest'],
      sharedWith: [],
      exercises: [{
        id: 'menu-close-bench',
        name: 'Bench Press',
        muscleIds: ['chest'],
        equipment: 'Barbell',
        loadMeaning: 'total',
        restDurationSeconds: 60,
        sets: [1, 2].map(index => ({
          id: `menu-close-set-${index}`,
          targetReps: 10,
          targetLoad: { kind: 'external' as const, meaning: 'total' as const, value: 100, unit: 'lb' as const }
        }))
      }]
    }];
    renderStatefulStrength(data);
    startGuidedWorkoutFromChoice();

    let workout = screen.getByRole('dialog', { name: 'Menu close workout' });
    expect(within(workout).queryByRole('button', { name: 'Pause and close workout' })).toBeNull();
    await user.click(within(workout).getByRole('button', { name: 'Log set 1' }));
    await user.click(within(workout).getByRole('button', { name: '2 of 2' }));
    const menu = screen.getByRole('menu', { name: 'Workout navigation' });
    const menuItems = within(menu).getAllByRole('menuitem');
    expect(menuItems.at(-1)?.textContent?.trim()).toBe('Close');
    expect(within(menu).getByRole('menuitem', { name: 'Finish & review' })).toBeTruthy();
    expect(within(menu).getByRole('menuitem', { name: 'Discard workout' })).toBeTruthy();
    expect(within(menu).getByRole('menuitem', { name: 'Edit exercise details' })).toBeTruthy();

    await user.keyboard('{End}');
    expect(document.activeElement).toBe(menuItems.at(-1));
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Menu close workout' })).toBeNull());
    await user.click(screen.getByRole('button', { name: 'Resume' }));
    workout = screen.getByRole('dialog', { name: 'Menu close workout' });
    expect(within(workout).getByRole('button', { name: 'Set 1, performed, 100 lb total × 10 reps' })).toBeTruthy();
    expect(within(workout).getByRole('button', { name: 'Set 2, pending' }).getAttribute('aria-current')).toBe('step');
  });

  it('adds and resumes extra sets after the planned final set without changing the saved workout', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    const template: StrengthSavedWorkout = {
      id: 'extra-set-resume-template',
      name: 'Extra set resume',
      muscleIds: ['chest'],
      sharedWith: [],
      exercises: [{
        id: 'extra-set-resume-exercise',
        name: 'Bench Press',
        muscleIds: ['chest'],
        equipment: 'Barbell',
        loadMeaning: 'total',
        restDurationSeconds: 60,
        sets: [{
          id: 'extra-set-resume-set',
          targetReps: 8,
          targetLoad: { kind: 'external', meaning: 'total', value: 100, unit: 'lb' }
        }]
      }]
    };
    data.savedWorkouts = [template];
    let { changes } = renderStatefulStrength(data);
    startGuidedWorkoutFromChoice();
    let dialog = screen.getByRole('dialog', { name: 'Extra set resume' });
    await user.click(within(dialog).getByRole('button', { name: 'Log set 1' }));
    expect(within(dialog).getByRole('button', { name: 'Add set' })).toBeTruthy();
    expect(within(dialog).getByText('Tap to start')).toBeTruthy();
    expect(changes.at(-1)?.guidedSessionDraft?.restTimer?.status).toBe('idle');
    await user.click(within(dialog).getByRole('button', { name: 'Add set' }));
    expect(within(dialog).getByRole('button', { name: 'Set 2, pending' })).toBeTruthy();
    expect(changes.at(-1)?.savedWorkouts[0]?.exercises?.[0]?.sets).toHaveLength(1);

    const resumedData = changes.at(-1)!;
    cleanup();
    ({ changes } = renderStatefulStrength(resumedData));
    await user.click(screen.getByRole('button', { name: 'Resume' }));
    dialog = screen.getByRole('dialog', { name: 'Extra set resume' });
    expect(within(dialog).getByRole('button', { name: 'Set 2, pending' })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Add set' })).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Log set 2' }));
    expect(changes.at(-1)?.guidedSessionDraft?.restTimer?.status).toBe('idle');
    expect(changes.at(-1)?.workouts).toHaveLength(0);
    expect(within(dialog).getByRole('button', { name: 'Finish & review' })).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Finish & review' }));
    await user.click(within(dialog).getByRole('button', { name: 'Finish & save' }));
    await acknowledgeWorkoutOnly(user);

    const finished = changes.at(-1)!;
    expect(finished.workouts[0]?.exercises?.[0]?.sets.map(item => item.status))
      .toEqual(['performed', 'performed']);
    expect(finished.savedWorkouts[0]?.exercises?.[0]?.sets).toEqual(template.exercises?.[0]?.sets);
  });

  it('prefers the latest same-exercise set today over previous-workout defaults', async () => {
    const data = createStrengthData();
    data.settings.weightUnit = 'kg';
    const template: StrengthSavedWorkout = {
      id: 'prefill-priority-template',
      name: 'Prefill priority',
      muscleIds: ['chest'],
      sharedWith: [],
      includeWarmup: false,
      exercises: [{
        id: 'prefill-priority-exercise',
        name: 'Bench Press',
        muscleIds: ['chest'],
        equipment: 'Barbell',
        loadMeaning: 'total',
        restDurationSeconds: 60,
        sets: [
          { id: 'prefill-priority-set-1', targetReps: 8, targetLoad: { kind: 'external', meaning: 'total', value: 100, unit: 'lb' } },
          { id: 'prefill-priority-set-2', targetReps: 8, targetLoad: { kind: 'external', meaning: 'total', value: 110, unit: 'lb' } }
        ]
      }]
    };
    const created = createStrengthGuidedSession(template, {
      id: 'prefill-priority-session',
      date: '2026-10-22',
      startedAt: '2026-10-22T09:00:00.000Z',
      timeZone: 'UTC'
    });
    expect(created.valid).toBe(true);
    if (!created.valid) return;
    const performed = confirmStrengthSessionSet(
      created.session,
      'prefill-priority-exercise',
      'prefill-priority-set-2',
      8,
      '2026-10-22T09:15:00.000Z',
      { kind: 'external', meaning: 'total', value: 150, unit: 'lb' }
    );
    expect(performed.valid).toBe(true);
    if (!performed.valid) return;
    const selected = moveStrengthSessionToSet(performed.session, 0, 'prefill-priority-set-1');
    expect(selected.valid).toBe(true);
    if (!selected.valid) return;

    data.savedWorkouts = [template];
    data.guidedSessionDraft = selected.session;
    data.workouts = [{
      id: 'prefill-priority-previous-workout',
      date: '2026-10-20',
      startedAt: '2026-10-20T09:00:00.000Z',
      finishedAt: '2026-10-20T09:30:00.000Z',
      timeZone: 'UTC',
      savedWorkoutId: template.id,
      muscleIds: ['chest'],
      exercises: [{
        id: 'prefill-priority-exercise',
        name: 'Bench Press',
        muscleIds: ['chest'],
        equipment: 'Barbell',
        loadMeaning: 'total',
        restDurationSeconds: 60,
        sets: [
          {
            id: 'prefill-priority-previous-set-1',
            targetReps: 8,
            status: 'performed',
            actualReps: 8,
            actualLoad: { kind: 'external', meaning: 'total', value: 120, unit: 'lb' },
            confirmedAt: '2026-10-20T09:10:00.000Z'
          },
          {
            id: 'prefill-priority-previous-set-2',
            targetReps: 8,
            status: 'performed',
            actualReps: 8,
            actualLoad: { kind: 'external', meaning: 'total', value: 130, unit: 'lb' },
            confirmedAt: '2026-10-20T09:20:00.000Z'
          }
        ]
      }]
    }];

    renderStatefulStrength(data);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Resume' }));
    const dialog = screen.getByRole('dialog', { name: 'Prefill priority' });
    expect(Number((within(dialog).getByRole('spinbutton', { name: 'Weight (kg)' }) as HTMLInputElement).value))
      .toBeCloseTo(68.0388555, 6);
  });

  it.each([
    {
      label: 'a higher planned weight over more reps at a lower weight',
      completed: { weight: 50, reps: 12 },
      planned: { weight: 65, reps: 10 },
      expected: { weight: '65', reps: '10' }
    },
    {
      label: 'a higher completed weight together with its reps',
      completed: { weight: 65, reps: 8 },
      planned: { weight: 50, reps: 10 },
      expected: { weight: '65', reps: '8' }
    },
    {
      label: 'more planned reps when weights match',
      completed: { weight: 65, reps: 10 },
      planned: { weight: 65, reps: 12 },
      expected: { weight: '65', reps: '12' }
    }
  ])('chooses one complete automatic pair: $label', async ({ completed, planned, expected }) => {
    const user = userEvent.setup();
    const data = configureGuidedCopyTargets(guidedCopyFixtureData(), [completed, planned]);
    renderStatefulStrength(data);
    startGuidedWorkoutFromChoice();
    const dialog = screen.getByRole('dialog', { name: 'Copy test workout' });

    await user.click(within(dialog).getByRole('button', { name: 'Log set 1' }));

    expect((within(dialog).getByRole('spinbutton', { name: 'Weight (lb)' }) as HTMLInputElement).value)
      .toBe(expected.weight);
    expect((within(dialog).getByRole('spinbutton', { name: 'Reps' }) as HTMLInputElement).value)
      .toBe(expected.reps);
  });

  it('uses planned values instead of previous-workout values when no set is completed today', async () => {
    const data = guidedCopyFixtureData([{
      id: 'guided-copy-history-set-1',
      targetReps: 8,
      targetLoad: { kind: 'external', meaning: 'total', value: 77, unit: 'lb' },
      status: 'performed',
      actualReps: 5,
      actualLoad: { kind: 'external', meaning: 'total', value: 60, unit: 'lb' },
      confirmedAt: '2026-10-20T10:10:00.000Z'
    }]);
    renderStatefulStrength(data);
    startGuidedWorkoutFromChoice();
    const dialog = screen.getByRole('dialog', { name: 'Copy test workout' });

    expect((within(dialog).getByRole('spinbutton', { name: 'Weight (lb)' }) as HTMLInputElement).value).toBe('100');
    expect((within(dialog).getByRole('spinbutton', { name: 'Reps' }) as HTMLInputElement).value).toBe('8');
  });

  it('ranks bodyweight sets by reps and keeps the inputs weight-free', async () => {
    const user = userEvent.setup();
    const data = configureGuidedCopyTargets(guidedCopyFixtureData(), [
      { weight: null, reps: 12 },
      { weight: null, reps: 8 }
    ]);
    const template = data.savedWorkouts[0]!;
    data.savedWorkouts[0] = {
      ...template,
      exercises: template.exercises!.map(exercise => ({
        ...exercise,
        equipment: 'Bodyweight',
        loadMeaning: 'bodyweight'
      }))
    };
    renderStatefulStrength(data);
    startGuidedWorkoutFromChoice();
    const dialog = screen.getByRole('dialog', { name: 'Copy test workout' });
    expect(within(dialog).queryByRole('spinbutton', { name: /Weight/ })).toBeNull();

    await user.click(within(dialog).getByRole('button', { name: 'Log set 1' }));

    expect((within(dialog).getByRole('spinbutton', { name: 'Reps' }) as HTMLInputElement).value).toBe('12');
  });

  it('uses the completed pair for added-weight exercises when its load is higher', async () => {
    const user = userEvent.setup();
    const data = configureGuidedCopyTargets(guidedCopyFixtureData(), [
      { weight: 65, reps: 8 },
      { weight: 50, reps: 10 }
    ]);
    const template = data.savedWorkouts[0]!;
    data.savedWorkouts[0] = {
      ...template,
      exercises: template.exercises!.map(exercise => ({
        ...exercise,
        name: 'Weighted Pull-Up',
        equipment: 'Pull-up bar'
      }))
    };
    renderStatefulStrength(data);
    startGuidedWorkoutFromChoice();
    const dialog = screen.getByRole('dialog', { name: 'Copy test workout' });

    await user.click(within(dialog).getByRole('button', { name: 'Log set 1' }));

    expect((within(dialog).getByRole('spinbutton', { name: 'Added weight (lb)' }) as HTMLInputElement).value).toBe('65');
    expect((within(dialog).getByRole('spinbutton', { name: 'Reps' }) as HTMLInputElement).value).toBe('8');
  });

  it('uses same-exercise results only and keeps another exercise reference informational', async () => {
    const user = userEvent.setup();
    const data = guidedCopyFixtureData();
    const template = data.savedWorkouts[0]!;
    const bench = template.exercises![0]!;
    data.savedWorkouts[0] = {
      ...template,
      exercises: [
        { ...bench, sets: [{ id: 'guided-copy-bench-set', targetReps: 8, targetLoad: { kind: 'external', meaning: 'total', value: 100, unit: 'lb' } }] },
        {
          ...bench,
          id: 'guided-copy-row',
          name: 'Cable Row',
          equipment: 'Cable',
          sets: [{ id: 'guided-copy-row-set', targetReps: 10, targetLoad: { kind: 'external', meaning: 'total', value: 20, unit: 'lb' } }]
        }
      ]
    };
    renderStatefulStrength(data);
    startGuidedWorkoutFromChoice();
    const dialog = screen.getByRole('dialog', { name: 'Copy test workout' });
    await user.click(within(dialog).getByRole('button', { name: 'Log set 1' }));

    expect(within(dialog).getByRole('heading', { name: 'Cable Row' })).toBeTruthy();
    expect((within(dialog).getByRole('spinbutton', { name: 'Weight (lb)' }) as HTMLInputElement).value).toBe('20');
    expect(dialog.querySelector('.strength-guided__performance-context')?.textContent).toContain('Bench Press');
    expect(within(dialog).queryByRole('button', {
      name: "Copy values from this workout's last set, Bench Press, to the current set"
    })).toBeNull();
  });

  it('preserves manual values through history loading and timer updates', async () => {
    const user = userEvent.setup();
    const data = guidedCopyFixtureData();
    const loadedHistory = guidedCopyFixtureData([{
      id: 'loaded-history-set',
      targetReps: 8,
      targetLoad: { kind: 'external', meaning: 'total', value: 100, unit: 'lb' },
      status: 'performed',
      actualReps: 12,
      actualLoad: { kind: 'external', meaning: 'total', value: 150, unit: 'lb' },
      confirmedAt: '2026-10-20T10:10:00.000Z'
    }]).workouts;
    renderStatefulStrength(data, undefined, [], loadedHistory);
    startGuidedWorkoutFromChoice();
    const dialog = screen.getByRole('dialog', { name: 'Copy test workout' });
    const weight = within(dialog).getByRole('spinbutton', { name: 'Weight (lb)' });
    const reps = within(dialog).getByRole('spinbutton', { name: 'Reps' });
    await user.clear(weight);
    await user.type(weight, '77');
    await user.clear(reps);
    await user.type(reps, '7');

    await user.click(screen.getByRole('button', { name: 'Load workout history' }));

    expect((weight as HTMLInputElement).value).toBe('77');
    expect((reps as HTMLInputElement).value).toBe('7');
    const timer = within(dialog).getByRole('region', { name: 'Rest timer' });
    await user.click(within(timer).getByRole('button', { name: 'Start rest timer' }));
    expect((weight as HTMLInputElement).value).toBe('77');
    expect((reps as HTMLInputElement).value).toBe('7');
  });

  it('keeps planned values above lower current-session results and reviews precise exercise volume by set', async () => {
    const data = createStrengthData();
    data.savedWorkouts = [{
      id: 'volume-review-template',
      name: 'Volume review',
      muscleIds: ['chest'],
      sharedWith: [],
      exercises: [{
        id: 'volume-review-bench',
        name: 'Bench Press',
        muscleIds: ['chest'],
        equipment: 'Barbell',
        loadMeaning: 'total',
        restDurationSeconds: 180,
        sets: [
          { id: 'volume-review-set-1', targetReps: 12, targetLoad: { kind: 'external', meaning: 'total', value: 135, unit: 'lb' } },
          { id: 'volume-review-set-2', targetReps: 10, targetLoad: { kind: 'external', meaning: 'total', value: 145, unit: 'lb' } },
          { id: 'volume-review-set-3', targetReps: 8, targetLoad: { kind: 'external', meaning: 'total', value: 155, unit: 'lb' } }
        ]
      }]
    }];
    const user = userEvent.setup();
    let { changes } = renderStatefulStrength(data);
    startGuidedWorkoutFromChoice();
    let dialog = screen.getByRole('dialog', { name: 'Volume review' });
    const chooser = within(dialog).getByRole('button', { name: '2 of 2' });
    expect(chooser.classList.contains('strength-guided__header-menu-trigger')).toBe(true);

    await user.click(within(dialog).getByRole('button', { name: 'Log set 1' }));
    const carriedWeight = within(dialog).getByRole('spinbutton', { name: 'Weight (lb)' }) as HTMLInputElement;
    expect(carriedWeight.value).toBe('145');
    expect(carriedWeight.classList.contains('strength-guided__weight-input--carried')).toBe(false);
    const resumedData = changes.at(-1)!;
    cleanup();
    ({ changes } = renderStatefulStrength(resumedData));
    await user.click(screen.getByRole('button', { name: 'Resume' }));
    dialog = screen.getByRole('dialog', { name: 'Volume review' });
    const resumedWeight = within(dialog).getByRole('spinbutton', { name: 'Weight (lb)' }) as HTMLInputElement;
    expect(resumedWeight.value).toBe('145');
    expect(resumedWeight.classList.contains('strength-guided__weight-input--carried')).toBe(false);
    await user.click(within(dialog).getByRole('button', { name: 'Increase weight by 5 lb' }));
    expect(resumedWeight.value).toBe('150');
    expect(resumedWeight.classList.contains('strength-guided__weight-input--carried')).toBe(false);
    await user.clear(resumedWeight);
    await user.type(resumedWeight, '145');
    expect(resumedWeight.classList.contains('strength-guided__weight-input--carried')).toBe(false);
    await user.click(within(dialog).getByRole('button', { name: 'Log set 2' }));

    const carriedThird = within(dialog).getByRole('spinbutton', { name: 'Weight (lb)' }) as HTMLInputElement;
    expect(carriedThird.value).toBe('155');
    expect(carriedThird.classList.contains('strength-guided__weight-input--carried')).toBe(false);
    await user.clear(carriedThird);
    await user.type(carriedThird, '155');
    await user.click(within(dialog).getByRole('button', { name: 'Log set 3' }));
    expect(carriedThird.classList.contains('strength-guided__weight-input--carried')).toBe(false);
    await user.click(within(dialog).getByRole('button', { name: 'Finish & review' }));

    const results = within(dialog).getByRole('region', { name: 'Bench Press set summary' });
    const rows = within(results).getAllByRole('row');
    expect(rows).toHaveLength(4);
    expect(rows.slice(1).map(row => row.textContent)).toEqual([
      expect.stringContaining('135 lb × 12 reps'),
      expect.stringContaining('145 lb × 10 reps'),
      expect.stringContaining('155 lb × 8 reps')
    ]);
    const volume = within(results).getByRole('group', { name: 'Exercise volume comparison' });
    expect(within(volume).getByText('No previous session')).toBeTruthy();
    expect(within(volume).getByText('4,310 lb')).toBeTruthy();
    expect(changes.at(-1)?.guidedSessionDraft?.exercises[0]?.sets.map(set =>
      set.status === 'performed' && set.actualLoad?.kind === 'external' ? set.actualLoad.value : null
    ))
      .toEqual([135, 145, 155]);
    await user.click(within(dialog).getByRole('button', { name: 'Finish & save' }));
    await acknowledgeWorkoutOnly(user);
    await user.click(screen.getByRole('button', { name: /View Volume review/ }));
    const historyDialog = screen.getByRole('dialog', { name: 'Volume review' });
    const historyResults = within(historyDialog).getByRole('region', { name: 'Bench Press results' });
    expect(within(historyResults).getByText('4,310 lb')).toBeTruthy();
    expect(within(historyResults).getAllByRole('listitem')).toHaveLength(3);
    expect(within(historyDialog).queryByText('Exercise and set results')).toBeNull();
  });

  it('keeps bodyweight sessions weight-free and pauses through Escape without discarding the draft', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.savedWorkouts = [{
      id: 'bodyweight-template',
      name: 'Push-ups',
      muscleIds: ['chest'],
      sharedWith: [],
      exercises: [{
        id: 'push-up-exercise',
        name: 'Push-up',
        muscleIds: ['chest'],
        equipment: 'Bodyweight',
        loadMeaning: 'bodyweight',
        restDurationSeconds: 60,
        sets: [{ id: 'push-up-set', targetReps: 12, targetLoad: { kind: 'bodyweight' } }]
      }]
    }];
    const { changes } = renderStatefulStrength(data);
    const startButton = screen.getByRole('button', { name: 'Workout' });
    startGuidedWorkoutFromChoice(startButton);
    let dialog = screen.getByRole('dialog', { name: 'Push-ups' });
    expect(within(dialog).queryByRole('spinbutton', { name: /Weight/ })).toBeNull();
    expect(within(dialog).getByRole('group', { name: 'Bodyweight load' })).toBeTruthy();
    expect(within(within(dialog).getByRole('group', { name: 'Bodyweight load' })).getByText('Bodyweight')).toBeTruthy();
    fireEvent(dialog, new Event('cancel', { bubbles: false, cancelable: true }));
    expect(screen.queryByRole('dialog', { name: 'Push-ups' })).toBeNull();
    expect(document.activeElement).toBe(startButton);
    expect(changes.at(-1)?.guidedSessionDraft?.exercises[0]?.sets[0]?.status).toBe('pending');
    await user.click(screen.getByRole('button', { name: 'Resume' }));
    dialog = screen.getByRole('dialog', { name: 'Push-ups' });
    expect((within(dialog).getByRole('spinbutton', { name: 'Reps' }) as HTMLInputElement).value).toBe('12');
  });

  it('applies custom rest to a resumable session when its originating template was deleted', async () => {
    const data = createStrengthData();
    const template: StrengthSavedWorkout = {
      id: 'deleted-custom-rest-template',
      name: 'Deleted template rest',
      muscleIds: ['chest'],
      sharedWith: [],
      includeWarmup: false,
      exercises: [{
        id: 'deleted-custom-rest-exercise',
        name: 'Bench Press',
        muscleIds: ['chest'],
        equipment: 'Barbell',
        loadMeaning: 'total',
        restDurationSeconds: 180,
        sets: [{ id: 'deleted-custom-rest-set', targetReps: 8 }]
      }]
    };
    const session = createStrengthGuidedSession(template, {
      id: 'deleted-custom-rest-session',
      date: '2026-10-22',
      startedAt: '2026-10-22T09:00:00.000Z',
      timeZone: 'UTC'
    });
    expect(session.valid).toBe(true);
    if (!session.valid) return;
    data.guidedSessionDraft = session.session;
    const { changes } = renderStatefulStrength(data);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Resume' }));
    const dialog = screen.getByRole('dialog', { name: 'Deleted template rest' });
    await user.click(within(dialog).getByRole('button', { name: 'Rest timer settings' }));
    const options = screen.getByRole('dialog', { name: 'Rest settings' });
    await user.clear(within(options).getByRole('spinbutton', { name: 'Minutes' }));
    await user.type(within(options).getByRole('spinbutton', { name: 'Minutes' }), '2');
    await user.click(within(options).getByRole('button', { name: 'Apply' }));
    expect(changes.at(-1)?.guidedSessionDraft?.restTimer).toEqual({ status: 'idle', durationSeconds: 120 });
    expect(changes.at(-1)?.guidedSessionDraft?.exercises[0]?.restDurationSeconds).toBe(120);
    expect(changes.at(-1)?.savedWorkouts).toEqual([]);
    expect(within(dialog).getByText(
      'Rest updated for this session, but the originating template is unavailable, so it was not saved as a default.'
    )).toBeTruthy();
  });

  it('does not claim custom rest was applied when a deleted-template session cannot be saved', async () => {
    const data = createStrengthData();
    const template: StrengthSavedWorkout = {
      id: 'unavailable-custom-rest-template',
      name: 'Unavailable template rest',
      muscleIds: ['chest'],
      sharedWith: [],
      includeWarmup: false,
      exercises: [{
        id: 'unavailable-custom-rest-exercise',
        name: 'Bench Press',
        muscleIds: ['chest'],
        equipment: 'Barbell',
        loadMeaning: 'total',
        restDurationSeconds: 180,
        sets: [{ id: 'unavailable-custom-rest-set', targetReps: 8 }]
      }]
    };
    const session = createStrengthGuidedSession(template, {
      id: 'unavailable-custom-rest-session',
      date: '2026-10-22',
      startedAt: '2026-10-22T09:00:00.000Z',
      timeZone: 'UTC'
    });
    expect(session.valid).toBe(true);
    if (!session.valid) return;
    data.guidedSessionDraft = session.session;
    renderStrength(data, 'recommended', 'storage conflict');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Resume' }));
    const dialog = screen.getByRole('dialog', { name: 'Unavailable template rest' });
    await user.click(within(dialog).getByRole('button', { name: 'Rest timer settings' }));
    const options = screen.getByRole('dialog', { name: 'Rest settings' });
    await user.clear(within(options).getByRole('spinbutton', { name: 'Minutes' }));
    await user.type(within(options).getByRole('spinbutton', { name: 'Minutes' }), '2');
    await user.click(within(options).getByRole('button', { name: 'Apply' }));
    expect(screen.getByRole('alert').textContent).toContain(
      'The custom rest duration was not applied because session persistence failed: storage conflict'
    );
    expect(screen.getByRole('alert').textContent).not.toContain('session rest changed');
    expect(within(dialog).getByRole('timer', { name: 'Rest countdown' }).textContent).toBe('03:00');
  });

  it('does not apply or claim a custom default when session persistence reports a conflict', async () => {
    const data = createStrengthData();
    const template: StrengthSavedWorkout = {
      id: 'conflicted-custom-rest-template',
      name: 'Conflicted custom rest',
      muscleIds: ['chest'],
      sharedWith: [],
      includeWarmup: false,
      exercises: [{
        id: 'conflicted-custom-rest-exercise',
        name: 'Bench Press',
        muscleIds: ['chest'],
        equipment: 'Barbell',
        loadMeaning: 'total',
        restDurationSeconds: 180,
        sets: [{ id: 'conflicted-custom-rest-set', targetReps: 8 }]
      }]
    };
    const session = createStrengthGuidedSession(template, {
      id: 'conflicted-custom-rest-session',
      date: '2026-10-22',
      startedAt: '2026-10-22T09:00:00.000Z',
      timeZone: 'UTC'
    });
    expect(session.valid).toBe(true);
    if (!session.valid) return;
    data.savedWorkouts = [template];
    data.guidedSessionDraft = session.session;
    const { onChange } = renderStrength(data, 'recommended', 'storage conflict');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Resume' }));
    const dialog = screen.getByRole('dialog', { name: 'Conflicted custom rest' });
    await user.click(within(dialog).getByRole('button', { name: 'Rest timer settings' }));
    const options = screen.getByRole('dialog', { name: 'Rest settings' });
    await user.clear(within(options).getByRole('spinbutton', { name: 'Minutes' }));
    await user.type(within(options).getByRole('spinbutton', { name: 'Minutes' }), '2');
    await user.click(within(options).getByRole('button', { name: 'Apply' }));
    expect(screen.getByRole('alert').textContent).toContain('The custom rest duration could not be saved');
    expect(within(dialog).getByRole('timer', { name: 'Rest countdown' }).textContent).toBe('03:00');
    expect(onChange.mock.calls.at(-1)?.[0].savedWorkouts[0]?.exercises?.[0]?.restDurationSeconds).toBe(120);
    expect(data.savedWorkouts[0]?.exercises?.[0]?.restDurationSeconds).toBe(180);
  });

  it('keeps unset load blank and lets a legacy workout correct load meaning in the editor', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.savedWorkouts = [{
      id: 'blank-load-template',
      name: 'Blank load',
      muscleIds: ['chest'],
      sharedWith: [],
      exercises: [{
        id: 'blank-load-exercise',
        name: 'Bench Press',
        muscleIds: ['chest'],
        equipment: 'Barbell',
        restDurationSeconds: 180,
        sets: [{ id: 'blank-load-set', targetReps: 8 }]
      }]
    }];
    const { changes } = renderStatefulStrength(data);
    const savedCard = screen.getByRole('heading', { name: 'Blank load' }).closest('article')!;
    await user.click(savedCard.querySelector('.strength-template__menu > summary')!);
    await user.click(within(savedCard).getByRole('button', { name: 'Edit workout' }));
    let editor = screen.getByRole('dialog', { name: 'Edit saved workout' });
    await user.click(within(editor).getByRole('button', { name: 'Edit Bench Press' }));
    let exerciseEditor = screen.getByRole('dialog', { name: 'Edit exercise' });
    expect(within(exerciseEditor).getByLabelText('Load meaning')).toHaveProperty('value', '');
    await user.selectOptions(within(exerciseEditor).getByLabelText('Load meaning'), 'total');
    await user.click(within(exerciseEditor).getByRole('button', { name: 'Done' }));
    await user.click(within(editor).getByRole('button', { name: 'Save workout' }));

    startGuidedWorkoutFromChoice();
    const dialog = screen.getByRole('dialog', { name: 'Blank load' });
    const weight = within(dialog).getByRole('spinbutton', { name: 'Weight (lb)' }) as HTMLInputElement;
    expect(weight.value).toBe('');
    expect(weight.placeholder).toBe('—');
    expect(within(dialog).getByText('No previous set')).toBeTruthy();

    await user.type(weight, '0');
    await user.click(within(dialog).getByRole('button', { name: 'Log set 1' }));
    expect(changes.at(-1)?.guidedSessionDraft?.exercises[0]?.sets[0]).toMatchObject({
      status: 'performed',
      actualLoad: { kind: 'external', meaning: 'total', value: 0, unit: 'lb' }
    });
  });

  it('keeps guided-session start errors visible and does not show a false saved state', async () => {
    const data = createStrengthData();
    data.savedWorkouts = [{
      id: 'start-error-template',
      name: 'Bench',
      muscleIds: ['chest'],
      sharedWith: [],
      exercises: [{
        id: 'start-error-exercise',
        name: 'Bench Press',
        muscleIds: ['chest'],
        equipment: 'Barbell',
        loadMeaning: 'total',
        restDurationSeconds: 60,
        sets: [{ id: 'start-error-set', targetReps: 8, targetLoad: { kind: 'external', meaning: 'total', value: 100, unit: 'lb' } }]
      }]
    }];
    renderStrength(data, 'recommended', 'Preview storage changed in another tab.');
    startGuidedWorkoutFromChoice();
    expect(screen.getByRole('alert').textContent).toContain('Preview storage changed');
    expect(screen.getByRole('dialog', { name: 'Start Bench?' })).toBeTruthy();
  });

  it('uses exercise-specific rest defaults and auto-starts only after a performed set', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.savedWorkouts = [{
      id: 'rest-default-template',
      name: 'Rest defaults',
      muscleIds: ['chest', 'triceps'],
      sharedWith: [],
      exercises: [
        {
          id: 'rest-bench',
          name: 'Bench Press',
          muscleIds: ['chest'],
          equipment: 'Barbell',
          loadMeaning: 'total',
          restDurationSeconds: 180,
          sets: [
            { id: 'rest-bench-1', targetReps: 8, targetLoad: { kind: 'external', meaning: 'total', value: 100, unit: 'lb' } },
            { id: 'rest-bench-2', targetReps: 8, targetLoad: { kind: 'external', meaning: 'total', value: 100, unit: 'lb' } }
          ]
        },
        {
          id: 'rest-triceps',
          name: 'Tricep Extensions',
          muscleIds: ['triceps'],
          equipment: 'Dumbbells',
          loadMeaning: 'per-dumbbell',
          restDurationSeconds: 120,
          sets: [{ id: 'rest-triceps-1', targetReps: 10, targetLoad: { kind: 'external', meaning: 'per-dumbbell', value: 40, unit: 'lb' } }]
        }
      ]
    }];
    const { changes } = renderStatefulStrength(data);
    startGuidedWorkoutFromChoice();
    const dialog = screen.getByRole('dialog', { name: 'Rest defaults' });
    expect(dialog.classList.contains('dialog--phone-fullscreen')).toBe(true);
    const timer = within(dialog).getByRole('region', { name: 'Rest timer' });
    expect(within(timer).getByRole('timer', { name: 'Rest countdown' }).textContent).toBe('03:00');
    expect(within(timer).getByRole('button', { name: 'Start rest timer' })).toBeTruthy();
    expect(within(timer).queryByRole('button', { name: 'Start' })).toBeNull();
    const settingsButton = within(timer).getByRole('button', { name: 'Rest timer settings' });
    await user.click(settingsButton);
    const picker = screen.getByRole('dialog', { name: 'Rest settings' });
    expect(within(picker).getByRole('checkbox', { name: 'Auto-start rest' })).toHaveProperty('checked', true);
    expect(within(picker).getByRole('button', { name: '1:00' })).toBeTruthy();
    expect(within(picker).getByRole('button', { name: '1:30' })).toBeTruthy();
    expect(within(picker).getByRole('button', { name: '2:00' })).toBeTruthy();
    expect(within(picker).getByRole('button', { name: '2:30' })).toBeTruthy();
    expect(within(picker).getByRole('button', { name: '3:00' })).toBeTruthy();
    expect(settingsButton)
      .toHaveProperty('ariaExpanded', 'true');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Rest settings' })).toBeNull();
    expect(document.activeElement).toBe(settingsButton);
    await user.click(settingsButton);
    const restSettings = screen.getByRole('dialog', { name: 'Rest settings' });
    await user.click(within(restSettings).getByRole('button', { name: '2:30' }));
    expect(within(timer).getByRole('timer', { name: 'Rest countdown' }).textContent).toBe('03:00');
    expect(screen.getByRole('dialog', { name: 'Rest settings' })).toBeTruthy();
    await user.click(within(restSettings).getByRole('button', { name: 'Apply' }));
    expect(within(timer).getByRole('timer', { name: 'Rest countdown' }).textContent).toBe('02:30');
    expect(within(timer).queryByText('Paused · Tap to resume')).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'Rest settings' })).toBeNull();
    expect(within(timer).getByRole('timer', { name: 'Rest countdown' }).textContent).toBe('02:30');
    expect(document.activeElement).toBe(settingsButton);
    await user.click(settingsButton);
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Rest settings' })).toBeNull();
      expect(document.activeElement).toBe(settingsButton);
    });

    const exerciseChoice = within(dialog).getByRole('button', { name: '2 of 3' });
    await user.click(exerciseChoice);
    await user.click(screen.getByRole('menuitem', { name: /Tricep Extensions/ }));
    expect(within(timer).getByRole('timer', { name: 'Rest countdown' }).textContent).toBe('02:00');
    await user.click(within(dialog).getByRole('button', { name: '3 of 3' }));
    await user.click(screen.getByRole('menuitem', { name: /Bench Press/ }));
    expect(within(timer).getByRole('timer', { name: 'Rest countdown' }).textContent).toBe('03:00');
    await user.clear(within(dialog).getByRole('spinbutton', { name: 'Reps' }));
    await user.type(within(dialog).getByRole('spinbutton', { name: 'Reps' }), '7');
    expect(changes.at(-1)?.guidedSessionDraft?.restTimer).toMatchObject({ status: 'idle', durationSeconds: 180 });
    await user.click(within(dialog).getByRole('button', { name: 'Skip set' }));
    expect(changes.at(-1)?.guidedSessionDraft?.restTimer).toMatchObject({ status: 'idle', durationSeconds: 180 });

    await user.click(within(dialog).getByRole('button', { name: 'Log set 2' }));
    expect(changes.at(-1)?.guidedSessionDraft).toMatchObject({
      autoStartRest: true,
      restTimer: { status: 'running', durationSeconds: 180 }
    });
    expect(changes.at(-1)?.guidedSessionDraft?.exercises[0]?.sets.map(item => item.status))
      .toEqual(['skipped', 'performed']);

    const runningSession = changes.at(-1)?.guidedSessionDraft!;
    const runningTimer = runningSession.restTimer;
    await user.click(settingsButton);
    expect(screen.getByRole('dialog', { name: 'Rest settings' })).toBeTruthy();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Rest settings' })).toBeNull();
    expect(document.activeElement).toBe(settingsButton);
    expect(changes.at(-1)?.guidedSessionDraft?.restTimer).toEqual(runningTimer);
    expect(changes.at(-1)?.guidedSessionDraft?.currentExerciseIndex).toBe(runningSession.currentExerciseIndex);
    expect(changes.at(-1)?.guidedSessionDraft?.currentSetId).toBe(runningSession.currentSetId);
    expect(changes.at(-1)?.guidedSessionDraft?.exercises).toEqual(runningSession.exercises);

    const activeDeadline = changes.at(-1)?.guidedSessionDraft?.restTimer;
    await user.click(within(dialog).getByRole('button', { name: '3 of 3' }));
    await user.click(screen.getByRole('menuitem', { name: /Bench Press/ }));
    expect(changes.at(-1)?.guidedSessionDraft?.restTimer).toEqual(activeDeadline);
  });

  it('keeps rest settings as a cancelable draft and preserves a running countdown deadline on Apply', async () => {
    const user = userEvent.setup();
    const data = createStrengthData();
    data.savedWorkouts = [{
      id: 'rest-settings-draft-template',
      name: 'Rest settings draft',
      muscleIds: ['chest'],
      sharedWith: [],
      exercises: [{
        id: 'rest-settings-draft-exercise',
        name: 'Bench Press',
        muscleIds: ['chest'],
        equipment: 'Barbell',
        loadMeaning: 'total',
        restDurationSeconds: 180,
        sets: [{
          id: 'rest-settings-draft-set',
          targetReps: 8,
          targetLoad: { kind: 'external', meaning: 'total', value: 100, unit: 'lb' }
        }]
      }]
    }];
    const { changes } = renderStatefulStrength(data);
    startGuidedWorkoutFromChoice();
    const workout = screen.getByRole('dialog', { name: 'Rest settings draft' });
    const timer = within(workout).getByRole('region', { name: 'Rest timer' });
    await user.click(within(workout).getByRole('button', { name: 'Log set 1' }));
    if (changes.at(-1)?.guidedSessionDraft?.restTimer?.status !== 'running') {
      await user.click(within(timer).getByRole('button', { name: 'Start rest timer' }));
    }
    const before = changes.at(-1)?.guidedSessionDraft;
    expect(before?.restTimer?.status).toBe('running');
    if (before?.restTimer?.status !== 'running') return;
    const priorAutoStart = before.autoStartRest === true;
    const priorExercises = before.exercises;
    const gear = within(timer).getByRole('button', { name: 'Rest timer settings' });
    await user.click(gear);
    let settings = screen.getByRole('dialog', { name: 'Rest settings' });
    expect(settings.tagName).toBe('DIALOG');
    expect(within(settings).getByRole('button', { name: '3:00' }).getAttribute('aria-pressed')).toBe('true');
    await user.click(within(settings).getByRole('button', { name: '2:30' }));
    const autoStart = within(settings).getByRole('checkbox', { name: 'Auto-start rest' });
    await user.click(autoStart);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Rest settings' })).toBeNull();
    expect(document.activeElement).toBe(gear);
    expect(changes.at(-1)?.guidedSessionDraft?.restTimer).toEqual(before.restTimer);
    expect(changes.at(-1)?.guidedSessionDraft?.autoStartRest).toBe(priorAutoStart);

    await user.click(gear);
    settings = screen.getByRole('dialog', { name: 'Rest settings' });
    expect(within(settings).getByRole('button', { name: '3:00' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(settings).getByRole('checkbox', { name: 'Auto-start rest' }))
      .toHaveProperty('checked', priorAutoStart);
    await user.click(within(settings).getByRole('button', { name: '2:30' }));
    await user.click(within(settings).getByRole('checkbox', { name: 'Auto-start rest' }));
    await user.click(within(settings).getByRole('button', { name: 'Apply' }));
    const applied = changes.at(-1)?.guidedSessionDraft;
    expect(applied?.restTimer).toEqual({
      status: 'running',
      durationSeconds: 150,
      deadlineAt: before.restTimer.deadlineAt
    });
    expect(applied?.autoStartRest).toBe(!priorAutoStart);
    expect(applied?.exercises).toEqual(priorExercises);
    expect(document.activeElement).toBe(gear);

    await user.click(gear);
    settings = screen.getByRole('dialog', { name: 'Rest settings' });
    fireEvent.click(settings);
    expect(screen.queryByRole('dialog', { name: 'Rest settings' })).toBeNull();
    expect(changes.at(-1)?.guidedSessionDraft?.restTimer).toEqual(applied?.restTimer);
    expect(document.activeElement).toBe(gear);
  });

  it('announces sound changes accessibly without a permanent visible status note', async () => {
    class ReadyAudioContext {
      state: AudioContextState = 'running';
      resume = vi.fn(async () => undefined);
      close = vi.fn(async () => { this.state = 'closed'; });
    }
    const audioContextDescriptor = Object.getOwnPropertyDescriptor(window, 'AudioContext');
    Object.defineProperty(window, 'AudioContext', { configurable: true, value: ReadyAudioContext });
    testRestorers.push(() => {
      if (audioContextDescriptor) Object.defineProperty(window, 'AudioContext', audioContextDescriptor);
      else Reflect.deleteProperty(window, 'AudioContext');
    });
    const user = userEvent.setup();
    const data = createStrengthData();
    data.savedWorkouts = [{
      id: 'rest-sound-template',
      name: 'Sound toggles',
      muscleIds: ['chest'],
      sharedWith: [],
      exercises: [{
        id: 'sound-exercise',
        name: 'Bench Press',
        muscleIds: ['chest'],
        equipment: 'Barbell',
        loadMeaning: 'total',
        restDurationSeconds: 60,
        sets: [{ id: 'sound-set', targetReps: 8, targetLoad: { kind: 'external', meaning: 'total', value: 100, unit: 'lb' } }]
      }]
    }];
    const { changes } = renderStatefulStrength(data);
    startGuidedWorkoutFromChoice();
    const dialog = screen.getByRole('dialog', { name: 'Sound toggles' });
    const timer = within(dialog).getByRole('region', { name: 'Rest timer' });
    await user.click(within(timer).getByRole('button', { name: 'Rest timer settings' }));
    const options = screen.getByRole('dialog', { name: 'Rest settings' });
    const sound = within(options).getByRole('checkbox', { name: 'Sound' });
    await user.click(sound);
    expect(within(timer).queryByText('Rest timer sound is on.')).toBeNull();
    expect(sound).toHaveProperty('checked', true);
    await user.click(within(options).getByRole('button', { name: 'Apply' }));
    expect(within(timer).getByRole('status').textContent).toBe('Rest timer sound is on.');
    expect(within(timer).queryByText('Rest timer sound is on.')?.classList.contains('visually-hidden')).toBe(true);
    await user.click(within(timer).getByRole('button', { name: 'Rest timer settings' }));
    const reopenedOptions = screen.getByRole('dialog', { name: 'Rest settings' });
    const reopenedSound = within(reopenedOptions).getByRole('checkbox', { name: 'Sound' });
    await user.click(reopenedSound);
    expect(within(timer).getByRole('status').textContent).toBe('Rest timer sound is on.');
    await user.click(within(reopenedOptions).getByRole('button', { name: 'Apply' }));
    expect(within(timer).queryByText('Rest timer sound is on.')).toBeNull();
    expect(reopenedSound).toHaveProperty('checked', false);
    expect(changes.at(-1)?.guidedSessionDraft?.restTimer).toMatchObject({ durationSeconds: 60 });
  });

  it('recomputes a resumed countdown from its deadline and does not replay a stale alert', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-30T12:00:00.000Z'));
    const click = async (target: HTMLElement) => {
      await act(async () => {
        fireEvent.click(target);
        await Promise.resolve();
      });
    };
    const data = createStrengthData();
    data.savedWorkouts = [{
      id: 'rest-resume-template',
      name: 'Resume rest',
      muscleIds: ['chest'],
      sharedWith: [],
      exercises: [{
        id: 'rest-resume-exercise',
        name: 'Bench Press',
        muscleIds: ['chest'],
        equipment: 'Barbell',
        loadMeaning: 'total',
        restDurationSeconds: 60,
        sets: [{ id: 'rest-resume-set', targetReps: 8, targetLoad: { kind: 'external', meaning: 'total', value: 100, unit: 'lb' } }]
      }]
    }];
    const { changes } = renderStatefulStrength(data);
    startGuidedWorkoutFromChoice();
    let dialog = screen.getByRole('dialog', { name: 'Resume rest' });
    const timer = within(dialog).getByRole('region', { name: 'Rest timer' });
    await click(within(timer).getByRole('button', { name: 'Start rest timer' }));
    await act(async () => { await vi.advanceTimersByTimeAsync(15000); });
    expect(within(timer).getByRole('timer', { name: 'Rest countdown' }).textContent).toBe('00:45');
    await click(within(timer).getByRole('button', { name: 'Pause rest timer' }));
    expect(changes.at(-1)?.guidedSessionDraft?.restTimer).toMatchObject({
      status: 'paused',
      durationSeconds: 60,
      remainingMilliseconds: 45000
    });
    const pausedData = changes.at(-1)!;
    cleanup();

    vi.setSystemTime(new Date('2026-10-30T12:00:30.000Z'));
    const { changes: resumedChanges } = renderStatefulStrength(pausedData);
    await click(screen.getByRole('button', { name: 'Resume' }));
    dialog = screen.getByRole('dialog', { name: 'Resume rest' });
    const resumedTimer = within(dialog).getByRole('region', { name: 'Rest timer' });
    expect(within(resumedTimer).getByRole('timer', { name: 'Rest countdown' }).textContent).toBe('00:45');
    await click(within(resumedTimer).getByRole('button', { name: 'Resume rest timer' }));
    const runningData = resumedChanges.at(-1)!;
    const runningTimer = runningData.guidedSessionDraft?.restTimer;
    expect(runningTimer?.status).toBe('running');
    if (runningTimer?.status !== 'running') return;
    const deadline = Date.parse(runningTimer.deadlineAt);
    cleanup();

    vi.setSystemTime(new Date(deadline + 1000));
    const { changes: expiredChanges } = renderStatefulStrength(runningData);
    await click(screen.getByRole('button', { name: 'Resume' }));
    dialog = screen.getByRole('dialog', { name: 'Resume rest' });
    const expiredTimer = within(dialog).getByRole('region', { name: 'Rest timer' });
    expect(within(expiredTimer).getByText('Rest complete')).toBeTruthy();
    expect(within(expiredTimer).queryByRole('button', { name: 'Stop alarm' })).toBeNull();
    expect(within(expiredTimer).getByRole('status').textContent).toBe('');
    expect(expiredChanges.at(-1)?.guidedSessionDraft?.restTimer).toMatchObject({
      status: 'complete',
      durationSeconds: 60
    });
    expect(expiredChanges.at(-1)?.guidedSessionDraft?.exercises[0]?.sets[0]?.status).toBe('pending');
    expect(expiredChanges.at(-1)?.workouts).toHaveLength(0);
  });

  it('pauses, resumes, and completes warmup from timestamps after the workout is reopened', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-30T12:00:00.000Z'));
    const click = async (target: HTMLElement) => {
      await act(async () => {
        fireEvent.click(target);
        await Promise.resolve();
      });
    };
    const warmupData = guidedCopyFixtureData();
    warmupData.savedWorkouts[0] = {
      ...warmupData.savedWorkouts[0]!,
      includeWarmup: true,
      warmupDurationMinutes: 10
    };
    const { changes } = renderStatefulStrength(warmupData);
    startGuidedWorkoutFromChoice(undefined, false);

    let dialog = screen.getByRole('dialog', { name: 'Copy test workout' });
    let warmup = within(dialog).getByRole('region', { name: 'Warmup timer' });
    expect(within(warmup).getByRole('status').textContent).toBe('Not started');
    expect(within(warmup).getByRole('timer', { name: 'Warmup countdown' }).textContent).toBe('10:00');
    expect(changes.at(-1)?.guidedSessionDraft?.warmupTimer).toEqual({ status: 'idle' });
    expect(within(dialog).queryByRole('group', { name: 'Current set values' })).toBeNull();
    expect(within(dialog).queryByRole('group', { name: 'Bench Press set progress' })).toBeNull();
    expect(within(dialog).queryByRole('region', { name: 'Rest timer' })).toBeNull();

    await click(within(dialog).getByRole('button', { name: '1 of 2' }));
    await click(within(dialog).getByRole('menuitem', { name: 'Bench Press' }));
    expect(changes.at(-1)?.guidedSessionDraft?.currentItem).toBe('exercise');
    expect(within(dialog).getByRole('heading', { name: 'Bench Press' })).toBeTruthy();
    await click(within(dialog).getByRole('button', { name: '2 of 2' }));
    await click(within(dialog).getByRole('menuitem', { name: 'Warmup · 10 min' }));
    expect(changes.at(-1)?.guidedSessionDraft?.currentItem).toBe('warmup');
    warmup = within(dialog).getByRole('region', { name: 'Warmup timer' });
    expect(within(warmup).getByRole('timer', { name: 'Warmup countdown' }).textContent).toBe('10:00');

    await click(within(warmup).getByRole('button', { name: 'Start warmup' }));
    expect(within(warmup).getByRole('button', { name: 'Finish warmup' })).toBeTruthy();
    expect(within(warmup).getByRole('button', { name: 'Skip warmup' })).toBeTruthy();
    expect(changes.at(-1)?.guidedSessionDraft?.warmupTimer).toEqual({
      status: 'running',
      deadlineAt: '2026-10-30T12:10:00.000Z'
    });
    vi.setSystemTime(new Date('2026-10-30T12:01:00.000Z'));
    await act(async () => { fireEvent.focus(window); });
    expect(within(warmup).getByRole('timer', { name: 'Warmup countdown' }).textContent).toBe('09:00');
    await click(within(warmup).getByRole('button', { name: 'Pause warmup' }));
    expect(changes.at(-1)?.guidedSessionDraft?.warmupTimer).toEqual({
      status: 'paused',
      remainingMilliseconds: 540_000
    });

    const pausedData = changes.at(-1)!;
    cleanup();
    vi.setSystemTime(new Date('2026-10-30T12:02:00.000Z'));
    const { changes: resumedChanges } = renderStatefulStrength(pausedData);
    await click(screen.getByRole('button', { name: 'Resume' }));
    dialog = screen.getByRole('dialog', { name: 'Copy test workout' });
    warmup = within(dialog).getByRole('region', { name: 'Warmup timer' });
    expect(within(warmup).getByRole('timer', { name: 'Warmup countdown' }).textContent).toBe('09:00');
    await click(within(warmup).getByRole('button', { name: 'Resume warmup' }));
    expect(resumedChanges.at(-1)?.guidedSessionDraft?.warmupTimer).toEqual({
      status: 'running',
      deadlineAt: '2026-10-30T12:11:00.000Z'
    });

    vi.setSystemTime(new Date('2026-10-30T12:12:00.000Z'));
    await act(async () => { fireEvent.focus(window); });
    expect(resumedChanges.at(-1)?.guidedSessionDraft?.warmupTimer).toEqual({ status: 'complete' });
    expect(resumedChanges.at(-1)?.guidedSessionDraft?.currentItem).toBe('exercise');
    expect(resumedChanges.at(-1)?.guidedSessionDraft?.exercises[0]?.sets[0]?.status).toBe('pending');
    expect(resumedChanges.at(-1)?.workouts).toHaveLength(0);
  });

  it('requires sound opt-in, repeats the chime until stopped, and cleans up audio', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-30T12:00:00.000Z'));
    const click = async (target: HTMLElement) => {
      await act(async () => {
        fireEvent.click(target);
        await Promise.resolve();
      });
    };
    const oscillators: Array<{
      type: OscillatorType;
      frequency: { value: number };
      onended: (() => void) | null;
      connect: ReturnType<typeof vi.fn>;
      disconnect: ReturnType<typeof vi.fn>;
      start: ReturnType<typeof vi.fn>;
      stop: ReturnType<typeof vi.fn>;
    }> = [];
    const audioContexts: Array<{ close: ReturnType<typeof vi.fn> }> = [];
    class FakeAudioContext {
      state: AudioContextState = 'running';
      currentTime = 0;
      destination = {} as AudioDestinationNode;
      resume = vi.fn(async () => undefined);
      close = vi.fn(async () => { this.state = 'closed'; });
      constructor() {
        audioContexts.push(this);
      }
      createOscillator() {
        let oscillator: (typeof oscillators)[number];
        oscillator = {
          type: 'sine',
          frequency: { value: 0 },
          onended: null,
          connect: vi.fn(),
          disconnect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(() => {
            window.setTimeout(() => oscillator.onended?.(), 350);
          })
        };
        oscillators.push(oscillator);
        return oscillator as unknown as OscillatorNode;
      }
      createGain() {
        return {
          gain: {
            setValueAtTime: vi.fn(),
            linearRampToValueAtTime: vi.fn(),
            exponentialRampToValueAtTime: vi.fn()
          },
          connect: vi.fn(),
          disconnect: vi.fn()
        } as unknown as GainNode;
      }
    }
    const audioContextDescriptor = Object.getOwnPropertyDescriptor(window, 'AudioContext');
    Object.defineProperty(window, 'AudioContext', { configurable: true, value: FakeAudioContext });
    testRestorers.push(() => {
      if (audioContextDescriptor) Object.defineProperty(window, 'AudioContext', audioContextDescriptor);
      else Reflect.deleteProperty(window, 'AudioContext');
    });
    const data = createStrengthData();
    data.savedWorkouts = [{
      id: 'rest-sound-template',
      name: 'Sound rest',
      muscleIds: ['chest'],
      sharedWith: [],
      exercises: [{
        id: 'rest-sound-exercise',
        name: 'Bench Press',
        muscleIds: ['chest'],
        equipment: 'Barbell',
        loadMeaning: 'total',
        restDurationSeconds: 60,
        sets: [{ id: 'rest-sound-set', targetReps: 8, targetLoad: { kind: 'external', meaning: 'total', value: 100, unit: 'lb' } }]
      }]
    }];
    const { changes } = renderStatefulStrength(data);
    startGuidedWorkoutFromChoice();
    const dialog = screen.getByRole('dialog', { name: 'Sound rest' });
    const timer = within(dialog).getByRole('region', { name: 'Rest timer' });
    await click(within(timer).getByRole('button', { name: 'Rest timer settings' }));
    const options = screen.getByRole('dialog', { name: 'Rest settings' });
    const sound = within(options).getByRole('checkbox', { name: 'Sound' });
    expect(sound).toHaveProperty('checked', false);
    await click(sound);
    expect(within(timer).queryByText('Rest timer sound is on.')).toBeNull();
    expect(within(options).getByRole('heading', { name: 'Custom duration' })).toBeTruthy();
    fireEvent.change(within(options).getByRole('spinbutton', { name: 'Minutes' }), { target: { value: '0' } });
    fireEvent.change(within(options).getByRole('spinbutton', { name: 'Seconds' }), { target: { value: '1' } });
    await click(within(options).getByRole('button', { name: 'Apply' }));
    expect(changes.at(-1)?.savedWorkouts[0]?.exercises?.[0]).toMatchObject({
      restDurationSeconds: 1,
      restDurationOverridden: true
    });
    expect(changes.at(-1)?.guidedSessionDraft?.restTimer).toEqual({ status: 'idle', durationSeconds: 1 });
    expect(screen.queryByRole('dialog', { name: 'Rest settings' })).toBeNull();
    await click(within(timer).getByRole('button', { name: 'Start rest timer' }));
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(within(timer).getByText('Tap to stop')).toBeTruthy();
    const restAlarmButton = within(timer).getByRole('button', { name: 'Stop rest alarm' });
    expect(oscillators).toHaveLength(2);
    expect(changes.filter(item => item.guidedSessionDraft?.restTimer?.status === 'complete')).toHaveLength(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(oscillators).toHaveLength(6);
    await click(restAlarmButton);
    expect(within(timer).queryByRole('button', { name: 'Stop rest alarm' })).toBeNull();
    expect(oscillators.every(oscillator => oscillator.stop.mock.calls.length > 0)).toBe(true);

    await click(within(timer).getByRole('button', { name: 'Rest timer settings' }));
    const resetOptions = screen.getByRole('dialog', { name: 'Rest settings' });
    await click(within(resetOptions).getByRole('button', { name: 'Reset rest timer' }));
    await click(within(timer).getByRole('button', { name: 'Start rest timer' }));
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(oscillators).toHaveLength(8);
    expect(within(timer).getByRole('button', { name: 'Stop rest alarm' })).toBeTruthy();
    await click(within(timer).getByRole('button', { name: 'Rest timer settings' }));
    const soundSettings = screen.getByRole('dialog', { name: 'Rest settings' });
    await click(within(soundSettings).getByRole('checkbox', { name: 'Sound' }));
    await click(within(soundSettings).getByRole('button', { name: 'Apply' }));
    expect(within(timer).queryByRole('button', { name: 'Stop rest alarm' })).toBeNull();
    expect(changes.filter(item => item.guidedSessionDraft?.restTimer?.status === 'complete')).toHaveLength(2);

    await click(within(dialog).getByRole('button', { name: '2 of 2' }));
    await click(screen.getByRole('menuitem', { name: 'Discard workout' }));
    const discardDialog = screen.getByRole('alertdialog', { name: 'Discard this workout?' });
    await click(within(discardDialog).getByRole('button', { name: 'Discard workout' }));
    expect(screen.queryByRole('dialog', { name: 'Sound rest' })).toBeNull();
    expect(audioContexts[0]?.close).toHaveBeenCalledOnce();
    expect(changes.at(-1)?.guidedSessionDraft).toBeUndefined();

    cleanup();
    const { changes: finishChanges } = renderStatefulStrength(data);
    startGuidedWorkoutFromChoice();
    const finishDialog = screen.getByRole('dialog', { name: 'Sound rest' });
    const finishTimer = within(finishDialog).getByRole('region', { name: 'Rest timer' });
    await click(within(finishTimer).getByRole('button', { name: 'Rest timer settings' }));
    const finishSettings = screen.getByRole('dialog', { name: 'Rest settings' });
    await click(within(finishSettings).getByRole('checkbox', { name: 'Sound' }));
    await click(within(finishSettings).getByRole('button', { name: 'Apply' }));
    await click(within(finishDialog).getByRole('button', { name: 'Log set 1' }));
    await click(within(finishDialog).getByRole('button', { name: 'Finish & review' }));
    expect(within(finishDialog).getByRole('checkbox', { name: /Workout only/ }))
      .toHaveProperty('checked', true);
    await click(within(finishDialog).getByRole('button', { name: 'Finish & save' }));
    expect(screen.queryByRole('dialog', { name: 'Finish & review' })).toBeNull();
    expect(audioContexts[1]?.close).toHaveBeenCalledOnce();
    expect(finishChanges.at(-1)?.guidedSessionDraft).toBeUndefined();
    expect(finishChanges.at(-1)?.workouts).toHaveLength(1);
  });

  it('keeps the previous timer state visible when draft persistence conflicts', async () => {
    const data = createStrengthData();
    const template: StrengthSavedWorkout = {
      id: 'rest-conflict-template',
      name: 'Rest conflict',
      muscleIds: ['chest'],
      sharedWith: [],
      includeWarmup: false,
      exercises: [{
        id: 'rest-conflict-exercise',
        name: 'Bench Press',
        muscleIds: ['chest'],
        equipment: 'Barbell',
        loadMeaning: 'total',
        restDurationSeconds: 180,
        sets: [{ id: 'rest-conflict-set', targetReps: 8, targetLoad: { kind: 'external' as const, meaning: 'total' as const, value: 100, unit: 'lb' as const } }]
      }]
    };
    data.savedWorkouts = [template];
    const draft = createStrengthGuidedSession(template, {
      id: 'rest-conflict-session',
      date: '2026-10-30',
      startedAt: '2026-10-30T12:00:00.000Z',
      timeZone: 'UTC'
    });
    expect(draft.valid).toBe(true);
    if (!draft.valid) return;
    data.guidedSessionDraft = draft.session;
    renderStrength(data, 'recommended', 'Preview storage changed in another tab.');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Resume' }));
    const dialog = screen.getByRole('dialog', { name: 'Rest conflict' });
    const timer = within(dialog).getByRole('region', { name: 'Rest timer' });
    await user.click(within(timer).getByRole('button', { name: 'Start rest timer' }));
    expect(screen.getByRole('alert').textContent).toContain('Preview storage changed');
    expect(within(timer).getByRole('timer', { name: 'Rest countdown' }).textContent).toBe('03:00');
    expect(draft.session.restTimer).toMatchObject({ status: 'idle', durationSeconds: 180 });
  });

  it('does not claim sound is enabled when the browser keeps audio suspended', async () => {
    class SuspendedAudioContext {
      state: AudioContextState = 'suspended';
      resume = vi.fn(async () => undefined);
      close = vi.fn(async () => { this.state = 'closed'; });
    }
    const audioContextDescriptor = Object.getOwnPropertyDescriptor(window, 'AudioContext');
    Object.defineProperty(window, 'AudioContext', { configurable: true, value: SuspendedAudioContext });
    testRestorers.push(() => {
      if (audioContextDescriptor) Object.defineProperty(window, 'AudioContext', audioContextDescriptor);
      else Reflect.deleteProperty(window, 'AudioContext');
    });
    const user = userEvent.setup();
    const data = createStrengthData();
    data.savedWorkouts = [{
      id: 'suspended-audio-template',
      name: 'Suspended audio',
      muscleIds: ['chest'],
      sharedWith: [],
      exercises: [{
        id: 'suspended-audio-exercise',
        name: 'Bench Press',
        muscleIds: ['chest'],
        equipment: 'Barbell',
        loadMeaning: 'total',
        restDurationSeconds: 60,
        sets: [{ id: 'suspended-audio-set', targetReps: 8, targetLoad: { kind: 'external', meaning: 'total', value: 100, unit: 'lb' } }]
      }]
    }];
    renderStatefulStrength(data);
    startGuidedWorkoutFromChoice();
    const dialog = screen.getByRole('dialog', { name: 'Suspended audio' });
    const timer = within(dialog).getByRole('region', { name: 'Rest timer' });
    await user.click(within(timer).getByRole('button', { name: 'Rest timer settings' }));
    const soundOptions = screen.getByRole('dialog', { name: 'Rest settings' });
    await user.click(within(soundOptions).getByRole('checkbox', { name: 'Sound' }));
    expect(within(timer).queryByText(
      'Audio is unavailable or suspended; the visual rest alert remains available.'
    )).toBeNull();
    await user.click(within(soundOptions).getByRole('button', { name: 'Apply' }));
    expect(await within(timer).findByText(
      'Audio is unavailable or suspended; the visual rest alert remains available.'
    )).toBeTruthy();
    await user.click(within(timer).getByRole('button', { name: 'Rest timer settings' }));
    expect(within(screen.getByRole('dialog', { name: 'Rest settings' }))
      .getByRole('checkbox', { name: 'Sound' })).toHaveProperty('checked', false);
  });
});
