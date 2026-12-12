import { useId, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { RhythmPreview } from '../domain/preview-data.ts';
import {
  defaultCustomPriorityEndDate,
  formatRhythmPriorityDate,
  inclusivePriorityEndDate,
  isRhythmPriorityActiveOnDate,
  requiresCustomPriorityEndDate,
  rhythmPriorityPeriodForOccurrence
} from '../domain/rhythm-priority.ts';
import type { RhythmPriorityPeriod } from '../domain/rhythm-priority.ts';
import type { RhythmSchedule } from '../domain/rhythm-schedule.ts';
import { AnchoredPopover } from './AnchoredPopover.tsx';
import { RhythmPriorityStar } from './RhythmPriorityStar.tsx';

type Props = {
  rhythm: RhythmPreview;
  schedule: RhythmSchedule;
  occurrenceDate: string;
  currentDate: string;
  onPrioritize: (period: RhythmPriorityPeriod) => string | null;
  onRemove: (rhythmId: string) => string | null;
};

function periodForDate(
  schedule: RhythmSchedule,
  occurrenceDate: string,
  currentDate: string,
  customEndDate?: string
): RhythmPriorityPeriod | null {
  return rhythmPriorityPeriodForOccurrence({
    schedule,
    occurrenceDate,
    currentDate,
    ...(customEndDate === undefined ? {} : { customEndDate })
  });
}

export function RhythmPriorityAction({
  rhythm,
  schedule,
  occurrenceDate,
  currentDate,
  onPrioritize,
  onRemove
}: Props) {
  const actionRef = useRef<HTMLButtonElement>(null);
  const confirmationId = useId();
  const [open, setOpen] = useState(false);
  const [customEndDate, setCustomEndDate] = useState(() =>
    defaultCustomPriorityEndDate(occurrenceDate)
  );
  const [error, setError] = useState('');
  const activeForOccurrence = isRhythmPriorityActiveOnDate(rhythm.priority, occurrenceDate);
  const needsCustomEndDate = requiresCustomPriorityEndDate(schedule);
  const proposedPeriod = periodForDate(
    schedule,
    occurrenceDate,
    currentDate,
    needsCustomEndDate ? customEndDate : undefined
  );
  const proposedEndDate = proposedPeriod ? inclusivePriorityEndDate(proposedPeriod) : null;
  const endDate = proposedPeriod
    ? proposedEndDate
    : needsCustomEndDate ? customEndDate : '';

  function chooseAction() {
    setError('');
    if (activeForOccurrence) {
      const removeError = onRemove(rhythm.id);
      if (removeError) setError(removeError);
      else setOpen(false);
      return;
    }
    setCustomEndDate(defaultCustomPriorityEndDate(occurrenceDate));
    setOpen(true);
  }

  function confirm() {
    if (!proposedPeriod) {
      setError(needsCustomEndDate
        ? 'Choose an end date on or after the selected occurrence.'
        : 'The selected occurrence period is unavailable.');
      return;
    }
    const saveError = onPrioritize(proposedPeriod);
    if (saveError) {
      setError(saveError);
      return;
    }
    setError('');
    setOpen(false);
  }

  return (
    <>
      <button
        ref={actionRef}
        type="button"
        className={`ahead-view__priority-action${activeForOccurrence ? ' is-prioritized' : ''}`}
        aria-label={`${activeForOccurrence ? 'Remove prioritization for' : 'Prioritize'} ${rhythm.title}`}
        aria-pressed={activeForOccurrence}
        title={activeForOccurrence ? `Remove prioritization for ${rhythm.title}` : `Prioritize ${rhythm.title}`}
        data-tooltip={activeForOccurrence ? 'Remove priority' : 'Set priority'}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? confirmationId : undefined}
        onClick={chooseAction}
      >
        <RhythmPriorityStar filled={activeForOccurrence} />
      </button>
      {open && (
        <AnchoredPopover
          anchorRef={actionRef as RefObject<HTMLElement | null>}
          id={confirmationId}
          label={`Prioritize ${rhythm.title}`}
          role="dialog"
          className="ahead-priority-popover"
          initialFocusSelector="[data-priority-confirm]"
          onClose={() => {
            setOpen(false);
            setError('');
          }}
        >
          <div className="ahead-priority-popover__content">
            <h2>Prioritize this Rhythm</h2>
            <p className="ahead-priority-popover__rhythm">{rhythm.title}</p>
            {needsCustomEndDate && (
              <label className="ahead-priority-popover__date">
                Highlight through
                <input
                  type="date"
                  value={customEndDate}
                  min={occurrenceDate}
                  onChange={event => {
                    setCustomEndDate(event.currentTarget.value);
                    setError('');
                  }}
                />
              </label>
            )}
            {proposedPeriod && (
              <p className="ahead-priority-popover__period">
                Period: {formatRhythmPriorityDate(proposedPeriod.startDate)} through{' '}
                {proposedEndDate
                  ? formatRhythmPriorityDate(proposedEndDate)
                  : 'until you turn it off'}
              </p>
            )}
            <p className="ahead-priority-popover__copy">
              Highlight its occurrences through {endDate
                ? formatRhythmPriorityDate(endDate, { weekday: 'long' })
                : 'the selected period'}.
            </p>
            {error && <p className="ahead-priority-popover__error" role="alert">{error}</p>}
            <div className="ahead-priority-popover__actions">
              <button type="button" className="btn mini ghost" onClick={() => setOpen(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn mini"
                data-priority-confirm
                disabled={!proposedPeriod}
                onClick={confirm}
              >
                Prioritize
              </button>
            </div>
          </div>
        </AnchoredPopover>
      )}
    </>
  );
}
