import { createContext, useContext, useMemo } from 'react';
import type { ReactNode } from 'react';
import type { DatedRhythmCompletion } from '../domain/rhythm-completion.ts';
import { selectStrengthRhythmWorkoutPresentation } from '../domain/strength-rhythm-presentation.ts';
import type { StrengthData, StrengthSavedWorkout } from '../domain/strength.ts';
import type { StrengthWorkoutLog } from '../domain/strength.ts';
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

export function useStrengthWorkoutLogs(): readonly StrengthWorkoutLog[] {
  return useContext(StrengthRhythmMetadataContext)?.data.workouts ?? [];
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

export function RhythmActivityMetadata({ rhythm }: { rhythm: RhythmPreview }) {
  if (rhythm.healthLogCapability === 'cardio') {
    const activityLabel = rhythm.healthCardioActivityType === 'run'
      ? 'Run'
      : rhythm.healthCardioActivityType === 'walk'
        ? 'Walk'
        : 'Activity';
    return (
      <div className="today-rhythm-details__workout-plan" role="group" aria-label="Activity plan">
        <span className="rhythm-card__details-summary-badge">{activityLabel}</span>
        {rhythm.healthRunTarget && (
          <span>
            Target · {rhythm.healthRunTarget.distance} {rhythm.healthRunTarget.unit}
          </span>
        )}
      </div>
    );
  }
  if (rhythm.healthLogCapability !== 'workout') return null;

  const context = useContext(StrengthRhythmMetadataContext);
  if (!context) return null;
  const presentation = selectStrengthRhythmWorkoutPresentation({
    rhythm,
    data: context.data,
    date: context.date,
    completions: context.completions
  });
  if (!presentation) return null;

  const estimate = presentation.mode === 'recommended' && presentation.workouts.length !== 1
    ? null
    : durationRange(presentation.workouts, context.data);
  const modeLabel = presentation.mode === 'recommended'
    ? 'Recommended'
    : presentation.mode === 'rotation'
      ? 'Rotation'
      : presentation.mode === 'specific' ? 'Specific' : 'Custom';

  return (
    <div className="today-rhythm-details__workout-plan" role="group" aria-label="Workout plan">
      <span className="rhythm-card__details-summary-badge">{modeLabel}</span>
      {presentation.mode === 'recommended' && (
        presentation.workouts.length === 0
          ? <span>No eligible saved workouts</span>
          : presentation.workouts.length === 1
            ? <span>{presentation.workouts[0]!.name}</span>
            : <span>{presentation.workouts.length} options</span>
      )}
      {presentation.mode === 'recommended' && presentation.recommendationReason && (
        <span className="today-rhythm-details__workout-priority-reason">
          {presentation.recommendationReason}
        </span>
      )}
      {presentation.mode === 'rotation' && (
        <span>Next: {presentation.workoutName ?? 'Unavailable'}</span>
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
