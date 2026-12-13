import { useEffect, useState } from 'react';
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
import {
  formatPlanningDate,
  formatPlanningDateRange,
  planningPlanForOccurrence,
  planningSourceForAheadItem,
  planningSettingId,
  planningStartDate
} from '../domain/planning.ts';
import type { PersonSpark } from '../domain/person-sparks.ts';
import type { PlanningDialogMode } from './PlanningPlanDialog.tsx';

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

function PlanningCard({
  sourceName,
  eventDateLabel,
  plan,
  spark,
  onMakePlan,
  onEditPlan,
  onViewSpark,
  onAddSpark,
  onRestoreSpark,
  onAddNextStep
}: {
  sourceName: string;
  eventDateLabel: string;
  plan?: PlanningPlan;
  spark?: PersonSpark;
  onMakePlan?: () => void;
  onEditPlan?: (mode: PlanningDialogMode) => void;
  onViewSpark?: (sparkId: string) => void;
  onAddSpark?: (plan: PlanningPlan) => string | null;
  onRestoreSpark?: (sparkId: string) => string | null;
  onAddNextStep?: () => void;
}) {
  const [actionError, setActionError] = useState('');
  const linkedSparkMissing = Boolean(plan?.linkedSparkId && !spark);
  const completed = Boolean(spark?.completed);
  const archived = Boolean(spark?.archived);

  function runAction(action: (() => string | null) | undefined) {
    if (!action) return;
    const result = action();
    setActionError(result ?? '');
  }

  return (
    <article className={`ahead-view__planning-card${plan ? ' ahead-view__planning-card--started' : ''}`}>
      {plan && <span className="ahead-view__plan-started">Plan started</span>}
      <h3>{sourceName}</h3>
      <p className="ahead-view__planning-event-date">{eventDateLabel}</p>
      {plan ? (
        <>
          <div className="ahead-view__next-step">
            <span className="ahead-view__next-step-label">NEXT STEP</span>
            <p>{plan.firstStep}</p>
            <span className="ahead-view__next-step-date">
              Work on it {formatPlanningDate(plan.revisitDate)}
            </span>
          </div>
          {linkedSparkMissing && (
            <p className="ahead-view__plan-warning" role="status">
              The linked Spark is unavailable. No replacement was created.
            </p>
          )}
          {completed && (
            <p className="ahead-view__plan-completed" role="status">Preparation step complete</p>
          )}
          {archived && (
            <p className="ahead-view__plan-warning" role="status">The linked Spark is archived.</p>
          )}
          <div className="ahead-view__planning-actions">
            <button type="button" className="ahead-view__text-action" onClick={() => onEditPlan?.('edit')}>
              Edit plan
            </button>
            {spark && (
              <button
                type="button"
                className="ahead-view__text-action"
                onClick={() => onViewSpark?.(spark.id)}
              >
                View Spark
              </button>
            )}
            {completed && (
              <button
                type="button"
                className="ahead-view__text-action"
                onClick={() => onAddNextStep?.()}
              >
                Add next step
              </button>
            )}
            {archived && spark && (
              <button
                type="button"
                className="ahead-view__text-action"
                onClick={() => runAction(() => onRestoreSpark?.(spark.id) ?? null)}
              >
                Restore Spark
              </button>
            )}
            {!plan.linkedSparkId && (
              <button
                type="button"
                className="ahead-view__text-action"
                onClick={() => runAction(() => onAddSpark?.(plan) ?? null)}
              >
                Add Spark
              </button>
            )}
            {linkedSparkMissing && (
              <button
                type="button"
                className="ahead-view__text-action"
                onClick={() => runAction(() => onAddSpark?.(plan) ?? null)}
              >
                Create replacement Spark
              </button>
            )}
          </div>
          {actionError && <p className="ahead-view__plan-warning" role="alert">{actionError}</p>}
        </>
      ) : (
        <button type="button" className="ahead-view__make-plan" onClick={onMakePlan}>
          Make a plan
        </button>
      )}
    </article>
  );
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
          themeVariant="survey-ahead"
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
              themeVariant="survey-ahead"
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
  personSparks,
  onSavePlan,
  onAddPlanningSpark,
  onRestorePlanningSpark,
  onViewSpark,
  requestedPlanId,
  onRequestedPlanHandled
}: {
  selection: SurveyAheadSelection;
  onOpenDetails: (rhythmId: string, event: MouseEvent<HTMLButtonElement>) => void;
  onPersonSelect: (personId: PersonPreview['id']) => void;
  evaluationInstant: Date;
  localTimeZone: string;
  statusHandlers: RhythmStatusHandlers;
  planningSettings: readonly PlanningSetting[];
  planningPlans: readonly PlanningPlan[];
  personSparks: readonly PersonSpark[];
  onSavePlan: (
    plan: PlanningPlan,
    leadTime: PlanningLeadTime,
    mode: PlanningDialogMode
  ) => string | null;
  onAddPlanningSpark: (plan: PlanningPlan) => string | null;
  onRestorePlanningSpark: (sparkId: string) => string | null;
  onViewSpark: (sparkId: string) => void;
  requestedPlanId?: string | null;
  onRequestedPlanHandled?: () => void;
}) {
  const [planRequest, setPlanRequest] = useState<{
    sourceKind: PlanningSourceKind;
    sourceId: string;
    sourceName: string;
    occurrenceDate: string;
    eventDateLabel: string;
    mode: PlanningDialogMode;
    plan?: PlanningPlan;
  } | null>(null);
  const allItems = [
    ...selection.priorities,
    ...selection.thisWeek,
    ...selection.timeToPlan,
    ...selection.laterThisYear
  ].filter((item, index, items) =>
    (item.kind === 'rhythm' || item.kind === 'information' || item.kind === 'occasion')
    && items.findIndex(candidate => candidate.id === item.id) === index
  );
  const candidates = allItems.flatMap(item => {
    const source = planningSourceForAheadItem(item);
    return source ? [{ item, ...source }] : [];
  });
  const planSettings = new Map(planningSettings.map(setting => [
    `${setting.sourceKind}:${setting.sourceId}`,
    setting
  ]));
  const startEntries = candidates.flatMap(candidate => {
    const existing = planningPlanForOccurrence(candidate.item, planningPlans);
    const setting = planSettings.get(`${candidate.sourceKind}:${candidate.sourceId}`);
    const planningWindowOpen = candidate.item.readyToPrepare === true
      || (setting !== undefined
        && planningStartDate(candidate.item.date, setting.leadTime) <= selection.currentDate);
    if (!existing && !planningWindowOpen) return [];
    return [{
      key: existing?.id ?? candidate.item.id,
      sourceKind: candidate.sourceKind,
      sourceId: candidate.sourceId,
      sourceName: candidate.item.title,
      eventDateLabel: formatPlanningDateRange(candidate.item.date, candidate.item.endDate),
      item: candidate.item,
      ...(existing ? { plan: existing } : {})
    }];
  });
  const startKeys = new Set(startEntries.map(entry => entry.key));
  const historicalEntries = planningPlans.flatMap(plan => {
    const item = candidates.find(candidate =>
      candidate.sourceKind === plan.sourceKind
      && candidate.sourceId === plan.sourceId
      && candidate.item.date === plan.occurrenceDate
    )?.item;
    const spark = plan.linkedSparkId
      ? personSparks.find(item => item.id === plan.linkedSparkId)
      : undefined;
    const isCurrent = item !== undefined
      && item.date >= selection.currentDate
      && !spark?.completed
      && startKeys.has(plan.id);
    if (isCurrent) return [];
    return [{
      key: plan.id,
      sourceKind: plan.sourceKind,
      sourceId: plan.sourceId,
      sourceName: item?.title ?? 'Saved moment',
      eventDateLabel: formatPlanningDateRange(item?.date ?? plan.occurrenceDate, item?.endDate),
      item,
      plan,
      spark
    }];
  });
  const availableItems = candidates.filter(candidate =>
    !planningPlanForOccurrence(candidate.item, planningPlans)
    && !startEntries.some(entry => entry.item.id === candidate.item.id)
  );
  const startGroups = new Map<string, typeof startEntries>();
  for (const entry of startEntries) {
    const groupKey = `${entry.sourceKind}:${entry.sourceId}`;
    startGroups.set(groupKey, [...(startGroups.get(groupKey) ?? []), entry]);
  }
  const currentPlanEntry = planRequest?.plan
    ? planRequest.plan
    : planRequest
      ? planningPlans.find(plan =>
          plan.sourceKind === planRequest.sourceKind
          && plan.sourceId === planRequest.sourceId
          && plan.occurrenceDate === planRequest.occurrenceDate)
      : undefined;
  const existingRequestPlan = planRequest
    ? currentPlanEntry
    : undefined;
  const existingRequestSetting = planRequest
    ? planningSettings.find(setting => setting.id === planningSettingId(
        planRequest.sourceKind,
        planRequest.sourceId
      ))
    : undefined;

  useEffect(() => {
    if (!requestedPlanId) return;
    const plan = planningPlans.find(item => item.id === requestedPlanId);
    if (plan) {
        const sourceItem = candidates.find(candidate =>
          candidate.sourceKind === plan.sourceKind
          && candidate.sourceId === plan.sourceId
          && candidate.item.date === plan.occurrenceDate
        )?.item;
        setPlanRequest({
          sourceKind: plan.sourceKind,
          sourceId: plan.sourceId,
          sourceName: sourceItem?.title ?? 'Saved moment',
          occurrenceDate: plan.occurrenceDate,
          eventDateLabel: formatPlanningDateRange(sourceItem?.date ?? plan.occurrenceDate, sourceItem?.endDate),
          mode: 'edit',
          plan
        });
    }
    onRequestedPlanHandled?.();
  }, [requestedPlanId, planningPlans, selection, onRequestedPlanHandled]);

  function openPlanForItem(
    item: SurveyAheadItem,
    mode: PlanningDialogMode = 'new',
    plan?: PlanningPlan
  ) {
    const source = planningSourceForAheadItem(item);
    if (!source) return;
    setPlanRequest({
        ...source,
        sourceName: item.title,
        occurrenceDate: item.date,
        eventDateLabel: formatPlanningDateRange(item.date, item.endDate),
        mode,
        ...(plan ? { plan } : {})
    });
  }

  function openExistingPlan(
    entry: (typeof historicalEntries)[number] | (typeof startEntries)[number],
    mode: PlanningDialogMode
  ) {
    if (!entry.plan) return;
    setPlanRequest({
        sourceKind: entry.plan.sourceKind,
        sourceId: entry.plan.sourceId,
        sourceName: entry.sourceName,
        occurrenceDate: entry.plan.occurrenceDate,
        eventDateLabel: entry.eventDateLabel,
        mode,
        plan: entry.plan
    });
  }

  return (
    <main className="weekly-review ahead-view" aria-labelledby="ahead-title">
      <header className="ahead-view__heading">
        <p>Ahead</p>
        <h1 id="ahead-title">Make room for what matters.</h1>
      </header>
      <div className="weekly-review__sections ahead-view__sections">
        {(startEntries.length > 0 || availableItems.length > 0 || historicalEntries.length > 0) && (
          <section className="weekly-review__section ahead-view__section ahead-view__planning" aria-labelledby="ahead-plans-heading">
            <header className="weekly-review__section-heading">
              <h2 id="ahead-plans-heading">Start planning</h2>
              <p>Take one small step toward an upcoming moment.</p>
            </header>
            {startEntries.length > 0 && (
              <div className="ahead-view__planning-groups">
                {[...startGroups.entries()].map(([groupKey, entries]) => (
                  <div className="ahead-view__planning-group" key={groupKey}>
                    {entries.length > 1 && (
                      <h3 className="ahead-view__planning-group-title">
                        {entries[0]!.sourceName} · {entries.length} moments
                      </h3>
                    )}
                    <ul className="ahead-view__planning-cards">
                      {entries.map(entry => {
                        const spark = entry.plan?.linkedSparkId
                          ? personSparks.find(item => item.id === entry.plan!.linkedSparkId)
                          : undefined;
                        return (
                          <li key={entry.key}>
                            <PlanningCard
                              sourceName={entry.sourceName}
                              eventDateLabel={entry.eventDateLabel}
                              {...(entry.plan ? { plan: entry.plan } : {})}
                              {...(spark ? { spark } : {})}
                              onMakePlan={() => openPlanForItem(entry.item)}
                              {...(entry.plan ? {
                                onEditPlan: mode => openExistingPlan(entry, mode),
                                onAddSpark: onAddPlanningSpark,
                                onRestoreSpark: onRestorePlanningSpark,
                                onViewSpark
                              } : {})}
                              onAddNextStep={() => entry.plan && openExistingPlan(entry, 'next-step')}
                            />
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            )}
            {availableItems.length > 0 && (
              <details className="ahead-view__plan-something-else">
                <summary>Plan something else</summary>
                <ul>
                  {availableItems.map(({ item, sourceKind, sourceId }) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => openPlanForItem(item)}
                      >
                        <span>{item.title}</span>
                        <span>{formatPlanningDateRange(item.date, item.endDate)}</span>
                      </button>
                      <span className="visually-hidden">{sourceKind}:{sourceId}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {historicalEntries.length > 0 && (
              <details className="ahead-view__older-plans">
                <summary>Older or completed plans · {historicalEntries.length}</summary>
                <ul className="ahead-view__planning-cards">
                  {historicalEntries.map(entry => (
                    <li key={entry.key}>
                      <PlanningCard
                        sourceName={entry.sourceName}
                        eventDateLabel={entry.eventDateLabel}
                        plan={entry.plan}
                        {...(entry.spark ? { spark: entry.spark } : {})}
                        onEditPlan={mode => openExistingPlan(entry, mode)}
                        onAddSpark={onAddPlanningSpark}
                        onRestoreSpark={onRestorePlanningSpark}
                        onViewSpark={onViewSpark}
                        onAddNextStep={() => openExistingPlan(entry, 'next-step')}
                      />
                    </li>
                  ))}
                </ul>
              </details>
            )}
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
          eventDateLabel={planRequest.eventDateLabel}
          {...(existingRequestPlan ? { existing: existingRequestPlan } : {})}
          {...(existingRequestSetting ? { existingLeadTime: existingRequestSetting.leadTime } : {})}
          mode={planRequest.mode}
          completedStep={Boolean(existingRequestPlan?.linkedSparkId
            && personSparks.find(item => item.id === existingRequestPlan.linkedSparkId)?.completed)}
          onCancel={() => setPlanRequest(null)}
          onSave={onSavePlan}
        />
      )}
    </main>
  );
}
