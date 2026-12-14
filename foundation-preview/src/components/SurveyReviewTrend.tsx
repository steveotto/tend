import { useState } from 'react';
import { formatHealthPercentResult } from '../domain/score-display.ts';
import type { SurveyReviewScope, SurveyReviewTrendPoint } from '../domain/survey-review.ts';
import { HelpPopover } from './HelpPopover.tsx';

export function SurveyReviewTrend({
  points,
  scope
}: {
  points: readonly SurveyReviewTrendPoint[];
  scope: SurveyReviewScope;
}) {
  const [inspectedFirstDate, setInspectedFirstDate] = useState<string | null>(null);
  const periodName = scope === 'day' ? 'days' : scope === 'week' ? 'weeks' : 'months';
  const hasTrendValue = points.some(point => point.followThroughPercent !== null);
  const hasHistoryGaps = points.some(point => point.historyWarningCount > 0);
  const hasEligibleOutcomes = points.some(point => point.eligibleCount > 0);
  const selected = points.find(point => point.firstDate === inspectedFirstDate) ?? points.at(-1) ?? null;
  const selectedIndex = selected ? points.indexOf(selected) : -1;
  const previous = selectedIndex > 0 ? points[selectedIndex - 1] : null;
  const delta = selected?.followThroughPercent !== null
    && selected?.followThroughPercent !== undefined
    && previous?.followThroughPercent !== null
    && previous?.followThroughPercent !== undefined
      ? selected.followThroughPercent - previous.followThroughPercent
      : null;
  const deltaLabel = delta === null
    ? 'Comparison unavailable'
    : `${delta > 0 ? '↑ ' : delta < 0 ? '↓ ' : ''}${Math.abs(Math.round(delta))} pts`;
  const selectedResult = selected?.followThroughPercent === null || selected?.followThroughPercent === undefined
    ? null
    : formatHealthPercentResult(selected.followThroughPercent);

  return (
    <section
      className="weekly-review__section weekly-review__trend"
      aria-labelledby="weekly-review-trend-title"
    >
      <header className="weekly-review__section-heading">
        <div className="weekly-review__trend-title">
          <h2 id="weekly-review-trend-title">Trends</h2>
          <HelpPopover label="About Follow-through trends">
            Trends show Follow-through: Tended occurrences as a share of completed or missed opportunities. Open occurrences are excluded. Partial periods compare the same elapsed portion; a dash means history is incomplete or there are no eligible outcomes.
          </HelpPopover>
        </div>
        <p>Recent {periodName}</p>
      </header>
      {hasTrendValue
        ? (
          <>
            <p className="weekly-review__trend-comparison" aria-live="polite">
              <strong>{deltaLabel}</strong>
              <span>
                {selected && previous
                  ? ` ${selected.partial ? 'so far vs the same elapsed portion of' : 'vs'} ${previous.label}`
                  : ' Not enough comparable history'}
              </span>
            </p>
            {selected && (
              <p className="weekly-review__trend-inspection" aria-live="polite">
                {selected.label}: {selectedResult
                  ? `${selectedResult.operator}${selectedResult.value}%`
                  : selected.historyWarningCount > 0
                    ? 'history incomplete'
                    : 'no eligible outcomes'}
              </p>
            )}
            <div className="weekly-review__chart" role="group" aria-label={`Follow-through by recent ${periodName}`}>
              <div className="weekly-review__chart-grid" aria-hidden="true">
                {[100, 75, 50, 25, 0].map(value => (
                  <span key={value} className="weekly-review__chart-gridline">
                    <small>{value}%</small>
                  </span>
                ))}
              </div>
              <ol className="weekly-review__chart-columns">
              {points.map(point => {
                const result = point.followThroughPercent === null
                  ? null
                  : formatHealthPercentResult(point.followThroughPercent);
                const accessibleValue = result
                  ? `${result.operator}${result.value}%`
                  : point.historyWarningCount > 0
                    ? `not shown; ${point.historyWarningCount} history warning${point.historyWarningCount === 1 ? '' : 's'}`
                    : 'no eligible occurrences';
                return (
                  <li className="weekly-review__chart-column" key={point.firstDate} data-trend-partial={point.partial}>
                    <button
                      type="button"
                      className={`weekly-review__chart-select${selected?.firstDate === point.firstDate ? ' is-selected' : ''}`}
                      aria-pressed={selected?.firstDate === point.firstDate}
                      aria-label={`${point.label}: ${accessibleValue}${point.partial ? ', partial period' : ''}`}
                      onClick={() => setInspectedFirstDate(point.firstDate)}
                    >
                      <span className="weekly-review__chart-plot" aria-hidden="true">
                        <span
                          className="weekly-review__chart-bar"
                          style={{ height: `${Math.max(0, Math.min(100, point.followThroughPercent ?? 0))}%` }}
                          data-value-available={point.followThroughPercent !== null}
                        />
                      </span>
                      <strong>{result ? `${result.operator}${result.value}%` : '—'}</strong>
                      <span className="weekly-review__chart-label">{point.axisLabel}</span>
                    </button>
                  </li>
                );
              })}
              </ol>
            </div>
            <details className="weekly-review__trend-data">
              <summary>View trend data</summary>
              <ul>
                {points.map(point => (
                  <li key={point.firstDate}>
                    {point.label}: {point.followThroughPercent === null
                      ? point.historyWarningCount > 0 ? 'history incomplete' : 'no eligible outcomes'
                      : `${formatHealthPercentResult(point.followThroughPercent).value}%`}
                  </li>
                ))}
              </ul>
            </details>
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
