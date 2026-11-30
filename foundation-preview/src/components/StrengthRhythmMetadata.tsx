import { createContext, useContext, useMemo } from 'react';
import type { ReactNode } from 'react';
import type { DatedRhythmCompletion } from '../domain/rhythm-completion.ts';
import { selectStrengthRhythmWorkoutPresentation } from '../domain/strength-rhythm-presentation.ts';
import type { StrengthData, StrengthSavedWorkout } from '../domain/strength.ts';
import type { RhythmPreview } from '../domain/preview-data.ts';
import { estimateStrengthWorkoutDurationMinutes } from '../domain/strength.ts';
import { StrengthWorkoutDurationBadge } from './StrengthWorkoutDurationBadge.tsx';

type StrengthRhythmMetadataContextValue = {
  data: StrengthData;
  date: string;
  completions: readonly DatedRhythmCompletion[];
};

const StrengthRhythmMetadataContext =
  createContext<StrengthRhythmMetadataContextValue | null>(null);

export function StrengthRhythmMetadataProvider({
  children,
  data,
  date,
  completions
}: StrengthRhythmMetadataContextValue & { children: ReactNode }) {
  const value = useMemo(() => ({ data, date, completions }), [data, date, completions]);
  return (
    <StrengthRhythmMetadataContext.Provider value={value}>
      {children}
    </StrengthRhythmMetadataContext.Provider>
  );
}

function durationRange(workouts: readonly StrengthSavedWorkout[], data: StrengthData) {
  if (!workouts.length) return null;
  const estimates = workouts.map(workout =>
    estimateStrengthWorkoutDurationMinutes(workout, data.settings)
  );
  const minutes = estimates.filter((estimate): estimate is number => estimate !== null);
  if (minutes.length !== estimates.length) return null;
  return {
    minimum: Math.min(...minutes),
    maximum: Math.max(...minutes)
  };
}

export function StrengthRhythmMetadata({ rhythm }: { rhythm: RhythmPreview }) {
  const context = useContext(StrengthRhythmMetadataContext);
  if (!context) return null;
  const presentation = selectStrengthRhythmWorkoutPresentation({
    rhythm,
    data: context.data,
    date: context.date,
    completions: context.completions
  });
  if (!presentation) return null;

  const estimate = durationRange(presentation.workouts, context.data);
  const modeLabel = presentation.mode === 'recommended'
    ? 'Recommended'
    : presentation.mode === 'rotation'
      ? 'Rotation'
      : presentation.mode === 'specific' ? 'Specific workout' : 'Custom workout';

  return (
    <div className="today-rhythm-details__workout-plan" aria-label="Workout plan">
      <span className="today-rhythm-details__workout-mode">{modeLabel}</span>
      {presentation.mode === 'recommended' && (
        <>
          <span>
            {presentation.workouts[0]?.name ?? 'No eligible saved workouts'}
          </span>
          {presentation.additionalEligibleChoices > 0 && (
            <span>
              + {presentation.additionalEligibleChoices} more eligible{' '}
              {presentation.additionalEligibleChoices === 1 ? 'choice' : 'choices'}
            </span>
          )}
        </>
      )}
      {presentation.mode === 'rotation' && (
        <span>
          Next: {presentation.workoutName ?? 'Unavailable'}
        </span>
      )}
      {presentation.mode === 'specific' && (
        <span>{presentation.workoutName ?? 'Saved workout unavailable'}</span>
      )}
      {presentation.mode === 'custom' && <span>Custom routine</span>}
      {estimate && (
        <StrengthWorkoutDurationBadge
          minutes={estimate.minimum}
          {...(estimate.maximum !== estimate.minimum
            ? { maxMinutes: estimate.maximum }
            : {})}
        />
      )}
      {presentation.unavailableReason && (
        <span className="today-rhythm-details__workout-unavailable">
          {presentation.unavailableReason}
        </span>
      )}
    </div>
  );
}
