import { useState } from 'react';
import type { SurveyAheadItem, SurveyAheadSelection } from '../domain/survey-ahead.ts';
import {
  formatPlanningDateRange,
  planningPlanForOccurrence,
  planningSettingId,
  planningSourceForAheadItem
} from '../domain/planning.ts';
import type { PlanningLeadTime, PlanningPlan, PlanningSetting } from '../domain/planning.ts';
import type { PersonSpark } from '../domain/person-sparks.ts';
import { PlanningPlanDialog } from './PlanningPlanDialog.tsx';
import type { PlanningDialogMode } from './PlanningPlanDialog.tsx';
import { PlanningOccurrenceChoice } from './PlanningOccurrenceChoice.tsx';
import { PlanningPlanAction } from './PlanningPlanAction.tsx';

export type ReviewPlanningContext = {
  selection: SurveyAheadSelection;
  settings: readonly PlanningSetting[];
  plans: readonly PlanningPlan[];
  personSparks: readonly PersonSpark[];
  onSavePlan: (
    plan: PlanningPlan,
    leadTime: PlanningLeadTime,
    mode: PlanningDialogMode
  ) => string | null;
  onDeletePlanningStep?: (planId: string) => string | null;
};

function selectionItems(selection: SurveyAheadSelection): readonly SurveyAheadItem[] {
  return [
    ...selection.priorities,
    ...selection.thisWeek,
    ...selection.timeToPlan,
    ...selection.laterThisYear
  ];
}

export function ReviewPlanNextTime({
  rhythmId,
  rhythmTitle,
  planning
}: {
  rhythmId: string;
  rhythmTitle: string;
  planning: ReviewPlanningContext;
}) {
  const [requestedItem, setRequestedItem] = useState<SurveyAheadItem | null>(null);
  const [choiceItems, setChoiceItems] = useState<readonly SurveyAheadItem[] | null>(null);
  const candidates = [...new Map(
    selectionItems(planning.selection)
      .filter(item => item.kind === 'rhythm' && item.rhythm?.id === rhythmId)
      .filter(item => planningSourceForAheadItem(item) !== null)
      .map(item => [item.id, item] as const)
  ).values()].sort((left, right) =>
    left.date.localeCompare(right.date) || left.id.localeCompare(right.id)
  );
  const nextDate = candidates[0]?.date;
  const nextOccurrences = nextDate
    ? candidates.filter(item => item.date === nextDate)
    : [];
  const requestedSource = requestedItem ? planningSourceForAheadItem(requestedItem) : null;
  const existingPlan = requestedItem
    ? planningPlanForOccurrence(requestedItem, planning.plans)
    : undefined;
  const existingSetting = requestedSource
    ? planning.settings.find(setting => setting.id === planningSettingId(
        requestedSource.sourceKind,
        requestedSource.sourceId
      ))
    : undefined;
  const linkedSpark = existingPlan?.linkedSparkId
    ? planning.personSparks.find(spark => spark.id === existingPlan.linkedSparkId)
    : undefined;

  function openNextOccurrence() {
    if (nextOccurrences.length > 1) {
      setChoiceItems(nextOccurrences);
      return;
    }
    if (nextOccurrences[0]) setRequestedItem(nextOccurrences[0]);
  }

  function chooseOccurrence(item: SurveyAheadItem) {
    setChoiceItems(null);
    setRequestedItem(item);
  }

  return (
    <div className="weekly-review__plan-next-time">
      {candidates.length === 0 ? (
        <p className="weekly-review__plan-next-time-unavailable" role="status">
          No upcoming eligible occurrence is available in this planning horizon.
        </p>
      ) : (
        <PlanningPlanAction
          title={rhythmTitle}
          existing={nextOccurrences.length === 1
            && Boolean(planningPlanForOccurrence(nextOccurrences[0]!, planning.plans))}
          actionLabel="Plan next time"
          onClick={openNextOccurrence}
        />
      )}
      {choiceItems && (
        <PlanningOccurrenceChoice
          title={rhythmTitle}
          items={choiceItems}
          plans={planning.plans}
          formatDate={item => formatPlanningDateRange(item.date, item.endDate)}
          onChoose={chooseOccurrence}
          onCancel={() => setChoiceItems(null)}
        />
      )}
      {requestedItem && requestedSource && (
        <PlanningPlanDialog
          open
          sourceKind={requestedSource.sourceKind}
          sourceId={requestedSource.sourceId}
          sourceName={requestedItem.title}
          occurrenceDate={requestedItem.date}
          eventDateLabel={formatPlanningDateRange(requestedItem.date, requestedItem.endDate)}
          {...(existingPlan ? { existing: existingPlan } : {})}
          {...(existingSetting ? { existingLeadTime: existingSetting.leadTime } : {})}
          mode={existingPlan ? 'edit' : 'new'}
          completedStep={Boolean(linkedSpark?.completed)}
          onCancel={() => setRequestedItem(null)}
          onSave={planning.onSavePlan}
          {...(planning.onDeletePlanningStep
            ? { onDeleteStep: planning.onDeletePlanningStep }
            : {})}
        />
      )}
    </div>
  );
}
