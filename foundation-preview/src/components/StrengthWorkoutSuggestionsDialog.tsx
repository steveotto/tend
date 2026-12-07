import { useState } from 'react';
import type { MouseEvent } from 'react';
import {
  estimateStrengthWorkoutDurationMinutes,
  defaultStrengthWarmupDurationMinutes,
  strengthMuscleName,
  strengthPerSideSetLabel,
  strengthWorkoutSuggestions
} from '../domain/strength.ts';
import type { StrengthSavedWorkout, StrengthSettings, StrengthWorkoutSuggestion } from '../domain/strength.ts';
import { StrengthWorkoutDurationBadge } from './StrengthWorkoutDurationBadge.tsx';

type StrengthWorkoutSuggestionsDialogProps = {
  savedWorkouts: readonly StrengthSavedWorkout[];
  settings: Pick<StrengthSettings, 'betweenSetRestSeconds'>;
  hasDraft?: boolean;
  onCreate: (event: MouseEvent<HTMLButtonElement>) => void;
  onContinueEditing?: () => void;
  onAdd: (suggestion: StrengthWorkoutSuggestion, event: MouseEvent<HTMLButtonElement>) => void;
  onEdit: (
    suggestion: StrengthWorkoutSuggestion,
    workout: StrengthSavedWorkout,
    event: MouseEvent<HTMLButtonElement>
  ) => void;
};

export function StrengthWorkoutSuggestionsDialog({
  savedWorkouts,
  settings,
  hasDraft = false,
  onCreate,
  onContinueEditing,
  onAdd,
  onEdit
}: StrengthWorkoutSuggestionsDialogProps) {
  const [expandedSourceId, setExpandedSourceId] = useState<string | null>(null);

  return (
      <div className="strength-workout-suggestions" aria-labelledby="strength-workout-suggestions-title">
        <section className="strength-workout-suggestions__create" aria-label="Create a workout">
          <div>
            <h3>Create workout</h3>
            <p>Choose exercises, sets, and reps.</p>
          </div>
          <button type="button" className="btn mini ghost" onClick={onCreate}>Create workout</button>
          {hasDraft && onContinueEditing && (
            <button type="button" className="strength-workout-suggestions__continue" onClick={onContinueEditing}>
              Continue editing
            </button>
          )}
        </section>
        <section className="strength-workout-suggestions__list" aria-label="Browse suggested workouts">
          <h3>Browse suggested workouts</h3>
          {strengthWorkoutSuggestions.map(suggestion => {
            const linkedWorkouts = savedWorkouts.filter(workout =>
              workout.suggestionSourceId === suggestion.sourceId
            );
            const timedSetCount = suggestion.exercises.reduce((count, exercise) =>
              count + exercise.sets.filter(set => 'targetDurationSeconds' in set).length, 0);
            const totalSetCount = suggestion.exercises.reduce((count, exercise) =>
              count + exercise.sets.length, 0);
            const estimatedDuration = estimateStrengthWorkoutDurationMinutes({
              ...suggestion,
              includeWarmup: true,
              warmupDurationMinutes: defaultStrengthWarmupDurationMinutes
            }, settings);
            const planMarkers = [
              ...(suggestion.supersetExerciseIndexes ? ['Superset'] : [])
            ];
            const expanded = expandedSourceId === suggestion.sourceId && linkedWorkouts.length > 1;
            const sourceControlId = `strength-workout-suggestion-action-${suggestion.sourceId}`;
            const choiceListId = `strength-workout-suggestion-choices-${suggestion.sourceId}`;
            return (
              <article className="strength-workout-suggestion" key={suggestion.sourceId}>
                <div className="strength-workout-suggestion__content">
                  <div className="strength-workout-suggestion__heading">
                    <h3>{suggestion.name}</h3>
                    {linkedWorkouts.length > 0 && (
                      <span className="strength-workout-suggestion__added" role="status">
                        <span aria-hidden="true">✓</span> {linkedWorkouts.length === 1 ? 'Added' : `${linkedWorkouts.length} added`}
                      </span>
                    )}
                  </div>
                  <p>{suggestion.muscleIds.map(strengthMuscleName).join(' · ')}</p>
                  <p className="strength-workout-suggestion__metadata">
                    <span>
                      {suggestion.exercises.length} exercises · {totalSetCount} total sets
                      {timedSetCount
                        ? `, including ${timedSetCount} timed ${timedSetCount === 1 ? 'set' : 'sets'}`
                        : ''}
                      {planMarkers.length ? ` · ${planMarkers.join(' · ')}` : ''}
                    </span>
                    {estimatedDuration === null ? null : <StrengthWorkoutDurationBadge minutes={estimatedDuration} />}
                  </p>
                  <details className="strength-workout-suggestion__preview">
                    <summary>Preview routine</summary>
                    <ol>
                      {suggestion.exercises.map(exercise => (
                        <li key={exercise.name}>
                          <strong>{exercise.name}</strong>
                          <span>{exercise.equipment} · {exercise.sets.map(formatSuggestionSet).join(' / ')}</span>
                          {exercise.notes && (
                            <small className="strength-workout-suggestion__note">{exercise.notes}</small>
                          )}
                        </li>
                      ))}
                    </ol>
                  </details>
                  {expanded && (
                    <div
                      className="strength-workout-suggestion__choices"
                      id={choiceListId}
                      role="group"
                      aria-label={`Choose a saved ${suggestion.name} workout to edit`}
                    >
                      {linkedWorkouts.map(workout => (
                        <div className="strength-workout-suggestion__choice" key={workout.id}>
                          <div>
                            <h4>{workout.name}</h4>
                            <p>{workout.muscleIds.map(strengthMuscleName).join(' · ')}</p>
                          </div>
                          <button
                            type="button"
                            className="btn mini ghost"
                            onClick={event => onEdit(suggestion, workout, event)}
                          >
                            Edit
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                {linkedWorkouts.length === 0 ? (
                  <button
                    id={sourceControlId}
                    type="button"
                    className="btn mini"
                    onClick={event => onAdd(suggestion, event)}
                  >
                    Customize
                  </button>
                ) : (
                  <button
                    id={sourceControlId}
                    type="button"
                    className="btn mini ghost"
                    aria-expanded={expanded}
                    aria-controls={linkedWorkouts.length > 1 ? choiceListId : undefined}
                    onClick={event => {
                      if (linkedWorkouts.length === 1) onEdit(suggestion, linkedWorkouts[0]!, event);
                      else setExpandedSourceId(expanded ? null : suggestion.sourceId);
                    }}
                  >
                    Edit
                  </button>
                )}
              </article>
            );
          })}
        </section>
      </div>
  );
}

function formatSuggestionSet(set: StrengthWorkoutSuggestion['exercises'][number]['sets'][number]): string {
  if ('targetDurationSeconds' in set) {
    const total = formatSuggestionDuration(set.targetDurationSeconds);
    if (set.label === strengthPerSideSetLabel) {
      return `${formatSuggestionDuration(Math.floor(set.targetDurationSeconds / 2))} per side · ${total} total`;
    }
    return `${set.label ? `${set.label} · ` : ''}${total}`;
  }
  if (set.label === strengthPerSideSetLabel) return `${set.targetReps} reps per side`;
  return `${set.label ? `${set.label} · ` : ''}${set.targetReps} reps`;
}

function formatSuggestionDuration(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${minutes}:${String(remainingSeconds).padStart(2, '0')}`;
}
