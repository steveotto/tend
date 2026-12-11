import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { StrengthGuidedSessionDialog } from '../src/components/StrengthGuidedSessionDialog.tsx';
import {
  confirmStrengthSessionSet,
  createStrengthGuidedSession,
  moveStrengthSessionToSet
} from '../src/domain/strength.ts';
import type {
  StrengthGuidedSessionDraft,
  StrengthWorkoutExercise,
  StrengthWorkoutExerciseSnapshot,
  StrengthSavedWorkout,
  StrengthWorkoutLog
} from '../src/domain/strength.ts';
import '../src/styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing workout review fixture root.');

const params = new URLSearchParams(window.location.search);
const requestedSize = params.get('size') ?? 'medium';
const textSizes = {
  small: { scale: 1, mobile: 'normal', level: 'small' },
  medium: { scale: 1.125, mobile: 'large', level: 'medium' },
  large: { scale: 1.25, mobile: 'larger', level: 'large' }
} as const;
if (!(requestedSize in textSizes)) throw new Error(`Unknown review text size: ${requestedSize}`);
const size = requestedSize as keyof typeof textSizes;
document.documentElement.dataset.mobileTextSize = textSizes[size].mobile;
document.documentElement.dataset.mobileTextSizeLevel = textSizes[size].level;

const workoutState = params.get('state') ?? 'ordinary';
const requestedExerciseName = params.get('exercise-name');
const workoutName = params.get('workout-name') === 'long'
  ? 'Chest, Shoulders, and Triceps Strength and Conditioning Session'
  : workoutState === 'superset' ? 'Power Abs' : 'Chest & Triceps';
const exerciseA: StrengthWorkoutExercise = {
  id: 'synthetic-workout-a',
  name: requestedExerciseName === 'short'
    ? 'Bench Press'
    : workoutState === 'ordinary'
    ? 'Incline Dumbbell Press — neutral-grip variation'
    : 'Weighted Decline Sit-Up',
  muscleIds: ['chest'],
  equipment: workoutState === 'ordinary' ? 'Dumbbells' : 'Weight plate',
  loadMeaning: workoutState === 'ordinary' ? 'per-dumbbell' as const : 'total' as const,
  restDurationSeconds: 90,
  sets: [1, 2, 3].map(index => ({
    id: `synthetic-workout-a-${index}`,
    targetReps: workoutState === 'autofill' && index === 1 ? 8 : 10,
    targetLoad: {
      kind: 'external' as const,
      meaning: workoutState === 'ordinary' ? 'per-dumbbell' as const : 'total' as const,
      value: workoutState === 'autofill'
        ? index === 1 ? 70 : 60
        : workoutState === 'ordinary' ? 35 : 25,
      unit: 'lb' as const
    }
  }))
};
const exerciseB: StrengthWorkoutExercise = {
  id: 'synthetic-workout-b',
  name: 'Roman Chair Leg Raise',
  muscleIds: ['abs'],
  equipment: 'Roman chair',
  loadMeaning: 'bodyweight' as const,
  restDurationSeconds: 90,
  sets: [1, 2, 3].map(index => ({
    id: `synthetic-workout-b-${index}`,
    targetReps: 15
  }))
};
const superset = workoutState === 'superset';
const hasNextExercise = workoutState === 'next' || superset;
const finishReady = workoutState === 'finish';
const finishTransition = workoutState === 'finish-transition';
const exercises = hasNextExercise ? [exerciseA, exerciseB] : [exerciseA];
const template: StrengthSavedWorkout = {
  id: `synthetic-workout-${workoutState}`,
  name: workoutName,
  muscleIds: ['chest', 'abs'],
  sharedWith: [],
  includeWarmup: workoutState === 'warmup',
  exercises,
  ...(superset ? {
    supersetGroups: [{
      id: 'synthetic-workout-superset',
      exerciseIds: [exerciseA.id, exerciseB.id],
      restDurationSeconds: 90,
      restDurationOverridden: false
    }]
  } : {})
};
const created = createStrengthGuidedSession(template, {
  id: `synthetic-session-${workoutState}`,
  date: '2026-12-10',
  startedAt: '2026-12-10T14:00:00.000Z',
  timeZone: 'UTC'
});
if (!created.valid) throw new Error(created.error);

let initialSession = created.session;
let workouts: StrengthWorkoutLog[] = [];

if (workoutState === 'autofill') {
  const performed = confirmStrengthSessionSet(
    initialSession,
    exerciseA.id,
    exerciseA.sets[0]!.id,
    8,
    '2026-12-10T14:01:00.000Z',
    { kind: 'external', meaning: 'total', value: 70, unit: 'lb' }
  );
  if (!performed.valid) throw new Error(performed.error);
  const moved = moveStrengthSessionToSet(performed.session, 0, exerciseA.sets[1]!.id);
  if (!moved.valid) throw new Error(moved.error);
  initialSession = moved.session;
  workouts = [{
    id: 'synthetic-autofill-history',
    date: '2026-12-06',
    muscleIds: ['chest'],
    savedWorkoutId: template.id,
    workoutName: template.name,
    startedAt: '2026-12-06T14:00:00.000Z',
    finishedAt: '2026-12-06T14:30:00.000Z',
    timeZone: 'UTC',
    exercises: [{
      ...exerciseA,
      sets: exerciseA.sets.map((set, index) => ({
        ...set,
        status: 'performed' as const,
        actualReps: index === 1 ? 12 : 8,
        actualLoad: {
          kind: 'external' as const,
          meaning: 'total' as const,
          value: index === 1 ? 50 : 60,
          unit: 'lb' as const
        },
        confirmedAt: `2026-12-06T14:${String(10 + index).padStart(2, '0')}:00.000Z`
      }))
    } satisfies StrengthWorkoutExerciseSnapshot]
  }];
}

if (superset) {
  const first = confirmStrengthSessionSet(
    initialSession,
    exerciseA.id,
    exerciseA.sets[0]!.id,
    12,
    '2026-12-10T14:01:00.000Z',
    { kind: 'external', meaning: 'total', value: 30, unit: 'lb' }
  );
  if (!first.valid) throw new Error(first.error);
  const moved = moveStrengthSessionToSet(first.session, 1, exerciseB.sets[0]!.id);
  if (!moved.valid) throw new Error(moved.error);
  initialSession = moved.session;
  workouts = [{
    id: 'synthetic-history',
    date: '2026-12-06',
    muscleIds: ['abs'],
    savedWorkoutId: template.id,
    workoutName: 'Power Abs',
    startedAt: '2026-12-06T14:00:00.000Z',
    finishedAt: '2026-12-06T14:30:00.000Z',
    timeZone: 'UTC',
    exercises: [{
      ...exerciseB,
      sets: [{
        id: 'synthetic-history-b-1',
        targetReps: 15,
        status: 'performed',
        actualReps: 14,
        confirmedAt: '2026-12-06T14:10:00.000Z'
      }]
    } satisfies StrengthWorkoutExerciseSnapshot]
  }];
}

if (finishReady) {
  const performed = confirmStrengthSessionSet(
    initialSession,
    exerciseA.id,
    exerciseA.sets[0]!.id,
    10,
    '2026-12-10T14:05:00.000Z',
    { kind: 'external', meaning: 'total', value: 25, unit: 'lb' }
  );
  if (!performed.valid) throw new Error(performed.error);
  const restDurationSeconds = performed.session.restTimer?.durationSeconds;
  if (restDurationSeconds === undefined) throw new Error('Missing fixture rest duration.');
  initialSession = {
    ...performed.session,
    restTimer: {
      status: 'idle',
      durationSeconds: restDurationSeconds
    },
    exercises: performed.session.exercises.map(exercise => ({
      ...exercise,
      sets: exercise.sets.slice(0, 1)
    }))
  };
}

if (finishTransition) {
  initialSession = {
    ...initialSession,
    exercises: initialSession.exercises.map(exercise => ({
      ...exercise,
      sets: exercise.sets.slice(0, 1)
    }))
  };
}

if (workoutState === 'paused') {
  initialSession = {
    ...initialSession,
    restTimer: { status: 'paused', durationSeconds: 90, remainingMilliseconds: 45_000 }
  };
}

function WorkoutReview() {
  const [session, setSession] = useState<StrengthGuidedSessionDraft>(initialSession);
  return (
    <main className="wrap tend-app-preview" data-text-size={size ?? 'medium'}>
      <StrengthGuidedSessionDialog
        rhythms={[]}
        datedRhythmCompletions={[]}
        session={session}
        workouts={workouts}
        settings={{ betweenSetRestSeconds: {} }}
        onChange={next => {
          setSession(next);
          return null;
        }}
        onFinish={() => null}
        onApplyCustomRestDuration={() => ({ applied: true })}
        onDiscard={() => null}
        onClose={() => {}}
        onEditExerciseDetails={() => {}}
      />
    </main>
  );
}

createRoot(root).render(<WorkoutReview />);
