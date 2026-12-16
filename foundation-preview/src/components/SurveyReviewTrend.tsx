import { useLayoutEffect, useRef, useState } from 'react';
import { formatHealthPercentResult } from '../domain/score-display.ts';
import type { SurveyReviewScope, SurveyReviewTrendPoint } from '../domain/survey-review.ts';
import { HelpPopover } from './HelpPopover.tsx';

function comparisonPeriod(scope: SurveyReviewScope, partial: boolean, isLatest: boolean): string {
  const relativePeriod = isLatest ? 'last' : 'previous';
  if (partial) {
    if (scope === 'day') return isLatest ? 'the same time yesterday' : 'the same time on the previous day';
    return `the same elapsed portion of ${relativePeriod} ${scope}`;
  }
  if (scope === 'day') return isLatest ? 'yesterday' : 'the previous day';
  return `${relativePeriod} ${scope}`;
}

function percentageDescription(result: ReturnType<typeof formatHealthPercentResult>): string {
  return result.operator === '≈'
    ? `approximately ${result.value}%`
    : `${result.value}%`;
}

function accessibleTrendValue(point: SurveyReviewTrendPoint): string {
  const result = point.historyWarningCount > 0 || point.followThroughPercent === null
    ? null
    : formatHealthPercentResult(point.followThroughPercent);
  if (result) return percentageDescription(result);
  if (point.eligibleCount === 0) return 'no results yet';
  return 'result unavailable';
}

function visibleTrendValue(point: SurveyReviewTrendPoint): string {
  if (point.historyWarningCount === 0 && point.followThroughPercent !== null) {
    return `${formatHealthPercentResult(point.followThroughPercent).value}%`;
  }
  if (point.historyWarningCount > 0) return '—';
  if (point.eligibleCount === 0) return 'No results yet';
  return '—';
}

function trendAvailability(points: readonly SurveyReviewTrendPoint[]): string {
  const hasUsableValues = points.some(point =>
    point.historyWarningCount === 0 && point.followThroughPercent !== null
  );
  if (hasUsableValues) {
    return points.some(point => point.historyWarningCount > 0)
      ? 'Some values unavailable'
      : 'Values available';
  }
  if (points.some(point => point.historyWarningCount > 0)) return 'Values unavailable';
  if (points.length === 0 || points.every(point => point.eligibleCount === 0)) return 'No results yet';
  return 'Trend unavailable';
}

export function SurveyReviewTrend({
  points,
  scope
}: {
  points: readonly SurveyReviewTrendPoint[];
  scope: SurveyReviewScope;
}) {
  const chartRef = useRef<HTMLDivElement>(null);
  const [inspectedFirstDate, setInspectedFirstDate] = useState<string | null>(null);
  const [canScrollEarlier, setCanScrollEarlier] = useState(false);
  const [canScrollLater, setCanScrollLater] = useState(false);
  const [expandedChoice, setExpandedChoice] = useState<boolean | null>(null);
  const periodName = scope === 'day' ? 'days' : scope === 'week' ? 'weeks' : 'months';
  const firstPointDate = points[0]?.firstDate ?? null;
  const latestPointDate = points.at(-1)?.firstDate ?? null;
  const selected = points.find(point => point.firstDate === inspectedFirstDate) ?? points.at(-1) ?? null;
  const selectedIndex = selected ? points.indexOf(selected) : -1;
  const previous = selectedIndex > 0 ? points[selectedIndex - 1] : null;
  const delta = selected?.historyWarningCount === 0
    && previous?.historyWarningCount === 0
    && selected?.followThroughPercent !== null
    && selected?.followThroughPercent !== undefined
    && previous?.followThroughPercent !== null
    && previous?.followThroughPercent !== undefined
      ? selected.followThroughPercent - previous.followThroughPercent
      : null;
  const comparisonFrom = selected
    ? comparisonPeriod(scope, selected.partial, selectedIndex === points.length - 1)
    : '';
  const hasUsableValues = points.some(point =>
    point.historyWarningCount === 0 && point.followThroughPercent !== null
  );
  const noValuesMessage = points.some(point => point.historyWarningCount > 0)
    ? 'Trend values unavailable'
    : points.every(point => point.eligibleCount === 0)
      ? 'No results yet'
      : 'Trend values unavailable';
  const showNoValuesMessage = selected === null || noValuesMessage !== visibleTrendValue(selected);
  const expanded = expandedChoice ?? hasUsableValues;

  function updateScrollControls() {
    const chart = chartRef.current;
    if (!chart) return;
    const maxScroll = Math.max(0, chart.scrollWidth - chart.clientWidth);
    setCanScrollEarlier(chart.scrollLeft > 1);
    setCanScrollLater(chart.scrollLeft < maxScroll - 1);
  }

  useLayoutEffect(() => {
    setInspectedFirstDate(null);
    const chart = chartRef.current;
    if (!chart) return;
    chart.scrollLeft = Math.max(0, chart.scrollWidth - chart.clientWidth);
    updateScrollControls();
  }, [scope, firstPointDate, latestPointDate, points.length]);

  useLayoutEffect(() => {
    if (expanded) updateScrollControls();
  }, [expanded]);

  function scrollChart(direction: -1 | 1) {
    const chart = chartRef.current;
    if (!chart) return;
    const reducedMotion = typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    chart.scrollBy({
      left: direction * Math.max(1, chart.clientWidth * 0.75),
      behavior: reducedMotion ? 'auto' : 'smooth'
    });
  }

  return (
    <section
      className="weekly-review__section weekly-review__trend"
      aria-labelledby="weekly-review-trend-title"
    >
      <header className="weekly-review__disclosure-header">
        <div className="weekly-review__trend-title">
          <h2 id="weekly-review-trend-title">Trends</h2>
          <HelpPopover
            inline
            label="About Trends"
            contentClassName="weekly-review__help-popover"
          >
            <div className="weekly-review__help-copy">
              <strong>Your progress over time</strong>
              <p>Each bar shows your follow-through for that day, week, or month.</p>
              <p className="weekly-review__help-dash">— Not enough information yet.</p>
            </div>
          </HelpPopover>
        </div>
        <div className="weekly-review__disclosure-actions">
          <p className="weekly-review__disclosure-availability">{trendAvailability(points)}</p>
          <button
            type="button"
            className="weekly-review__disclosure-toggle"
            aria-label={`${expanded ? 'Collapse' : 'Expand'} Trends`}
            aria-expanded={expanded}
            aria-controls="weekly-review-trend-content"
            onClick={() => setExpandedChoice(value => !(value ?? hasUsableValues))}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="m5 6 3 3 3-3" />
            </svg>
          </button>
        </div>
      </header>
      <div id="weekly-review-trend-content" hidden={!expanded}>
        {selected && delta !== null && previous && (
          <p className="weekly-review__trend-comparison" aria-live="polite">
            <strong>
              {delta > 0
                ? `↑ ${Math.round(delta)} points from ${comparisonFrom}`
                : delta < 0
                  ? `↓ ${Math.abs(Math.round(delta))} points from ${comparisonFrom}`
                  : `No change from ${comparisonFrom}`}
            </strong>
          </p>
        )}
        {points.length > 0 ? (
          hasUsableValues ? (
          <>
            <div
              className="weekly-review__chart-scroll"
              id="weekly-review-trend-chart"
              ref={chartRef}
              role="region"
              aria-label={`Follow-through by recent ${periodName}; horizontally scrollable`}
              tabIndex={0}
              onScroll={updateScrollControls}
            >
              <div
                className="weekly-review__chart-canvas"
                style={{ width: `max(100%, ${points.length * 60}px)` }}
              >
                <ol className="weekly-review__chart-columns">
                  {points.map(point => {
                    const result = point.followThroughPercent === null
                      ? null
                      : formatHealthPercentResult(point.followThroughPercent);
                    const partialDescription = point.partial
                      ? ', partial period; comparisons use the same elapsed portion'
                      : '';
                    return (
                      <li
                        className="weekly-review__chart-column"
                        key={point.firstDate}
                        data-trend-partial={point.partial}
                      >
                        <button
                          type="button"
                          className={`weekly-review__chart-select${selected?.firstDate === point.firstDate ? ' is-selected' : ''}`}
                          aria-pressed={selected?.firstDate === point.firstDate}
                          aria-label={`${point.label}: ${accessibleTrendValue(point)}${partialDescription}`}
                          onClick={() => setInspectedFirstDate(point.firstDate)}
                        >
                          <span className="weekly-review__chart-plot" aria-hidden="true">
                            <span
                              className="weekly-review__chart-bar"
                              style={{
                                height: `${Math.max(0, Math.min(100,
                                  point.historyWarningCount === 0 ? point.followThroughPercent ?? 0 : 0
                                ))}%`
                              }}
                              data-value-available={point.historyWarningCount === 0
                                && point.followThroughPercent !== null}
                            />
                          </span>
                          <strong>{result ? `${result.value}%` : '—'}</strong>
                          <span className="weekly-review__chart-label">{point.axisLabel}</span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </div>
            </div>
            <div className="weekly-review__chart-footer">
              {canScrollEarlier
                ? <p className="weekly-review__chart-hint">Swipe for earlier {periodName}</p>
                : <span className="weekly-review__chart-hint-placeholder" aria-hidden="true" />}
              <div className="weekly-review__chart-controls">
                <button
                  type="button"
                  className="weekly-review__chart-control"
                  aria-label="Show previous chart periods"
                  aria-controls="weekly-review-trend-chart"
                  disabled={!canScrollEarlier}
                  onClick={() => scrollChart(-1)}
                >
                  <span aria-hidden="true">‹</span>
                </button>
                <button
                  type="button"
                  className="weekly-review__chart-control"
                  aria-label="Show next chart periods"
                  aria-controls="weekly-review-trend-chart"
                  disabled={!canScrollLater}
                  onClick={() => scrollChart(1)}
                >
                  <span aria-hidden="true">›</span>
                </button>
              </div>
            </div>
          </>
          ) : (
            <>
              {showNoValuesMessage && (
                <p className="weekly-review__trend-unavailable" role="status">{noValuesMessage}</p>
              )}
              <ol className="visually-hidden" aria-label={`Values for recent ${periodName}`}>
                {points.map(point => (
                  <li key={point.firstDate}>
                    {point.label}: {accessibleTrendValue(point)}
                    {point.partial ? ', partial period; comparisons use the same elapsed portion' : ''}
                  </li>
                ))}
              </ol>
            </>
          )
        ) : (
          <p className="weekly-review__trend-unavailable" role="status">No results yet</p>
        )}
        {selected && (
          <p
            className="weekly-review__trend-inspection"
            aria-live="polite"
            aria-label={`${selected.label}: ${accessibleTrendValue(selected)}${selected.partial
              ? ', partial period; comparisons use the same elapsed portion'
              : ''}`}
          >
            {selected.label.replace(/\s+so far$/i, '')} · {visibleTrendValue(selected)}
          </p>
        )}
      </div>
    </section>
  );
}
