import { useState } from 'react';
import type { MouseEvent } from 'react';
import type { PersonPreview } from '../domain/preview-data.ts';
import type { SurveyAheadGroupId, SurveyAheadItem, SurveyAheadSelection } from '../domain/survey-ahead.ts';
import { localDateInTimeZone } from '../domain/rhythm-occurrences.ts';
import type { RhythmPriorityPeriod } from '../domain/rhythm-priority.ts';
import {
  formatRhythmPriorityDate,
  inclusivePriorityEndDate,
  isRhythmPriorityActiveOnDate
} from '../domain/rhythm-priority.ts';
import { RhythmPriorityAction } from './RhythmPriorityAction.tsx';
import { RhythmCard } from './Cards.tsx';
import { PersonPrayerCard } from './PersonPrayerCard.tsx';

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

function PlanningDateFooter({
  occurrences,
  currentDate,
  broadLabel,
  priorityPeriod
}: {
  occurrences: readonly SurveyAheadItem[];
  currentDate: string;
  broadLabel?: string;
  priorityPeriod?: RhythmPriorityPeriod;
}) {
  const [expanded, setExpanded] = useState(false);
  const distinct = [...new Map(occurrences.map(item => [item.date, item])).values()]
    .sort((left, right) => left.date.localeCompare(right.date));
  const first = broadLabel ? null : distinct[0];
  const additionalCount = Math.max(0, distinct.length - (first ? 1 : 0));
  const priorityLabel = priorityPeriod
    ? `Priority period: ${formatRhythmPriorityDate(priorityPeriod.startDate, { month: 'short', day: 'numeric' })} – ${formatRhythmPriorityDate(inclusivePriorityEndDate(priorityPeriod), { month: 'short', day: 'numeric', year: 'numeric' })}`
    : null;
  if (!first && !broadLabel && !priorityLabel) return null;
  return (
    <div className="ahead-view__planning-dates">
      {broadLabel
        ? <span className="ahead-view__broad-date">{broadLabel}</span>
        : first && (
          <>
            <span className="ahead-view__due-day">{relativeDay(first.date, currentDate)}</span>
            {additionalCount > 0 && (
              <button
                type="button"
                className="ahead-view__date-disclosure"
                aria-expanded={expanded}
                onClick={() => setExpanded(value => !value)}
              >
                +{additionalCount} {additionalCount === 1 ? 'date' : 'dates'}
              </button>
            )}
            {expanded && (
              <ul className="ahead-view__expanded-dates">
                {distinct.slice(1).map(item => (
                  <li key={item.id}>
                    <span>{relativeDay(item.date, currentDate)}</span>
                    {item.date !== currentDate && <span>{formatDate(item.date, { weekday: 'short' })}</span>}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      {priorityLabel && <span className="ahead-view__priority-period">{priorityLabel}</span>}
    </div>
  );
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

function ItemRow({
  item,
  currentDate,
  group,
  onOpenDetails,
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
  onPersonSelect: (personId: PersonPreview['id']) => void;
  evaluationInstant: Date;
  localTimeZone: string;
  onPrioritize: (rhythmId: string, period: RhythmPriorityPeriod) => string | null;
  onRemovePriority: (rhythmId: string) => string | null;
}) {
  const dueLabel = group === 'later' && isBroadSchedule(item)
    ? item.periodLabel
    : group === 'plan'
      ? formatDate(item.date, { weekday: 'short' })
      : relativeDay(item.date, currentDate);
  const activePriority = item.rhythm?.priority
    && isRhythmPriorityActiveOnDate(item.rhythm.priority, item.date)
    ? item.rhythm.priority
    : undefined;
  const headerAction = item.rhythm && item.schedule
    ? priorityAction(item, evaluationInstant, localTimeZone, onPrioritize, onRemovePriority)
    : null;

  if (item.rhythm) {
    const footer = (
      <PlanningDateFooter
        occurrences={[item]}
        currentDate={currentDate}
        {...(group === 'later' && isBroadSchedule(item) ? { broadLabel: dueLabel } : {})}
        {...(activePriority ? { priorityPeriod: activePriority } : {})}
      />
    );
    return (
      <li className="ahead-view__item">
        <RhythmCard
          variant="planning"
          rhythm={item.rhythm}
          {...(item.people ? { people: item.people } : {})}
          priorityDate={item.date}
          onPersonSelect={onPersonSelect}
          onDetails={event => onOpenDetails(item.rhythm!.id, event)}
          {...(headerAction ? { planningHeaderAction: headerAction } : {})}
          planningFooter={footer}
        />
      </li>
    );
  }
  if (item.kind === 'prayer' && item.prayerRequest) {
    const owner = item.person;
    return (
      <li className="ahead-view__item ahead-view__prayer-item">
        <PersonPrayerCard
          request={item.prayerRequest}
          {...(owner ? { owner, person: owner } : {})}
          sharedPeople={[]}
          today={currentDate}
          timeZone={localTimeZone}
          showOwner={false}
          onPray={() => undefined}
          onTransition={() => undefined}
          onEdit={() => undefined}
          planning={{
            footer: (
              <PlanningDateFooter occurrences={[item]} currentDate={currentDate} />
            )
          }}
        />
      </li>
    );
  }
  return (
    <li className={`ahead-view__item ahead-view__item--${group}`}>
      <div className="ahead-view__item-main">
        <div className="ahead-view__item-title-line">
          <strong className="ahead-view__item-title">{item.title}</strong>
          <span className="ahead-view__due-day">{dueLabel}</span>
        </div>
        {item.periodLabel && <div className="ahead-view__item-context">{item.periodLabel}</div>}
      </div>
    </li>
  );
}

function ThisWeekRow({
  row,
  selection,
  onOpenDetails,
  onPersonSelect,
  evaluationInstant,
  localTimeZone,
  onPrioritize,
  onRemovePriority
}: {
  row: ThisWeekRowData;
  selection: SurveyAheadSelection;
  onOpenDetails: (rhythmId: string, event: MouseEvent<HTMLButtonElement>) => void;
  onPersonSelect: (personId: PersonPreview['id']) => void;
  evaluationInstant: Date;
  localTimeZone: string;
  onPrioritize: (rhythmId: string, period: RhythmPriorityPeriod) => string | null;
  onRemovePriority: (rhythmId: string) => string | null;
}) {
  if (!row.expandable) {
    return (
      <ItemRow
        item={row.item}
        currentDate={selection.currentDate}
        group="this-week"
        onOpenDetails={onOpenDetails}
        onPersonSelect={onPersonSelect}
        evaluationInstant={evaluationInstant}
        localTimeZone={localTimeZone}
        onPrioritize={onPrioritize}
        onRemovePriority={onRemovePriority}
      />
    );
  }
  const firstDate = row.occurrences[0]!.date;
  const activePriority = row.item.rhythm?.priority
    && isRhythmPriorityActiveOnDate(row.item.rhythm.priority, firstDate)
    ? row.item.rhythm.priority
    : undefined;
  const headerAction = row.item.rhythm && row.item.schedule
    ? priorityAction(row.item, evaluationInstant, localTimeZone, onPrioritize, onRemovePriority)
    : null;

  return (
    <li className="ahead-view__item">
      {row.item.rhythm
        ? (
          <RhythmCard
            variant="planning"
            rhythm={row.item.rhythm}
            {...(row.item.people ? { people: row.item.people } : {})}
            priorityDate={firstDate}
            onPersonSelect={onPersonSelect}
            onDetails={event => onOpenDetails(row.item.rhythm!.id, event)}
            {...(headerAction ? { planningHeaderAction: headerAction } : {})}
            planningFooter={(
              <PlanningDateFooter
                occurrences={row.occurrences}
                currentDate={selection.currentDate}
                {...(activePriority ? { priorityPeriod: activePriority } : {})}
              />
            )}
          />
        )
        : row.item.kind === 'prayer' && row.item.prayerRequest
          ? (
            <PersonPrayerCard
              request={row.item.prayerRequest}
              {...(row.item.person ? { person: row.item.person, owner: row.item.person } : {})}
              sharedPeople={[]}
              today={selection.currentDate}
              timeZone={localTimeZone}
              showOwner={false}
              onPray={() => undefined}
              onTransition={() => undefined}
              onEdit={() => undefined}
              planning={{
                footer: (
                  <PlanningDateFooter
                    occurrences={row.occurrences}
                    currentDate={selection.currentDate}
                  />
                )
              }}
            />
          )
          : null}
    </li>
  );
}

function AheadSection({
  title,
  group,
  items,
  selection,
  onOpenDetails,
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
  onPersonSelect: (personId: PersonPreview['id']) => void;
  evaluationInstant: Date;
  localTimeZone: string;
  onPrioritize: (rhythmId: string, period: RhythmPriorityPeriod) => string | null;
  onRemovePriority: (rhythmId: string) => string | null;
}) {
  const isLater = group === 'later';
  if (items.length === 0) return null;
  const thisWeekRows = group === 'this-week' ? groupThisWeek(items) : [];
  const itemList = group === 'this-week'
    ? thisWeekRows.map(row => (
      <ThisWeekRow
        key={row.id}
        row={row}
        selection={selection}
        onOpenDetails={onOpenDetails}
        onPersonSelect={onPersonSelect}
        evaluationInstant={evaluationInstant}
        localTimeZone={localTimeZone}
        onPrioritize={onPrioritize}
        onRemovePriority={onRemovePriority}
      />
    ))
    : items.map(item => (
      <ItemRow
        key={item.id}
        item={item}
        currentDate={selection.currentDate}
        group={group}
        onOpenDetails={onOpenDetails}
        onPersonSelect={onPersonSelect}
        evaluationInstant={evaluationInstant}
        localTimeZone={localTimeZone}
        onPrioritize={onPrioritize}
        onRemovePriority={onRemovePriority}
      />
    ));
  const instruction = group === 'this-week'
    ? 'Star what you want to focus on this week.'
    : 'Star what you want to prioritize.';
  return (
    isLater
      ? (
        <details className="weekly-review__section ahead-view__section ahead-view__section--distant">
          <summary className="ahead-view__section-summary" id={`ahead-${group}-heading`}>
            <span>{title}</span>
            <span className="weekly-review__count" aria-label={`${items.length} items`}>{items.length}</span>
            <span className="ahead-view__section-chevron" aria-hidden="true" />
          </summary>
          <p className="ahead-view__instruction">{instruction}</p>
          <ul className="ahead-view__items">{itemList}</ul>
        </details>
      )
      : (
        <section className="weekly-review__section ahead-view__section" aria-labelledby={`ahead-${group}-heading`}>
          <h2 id={`ahead-${group}-heading`}>
            <span>{title}</span>
            <span className="weekly-review__count" aria-label={`${items.length} items`}>{items.length}</span>
          </h2>
          <p className="ahead-view__instruction">{instruction}</p>
          <ul className="ahead-view__items">{itemList}</ul>
        </section>
      )
  );
}

function PrioritiesSection({
  items,
  selection,
  onOpenDetails,
  onPersonSelect,
  evaluationInstant,
  localTimeZone,
  onPrioritize,
  onRemovePriority
}: {
  items: readonly SurveyAheadItem[];
  selection: SurveyAheadSelection;
  onOpenDetails: (rhythmId: string, event: MouseEvent<HTMLButtonElement>) => void;
  onPersonSelect: (personId: PersonPreview['id']) => void;
  evaluationInstant: Date;
  localTimeZone: string;
  onPrioritize: (rhythmId: string, period: RhythmPriorityPeriod) => string | null;
  onRemovePriority: (rhythmId: string) => string | null;
}) {
  if (items.length === 0) return null;
  return (
    <section className="weekly-review__section ahead-view__section ahead-view__priorities" aria-labelledby="ahead-priorities-heading">
      <header className="weekly-review__section-heading">
        <h2 id="ahead-priorities-heading">Your priorities</h2>
        <p>Priority periods appear on each Rhythm.</p>
      </header>
      <ul className="ahead-view__items">
        {items.map(item => (
          <ItemRow
            key={item.id}
            item={item}
            currentDate={selection.currentDate}
            group={item.group}
            onOpenDetails={onOpenDetails}
            onPersonSelect={onPersonSelect}
            evaluationInstant={evaluationInstant}
            localTimeZone={localTimeZone}
            onPrioritize={onPrioritize}
            onRemovePriority={onRemovePriority}
          />
        ))}
      </ul>
    </section>
  );
}

export function AheadView({
  selection,
  onOpenDetails,
  onPersonSelect,
  evaluationInstant,
  localTimeZone,
  onPrioritize,
  onRemovePriority
}: {
  selection: SurveyAheadSelection;
  onOpenDetails: (rhythmId: string, event: MouseEvent<HTMLButtonElement>) => void;
  onPersonSelect: (personId: PersonPreview['id']) => void;
  evaluationInstant: Date;
  localTimeZone: string;
  onPrioritize: (rhythmId: string, period: RhythmPriorityPeriod) => string | null;
  onRemovePriority: (rhythmId: string) => string | null;
}) {
  return (
    <main className="weekly-review ahead-view" aria-labelledby="ahead-title">
      <header className="ahead-view__heading">
        <p>Ahead</p>
        <h1 id="ahead-title">Make room for what matters.</h1>
      </header>
      <div className="weekly-review__sections ahead-view__sections">
        <PrioritiesSection
          items={selection.priorities}
          selection={selection}
          onOpenDetails={onOpenDetails}
          onPersonSelect={onPersonSelect}
          evaluationInstant={evaluationInstant}
          localTimeZone={localTimeZone}
          onPrioritize={onPrioritize}
          onRemovePriority={onRemovePriority}
        />
        <AheadSection
          title="This week"
          group="this-week"
          items={selection.thisWeek}
          selection={selection}
          onOpenDetails={onOpenDetails}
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
          onPersonSelect={onPersonSelect}
          evaluationInstant={evaluationInstant}
          localTimeZone={localTimeZone}
          onPrioritize={onPrioritize}
          onRemovePriority={onRemovePriority}
        />
        {selection.priorities.length === 0
          && selection.thisWeek.length === 0
          && selection.timeToPlan.length === 0
          && selection.laterThisYear.length === 0
          && <p className="ahead-view__empty">Nothing upcoming is on your list right now.</p>}
      </div>
    </main>
  );
}
