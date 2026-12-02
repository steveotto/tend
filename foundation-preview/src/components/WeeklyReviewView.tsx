import type { MouseEvent } from 'react';
import { addCalendarDays } from '../domain/rhythm-scoring.ts';
import type {
  WeeklyReviewOccurrence,
  WeeklyReviewSelection
} from '../domain/weekly-review.ts';
import { formatHealthPercentResult } from '../domain/score-display.ts';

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
    <section className={`weekly-review__section weekly-review__section--${status}`} aria-labelledby={headingId}>
      <h2 id={headingId}>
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
  onWeekChange,
  onOpenDetails,
  onLogMoment
}: {
  selection: WeeklyReviewSelection;
  currentWeekStartDate: string;
  onWeekChange: (weekStartDate: string) => void;
  onOpenDetails: (occurrence: WeeklyReviewOccurrence, event: MouseEvent<HTMLButtonElement>) => void;
  onLogMoment: (occurrence: WeeklyReviewOccurrence, event: MouseEvent<HTMLButtonElement>) => void;
}) {
  const followThrough = selection.followThroughPercent === null
    ? null
    : formatHealthPercentResult(selection.followThroughPercent);

  return (
    <main className="weekly-review" aria-labelledby="weekly-review-title">
      <header className="weekly-review__heading">
        <p className="weekly-review__eyebrow">Survey</p>
        <h1 id="weekly-review-title" tabIndex={-1}>Weekly Review</h1>
      </header>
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
      <section className="weekly-review__scorecard" aria-label="Weekly scorecard">
        <div className="weekly-review__metric">
          <span>Tended</span>
          <strong>{selection.tended.length}</strong>
        </div>
        <div className="weekly-review__metric">
          <span>Missed</span>
          <strong>{selection.missed.length}</strong>
        </div>
        <div className="weekly-review__metric weekly-review__metric--follow-through">
          <span>Weekly follow-through</span>
          <strong>
            {followThrough
              ? <><span aria-hidden="true">{followThrough.operator}</span>{followThrough.value}%</>
              : '—'}
          </strong>
        </div>
      </section>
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
