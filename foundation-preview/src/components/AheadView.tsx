import { useEffect, useId, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import type { PersonPreview, RhythmPreview } from '../domain/preview-data.ts';
import type { SurveyAheadItem, SurveyAheadSelection } from '../domain/survey-ahead.ts';
import { localDateInTimeZone, addCalendarDays } from '../domain/rhythm-occurrences.ts';
import type { ResolvedRhythmPeriod } from '../domain/rhythm-period.ts';
import type { RhythmPriorityPeriod } from '../domain/rhythm-priority.ts';
import {
  inclusivePriorityEndDate,
  isRhythmPriorityActiveOnDate
} from '../domain/rhythm-priority.ts';
import { activeRhythmSnooze } from '../domain/rhythm-snooze.ts';
import { RhythmStatusActions } from './RhythmStatusActions.tsx';
import { RhythmPriorityStar } from './RhythmPriorityStar.tsx';
import { RhythmSnoozeMoon } from './RhythmSnoozeMoon.tsx';
import { RhythmCard } from './Cards.tsx';
import { RhythmHistoryControl } from './RhythmDetailsDialog.tsx';
import { CalendarEventRow } from './CalendarEventRow.tsx';
import { PlanningPlanDialog } from './PlanningPlanDialog.tsx';
import { PlanningOccurrenceChoice } from './PlanningOccurrenceChoice.tsx';
import { PlanningPlanAction, PlanningTaskListIcon } from './PlanningPlanAction.tsx';
import { TendNudge } from './TendNudge.tsx';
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
import type { PlanningDateOption, PlanningDialogMode } from './PlanningPlanDialog.tsx';
import { rhythmTimeLabel } from '../domain/rhythm-schedule.ts';
import type { RhythmScoreResult } from '../domain/rhythm-scoring.ts';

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

function aheadDateLabel(value: string, currentDate: string): string {
  const tomorrow = addCalendarDays(currentDate, 1);
  if (value === currentDate) return 'Today';
  if (value === tomorrow) return 'Tomorrow';
  return formatDate(value, {
    ...(value.slice(0, 4) !== currentDate.slice(0, 4) ? { year: 'numeric' } : {})
  });
}

function aheadCalendarDateLabel(value: string, currentDate: string): string {
  const tomorrow = addCalendarDays(currentDate, 1);
  const date = formatDate(value, {
    weekday: 'short',
    ...(value.slice(0, 4) !== currentDate.slice(0, 4) ? { year: 'numeric' } : {})
  });
  if (value === currentDate) return `Today · ${date}`;
  if (value === tomorrow) return `Tomorrow · ${date}`;
  return date;
}

function aheadItemTimeLabel(item: SurveyAheadItem): string | undefined {
  return item.rhythm?.timeLabel
    ?? (item.rhythm?.timeOfDay ? rhythmTimeLabel(item.rhythm.timeOfDay) : undefined);
}

function aheadChoiceDateLabel(item: SurveyAheadItem, currentDate: string): string {
  const date = item.date === currentDate
    ? 'Today'
    : item.date === addCalendarDays(currentDate, 1)
      ? 'Tomorrow'
      : formatDate(item.date, {
        weekday: 'short',
        ...(item.date.slice(0, 4) !== currentDate.slice(0, 4) ? { year: 'numeric' } : {})
      });
  const time = aheadItemTimeLabel(item);
  return time ? `${date} · ${time}` : date;
}

function expandedDateDayLabel(value: string, currentDate: string): string {
  if (value === currentDate) return 'Today';
  if (value === addCalendarDays(currentDate, 1)) return 'Tomorrow';
  const { year, month, day } = dateParts(value);
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    timeZone: 'UTC'
  }).format(new Date(Date.UTC(year, month - 1, day, 12)));
}

function expandedDateValue(item: SurveyAheadItem, currentDate: string): string {
  const date = item.endDate && item.endDate > item.date
    ? formatPlanningDateRange(item.date, item.endDate)
    : formatDate(item.date, {
      ...(item.date.slice(0, 4) !== currentDate.slice(0, 4) ? { year: 'numeric' } : {})
    });
  const time = aheadItemTimeLabel(item);
  return time ? `${date} · ${time}` : date;
}

function weekEndForDate(value: string): string {
  const weekday = new Date(`${value}T00:00:00.000Z`).getUTCDay();
  const monday = addCalendarDays(value, -((weekday + 6) % 7));
  return addCalendarDays(monday, 6);
}

function AheadActionGuide() {
  return (
    <div className="ahead-view__action-guide" role="group" aria-label="Ahead actions">
      <p>
        <RhythmPriorityStar />
        <span><strong>Prioritize</strong> — Give it attention.</span>
      </p>
      <p>
        <RhythmSnoozeMoon />
        <span><strong>Snooze</strong> — Pause it for now.</span>
      </p>
      <p>
        <PlanningTaskListIcon />
        <span><strong>Plan</strong> — Choose a next step.</span>
      </p>
    </div>
  );
}

function PlanningPlanDetails({
  plan,
  spark,
  compact = false,
  showNextStep = true,
  currentDate,
  onEditPlan,
  onViewSpark,
  onAddSpark,
  onRestoreSpark,
  onAddNextStep
}: {
  plan: PlanningPlan;
  spark?: PersonSpark;
  compact?: boolean;
  showNextStep?: boolean;
  currentDate?: string;
  onEditPlan?: (event: MouseEvent<HTMLButtonElement>) => void;
  onViewSpark?: (sparkId: string) => void;
  onAddSpark?: (plan: PlanningPlan) => string | null;
  onRestoreSpark?: (sparkId: string) => string | null;
  onAddNextStep?: () => void;
}) {
  const [actionError, setActionError] = useState('');
  const linkedSparkMissing = Boolean(plan.linkedSparkId && !spark);
  const completed = Boolean(spark?.completed);
  const archived = Boolean(spark?.archived);

  function runAction(action: (() => string | null) | undefined) {
    if (!action) return;
    setActionError(action() ?? '');
  }

  return (
    <div className={`ahead-view__plan-details${compact ? ' ahead-view__plan-details--compact' : ''}`}>
      {showNextStep && (
        <div className="ahead-view__next-step">
          <span className="ahead-view__next-step-label">NEXT STEP</span>
          <p>{plan.firstStep}</p>
          <span className="ahead-view__next-step-date">
            {compact && currentDate
              ? `Work date · ${formatDate(plan.revisitDate, {
                ...(plan.revisitDate.slice(0, 4) !== currentDate.slice(0, 4)
                  ? { year: 'numeric' }
                  : {})
              })}`
              : `Work on it ${formatPlanningDate(plan.revisitDate)}`}
          </span>
        </div>
      )}
      {!plan.linkedSparkId && (
        <p className="ahead-view__plan-warning" role="status">
          This plan has no linked Spark yet. Add one to show the step in Today.
        </p>
      )}
      {linkedSparkMissing && (
        <p className="ahead-view__plan-warning" role="status">
          The linked Spark is unavailable. Create a replacement to show the step in Today.
        </p>
      )}
      {completed && (
        <p className="ahead-view__plan-completed" role="status">Preparation step complete</p>
      )}
      {archived && (
        <p className="ahead-view__plan-warning" role="status">
          The linked Spark is archived. Restore it to show the step in Today.
        </p>
      )}
      <div className="ahead-view__planning-actions">
        {onEditPlan && (
          <button type="button" className="ahead-view__text-action" onClick={onEditPlan}>
            Edit plan
          </button>
        )}
        {spark && (
          <button
            type="button"
            className="ahead-view__text-action"
            onClick={() => onViewSpark?.(spark.id)}
          >
            {compact ? 'View Spark →' : 'View Spark'}
          </button>
        )}
        {completed && (
          <button
            type="button"
            className="ahead-view__text-action"
            onClick={onAddNextStep}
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
    </div>
  );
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
  return (
    <article className={`ahead-view__planning-card${plan ? ' ahead-view__planning-card--started' : ''}`}>
      {plan && <span className="ahead-view__plan-started">Plan started</span>}
      <h3>{sourceName}</h3>
      <p className="ahead-view__planning-event-date">{eventDateLabel}</p>
      {plan ? (
        <PlanningPlanDetails
          plan={plan}
          {...(spark ? { spark } : {})}
          onEditPlan={() => onEditPlan?.('edit')}
          {...(onViewSpark ? { onViewSpark } : {})}
          {...(onAddSpark ? { onAddSpark } : {})}
          {...(onRestoreSpark ? { onRestoreSpark } : {})}
          {...(onAddNextStep ? { onAddNextStep } : {})}
        />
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
  title,
  plannedDates = [],
  compact = false
}: {
  occurrences: readonly SurveyAheadItem[];
  currentDate: string;
  title: string;
  plannedDates?: readonly string[];
  compact?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const orderedOccurrences = [...occurrences].sort((left, right) =>
    left.date.localeCompare(right.date) || left.id.localeCompare(right.id)
  );
  const first = orderedOccurrences[0];
  if (!first) return null;
  const additional = orderedOccurrences.slice(1);
  const time = aheadItemTimeLabel(first);
  return (
    <div className="ahead-view__date-list">
      <span className="ahead-view__card-date">
        {first.endDate && first.endDate > first.date
          ? formatPlanningDateRange(first.date, first.endDate)
          : compact
            ? aheadDateLabel(first.date, currentDate)
            : aheadCalendarDateLabel(first.date, currentDate)}
        {time ? ` · ${time}` : ''}
      </span>
      {plannedDates.length > 0 && (
        <span className="ahead-view__planned-dates">
          Planned: {plannedDates.map(date => aheadDateLabel(date, currentDate)).join(', ')}
        </span>
      )}
      {additional.length > 0 && (
        <>
          <button
            type="button"
            className="ahead-view__date-disclosure"
            aria-label={`Show ${additional.length} more ${additional.length === 1 ? 'date' : 'dates'} for ${title}`}
            aria-expanded={expanded}
            onClick={() => setExpanded(value => !value)}
          >
            +{additional.length} {additional.length === 1 ? 'date' : 'dates'}
          </button>
          {expanded && (
            <table className="ahead-view__expanded-dates" aria-label={`Dates for ${title}`}>
              <thead>
                <tr><th scope="col">Day</th><th scope="col">Date</th></tr>
              </thead>
              <tbody>
                {orderedOccurrences.map(item => (
                  <tr key={item.id} data-ahead-occurrence-id={item.id}>
                    <td>{expandedDateDayLabel(item.date, currentDate)}</td>
                    <td>{expandedDateValue(item, currentDate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </div>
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

type AheadCardEntry = {
  key: string;
  item?: SurveyAheadItem;
  rhythm?: RhythmPreview;
  occurrences: readonly SurveyAheadItem[];
  group: 'this-week' | 'coming-up' | 'snoozed';
  plans: PlanningPlan[];
  planningWindowOpen: boolean;
};

type PlanRequest = {
  sourceKind: PlanningSourceKind;
  sourceId: string;
  sourceName: string;
  occurrenceDate: string;
  eventDateLabel: string;
  mode: PlanningDialogMode;
  plan?: PlanningPlan;
  occurrenceOptions?: readonly PlanningDateOption[];
};

function planningDateOptions(
  items: readonly SurveyAheadItem[],
  plans: readonly PlanningPlan[],
  personSparks: readonly PersonSpark[],
  currentDate: string,
  excludePlanned = false
): PlanningDateOption[] {
  const eligible = items
    .filter(item => planningSourceForAheadItem(item))
    .filter((item, index, values) => values.findIndex(candidate => candidate.date === item.date) === index)
    .sort((left, right) => left.date.localeCompare(right.date));
  return eligible.flatMap(item => {
    const plan = planningPlanForOccurrence(item, plans);
    if (excludePlanned && plan) return [];
    const spark = plan?.linkedSparkId
      ? personSparks.find(candidate => candidate.id === plan.linkedSparkId)
      : undefined;
    return [{
      date: item.date,
      label: aheadChoiceDateLabel(item, currentDate),
      ...(plan ? { plan } : {}),
      ...(plan ? { completedStep: Boolean(spark?.completed) } : {})
    }];
  });
}

function rhythmStatusActions(
  rhythm: RhythmPreview,
  evaluationInstant: Date,
  localTimeZone: string,
  statusHandlers: RhythmStatusHandlers,
  onActionMessage?: (message: string) => void
) {
  const timeZone = rhythm.scoring?.timeZone
    ?? rhythm.createdTimeZone
    ?? localTimeZone;
  return (
    <RhythmStatusActions
      rhythm={rhythm}
      currentDate={localDateInTimeZone(evaluationInstant, timeZone)}
      evaluationInstant={evaluationInstant}
      {...statusHandlers}
      {...(onActionMessage ? { onActionMessage } : {})}
    />
  );
}

function priorityStatusLabel(
  period: RhythmPriorityPeriod,
  currentDate: string
): string {
  const endDate = inclusivePriorityEndDate(period);
  if (!endDate) return 'Prioritized · Until you turn it off';
  const endLabel = formatDate(endDate, {
    weekday: 'short',
    ...(endDate.slice(0, 4) !== currentDate.slice(0, 4) ? { year: 'numeric' } : {})
  });
  return `Prioritized · through ${endLabel}`;
}

function EntryPlanDetails({
  entry,
  personSparks,
  compact = false,
  currentDate,
  onOpenSavedPlan,
  onAddPlanningSpark,
  onRestorePlanningSpark,
  onViewSpark,
  onAddNextStep
}: {
  entry: AheadCardEntry;
  personSparks: readonly PersonSpark[];
  compact?: boolean;
  currentDate?: string;
  onOpenSavedPlan: (
    plan: PlanningPlan,
    mode: PlanningDialogMode,
    event?: MouseEvent<HTMLButtonElement>
  ) => void;
  onAddPlanningSpark: (plan: PlanningPlan) => string | null;
  onRestorePlanningSpark: (sparkId: string) => string | null;
  onViewSpark: (sparkId: string) => void;
  onAddNextStep: (plan: PlanningPlan) => void;
}) {
  if (entry.plans.length === 0) return null;
  const [first, ...more] = entry.plans;
  const firstSpark = first?.linkedSparkId
    ? personSparks.find(item => item.id === first.linkedSparkId)
    : undefined;
  return (
    <div className="ahead-view__entry-plans">
      {first && (
        <PlanningPlanDetails
          plan={first}
          {...(firstSpark ? { spark: firstSpark } : {})}
          compact={compact}
          {...(currentDate ? { currentDate } : {})}
          {...(!compact
            ? { onEditPlan: (event: MouseEvent<HTMLButtonElement>) => onOpenSavedPlan(first, 'edit', event) }
            : {})}
          onViewSpark={onViewSpark}
          onAddSpark={onAddPlanningSpark}
          onRestoreSpark={onRestorePlanningSpark}
          onAddNextStep={() => onAddNextStep(first)}
        />
      )}
      {more.length > 0 && (
        <details className="ahead-view__more-plans">
          <summary>More plans · {more.length}</summary>
          {more.map(plan => {
            const spark = plan.linkedSparkId
              ? personSparks.find(item => item.id === plan.linkedSparkId)
              : undefined;
            return (
              <div className="ahead-view__more-plan" key={plan.id}>
                <p>{formatPlanningDateRange(plan.occurrenceDate)}</p>
                <PlanningPlanDetails
                  plan={plan}
                  {...(spark ? { spark } : {})}
                  compact={compact}
                  {...(currentDate ? { currentDate } : {})}
                  onEditPlan={event => onOpenSavedPlan(plan, 'edit', event)}
                  onViewSpark={onViewSpark}
                  onAddSpark={onAddPlanningSpark}
                  onRestoreSpark={onRestorePlanningSpark}
                  onAddNextStep={() => onAddNextStep(plan)}
                />
              </div>
            );
          })}
        </details>
      )}
    </div>
  );
}

function RhythmAheadCard({
  entry,
  selection,
  evaluationInstant,
  localTimeZone,
  rhythmScores,
  statusHandlers,
  onOpenDetails,
  onPersonSelect,
  onPlan,
  personSparks,
  onOpenSavedPlan,
  onAddPlanningSpark,
  onRestorePlanningSpark,
  onViewSpark,
  onAddNextStep,
  onActionMessage
}: {
  entry: AheadCardEntry;
  selection: SurveyAheadSelection;
  rhythmScores?: ReadonlyMap<string, RhythmScoreResult>;
  evaluationInstant: Date;
  localTimeZone: string;
  statusHandlers: RhythmStatusHandlers;
  onOpenDetails: (rhythmId: string, event: MouseEvent<HTMLButtonElement>) => void;
  onPersonSelect: (personId: PersonPreview['id']) => void;
  onPlan: (
    entry: AheadCardEntry,
    event: MouseEvent<HTMLButtonElement>,
    planAnotherDate?: boolean
  ) => void;
  personSparks: readonly PersonSpark[];
  onOpenSavedPlan: (
    plan: PlanningPlan,
    mode: PlanningDialogMode,
    event?: MouseEvent<HTMLButtonElement>
  ) => void;
  onAddPlanningSpark: (plan: PlanningPlan) => string | null;
  onRestorePlanningSpark: (sparkId: string) => string | null;
  onViewSpark: (sparkId: string) => void;
  onAddNextStep: (plan: PlanningPlan) => void;
  onActionMessage?: (message: string) => void;
}) {
  const rhythm = entry.rhythm ?? entry.item?.rhythm;
  if (!rhythm) return null;
  const firstItem = entry.occurrences[0];
  const activePriorityItem = entry.occurrences.find(item =>
    item.rhythm?.priority && isRhythmPriorityActiveOnDate(item.rhythm.priority, item.date)
  );
  const priorityPeriod = activePriorityItem?.rhythm?.priority;
  const priorityDate = activePriorityItem?.date ?? firstItem?.date ?? selection.currentDate;
  const people = firstItem?.people;
  const selectableOccurrences = entry.occurrences.filter(item => planningSourceForAheadItem(item));
  const hasPlan = entry.plans.length > 0;
  const primaryPlan = entry.plans[0];
  const primarySpark = primaryPlan?.linkedSparkId
    ? personSparks.find(item => item.id === primaryPlan.linkedSparkId)
    : undefined;
  const completedPrimary = Boolean(primarySpark?.completed && !primarySpark.archived);
  const snooze = activeRhythmSnooze(rhythm.snoozePeriods, evaluationInstant);
  const plannedDates = entry.plans.map(plan => plan.occurrenceDate);
  const planAction = selectableOccurrences.length === 0
    ? null
    : !primaryPlan
      ? (
        <PlanningPlanAction
          title={rhythm.title}
          existing={false}
          actionLabel="Plan"
          onClick={event => onPlan(entry, event)}
        />
      )
      : entry.plans.length > 1
        ? (
          <PlanningPlanAction
            title={rhythm.title}
            existing={false}
            actionLabel="Choose date"
            onClick={event => onPlan(entry, event)}
          />
        )
        : completedPrimary
          ? (
            <PlanningPlanAction
              title={rhythm.title}
              existing={false}
              actionLabel="Plan another date"
              onClick={event => onPlan(entry, event, true)}
            />
          )
          : (
            <PlanningPlanAction
              title={rhythm.title}
              existing
              onClick={event => onOpenSavedPlan(primaryPlan, 'edit', event)}
            />
          );
  const recoverySummary = primaryPlan && (!primarySpark || primarySpark.archived)
    ? (
      <PlanningPlanDetails
        plan={primaryPlan}
        {...(primarySpark ? { spark: primarySpark } : {})}
        compact
        showNextStep={false}
        currentDate={selection.currentDate}
        onViewSpark={onViewSpark}
        onAddSpark={onAddPlanningSpark}
        onRestoreSpark={onRestorePlanningSpark}
        onAddNextStep={() => onAddNextStep(primaryPlan)}
      />
    )
    : null;

  return (
    <li className="ahead-view__item">
      <RhythmCard
        variant="planning"
        rhythm={rhythm}
        {...(people ? { people } : {})}
        priorityDate={priorityDate}
        statusInstant={evaluationInstant}
        {...(rhythmScores ? { rhythmScores } : {})}
        onPersonSelect={onPersonSelect}
        onDetails={event => onOpenDetails(rhythm.id, event)}
        planningExpandedHeaderAction={(
          <RhythmHistoryControl
            rhythm={rhythm}
            {...(rhythmScores ? { rhythmScores } : {})}
            inline
            onActivate={event => onOpenDetails(rhythm.id, event)}
          />
        )}
        planningHeaderMeta={(
          <div className="ahead-view__card-meta">
            {firstItem
              ? (
                <PlanningDateFooter
                  occurrences={entry.occurrences}
                  currentDate={selection.currentDate}
                  title={rhythm.title}
                  plannedDates={plannedDates}
                  compact
                />
              )
              : <span className="ahead-view__card-date">No upcoming date in this horizon</span>}
            {priorityPeriod && (
              <p className="ahead-view__priority-status" role="status">
                <RhythmPriorityStar filled />
                {priorityStatusLabel(priorityPeriod, selection.currentDate)}
              </p>
            )}
            {snooze && (
              <p className="ahead-view__snoozed-status" role="status">
                <RhythmSnoozeMoon filled />
                {snooze.endDateExclusive
                  ? `Paused · wakes ${formatDate(snooze.endDateExclusive, {
                    ...(snooze.endDateExclusive.slice(0, 4) !== selection.currentDate.slice(0, 4)
                      ? { year: 'numeric' }
                      : {})
                  })}`
                  : 'Paused · until resumed'}
              </p>
            )}
            {entry.planningWindowOpen && !hasPlan && (
              <span className="ahead-view__plan-now">Plan now</span>
            )}
          </div>
        )}
        {...(primaryPlan ? {
          planningSummary: (
            primarySpark && !primarySpark.archived
              ? (
                <TendNudge
                  spark={primarySpark}
                  rhythmTitle={rhythm.title}
                  workDateLabel={aheadDateLabel(primarySpark.dueDate ?? primaryPlan.revisitDate, selection.currentDate)}
                  occurrenceDateLabel={aheadDateLabel(primaryPlan.occurrenceDate, selection.currentDate)}
                  onViewSpark={onViewSpark}
                />
              )
              : recoverySummary
          )
        } : {})}
        planningActions={(
          <>
            {rhythmStatusActions(
              rhythm,
              evaluationInstant,
              localTimeZone,
              statusHandlers,
              onActionMessage
            )}
            {planAction}
          </>
        )}
      />
    </li>
  );
}

function OtherAheadCard({
  entry,
  selection,
  evaluationInstant,
  localTimeZone,
  onPlan,
  personSparks,
  onOpenSavedPlan,
  onAddPlanningSpark,
  onRestorePlanningSpark,
  onViewSpark,
  onAddNextStep
}: {
  entry: AheadCardEntry;
  selection: SurveyAheadSelection;
  evaluationInstant: Date;
  localTimeZone: string;
  onPlan: (entry: AheadCardEntry, event: MouseEvent<HTMLButtonElement>) => void;
  personSparks: readonly PersonSpark[];
  onOpenSavedPlan: (
    plan: PlanningPlan,
    mode: PlanningDialogMode,
    event?: MouseEvent<HTMLButtonElement>
  ) => void;
  onAddPlanningSpark: (plan: PlanningPlan) => string | null;
  onRestorePlanningSpark: (sparkId: string) => string | null;
  onViewSpark: (sparkId: string) => void;
  onAddNextStep: (plan: PlanningPlan) => void;
}) {
  const item = entry.item;
  if (!item) return null;
  const source = planningSourceForAheadItem(item);
  const hasPlan = entry.plans.length > 0;
  if (item.kind === 'information' && item.calendarEvent) {
    return (
      <CalendarEventRow
        event={item.calendarEvent}
        now={evaluationInstant.getTime()}
        timeZone={localTimeZone}
        expandable
        eventContext={item.periodLabel}
        {...(source ? {
          eventAction: (
            <PlanningPlanAction
              title={item.title}
              existing={hasPlan}
              compact
              onClick={event => onPlan(entry, event)}
            />
          )
        } : {})}
        {...(entry.planningWindowOpen || entry.plans.length > 0 ? {
          eventDetails: (
            <>
              {entry.planningWindowOpen && !hasPlan && (
                <span className="ahead-view__plan-now">Plan now</span>
              )}
              {entry.plans.length > 0 && (
                <EntryPlanDetails
                  entry={entry}
                  personSparks={personSparks}
                  onOpenSavedPlan={onOpenSavedPlan}
                  onAddPlanningSpark={onAddPlanningSpark}
                  onRestorePlanningSpark={onRestorePlanningSpark}
                  onViewSpark={onViewSpark}
                  onAddNextStep={onAddNextStep}
                />
              )}
            </>
          )
        } : {})}
      />
    );
  }
  return (
    <li className="ahead-view__item">
      <article className="ahead-view__source-card">
        {entry.planningWindowOpen && !hasPlan && (
          <span className="ahead-view__plan-now">Plan now</span>
        )}
        <h3>{item.title}</h3>
        <div className="ahead-view__card-meta">
          <span className="ahead-view__card-source">{item.periodLabel}</span>
          <PlanningDateFooter
            occurrences={entry.occurrences}
            currentDate={selection.currentDate}
            title={item.title}
          />
        </div>
        {entry.plans.length > 0 && (
          <EntryPlanDetails
            entry={entry}
            personSparks={personSparks}
            onOpenSavedPlan={onOpenSavedPlan}
            onAddPlanningSpark={onAddPlanningSpark}
            onRestorePlanningSpark={onRestorePlanningSpark}
            onViewSpark={onViewSpark}
            onAddNextStep={onAddNextStep}
          />
        )}
        {source && (
          <div className="ahead-view__source-actions">
            <PlanningPlanAction
              title={item.title}
              existing={hasPlan}
              onClick={event => onPlan(entry, event)}
            />
          </div>
        )}
      </article>
    </li>
  );
}

export function AheadView({
  selection,
  rhythmScores,
  onOpenDetails,
  onPersonSelect,
  evaluationInstant,
  localTimeZone,
  statusHandlers,
  planningSettings,
  planningPlans,
  rhythmSources,
  personSparks,
  onSavePlan,
  onDeletePlanningStep,
  onAddPlanningSpark,
  onRestorePlanningSpark,
  onViewSpark,
  requestedPlanId,
  onRequestedPlanHandled
}: {
  selection: SurveyAheadSelection;
  rhythmScores?: ReadonlyMap<string, RhythmScoreResult>;
  onOpenDetails: (rhythmId: string, event: MouseEvent<HTMLButtonElement>) => void;
  onPersonSelect: (personId: PersonPreview['id']) => void;
  evaluationInstant: Date;
  localTimeZone: string;
  statusHandlers: RhythmStatusHandlers;
  planningSettings: readonly PlanningSetting[];
  planningPlans: readonly PlanningPlan[];
  rhythmSources: readonly RhythmPreview[];
  personSparks: readonly PersonSpark[];
  onSavePlan: (
    plan: PlanningPlan,
    leadTime: PlanningLeadTime,
    mode: PlanningDialogMode
  ) => string | null;
  onDeletePlanningStep?: (planId: string) => string | null;
  onAddPlanningSpark: (plan: PlanningPlan) => string | null;
  onRestorePlanningSpark: (sparkId: string) => string | null;
  onViewSpark: (sparkId: string) => void;
  requestedPlanId?: string | null;
  onRequestedPlanHandled?: () => void;
}) {
  const [planRequest, setPlanRequest] = useState<PlanRequest | null>(null);
  const [occurrenceChoice, setOccurrenceChoice] = useState<{
    title: string;
    items: readonly SurveyAheadItem[];
    plans: readonly PlanningPlan[];
  } | null>(null);
  const planDialogReturnFocusRef = useRef<HTMLButtonElement | null>(null);
  const dialogHistoryRef = useRef(false);
  const dialogHistorySequenceRef = useRef(0);
  const dialogHistoryEntryRef = useRef<number | null>(null);
  const dialogHistoryId = useId();
  const [toastMessage, setToastMessage] = useState('');
  const dialogOpen = Boolean(planRequest || occurrenceChoice);

  useEffect(() => {
    if (!dialogOpen || dialogHistoryRef.current) return;
    const state = window.history.state && typeof window.history.state === 'object'
      ? window.history.state as Record<string, unknown>
      : {};
    const entryId = ++dialogHistorySequenceRef.current;
    dialogHistoryEntryRef.current = entryId;
    window.history.pushState(
      { ...state, __tendAheadDialog: `${dialogHistoryId}:${entryId}` },
      '',
      window.location.href
    );
    dialogHistoryRef.current = true;
  }, [dialogHistoryId, dialogOpen]);

  useEffect(() => {
    const onPopState = (event: PopStateEvent) => {
      const state = event.state && typeof event.state === 'object'
        ? event.state as Record<string, unknown>
        : {};
      if (!dialogHistoryRef.current) return;
      if (state.__tendAheadDialog === `${dialogHistoryId}:${dialogHistoryEntryRef.current}`) return;
      dialogHistoryRef.current = false;
      dialogHistoryEntryRef.current = null;
      setPlanRequest(null);
      setOccurrenceChoice(null);
      restorePlanDialogFocus();
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [dialogHistoryId]);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(''), 3200);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  function restorePlanDialogFocus() {
    const target = planDialogReturnFocusRef.current;
    planDialogReturnFocusRef.current = null;
    if (!target) return;
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        if (target.isConnected && !target.matches(':disabled')) {
          target.focus({ preventScroll: true });
        }
      });
    });
  }
  const allItems = [
    ...selection.priorities,
    ...selection.thisWeek,
    ...selection.timeToPlan,
    ...selection.laterThisYear
  ].filter((item, index, items) => items.findIndex(candidate => candidate.id === item.id) === index);
  const allRhythmOccurrences = selection.allRhythmOccurrences
    ?? allItems.filter(item => item.kind === 'rhythm' && item.rhythm);
  const planningItemsForRhythm = (rhythmId: string) => allRhythmOccurrences
    .filter(item => item.rhythm?.id === rhythmId)
    .sort((left, right) => left.date.localeCompare(right.date));
  const planningItemsForEntry = (entry: AheadCardEntry) => entry.rhythm
    ? planningItemsForRhythm(entry.rhythm.id)
    : entry.occurrences;
  const candidates = allItems.flatMap(item => {
    const source = planningSourceForAheadItem(item);
    return source ? [{ item, ...source }] : [];
  });
  const planSettings = new Map(planningSettings.map(setting => [
    `${setting.sourceKind}:${setting.sourceId}`,
    setting
  ]));
  const weekEnd = weekEndForDate(selection.currentDate);
  const sixWeekEnd = addCalendarDays(selection.currentDate, 42);
  const rhythmItems = new Map<string, { item: SurveyAheadItem; occurrences: SurveyAheadItem[] }>();
  const otherEntries: AheadCardEntry[] = [];
  for (const item of allItems) {
    if (item.kind === 'rhythm' && item.rhythm) {
      const key = `rhythm:${item.rhythm.id}`;
      const existing = rhythmItems.get(key);
      if (existing) existing.occurrences.push(item);
      else rhythmItems.set(key, { item, occurrences: [item] });
    } else {
      otherEntries.push({
        key: `item:${item.id}`,
        item,
        occurrences: [item],
        group: item.date <= weekEnd
          ? 'this-week'
          : 'coming-up',
        plans: [],
        planningWindowOpen: false
      });
    }
  }
  const entries = [...rhythmItems.entries()].map(([key, group]) => {
    const occurrences = [...group.occurrences].sort((left, right) => left.date.localeCompare(right.date));
    const firstItem = occurrences[0]!;
    const rhythm = firstItem.rhythm;
    const source = planningSourceForAheadItem(firstItem);
    const setting = source ? planSettings.get(`${source.sourceKind}:${source.sourceId}`) : undefined;
    const planItems = rhythm ? planningItemsForRhythm(rhythm.id) : occurrences;
    const plans = planItems.flatMap(item => {
      const plan = planningPlanForOccurrence(item, planningPlans);
      return plan ? [plan] : [];
    }).filter((plan, index, plans) => plans.findIndex(candidate => candidate.id === plan.id) === index)
      .sort((left, right) => left.occurrenceDate.localeCompare(right.occurrenceDate));
    const planningWindowOpen = occurrences.some(item => {
      if (item.readyToPrepare === true) return true;
      if (!setting) return false;
      const startsOn = planningStartDate(item.date, setting.leadTime);
      return startsOn !== null && startsOn <= selection.currentDate;
    });
    return {
      key,
      item: firstItem,
      ...(rhythm ? { rhythm } : {}),
      occurrences,
      group: firstItem.date <= weekEnd ? 'this-week' as const : 'coming-up' as const,
      plans,
      planningWindowOpen
    };
  });
  otherEntries.forEach(entry => {
    const source = entry.item ? planningSourceForAheadItem(entry.item) : null;
    const setting = source ? planSettings.get(`${source.sourceKind}:${source.sourceId}`) : undefined;
    const plan = entry.item ? planningPlanForOccurrence(entry.item, planningPlans) : undefined;
    entry.plans = plan ? [plan] : [];
    if (entry.item && setting) {
      const startsOn = planningStartDate(entry.item.date, setting.leadTime);
      entry.planningWindowOpen = startsOn !== null && startsOn <= selection.currentDate;
    }
  });
  const snoozedEntries: AheadCardEntry[] = rhythmSources.flatMap(rhythm => {
    if (!activeRhythmSnooze(rhythm.snoozePeriods, evaluationInstant)) return [];
    const key = `rhythm:${rhythm.id}`;
    const matching = allItems.filter(item => item.rhythm?.id === rhythm.id)
      .sort((left, right) => left.date.localeCompare(right.date));
    const plans = planningItemsForRhythm(rhythm.id).flatMap(item => {
      const plan = planningPlanForOccurrence(item, planningPlans);
      return plan ? [plan] : [];
    }).filter((plan, index, values) => values.findIndex(candidate => candidate.id === plan.id) === index)
      .sort((left, right) => left.occurrenceDate.localeCompare(right.occurrenceDate));
    return [{
      key,
      ...(matching[0] ? { item: matching[0] } : {}),
      rhythm,
      occurrences: matching,
      group: 'snoozed' as const,
      plans,
      planningWindowOpen: false
    }];
  });
  const snoozedIds = new Set(snoozedEntries.map(entry => entry.rhythm?.id));
  const visibleEntries = [...entries, ...otherEntries]
    .filter(entry => !entry.rhythm || !snoozedIds.has(entry.rhythm.id));
  visibleEntries.sort((left, right) =>
    left.occurrences[0]!.date.localeCompare(right.occurrences[0]!.date)
    || (left.item?.title ?? left.rhythm?.title ?? '').localeCompare(right.item?.title ?? right.rhythm?.title ?? '')
  );
  const thisWeekEntries = visibleEntries.filter(entry => entry.group === 'this-week');
  const comingUpEntries = visibleEntries.filter(entry =>
    entry.group === 'coming-up'
    && (entry.planningWindowOpen || entry.occurrences.some(item => item.date <= sixWeekEnd))
  ).sort((left, right) =>
    Number(right.planningWindowOpen) - Number(left.planningWindowOpen)
    || left.occurrences[0]!.date.localeCompare(right.occurrences[0]!.date)
    || (left.item?.title ?? left.rhythm?.title ?? '').localeCompare(right.item?.title ?? right.rhythm?.title ?? '')
  );
  const laterEntries = visibleEntries.filter(entry =>
    entry.group === 'coming-up'
    && !entry.planningWindowOpen
    && !entry.occurrences.some(item => item.date <= sixWeekEnd)
  );
  const representedPlanIds = new Set([
    ...visibleEntries.flatMap(entry => entry.plans.map(plan => plan.id)),
    ...snoozedEntries.flatMap(entry => entry.plans.map(plan => plan.id))
  ]);
  const historicalEntries = planningPlans.filter(plan => !representedPlanIds.has(plan.id)).map(plan => {
    const item = candidates.find(candidate =>
      candidate.sourceKind === plan.sourceKind
      && candidate.sourceId === plan.sourceId
      && candidate.item.date === plan.occurrenceDate
    )?.item;
    const sourceRhythm = plan.sourceKind === 'rhythm'
      ? rhythmSources.find(rhythm => rhythm.id === plan.sourceId)
      : undefined;
    const spark = plan.linkedSparkId
      ? personSparks.find(candidate => candidate.id === plan.linkedSparkId)
      : undefined;
    return {
      key: plan.id,
      sourceName: item?.title ?? sourceRhythm?.title ?? 'Saved moment',
      eventDateLabel: formatPlanningDateRange(item?.date ?? plan.occurrenceDate, item?.endDate),
      plan,
      ...(spark ? { spark } : {})
    };
  });
  const uniqueRhythmCount = (items: readonly AheadCardEntry[]) =>
    new Set(items.flatMap(entry => entry.rhythm ? [entry.rhythm.id] : [])).size;
  const thisWeekRhythmCount = uniqueRhythmCount(thisWeekEntries);
  const comingUpRhythmCount = uniqueRhythmCount([...comingUpEntries, ...laterEntries]);
  const snoozedRhythmCount = uniqueRhythmCount(snoozedEntries);
  const currentPlanEntry = planRequest?.plan
    ? planRequest.plan
    : planRequest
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

  useEffect(() => {
    if (!requestedPlanId) return;
    const plan = planningPlans.find(item => item.id === requestedPlanId);
    if (plan) {
      const sourceItem = candidates.find(candidate =>
        candidate.sourceKind === plan.sourceKind
        && candidate.sourceId === plan.sourceId
        && candidate.item.date === plan.occurrenceDate
      )?.item;
      const sourceRhythm = plan.sourceKind === 'rhythm'
        ? rhythmSources.find(rhythm => rhythm.id === plan.sourceId)
        : undefined;
      const options = sourceRhythm
        ? planningDateOptions(
          planningItemsForRhythm(sourceRhythm.id),
          planningPlans,
          personSparks,
          selection.currentDate
        )
        : [];
      const occurrenceOptions = options.some(option => option.date === plan.occurrenceDate)
        ? options
        : undefined;
      setPlanRequest({
        sourceKind: plan.sourceKind,
        sourceId: plan.sourceId,
        sourceName: sourceItem?.title ?? sourceRhythm?.title ?? 'Saved moment',
        occurrenceDate: plan.occurrenceDate,
        eventDateLabel: formatPlanningDateRange(sourceItem?.date ?? plan.occurrenceDate, sourceItem?.endDate),
        mode: 'edit',
        plan,
        ...(occurrenceOptions ? { occurrenceOptions } : {})
      });
    }
    onRequestedPlanHandled?.();
  }, [requestedPlanId, planningPlans, selection, rhythmSources, personSparks, onRequestedPlanHandled]);

  function openPlanForItem(
    item: SurveyAheadItem,
    occurrenceOptions?: readonly PlanningDateOption[]
  ) {
    const source = planningSourceForAheadItem(item);
    if (!source) return;
    const plan = planningPlanForOccurrence(item, planningPlans);
    setOccurrenceChoice(null);
    setPlanRequest({
      ...source,
      sourceName: item.title,
      occurrenceDate: item.date,
      eventDateLabel: formatPlanningDateRange(item.date, item.endDate),
      mode: plan ? 'edit' : 'new',
      ...(plan ? { plan } : {}),
      ...(occurrenceOptions ? { occurrenceOptions } : {})
    });
  }

  function openPlanForEntry(
    entry: AheadCardEntry,
    event: MouseEvent<HTMLButtonElement>,
    planAnotherDate = false
  ) {
    const rhythm = entry.rhythm ?? entry.item?.rhythm;
    const items = (rhythm ? planningItemsForRhythm(rhythm.id) : entry.occurrences)
      .filter(item => planningSourceForAheadItem(item));
    if (items.length === 0) return;
    if (rhythm) {
      const plans = planningPlans.filter(plan =>
        plan.sourceKind === 'rhythm' && plan.sourceId === rhythm.id
      );
      const options = planningDateOptions(
        items,
        plans,
        personSparks,
        selection.currentDate,
        planAnotherDate
      );
      const selected = options.length === 1 ? options[0] : undefined;
      planDialogReturnFocusRef.current = event.currentTarget;
      setOccurrenceChoice(null);
      setPlanRequest({
        sourceKind: 'rhythm',
        sourceId: rhythm.id,
        sourceName: rhythm.title,
        occurrenceDate: selected?.date ?? '',
        eventDateLabel: selected?.label ?? 'Choose an upcoming date',
        mode: selected?.plan ? 'edit' : 'new',
        ...(selected?.plan ? { plan: selected.plan } : {}),
        occurrenceOptions: options
      });
      return;
    }
    if (items.length > 1) {
      planDialogReturnFocusRef.current = event.currentTarget;
      setOccurrenceChoice({
        title: entry.rhythm?.title ?? entry.item?.title ?? 'Saved moment',
        items,
        plans: entry.plans
      });
      return;
    }
    planDialogReturnFocusRef.current = event.currentTarget;
    openPlanForItem(items[0]!);
  }

  function openSavedPlan(
    plan: PlanningPlan,
    sourceName: string,
    eventDateLabel: string,
    mode: PlanningDialogMode,
    event?: MouseEvent<HTMLButtonElement>,
    occurrenceOptions?: readonly PlanningDateOption[]
  ) {
    if (event) planDialogReturnFocusRef.current = event.currentTarget;
    setOccurrenceChoice(null);
    setPlanRequest({
      sourceKind: plan.sourceKind,
      sourceId: plan.sourceId,
      sourceName,
      occurrenceDate: plan.occurrenceDate,
      eventDateLabel,
      mode,
      plan,
      ...(occurrenceOptions ? { occurrenceOptions } : {})
    });
  }

  function handleChooseOccurrence(item: SurveyAheadItem) {
    openPlanForItem(item);
  }

  function closePlanRequest() {
    setPlanRequest(null);
    setOccurrenceChoice(null);
    if (dialogHistoryRef.current) {
      dialogHistoryRef.current = false;
      dialogHistoryEntryRef.current = null;
      window.history.back();
    }
    restorePlanDialogFocus();
  }

  function renderEntry(entry: AheadCardEntry) {
    if (entry.rhythm || entry.item?.rhythm) {
      return (
        <RhythmAheadCard
          key={entry.key}
          entry={entry}
          selection={selection}
          {...(rhythmScores ? { rhythmScores } : {})}
          evaluationInstant={evaluationInstant}
          localTimeZone={localTimeZone}
          statusHandlers={statusHandlers}
          onOpenDetails={onOpenDetails}
          onPersonSelect={onPersonSelect}
          onPlan={openPlanForEntry}
          onActionMessage={setToastMessage}
          personSparks={personSparks}
          onOpenSavedPlan={(plan, mode, event) => openSavedPlan(
            plan,
            entry.item?.title ?? entry.rhythm?.title ?? 'Saved moment',
            formatPlanningDateRange(plan.occurrenceDate),
            mode,
            event,
            planningDateOptions(
              planningItemsForEntry(entry),
              entry.plans,
              personSparks,
              selection.currentDate
            )
          )}
          onAddPlanningSpark={onAddPlanningSpark}
          onRestorePlanningSpark={onRestorePlanningSpark}
          onViewSpark={onViewSpark}
          onAddNextStep={plan => openSavedPlan(
            plan,
            entry.item?.title ?? entry.rhythm?.title ?? 'Saved moment',
            formatPlanningDateRange(plan.occurrenceDate),
            'next-step'
          )}
        />
      );
    }
    return (
      <OtherAheadCard
        key={entry.key}
        entry={entry}
        selection={selection}
        evaluationInstant={evaluationInstant}
        localTimeZone={localTimeZone}
        onPlan={openPlanForEntry}
        personSparks={personSparks}
        onOpenSavedPlan={(plan, mode, event) => openSavedPlan(
          plan,
          entry.item?.title ?? 'Saved moment',
          formatPlanningDateRange(plan.occurrenceDate),
          mode,
          event
        )}
        onAddPlanningSpark={onAddPlanningSpark}
        onRestorePlanningSpark={onRestorePlanningSpark}
        onViewSpark={onViewSpark}
        onAddNextStep={plan => openSavedPlan(
          plan,
          entry.item?.title ?? 'Saved moment',
          formatPlanningDateRange(plan.occurrenceDate),
          'next-step'
        )}
      />
    );
  }

  return (
    <main className="weekly-review ahead-view" aria-labelledby="ahead-title">
      <header className="ahead-view__heading">
        <p>Ahead</p>
        <h1 id="ahead-title">Make room for what matters.</h1>
        <AheadActionGuide />
      </header>
      <div className="weekly-review__sections ahead-view__sections">
        <section className="weekly-review__section ahead-view__section" aria-labelledby="ahead-this-week-heading">
          <h2 className="ahead-view__section-heading" id="ahead-this-week-heading">
            <span>This week</span>
            <span className="ahead-view__section-count">
              {thisWeekRhythmCount} {thisWeekRhythmCount === 1 ? 'Rhythm' : 'Rhythms'}
            </span>
          </h2>
          {thisWeekEntries.length > 0 ? (
            <ul className="ahead-view__items">
              {thisWeekEntries.map(renderEntry)}
            </ul>
          ) : <p className="ahead-view__empty">Nothing this week.</p>}
        </section>
        <section className="weekly-review__section ahead-view__section" aria-labelledby="ahead-coming-up-heading">
          <h2 className="ahead-view__section-heading" id="ahead-coming-up-heading">
            <span>Coming up</span>
            <span className="ahead-view__section-count">
              {comingUpRhythmCount} {comingUpRhythmCount === 1 ? 'Rhythm' : 'Rhythms'}
            </span>
          </h2>
          <ul className="ahead-view__items">
            {comingUpEntries.map(renderEntry)}
          </ul>
          {laterEntries.length > 0 && (
            <details className="ahead-view__later">
              <summary>Later this year · {laterEntries.length}</summary>
              <ul className="ahead-view__items">
                {laterEntries.map(renderEntry)}
              </ul>
            </details>
          )}
          {comingUpEntries.length === 0 && laterEntries.length === 0 && (
            <p className="ahead-view__empty">Nothing else coming up.</p>
          )}
        </section>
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
                    onEditPlan={mode => openSavedPlan(
                      entry.plan,
                      entry.sourceName,
                      entry.eventDateLabel,
                      mode
                    )}
                    onAddSpark={onAddPlanningSpark}
                    onRestoreSpark={onRestorePlanningSpark}
                    onViewSpark={onViewSpark}
                    onAddNextStep={() => openSavedPlan(
                      entry.plan,
                      entry.sourceName,
                      entry.eventDateLabel,
                      'next-step'
                    )}
                  />
                </li>
              ))}
            </ul>
          </details>
        )}
        {snoozedEntries.length > 0 && (
          <section className="weekly-review__section ahead-view__section ahead-view__snoozed" aria-labelledby="ahead-snoozed-heading">
            <h2 className="ahead-view__section-heading" id="ahead-snoozed-heading">
              <span>Snoozed</span>
              <span className="ahead-view__section-count">
                {snoozedRhythmCount} {snoozedRhythmCount === 1 ? 'Rhythm' : 'Rhythms'}
              </span>
            </h2>
            <ul className="ahead-view__items">
              {snoozedEntries.map(entry => (
                <RhythmAheadCard
                  key={entry.key}
                  entry={entry}
                  selection={selection}
                  evaluationInstant={evaluationInstant}
                  localTimeZone={localTimeZone}
                  statusHandlers={statusHandlers}
                  onOpenDetails={onOpenDetails}
                  onPersonSelect={onPersonSelect}
                  onPlan={openPlanForEntry}
                  onActionMessage={setToastMessage}
                  personSparks={personSparks}
                  onOpenSavedPlan={(plan, mode, event) => openSavedPlan(
                    plan,
                    entry.rhythm?.title ?? 'Saved moment',
                    formatPlanningDateRange(plan.occurrenceDate),
                    mode,
                    event,
                    planningDateOptions(
                      planningItemsForEntry(entry),
                      entry.plans,
                      personSparks,
                      selection.currentDate
                    )
                  )}
                  onAddPlanningSpark={onAddPlanningSpark}
                  onRestorePlanningSpark={onRestorePlanningSpark}
                  onViewSpark={onViewSpark}
                  onAddNextStep={plan => openSavedPlan(
                    plan,
                    entry.rhythm?.title ?? 'Saved moment',
                    formatPlanningDateRange(plan.occurrenceDate),
                    'next-step'
                  )}
                />
              ))}
            </ul>
          </section>
        )}
      </div>
      {occurrenceChoice && (
        <PlanningOccurrenceChoice
          title={occurrenceChoice.title}
          items={occurrenceChoice.items}
          plans={occurrenceChoice.plans}
          formatDate={item => aheadChoiceDateLabel(item, selection.currentDate)}
          onChoose={handleChooseOccurrence}
          onCancel={closePlanRequest}
          presentation="sheet"
        />
      )}
      {planRequest && (
        <PlanningPlanDialog
          open
          sourceKind={planRequest.sourceKind}
          sourceId={planRequest.sourceId}
          sourceName={planRequest.sourceName}
          occurrenceDate={planRequest.occurrenceDate}
          eventDateLabel={planRequest.eventDateLabel}
          {...(planRequest.occurrenceOptions
            ? { occurrenceOptions: planRequest.occurrenceOptions }
            : {})}
          {...(currentPlanEntry ? { existing: currentPlanEntry } : {})}
          {...(existingRequestSetting ? { existingLeadTime: existingRequestSetting.leadTime } : {})}
          mode={planRequest.mode}
          completedStep={Boolean(currentPlanEntry?.linkedSparkId
            && personSparks.find(item => item.id === currentPlanEntry.linkedSparkId)?.completed)}
          onCancel={closePlanRequest}
          onSave={(plan, leadTime, mode) => {
            const error = onSavePlan(plan, leadTime, mode);
            if (!error) setToastMessage('Plan saved');
            return error;
          }}
          {...(onDeletePlanningStep ? { onDeleteStep: onDeletePlanningStep } : {})}
        />
      )}
      {toastMessage && (
        <div className="ahead-view__toast" role="status" aria-live="polite">
          {toastMessage}
        </div>
      )}
    </main>
  );
}
