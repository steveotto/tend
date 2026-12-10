import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { HealthScoreBreakdown, HealthScoreInfoButton } from '../src/components/HealthScoreBreakdown.tsx';
import { HealthScoreDetailsContent } from '../src/components/HealthScoreDetailsContent.tsx';
import { HealthScoreDetailsDialog } from '../src/components/HealthScoreDetailsDialog.tsx';
import { ScoreColorSettingsProvider } from '../src/components/ScoreColorSettings.tsx';
import { StrengthGuidedSessionDialog } from '../src/components/StrengthGuidedSessionDialog.tsx';
import { createStrengthGuidedSession } from '../src/domain/strength.ts';
import type { StrengthSavedWorkout } from '../src/domain/strength.ts';
import '../src/styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing visual style review fixture root.');
const textSize = new URLSearchParams(window.location.search).get('size');
const textScale = textSize === 'small' ? 0.875 : textSize === 'large' ? 1.25 : 1;
document.documentElement.style.setProperty('--app-text-scale', String(textScale));

const template: StrengthSavedWorkout = {
  id: 'synthetic-review-workout',
  name: 'Upper-body workout',
  muscleIds: ['chest'],
  sharedWith: [],
  includeWarmup: true,
  warmupDurationMinutes: 10,
  exercises: [{
    id: 'synthetic-review-exercise',
    name: 'Bench Press',
    muscleIds: ['chest'],
    equipment: 'Barbell',
    loadMeaning: 'total',
    restDurationSeconds: 90,
    sets: [{ id: 'synthetic-review-set', targetReps: 8 }]
  }]
};
const created = createStrengthGuidedSession(template, {
  id: 'synthetic-review-session',
  date: '2026-12-10',
  startedAt: '2026-12-10T12:00:00.000Z',
  timeZone: 'America/New_York'
});
if (created.valid === false) throw new Error(created.error);
const createdSession = created.session;

function HealthReview() {
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const detailsId = 'synthetic-rhythm-health-details';

  return (
    <section
      className="rhythm-history-view__score-section rhythm-history-view__card"
      aria-label="Health, Consistency, and On Track scores"
    >
      <HealthScoreBreakdown
        className="rhythm-history-view__score-card"
        title="Health"
        score={77}
        consistency={{ score: 70, state: 'scored' }}
        onTrack={{ score: 84, state: 'scored' }}
        measureDisclosure
        ariaLabel="Health score summary"
        headingAction={(
          <HealthScoreInfoButton
            label="Show Consistency and On Track score details"
            controls={detailsId}
            expanded={detailsExpanded}
            onClick={() => setDetailsExpanded(expanded => !expanded)}
          />
        )}
        showMeasureCaptions={false}
      >
        {detailsExpanded && (
          <HealthScoreDetailsDialog
            title="Rhythm Health details"
            showCloseButton={false}
            onClose={() => setDetailsExpanded(false)}
            className="rhythm-history-view__health-details-dialog"
          >
            <HealthScoreDetailsContent
              title="Health"
              summaryTitle="Health"
              ariaLabel="Rhythm Health score details"
              score={77}
              consistency={{ score: 70, state: 'scored' }}
              onTrack={{ score: 84, state: 'scored' }}
              rhythmIdentity={{ name: 'Daily movement', schedule: 'Every day' }}
              showScoreNote={false}
              initialContributionExpanded={false}
            />
          </HealthScoreDetailsDialog>
        )}
      </HealthScoreBreakdown>
    </section>
  );
}

function WorkoutReview({ warmup }: { warmup: boolean }) {
  const session = warmup
    ? {
        ...createdSession,
        currentItem: 'warmup' as const,
        warmupTimer: { status: 'paused' as const, remainingMilliseconds: 598_000 }
      }
    : {
        ...createdSession,
        currentItem: 'exercise' as const,
        restTimer: { status: 'paused' as const, durationSeconds: 90, remainingMilliseconds: 45_000 }
      };

  return (
    <StrengthGuidedSessionDialog
      rhythms={[]}
      datedRhythmCompletions={[]}
      session={session}
      workouts={[]}
      settings={{ betweenSetRestSeconds: {} }}
      onChange={() => null}
      onFinish={() => null}
      onApplyCustomRestDuration={() => ({ applied: true })}
      onDiscard={() => null}
      onClose={() => {}}
      onEditExerciseDetails={() => {}}
    />
  );
}

const view = new URLSearchParams(window.location.search).get('view');
createRoot(root).render(
  <ScoreColorSettingsProvider>
    <div className="wrap tend-app-preview">
      <main>
        {view === 'health'
          ? <HealthReview />
          : <WorkoutReview warmup={view === 'warmup'} />}
      </main>
    </div>
  </ScoreColorSettingsProvider>
);
