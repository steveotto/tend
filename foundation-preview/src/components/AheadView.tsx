import { useState } from 'react';
import type { MouseEvent } from 'react';
import type { PersonPreview, RhythmPreview } from '../domain/preview-data.ts';
import { areas } from '../domain/preview-data.ts';
import type { SurveyAheadGroupId, SurveyAheadItem, SurveyAheadSelection } from '../domain/survey-ahead.ts';
import { rhythmScheduleSummary } from '../domain/rhythm-schedule.ts';
import { localDateInTimeZone } from '../domain/rhythm-occurrences.ts';
import { isRhythmPriorityActiveOnDate } from '../domain/rhythm-priority.ts';
import type { RhythmPriorityPeriod } from '../domain/rhythm-priority.ts';
import { AreaIcon } from './AreaIcon.tsx';
import { RhythmPriorityAction } from './RhythmPriorityAction.tsx';

function dateParts(value: string) {
  const [year, month, day] = value.split('-').map(Number);
  return { year: year!, month: month!, day: day! };
}

function formatDate(value: string, options: Intl.DateTimeFormatOptions = {}): string {
  const { year, month, day } = dateParts(value);
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
    ...options
  }).format(new Date(Date.UTC(year, month - 1, day, 12)));
}

function relativeDay(value: string, currentDate: string): string {
  if (value === currentDate) return 'Today';
  const tomorrow = new Date(`${currentDate}T12:00:00Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  if (value === tomorrow.toISOString().slice(0, 10)) return 'Tomorrow';
  return formatDate(value, { weekday: 'short' });
}

function isDailyRhythm(item: SurveyAheadItem): boolean {
  return item.kind === 'rhythm' && (
    item.schedule?.frequency === 'daily'
    || item.schedule?.frequency === 'custom'
      && item.schedule.unit === 'days'
      && item.schedule.interval === 1
  );
}

function isBroadSchedule(item: SurveyAheadItem): boolean {
  const schedule = item.schedule;
  return Boolean(schedule && (
    schedule.frequency === 'monthly'
    || schedule.frequency === 'quarterly'
    || schedule.frequency === 'yearly'
    || schedule.frequency === 'custom' && (schedule.unit === 'months' || schedule.unit === 'years')
  ));
}

function priorityAction(
  item: SurveyAheadItem,
  evaluationInstant: Date,
  localTimeZone: string,
  onPrioritize: (rhythmId: string, period: RhythmPriorityPeriod) => string | null,
  onRemove: (rhythmId: string) => string | null
) {
  if (!item.rhythm || !item.schedule) return null;
  const timeZone = item.rhythm.scoring?.timeZone
    ?? item.rhythm.createdTimeZone
    ?? localTimeZone;
  return (
    <RhythmPriorityAction
      rhythm={item.rhythm}
      schedule={item.schedule}
      occurrenceDate={item.date}
      currentDate={localDateInTimeZone(evaluationInstant, timeZone)}
      onPrioritize={period => onPrioritize(item.rhythm!.id, period)}
      onRemove={onRemove}
    />
  );
}

type ThisWeekRowData = {
  id: string;
  item: SurveyAheadItem;
  occurrences: readonly SurveyAheadItem[];
  expandable: boolean;
};

function groupThisWeek(items: readonly SurveyAheadItem[]): ThisWeekRowData[] {
  const groups = new Map<string, ThisWeekRowData>();
  for (const item of items) {
    const rhythmId = item.rhythm?.id;
    const prayerId = item.prayerRequest?.id;
    const expandable = isDailyRhythm(item) || item.kind === 'prayer';
    const id = isDailyRhythm(item) && rhythmId
      ? `daily:${rhythmId}`
      : item.kind === 'prayer' && prayerId
        ? `prayer:${prayerId}`
        : item.id;
    const current = groups.get(id);
    if (current) {
      groups.set(id, { ...current, occurrences: [...current.occurrences, item] });
    } else {
      groups.set(id, { id, item, occurrences: [item], expandable });
    }
  }
  return [...groups.values()].sort((left, right) =>
    left.occurrences[0]!.date.localeCompare(right.occurrences[0]!.date)
    || left.item.title.localeCompare(right.item.title)
  );
}

function ItemTitle({
  item,
  onOpenDetails
}: {
  item: SurveyAheadItem;
  onOpenDetails: (rhythmId: string, event: MouseEvent<HTMLButtonElement>) => void;
}) {
  const category = item.rhythm?.categoryIds
    ?.map(id => areas.find(candidate => candidate.id === id))
    .find(Boolean);
  if (!item.rhythm) return <strong className="ahead-view__item-title">{item.title}</strong>;
  return (
    <button
      type="button"
      className="ahead-view__item-title"
      aria-label={`Open ${item.title} details`}
      onClick={event => onOpenDetails(item.rhythm!.id, event)}
    >
      {category && <AreaIcon id={category.id} />}
      {item.title}
    </button>
  );
}

function ItemRow({
  item,
  currentDate,
  group,
  onOpenDetails,
  onEditRhythm,
  onPersonSelect,
  evaluationInstant,
  localTimeZone,
  onPrioritize,
  onRemovePriority
}: {
  item: SurveyAheadItem;
  currentDate: string;
  group: SurveyAheadGroupId;
  onOpenDetails: (rhythmId: string, event: MouseEvent<HTMLButtonElement>) => void;
  onEditRhythm: (rhythm: RhythmPreview, event: MouseEvent<HTMLButtonElement>) => void;
  onPersonSelect: (personId: PersonPreview['id']) => void;
  evaluationInstant: Date;
  localTimeZone: string;
  onPrioritize: (rhythmId: string, period: RhythmPriorityPeriod) => string | null;
  onRemovePriority: (rhythmId: string) => string | null;
}) {
  const categories = areas.filter(candidate => item.rhythm?.categoryIds?.includes(candidate.id));
  const dateContext = item.rhythm && item.schedule
    ? rhythmScheduleSummary(item.schedule).replace(/\.$/, '')
    : item.kind === 'prayer'
      ? 'Prayer'
      : item.kind === 'information'
        ? item.periodLabel
        : '';
  const dueLabel = group === 'later' && isBroadSchedule(item)
    ? item.periodLabel
    : group === 'plan'
      ? formatDate(item.date, { weekday: 'short' })
      : relativeDay(item.date, currentDate);

  return (
    <li className={`ahead-view__item ahead-view__item--${group}${item.rhythm
      && isRhythmPriorityActiveOnDate(item.rhythm.priority, item.date)
      ? ' ahead-view__item--prioritized'
      : ''}`}>
      <div className="ahead-view__item-main">
        <div className="ahead-view__item-title-line">
          <ItemTitle item={item} onOpenDetails={onOpenDetails} />
          <span className="ahead-view__due-day">{dueLabel}</span>
        </div>
        <div className="ahead-view__item-context">
          {categories.map(category => (
            <span className="ahead-view__category-context" key={category.id}>
              <AreaIcon id={category.id} />
              {category.label}
            </span>
          ))}
          {dateContext && <span className="ahead-view__schedule-context">{dateContext}</span>}
          {item.person && (
            <button type="button" onClick={() => onPersonSelect(item.person!.id)}>
              {item.person.displayName}
            </button>
          )}
          {group === 'plan' && item.prepareOnDate && item.prepareOnDate > currentDate && (
            <span>Preparation opens {formatDate(item.prepareOnDate)}</span>
          )}
        </div>
      </div>
      {item.rhythm && (
        <div className="ahead-view__item-actions">
          {priorityAction(
            item,
            evaluationInstant,
            localTimeZone,
            onPrioritize,
            onRemovePriority
          )}
          {group === 'plan' && item.readyToPrepare && <span className="ahead-view__prepare">Prepare</span>}
          {group === 'plan' && (
            <button
              type="button"
              className="btn mini ghost ahead-view__edit"
              aria-label={`Edit Rhythm ${item.title}`}
              onClick={event => onEditRhythm(item.rhythm!, event)}
            >
              Edit Rhythm
            </button>
          )}
        </div>
      )}
    </li>
  );
}

function ThisWeekRow({
  row,
  selection,
  onOpenDetails,
  onEditRhythm,
  onPersonSelect,
  evaluationInstant,
  localTimeZone,
  onPrioritize,
  onRemovePriority
}: {
  row: ThisWeekRowData;
  selection: SurveyAheadSelection;
  onOpenDetails: (rhythmId: string, event: MouseEvent<HTMLButtonElement>) => void;
  onEditRhythm: (rhythm: RhythmPreview, event: MouseEvent<HTMLButtonElement>) => void;
  onPersonSelect: (personId: PersonPreview['id']) => void;
  evaluationInstant: Date;
  localTimeZone: string;
  onPrioritize: (rhythmId: string, period: RhythmPriorityPeriod) => string | null;
  onRemovePriority: (rhythmId: string) => string | null;
}) {
  const [expanded, setExpanded] = useState(false);
  if (!row.expandable) {
    return (
      <ItemRow
        item={row.item}
        currentDate={selection.currentDate}
        group="this-week"
        onOpenDetails={onOpenDetails}
        onEditRhythm={onEditRhythm}
        onPersonSelect={onPersonSelect}
        evaluationInstant={evaluationInstant}
        localTimeZone={localTimeZone}
        onPrioritize={onPrioritize}
        onRemovePriority={onRemovePriority}
      />
    );
  }
  const count = row.occurrences.length;
  const firstDate = row.occurrences[0]!.date;
  const lastDate = row.occurrences.at(-1)!.date;
  const span = firstDate === lastDate
    ? formatDate(firstDate, { weekday: 'long' })
    : `${formatDate(firstDate)}–${formatDate(lastDate)}`;

  return (
    <li className={`ahead-view__item ahead-view__item--routine${row.item.rhythm
      && isRhythmPriorityActiveOnDate(row.item.rhythm.priority, row.item.date)
      ? ' ahead-view__item--prioritized'
      : ''}`}>
      <div className="ahead-view__item-main">
        <div className="ahead-view__item-title-line">
          <ItemTitle item={row.item} onOpenDetails={onOpenDetails} />
          <span className="ahead-view__routine-range">{span}</span>
        </div>
        <div className="ahead-view__item-context">
          {row.item.kind === 'rhythm' ? 'Daily Rhythm' : 'Scheduled prayer'}
        </div>
      </div>
      <div className="ahead-view__item-actions">
        {priorityAction(
          row.item,
          evaluationInstant,
          localTimeZone,
          onPrioritize,
          onRemovePriority
        )}
        <button
          type="button"
          className="ahead-view__routine-toggle"
          aria-expanded={expanded}
          aria-label={`${expanded ? 'Hide' : 'Show'} ${count} dates for ${row.item.title}`}
          onClick={() => setExpanded(value => !value)}
        >
          {count} {count === 1 ? 'date' : 'dates'}
          <span aria-hidden="true">{expanded ? '−' : '+'}</span>
        </button>
      </div>
      {expanded && (
        <ul className="ahead-view__routine-dates">
          {row.occurrences.map(item => (
            <li key={item.id}>
              <span>{formatDate(item.date, { weekday: 'long' })}</span>
              <span>{relativeDay(item.date, selection.currentDate)}</span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function AheadSection({
  title,
  group,
  items,
  selection,
  onOpenDetails,
  onEditRhythm,
  onPersonSelect,
  evaluationInstant,
  localTimeZone,
  onPrioritize,
  onRemovePriority
}: {
  title: string;
  group: SurveyAheadGroupId;
  items: readonly SurveyAheadItem[];
  selection: SurveyAheadSelection;
  onOpenDetails: (rhythmId: string, event: MouseEvent<HTMLButtonElement>) => void;
  onEditRhythm: (rhythm: RhythmPreview, event: MouseEvent<HTMLButtonElement>) => void;
  onPersonSelect: (personId: PersonPreview['id']) => void;
  evaluationInstant: Date;
  localTimeZone: string;
  onPrioritize: (rhythmId: string, period: RhythmPriorityPeriod) => string | null;
  onRemovePriority: (rhythmId: string) => string | null;
}) {
  const [showAll, setShowAll] = useState(false);
  const isLater = group === 'later';
  const visibleItems = isLater && !showAll ? items.slice(0, 3) : items;
  const hiddenCount = Math.max(0, items.length - visibleItems.length);
  const thisWeekRows = group === 'this-week' ? groupThisWeek(items) : [];
  const emptyMessage = group === 'this-week'
    ? 'No dated commitments due this week.'
    : group === 'plan'
      ? 'No upcoming Rhythms to prepare in the next six weeks.'
      : 'No later Rhythm occurrences this year.';
  return (
    <section className="weekly-review__section ahead-view__section" aria-labelledby={`ahead-${group}-heading`}>
      <h2 id={`ahead-${group}-heading`}>
        <span>{title}</span>
        <span className="weekly-review__count" aria-label={`${items.length} items`}>{items.length}</span>
      </h2>
      {items.length === 0
        ? <p className="weekly-review__empty">{emptyMessage}</p>
        : group === 'this-week'
          ? (
            <ul className="ahead-view__items">
              {thisWeekRows.map(row => (
                <ThisWeekRow
                  key={row.id}
                  row={row}
                  selection={selection}
                  onOpenDetails={onOpenDetails}
                  onEditRhythm={onEditRhythm}
                  onPersonSelect={onPersonSelect}
                  evaluationInstant={evaluationInstant}
                  localTimeZone={localTimeZone}
                  onPrioritize={onPrioritize}
                  onRemovePriority={onRemovePriority}
                />
              ))}
            </ul>
          )
          : (
            <ul className="ahead-view__items">
              {visibleItems.map(item => (
                <ItemRow
                  key={item.id}
                  item={item}
                  currentDate={selection.currentDate}
                  group={group}
                  onOpenDetails={onOpenDetails}
                  onEditRhythm={onEditRhythm}
                  onPersonSelect={onPersonSelect}
                  evaluationInstant={evaluationInstant}
                  localTimeZone={localTimeZone}
                  onPrioritize={onPrioritize}
                  onRemovePriority={onRemovePriority}
                />
              ))}
            </ul>
          )}
      {isLater && items.length > 3 && (
        <button
          type="button"
          className="ahead-view__show-more"
          aria-expanded={showAll}
          onClick={() => setShowAll(value => !value)}
        >
          {showAll ? 'Show less' : `Show ${hiddenCount} more Rhythms`}
        </button>
      )}
    </section>
  );
}

export function AheadView({
  selection,
  onOpenDetails,
  onEditRhythm,
  onPersonSelect,
  evaluationInstant,
  localTimeZone,
  onPrioritize,
  onRemovePriority
}: {
  selection: SurveyAheadSelection;
  onOpenDetails: (rhythmId: string, event: MouseEvent<HTMLButtonElement>) => void;
  onEditRhythm: (rhythm: RhythmPreview, event: MouseEvent<HTMLButtonElement>) => void;
  onPersonSelect: (personId: PersonPreview['id']) => void;
  evaluationInstant: Date;
  localTimeZone: string;
  onPrioritize: (rhythmId: string, period: RhythmPriorityPeriod) => string | null;
  onRemovePriority: (rhythmId: string) => string | null;
}) {
  return (
    <main className="weekly-review ahead-view" aria-labelledby="ahead-title">
      <h1 className="sr-only" id="ahead-title">Ahead</h1>
      <div className="weekly-review__sections ahead-view__sections">
        <AheadSection
          title="This week"
          group="this-week"
          items={selection.thisWeek}
          selection={selection}
          onOpenDetails={onOpenDetails}
          onEditRhythm={onEditRhythm}
          onPersonSelect={onPersonSelect}
          evaluationInstant={evaluationInstant}
          localTimeZone={localTimeZone}
          onPrioritize={onPrioritize}
          onRemovePriority={onRemovePriority}
        />
        <AheadSection
          title="Coming up · Time to plan"
          group="plan"
          items={selection.timeToPlan}
          selection={selection}
          onOpenDetails={onOpenDetails}
          onEditRhythm={onEditRhythm}
          onPersonSelect={onPersonSelect}
          evaluationInstant={evaluationInstant}
          localTimeZone={localTimeZone}
          onPrioritize={onPrioritize}
          onRemovePriority={onRemovePriority}
        />
        <AheadSection
          title="Later this year"
          group="later"
          items={selection.laterThisYear}
          selection={selection}
          onOpenDetails={onOpenDetails}
          onEditRhythm={onEditRhythm}
          onPersonSelect={onPersonSelect}
          evaluationInstant={evaluationInstant}
          localTimeZone={localTimeZone}
          onPrioritize={onPrioritize}
          onRemovePriority={onRemovePriority}
        />
      </div>
    </main>
  );
}
