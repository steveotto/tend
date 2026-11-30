import type { DatedRhythmCompletion } from './rhythm-completion.ts';
import { selectStrengthRotationAssignment } from './strength-rotation.ts';
import {
  rankStrengthWorkouts,
  selectStrengthMuscleScores
} from './strength.ts';
import type {
  StrengthData,
  StrengthMode,
  StrengthSavedWorkout
} from './strength.ts';
import type { RhythmPreview } from './preview-data.ts';

export type StrengthRhythmWorkoutPresentation = {
  mode: StrengthMode;
  workouts: readonly StrengthSavedWorkout[];
  additionalEligibleChoices: number;
  workoutName?: string;
  unavailableReason?: string;
  recommendationReason?: string;
};

export function selectStrengthRhythmWorkoutPresentation(input: {
  rhythm: RhythmPreview;
  data: StrengthData;
  date: string;
  completions: readonly DatedRhythmCompletion[];
}): StrengthRhythmWorkoutPresentation | null {
  if (input.rhythm.healthLogCapability !== 'workout') return null;

  const savedSetting = input.data.rhythmModes.find(setting =>
    setting.rhythmId === input.rhythm.id
  );
  const mode = savedSetting?.mode ?? 'recommended';

  if (mode === 'recommended') {
    const recommendations = rankStrengthWorkouts(
      selectStrengthMuscleScores(input.data, input.date),
      input.data.savedWorkouts
    );
    const workouts = recommendations.flatMap(recommendation => {
      const workout = input.data.savedWorkouts.find(item => item.id === recommendation.id);
      return workout ? [workout] : [];
    });
    return {
      mode,
      workouts,
      additionalEligibleChoices: Math.max(0, workouts.length - 1),
      ...(recommendations[0] ? { recommendationReason: recommendations[0].reason } : {})
    };
  }

  if (mode === 'rotation') {
    const assignment = selectStrengthRotationAssignment({
      rhythm: input.rhythm,
      ...(savedSetting ? { setting: savedSetting } : {}),
      date: input.date,
      workouts: input.data.workouts,
      savedWorkouts: input.data.savedWorkouts,
      completions: input.completions
    });
    if (assignment.kind === 'assigned') {
      const workout = input.data.savedWorkouts.find(item => item.id === assignment.workoutId);
      return {
        mode,
        workouts: workout ? [workout] : [],
        additionalEligibleChoices: 0,
        workoutName: assignment.workoutName
      };
    }
    return {
      mode,
      workouts: [],
      additionalEligibleChoices: 0,
      ...(assignment.kind === 'repair' ? { workoutName: assignment.workoutName } : {}),
      unavailableReason: assignment.reason
    };
  }

  if (mode === 'specific') {
    const workout = savedSetting?.workoutId
      ? input.data.savedWorkouts.find(item => item.id === savedSetting.workoutId)
      : undefined;
    return {
      mode,
      workouts: workout ? [workout] : [],
      additionalEligibleChoices: 0,
      ...(workout ? { workoutName: workout.name } : {}),
      ...(!workout ? { unavailableReason: 'The saved workout is unavailable.' } : {})
    };
  }

  return {
    mode: 'custom',
    workouts: [],
    additionalEligibleChoices: 0
  };
}
