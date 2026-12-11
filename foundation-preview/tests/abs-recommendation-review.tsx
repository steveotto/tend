import { createRoot } from 'react-dom/client';
import { StrengthView } from '../src/components/StrengthView.tsx';
import { createStrengthData } from '../src/domain/strength.ts';
import type { StrengthData, StrengthWorkoutLog } from '../src/domain/strength.ts';
import '../src/styles.css';

const today = '2026-10-22';
const tomorrow = '2026-10-23';

function absCompletion(date: string): StrengthWorkoutLog {
  return {
    id: `completed-abs-${date}`,
    date,
    muscleIds: ['abs'],
    exercises: [{
      id: `completed-abs-exercise-${date}`,
      name: 'Sit-Up',
      muscleIds: ['abs'],
      equipment: 'Bodyweight',
      restDurationSeconds: 0,
      sets: [{
        id: `completed-abs-set-${date}`,
        targetReps: 8,
        status: 'performed',
        actualReps: 8,
        confirmedAt: `${date}T12:00:00.000Z`
      }]
    }]
  };
}

function previewData(workouts: StrengthData['workouts']): StrengthData {
  const data = createStrengthData();
  data.settings.muscleIntervals.abs = 1;
  data.settings.preferredRestDays.abs = 0;
  data.settings.muscleIntervals.chest = 4;
  data.settings.muscleIntervals.biceps = 3;
  data.settings.muscleIntervals.shoulders = 8;
  data.savedWorkouts = [
    { id: 'daily-abs', name: 'Daily Abs', muscleIds: ['abs'], sharedWith: [] },
    { id: 'chest-abs', name: 'Chest + Abs', muscleIds: ['chest', 'abs'], sharedWith: [] },
    { id: 'chest-day', name: 'A deliberately long Chest and Shoulder recommendation name', muscleIds: ['chest', 'shoulders'], sharedWith: [] },
    { id: 'biceps-day', name: 'Biceps Pull', muscleIds: ['biceps'], sharedWith: [] }
  ];
  data.workouts = [
    ...workouts,
    {
      id: 'synthetic-chest-history',
      date: '2026-10-19',
      muscleIds: ['chest'],
      exercises: [{
        id: 'synthetic-chest-exercise',
        name: 'Bench Press',
        muscleIds: ['chest'],
        equipment: 'Barbell',
        restDurationSeconds: 60,
        sets: [{
          id: 'synthetic-chest-set',
          targetReps: 8,
          status: 'performed',
          actualReps: 8,
          confirmedAt: '2026-10-19T12:00:00.000Z'
        }]
      }]
    },
    {
      id: 'synthetic-biceps-history',
      date: '2026-10-14',
      muscleIds: ['biceps'],
      exercises: [{
        id: 'synthetic-biceps-exercise',
        name: 'Curl',
        muscleIds: ['biceps'],
        equipment: 'Dumbbell',
        restDurationSeconds: 60,
        sets: [{
          id: 'synthetic-biceps-set',
          targetReps: 8,
          status: 'performed',
          actualReps: 8,
          confirmedAt: '2026-10-14T12:00:00.000Z'
        }]
      }]
    }
  ];
  return data;
}

const states = [
  { title: 'Before training', date: today, workouts: [] },
  { title: 'After Abs training today', date: today, workouts: [absCompletion(today)] },
  { title: 'Next local day', date: tomorrow, workouts: [absCompletion(today)] }
] as const;

function Review() {
  return (
    <main className="wrap tend-app-preview" style={{ maxWidth: 1320 }}>
      <header style={{ marginBottom: 24 }}>
        <h1>Abs recommendation eligibility</h1>
        <p>Daily interval · zero rest days · synthetic completed workout history</p>
      </header>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(280px, 100%), 1fr))', gap: 20 }}>
        {states.map(state => (
          <section key={state.title} style={{ minWidth: 0 }}>
            <h2 style={{ marginBottom: 12 }}>{state.title}</h2>
            <StrengthView
              data={previewData([...state.workouts])}
              rhythms={[]}
              evaluationDate={state.date}
              onChange={() => null}
            />
          </section>
        ))}
      </div>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<Review />);
