import { useId, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { RhythmPreview } from '../domain/preview-data.ts';
import type { ResolvedRhythmPeriod } from '../domain/rhythm-period.ts';
import { isRhythmPriorityActiveOnDate } from '../domain/rhythm-priority.ts';
import { activeRhythmSnooze, rhythmPeriodsOverlap } from '../domain/rhythm-snooze.ts';
import type { RhythmSnoozePeriod } from '../domain/rhythm-snooze.ts';
import { AnchoredPopover } from './AnchoredPopover.tsx';
import { RhythmPeriodPicker } from './RhythmPeriodPicker.tsx';
import { RhythmPriorityStar } from './RhythmPriorityStar.tsx';
import { RhythmSnoozeMoon } from './RhythmSnoozeMoon.tsx';

type Props = {
  rhythm: RhythmPreview;
  currentDate: string;
  evaluationInstant: Date;
  onSetPriority: (rhythmId: string, period: ResolvedRhythmPeriod, replaceSnooze: boolean) => string | null;
  onEndPriority: (rhythmId: string) => string | null;
  onSetSnooze: (
    rhythmId: string,
    period: ResolvedRhythmPeriod,
    replacePriority: boolean,
    existingPeriodId?: string
  ) => string | null;
  onEndSnooze: (rhythmId: string, periodId: string) => string | null;
  onActionMessage?: (message: string) => void;
};

function editableSnooze(rhythm: RhythmPreview, currentDate: string, instant: Date): RhythmSnoozePeriod | undefined {
  const active = activeRhythmSnooze(rhythm.snoozePeriods, instant);
  if (active) return active;
  return [...(rhythm.snoozePeriods ?? [])]
    .filter(period => period.endedAt === undefined
      && (period.endDateExclusive === null || period.endDateExclusive > currentDate))
    .sort((left, right) => left.startDate.localeCompare(right.startDate))[0];
}

export function RhythmStatusActions({
  rhythm,
  currentDate,
  evaluationInstant,
  onSetPriority,
  onEndPriority,
  onSetSnooze,
  onEndSnooze,
  onActionMessage
}: Props) {
  const snoozeAnchor = useRef<HTMLButtonElement>(null);
  const pickerId = useId();
  const [editing, setEditing] = useState(false);
  const [actionError, setActionError] = useState('');
  const currentSnooze = activeRhythmSnooze(rhythm.snoozePeriods, evaluationInstant);
  const priorityActive = isRhythmPriorityActiveOnDate(rhythm.priority, currentDate);
  const snoozeToEdit = editableSnooze(rhythm, currentDate, evaluationInstant);
  const anchorRef = snoozeAnchor;

  function conflictFor(period: ResolvedRhythmPeriod): string | null {
    if (rhythm.priority && rhythmPeriodsOverlap(period, rhythm.priority)) {
      return 'This period overlaps Priority. Confirm to end the Priority period; it will not be restored automatically.';
    }
    return null;
  }

  function save(period: ResolvedRhythmPeriod, replaceConflict: boolean): string | null {
    const error = onSetSnooze(rhythm.id, period, replaceConflict, snoozeToEdit?.id);
    setActionError(error ?? '');
    if (!error) onActionMessage?.(`Snoozed · ${rhythm.title}`);
    return error;
  }

  function togglePriority() {
    const error = priorityActive
      ? onEndPriority(rhythm.id)
      : onSetPriority(rhythm.id, { startDate: currentDate, endDateExclusive: null }, true);
    setActionError(error ?? '');
    if (!error) {
      onActionMessage?.(`${priorityActive ? 'Priority ended' : 'Prioritized'} · ${rhythm.title}`);
    }
  }

  function endSnooze() {
    if (!currentSnooze) return;
    const error = onEndSnooze(rhythm.id, currentSnooze.id);
    setActionError(error ?? '');
    if (!error) onActionMessage?.(`Snooze ended · ${rhythm.title}`);
  }

  return (
    <div className="rhythm-status-actions">
      <button
        type="button"
        className={`rhythm-status-actions__button rhythm-status-actions__button--priority${priorityActive ? ' is-active' : ''}`}
        aria-label={`${priorityActive ? 'Turn off Priority for' : 'Prioritize'} ${rhythm.title}`}
        aria-pressed={priorityActive}
        title={`${priorityActive ? 'Prioritized' : 'Prioritize'} ${rhythm.title}`}
        data-tooltip={priorityActive ? 'Turn off Priority' : 'Prioritize'}
        onClick={togglePriority}
      >
        <RhythmPriorityStar filled={priorityActive} />
        <span>{priorityActive ? 'Prioritized' : 'Prioritize'}</span>
      </button>
      <button
        ref={snoozeAnchor}
        type="button"
        className={`rhythm-status-actions__button rhythm-status-actions__button--snooze${currentSnooze ? ' is-active' : ''}`}
        aria-label={`${currentSnooze ? 'Resume' : snoozeToEdit ? 'Edit Snooze period for' : 'Snooze'} ${rhythm.title}`}
        aria-pressed={Boolean(currentSnooze)}
        title={`${currentSnooze ? 'Resume' : snoozeToEdit ? 'Edit Snooze' : 'Snooze'} ${rhythm.title}`}
        data-tooltip={currentSnooze ? 'Resume' : snoozeToEdit ? 'Edit Snooze' : 'Snooze'}
        {...(!currentSnooze ? {
          'aria-haspopup': 'dialog' as const,
          'aria-expanded': editing,
          'aria-controls': editing ? pickerId : undefined
        } : {})}
        onClick={() => currentSnooze ? endSnooze() : setEditing(true)}
      >
        <RhythmSnoozeMoon filled={Boolean(currentSnooze)} />
        <span>{currentSnooze ? 'Snoozed' : 'Snooze'}</span>
      </button>
      {actionError && <p className="rhythm-status-actions__error" role="alert">{actionError}</p>}
      {editing && (
        <AnchoredPopover
          anchorRef={anchorRef as RefObject<HTMLElement | null>}
          id={pickerId}
          label={`Snooze ${rhythm.title}`}
          role="dialog"
          className="rhythm-period-popover"
          initialFocusSelector="input[type='radio']:checked"
          onClose={() => setEditing(false)}
        >
          <div className="rhythm-period-popover__content">
            <h2>Snooze this Rhythm</h2>
            <p className="rhythm-period-popover__rhythm">{rhythm.title}</p>
            <RhythmPeriodPicker
              status="snooze"
              currentDate={currentDate}
              {...(snoozeToEdit
                ? { initialPeriod: { startDate: snoozeToEdit.startDate, endDateExclusive: snoozeToEdit.endDateExclusive } }
                : {})}
              conflictForPeriod={conflictFor}
              onCancel={() => setEditing(false)}
              onSave={save}
              {...(snoozeToEdit && !currentSnooze ? {
                onEnd: () => {
                  const error = onEndSnooze(rhythm.id, snoozeToEdit.id);
                  setActionError(error ?? '');
                  if (!error) {
                    onActionMessage?.(`Snooze ended · ${rhythm.title}`);
                    setEditing(false);
                  }
                }
              } : {})}
            />
          </div>
        </AnchoredPopover>
      )}
    </div>
  );
}
