import { useState } from 'react';
import type { MouseEvent } from 'react';
import type { PersonPreview } from '../domain/preview-data.ts';
import type { SurveyAheadGroupId, SurveyAheadItem, SurveyAheadSelection } from '../domain/survey-ahead.ts';
import { localDateInTimeZone } from '../domain/rhythm-occurrences.ts';
import type { ResolvedRhythmPeriod } from '../domain/rhythm-period.ts';
import type { RhythmPriorityPeriod } from '../domain/rhythm-priority.ts';
import {
  formatRhythmPriorityDate,
  inclusivePriorityEndDate,
  isRhythmPriorityActiveOnDate
} from '../domain/rhythm-priority.ts';
import { RhythmStatusActions } from './RhythmStatusActions.tsx';
import { RhythmCard } from './Cards.tsx';
import { PersonPrayerCard } from './PersonPrayerCard.tsx';
import { PlanningPlanDialog } from './PlanningPlanDialog.tsx';
import type { PlanningLeadTime, PlanningPlan, PlanningSetting, PlanningSourceKind } from '../domain/planning.ts';
import { planningSettingId } from '../domain/planning.ts';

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
  const priorityEnd = priorityPeriod ? inclusivePriorityEndDate(priorityPeriod) : null;
  const priorityLabel = priorityPeriod
    ? `Priority period: ${priorityEnd
      ? `${formatRhythmPriorityDate(priorityPeriod.startDate, { month: 'short', day: 'numeric' })} – ${formatRhythmPriorityDate(priorityEnd, { month: 'short', day: 'numeric', year: 'numeric' })}`
      : 'until you turn it off'}`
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
  statusHandlers: RhythmStatusHandlers
) {
  if (!item.rhythm || !item.schedule) return null;
  const timeZone = item.rhythm.scoring?.timeZone
    ?? item.rhythm.createdTimeZone
    ?? localTimeZone;
  return (
    <RhythmStatusActions
      rhythm={item.rhythm}
      currentDate={localDateInTimeZone(evaluationInstant, timeZone)}
      evaluationInstant={evaluationInstant}
      {...statusHandlers}
    />
  );
}

type RhythmStatusHandlers = {
  onSetPriority: (rhythmId: string, period: ResolvedRhythmPeriod, replaceSnooze: boolean) => string | null;
  onEndPriority: (rhythmId: string) => string | null;
  onSetSnooze: (
    rhythmId: string,
    period: ResolvedRhythmPeriod,
    replacePriority: boolean,
    existingPeriodId?: string
  ) => string | null;
  onEndSnooze: (rhythmId: string, periodId: string) => string | null;
};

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
  statusHandlers
}: {
  item: SurveyAheadItem;
  currentDate: string;
  group: SurveyAheadGroupId;
  onOpenDetails: (rhythmId: string, event: MouseEvent<HTMLButtonElement>) => void;
  onPersonSelect: (personId: PersonPreview['id']) => void;
  evaluationInstant: Date;
  localTimeZone: string;
  statusHandlers: RhythmStatusHandlers;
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
    ? priorityAction(item, evaluationInstant, localTimeZone, statusHandlers)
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
          statusInstant={evaluationInstant}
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
  statusHandlers
}: {
  row: ThisWeekRowData;
  selection: SurveyAheadSelection;
  onOpenDetails: (rhythmId: string, event: MouseEvent<HTMLButtonElement>) => void;
  onPersonSelect: (personId: PersonPreview['id']) => void;
  evaluationInstant: Date;
  localTimeZone: string;
  statusHandlers: RhythmStatusHandlers;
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
        statusHandlers={statusHandlers}
      />
    );
  }
  const firstDate = row.occurrences[0]!.date;
  const activePriority = row.item.rhythm?.priority
    && isRhythmPriorityActiveOnDate(row.item.rhythm.priority, firstDate)
    ? row.item.rhythm.priority
    : undefined;
  const headerAction = row.item.rhythm && row.item.schedule
    ? priorityAction(row.item, evaluationInstant, localTimeZone, statusHandlers)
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
            statusInstant={evaluationInstant}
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
  statusHandlers
}: {
  title: string;
  group: SurveyAheadGroupId;
  items: readonly SurveyAheadItem[];
  selection: SurveyAheadSelection;
  onOpenDetails: (rhythmId: string, event: MouseEvent<HTMLButtonElement>) => void;
  onPersonSelect: (personId: PersonPreview['id']) => void;
  evaluationInstant: Date;
  localTimeZone: string;
  statusHandlers: RhythmStatusHandlers;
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
        statusHandlers={statusHandlers}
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
        statusHandlers={statusHandlers}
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
  statusHandlers
}: {
  items: readonly SurveyAheadItem[];
  selection: SurveyAheadSelection;
  onOpenDetails: (rhythmId: string, event: MouseEvent<HTMLButtonElement>) => void;
  onPersonSelect: (personId: PersonPreview['id']) => void;
  evaluationInstant: Date;
  localTimeZone: string;
  statusHandlers: RhythmStatusHandlers;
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
            statusHandlers={statusHandlers}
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
  statusHandlers,
  planningSettings,
  planningPlans,
  onSavePlan
}: {
  selection: SurveyAheadSelection;
  onOpenDetails: (rhythmId: string, event: MouseEvent<HTMLButtonElement>) => void;
  onPersonSelect: (personId: PersonPreview['id']) => void;
  evaluationInstant: Date;
  localTimeZone: string;
  statusHandlers: RhythmStatusHandlers;
  planningSettings: readonly PlanningSetting[];
  planningPlans: readonly PlanningPlan[];
  onSavePlan: (plan: PlanningPlan, leadTime: PlanningLeadTime) => string | null;
}) {
  const [planRequest, setPlanRequest] = useState<{
    sourceKind: PlanningSourceKind;
    sourceId: string;
    sourceName: string;
    occurrenceDate: string;
  } | null>(null);
  const planCandidates = [
    ...selection.priorities,
    ...selection.thisWeek,
    ...selection.timeToPlan,
    ...selection.laterThisYear
  ].filter((item, index, items) =>
    (item.kind === 'rhythm' || item.kind === 'information' || item.kind === 'occasion')
    && items.findIndex(candidate => candidate.id === item.id) === index
  ).slice(0, 8);
  const existingRequestPlan = planRequest
    ? planningPlans.find(plan =>
        plan.sourceKind === planRequest.sourceKind
        && plan.sourceId === planRequest.sourceId
        && plan.occurrenceDate === planRequest.occurrenceDate)
    : undefined;
  const existingRequestSetting = planRequest
    ? planningSettings.find(setting => setting.id === planningSettingId(
        planRequest.sourceKind,
        planRequest.sourceId
      ))
    : undefined;
  return (
    <main className="weekly-review ahead-view" aria-labelledby="ahead-title">
      <header className="ahead-view__heading">
        <p>Ahead</p>
        <h1 id="ahead-title">Make room for what matters.</h1>
      </header>
      <div className="weekly-review__sections ahead-view__sections">
        {planCandidates.length > 0 && (
          <section className="weekly-review__section ahead-view__section" aria-labelledby="ahead-plans-heading">
            <header className="weekly-review__section-heading">
              <h2 id="ahead-plans-heading">Make a plan</h2>
              <p>Choose a first step and when to revisit it.</p>
            </header>
            <ul className="ahead-view__items">
              {planCandidates.map(item => (
                <li className="ahead-view__item" key={`plan:${item.id}`}>
                  <button
                    type="button"
                    className="ahead-view__plan-button"
                    onClick={() => setPlanRequest({
                      sourceKind: item.kind === 'rhythm'
                        ? 'rhythm'
                        : item.kind === 'occasion'
                          ? item.title.startsWith('Birthday') ? 'birthday' : 'anniversary'
                          : 'calendar',
                      sourceId: item.kind === 'rhythm'
                        ? item.rhythm!.id
                        : item.id,
                      sourceName: item.title,
                      occurrenceDate: item.date
                    })}
                  >
                    <strong>{item.title}</strong>
                    <span>{formatDate(item.date, { weekday: 'short', month: 'short', day: 'numeric' })}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        <PrioritiesSection
          items={selection.priorities}
          selection={selection}
          onOpenDetails={onOpenDetails}
          onPersonSelect={onPersonSelect}
          evaluationInstant={evaluationInstant}
          localTimeZone={localTimeZone}
          statusHandlers={statusHandlers}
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
          statusHandlers={statusHandlers}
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
          statusHandlers={statusHandlers}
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
          statusHandlers={statusHandlers}
        />
        {selection.priorities.length === 0
          && selection.thisWeek.length === 0
          && selection.timeToPlan.length === 0
          && selection.laterThisYear.length === 0
          && <p className="ahead-view__empty">Nothing upcoming is on your list right now.</p>}
      </div>
      {planRequest && (
        <PlanningPlanDialog
          open
          sourceKind={planRequest.sourceKind}
          sourceId={planRequest.sourceId}
          sourceName={planRequest.sourceName}
          occurrenceDate={planRequest.occurrenceDate}
          {...(existingRequestPlan ? { existing: existingRequestPlan } : {})}
          {...(existingRequestSetting ? { existingLeadTime: existingRequestSetting.leadTime } : {})}
          onCancel={() => setPlanRequest(null)}
          onSave={(plan, leadTime) => {
            onSavePlan(plan, leadTime);
            setPlanRequest(null);
          }}
        />
      )}
    </main>
  );
}
