import { useId, useState } from 'react';
import type { RhythmPeriodPreset, RhythmPeriodSelection, ResolvedRhythmPeriod } from '../domain/rhythm-period.ts';
import { addCalendarDays } from '../domain/rhythm-occurrences.ts';
import {
  formatRhythmPeriodDate,
  presetForExistingRhythmPeriod,
  resolveRhythmPeriod
} from '../domain/rhythm-period.ts';

type Props = {
  status: 'priority' | 'snooze';
  currentDate: string;
  initialPeriod?: ResolvedRhythmPeriod;
  conflictForPeriod?: (period: ResolvedRhythmPeriod) => string | null;
  onCancel: () => void;
  onSave: (period: ResolvedRhythmPeriod, replaceConflict: boolean) => string | null;
  onEnd?: () => void;
};

function initialSelection(period: ResolvedRhythmPeriod | undefined, currentDate: string): RhythmPeriodSelection {
  return period
    ? presetForExistingRhythmPeriod(period, currentDate)
    : { preset: 'today', startDate: currentDate, endDateInclusive: currentDate };
}

function summary(status: Props['status'], period: ResolvedRhythmPeriod, currentDate: string): string {
  if (period.startDate > currentDate) {
    const starts = formatRhythmPeriodDate(period.startDate, { weekday: 'long', month: 'short', day: 'numeric' });
    const end = period.endDateExclusive === null
      ? 'until you turn it off'
      : `through ${formatRhythmPeriodDate(addCalendarDays(period.endDateExclusive, -1), { weekday: 'long', month: 'short', day: 'numeric' })}`;
    return `${status === 'priority' ? 'Starts' : 'Snoozes'} ${starts}; ${end}.`;
  }
  if (status === 'priority') {
    return period.endDateExclusive === null
      ? 'Prioritized until you turn it off.'
      : `Prioritized through ${formatRhythmPeriodDate(addCalendarDays(period.endDateExclusive, -1), { weekday: 'long', month: 'short', day: 'numeric' })}.`;
  }
  return period.endDateExclusive === null
    ? 'Snoozed until you turn it off.'
    : `Snoozed through ${formatRhythmPeriodDate(addCalendarDays(period.endDateExclusive, -1), { weekday: 'long', month: 'short', day: 'numeric' })} · resumes ${formatRhythmPeriodDate(period.endDateExclusive, { weekday: 'long', month: 'short', day: 'numeric' })}.`;
}

export function RhythmPeriodPicker({
  status,
  currentDate,
  initialPeriod,
  conflictForPeriod,
  onCancel,
  onSave,
  onEnd
}: Props) {
  const selectionGroupId = useId();
  const [selection, setSelection] = useState(() => initialSelection(initialPeriod, currentDate));
  const [replaceConflict, setReplaceConflict] = useState(false);
  const [saveError, setSaveError] = useState('');
  const period = resolveRhythmPeriod(selection, currentDate);
  const conflictMessage = period ? conflictForPeriod?.(period) ?? null : null;
  const presets: readonly [RhythmPeriodPreset, string][] = [
    ['today', 'Today'],
    ['this-week', 'This week'],
    ['this-month', 'This month'],
    ['indefinite', 'Until I turn it off'],
    ['custom', 'Custom dates…']
  ];

  function choosePreset(preset: RhythmPeriodPreset) {
    setSelection(previous => ({
      ...previous,
      preset,
      ...(preset === 'today' || preset === 'this-week' || preset === 'this-month'
        ? { startDate: currentDate }
        : {})
    }));
    setReplaceConflict(false);
  }

  return (
    <div className="rhythm-period-picker">
      <fieldset className={`rhythm-period-picker__options rhythm-period-picker__options--${status}`}>
        <legend>Period</legend>
        {presets.map(([preset, label]) => {
          const selected = selection.preset === preset;
          return (
            <div className="rhythm-period-picker__choice-wrap" key={preset}>
              <label className={`rhythm-period-picker__choice${selected ? ' is-selected' : ''}`}>
                <input
                  type="radio"
                  name={`rhythm-period-${selectionGroupId}`}
                  value={preset}
                  checked={selected}
                  onChange={() => choosePreset(preset)}
                  aria-describedby={preset === 'custom' && selected
                    ? `rhythm-period-custom-${selectionGroupId}`
                    : undefined}
                />
                <span>{label}</span>
                {selected && (
                  <svg viewBox="0 0 20 20" aria-hidden="true">
                    <path d="m4 10 4 4 8-8" />
                  </svg>
                )}
              </label>
              {preset === 'custom' && selected && (
                <div
                  id={`rhythm-period-custom-${selectionGroupId}`}
                  className="rhythm-period-picker__custom-fields"
                >
                  <label className="rhythm-period-picker__field">
                    Starts
                    <input
                      type="date"
                      value={selection.startDate}
                      min={initialPeriod ? undefined : currentDate}
                      onChange={event => {
                        setReplaceConflict(false);
                        const value = event.currentTarget.value;
                        setSelection(previous => ({ ...previous, startDate: value }));
                      }}
                    />
                  </label>
                  {selection.endDateInclusive !== null && (
                    <label className="rhythm-period-picker__field">
                      Ends (inclusive)
                      <input
                        type="date"
                        value={selection.endDateInclusive}
                        min={selection.startDate}
                        onChange={event => {
                          setReplaceConflict(false);
                          const value = event.currentTarget.value;
                          setSelection(previous => ({
                            ...previous,
                            endDateInclusive: value
                          }));
                        }}
                      />
                    </label>
                  )}
                  <label className="rhythm-period-picker__indefinite">
                    <input
                      type="checkbox"
                      checked={selection.endDateInclusive === null}
                      onChange={event => {
                        setReplaceConflict(false);
                        setSelection(previous => ({
                          ...previous,
                          endDateInclusive: event.currentTarget.checked ? null : previous.startDate
                        }));
                      }}
                    />
                    No automatic end
                  </label>
                </div>
              )}
            </div>
          );
        })}
      </fieldset>
      {period
        ? <p className="rhythm-period-picker__summary" aria-live="polite">{summary(status, period, currentDate)}</p>
        : <p className="rhythm-period-picker__error" role="alert">End date must be on or after the start date.</p>}
      {conflictMessage && (
        <div className="rhythm-period-picker__conflict">
          <p>{conflictMessage}</p>
          <label>
            <input
              type="checkbox"
              checked={replaceConflict}
              onChange={event => setReplaceConflict(event.currentTarget.checked)}
            />
            Replace the overlapping {status === 'priority' ? 'Snooze' : 'Priority'} period
          </label>
        </div>
      )}
      {saveError && <p className="rhythm-period-picker__error" role="alert">{saveError}</p>}
      <div className="rhythm-period-picker__actions">
        <button type="button" className="btn mini ghost" onClick={onCancel}>Cancel</button>
        {onEnd && (
          <button type="button" className="btn mini ghost" onClick={onEnd}>
            {status === 'priority' ? 'End priority' : 'End snooze'}
          </button>
        )}
        <button
          type="button"
          className="btn mini"
          disabled={!period || Boolean(conflictMessage && !replaceConflict)}
          onClick={() => {
            if (!period) return;
            const error = onSave(period, replaceConflict);
            if (error) setSaveError(error);
            else onCancel();
          }}
        >
          {status === 'priority' ? 'Set priority' : 'Snooze'}
        </button>
      </div>
    </div>
  );
}
