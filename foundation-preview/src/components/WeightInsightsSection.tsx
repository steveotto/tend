import { lazy, Suspense } from 'react';
import type { MouseEvent } from 'react';
import {
  formatWeight,
  weightGoalSettings,
  weightUnit
} from '../domain/weight.ts';
import type { WeightData, WeightMeasurement, WeightProgress } from '../domain/weight.ts';
import { selectWeightGoalJourney } from '../domain/weight-insights.ts';
import type { WeightGoalJourney } from '../domain/weight-insights.ts';

const WeightInsightsChart = lazy(async () => {
  const module = await import('./WeightInsightsChart.tsx');
  return { default: module.WeightInsightsChart };
});

type WeightInsightsSectionProps = {
  data: WeightData;
  today: string;
  measurements: readonly WeightMeasurement[];
  progress: WeightProgress;
  onLogWeight: (event: MouseEvent<HTMLButtonElement>) => void;
  onViewAllHistory: () => void;
};

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC'
  }).format(new Date(`${value}T00:00:00Z`));
}

function formatGoalValue(value: number): string {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value);
}

function goalProgressLabel(journey: WeightGoalJourney, unit: 'lb' | 'kg'): string {
  if (journey.kind === 'no-readings') return 'Add a weigh-in to see recorded progress.';
  if (journey.kind === 'maintenance') return 'Maintenance goal';
  if (journey.reached) return 'Goal reached';
  if (journey.progressAmount === 0) return 'No progress toward the target yet';
  return `${formatGoalValue(journey.progressAmount)} ${unit} toward your goal`;
}

function milestoneLabel(journey: WeightGoalJourney, unit: 'lb' | 'kg'): string | null {
  if (journey.kind !== 'progress' || journey.nextMilestone === null) return null;
  const milestone = formatGoalValue(journey.nextMilestone.weight);
  const distance = formatGoalValue(journey.nextMilestone.remaining);
  return journey.nextMilestone.isGoal
    ? `Goal · ${milestone} ${unit} · ${distance} ${unit} to go`
    : `${milestone} ${unit} milestone · ${distance} ${unit} to go`;
}

export function WeightInsightsSection({
  data,
  today,
  measurements,
  progress,
  onLogWeight,
  onViewAllHistory
}: WeightInsightsSectionProps) {
  const unit = weightUnit(data.displayUnit);
  const goals = weightGoalSettings(data.goals);
  const journey = selectWeightGoalJourney(goals, progress.latest, unit);
  const recent = [...measurements]
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
    .slice(0, 3);

  return (
    <div className="weight-insights">
      <section className="weight-latest-section" aria-labelledby="weight-latest-heading">
        <div className="weight-insights-latest">
          <div>
            <h2 id="weight-latest-heading" className="weight-insights-eyebrow">Latest weigh-in</h2>
            {progress.latest ? (
              <>
                <strong>{formatWeight(progress.latest.weightKg, unit)} <small>{unit}</small></strong>
                <time dateTime={progress.latest.date}>{formatDate(progress.latest.date)}</time>
                {(progress.latestAge ?? 0) > 0 && (
                  <span className="weight-insights-latest__notice">
                    The estimate is based on the latest weigh-in, not today’s weight.
                  </span>
                )}
              </>
            ) : (
              <p className="weight-empty" role="status">No valid weigh-in recorded yet.</p>
            )}
          </div>
          <button type="button" className="weight-insights-log-button" onClick={onLogWeight}>
            <span aria-hidden="true">+</span> Log weight
          </button>
        </div>
      </section>

      <Suspense fallback={
        <section className="weight-insights-chart" role="status">Loading interactive weight chart…</section>
      }>
        <WeightInsightsChart
          measurements={measurements}
          goals={goals}
          today={today}
          expectedWeightKg={progress.expectedWeightKg}
          unit={unit}
        />
      </Suspense>

      <section className="weight-goal-progress" aria-labelledby="weight-goal-progress-heading">
        <header className="weight-insights-section-heading">
          <div>
            <h2 id="weight-goal-progress-heading">Goal progress</h2>
            <p>Recorded progress and the planned path are shown separately.</p>
          </div>
        </header>
        {goals && journey ? (
          <>
            <div className="weight-goal-progress__facts">
              <div>
                <span>Starting</span>
                <strong>{formatWeight(goals.startWeightKg, unit)} {unit}</strong>
                <small>{formatDate(goals.startDate)}</small>
              </div>
              <div>
                <span>Latest recorded</span>
                <strong>{progress.latest
                  ? `${formatWeight(progress.latest.weightKg, unit)} ${unit}`
                  : 'Not recorded'}</strong>
                <small>{progress.latest ? formatDate(progress.latest.date) : 'Awaiting first weigh-in'}</small>
              </div>
              <div>
                <span>Target · {formatDate(goals.goalDate)}</span>
                <strong>{formatWeight(goals.targetWeightKg, unit)} {unit}</strong>
                <small>Planned goal weight</small>
              </div>
            </div>
            {journey.kind === 'progress' ? (
              <>
                <div className="weight-goal-progress__track"
                  role="progressbar"
                  aria-label="Recorded progress toward goal"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(journey.progressPercent)}
                  aria-valuetext={`${Math.round(journey.progressPercent)}% toward goal`}>
                  <span style={{ width: `${journey.progressPercent}%` }} />
                </div>
                <div className="weight-goal-progress__labels">
                  <span>{goalProgressLabel(journey, unit)}</span>
                  <span>{formatWeight(journey.remaining, unit)} {unit} to go</span>
                </div>
                {milestoneLabel(journey, unit) && (
                  <p className="weight-goal-progress__milestone">
                    <span aria-hidden="true">⚑</span>
                    <span>Next milestone · {milestoneLabel(journey, unit)}</span>
                  </p>
                )}
              </>
            ) : (
              <p className="weight-goal-progress__status">{goalProgressLabel(journey, unit)}</p>
            )}
          </>
        ) : (
          <p className="weight-empty">Set a complete goal to see progress toward a target.</p>
        )}
        <details className="weight-calculation-info">
          <summary>Goal path and expected-today estimate</summary>
          <p>
            {goals ? (
              <>
                The planned path runs from {formatWeight(goals.startWeightKg, unit)} {unit} on {formatDate(goals.startDate)}
                {' '}to {formatWeight(goals.targetWeightKg, unit)} {unit} on {formatDate(goals.goalDate)}.
                It is a plan, not a prediction. {progress.expectedWeightKg === null
                  ? 'An expected-today estimate is unavailable.'
                  : `The planned value for today (${formatDate(today)}) is ${formatWeight(progress.expectedWeightKg, unit)} ${unit}.`}
                {' '}Goal-path progress remains based on the existing calculation: {progress.score === null
                  ? progress.status
                  : `${progress.score} / 100 · ${progress.goalStatus ?? progress.status}`}.
              </>
            ) : (
              <>
                A complete goal needs a starting weight and date and a target weight and date.
                Once configured, the planned path is a plan, not a prediction.
                {' '}No expected-today estimate is available without a complete goal.
              </>
            )}
            {' '}The score is unavailable without a complete goal and a valid measurement, and is reduced by five points per day behind, down to zero.
          </p>
        </details>
        <dl className="weight-insights-metrics">
          <div>
            <dt>Expected today</dt>
            <dd>{progress.expectedWeightKg === null
              ? '—'
              : `${formatWeight(progress.expectedWeightKg, unit)} ${unit}`}</dd>
            <small>{progress.latest ? 'Goal-path estimate' : progress.status}</small>
          </div>
          <div>
            <dt>Goal-path progress</dt>
            <dd>{progress.score === null ? '—' : `${progress.score} / 100`}</dd>
            <small>{progress.goalStatus ?? progress.status}</small>
          </div>
          <div>
            <dt>Goal weight</dt>
            <dd>{goals ? `${formatWeight(goals.targetWeightKg, unit)} ${unit}` : '—'}</dd>
            <small>{goals ? `By ${formatDate(goals.goalDate)}` : 'Set a complete goal'}</small>
          </div>
        </dl>
      </section>

      <section className="weight-insights-history" aria-labelledby="weight-recent-heading">
        <header className="weight-insights-section-heading">
          <div>
            <h2 id="weight-recent-heading">Recent weigh-ins</h2>
            <p>Your recorded measurements.</p>
          </div>
          <button type="button" className="weight-insights-text-button" onClick={onViewAllHistory}>
            View all history
          </button>
        </header>
        {recent.length > 0 ? (
          <ol>
            {recent.map(measurement => (
              <li key={measurement.id}>
                <time dateTime={measurement.date}>{formatDate(measurement.date)}</time>
                <strong>{formatWeight(measurement.weightKg, unit)} {unit}</strong>
              </li>
            ))}
          </ol>
        ) : (
          <p className="weight-empty">No recorded weigh-ins to show yet.</p>
        )}
      </section>
    </div>
  );
}
