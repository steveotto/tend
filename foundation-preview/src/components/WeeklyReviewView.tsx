import { useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import { addCalendarDays } from '../domain/rhythm-scoring.ts';
import type {
  SurveyReviewOccurrenceSelection,
  WeeklyReviewOccurrence
} from '../domain/weekly-review.ts';
import { formatHealthPercentResult } from '../domain/score-display.ts';
import type {
  SurveyPeriodRhythm,
  SurveyReviewScope,
  SurveyReviewTrendPoint
} from '../domain/survey-review.ts';
import { shiftSurveyMonth } from '../domain/survey-review.ts';
import { CategoryHealthBadge } from './Cards.tsx';
import { areas, foundationCatalogue } from '../domain/preview-data.ts';
import { AreaIcon } from './AreaIcon.tsx';
import { SegmentedTabs } from './SegmentedTabs.tsx';
import { SurveyRhythmPeriodSheet } from './SurveyRhythmPeriodSheet.tsx';
import { HelpPopover } from './HelpPopover.tsx';
import { useScoreTone } from './ScoreColorSettings.tsx';
import { SurveyReviewTrend } from './SurveyReviewTrend.tsx';

type ReviewFoundationScore = {
  foundationId: string;
  score: number | null;
  delta: number | null;
};

type ReviewCategoryScore = {
  categoryId: (typeof areas)[number]['id'];
  score: number | null;
  delta: number | null;
  foundations: readonly ReviewFoundationScore[];
};

const periodTabs = [
  { id: 'week', label: 'Week', tabId: 'review-period-week', panelId: 'weekly-review-period-results' },
  { id: 'month', label: 'Month', tabId: 'review-period-month', panelId: 'weekly-review-period-results' },
  { id: 'three-month', label: '3 months', tabId: 'review-period-three-month', panelId: 'weekly-review-period-results' }
] as const;

function dateParts(value: string) {
  const [year, month, day] = value.split('-').map(Number);
  return { year: year!, month: month!, day: day! };
}

function monthDay(value: string, includeWeekday = false): string {
  const { year, month, day } = dateParts(value);
  return new Intl.DateTimeFormat(undefined, {
    ...(includeWeekday ? { weekday: 'short' as const } : {}),
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC'
  }).format(new Date(Date.UTC(year, month - 1, day, 12)));
}

function periodRangeLabel(startDate: string, endDate: string): string {
  const start = dateParts(startDate);
  const end = dateParts(endDate);
  const startMonth = new Intl.DateTimeFormat(undefined, { month: 'short', timeZone: 'UTC' })
    .format(new Date(Date.UTC(start.year, start.month - 1, 1)));
  const endMonth = new Intl.DateTimeFormat(undefined, { month: 'short', timeZone: 'UTC' })
    .format(new Date(Date.UTC(end.year, end.month - 1, 1)));
  if (start.year === end.year && start.month === end.month) {
    return `${startMonth} ${start.day}–${end.day}, ${end.year}`;
  }
  if (start.year === end.year) {
    return `${startMonth} ${start.day} – ${endMonth} ${end.day}, ${end.year}`;
  }
  return `${startMonth} ${start.day}, ${start.year} – ${endMonth} ${end.day}, ${end.year}`;
}

function relativeWeekLabel(
  weekStartDate: string,
  currentWeekStartDate: string,
  currentDate: string,
  weekEndDate: string
): string {
  const difference = Math.round(
    (Date.parse(`${currentWeekStartDate}T00:00:00Z`) - Date.parse(`${weekStartDate}T00:00:00Z`))
      / (7 * 24 * 60 * 60 * 1000)
  );
  if (difference <= 0) {
    return currentDate >= weekStartDate && currentDate < weekEndDate
      ? 'This week so far'
      : 'This week';
  }
  if (difference === 1) return 'Last week';
  return `${difference} weeks ago`;
}

function relativeMonthLabel(monthAnchorDate: string, currentDate: string): string {
  const selected = dateParts(monthAnchorDate);
  const current = dateParts(currentDate);
  const difference = (current.year - selected.year) * 12 + current.month - selected.month;
  if (difference <= 0) {
    const lastDay = new Date(Date.UTC(selected.year, selected.month, 0)).getUTCDate();
    return current.year === selected.year && current.month === selected.month && current.day < lastDay
      ? 'This month so far'
      : 'This month';
  }
  if (difference === 1) return 'Last month';
  return `${difference} months ago`;
}

function signedPoints(value: number): string {
  const rounded = Math.round(value);
  return `${rounded > 0 ? '+' : rounded < 0 ? '−' : ''}${Math.abs(rounded)}`;
}

function accessibleDelta(delta: number | null, label: string, comparisonLabel: string): string {
  if (delta === null) return `${label}: comparison unavailable for ${comparisonLabel}`;
  if (delta > 0) return `${label}: up ${Math.round(delta)} points compared with ${comparisonLabel}`;
  if (delta < 0) return `${label}: down ${Math.abs(Math.round(delta))} points compared with ${comparisonLabel}`;
  return `${label}: no change compared with ${comparisonLabel}`;
}

function ScoreDelta({ delta, label }: { delta: number | null; label: string }) {
  if (delta === null) {
    return (
      <span
        className="weekly-review__delta-placeholder"
        aria-label={`${label}: no comparable change`}
        title="No comparable change"
      >
        —
      </span>
    );
  }
  return (
    <span
      className={`weekly-review__category-delta${delta > 0 ? ' is-up' : delta < 0 ? ' is-down' : ''}`}
      aria-label={`${label}: ${delta > 0 ? 'up' : delta < 0 ? 'down' : 'no change'} ${Math.abs(Math.round(delta))} points`}
    >
      {delta > 0 && <span aria-hidden="true">↑ </span>}
      {delta < 0 && <span aria-hidden="true">↓ </span>}
      {signedPoints(delta)}
    </span>
  );
}

function CategoryScoreGrid({
  scores,
  categoryIds,
  comparisonLabel,
  periodLabel
}: {
  scores: readonly ReviewCategoryScore[];
  categoryIds: readonly (typeof areas)[number]['id'][];
  comparisonLabel: string;
  periodLabel: string;
}) {
  const scoreTone = useScoreTone();
  const [expandedCategories, setExpandedCategories] = useState<ReadonlySet<string>>(() => new Set());
  const comparable = scores.filter(item =>
    categoryIds.includes(item.categoryId) && item.delta !== null
  );
  const rise = comparable.filter(item => item.delta! > 0).sort((a, b) => b.delta! - a.delta!)[0];
  const dip = comparable.filter(item => item.delta! < 0).sort((a, b) => a.delta! - b.delta!)[0];
  const categories = areas.filter(area => categoryIds.includes(area.id));

  function toggleCategory(categoryId: string) {
    setExpandedCategories(current => {
      const next = new Set(current);
      if (next.has(categoryId)) next.delete(categoryId);
      else next.add(categoryId);
      return next;
    });
  }

  return (
    <section className="weekly-review__section weekly-review__category-overview" aria-labelledby="weekly-review-category-title">
      <header className="weekly-review__section-heading">
        <h2 id="weekly-review-category-title">Category balance</h2>
        <p>
          Compared with {comparisonLabel}. A dash means no score or comparable change is available.
        </p>
      </header>
      <div className="weekly-review__category-grid">
        {categories.map(category => {
          const item = scores.find(score => score.categoryId === category.id);
          if (!item) return null;
          const scoreLabel = item.score === null ? 'Unscored' : `${Math.round(item.score)} points`;
          const expanded = expandedCategories.has(category.id);
          const foundations = item.foundations
            .map(score => ({
              foundation: foundationCatalogue.find(foundation => foundation.id === score.foundationId),
              score
            }))
            .filter((result): result is {
              foundation: (typeof foundationCatalogue)[number];
              score: ReviewFoundationScore;
            } => result.foundation !== undefined);
          const panelId = `weekly-review-foundations-${category.id}`;
          return (
            <article className="weekly-review__category-card" key={item.categoryId}>
              <button
                type="button"
                className="weekly-review__category-toggle"
                aria-expanded={expanded}
                aria-controls={panelId}
                aria-label={`${category.label}, ${scoreLabel}, ${accessibleDelta(item.delta, category.label, comparisonLabel)}. ${expanded ? 'Hide' : 'Show'} Foundation results`}
                onClick={() => toggleCategory(category.id)}
              >
                <span className="weekly-review__category-name">
                  <AreaIcon id={category.id} />
                  <strong>{category.label}</strong>
                </span>
                <CategoryHealthBadge
                  score={item.score}
                  displayScore={item.score}
                  appearance="rounded"
                  className="weekly-review__category-score"
                  accessibleLabel={`${category.label}: ${scoreLabel}`}
                />
                <ScoreDelta delta={item.delta} label={`${category.label} change`} />
                <span className={`weekly-review__expand-icon${expanded ? ' is-expanded' : ''}`} aria-hidden="true">
                  <svg viewBox="0 0 16 16" focusable="false">
                    <path d="m5 6 3 3 3-3" />
                  </svg>
                </span>
              </button>
              <div className="weekly-review__foundation-results" id={panelId} hidden={!expanded}>
                {foundations.length === 0
                  ? <p>No Foundations are currently available in this Category.</p>
                  : foundations.map(({ foundation, score }) => {
                    const result = score.score;
                    const delta = score.delta;
                    const resultLabel = result === null ? 'Unscored' : `${Math.round(result)} points`;
                    return (
                      <div className="weekly-review__foundation-row" key={foundation.id}>
                        <span className="weekly-review__foundation-name">
                          <span>{foundation.name}</span>
                        </span>
                        <span
                          className={`weekly-review__foundation-score ${scoreTone(result)}${result !== null && Number.isFinite(result) ? ' score-number-badge' : ''}`}
                          role={result === null ? 'img' : undefined}
                          aria-label={result === null ? `${foundation.name}: Unavailable` : `${foundation.name}: ${resultLabel}`}
                        >
                          {result === null ? '—' : Math.round(result)}
                        </span>
                        <ScoreDelta delta={delta} label={`${foundation.name} change`} />
                      </div>
                    );
                  })}
              </div>
            </article>
          );
        })}
      </div>
      {(rise || dip) && (
        <aside className="weekly-review__insight" aria-label={`${periodLabel} Category highlights`}>
          {rise && (
            <span><strong>Largest rise</strong> {areas.find(area => area.id === rise.categoryId)?.label} {signedPoints(rise.delta!)}</span>
          )}
          {dip && (
            <span><strong>Largest dip</strong> {areas.find(area => area.id === dip.categoryId)?.label} {signedPoints(dip.delta!)}</span>
          )}
        </aside>
      )}
    </section>
  );
}

function RhythmMetricIcon({ kind }: { kind: 'tended' | 'missed' }) {
  return (
    <svg className={`weekly-review__rhythm-metric-icon is-${kind}`} viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      {kind === 'tended' && (
        <>
          <circle cx="10" cy="10" r="7.5" />
          <path d="m6.5 10 2.2 2.2 4.8-5" />
        </>
      )}
      {kind === 'missed' && (
        <>
          <circle cx="10" cy="10" r="7.5" />
          <path d="m7 7 6 6M13 7l-6 6" />
        </>
      )}
    </svg>
  );
}

function RhythmMetricPair({
  kind,
  label,
  value
}: {
  kind: 'tended' | 'missed';
  label: string;
  value: number;
}) {
  return (
    <span className="weekly-review__rhythm-metric" title={label} aria-label={`${label}: ${value}`}>
      <RhythmMetricIcon kind={kind} />
      <span>{label}</span>
      <strong>{value}</strong>
    </span>
  );
}

function PeriodRhythmRow({
  item,
  onOpen
}: {
  item: SurveyPeriodRhythm;
  onOpen: (item: SurveyPeriodRhythm, event: MouseEvent<HTMLButtonElement>) => void;
}) {
  return (
    <li className="weekly-review__period-list-item">
      <button
        type="button"
        className="weekly-review__period-row"
        aria-label={`View ${item.rhythm.title} period details`}
        onClick={event => onOpen(item, event)}
      >
        <span className="weekly-review__period-identity">
          <strong>{item.rhythm.title}</strong>
          {item.unavailableReason
            ? <small>History unavailable</small>
            : (
              <span className="weekly-review__rhythm-metrics" aria-label="Rhythm occurrence counts">
                <RhythmMetricPair kind="tended" label="Tended" value={item.tendedCount} />
                <RhythmMetricPair kind="missed" label="Missed" value={item.missedCount} />
              </span>
            )}
        </span>
        <CategoryHealthBadge
          score={item.score}
          displayScore={item.score}
          appearance="rounded"
          className="weekly-review__period-score"
          accessibleLabel={item.score === null
            ? 'Rhythm Health unavailable for this period'
            : `Rhythm Health ${Math.round(item.score)} points`}
        />
        <span className="weekly-review__period-chevron" aria-hidden="true">›</span>
      </button>
    </li>
  );
}

function monthEndDate(value: string): string {
  const { year, month } = dateParts(value);
  const day = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${value.slice(0, 7)}-${String(day).padStart(2, '0')}`;
}

function fullDateLabel(value: string): string {
  const { year, month, day } = dateParts(value);
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC'
  }).format(new Date(Date.UTC(year, month - 1, day, 12)));
}

function PersonLine({ occurrence }: { occurrence: WeeklyReviewOccurrence }) {
  if (occurrence.personNames.length === 0 && occurrence.unresolvedPersonCount === 0) return null;
  const names = occurrence.personNames.join(', ');
  const unresolved = occurrence.unresolvedPersonCount > 0
    ? `${occurrence.unresolvedPersonCount} associated ${occurrence.unresolvedPersonCount === 1 ? 'Person is' : 'People are'} unavailable`
    : '';
  return (
    <span className="weekly-review__people">
      {names ? `With ${names}` : ''}
      {names && unresolved ? ' · ' : ''}
      {unresolved}
    </span>
  );
}

function OccurrenceRow({
  occurrence,
  onOpenDetails
}: {
  occurrence: WeeklyReviewOccurrence;
  onOpenDetails: (occurrence: WeeklyReviewOccurrence, event: MouseEvent<HTMLButtonElement>) => void;
}) {
  const key = `${occurrence.rhythmId}:${occurrence.date}`;
  return (
    <li className={`weekly-review__occurrence${occurrence.status === 'missed' ? ' weekly-review__occurrence--missed' : ''}`} data-weekly-review-key={key}>
      <button
        type="button"
        className="weekly-review__occurrence-details"
        data-weekly-review-details={key}
        aria-label={`${occurrence.rhythmTitle}, ${monthDay(occurrence.date, true)}${occurrence.timeLabel ? `, ${occurrence.timeLabel}` : ''}`}
        onClick={event => onOpenDetails(occurrence, event)}
      >
        <span className="weekly-review__occurrence-title">{occurrence.rhythmTitle}</span>
        <span className="weekly-review__occurrence-date">
          {monthDay(occurrence.date, true)}
          {occurrence.timeLabel && <span> · {occurrence.timeLabel}</span>}
        </span>
        {occurrence.completionDate && occurrence.completionDate !== occurrence.date && (
          <span className="weekly-review__completion-date">Tended {monthDay(occurrence.completionDate)}</span>
        )}
        <PersonLine occurrence={occurrence} />
      </button>
    </li>
  );
}

function OccurrenceSection({
  title,
  status,
  occurrences,
  historyIncomplete,
  periodLabel,
  onOpenDetails
}: {
  title: string;
  status: 'tended' | 'missed';
  occurrences: readonly WeeklyReviewOccurrence[];
  historyIncomplete: boolean;
  periodLabel: string;
  onOpenDetails: (occurrence: WeeklyReviewOccurrence, event: MouseEvent<HTMLButtonElement>) => void;
}) {
  return (
    <section
      className={`weekly-review__section weekly-review__section--${status}`}
      aria-label={`${title} occurrences`}
    >
      {occurrences.length === 0
        ? (
          <p className="weekly-review__empty">
            {historyIncomplete
              ? `No recorded ${title.toLowerCase()} occurrences are available for this period.`
              : `No ${title.toLowerCase()} occurrences in ${periodLabel.toLowerCase()}.`}
          </p>
        )
        : (
          <ul className="weekly-review__list">
            {occurrences.map(occurrence => (
              <OccurrenceRow
                key={`${occurrence.rhythmId}:${occurrence.date}`}
                occurrence={occurrence}
                onOpenDetails={onOpenDetails}
              />
            ))}
          </ul>
        )}
    </section>
  );
}

export function WeeklyReviewView({
  selection,
  currentWeekStartDate,
  currentDate,
  categoryScores,
  categoryIds,
  periodRhythms,
  trend,
  comparisonDate,
  periodLabel,
  scope,
  monthAnchorDate,
  onScopeChange,
  onWeekChange,
  onMonthChange,
  onOpenDetails,
  onOpenFullDetails,
  occurrenceTab = 'missed',
  onOccurrenceTabChange = () => undefined
}: {
  selection: SurveyReviewOccurrenceSelection;
  currentWeekStartDate: string;
  currentDate: string;
  categoryScores: readonly ReviewCategoryScore[];
  categoryIds: readonly (typeof areas)[number]['id'][];
  periodRhythms: readonly SurveyPeriodRhythm[];
  trend: readonly SurveyReviewTrendPoint[];
  comparisonDate: string;
  periodLabel: string;
  scope: SurveyReviewScope;
  monthAnchorDate: string;
  onScopeChange: (scope: SurveyReviewScope) => void;
  onWeekChange: (weekStartDate: string) => void;
  onMonthChange: (monthAnchorDate: string) => void;
  onOpenDetails: (occurrence: WeeklyReviewOccurrence, event: MouseEvent<HTMLButtonElement>) => void;
  onOpenFullDetails: (
    item: SurveyPeriodRhythm,
    event: MouseEvent<HTMLButtonElement>,
    returnFocusElement: HTMLButtonElement | null
  ) => void;
  occurrenceTab?: 'tended' | 'missed';
  onOccurrenceTabChange?: (tab: 'tended' | 'missed') => void;
}) {
  const [selectedPeriodRhythm, setSelectedPeriodRhythm] = useState<SurveyPeriodRhythm | null>(null);
  const periodOpener = useRef<HTMLButtonElement | null>(null);
  const historyIncomplete = selection.historyWarnings.length > 0;
  const followThrough = selection.followThroughPercent === null || historyIncomplete
    ? null
    : formatHealthPercentResult(selection.followThroughPercent);
  const rangeLabel = periodRangeLabel(selection.firstDate, selection.lastDate);
  const currentMonthStart = `${currentDate.slice(0, 7)}-01`;
  const currentQuarterMonth = `${String(Math.floor((Number(currentDate.slice(5, 7)) - 1) / 3) * 3 + 1).padStart(2, '0')}`;
  const currentQuarterStart = `${currentDate.slice(0, 4)}-${currentQuarterMonth}-01`;
  const isCurrentPeriod = scope === 'week'
    ? selection.firstDate >= currentWeekStartDate
    : scope === 'three-month'
      ? selection.firstDate >= currentQuarterStart
      : selection.firstDate >= currentMonthStart;
  const isPartialCurrentWeek = scope === 'week'
    && selection.firstDate === currentWeekStartDate
    && currentDate < selection.lastDate;
  const isPartialCurrentMonth = scope === 'month'
    && selection.firstDate.slice(0, 7) === currentDate.slice(0, 7)
    && selection.lastDate < monthEndDate(selection.firstDate);
  const relativeLabel = scope === 'week'
    ? relativeWeekLabel(selection.firstDate, currentWeekStartDate, currentDate, selection.lastDate)
    : scope === 'three-month'
      ? 'Last 3 months'
      : relativeMonthLabel(monthAnchorDate, currentDate);
  const eligibleCount = selection.tended.length + selection.missed.length;
  const comparisonLabel = isPartialCurrentWeek
    ? `the same weekday last week (${fullDateLabel(comparisonDate)})`
    : isPartialCurrentMonth
      ? `the same date last month, where available (${fullDateLabel(comparisonDate)})`
      : `the previous ${scope} end (${fullDateLabel(comparisonDate)})`;

  return (
    <main className="weekly-review" aria-labelledby="weekly-review-title">
      <h1 className="sr-only" id="weekly-review-title">Review</h1>
      <section className="weekly-review__period-controls" id="weekly-review-period" aria-label="Review period controls">
        <SegmentedTabs
          tabs={periodTabs}
          selectedTabId={scope}
          ariaLabel="Review period"
          onChange={onScopeChange}
          variant="compact"
        />
        <nav className="weekly-review__week-nav" aria-label={`Review ${scope}`}>
          <button
            type="button"
            className="weekly-review__week-button"
            aria-label={`Previous ${scope}`}
            onClick={() => scope === 'week'
              ? onWeekChange(addCalendarDays(selection.firstDate, -7))
              : onMonthChange(shiftSurveyMonth(selection.firstDate, scope === 'three-month' ? -3 : -1))}
          >
            <span aria-hidden="true">‹</span>
          </button>
          <p aria-live="polite" className="weekly-review__week-range">
            {rangeLabel}
            <span>{relativeLabel}</span>
          </p>
          <button
            type="button"
            className="weekly-review__week-button"
            aria-label={`Next ${scope}`}
            disabled={isCurrentPeriod}
            onClick={() => scope === 'week'
              ? onWeekChange(addCalendarDays(selection.firstDate, 7))
              : onMonthChange(shiftSurveyMonth(selection.firstDate, scope === 'three-month' ? 3 : 1))}
          >
            <span aria-hidden="true">›</span>
          </button>
        </nav>
      </section>

      <div
        className="weekly-review__period-results"
        id="weekly-review-period-results"
        role="tabpanel"
        aria-labelledby={
          scope === 'week'
            ? 'review-period-week'
            : scope === 'month'
              ? 'review-period-month'
              : 'review-period-three-month'
        }
      >
        <section className="weekly-review__section weekly-review__period-summary" aria-labelledby="weekly-review-summary-title">
          <header className="weekly-review__section-heading">
            <h2 id="weekly-review-summary-title">{relativeLabel}</h2>
            <p>{rangeLabel}</p>
          </header>
          <div
            className="weekly-review__summary-metrics"
            aria-label={historyIncomplete
              ? 'Tended, Missed, and eligible follow-through counts are incomplete because some Rhythm history is unavailable.'
              : `${eligibleCount} eligible outcomes`}
          >
            <div className="weekly-review__metric weekly-review__metric--tended">
              <span>Tended</span>
              <strong aria-label={historyIncomplete ? 'Count unavailable due to incomplete history' : undefined}>
                {historyIncomplete ? '—' : selection.tended.length}
              </strong>
            </div>
            <div className="weekly-review__metric weekly-review__metric--missed">
              <span>Missed</span>
              <strong aria-label={historyIncomplete ? 'Count unavailable due to incomplete history' : undefined}>
                {historyIncomplete ? '—' : selection.missed.length}
              </strong>
            </div>
            <div className="weekly-review__metric weekly-review__metric--follow-through">
              <span>
                Eligible follow-through
                <HelpPopover label="Explain eligible follow-through">
                  Tended occurrences divided by occurrences that completed or were missed in this period. Still-open and future occurrences are not in the denominator.
                </HelpPopover>
              </span>
              <strong aria-label={historyIncomplete ? 'Unavailable due to incomplete history' : undefined}>
                {followThrough ? `${followThrough.operator}${followThrough.value}%` : '—'}
              </strong>
              {!historyIncomplete && (
                <small>{followThrough
                  ? `${selection.tended.length} of ${eligibleCount} eligible`
                  : 'No eligible outcomes yet'}</small>
              )}
            </div>
          </div>
          {selection.open.length > 0 && (
            <p className="weekly-review__open-note">
              {selection.open.length} {selection.open.length === 1 ? 'occurrence is' : 'occurrences are'} still open; not counted as missed or eligible yet.
            </p>
          )}
          {historyIncomplete && (
            <aside className="weekly-review__history-warning" role="status" aria-label="History unavailable">
              <p>Some Rhythm history is unavailable. Counts and trend may be incomplete; unavailable occurrences are not counted as missed.</p>
              <details>
                <summary>View {selection.historyWarnings.length} affected {selection.historyWarnings.length === 1 ? 'Rhythm' : 'Rhythms'}</summary>
                <ul>
                  {selection.historyWarnings.map((warning, index) => (
                    <li key={`${warning.rhythmId}:${warning.reason}:${index}`}>
                      {warning.rhythmTitle}: {warning.reason}
                    </li>
                  ))}
                </ul>
              </details>
            </aside>
          )}
        </section>
        <SurveyReviewTrend points={trend} scope={scope} />
        <CategoryScoreGrid
          scores={categoryScores}
          categoryIds={categoryIds}
          comparisonLabel={comparisonLabel}
          periodLabel={periodLabel}
        />
        <section className="weekly-review__section weekly-review__period-rhythms" aria-labelledby="weekly-review-rhythms-title">
          <header className="weekly-review__section-heading">
            <h2 id="weekly-review-rhythms-title">Rhythm results</h2>
            <p>{periodLabel}</p>
          </header>
          <p className="weekly-review__score-context">
            Rhythm Health is the established score at the period end; the Tended and Missed counts are outcomes within this period.
          </p>
          {periodRhythms.length === 0
            ? <p className="weekly-review__empty">No saved Rhythms with occurrences in this period.</p>
            : (
              <ul className="weekly-review__period-list">
                {periodRhythms.map(item => (
                  <PeriodRhythmRow
                    key={item.rhythm.id}
                    item={item}
                    onOpen={(selected, event) => {
                      periodOpener.current = event.currentTarget;
                      setSelectedPeriodRhythm(selected);
                    }}
                  />
                ))}
              </ul>
            )}
        {selection.tended.length === 0
          && selection.missed.length === 0
          && selection.historyWarnings.length === 0 && (
            <p className="weekly-review__no-occurrences">No eligible Tended or Missed occurrences in {periodLabel.toLowerCase()}.</p>
          )}
        <div className="weekly-review__occurrence-tabs" role="region" aria-label="Rhythm occurrence list">
          <SegmentedTabs
            tabs={[
              { id: 'tended', label: `Tended · ${historyIncomplete ? '—' : selection.tended.length}`, tabId: 'weekly-review-occurrence-tended', panelId: 'weekly-review-occurrence-panel' },
              { id: 'missed', label: `Missed · ${historyIncomplete ? '—' : selection.missed.length}`, tabId: 'weekly-review-occurrence-missed', panelId: 'weekly-review-occurrence-panel' }
            ]}
            selectedTabId={occurrenceTab}
            ariaLabel="Occurrence status"
            onChange={onOccurrenceTabChange}
            variant="compact"
          />
          <div
            id="weekly-review-occurrence-panel"
            role="tabpanel"
            aria-labelledby={`weekly-review-occurrence-${occurrenceTab}`}
            className="weekly-review__occurrence-panel"
          >
            {occurrenceTab === 'tended' && (
              <OccurrenceSection title="Tended" status="tended" occurrences={selection.tended} historyIncomplete={historyIncomplete} periodLabel={periodLabel} onOpenDetails={onOpenDetails} />
            )}
            {occurrenceTab === 'missed' && (
              <OccurrenceSection title="Missed" status="missed" occurrences={selection.missed} historyIncomplete={historyIncomplete} periodLabel={periodLabel} onOpenDetails={onOpenDetails} />
            )}
          </div>
        </div>
        </section>
      </div>
      <SurveyRhythmPeriodSheet
        item={selectedPeriodRhythm}
        periodLabel={periodLabel}
        onClose={() => {
          setSelectedPeriodRhythm(null);
          requestAnimationFrame(() => periodOpener.current?.focus());
        }}
        onOpenFullDetails={event => {
          if (!selectedPeriodRhythm) return;
          const item = selectedPeriodRhythm;
          const returnFocusElement = periodOpener.current;
          setSelectedPeriodRhythm(null);
          onOpenFullDetails(item, event, returnFocusElement);
        }}
      />
    </main>
  );
}
