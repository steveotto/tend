import { useId, useState } from 'react';
import type { PlanningLeadTime, PlanningPlan, PlanningSourceKind } from '../domain/planning.ts';
import { formatPlanningDate, planningPlanKey, planningStartDate } from '../domain/planning.ts';
import { isValidDate } from '../domain/money-goals.ts';
import { confirmPlanningStepDeletion } from './confirmPlanningStepDeletion.ts';
import { MoneyGoalDialog } from './MoneyGoalDialog.tsx';

export type PlanningDialogMode = 'new' | 'edit' | 'next-step';
type FixedLeadTime = Exclude<PlanningLeadTime, { kind: 'custom-days' | 'custom-start' }>;

const fixedLeadTimes: readonly { value: FixedLeadTime['kind']; label: string }[] = [
  { value: 'same-day', label: 'On the day' },
  { value: 'one-week', label: '1 week before' },
  { value: 'two-weeks', label: '2 weeks before' },
  { value: 'one-month', label: '1 month before' },
  { value: 'three-months', label: '3 months before' }
];

export function PlanningPlanDialog({
  open,
  sourceKind,
  sourceId,
  sourceName,
  occurrenceDate,
  eventDateLabel,
  existing,
  existingLeadTime,
  mode = existing ? 'edit' : 'new',
  completedStep = false,
  onCancel,
  onSave,
  onDeleteStep
}: {
  open: boolean;
  sourceKind: PlanningSourceKind;
  sourceId: string;
  sourceName: string;
  occurrenceDate: string;
  eventDateLabel?: string;
  existing?: PlanningPlan;
  existingLeadTime?: PlanningLeadTime;
  mode?: PlanningDialogMode;
  completedStep?: boolean;
  onCancel: () => void;
  onSave: (
    plan: PlanningPlan,
    leadTime: PlanningLeadTime,
    mode: PlanningDialogMode
  ) => string | null;
  onDeleteStep?: (planId: string) => string | null;
}) {
  const id = useId();
  const formId = `planning-plan-form-${id}`;
  const periodListId = `planning-period-options-${id}`;
  const [leadTime, setLeadTime] = useState<PlanningLeadTime>(
    existingLeadTime ?? { kind: 'same-day' }
  );
  const [periodOpen, setPeriodOpen] = useState(false);
  const [firstStep, setFirstStep] = useState(mode === 'next-step' ? '' : existing?.firstStep ?? '');
  const [workDate, setWorkDate] = useState(
    mode === 'next-step' ? '' : existing?.revisitDate ?? occurrenceDate
  );
  const [customDays, setCustomDays] = useState(
    existingLeadTime?.kind === 'custom-days' ? String(existingLeadTime.days) : '7'
  );
  const [customStart, setCustomStart] = useState(
    existingLeadTime?.kind === 'custom-start'
      ? existingLeadTime.startDate
      : occurrenceDate
  );
  const [saveError, setSaveError] = useState('');
  const isLocked = mode === 'edit' && completedStep;
  const eventLabel = eventDateLabel ?? formatPlanningDate(occurrenceDate);
  const periodLabel = leadTime.kind === 'custom-days'
    ? `Custom · ${leadTime.days} days before`
    : leadTime.kind === 'custom-start'
      ? 'Custom · occurrence-specific date'
      : fixedLeadTimes.find(option => option.value === leadTime.kind)?.label ?? 'On the day';
  const resolvedStart = planningStartDate(occurrenceDate, leadTime);
  const invalidCustomStart = leadTime.kind === 'custom-start' && !isValidDate(customStart);

  function chooseFixed(value: FixedLeadTime['kind']) {
    setLeadTime({ kind: value });
    setSaveError('');
  }

  function chooseCustomMode(value: 'custom-days' | 'custom-start') {
    if (value === 'custom-days') {
      const days = Number(customDays);
      setLeadTime({ kind: 'custom-days', days: Number.isInteger(days) ? Math.max(0, Math.min(365, days)) : 7 });
    } else {
      setLeadTime({ kind: 'custom-start', startDate: customStart });
    }
    setSaveError('');
  }

  function save() {
    const resolvedLeadTime: PlanningLeadTime = leadTime.kind === 'custom-days'
      ? {
          kind: 'custom-days',
          days: Math.max(0, Math.min(365, Number(customDays) || 0))
        }
      : leadTime;
    const plan: PlanningPlan = {
      id: existing?.id ?? planningPlanKey(sourceKind, sourceId, occurrenceDate),
      sourceKind,
      sourceId,
      occurrenceDate,
      firstStep: firstStep.trim(),
      revisitDate: workDate,
      ...(existing?.linkedSparkId ? { linkedSparkId: existing.linkedSparkId } : {})
    };
    const message = onSave(plan, resolvedLeadTime, mode);
    if (message) {
      setSaveError(message);
      return;
    }
    onCancel();
  }

  function deleteStep() {
    if (!existing || mode !== 'edit' || !onDeleteStep || !confirmPlanningStepDeletion()) return;
    const message = onDeleteStep(existing.id);
    if (message) {
      setSaveError(message);
      return;
    }
    onCancel();
  }

  if (!open) return null;

  return (
    <MoneyGoalDialog
      title={mode === 'new' ? 'Make a plan' : mode === 'next-step' ? 'Add next step' : 'Edit plan'}
      intro="Give an upcoming moment a first step."
      dialogClassName="planning-plan-dialog"
      phoneFullScreen
      scrollableBody
      trapFocus
      closeOnEscape
      stopEscapePropagation
      closeLabel="Close plan"
      onClose={onCancel}
      footer={(
        <footer className="planning-plan-dialog__actions">
          {existing && mode === 'edit' && onDeleteStep && (
            <button
              type="button"
              className="planning-plan-dialog__delete"
              onClick={deleteStep}
            >
              Delete step
            </button>
          )}
          <button type="button" className="planning-plan-dialog__secondary" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="submit"
            form={formId}
            className="planning-plan-dialog__primary"
            disabled={firstStep.trim().length === 0 || !isValidDate(workDate) || invalidCustomStart}
          >
            Save plan
          </button>
        </footer>
      )}
    >
      <form
        id={formId}
        className="planning-plan-dialog__form"
        onSubmit={event => {
          event.preventDefault();
          save();
        }}
      >
        <section className="planning-plan-dialog__source" aria-label="Planning for">
          <span className="planning-plan-dialog__eyebrow">PLANNING FOR</span>
          <h3>{sourceName}</h3>
          <p>{eventLabel}</p>
        </section>

        <div className="planning-plan-dialog__field">
          <span className="planning-plan-dialog__field-label">Start planning</span>
          <button
            type="button"
            className="planning-plan-dialog__period-trigger"
            aria-label={`Start planning: ${periodLabel}`}
            aria-expanded={periodOpen}
            aria-controls={periodListId}
            onClick={() => setPeriodOpen(openNow => !openNow)}
          >
            <span>{periodLabel}</span>
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path d="m5 7.5 5 5 5-5" />
            </svg>
          </button>
          <p className="planning-plan-dialog__resolved-date" aria-live="polite">
            Planning starts {formatPlanningDate(resolvedStart)}
          </p>
          {periodOpen && (
            <fieldset id={periodListId} className="planning-plan-dialog__period-options">
              <legend className="visually-hidden">Start planning period</legend>
              {fixedLeadTimes.map(option => (
                <label
                  key={option.value}
                  className={`planning-plan-dialog__period-choice${leadTime.kind === option.value ? ' is-selected' : ''}`}
                >
                  <input
                    type="radio"
                    name={`planning-period-${id}`}
                    value={option.value}
                    checked={leadTime.kind === option.value}
                    onChange={() => chooseFixed(option.value)}
                  />
                  <span>{option.label}</span>
                  {leadTime.kind === option.value && (
                    <svg viewBox="0 0 20 20" aria-hidden="true">
                      <path d="m4 10 4 4 8-8" />
                    </svg>
                  )}
                </label>
              ))}
              <label
                className={`planning-plan-dialog__period-choice${leadTime.kind.startsWith('custom-') ? ' is-selected' : ''}`}
              >
                <input
                  type="radio"
                  name={`planning-period-${id}`}
                  value="custom"
                  checked={leadTime.kind.startsWith('custom-')}
                  onChange={() => {
                    if (!leadTime.kind.startsWith('custom-')) chooseCustomMode('custom-days');
                  }}
                />
                <span>Custom</span>
                {leadTime.kind.startsWith('custom-') && (
                  <svg viewBox="0 0 20 20" aria-hidden="true">
                    <path d="m4 10 4 4 8-8" />
                  </svg>
                )}
              </label>
              {leadTime.kind.startsWith('custom-') && (
                <div className="planning-plan-dialog__custom-options">
                  <label className="planning-plan-dialog__custom-choice">
                    <input
                      type="radio"
                      name={`planning-custom-kind-${id}`}
                      checked={leadTime.kind === 'custom-days'}
                      onChange={() => chooseCustomMode('custom-days')}
                    />
                    <span>Recurring lead interval</span>
                  </label>
                  {leadTime.kind === 'custom-days' && (
                    <label className="planning-plan-dialog__custom-field">
                      Days before each occurrence
                      <input
                        type="number"
                        min="0"
                        max="365"
                        value={customDays}
                        onChange={event => {
                          const value = event.currentTarget.value;
                          setCustomDays(value);
                          const days = Number(value);
                          if (Number.isInteger(days) && days >= 0 && days <= 365) {
                            setLeadTime({ kind: 'custom-days', days });
                          }
                        }}
                      />
                    </label>
                  )}
                  <label className="planning-plan-dialog__custom-choice">
                    <input
                      type="radio"
                      name={`planning-custom-kind-${id}`}
                      checked={leadTime.kind === 'custom-start'}
                      onChange={() => chooseCustomMode('custom-start')}
                    />
                    <span>Occurrence-specific planning-start date</span>
                  </label>
                  {leadTime.kind === 'custom-start' && (
                    <label className="planning-plan-dialog__custom-field">
                      Planning-start date
                      <input
                        type="date"
                        value={customStart}
                        required
                        onChange={event => {
                          const value = event.currentTarget.value;
                          setCustomStart(value);
                          setLeadTime({ kind: 'custom-start', startDate: value });
                        }}
                      />
                    </label>
                  )}
                </div>
              )}
            </fieldset>
          )}
        </div>

        <label className="planning-plan-dialog__field" htmlFor={`planning-step-${id}`}>
          <span className="planning-plan-dialog__field-label">First step</span>
          <input
            id={`planning-step-${id}`}
            type="text"
            value={firstStep}
            maxLength={500}
            required
            disabled={isLocked}
            onChange={event => {
              setFirstStep(event.currentTarget.value);
              setSaveError('');
            }}
          />
        </label>

        <label className="planning-plan-dialog__field" htmlFor={`planning-work-date-${id}`}>
          <span className="planning-plan-dialog__field-label">Work on this step</span>
          <input
            id={`planning-work-date-${id}`}
            type="date"
            value={workDate}
            required
            disabled={isLocked}
            onChange={event => {
              setWorkDate(event.currentTarget.value);
              setSaveError('');
            }}
          />
        </label>

        {isLocked && (
          <p className="planning-plan-dialog__locked-note">
            This step is complete and stays in your history. Use Add next step to create another Spark.
          </p>
        )}
        <p className="planning-plan-dialog__explanation">
          Save as a linked Spark for {workDate ? formatPlanningDate(workDate) : 'the selected date'}.
          {' '}{sourceName} stays scheduled for {eventLabel}.
        </p>
        {saveError && <p className="planning-plan-dialog__error" role="alert">{saveError}</p>}
      </form>
    </MoneyGoalDialog>
  );
}
