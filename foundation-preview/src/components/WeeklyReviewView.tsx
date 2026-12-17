import { Fragment, useState } from 'react';
import type { MouseEvent } from 'react';
import { addCalendarDays } from '../domain/rhythm-scoring.ts';
import type { RhythmScoreResult } from '../domain/rhythm-scoring.ts';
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
import { PersonBadge } from './PersonBadge.tsx';
import { RhythmCompletionActions } from './RhythmCompletionActions.tsx';
import { RhythmDetailsDialog } from './RhythmDetailsDialog.tsx';
import { ReviewPlanNextTime } from './ReviewPlanNextTime.tsx';
import type { ReviewPlanningContext } from './ReviewPlanNextTime.tsx';
import type { Destination } from './AppNavigation.tsx';
import type {
  FoundationPreview,
  PersonId,
  PersonPreview,
  RhythmPreview
} from '../domain/preview-data.ts';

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
  const [expandedChoice, setExpandedChoice] = useState<boolean | null>(null);
  const categories = areas.filter(area => categoryIds.includes(area.id));
  const hasUsableData = scores.some(item =>
    item.score !== null
    || item.delta !== null
    || item.foundations.some(foundation => foundation.score !== null || foundation.delta !== null)
  );
  const hasUnavailableData = scores.some(item =>
    item.score === null
    || item.delta === null
    || item.foundations.some(foundation => foundation.score === null || foundation.delta === null)
  );
  const availability = hasUsableData
    ? hasUnavailableData ? 'Some values unavailable' : 'Values available'
    : scores.length > 0 ? 'Values unavailable' : 'No scores yet';
  const expanded = expandedChoice ?? hasUsableData;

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
      <header className="weekly-review__disclosure-header weekly-review__category-heading">
        <h2 id="weekly-review-category-title">Category balance</h2>
        <div className="weekly-review__disclosure-actions">
          <p className="weekly-review__disclosure-availability">{availability}</p>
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
          <button
            type="button"
            className="weekly-review__disclosure-toggle"
            aria-label={`${expanded ? 'Collapse' : 'Expand'} Category balance`}
            aria-expanded={expanded}
            aria-controls="weekly-review-category-content"
            onClick={() => setExpandedChoice(value => !(value ?? hasUsableData))}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="m5 6 3 3 3-3" />
            </svg>
          </button>
        </div>
      </header>
      <div id="weekly-review-category-content" hidden={!expanded}>
        <div className="weekly-review__category-column-headings" aria-hidden="true">
          <span />
          <span>Score</span>
          <span>Change</span>
          <span />
        </div>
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
      </div>
    </section>
  );
}

function monthEndDate(value: string): string {
  const { year, month } = dateParts(value);
  const day = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${value.slice(0, 7)}-${String(day).padStart(2, '0')}`;
}

function elapsedDays(point: SurveyReviewTrendPoint): number {
  return Math.round(
    (Date.parse(`${point.lastDate}T00:00:00Z`) - Date.parse(`${point.firstDate}T00:00:00Z`))
      / 86400000
  );
}

function periodComparisonText({
  selection,
  trend,
  scope,
  currentDate,
  currentWeekStartDate,
  historyIncomplete
}: {
  selection: SurveyReviewOccurrenceSelection;
  trend: readonly SurveyReviewTrendPoint[];
  scope: SurveyReviewScope;
  currentDate: string;
  currentWeekStartDate: string;
  historyIncomplete: boolean;
}): string | null {
  if (historyIncomplete) return null;
  const selectedFirstDate = scope === 'day'
    ? selection.firstDate
    : scope === 'week'
      ? selection.firstDate
      : `${selection.firstDate.slice(0, 7)}-01`;
  const selectedIndex = trend.findIndex(point => point.firstDate === selectedFirstDate);
  const current = selectedIndex >= 0 ? trend[selectedIndex] : undefined;
  const previous = selectedIndex > 0 ? trend[selectedIndex - 1] : undefined;
  if (!current || !previous) return null;
  if (current.historyWarningCount > 0 || previous.historyWarningCount > 0) return null;
  if (current.partial !== previous.partial || elapsedDays(current) !== elapsedDays(previous)) return null;

  const difference = current.tendedCount - previous.tendedCount;
  if (difference === 0) return null;
  const isCurrentPeriod = scope === 'day'
    ? selection.firstDate === currentDate
    : scope === 'week'
      ? selection.firstDate === currentWeekStartDate
      : selection.firstDate.slice(0, 7) === currentDate.slice(0, 7);
  const comparisonPeriod = scope === 'day'
    ? isCurrentPeriod ? 'yesterday' : 'the previous day'
    : scope === 'week'
      ? isCurrentPeriod
        ? current.partial ? 'the same days last week' : 'last week'
        : 'the previous week'
      : isCurrentPeriod
        ? current.partial ? 'the same dates last month' : 'last month'
        : 'the previous month';
  const magnitude = Math.abs(difference);
  const direction = difference > 0 ? 'more' : 'fewer';
  const rhythmNoun = magnitude === 1 ? 'Rhythm' : 'Rhythms';
  return `You tended ${magnitude} ${direction} ${rhythmNoun} than ${comparisonPeriod}.`;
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

function occurrenceSummary(group: RhythmOccurrenceGroup): string {
  if (group.occurrences.length === 1) return occurrenceDateLabel(group.occurrences[0]!);
  return `${group.occurrences.length} occurrences · ${periodRangeLabel(
    group.occurrences[0]!.date,
    group.occurrences.at(-1)!.date
  )}`;
}

function PersonAssociations({
  group,
  rhythm,
  people,
  onPersonSelect
}: {
  group: RhythmOccurrenceGroup;
  rhythm: SurveyPeriodRhythm['rhythm'] | undefined;
  people: readonly PersonPreview[];
  onPersonSelect: (personId: PersonId) => void;
}) {
  const personIds = rhythm?.personIds ?? [];
  const byId = new Map(people.map(person => [person.id, person]));
  const associatedPeople = personIds
    .map(personId => byId.get(personId))
    .filter((person): person is PersonPreview => person !== undefined);
  const unresolvedCount = group.occurrences[0]?.unresolvedPersonCount ?? 0;
  if (associatedPeople.length === 0 && unresolvedCount === 0) return null;
  return (
    <div className="weekly-review__people-badges">
      {associatedPeople.length > 0 && (
        <div className="rhythm-person-badge-list" role="group" aria-label={`People associated with ${group.rhythmTitle}`}>
          {associatedPeople.map(person => (
            <PersonBadge
              key={person.id}
              person={person}
              displayNameMode="none"
              onSelect={onPersonSelect}
            />
          ))}
        </div>
      )}
      {unresolvedCount > 0 && (
        <span className="weekly-review__people-unavailable">
          {unresolvedCount} associated {unresolvedCount === 1 ? 'person is' : 'people are'} unavailable
        </span>
      )}
    </div>
  );
}

function ReviewOccurrenceRow({
  occurrence,
  index,
  rhythmTitle,
  onOpenDetails,
  onTend,
  undoableCompletionId,
  onUndoCompletion
}: {
  occurrence: WeeklyReviewOccurrence;
  index: number;
  rhythmTitle: string;
  onOpenDetails: (occurrence: WeeklyReviewOccurrence, event: MouseEvent<HTMLButtonElement>) => void;
  onTend?: (occurrence: WeeklyReviewOccurrence, event: MouseEvent<HTMLButtonElement>) => void;
  undoableCompletionId?: string;
  onUndoCompletion?: (completionId: string) => void;
}) {
  const key = occurrenceKey(occurrence, index);
  return (
    <li
      className={`weekly-review__occurrence weekly-review__occurrence--${occurrence.status}`}
      data-weekly-review-key={`${occurrence.rhythmId}:${occurrence.date}`}
    >
      <div className="weekly-review__occurrence-row">
        <button
          type="button"
          className="weekly-review__occurrence-details"
          data-weekly-review-details={key}
          aria-label={`View details for ${rhythmTitle}, ${occurrenceDateLabel(occurrence)}, ${occurrence.status}`}
          onClick={event => onOpenDetails(occurrence, event)}
        >
          <span className="weekly-review__occurrence-date">{occurrenceDateLabel(occurrence)}</span>
          {occurrence.completionDate && occurrence.completionDate !== occurrence.date && (
            <span className="weekly-review__completion-date">
              Tended {monthDay(occurrence.completionDate)}
              {occurrence.completionTimeLabel ? ` · ${occurrence.completionTimeLabel}` : ''}
            </span>
          )}
        </button>
        {onUndoCompletion
          && undoableCompletionId
          && occurrence.recordIds.includes(undoableCompletionId)
          && (
            <button
              type="button"
              className="weekly-review__undo-occurrence"
              aria-label={`Undo Tend for ${rhythmTitle} on ${fullDateLabel(occurrence.date)}`}
              onClick={event => {
                event.stopPropagation();
                onUndoCompletion(undoableCompletionId);
              }}
            >
              Undo
            </button>
          )}
        <span className={`weekly-review__occurrence-status is-${occurrence.status}`}>
          {occurrence.status === 'tended' ? 'Tended' : occurrence.status === 'missed' ? 'Missed' : 'Open'}
        </span>
        {onTend && occurrence.status !== 'tended' && (
          <button
            type="button"
            className="weekly-review__tend-occurrence"
            aria-label={`Tend ${rhythmTitle} occurrence on ${fullDateLabel(occurrence.date)}`}
            onClick={event => {
              event.stopPropagation();
              onTend(occurrence, event);
            }}
          >
            Tend
          </button>
        )}
      </div>
    </li>
  );
}

function ReviewOpenOccurrenceActions({
  group,
  occurrences,
  actionLabel,
  actionAccessibleLabel,
  completedLabel,
  onTend
}: {
  group: RhythmOccurrenceGroup;
  occurrences: readonly WeeklyReviewOccurrence[];
  actionLabel: string | undefined;
  actionAccessibleLabel: string | undefined;
  completedLabel: string | undefined;
  onTend: (occurrence: WeeklyReviewOccurrence, event: MouseEvent<HTMLButtonElement>) => void;
}) {
  return (
    <>
      {occurrences.map((occurrence, index) => (
        <Fragment key={occurrenceKey(occurrence, index)}>
          <div
            className={`weekly-review__open-occurrence-date${index === 0 ? ' is-first' : ''}`}
            data-review-open-occurrence-date={occurrence.date}
          >
            {occurrenceDateLabel(occurrence)}
          </div>
          <RhythmCompletionActions
            rhythmId={occurrence.rhythmId}
            rhythmTitle={`${group.rhythmTitle}, ${occurrenceDateLabel(occurrence)}`}
            completed={false}
            {...(actionLabel ? { actionLabel } : {})}
            {...(actionAccessibleLabel ? { actionAccessibleLabel } : {})}
            {...(completedLabel ? { completedLabel } : {})}
            onTend={event => onTend(occurrence, event)}
          />
        </Fragment>
      ))}
    </>
  );
}

function GroupedRhythmOccurrences({
  group,
  status,
  expanded,
  onToggle,
  periodRhythms,
  people,
  onPersonSelect,
  onOpenDetails,
  onTend,
  evaluationInstant,
  foundations,
  relatedRhythms,
  rhythmScores,
  onOpenFoundation,
  onOpenCategory,
  undoableCompletionId,
  onUndoCompletion,
  planning
}: {
  group: RhythmOccurrenceGroup;
  status: WeeklyReviewOccurrence['status'];
  expanded: boolean;
  onToggle: () => void;
  periodRhythms: readonly SurveyPeriodRhythm[];
  people: readonly PersonPreview[];
  onPersonSelect: (personId: PersonId) => void;
  onOpenDetails: (occurrence: WeeklyReviewOccurrence, event: MouseEvent<HTMLButtonElement>) => void;
  onTend?: (occurrence: WeeklyReviewOccurrence, event: MouseEvent<HTMLButtonElement>) => void;
  evaluationInstant?: Date;
  foundations?: readonly FoundationPreview[];
  relatedRhythms?: readonly RhythmPreview[];
  rhythmScores?: ReadonlyMap<string, RhythmScoreResult>;
  onOpenFoundation?: (foundationId: string, openerId: string) => void;
  onOpenCategory?: (categoryId: Destination, openerId: string) => void;
  undoableCompletionId?: string;
  onUndoCompletion?: (completionId: string) => void;
  planning?: ReviewPlanningContext;
}) {
  const first = group.occurrences[0]!;
  const rhythm = periodRhythms.find(item => item.rhythm.id === group.rhythmId)?.rhythm;
  const panelId = `weekly-review-${status}-${encodeURIComponent(group.rhythmId)}`;
  return (
    <li className={`weekly-review__rhythm-card is-${status}`} data-weekly-review-rhythm-id={group.rhythmId}>
      <HomePendingRhythmRow
        className={`weekly-review__rhythm-toggle is-${status}`}
        title={group.rhythmTitle}
        ariaLabel={status === 'open'
          ? `${group.rhythmTitle}. ${expanded ? 'Hide' : 'Show'} details`
          : `${group.rhythmTitle}, ${occurrenceSummary(group)}, ${status}. ${expanded ? 'Hide' : 'Show'} details`}
        expanded={expanded}
        panelId={panelId}
        onToggle={onToggle}
        status={status}
        {...(status === 'open' ? {} : { meta: <span>{occurrenceSummary(group)}</span> })}
      />
      <div
        className={`weekly-review__rhythm-expanded${status === 'open' ? ' weekly-review__rhythm-expanded--open' : ''}`}
        id={panelId}
        hidden={!expanded}
      >
        {status === 'open' && rhythm ? (
          <RhythmDetailsDialog
            rhythm={rhythm}
            {...(evaluationInstant ? { evaluationInstant } : {})}
            inline
            presentation="full-card"
            headingId={`${panelId}-title`}
            people={people}
            {...(foundations ? { foundations } : {})}
            {...(relatedRhythms ? { relatedRhythms } : {})}
            {...(rhythmScores ? { rhythmScores } : {})}
            onPersonSelect={onPersonSelect}
            {...(onOpenFoundation ? { onOpenFoundation } : {})}
            {...(onOpenCategory ? { onOpenCategory } : {})}
            completed={false}
            renderInlineCompletionActions={onTend
              ? context => (
                <ReviewOpenOccurrenceActions
                  group={group}
                  occurrences={group.occurrences}
                  actionLabel={context.actionLabel}
                  actionAccessibleLabel={context.actionAccessibleLabel}
                  completedLabel={context.completedLabel}
                  onTend={onTend}
                />
              )
              : () => null}
            onHistory={event => onOpenDetails(first, event)}
            onClose={() => undefined}
          />
        ) : status === 'open' ? (
          <>
            <p className="weekly-review__rhythm-unavailable" role="status">
              Rhythm details are unavailable for this occurrence.
            </p>
            {onTend && (
              <div className="weekly-review__open-fallback-actions">
                <ReviewOpenOccurrenceActions
                  group={group}
                  occurrences={group.occurrences}
                  actionLabel={undefined}
                  actionAccessibleLabel={undefined}
                  completedLabel={undefined}
                  onTend={onTend}
                />
              </div>
            )}
          </>
        ) : (
          <>
            {rhythm?.description?.trim() && (
              <p className="weekly-review__rhythm-description">{rhythm.description}</p>
            )}
            <PersonAssociations
              group={group}
              rhythm={rhythm}
              people={people}
              onPersonSelect={onPersonSelect}
            />
            <ul className="weekly-review__list weekly-review__list--grouped">
              {group.occurrences.map((occurrence, index) => (
                <ReviewOccurrenceRow
                  key={occurrenceKey(occurrence, index)}
                  occurrence={occurrence}
                  index={index}
                  rhythmTitle={group.rhythmTitle}
                  onOpenDetails={onOpenDetails}
                  {...(onTend ? { onTend } : {})}
                  {...(undoableCompletionId ? { undoableCompletionId } : {})}
                  {...(onUndoCompletion ? { onUndoCompletion } : {})}
                />
              ))}
            </ul>
          </>
        )}
        {rhythm && planning && (
          <ReviewPlanNextTime
            rhythmId={group.rhythmId}
            rhythmTitle={group.rhythmTitle}
            planning={planning}
          />
        )}
      </div>
      <footer className="weekly-review__rhythm-footer">
        <button
          type="button"
          className="weekly-review__period-details-link"
          aria-label={`View period details for ${group.rhythmTitle}`}
          onClick={event => onOpenDetails(first, event)}
        >
          View period details <span aria-hidden="true">→</span>
        </button>
      </footer>
    </li>
  );
}

function OccurrenceSection({
  title,
  status,
  occurrences,
  historyIncomplete,
  rangeLabel,
  periodRhythms,
  people,
  expandedRhythms,
  onToggleRhythm,
  onPersonSelect,
  onOpenDetails,
  onTend,
  evaluationInstant,
  foundations,
  relatedRhythms,
  rhythmScores,
  onOpenFoundation,
  onOpenCategory,
  undoableCompletionId,
  onUndoCompletion,
  planning
}: {
  title: string;
  status: 'tended' | 'missed' | 'open';
  occurrences: readonly WeeklyReviewOccurrence[];
  historyIncomplete: boolean;
  rangeLabel: string;
  periodRhythms: readonly SurveyPeriodRhythm[];
  people: readonly PersonPreview[];
  evaluationInstant?: Date;
  foundations?: readonly FoundationPreview[];
  relatedRhythms?: readonly RhythmPreview[];
  rhythmScores?: ReadonlyMap<string, RhythmScoreResult>;
  onOpenFoundation?: (foundationId: string, openerId: string) => void;
  onOpenCategory?: (categoryId: Destination, openerId: string) => void;
  expandedRhythms: ReadonlySet<string>;
  onToggleRhythm: (rhythmId: string) => void;
  onPersonSelect: (personId: PersonId) => void;
  onOpenDetails: (occurrence: WeeklyReviewOccurrence, event: MouseEvent<HTMLButtonElement>) => void;
  onTend?: (occurrence: WeeklyReviewOccurrence, event: MouseEvent<HTMLButtonElement>) => void;
  undoableCompletionId?: string;
  onUndoCompletion?: (completionId: string) => void;
  planning?: ReviewPlanningContext;
}) {
  const [showAll, setShowAll] = useState(false);
  const groups = groupOccurrences(occurrences);
  const visibleGroups = showAll ? groups : groups.slice(0, 6);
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
          <ul className="weekly-review__list weekly-review__rhythm-list">
            {visibleGroups.map(group => (
              <GroupedRhythmOccurrences
                key={group.rhythmId}
                group={group}
                status={status}
                expanded={expandedRhythms.has(group.rhythmId)}
                onToggle={() => onToggleRhythm(group.rhythmId)}
                periodRhythms={periodRhythms}
                people={people}
                onPersonSelect={onPersonSelect}
                onOpenDetails={onOpenDetails}
                {...(onTend ? { onTend } : {})}
                {...(evaluationInstant ? { evaluationInstant } : {})}
                {...(foundations ? { foundations } : {})}
                {...(relatedRhythms ? { relatedRhythms } : {})}
                {...(rhythmScores ? { rhythmScores } : {})}
                {...(onOpenFoundation ? { onOpenFoundation } : {})}
                {...(onOpenCategory ? { onOpenCategory } : {})}
                {...(undoableCompletionId ? { undoableCompletionId } : {})}
                {...(onUndoCompletion ? { onUndoCompletion } : {})}
                {...(planning ? { planning } : {})}
              />
            ))}
          </ul>
        )}
      {groups.length > 6 && (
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
  people = [],
  evaluationInstant,
  foundations,
  relatedRhythms,
  rhythmScores,
  onOpenFoundation,
  onOpenCategory,
  onScopeChange,
  onDayChange,
  onWeekChange,
  onMonthChange,
  onOpenDetails,
  onPersonSelect = () => undefined,
  onTendOccurrence,
  undoableCompletionId,
  onUndoCompletion,
  occurrenceTab = 'missed',
  onOccurrenceTabChange = () => undefined,
  planning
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
  people?: readonly PersonPreview[];
  evaluationInstant?: Date;
  foundations?: readonly FoundationPreview[];
  relatedRhythms?: readonly RhythmPreview[];
  rhythmScores?: ReadonlyMap<string, RhythmScoreResult>;
  onOpenFoundation?: (foundationId: string, openerId: string) => void;
  onOpenCategory?: (categoryId: Destination, openerId: string) => void;
  onScopeChange: (scope: SurveyReviewScope) => void;
  onDayChange: (date: string) => void;
  onWeekChange: (weekStartDate: string) => void;
  onMonthChange: (monthAnchorDate: string) => void;
  onOpenDetails: (occurrence: WeeklyReviewOccurrence, event: MouseEvent<HTMLButtonElement>) => void;
  onPersonSelect?: (personId: PersonId) => void;
  onTendOccurrence?: (occurrence: WeeklyReviewOccurrence, event: MouseEvent<HTMLButtonElement>) => void;
  undoableCompletionId?: string;
  onUndoCompletion?: (completionId: string) => void;
  occurrenceTab?: 'tended' | 'missed' | 'open';
  onOccurrenceTabChange?: (tab: 'tended' | 'missed' | 'open') => void;
  planning?: ReviewPlanningContext;
}) {
  const [summaryHelpTarget, setSummaryHelpTarget] = useState<HTMLDivElement | null>(null);
  const [selectedPeriodDetail, setSelectedPeriodDetail] = useState<{
    item: SurveyPeriodRhythm;
    occurrence: WeeklyReviewOccurrence;
  } | null>(null);
  const [expandedRhythms, setExpandedRhythms] = useState<ReadonlySet<string>>(() => new Set());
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
  const comparison = periodComparisonText({
    selection,
    trend,
    scope,
    currentDate,
    currentWeekStartDate,
    historyIncomplete
  });
  const affectedRhythms = [...new Map(
    selection.historyWarnings.map(warning => [warning.rhythmId, warning] as const)
  ).values()].sort((left, right) =>
    left.rhythmTitle.localeCompare(right.rhythmTitle) || left.rhythmId.localeCompare(right.rhythmId)
  );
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
  function toggleRhythm(rhythmId: string) {
    setExpandedRhythms(current => {
      const next = new Set(current);
      if (next.has(rhythmId)) next.delete(rhythmId);
      else next.add(rhythmId);
      return next;
    });
  }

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
            <aside
              className="weekly-review__history-notice"
              role="status"
              aria-label="Some history is missing."
            >
              <div>
                <strong>Some history is missing.</strong>
                <p>Your results may be incomplete.</p>
              </div>
              <div className="weekly-review__history-help">
                <HelpPopover
                  label="Explain unavailable Review history and list affected Rhythms"
                  interactive
                  placement="top"
                  contentClassName="weekly-review__help-popover"
                >
                  <div className="weekly-review__help-copy">
                    <strong>Unavailable history</strong>
                    <p>Counts and trends may be incomplete. Unavailable occurrences are not counted as missed.</p>
                  </div>
                </HelpPopover>
              </div>
              <details className="weekly-review__history-details">
                <summary>See affected Rhythms</summary>
                <ul>
                  {affectedRhythms.map(warning => (
                    <li key={warning.rhythmId}>{warning.rhythmTitle}</li>
                  ))}
                </ul>
              </details>
            </aside>
          )}
          {comparison && (
            <p className="weekly-review__period-comparison" role="status">{comparison}</p>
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
              <OccurrenceSection
                title="Tended"
                status="tended"
                occurrences={selection.tended}
                historyIncomplete={historyIncomplete}
                rangeLabel={rangeLabel}
                periodRhythms={periodRhythms}
                people={people}
                {...(evaluationInstant ? { evaluationInstant } : {})}
                {...(foundations ? { foundations } : {})}
                {...(relatedRhythms ? { relatedRhythms } : {})}
                {...(rhythmScores ? { rhythmScores } : {})}
                {...(onOpenFoundation ? { onOpenFoundation } : {})}
                {...(onOpenCategory ? { onOpenCategory } : {})}
                expandedRhythms={expandedRhythms}
                onToggleRhythm={toggleRhythm}
                onPersonSelect={onPersonSelect}
                onOpenDetails={openPeriodDetails}
                {...(undoableCompletionId ? { undoableCompletionId } : {})}
                {...(onUndoCompletion ? { onUndoCompletion } : {})}
                {...(planning ? { planning } : {})}
              />
            )}
            {occurrenceTab === 'missed' && (
              <OccurrenceSection
                title="Missed"
                status="missed"
                occurrences={selection.missed}
                historyIncomplete={historyIncomplete}
                rangeLabel={rangeLabel}
                periodRhythms={periodRhythms}
                people={people}
                {...(evaluationInstant ? { evaluationInstant } : {})}
                {...(foundations ? { foundations } : {})}
                {...(relatedRhythms ? { relatedRhythms } : {})}
                {...(rhythmScores ? { rhythmScores } : {})}
                {...(onOpenFoundation ? { onOpenFoundation } : {})}
                {...(onOpenCategory ? { onOpenCategory } : {})}
                expandedRhythms={expandedRhythms}
                onToggleRhythm={toggleRhythm}
                onPersonSelect={onPersonSelect}
                onOpenDetails={openPeriodDetails}
                {...(onTendOccurrence ? { onTend: onTendOccurrence } : {})}
                {...(undoableCompletionId ? { undoableCompletionId } : {})}
                {...(onUndoCompletion ? { onUndoCompletion } : {})}
                {...(planning ? { planning } : {})}
              />
            )}
            {occurrenceTab === 'open' && (
              <OccurrenceSection
                title="Open"
                status="open"
                occurrences={selection.open}
                historyIncomplete={historyIncomplete}
                rangeLabel={rangeLabel}
                periodRhythms={periodRhythms}
                people={people}
                {...(evaluationInstant ? { evaluationInstant } : {})}
                {...(foundations ? { foundations } : {})}
                {...(relatedRhythms ? { relatedRhythms } : {})}
                {...(rhythmScores ? { rhythmScores } : {})}
                {...(onOpenFoundation ? { onOpenFoundation } : {})}
                {...(onOpenCategory ? { onOpenCategory } : {})}
                expandedRhythms={expandedRhythms}
                onToggleRhythm={toggleRhythm}
                onPersonSelect={onPersonSelect}
                onOpenDetails={openPeriodDetails}
                {...(onTendOccurrence ? { onTend: onTendOccurrence } : {})}
                {...(undoableCompletionId ? { undoableCompletionId } : {})}
                {...(onUndoCompletion ? { onUndoCompletion } : {})}
                {...(planning ? { planning } : {})}
              />
            )}
          </div>
        </div>
        </section>
      </div>
      <SurveyRhythmPeriodSheet
        item={selectedPeriodDetail?.item ?? null}
        occurrences={selectedPeriodDetail
          ? [
              ...selection.tended,
              ...selection.missed,
              ...selection.open
            ].filter(occurrence => occurrence.rhythmId === selectedPeriodDetail.item.rhythm.id)
          : []}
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
