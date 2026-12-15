import { useState } from 'react';
import type { MouseEvent } from 'react';
import { addCalendarDays } from '../domain/rhythm-scoring.ts';
import type {
  SurveyReviewOccurrenceSelection,
  WeeklyReviewOccurrence
} from '../domain/weekly-review.ts';
import { formatHealthPercentResult } from '../domain/score-display.ts';
import type {
  SurveyReviewScope,
  SurveyPeriodRhythm,
  SurveyReviewTrendPoint
} from '../domain/survey-review.ts';
import { shiftSurveyMonth } from '../domain/survey-review.ts';
import { CategoryHealthBadge } from './Cards.tsx';
import { areas, foundationCatalogue } from '../domain/preview-data.ts';
import { AreaIcon } from './AreaIcon.tsx';
import { SegmentedTabs } from './SegmentedTabs.tsx';
import { HelpPopover } from './HelpPopover.tsx';
import { SurveyRhythmPeriodSheet } from './SurveyRhythmPeriodSheet.tsx';
import { useScoreTone } from './ScoreColorSettings.tsx';
import { SurveyReviewTrend } from './SurveyReviewTrend.tsx';
import { HomePendingRhythmRow } from './HomePendingRhythmRow.tsx';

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
  { id: 'day', label: 'Day', tabId: 'review-period-day', panelId: 'weekly-review-period-results' },
  { id: 'week', label: 'Week', tabId: 'review-period-week', panelId: 'weekly-review-period-results' },
  { id: 'month', label: 'Month', tabId: 'review-period-month', panelId: 'weekly-review-period-results' }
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
  if (startDate === endDate) return monthDay(startDate);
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
    return currentDate >= weekStartDate && currentDate <= weekEndDate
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
    return current.year === selected.year && current.month === selected.month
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
  comparisonLabel
}: {
  scores: readonly ReviewCategoryScore[];
  categoryIds: readonly (typeof areas)[number]['id'][];
  comparisonLabel: string;
}) {
  const scoreTone = useScoreTone();
  const [expandedCategories, setExpandedCategories] = useState<ReadonlySet<string>>(() => new Set());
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
      <header className="weekly-review__section-heading weekly-review__category-heading">
        <h2 id="weekly-review-category-title">Category balance</h2>
        <HelpPopover
          inline
          label="About Category balance"
          contentClassName="weekly-review__help-popover"
        >
          <div className="weekly-review__help-copy">
            <strong>Balance across your life</strong>
            <p>See each category’s score and how it changed. Expand a category to see its Foundations.</p>
            <p className="weekly-review__help-dash">— Not enough information to show a score or change.</p>
          </div>
        </HelpPopover>
      </header>
      <div className="weekly-review__category-grid">
        {categories.map(category => {
          const item = scores.find(score => score.categoryId === category.id);
          if (!item) return null;
          const scoreLabel = item.score === null ? 'Unavailable' : `${Math.round(item.score)} points`;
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
                <p className="weekly-review__foundation-label">Foundations</p>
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
                          className={`weekly-review__foundation-score ${scoreTone(result)}`}
                          role={result === null ? 'img' : undefined}
                          aria-label={result === null ? `${foundation.name}: Unavailable` : `${foundation.name}: ${resultLabel}`}
                        >
                          {result === null ? '—' : Math.round(result)}
                        </span>
                        <ScoreDelta delta={delta} label={`${foundation.name} change`} />
                        <span aria-hidden="true" />
                      </div>
                    );
                  })}
              </div>
            </article>
          );
        })}
      </div>
    </section>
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

function occurrenceKey(occurrence: WeeklyReviewOccurrence, index: number): string {
  return [
    occurrence.rhythmId,
    occurrence.date,
    occurrence.timeOfDay ?? 'no-time',
    occurrence.completionDate ?? 'no-completion',
    occurrence.recordIds.join(','),
    index
  ].join(':');
}

function occurrenceDateLabel(occurrence: WeeklyReviewOccurrence): string {
  return `${monthDay(occurrence.date, true)}${occurrence.timeLabel ? ` · ${occurrence.timeLabel}` : ''}`;
}

type RhythmOccurrenceGroup = {
  rhythmId: string;
  rhythmTitle: string;
  occurrences: WeeklyReviewOccurrence[];
};

function groupOccurrences(
  occurrences: readonly WeeklyReviewOccurrence[]
): RhythmOccurrenceGroup[] {
  const grouped = new Map<string, RhythmOccurrenceGroup>();
  for (const occurrence of occurrences) {
    const group = grouped.get(occurrence.rhythmId);
    if (group) group.occurrences.push(occurrence);
    else grouped.set(occurrence.rhythmId, {
      rhythmId: occurrence.rhythmId,
      rhythmTitle: occurrence.rhythmTitle,
      occurrences: [occurrence]
    });
  }
  const sortByOccurrence = (left: WeeklyReviewOccurrence, right: WeeklyReviewOccurrence) =>
    left.date.localeCompare(right.date)
    || (left.timeLabel ?? '').localeCompare(right.timeLabel ?? '')
    || (left.completionDate ?? '').localeCompare(right.completionDate ?? '')
    || left.recordIds.join(',').localeCompare(right.recordIds.join(','));
  return [...grouped.values()]
    .map(group => ({
      ...group,
      occurrences: [...group.occurrences].sort(sortByOccurrence)
    }))
    .sort((left, right) =>
      left.occurrences[0]!.date.localeCompare(right.occurrences[0]!.date)
      || left.rhythmTitle.localeCompare(right.rhythmTitle)
      || left.rhythmId.localeCompare(right.rhythmId)
    );
}

function GroupedOccurrenceRow({
  occurrence,
  index,
  rhythmTitle,
  onOpenDetails
}: {
  occurrence: WeeklyReviewOccurrence;
  index: number;
  rhythmTitle: string;
  onOpenDetails: (occurrence: WeeklyReviewOccurrence, event: MouseEvent<HTMLButtonElement>) => void;
}) {
  const key = occurrenceKey(occurrence, index);
  return (
    <li
      className={`weekly-review__occurrence${occurrence.status === 'missed' ? ' weekly-review__occurrence--missed' : ''}`}
      data-weekly-review-key={`${occurrence.rhythmId}:${occurrence.date}`}
    >
      <button
        type="button"
        className="weekly-review__occurrence-details"
        data-weekly-review-details={key}
        aria-label={`${rhythmTitle}, ${occurrenceDateLabel(occurrence)}, ${occurrence.status}`}
        onClick={event => onOpenDetails(occurrence, event)}
      >
        <span className="weekly-review__occurrence-date">{occurrenceDateLabel(occurrence)}</span>
        {occurrence.completionDate && occurrence.completionDate !== occurrence.date && (
          <span className="weekly-review__completion-date">Tended {monthDay(occurrence.completionDate)}</span>
        )}
      </button>
    </li>
  );
}

function GroupedRhythmOccurrences({
  group,
  onOpenDetails
}: {
  group: RhythmOccurrenceGroup;
  onOpenDetails: (occurrence: WeeklyReviewOccurrence, event: MouseEvent<HTMLButtonElement>) => void;
}) {
  const first = group.occurrences[0]!;
  return (
    <li className="weekly-review__occurrence-group" data-weekly-review-rhythm-id={group.rhythmId}>
      <div className="weekly-review__occurrence-group-heading">
        <span className="weekly-review__occurrence-title">{group.rhythmTitle}</span>
        <PersonLine occurrence={first} />
      </div>
      <ul className="weekly-review__list weekly-review__list--grouped">
        {group.occurrences.map((occurrence, index) => (
          <GroupedOccurrenceRow
            key={occurrenceKey(occurrence, index)}
            occurrence={occurrence}
            index={index}
            rhythmTitle={group.rhythmTitle}
            onOpenDetails={onOpenDetails}
          />
        ))}
      </ul>
    </li>
  );
}

function OpenOccurrenceRow({
  occurrence,
  index,
  expanded,
  onToggle,
  onOpenDetails
}: {
  occurrence: WeeklyReviewOccurrence;
  index: number;
  expanded: boolean;
  onToggle: () => void;
  onOpenDetails: (occurrence: WeeklyReviewOccurrence, event: MouseEvent<HTMLButtonElement>) => void;
}) {
  const key = occurrenceKey(occurrence, index);
  const panelId = `weekly-review-open-${encodeURIComponent(key)}`;
  return (
    <li
      className="weekly-review__occurrence weekly-review__occurrence--open"
      data-weekly-review-key={`${occurrence.rhythmId}:${occurrence.date}`}
    >
      <HomePendingRhythmRow
        title={occurrence.rhythmTitle}
        ariaLabel={`${occurrence.rhythmTitle}, ${occurrenceDateLabel(occurrence)}, Open occurrence`}
        expanded={expanded}
        panelId={panelId}
        onToggle={onToggle}
        meta={<time dateTime={occurrence.date}>{occurrenceDateLabel(occurrence)}</time>}
      />
      {expanded && (
        <div className="home-today-plan__expanded weekly-review__open-details" id={panelId}>
          <PersonLine occurrence={occurrence} />
          <button
            type="button"
            className="weekly-review__open-details-button"
            aria-label={`View period details for ${occurrence.rhythmTitle} on ${occurrenceDateLabel(occurrence)}`}
            onClick={event => onOpenDetails(occurrence, event)}
          >
            View period details
          </button>
        </div>
      )}
    </li>
  );
}

function OccurrenceSection({
  title,
  status,
  occurrences,
  historyIncomplete,
  rangeLabel,
  onOpenDetails
}: {
  title: string;
  status: 'tended' | 'missed' | 'open';
  occurrences: readonly WeeklyReviewOccurrence[];
  historyIncomplete: boolean;
  rangeLabel: string;
  onOpenDetails: (occurrence: WeeklyReviewOccurrence, event: MouseEvent<HTMLButtonElement>) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const [expandedOpenOccurrences, setExpandedOpenOccurrences] = useState<ReadonlySet<string>>(() => new Set());
  const groups = status === 'open' ? [] : groupOccurrences(occurrences);
  const visibleGroups = showAll ? groups : groups.slice(0, 6);
  const visibleOccurrences = showAll ? occurrences : occurrences.slice(0, 6);
  function toggleOpenOccurrence(key: string) {
    setExpandedOpenOccurrences(current => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }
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
              : `No ${title.toLowerCase()} occurrences in ${rangeLabel.toLowerCase()}.`}
          </p>
        )
        : (
          status === 'open'
            ? (
              <ul className="weekly-review__list weekly-review__list--open">
                {visibleOccurrences.map((occurrence, index) => {
                  const key = occurrenceKey(occurrence, index);
                  return (
                    <OpenOccurrenceRow
                      key={key}
                      occurrence={occurrence}
                      index={index}
                      expanded={expandedOpenOccurrences.has(key)}
                      onToggle={() => toggleOpenOccurrence(key)}
                      onOpenDetails={onOpenDetails}
                    />
                  );
                })}
              </ul>
            )
            : (
              <ul className="weekly-review__list">
                {visibleGroups.map(group => (
                  <GroupedRhythmOccurrences
                    key={group.rhythmId}
                    group={group}
                    onOpenDetails={onOpenDetails}
                  />
                ))}
              </ul>
            )
        )}
      {(status === 'open' ? occurrences.length : groups.length) > 6 && (
        <button
          type="button"
          className="weekly-review__show-more"
          onClick={() => setShowAll(value => !value)}
        >
          {showAll ? 'Show less' : `View all ${occurrences.length} occurrences`}
        </button>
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
  trend,
  periodRhythms = [],
  comparisonDate,
  scope,
  monthAnchorDate,
  onScopeChange,
  onDayChange,
  onWeekChange,
  onMonthChange,
  onOpenDetails,
  occurrenceTab = 'missed',
  onOccurrenceTabChange = () => undefined
}: {
  selection: SurveyReviewOccurrenceSelection;
  currentWeekStartDate: string;
  currentDate: string;
  categoryScores: readonly ReviewCategoryScore[];
  categoryIds: readonly (typeof areas)[number]['id'][];
  trend: readonly SurveyReviewTrendPoint[];
  periodRhythms?: readonly SurveyPeriodRhythm[];
  comparisonDate: string;
  scope: SurveyReviewScope;
  monthAnchorDate: string;
  onScopeChange: (scope: SurveyReviewScope) => void;
  onDayChange: (date: string) => void;
  onWeekChange: (weekStartDate: string) => void;
  onMonthChange: (monthAnchorDate: string) => void;
  onOpenDetails: (occurrence: WeeklyReviewOccurrence, event: MouseEvent<HTMLButtonElement>) => void;
  occurrenceTab?: 'tended' | 'missed' | 'open';
  onOccurrenceTabChange?: (tab: 'tended' | 'missed' | 'open') => void;
}) {
  const [summaryHelpTarget, setSummaryHelpTarget] = useState<HTMLDivElement | null>(null);
  const [selectedPeriodDetail, setSelectedPeriodDetail] = useState<{
    item: SurveyPeriodRhythm;
    occurrence: WeeklyReviewOccurrence;
  } | null>(null);
  const historyIncomplete = selection.historyWarnings.length > 0;
  const followThrough = selection.followThroughPercent === null || historyIncomplete
    ? null
    : formatHealthPercentResult(selection.followThroughPercent);
  const rangeLabel = periodRangeLabel(selection.firstDate, selection.lastDate);
  const currentMonthStart = `${currentDate.slice(0, 7)}-01`;
  const isCurrentPeriod = scope === 'day'
    ? selection.firstDate === currentDate
    : scope === 'week'
      ? selection.firstDate === currentWeekStartDate
      : selection.firstDate.slice(0, 7) === currentDate.slice(0, 7);
  const currentCalendarEnd = scope === 'day'
    ? currentDate
    : scope === 'week'
      ? addCalendarDays(currentWeekStartDate, 6)
      : monthEndDate(currentMonthStart);
  const isPartialCurrentPeriod = isCurrentPeriod;
  const relativeLabel = scope === 'day'
    ? selection.firstDate === currentDate
      ? 'Today so far'
      : selection.firstDate === addCalendarDays(currentDate, -1)
        ? 'Yesterday'
        : `${Math.max(1, Math.round((Date.parse(`${currentDate}T00:00:00Z`) - Date.parse(`${selection.firstDate}T00:00:00Z`)) / 86400000))} days ago`
    : scope === 'week'
      ? relativeWeekLabel(selection.firstDate, currentWeekStartDate, currentDate, currentCalendarEnd)
      : relativeMonthLabel(monthAnchorDate, currentDate);
  const comparisonLabel = isPartialCurrentPeriod
    ? scope === 'day'
      ? `the same time yesterday (${fullDateLabel(comparisonDate)})`
      : scope === 'week'
        ? `the same weekday last week (${fullDateLabel(comparisonDate)})`
        : `the same date last month, where available (${fullDateLabel(comparisonDate)})`
    : `the previous ${scope} end (${fullDateLabel(comparisonDate)})`;
  const openPeriodDetails = (
    occurrence: WeeklyReviewOccurrence,
    event: MouseEvent<HTMLButtonElement>
  ) => {
    const item = periodRhythms.find(candidate => candidate.rhythm.id === occurrence.rhythmId);
    if (!item) {
      onOpenDetails(occurrence, event);
      return;
    }
    setSelectedPeriodDetail({ item, occurrence });
  };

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
      </section>
      <nav className="weekly-review__week-nav" aria-label={`Review ${scope}`}>
          <button
            type="button"
            className="weekly-review__week-button"
            aria-label={`Previous ${scope}`}
            onClick={() => scope === 'day'
              ? onDayChange(addCalendarDays(selection.firstDate, -1))
              : scope === 'week'
                ? onWeekChange(addCalendarDays(selection.firstDate, -7))
                : onMonthChange(shiftSurveyMonth(selection.firstDate, -1))}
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
            onClick={() => scope === 'day'
              ? onDayChange(addCalendarDays(selection.firstDate, 1))
              : scope === 'week'
                ? onWeekChange(addCalendarDays(selection.firstDate, 7))
                : onMonthChange(shiftSurveyMonth(selection.firstDate, 1))}
          >
            <span aria-hidden="true">›</span>
          </button>
      </nav>

      <div
        className="weekly-review__period-results"
        id="weekly-review-period-results"
        role="tabpanel"
        aria-labelledby={`review-period-${scope}`}
      >
        <section className="weekly-review__section weekly-review__period-summary" aria-labelledby="weekly-review-summary-title">
          <header className="weekly-review__section-heading">
            <div className="weekly-review__summary-title">
              <h2 id="weekly-review-summary-title">{relativeLabel}</h2>
              <HelpPopover
                inline
                label="About Follow-through"
                contentClassName="weekly-review__help-popover"
                inlineContentTarget={summaryHelpTarget}
              >
                <div className="weekly-review__help-copy">
                  <strong>How often you followed through</strong>
                  <p>The percentage you tended out of the Rhythms you tended or missed. Open items don’t count yet.</p>
                  <p className="weekly-review__help-dash">— Not enough information to show a percentage.</p>
                </div>
              </HelpPopover>
            </div>
            <p>{rangeLabel}</p>
          </header>
          <div className="weekly-review__summary-metrics">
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
              <span>Follow-through</span>
              <strong aria-label={historyIncomplete ? 'Unavailable due to incomplete history' : undefined}>
                {followThrough ? `${followThrough.value}%` : '—'}
              </strong>
            </div>
          </div>
          <div
            className="weekly-review__summary-help-slot"
            ref={setSummaryHelpTarget}
          />
          {historyIncomplete && (
            <aside className="weekly-review__history-notice" role="status" aria-label="Some history is missing.">
              <div className="weekly-review__history-help">
                <HelpPopover
                  label="Explain unavailable Review history and list affected Rhythms"
                  interactive
                  placement="top"
                >
                  <div className="weekly-review__history-help-content">
                    <p>Some history is missing. Counts and trends may be incomplete; unavailable occurrences are not counted as missed.</p>
                    <p>Affected Rhythms:</p>
                    <ul>
                      {selection.historyWarnings.map((warning, index) => (
                        <li key={`${warning.rhythmId}:${warning.reason}:${index}`}>
                          {warning.rhythmTitle}: {warning.reason}
                        </li>
                      ))}
                    </ul>
                  </div>
                </HelpPopover>
              </div>
              <span>Some history is missing.</span>
            </aside>
          )}
        </section>
        <SurveyReviewTrend points={trend} scope={scope} />
        <CategoryScoreGrid
          scores={categoryScores}
          categoryIds={categoryIds}
          comparisonLabel={comparisonLabel}
        />
        <section className="weekly-review__section weekly-review__period-rhythms" aria-labelledby="weekly-review-rhythms-title">
          <header className="weekly-review__section-heading">
            <h2 id="weekly-review-rhythms-title">Rhythm results</h2>
            <p>{rangeLabel}</p>
          </header>
        <div className="weekly-review__occurrence-tabs" role="region" aria-label="Rhythm occurrence list">
          <SegmentedTabs
            tabs={[
              { id: 'tended', label: `Tended · ${historyIncomplete ? '—' : selection.tended.length}`, tabId: 'weekly-review-occurrence-tended', panelId: 'weekly-review-occurrence-panel' },
              { id: 'missed', label: `Missed · ${historyIncomplete ? '—' : selection.missed.length}`, tabId: 'weekly-review-occurrence-missed', panelId: 'weekly-review-occurrence-panel' },
              { id: 'open', label: `Open · ${historyIncomplete ? '—' : selection.open.length}`, tabId: 'weekly-review-occurrence-open', panelId: 'weekly-review-occurrence-panel' }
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
              <OccurrenceSection title="Tended" status="tended" occurrences={selection.tended} historyIncomplete={historyIncomplete} rangeLabel={rangeLabel} onOpenDetails={openPeriodDetails} />
            )}
            {occurrenceTab === 'missed' && (
              <OccurrenceSection title="Missed" status="missed" occurrences={selection.missed} historyIncomplete={historyIncomplete} rangeLabel={rangeLabel} onOpenDetails={openPeriodDetails} />
            )}
            {occurrenceTab === 'open' && (
              <OccurrenceSection title="Open" status="open" occurrences={selection.open} historyIncomplete={historyIncomplete} rangeLabel={rangeLabel} onOpenDetails={openPeriodDetails} />
            )}
          </div>
        </div>
        </section>
      </div>
      <SurveyRhythmPeriodSheet
        item={selectedPeriodDetail?.item ?? null}
        periodLabel={rangeLabel}
        onClose={() => setSelectedPeriodDetail(null)}
        onOpenFullDetails={event => {
          if (selectedPeriodDetail) {
            onOpenDetails(selectedPeriodDetail.occurrence, event);
          }
        }}
      />
    </main>
  );
}
