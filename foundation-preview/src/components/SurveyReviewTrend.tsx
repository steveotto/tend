import { formatHealthPercentResult } from '../domain/score-display.ts';
import type { SurveyReviewScope, SurveyReviewTrendPoint } from '../domain/survey-review.ts';

export function SurveyReviewTrend({
  points,
  scope
}: {
  points: readonly SurveyReviewTrendPoint[];
  scope: SurveyReviewScope;
}) {
  const periodName = scope === 'week' ? 'weeks' : 'months';
  const hasTrendValue = points.some(point => point.followThroughPercent !== null);
  const hasHistoryGaps = points.some(point => point.historyWarningCount > 0);
  const hasEligibleOutcomes = points.some(point => point.eligibleCount > 0);

  return (
    <section
      className="weekly-review__section weekly-review__trend"
      aria-labelledby="weekly-review-trend-title"
    >
      <header className="weekly-review__section-heading">
        <h2 id="weekly-review-trend-title">Eligible follow-through trend</h2>
        <p>Recent {periodName}</p>
      </header>
      {hasTrendValue
        ? (
          <>
            <p className="weekly-review__trend-note">
              Partial periods are labeled; dashes indicate no eligible outcomes or incomplete history.
            </p>
            <ol className="weekly-review__trend-list">
              {points.map(point => {
                const result = point.followThroughPercent === null
                  ? null
                  : formatHealthPercentResult(point.followThroughPercent);
                const accessibleValue = result
                  ? `${result.operator}${result.value}% from ${point.tendedCount} of ${point.eligibleCount} eligible occurrences`
                  : point.historyWarningCount > 0
                    ? `not shown; ${point.historyWarningCount} history warning${point.historyWarningCount === 1 ? '' : 's'}`
                    : 'no eligible occurrences';
                const width = point.followThroughPercent === null
                  ? 0
                  : Math.max(0, Math.min(100, point.followThroughPercent));

                return (
                  <li
                    className="weekly-review__trend-point"
                    key={point.firstDate}
                    aria-label={`${point.label}: ${accessibleValue}`}
                    data-trend-partial={point.partial}
                  >
                    <span className="weekly-review__trend-label">{point.label}</span>
                    <span className="weekly-review__trend-track" aria-hidden="true">
                      <span style={{ width: `${width}%` }} />
                    </span>
                    <strong className="weekly-review__trend-value">
                      {result ? `${result.operator}${result.value}%` : '—'}
                    </strong>
                  </li>
                );
              })}
            </ol>
          </>
        )
        : (
          <p className="weekly-review__trend-empty" role="status">
            {hasHistoryGaps
              ? 'No complete trend values are available while Rhythm history is incomplete.'
              : hasEligibleOutcomes
                ? 'Trend values are unavailable for these periods.'
                : 'A trend will appear when recent periods include eligible outcomes.'}
          </p>
        )}
    </section>
  );
}
