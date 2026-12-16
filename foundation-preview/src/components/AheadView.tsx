import { useEffect, useState } from 'react';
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
import { CalendarEventRow } from './CalendarEventRow.tsx';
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

function aheadDateLabel(value: string, currentDate: string): string {
  const tomorrow = addCalendarDays(currentDate, 1);
  const date = formatDate(value, {
    weekday: 'short',
    ...(value.slice(0, 4) !== currentDate.slice(0, 4) ? { year: 'numeric' } : {})
  });
  if (value === currentDate) return `Today · ${date}`;
  if (value === tomorrow) return `Tomorrow · ${date}`;
  return date;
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
  const time = item.rhythm?.timeLabel;
  return time ? `${date} · ${time}` : date;
}

function weekEndForDate(value: string): string {
  const weekday = new Date(`${value}T00:00:00.000Z`).getUTCDay();
  const monday = addCalendarDays(value, -((weekday + 6) % 7));
  return addCalendarDays(monday, 6);
}

function TaskListIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M8.5 6h12M8.5 12h12M8.5 18h12M3.5 6h.01M3.5 12h.01M3.5 18h.01"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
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
        <TaskListIcon />
        <span><strong>Plan</strong> — Choose a next step.</span>
      </p>
    </div>
  );
}

function PlanningPlanDetails({
  plan,
  spark,
  onEditPlan,
  onViewSpark,
  onAddSpark,
  onRestoreSpark,
  onAddNextStep
}: {
  plan: PlanningPlan;
  spark?: PersonSpark;
  onEditPlan?: () => void;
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
    <div className="ahead-view__plan-details">
      <div className="ahead-view__next-step">
        <span className="ahead-view__next-step-label">NEXT STEP</span>
        <p>{plan.firstStep}</p>
        <span className="ahead-view__next-step-date">
          Work on it {formatPlanningDate(plan.revisitDate)}
        </span>
      </div>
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
            View Spark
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
  title
}: {
  occurrences: readonly SurveyAheadItem[];
  currentDate: string;
  title: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const orderedOccurrences = [...occurrences].sort((left, right) =>
    left.date.localeCompare(right.date) || left.id.localeCompare(right.id)
  );
  const first = orderedOccurrences[0];
  if (!first) return null;
  const additional = orderedOccurrences.slice(1);
  return (
    <div className="ahead-view__date-list">
      <span className="ahead-view__card-date">
        {first.endDate && first.endDate > first.date
          ? formatPlanningDateRange(first.date, first.endDate)
          : aheadDateLabel(first.date, currentDate)}
      </span>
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
};

function rhythmStatusActions(
  rhythm: RhythmPreview,
  evaluationInstant: Date,
  localTimeZone: string,
  statusHandlers: RhythmStatusHandlers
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

function PlanActionButton({
  title,
  existing,
  compact = false,
  onClick
}: {
  title: string;
  existing: boolean;
  compact?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`ahead-view__plan-action${compact ? ' ahead-view__plan-action--compact' : ''}`}
      aria-label={`${existing ? 'Edit plan for' : 'Plan'} ${title}`}
      onClick={onClick}
    >
      <TaskListIcon />
      {existing ? 'Edit plan' : 'Plan'}
    </button>
  );
}

function OccurrenceChoice({
  title,
  items,
  currentDate,
  plans,
  onChoose,
  onCancel
}: {
  title: string;
  items: readonly SurveyAheadItem[];
  currentDate: string;
  plans: readonly PlanningPlan[];
  onChoose: (item: SurveyAheadItem) => void;
  onCancel: () => void;
}) {
  if (items.length < 2) return null;
  return (
    <div className="ahead-view__occurrence-choice" role="group" aria-label={`Choose an occurrence for ${title}`}>
      <p>Which date would you like to plan?</p>
      <div>
        {items.map(item => {
          const existing = planningPlanForOccurrence(item, plans);
          const date = aheadDateLabel(item.date, currentDate);
          return (
            <button type="button" key={item.id} onClick={() => onChoose(item)}>
              {existing ? 'Edit plan' : 'Plan'} · {date}
            </button>
          );
        })}
        <button type="button" className="ahead-view__occurrence-cancel" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function EntryPlanDetails({
  entry,
  personSparks,
  onOpenSavedPlan,
  onAddPlanningSpark,
  onRestorePlanningSpark,
  onViewSpark,
  onAddNextStep
}: {
  entry: AheadCardEntry;
  personSparks: readonly PersonSpark[];
  onOpenSavedPlan: (plan: PlanningPlan, mode: PlanningDialogMode) => void;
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
                  onEditPlan={() => onOpenSavedPlan(plan, 'edit')}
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
  statusHandlers,
  occurrenceChoice,
  onOpenDetails,
  onPersonSelect,
  onPlan,
  onChooseOccurrence,
  onCancelOccurrenceChoice,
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
  statusHandlers: RhythmStatusHandlers;
  occurrenceChoice: { entryKey: string; items: readonly SurveyAheadItem[] } | null;
  onOpenDetails: (rhythmId: string, event: MouseEvent<HTMLButtonElement>) => void;
  onPersonSelect: (personId: PersonPreview['id']) => void;
  onPlan: (entry: AheadCardEntry) => void;
  onChooseOccurrence: (item: SurveyAheadItem) => void;
  onCancelOccurrenceChoice: () => void;
  personSparks: readonly PersonSpark[];
  onOpenSavedPlan: (plan: PlanningPlan, mode: PlanningDialogMode) => void;
  onAddPlanningSpark: (plan: PlanningPlan) => string | null;
  onRestorePlanningSpark: (sparkId: string) => string | null;
  onViewSpark: (sparkId: string) => void;
  onAddNextStep: (plan: PlanningPlan) => void;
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
  const planAction = selectableOccurrences.length > 0
    ? (
      <PlanActionButton
        title={rhythm.title}
        existing={hasPlan}
        onClick={() => onPlan(entry)}
      />
    )
    : null;
  const choice = occurrenceChoice?.entryKey === entry.key
    ? (
      <OccurrenceChoice
        title={rhythm.title}
        items={occurrenceChoice.items}
        currentDate={selection.currentDate}
        plans={entry.plans}
        onChoose={onChooseOccurrence}
        onCancel={onCancelOccurrenceChoice}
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
        onPersonSelect={onPersonSelect}
        onDetails={event => onOpenDetails(rhythm.id, event)}
        planningMeta={(
          <div className="ahead-view__card-meta">
            {firstItem
              ? (
                <PlanningDateFooter
                  occurrences={entry.occurrences}
                  currentDate={selection.currentDate}
                  title={rhythm.title}
                />
              )
              : <span className="ahead-view__card-date">No upcoming date in this horizon</span>}
          </div>
        )}
        {...(priorityPeriod || entry.planningWindowOpen && !hasPlan
          ? {
            planningStatus: (
              <div className="ahead-view__status-line">
                {priorityPeriod && (
                  <p className="ahead-view__priority-status" role="status">
                    <RhythmPriorityStar filled />
                    {priorityStatusLabel(priorityPeriod, selection.currentDate)}
                  </p>
                )}
                {entry.planningWindowOpen && !hasPlan && (
                  <p className="ahead-view__plan-now">Plan now</p>
                )}
              </div>
            )
          }
          : {})}
        {...(entry.plans.length > 0 ? {
          planningSummary: (
            <EntryPlanDetails
              entry={entry}
              personSparks={personSparks}
              onOpenSavedPlan={onOpenSavedPlan}
              onAddPlanningSpark={onAddPlanningSpark}
              onRestorePlanningSpark={onRestorePlanningSpark}
              onViewSpark={onViewSpark}
              onAddNextStep={onAddNextStep}
            />
          )
        } : {})}
        planningActions={(
          <>
            {rhythmStatusActions(rhythm, evaluationInstant, localTimeZone, statusHandlers)}
            {planAction}
            {choice}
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
  occurrenceChoice,
  onPlan,
  onChooseOccurrence,
  onCancelOccurrenceChoice,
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
  occurrenceChoice: { entryKey: string; items: readonly SurveyAheadItem[] } | null;
  onPlan: (entry: AheadCardEntry) => void;
  onChooseOccurrence: (item: SurveyAheadItem) => void;
  onCancelOccurrenceChoice: () => void;
  personSparks: readonly PersonSpark[];
  onOpenSavedPlan: (plan: PlanningPlan, mode: PlanningDialogMode) => void;
  onAddPlanningSpark: (plan: PlanningPlan) => string | null;
  onRestorePlanningSpark: (sparkId: string) => string | null;
  onViewSpark: (sparkId: string) => void;
  onAddNextStep: (plan: PlanningPlan) => void;
}) {
  const item = entry.item;
  if (!item) return null;
  const source = planningSourceForAheadItem(item);
  const hasPlan = entry.plans.length > 0;
  const choice = occurrenceChoice?.entryKey === entry.key
    ? (
      <OccurrenceChoice
        title={item.title}
        items={occurrenceChoice.items}
        currentDate={selection.currentDate}
        plans={entry.plans}
        onChoose={onChooseOccurrence}
        onCancel={onCancelOccurrenceChoice}
      />
    )
    : null;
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
            <PlanActionButton
              title={item.title}
              existing={hasPlan}
              compact
              onClick={() => onPlan(entry)}
            />
          )
        } : {})}
        {...(entry.planningWindowOpen || entry.plans.length > 0 || choice ? {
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
              {choice}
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
            <PlanActionButton
              title={item.title}
              existing={hasPlan}
              onClick={() => onPlan(entry)}
            />
            {choice}
          </div>
        )}
      </article>
    </li>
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
    entryKey: string;
    items: readonly SurveyAheadItem[];
  } | null>(null);
  const allItems = [
    ...selection.priorities,
    ...selection.thisWeek,
    ...selection.timeToPlan,
    ...selection.laterThisYear
  ].filter((item, index, items) => items.findIndex(candidate => candidate.id === item.id) === index);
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
    const plans = occurrences.flatMap(item => {
      const plan = planningPlanForOccurrence(item, planningPlans);
      return plan ? [plan] : [];
    }).filter((plan, index, plans) => plans.findIndex(candidate => candidate.id === plan.id) === index);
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
    const plans = matching.flatMap(item => {
      const plan = planningPlanForOccurrence(item, planningPlans);
      return plan ? [plan] : [];
    }).filter((plan, index, values) => values.findIndex(candidate => candidate.id === plan.id) === index);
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
      setPlanRequest({
        sourceKind: plan.sourceKind,
        sourceId: plan.sourceId,
        sourceName: sourceItem?.title ?? sourceRhythm?.title ?? 'Saved moment',
        occurrenceDate: plan.occurrenceDate,
        eventDateLabel: formatPlanningDateRange(sourceItem?.date ?? plan.occurrenceDate, sourceItem?.endDate),
        mode: 'edit',
        plan
      });
    }
    onRequestedPlanHandled?.();
  }, [requestedPlanId, planningPlans, selection, rhythmSources, onRequestedPlanHandled]);

  function openPlanForItem(item: SurveyAheadItem) {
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
      ...(plan ? { plan } : {})
    });
  }

  function openPlanForEntry(entry: AheadCardEntry) {
    const items = entry.occurrences.filter(item => planningSourceForAheadItem(item));
    if (items.length === 0) return;
    if (items.length > 1) {
      setOccurrenceChoice({ entryKey: entry.key, items });
      return;
    }
    openPlanForItem(items[0]!);
  }

  function openSavedPlan(
    plan: PlanningPlan,
    sourceName: string,
    eventDateLabel: string,
    mode: PlanningDialogMode
  ) {
    setOccurrenceChoice(null);
    setPlanRequest({
      sourceKind: plan.sourceKind,
      sourceId: plan.sourceId,
      sourceName,
      occurrenceDate: plan.occurrenceDate,
      eventDateLabel,
      mode,
      plan
    });
  }

  function handleChooseOccurrence(item: SurveyAheadItem) {
    openPlanForItem(item);
  }

  function renderEntry(entry: AheadCardEntry) {
    if (entry.rhythm || entry.item?.rhythm) {
      return (
        <RhythmAheadCard
          key={entry.key}
          entry={entry}
          selection={selection}
          evaluationInstant={evaluationInstant}
          localTimeZone={localTimeZone}
          statusHandlers={statusHandlers}
          occurrenceChoice={occurrenceChoice}
          onOpenDetails={onOpenDetails}
          onPersonSelect={onPersonSelect}
          onPlan={openPlanForEntry}
          onChooseOccurrence={handleChooseOccurrence}
          onCancelOccurrenceChoice={() => setOccurrenceChoice(null)}
          personSparks={personSparks}
          onOpenSavedPlan={(plan, mode) => openSavedPlan(
            plan,
            entry.item?.title ?? entry.rhythm?.title ?? 'Saved moment',
            formatPlanningDateRange(plan.occurrenceDate),
            mode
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
        occurrenceChoice={occurrenceChoice}
        onPlan={openPlanForEntry}
        onChooseOccurrence={handleChooseOccurrence}
        onCancelOccurrenceChoice={() => setOccurrenceChoice(null)}
        personSparks={personSparks}
        onOpenSavedPlan={(plan, mode) => openSavedPlan(
          plan,
          entry.item?.title ?? 'Saved moment',
          formatPlanningDateRange(plan.occurrenceDate),
          mode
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
        {thisWeekEntries.length > 0 && (
          <section className="weekly-review__section ahead-view__section" aria-labelledby="ahead-this-week-heading">
            <h2 id="ahead-this-week-heading">This week</h2>
            <ul className="ahead-view__items">
              {thisWeekEntries.map(renderEntry)}
            </ul>
          </section>
        )}
        {(comingUpEntries.length > 0 || laterEntries.length > 0) && (
          <section className="weekly-review__section ahead-view__section" aria-labelledby="ahead-coming-up-heading">
            <h2 id="ahead-coming-up-heading">Coming up</h2>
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
          </section>
        )}
        {snoozedEntries.length > 0 && (
          <details className="weekly-review__section ahead-view__section ahead-view__snoozed">
            <summary>Snoozed · {snoozedEntries.length}</summary>
            <ul className="ahead-view__items">
              {snoozedEntries.map(entry => (
                <RhythmAheadCard
                  key={entry.key}
                  entry={entry}
                  selection={selection}
                  evaluationInstant={evaluationInstant}
                  localTimeZone={localTimeZone}
                  statusHandlers={statusHandlers}
                  occurrenceChoice={occurrenceChoice}
                  onOpenDetails={onOpenDetails}
                  onPersonSelect={onPersonSelect}
                  onPlan={openPlanForEntry}
                  onChooseOccurrence={handleChooseOccurrence}
                  onCancelOccurrenceChoice={() => setOccurrenceChoice(null)}
                  personSparks={personSparks}
                  onOpenSavedPlan={(plan, mode) => openSavedPlan(
                    plan,
                    entry.rhythm?.title ?? 'Saved moment',
                    formatPlanningDateRange(plan.occurrenceDate),
                    mode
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
        {thisWeekEntries.length === 0
          && comingUpEntries.length === 0
          && laterEntries.length === 0
          && snoozedEntries.length === 0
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
          {...(currentPlanEntry ? { existing: currentPlanEntry } : {})}
          {...(existingRequestSetting ? { existingLeadTime: existingRequestSetting.leadTime } : {})}
          mode={planRequest.mode}
          completedStep={Boolean(currentPlanEntry?.linkedSparkId
            && personSparks.find(item => item.id === currentPlanEntry.linkedSparkId)?.completed)}
          onCancel={() => setPlanRequest(null)}
          onSave={onSavePlan}
          {...(onDeletePlanningStep ? { onDeleteStep: onDeletePlanningStep } : {})}
        />
      )}
    </main>
  );
}
