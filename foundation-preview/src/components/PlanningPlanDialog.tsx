import { useEffect, useRef, useState } from 'react';
import type { PlanningLeadTime, PlanningPlan, PlanningSourceKind } from '../domain/planning.ts';
import { planningPlanKey } from '../domain/planning.ts';

export function PlanningPlanDialog({
  open,
  sourceKind,
  sourceId,
  sourceName,
  occurrenceDate,
  existing,
  existingLeadTime,
  onCancel,
  onSave
}: {
  open: boolean;
  sourceKind: PlanningSourceKind;
  sourceId: string;
  sourceName: string;
  occurrenceDate: string;
  existing?: PlanningPlan;
  existingLeadTime?: PlanningLeadTime;
  onCancel: () => void;
  onSave: (plan: PlanningPlan, leadTime: PlanningLeadTime) => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [leadTime, setLeadTime] = useState<PlanningLeadTime>(
    existingLeadTime ?? { kind: 'same-day'}
  );
  const [firstStep, setFirstStep] = useState(existing?.firstStep ?? '');
  const [revisitDate, setRevisitDate] = useState(existing?.revisitDate ?? occurrenceDate);
  const [customDays, setCustomDays] = useState('7');
  const [customStart, setCustomStart] = useState(occurrenceDate);

  useEffect(() => {
    if (!open) return;
    dialogRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
  }, [open]);

  if (!open) return null;

  return (
    <div className="planning-plan-dialog-backdrop" role="presentation">
      <div
        ref={dialogRef}
        className="planning-plan-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="planning-plan-title"
      >
        <header>
          <p>Make a plan</p>
          <h2 id="planning-plan-title">{sourceName}</h2>
          <p>Due {occurrenceDate}</p>
        </header>
        <label>
          Start planning
          <select
            value={leadTime.kind}
            onChange={event => setLeadTime(
              event.target.value === 'two-weeks'
                ? { kind: 'two-weeks' }
                : event.target.value === 'one-month'
                  ? { kind: 'one-month' }
                  : event.target.value === 'three-months'
                    ? { kind: 'three-months' }
                    : event.target.value === 'one-week'
                      ? { kind: 'one-week' }
                      : event.target.value === 'custom-days'
                        ? { kind: 'custom-days', days: Number(customDays) || 7 }
                        : event.target.value === 'custom-start'
                          ? { kind: 'custom-start', startDate: customStart }
                          : { kind: 'same-day' }
            )}
          >
            <option value="same-day">On the day</option>
            <option value="one-week">1 week before</option>
            <option value="two-weeks">2 weeks before</option>
            <option value="one-month">1 month before</option>
            <option value="three-months">3 months before</option>
            <option value="custom-days">Custom recurring interval</option>
            <option value="custom-start">Custom planning-start date</option>
          </select>
        </label>
        {leadTime.kind === 'custom-days' && (
          <label>
            Days before this occurrence
            <input type="number" min="0" max="365" value={customDays}
              onChange={event => setCustomDays(event.target.value)} />
          </label>
        )}
        {leadTime.kind === 'custom-start' && (
          <label>
            Planning-start date
            <input type="date" value={customStart}
              onChange={event => setCustomStart(event.target.value)} />
          </label>
        )}
        <label>
          First step
          <textarea value={firstStep} maxLength={500}
            onChange={event => setFirstStep(event.target.value)} />
        </label>
        <label>
          Revisit
          <input type="date" value={revisitDate}
            onChange={event => setRevisitDate(event.target.value)} />
        </label>
        <footer>
          <button type="button" className="planning-plan-dialog__secondary" onClick={onCancel}>Cancel</button>
          <button
            type="button"
            className="planning-plan-dialog__primary"
            disabled={firstStep.trim().length === 0}
            onClick={() => {
              const resolved: PlanningLeadTime = leadTime.kind === 'custom-days'
                ? { kind: 'custom-days', days: Math.max(0, Math.min(365, Number(customDays) || 0)) }
                : leadTime.kind === 'custom-start'
                  ? { kind: 'custom-start', startDate: customStart }
                  : leadTime;
              onSave({
                id: existing?.id ?? planningPlanKey(sourceKind, sourceId, occurrenceDate),
                sourceKind,
                sourceId,
                occurrenceDate,
                firstStep: firstStep.trim(),
                revisitDate
              }, resolved);
            }}
          >
            {existing ? 'Save plan' : 'Make a plan'}
          </button>
        </footer>
      </div>
    </div>
  );
}
