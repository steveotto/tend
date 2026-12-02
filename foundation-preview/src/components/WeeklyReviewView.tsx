import { useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import { addCalendarDays } from '../domain/rhythm-scoring.ts';
import type {
  WeeklyReviewOccurrence,
  WeeklyReviewSelection
} from '../domain/weekly-review.ts';
import { formatHealthPercentResult } from '../domain/score-display.ts';
import type { SurveyPeriodRhythm, SurveyReviewScope, SurveyWorthALook } from '../domain/survey-review.ts';
import { CategoryHealthBadge } from './Cards.tsx';
import { areas } from '../domain/preview-data.ts';
import { AreaIcon } from './AreaIcon.tsx';
import { SegmentedTabs } from './SegmentedTabs.tsx';
import { SurveyRhythmPeriodSheet } from './SurveyRhythmPeriodSheet.tsx';

type ReviewCategoryScore = {
  categoryId: (typeof areas)[number]['id'];
  score: number | null;
  delta: number | null;
};

const periodTabs = [
  { id: 'week', label: 'Week', tabId: 'review-period-week', panelId: 'review-period-rhythms' },
  { id: 'month', label: 'Month', tabId: 'review-period-month', panelId: 'review-period-rhythms' }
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

function weekRangeLabel(startDate: string, endDate: string): string {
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

function relativeWeekLabel(weekStartDate: string, currentWeekStartDate: string): string {
  const difference = Math.round(
    (Date.parse(`${currentWeekStartDate}T00:00:00Z`) - Date.parse(`${weekStartDate}T00:00:00Z`))
      / (7 * 24 * 60 * 60 * 1000)
  );
  if (difference <= 0) return 'This week';
  if (difference === 1) return 'Last week';
  return `${difference} weeks ago`;
}

function signedPoints(value: number): string {
  const rounded = Math.round(value);
  return `${rounded > 0 ? '+' : rounded < 0 ? '−' : ''}${Math.abs(rounded)} pts`;
}

function CategoryScoreGrid({
  scores,
  categoryIds,
  weekLabel
}: {
  scores: readonly ReviewCategoryScore[];
  categoryIds: readonly (typeof areas)[number]['id'][];
  weekLabel: string;
}) {
  const comparable = scores.filter(item =>
    categoryIds.includes(item.categoryId) && item.delta !== null
  );
  const rise = comparable.filter(item => item.delta! > 0).sort((a, b) => b.delta! - a.delta!)[0];
  const dip = comparable.filter(item => item.delta! < 0).sort((a, b) => a.delta! - b.delta!)[0];
  const categories = areas.filter(area => categoryIds.includes(area.id));

  return (
    <>
      <section className="weekly-review__category-overview" aria-labelledby="weekly-review-category-title">
        <header className="weekly-review__category-heading">
          <h2 id="weekly-review-category-title">How you did</h2>
          <p>{weekLabel}</p>
        </header>
        <div className="weekly-review__category-grid">
          {categories.map(category => {
            const item = scores.find(score => score.categoryId === category.id);
            if (!item) return null;
            const scoreLabel = item.score === null ? 'Unscored' : `${Math.round(item.score)} points`;
            const deltaLabel = item.delta === null
              ? ''
              : item.delta > 0
                ? `, up ${Math.round(item.delta)} points from the prior week`
                : item.delta < 0
                  ? `, down ${Math.abs(Math.round(item.delta))} points from the prior week`
                  : ', no change from the prior week';
            return (
              <article className="weekly-review__category-card" key={item.categoryId}>
                <div className="weekly-review__category-name">
                  <AreaIcon id={category.id} />
                  <span>{category.label}</span>
                </div>
                <CategoryHealthBadge
                  score={item.score}
                  displayScore={item.score}
                  appearance="rounded"
                  className="weekly-review__category-score"
                  accessibleLabel={`${category.label}: ${scoreLabel}${deltaLabel}`}
                />
                {item.delta !== null && (
                  <span className={`weekly-review__category-delta${item.delta > 0 ? ' is-up' : item.delta < 0 ? ' is-down' : ''}`}>
                    {item.delta > 0 && <span aria-hidden="true">↑ </span>}
                    {item.delta < 0 && <span aria-hidden="true">↓ </span>}
                    {signedPoints(item.delta)}
                  </span>
                )}
              </article>
            );
          })}
        </div>
      </section>
      {(rise || dip) && (
        <aside className="weekly-review__insight" aria-label="Weekly category insight">
          {rise && (
            <span><strong>Largest rise</strong> {areas.find(area => area.id === rise.categoryId)?.label} {signedPoints(rise.delta!)}</span>
          )}
          {dip && (
            <span><strong>Largest dip</strong> {areas.find(area => area.id === dip.categoryId)?.label} {signedPoints(dip.delta!)}</span>
          )}
        </aside>
      )}
    </>
  );
}

function PeriodRhythmRow({
  item,
  reason,
  onOpen
}: {
  item: SurveyPeriodRhythm;
  reason?: string;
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
        <strong>{item.rhythm.title}</strong>
        <CategoryHealthBadge
          score={item.score}
          displayScore={item.score}
          appearance="rounded"
          className="weekly-review__period-score"
          accessibleLabel={item.score === null ? 'Unscored' : `${Math.round(item.score)} points`}
        />
        <span className="weekly-review__period-chevron" aria-hidden="true">›</span>
      </button>
      {reason && <p className="weekly-review__worth-reason">{reason}</p>}
    </li>
  );
}

function PeriodRhythmList({
  rhythms,
  worthALook,
  periodLabel,
  scope,
  onScopeChange,
  onOpen
}: {
  rhythms: readonly SurveyPeriodRhythm[];
  worthALook: readonly SurveyWorthALook[];
  periodLabel: string;
  scope: SurveyReviewScope;
  onScopeChange: (scope: SurveyReviewScope) => void;
  onOpen: (item: SurveyPeriodRhythm, event: MouseEvent<HTMLButtonElement>) => void;
}) {
  return (
    <>
      {worthALook.length > 0 && (
        <section className="weekly-review__section weekly-review__worth" aria-labelledby="weekly-review-worth-title">
          <h2 id="weekly-review-worth-title">Worth a look</h2>
          <ul className="weekly-review__period-list">
            {worthALook.map(({ item, missedCount, closedCount }) => (
              <PeriodRhythmRow
                key={item.rhythm.id}
                item={item}
                reason={`Missed ${missedCount} of ${closedCount} closed opportunities.`}
                onOpen={onOpen}
              />
            ))}
          </ul>
        </section>
      )}
      <section className="weekly-review__section weekly-review__period-rhythms" aria-labelledby="weekly-review-rhythms-title">
        <header className="weekly-review__period-heading">
          <div>
            <h2 id="weekly-review-rhythms-title">Rhythms</h2>
            <p>{periodLabel}</p>
          </div>
          <SegmentedTabs
            tabs={periodTabs}
            selectedTabId={scope}
            ariaLabel="Rhythm review period"
            onChange={onScopeChange}
            variant="compact"
          />
        </header>
        {rhythms.length === 0
          ? <p className="weekly-review__empty">No saved Rhythms with eligible occurrences in this period.</p>
          : (
            <ul className="weekly-review__period-list">
              {rhythms.map(item => (
                <PeriodRhythmRow key={item.rhythm.id} item={item} onOpen={onOpen} />
              ))}
            </ul>
          )}
      </section>
    </>
  );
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
  onOpenDetails,
  onLogMoment
}: {
  occurrence: WeeklyReviewOccurrence;
  onOpenDetails: (occurrence: WeeklyReviewOccurrence, event: MouseEvent<HTMLButtonElement>) => void;
  onLogMoment: (occurrence: WeeklyReviewOccurrence, event: MouseEvent<HTMLButtonElement>) => void;
}) {
  const key = `${occurrence.rhythmId}:${occurrence.date}`;
  return (
    <li className="weekly-review__occurrence" data-weekly-review-key={key}>
      <button
        type="button"
        className="weekly-review__occurrence-details"
        data-weekly-review-details={key}
        aria-label={`${occurrence.rhythmTitle}, ${monthDay(occurrence.date, true)}`}
        onClick={event => onOpenDetails(occurrence, event)}
      >
        <span className="weekly-review__occurrence-title">{occurrence.rhythmTitle}</span>
        <span className="weekly-review__occurrence-date">{monthDay(occurrence.date, true)}</span>
        {occurrence.completionDate && occurrence.completionDate !== occurrence.date && (
          <span className="weekly-review__completion-date">Tended {monthDay(occurrence.completionDate)}</span>
        )}
        <PersonLine occurrence={occurrence} />
      </button>
      {occurrence.status === 'missed' && (
        <button
          type="button"
          className="btn mini ghost weekly-review__log"
          data-weekly-review-log={key}
          aria-label={`Log a moment for ${occurrence.rhythmTitle}, ${monthDay(occurrence.date, true)}`}
          onClick={event => onLogMoment(occurrence, event)}
        >
          Log a moment
        </button>
      )}
    </li>
  );
}

function OccurrenceSection({
  title,
  status,
  occurrences,
  onOpenDetails,
  onLogMoment
}: {
  title: string;
  status: 'tended' | 'missed' | 'open';
  occurrences: readonly WeeklyReviewOccurrence[];
  onOpenDetails: (occurrence: WeeklyReviewOccurrence, event: MouseEvent<HTMLButtonElement>) => void;
  onLogMoment: (occurrence: WeeklyReviewOccurrence, event: MouseEvent<HTMLButtonElement>) => void;
}) {
  const headingId = `weekly-review-${status}-heading`;
  return (
    <section
      className={`weekly-review__section weekly-review__section--${status}`}
      aria-labelledby={headingId}
      {...(status === 'missed' ? { id: 'weekly-review-missed-section' } : {})}
    >
      <h2 id={headingId} tabIndex={status === 'missed' ? -1 : undefined}>
        <span>{title}</span>
        <span className="weekly-review__count" aria-label={`${occurrences.length} occurrences`}>
          {occurrences.length}
        </span>
      </h2>
      {occurrences.length === 0
        ? <p className="weekly-review__empty">No {title.toLowerCase()} occurrences this week.</p>
        : (
          <ul className="weekly-review__list">
            {occurrences.map(occurrence => (
              <OccurrenceRow
                key={`${occurrence.rhythmId}:${occurrence.date}`}
                occurrence={occurrence}
                onOpenDetails={onOpenDetails}
                onLogMoment={onLogMoment}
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
  categoryScores,
  categoryIds,
  periodRhythms,
  worthALook,
  periodLabel,
  selectedWeekLabel,
  scope,
  onScopeChange,
  onWeekChange,
  onOpenDetails,
  onLogMoment,
  onOpenFullDetails,
  onEditRhythm
}: {
  selection: WeeklyReviewSelection;
  currentWeekStartDate: string;
  categoryScores: readonly ReviewCategoryScore[];
  categoryIds: readonly (typeof areas)[number]['id'][];
  periodRhythms: readonly SurveyPeriodRhythm[];
  worthALook: readonly SurveyWorthALook[];
  periodLabel: string;
  selectedWeekLabel: string;
  scope: SurveyReviewScope;
  onScopeChange: (scope: SurveyReviewScope) => void;
  onWeekChange: (weekStartDate: string) => void;
  onOpenDetails: (occurrence: WeeklyReviewOccurrence, event: MouseEvent<HTMLButtonElement>) => void;
  onLogMoment: (occurrence: WeeklyReviewOccurrence, event: MouseEvent<HTMLButtonElement>) => void;
  onOpenFullDetails: (item: SurveyPeriodRhythm, event: MouseEvent<HTMLButtonElement>) => void;
  onEditRhythm: (
    item: SurveyPeriodRhythm,
    event: MouseEvent<HTMLButtonElement>,
    returnFocusElement: HTMLButtonElement | null
  ) => void;
}) {
  const [selectedPeriodRhythm, setSelectedPeriodRhythm] = useState<SurveyPeriodRhythm | null>(null);
  const periodOpener = useRef<HTMLButtonElement | null>(null);
  const followThrough = selection.followThroughPercent === null
    ? null
    : formatHealthPercentResult(selection.followThroughPercent);

  return (
    <main className="weekly-review" aria-labelledby="weekly-review-title">
      <h1 className="sr-only" id="weekly-review-title">Review</h1>
      <section className="weekly-review__summary-card" aria-label="Weekly summary">
        <nav className="weekly-review__week-nav" aria-label="Review week">
          <button
            type="button"
            className="weekly-review__week-button"
            aria-label="Previous week"
            onClick={() => onWeekChange(addCalendarDays(selection.weekStartDate, -7))}
          >
            <span aria-hidden="true">‹</span>
          </button>
          <p aria-live="polite" className="weekly-review__week-range">
            {weekRangeLabel(selection.weekStartDate, selection.weekEndDate)}
            <span>{relativeWeekLabel(selection.weekStartDate, currentWeekStartDate)}</span>
          </p>
          <button
            type="button"
            className="weekly-review__week-button"
            aria-label="Next week"
            disabled={selection.weekStartDate >= currentWeekStartDate}
            onClick={() => onWeekChange(addCalendarDays(selection.weekStartDate, 7))}
          >
            <span aria-hidden="true">›</span>
          </button>
        </nav>
        <div className="weekly-review__summary-metrics">
          <div className="weekly-review__metric weekly-review__metric--tended">
            <span>Tended</span>
            <strong>{selection.tended.length}</strong>
            <small>of {selection.tended.length + selection.missed.length + selection.open.length} scheduled</small>
          </div>
          <a
            className="weekly-review__metric weekly-review__metric--missed"
            href="#weekly-review-missed-heading"
            aria-label={`Show ${selection.missed.length} missed occurrences`}
          >
            <span>Missed</span>
            <strong>{selection.missed.length}</strong>
          </a>
        </div>
        {selection.open.length > 0 && (
          <p className="weekly-review__open-count">
            {selection.open.length} still open
          </p>
        )}
        {followThrough && (
          <p className="weekly-review__follow-through">
            Weekly follow-through <strong>
              {followThrough.operator}{followThrough.value}%
            </strong>
          </p>
        )}
      </section>
      <CategoryScoreGrid
        scores={categoryScores}
        categoryIds={categoryIds}
        weekLabel={selectedWeekLabel}
      />
      <PeriodRhythmList
        rhythms={periodRhythms}
        worthALook={worthALook}
        periodLabel={periodLabel}
        scope={scope}
        onScopeChange={onScopeChange}
        onOpen={(item, event) => {
          periodOpener.current = event.currentTarget;
          setSelectedPeriodRhythm(item);
        }}
      />
      <SurveyRhythmPeriodSheet
        item={selectedPeriodRhythm}
        periodLabel={periodLabel}
        onClose={() => {
          setSelectedPeriodRhythm(null);
          requestAnimationFrame(() => periodOpener.current?.focus());
        }}
        onOpenFullDetails={event => {
          if (!selectedPeriodRhythm) return;
          onOpenFullDetails(selectedPeriodRhythm, event);
        }}
        onEditRhythm={event => {
          if (!selectedPeriodRhythm) return;
          const item = selectedPeriodRhythm;
          setSelectedPeriodRhythm(null);
          onEditRhythm(item, event, periodOpener.current);
        }}
      />
      {selection.historyWarnings.length > 0 && (
        <aside className="weekly-review__history-warning" role="status" aria-label="History unavailable">
          <strong>Some history is unavailable</strong>
          <ul>
            {selection.historyWarnings.map((warning, index) => (
              <li key={`${warning.rhythmId}:${warning.reason}:${index}`}>
                {warning.rhythmTitle}: {warning.reason}
              </li>
            ))}
          </ul>
          <p>Unavailable occurrences are not counted as missed.</p>
        </aside>
      )}
      {selection.tended.length === 0
        && selection.missed.length === 0
        && selection.open.length === 0
        && selection.historyWarnings.length === 0 && (
          <p className="weekly-review__no-occurrences">No eligible Rhythm occurrences this week.</p>
        )}
      <div className="weekly-review__sections">
        <OccurrenceSection
          title="Tended"
          status="tended"
          occurrences={selection.tended}
          onOpenDetails={onOpenDetails}
          onLogMoment={onLogMoment}
        />
        <OccurrenceSection
          title="Missed"
          status="missed"
          occurrences={selection.missed}
          onOpenDetails={onOpenDetails}
          onLogMoment={onLogMoment}
        />
        <OccurrenceSection
          title="Still open"
          status="open"
          occurrences={selection.open}
          onOpenDetails={onOpenDetails}
          onLogMoment={onLogMoment}
        />
      </div>
    </main>
  );
}
