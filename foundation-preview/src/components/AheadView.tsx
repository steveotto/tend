import { useState } from 'react';
import type { MouseEvent } from 'react';
import type { AheadHistoryWarning, AheadRangeId, AheadRhythmPlan, AheadSelection } from '../domain/ahead.ts';
import type { PersonPreview, RhythmPreview } from '../domain/preview-data.ts';
import { SegmentedTabs } from './SegmentedTabs.tsx';

const aheadRanges = [
  { id: 'four-weeks', label: 'Next 4 weeks', tabId: 'ahead-range-four-weeks', panelId: 'ahead-plans' },
  { id: 'three-months', label: 'Next 3 months', tabId: 'ahead-range-three-months', panelId: 'ahead-plans' },
  { id: 'one-year', label: 'Next year', tabId: 'ahead-range-one-year', panelId: 'ahead-plans' }
] as const;

function dateParts(value: string) {
  const [year, month, day] = value.split('-').map(Number);
  return { year: year!, month: month!, day: day! };
}

function rangeLabel(startDate: string, endDate: string): string {
  const start = dateParts(startDate);
  const end = dateParts(endDate);
  const monthLabel = (month: number) => new Intl.DateTimeFormat(undefined, {
    month: 'short',
    timeZone: 'UTC'
  }).format(new Date(Date.UTC(2020, month - 1, 1)));
  if (start.year === end.year && start.month === end.month) {
    return `${monthLabel(start.month)} ${start.day}–${end.day}, ${end.year}`;
  }
  if (start.year === end.year) {
    return `${monthLabel(start.month)} ${start.day} – ${monthLabel(end.month)} ${end.day}, ${end.year}`;
  }
  return `${monthLabel(start.month)} ${start.day}, ${start.year} – ${monthLabel(end.month)} ${end.day}, ${end.year}`;
}

function formatPlanningDate(value: string): string {
  const { year, month, day } = dateParts(value);
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC'
  }).format(new Date(Date.UTC(year, month - 1, day, 12)));
}

function HistoryWarning({ warning }: { warning: AheadHistoryWarning }) {
  return <li key={`${warning.rhythmId}:${warning.reason}`}>{warning.rhythmTitle}: {warning.reason}</li>;
}

function RhythmPlan({
  plan,
  onOpenDetails,
  onEditRhythm,
  onPersonSelect
}: {
  plan: AheadRhythmPlan;
  onOpenDetails: (rhythmId: string, event: MouseEvent<HTMLButtonElement>) => void;
  onEditRhythm: (rhythm: RhythmPreview, event: MouseEvent<HTMLButtonElement>) => void;
  onPersonSelect: (personId: PersonPreview['id']) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const occurrences = showAll ? plan.occurrences : plan.occurrences.slice(0, 1);
  const laterCount = Math.max(0, plan.occurrences.length - 1);
  return (
    <article className="ahead-view__plan" data-ahead-rhythm={plan.rhythm.id}>
      <header className="ahead-view__plan-heading">
        <button
          type="button"
          className="ahead-view__rhythm-title"
          aria-label={`Open ${plan.rhythm.title} details`}
          onClick={event => onOpenDetails(plan.rhythm.id, event)}
        >
          {plan.rhythm.title}
        </button>
        <button
          type="button"
          className="btn mini ghost ahead-view__edit"
          aria-label={`Edit ${plan.rhythm.title}`}
          onClick={event => onEditRhythm(plan.rhythm, event)}
        >
          Edit
        </button>
      </header>
      {(plan.people.length > 0 || plan.unresolvedPersonCount > 0) && (
        <div className="ahead-view__people">
          {plan.people.map((person, index) => (
            <span key={person.id}>
              {index > 0 && ', '}
              <button type="button" onClick={() => onPersonSelect(person.id)}>{person.displayName}</button>
            </span>
          ))}
          {plan.unresolvedPersonCount > 0 && (
            <span className="ahead-view__unresolved">
              {plan.people.length > 0 ? ' · ' : ''}
              {plan.unresolvedPersonCount} associated {plan.unresolvedPersonCount === 1 ? 'Person' : 'People'} unavailable
            </span>
          )}
        </div>
      )}
      {plan.unavailableReason ? (
        <p className="ahead-view__unavailable">
          Schedule history is unavailable; no specific planning date can be shown.
        </p>
      ) : (
        <>
          <ul className="ahead-view__occurrences">
            {occurrences.map(occurrence => (
              <li key={occurrence.date}>
                <button
                  type="button"
                  className="ahead-view__occurrence"
                  aria-label={`Open ${plan.rhythm.title} details for ${occurrence.periodLabel}`}
                  onClick={event => onOpenDetails(plan.rhythm.id, event)}
                >
                  <span>{occurrence.periodLabel}</span>
                  {occurrence.periodLabel !== formatPlanningDate(occurrence.date)
                    && <small>{formatPlanningDate(occurrence.date)}</small>}
                </button>
                <span className={`ahead-view__planning${occurrence.isReady ? ' ahead-view__planning--ready' : ''}`}>
                  {occurrence.isReady
                    ? 'Ready to plan'
                    : occurrence.planningStartDate
                      ? `Start planning ${formatPlanningDate(occurrence.planningStartDate)}`
                      : 'Planning is off'}
                </span>
              </li>
            ))}
          </ul>
          {laterCount > 0 && (
            <button
              type="button"
              className="ahead-view__more"
              aria-expanded={showAll}
              onClick={() => setShowAll(value => !value)}
            >
              {showAll ? 'Show next occurrence only' : `Show ${laterCount} later ${laterCount === 1 ? 'occurrence' : 'occurrences'}`}
            </button>
          )}
        </>
      )}
    </article>
  );
}

function PlanSection({
  title,
  group,
  plans,
  onOpenDetails,
  onEditRhythm,
  onPersonSelect
}: {
  title: string;
  group: 'ready' | 'later';
  plans: readonly AheadRhythmPlan[];
  onOpenDetails: (rhythmId: string, event: MouseEvent<HTMLButtonElement>) => void;
  onEditRhythm: (rhythm: RhythmPreview, event: MouseEvent<HTMLButtonElement>) => void;
  onPersonSelect: (personId: PersonPreview['id']) => void;
}) {
  const headingId = `ahead-${group}-heading`;
  return (
    <section className={`weekly-review__section ahead-view__section ahead-view__section--${group}`}
      aria-labelledby={headingId}>
      <h2 id={headingId}>
        <span>{title}</span>
        <span className="weekly-review__count" aria-label={`${plans.length} Rhythms`}>{plans.length}</span>
      </h2>
      {plans.length === 0
        ? <p className="weekly-review__empty">No Rhythms in this time range.</p>
        : <div className="ahead-view__plans">
            {plans.map(plan => (
              <RhythmPlan
                key={plan.rhythm.id}
                plan={plan}
                onOpenDetails={onOpenDetails}
                onEditRhythm={onEditRhythm}
                onPersonSelect={onPersonSelect}
              />
            ))}
          </div>}
    </section>
  );
}

export function AheadView({
  selection,
  range,
  onRangeChange,
  onOpenDetails,
  onEditRhythm,
  onPersonSelect
}: {
  selection: AheadSelection;
  range: AheadRangeId;
  onRangeChange: (range: AheadRangeId) => void;
  onOpenDetails: (rhythmId: string, event: MouseEvent<HTMLButtonElement>) => void;
  onEditRhythm: (rhythm: RhythmPreview, event: MouseEvent<HTMLButtonElement>) => void;
  onPersonSelect: (personId: PersonPreview['id']) => void;
}) {
  const todayDate = selection.firstDate;
  return (
    <main className="weekly-review ahead-view" aria-labelledby="ahead-title">
      <header className="weekly-review__heading">
        <p className="weekly-review__eyebrow">Survey</p>
        <h1 id="ahead-title" tabIndex={-1}>Ahead</h1>
      </header>
      <div className="ahead-view__range-controls">
        <SegmentedTabs
          tabs={aheadRanges}
          selectedTabId={range}
          ariaLabel="Ahead time range"
          onChange={onRangeChange}
          variant="compact"
        />
        <p className="ahead-view__range-label" aria-live="polite">
          {rangeLabel(todayDate, selection.lastDate)}
        </p>
      </div>
      {selection.historyWarnings.length > 0 && (
        <aside className="weekly-review__history-warning" role="status" aria-label="Schedule history unavailable">
          <strong>Some schedule history is unavailable</strong>
          <ul>
            {selection.historyWarnings.map(warning => (
              <HistoryWarning
                key={`${warning.rhythmId}:${warning.reason}`}
                warning={warning}
              />
            ))}
          </ul>
          <p>These Rhythms remain in Coming later without an assumed planning date.</p>
        </aside>
      )}
      <div className="weekly-review__sections ahead-view__sections" id="ahead-plans">
        <PlanSection
          title="Ready to plan"
          group="ready"
          plans={selection.readyToPlan}
          onOpenDetails={onOpenDetails}
          onEditRhythm={onEditRhythm}
          onPersonSelect={onPersonSelect}
        />
        <PlanSection
          title="Coming later"
          group="later"
          plans={selection.comingLater}
          onOpenDetails={onOpenDetails}
          onEditRhythm={onEditRhythm}
          onPersonSelect={onPersonSelect}
        />
      </div>
    </main>
  );
}
