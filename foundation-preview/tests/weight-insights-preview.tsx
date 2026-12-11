import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createWeightData } from '../src/domain/weight.ts';
import type { WeightData } from '../src/domain/weight.ts';
import { WeightView } from '../src/components/WeightView.tsx';

const today = '2026-12-10';
const syntheticMeasurements = [
  ['2026-08-20', 89.2],
  ['2026-08-28', 88.8],
  ['2026-09-05', 88.2],
  ['2026-09-12', 87.6],
  ['2026-09-20', 87.2],
  ['2026-09-28', 86.8],
  ['2026-10-06', 86.4],
  ['2026-10-14', 85.9],
  ['2026-10-22', 85.5],
  ['2026-10-30', 85.1],
  ['2026-11-07', 84.9],
  ['2026-11-15', 84.4],
  ['2026-11-23', 84.1],
  ['2026-11-30', 83.7],
  ['2026-12-04', 83.6],
  ['2026-12-07', 83.2],
  ['2026-12-10', 82.9]
] as const;

function makeWeightData(weighIns: WeightData['weighIns']): WeightData {
  return {
    ...createWeightData(),
    displayUnit: 'lb',
    goals: {
      startWeightKg: 90,
      startDate: '2026-08-15',
      targetWeightKg: 76,
      goalDate: '2027-01-15'
    },
    weighIns
  };
}

const initialWeightData = makeWeightData(syntheticMeasurements.map(([date, weightKg], index) => ({
  id: `synthetic-weight-${index + 1}`,
  date,
  weightKg
})));
const sparseWeightData = makeWeightData([
  { id: 'synthetic-sparse-first', date: '2026-09-12', weightKg: 87.6 },
  { id: 'synthetic-sparse-latest', date: '2026-11-30', weightKg: 82.9 }
]);
const emptyWeightData = makeWeightData([]);

const textScales = {
  small: '0.9',
  medium: '1',
  large: '1.2'
} as const;

type TextScale = keyof typeof textScales;
type HistoryScenario = 'populated' | 'sparse' | 'empty';

function WeightInsightsPreview() {
  const [data, setData] = useState(initialWeightData);
  const [textScale, setTextScale] = useState<TextScale>('medium');
  const [scenario, setScenario] = useState<HistoryScenario>('populated');

  useEffect(() => {
    document.documentElement.style.setProperty('--app-text-scale', textScales[textScale]);
  }, [textScale]);

  return (
    <main className="weight-insights-preview">
      <header className="weight-insights-preview__header">
        <div>
          <h1>Weight Insights preview</h1>
          <p>Synthetic weigh-ins only · changes stay in this page session.</p>
        </div>
        <div className="weight-insights-preview__sizes" role="group" aria-label="Preview text size">
          {(['small', 'medium', 'large'] as const).map(size => (
            <button key={size} type="button" aria-pressed={textScale === size}
              onClick={() => setTextScale(size)}>
              {size}
            </button>
          ))}
        </div>
        <div className="weight-insights-preview__sizes" role="group" aria-label="Synthetic history">
          {([
            ['populated', 'Populated'],
            ['sparse', 'Sparse'],
            ['empty', 'Empty']
          ] as const).map(([value, label]) => (
            <button key={value} type="button" aria-pressed={scenario === value}
              onClick={() => {
                setScenario(value);
                setData(value === 'populated'
                  ? initialWeightData
                  : value === 'sparse' ? sparseWeightData : emptyWeightData);
              }}>
              {label}
            </button>
          ))}
        </div>
      </header>
      <WeightView
        data={data}
        today={today}
        rhythms={[]}
        archivedRhythmIds={new Set()}
        datedRhythmCompletions={[]}
        onChange={next => {
          setData(next);
          return null;
        }}
        foundationNavigation
      />
    </main>
  );
}

const root = document.getElementById('weight-insights-preview-root');
if (!root) throw new Error('Weight Insights preview root is missing.');
createRoot(root).render(<WeightInsightsPreview />);
