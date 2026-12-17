import type { SurveyAheadItem } from '../domain/survey-ahead.ts';
import { planningPlanForOccurrence } from '../domain/planning.ts';
import type { PlanningPlan } from '../domain/planning.ts';
import { MoneyGoalDialog } from './MoneyGoalDialog.tsx';

export function PlanningOccurrenceChoice({
  title,
  items,
  plans,
  formatDate,
  onChoose,
  onCancel,
  presentation = 'inline',
  prompt = 'Which date would you like to plan?'
}: {
  title: string;
  items: readonly SurveyAheadItem[];
  plans: readonly PlanningPlan[];
  formatDate: (item: SurveyAheadItem) => string;
  onChoose: (item: SurveyAheadItem) => void;
  onCancel: () => void;
  presentation?: 'inline' | 'sheet';
  prompt?: string;
}) {
  if (items.length < 2) return null;

  if (presentation === 'inline') {
    return (
      <div className="ahead-view__occurrence-choice" role="group" aria-label={`Choose an occurrence for ${title}`}>
        <p>{prompt}</p>
        <div>
          {items.map(item => {
            const existing = planningPlanForOccurrence(item, plans);
            return (
              <button type="button" key={item.id} onClick={() => onChoose(item)}>
                {existing ? 'Edit plan' : 'Plan'} · {formatDate(item)}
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

  return (
    <MoneyGoalDialog
      title="Plan for which date?"
      intro={title}
      dialogClassName="ahead-date-choice-dialog"
      portalToBody
      scrollableBody
      trapFocus
      closeOnEscape
      stopEscapePropagation
      dismissOnBackdrop
      closeLabel="Close date choices"
      onClose={onCancel}
      footer={(
        <footer className="ahead-date-choice-dialog__footer">
          <button type="button" className="ahead-date-choice-dialog__cancel" onClick={onCancel}>
            Cancel
          </button>
        </footer>
      )}
    >
      <div className="ahead-date-choice-dialog__list" role="list">
        {items.map(item => {
          const existing = planningPlanForOccurrence(item, plans);
          const dateLabel = formatDate(item);
          return (
            <div className="ahead-date-choice-dialog__list-item" role="listitem" key={item.id}>
              <button
                type="button"
                className="ahead-date-choice-dialog__row"
                aria-label={`${existing ? 'Planned' : 'Plan'} ${dateLabel}`}
                onClick={() => onChoose(item)}
              >
                <span>{dateLabel}</span>
                {existing && <span className="ahead-date-choice-dialog__planned">Planned</span>}
                <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path d="m7.5 4.5 5 5.5-5 5.5" />
                </svg>
              </button>
            </div>
          );
        })}
      </div>
    </MoneyGoalDialog>
  );
}
