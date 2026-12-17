import { useId, useState } from 'react';
import type { PlanningLeadTime, PlanningPlan, PlanningSourceKind } from '../domain/planning.ts';
import { formatPlanningDate, planningPlanKey, planningStartDate } from '../domain/planning.ts';
import { isValidDate } from '../domain/money-goals.ts';
import { confirmPlanningStepDeletion } from './confirmPlanningStepDeletion.ts';
import { MoneyGoalDialog } from './MoneyGoalDialog.tsx';

export type PlanningDialogMode = 'new' | 'edit' | 'next-step';
export type PlanningDateOption = {
  date: string;
  label: string;
  plan?: PlanningPlan;
  completedStep?: boolean;
};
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
  occurrenceOptions,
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
  occurrenceOptions?: readonly PlanningDateOption[];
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
  const hasOccurrenceChoices = occurrenceOptions !== undefined;
  const initialDate = existing?.occurrenceDate
    ?? (occurrenceDate || (occurrenceOptions?.length === 1 ? occurrenceOptions[0]!.date : ''));
  const initialOption = occurrenceOptions?.find(option => option.date === initialDate);
  const initialPlan = hasOccurrenceChoices ? initialOption?.plan : existing;
  const initialMode: PlanningDialogMode = hasOccurrenceChoices
    ? initialPlan ? 'edit' : 'new'
    : mode;
  const [selectedDate, setSelectedDate] = useState(initialDate);
  const [leadTime, setLeadTime] = useState<PlanningLeadTime>(
    existingLeadTime ?? { kind: 'same-day' }
  );
  const [periodOpen, setPeriodOpen] = useState(false);
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [firstStep, setFirstStep] = useState(
    initialMode === 'next-step' ? '' : initialPlan?.firstStep ?? ''
  );
  const [workDate, setWorkDate] = useState(
    initialMode === 'next-step' ? '' : initialPlan?.revisitDate ?? initialDate
  );
  const [customDays, setCustomDays] = useState(
    existingLeadTime?.kind === 'custom-days' ? String(existingLeadTime.days) : '7'
  );
  const [customStart, setCustomStart] = useState(
    existingLeadTime?.kind === 'custom-start'
      ? existingLeadTime.startDate
      : initialDate
  );
  const [saveError, setSaveError] = useState('');
  const selectedOption = occurrenceOptions?.find(option => option.date === selectedDate);
  const activeExisting = hasOccurrenceChoices ? selectedOption?.plan : existing;
  const activeMode: PlanningDialogMode = hasOccurrenceChoices
    ? activeExisting ? 'edit' : 'new'
    : mode;
  const activeOccurrenceDate = hasOccurrenceChoices ? selectedOption?.date ?? '' : occurrenceDate;
  const isLocked = activeMode === 'edit'
    && Boolean(activeExisting && (selectedOption?.completedStep ?? completedStep));
  const eventLabel = selectedOption?.label
    ?? (hasOccurrenceChoices && !selectedDate
      ? 'Choose an upcoming date'
      : eventDateLabel ?? formatPlanningDate(activeOccurrenceDate));
  const periodLabel = leadTime.kind === 'custom-days'
    ? `Custom · ${leadTime.days} days before`
    : leadTime.kind === 'custom-start'
      ? 'Custom · occurrence-specific date'
      : fixedLeadTimes.find(option => option.value === leadTime.kind)?.label ?? 'On the day';
  const resolvedStart = activeOccurrenceDate
    ? planningStartDate(activeOccurrenceDate, leadTime)
    : null;
  const invalidCustomStart = leadTime.kind === 'custom-start' && !isValidDate(customStart);

  function chooseOccurrence(option: PlanningDateOption) {
    setSelectedDate(option.date);
    setFirstStep(option.plan?.firstStep ?? '');
    setWorkDate(option.plan?.revisitDate ?? option.date);
    setSaveError('');
    setDatePickerOpen(false);
  }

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
    if (hasOccurrenceChoices && !selectedOption) {
      setSaveError('Choose an eligible upcoming occurrence before saving.');
      return;
    }
    const resolvedLeadTime: PlanningLeadTime = leadTime.kind === 'custom-days'
      ? {
          kind: 'custom-days',
          days: Math.max(0, Math.min(365, Number(customDays) || 0))
        }
      : leadTime;
    const plan: PlanningPlan = {
      id: activeExisting?.id ?? planningPlanKey(sourceKind, sourceId, activeOccurrenceDate),
      sourceKind,
      sourceId,
      occurrenceDate: activeOccurrenceDate,
      firstStep: firstStep.trim(),
      revisitDate: workDate,
      ...(activeExisting?.linkedSparkId ? { linkedSparkId: activeExisting.linkedSparkId } : {})
    };
    const message = onSave(plan, resolvedLeadTime, activeMode);
    if (message) {
      setSaveError(message);
      return;
    }
    onCancel();
  }

  function deleteStep() {
    if (!activeExisting || activeMode !== 'edit' || !onDeleteStep || !confirmPlanningStepDeletion()) return;
    const message = onDeleteStep(activeExisting.id);
    if (message) {
      setSaveError(message);
      return;
    }
    onCancel();
  }

  if (!open) return null;

  return (
    <MoneyGoalDialog
      title={hasOccurrenceChoices
        ? sourceName
        : mode === 'new' ? 'Make a plan' : mode === 'next-step' ? 'Add next step' : 'Edit plan'}
      {...(hasOccurrenceChoices ? {
        eyebrow: activeMode === 'edit' ? 'EDIT PLAN' : 'PLAN A RHYTHM',
        intro: 'Choose an eligible occurrence and set its first step.'
      } : { intro: 'Give an upcoming moment a first step.' })}
      dialogClassName={`planning-plan-dialog${hasOccurrenceChoices ? ' planning-plan-dialog--ahead' : ''}`}
      phoneFullScreen
      scrollableBody
      trapFocus
      closeOnEscape
      stopEscapePropagation
      dismissOnBackdrop={hasOccurrenceChoices}
      closeLabel={hasOccurrenceChoices ? `Close plan for ${sourceName}` : 'Close plan'}
      onClose={onCancel}
      footer={(
        <footer className="planning-plan-dialog__actions">
          {activeExisting && activeMode === 'edit' && onDeleteStep && (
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
            disabled={firstStep.trim().length === 0
              || !isValidDate(workDate)
              || invalidCustomStart
              || hasOccurrenceChoices && !selectedOption}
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
        {hasOccurrenceChoices && (
          <fieldset className="planning-plan-dialog__date-choices">
            <legend>Which date?</legend>
            {occurrenceOptions.length > 0 ? (
              <>
                <div className="planning-plan-dialog__date-options">
                  {occurrenceOptions.map(option => (
                    <button
                      key={option.date}
                      type="button"
                      className={`planning-plan-dialog__date-option${option.date === selectedDate ? ' is-selected' : ''}`}
                      aria-pressed={option.date === selectedDate}
                      onClick={() => chooseOccurrence(option)}
                    >
                      <span>{option.label}</span>
                      {option.plan && <span className="planning-plan-dialog__planned">Planned</span>}
                    </button>
                  ))}
                </div>
                {occurrenceOptions.length > 1 && (
                  <div className="planning-plan-dialog__pick-date">
                    <button
                      type="button"
                      className="planning-plan-dialog__pick-date-trigger"
                      aria-expanded={datePickerOpen}
                      onClick={() => setDatePickerOpen(open => !open)}
                    >
                      Pick a date…
                    </button>
                    {datePickerOpen && (
                      <label>
                        Pick an eligible date
                        <input
                          type="date"
                          min={occurrenceOptions[0]?.date}
                          max={occurrenceOptions[occurrenceOptions.length - 1]?.date}
                          value={selectedDate}
                          onChange={event => {
                            const value = event.currentTarget.value;
                            const option = occurrenceOptions.find(item => item.date === value);
                            if (option) chooseOccurrence(option);
                            else {
                              setSelectedDate('');
                              setFirstStep('');
                              setWorkDate('');
                              setSaveError('Choose an eligible upcoming occurrence.');
                            }
                          }}
                        />
                      </label>
                    )}
                  </div>
                )}
              </>
            ) : (
              <p className="planning-plan-dialog__no-dates">
                No upcoming eligible date is available right now.
              </p>
            )}
          </fieldset>
        )}
        {!hasOccurrenceChoices && (
          <section className="planning-plan-dialog__source" aria-label="Planning for">
            <span className="planning-plan-dialog__eyebrow">PLANNING FOR</span>
            <h3>{sourceName}</h3>
            <p>{eventLabel}</p>
          </section>
        )}

        {(!hasOccurrenceChoices || selectedOption) && (
          <>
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
              {resolvedStart && (
                <p className="planning-plan-dialog__resolved-date" aria-live="polite">
                  Planning starts {formatPlanningDate(resolvedStart)}
                </p>
              )}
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
                This step is complete and stays in your history. Choose another occurrence to create a new planning Spark.
              </p>
            )}
            <p className="planning-plan-dialog__explanation">
              Save as a linked Spark for {workDate ? formatPlanningDate(workDate) : 'the selected date'}.
              {' '}{sourceName} stays scheduled for {eventLabel}.
            </p>
          </>
        )}
        {saveError && <p className="planning-plan-dialog__error" role="alert">{saveError}</p>}
      </form>
    </MoneyGoalDialog>
  );
}
