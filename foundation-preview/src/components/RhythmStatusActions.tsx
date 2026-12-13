import { useId, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { RhythmPreview } from '../domain/preview-data.ts';
import type { ResolvedRhythmPeriod } from '../domain/rhythm-period.ts';
import { activeRhythmSnooze, rhythmPeriodsOverlap } from '../domain/rhythm-snooze.ts';
import type { RhythmSnoozePeriod } from '../domain/rhythm-snooze.ts';
import type { RhythmPriorityPeriod } from '../domain/rhythm-priority.ts';
import { AnchoredPopover } from './AnchoredPopover.tsx';
import { RhythmPeriodPicker } from './RhythmPeriodPicker.tsx';
import { RhythmPriorityStar } from './RhythmPriorityStar.tsx';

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
};

function resolvedPeriod(period: RhythmPriorityPeriod | RhythmSnoozePeriod): ResolvedRhythmPeriod {
  return { startDate: period.startDate, endDateExclusive: period.endDateExclusive };
}

function editableSnooze(rhythm: RhythmPreview, currentDate: string, instant: Date): RhythmSnoozePeriod | undefined {
  const active = activeRhythmSnooze(rhythm.snoozePeriods, instant);
  if (active) return active;
  return [...(rhythm.snoozePeriods ?? [])]
    .filter(period => period.endedAt === undefined
      && (period.endDateExclusive === null || period.endDateExclusive > currentDate))
    .sort((left, right) => left.startDate.localeCompare(right.startDate))[0];
}

function RhythmSnoozeMoon({ filled = false }: { filled?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      fill={filled ? 'currentColor' : 'none'}
    >
      <path
        d="M17.8 15.7A7.8 7.8 0 0 1 8.3 6.2a7.8 7.8 0 1 0 9.5 9.5Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
        transform="translate(0 -2)"
      />
    </svg>
  );
}

export function RhythmStatusActions({
  rhythm,
  currentDate,
  evaluationInstant,
  onSetPriority,
  onEndPriority,
  onSetSnooze,
  onEndSnooze
}: Props) {
  const priorityAnchor = useRef<HTMLButtonElement>(null);
  const snoozeAnchor = useRef<HTMLButtonElement>(null);
  const pickerId = useId();
  const [editing, setEditing] = useState<'priority' | 'snooze' | null>(null);
  const [actionError, setActionError] = useState('');
  const currentSnooze = activeRhythmSnooze(rhythm.snoozePeriods, evaluationInstant);
  const priority = rhythm.priority;
  const snoozeToEdit = editableSnooze(rhythm, currentDate, evaluationInstant);
  const anchorRef = editing === 'priority' ? priorityAnchor : snoozeAnchor;

  function conflictFor(period: ResolvedRhythmPeriod): string | null {
    if (editing === 'priority') {
      const overlap = rhythm.snoozePeriods?.some(candidate =>
        candidate.endedAt === undefined
        && rhythmPeriodsOverlap(period, candidate)
      );
      return overlap
        ? 'This period overlaps an existing Snooze. Confirm to end the overlapping Snooze period; it will not be restored automatically.'
        : null;
    }
    if (editing === 'snooze' && priority && rhythmPeriodsOverlap(period, priority)) {
      return 'This period overlaps Priority. Confirm to end the Priority period; it will not be restored automatically.';
    }
    return null;
  }

  function save(period: ResolvedRhythmPeriod, replaceConflict: boolean): string | null {
    if (editing === 'priority') return onSetPriority(rhythm.id, period, replaceConflict);
    if (editing === 'snooze') {
      return onSetSnooze(rhythm.id, period, replaceConflict, snoozeToEdit?.id);
    }
    return null;
  }

  function endPriority() {
    const error = onEndPriority(rhythm.id);
    setActionError(error ?? '');
    if (!error) setEditing(null);
  }

  function endSnooze() {
    const period = currentSnooze ?? snoozeToEdit;
    if (period) {
      const error = onEndSnooze(rhythm.id, period.id);
      setActionError(error ?? '');
      if (!error) setEditing(null);
    }
  }

  return (
    <div className="rhythm-status-actions">
      <button
        ref={priorityAnchor}
        type="button"
        className={`rhythm-status-actions__button rhythm-status-actions__button--priority${priority ? ' is-active' : ''}`}
        aria-label={`${priority ? 'Edit priority period for' : 'Set priority for'} ${rhythm.title}`}
        aria-pressed={Boolean(priority)}
        title={`${priority ? 'Edit priority for' : 'Set priority for'} ${rhythm.title}`}
        data-tooltip={`${priority ? 'Edit priority' : 'Set priority'}`}
        aria-haspopup="dialog"
        aria-expanded={editing === 'priority'}
        aria-controls={editing === 'priority' ? pickerId : undefined}
        onClick={() => setEditing('priority')}
      >
        <RhythmPriorityStar filled={Boolean(priority)} />
      </button>
      <button
        ref={snoozeAnchor}
        type="button"
        className={`rhythm-status-actions__button rhythm-status-actions__button--snooze${currentSnooze ? ' is-active' : ''}`}
        aria-label={`${currentSnooze ? 'Edit active Snooze for' : snoozeToEdit ? 'Edit Snooze period for' : 'Snooze'} ${rhythm.title}`}
        aria-pressed={Boolean(currentSnooze)}
        title={`${currentSnooze ? 'Edit active Snooze for' : snoozeToEdit ? 'Edit Snooze for' : 'Snooze'} ${rhythm.title}`}
        data-tooltip={currentSnooze ? 'Edit Snooze' : snoozeToEdit ? 'Edit Snooze' : 'Snooze'}
        aria-haspopup="dialog"
        aria-expanded={editing === 'snooze'}
        aria-controls={editing === 'snooze' ? pickerId : undefined}
        onClick={() => setEditing('snooze')}
      >
        <RhythmSnoozeMoon filled={Boolean(currentSnooze)} />
      </button>
      {actionError && <p className="rhythm-status-actions__error" role="alert">{actionError}</p>}
      {editing && (
        <AnchoredPopover
          anchorRef={anchorRef as RefObject<HTMLElement | null>}
          id={pickerId}
          label={`${editing === 'priority' ? 'Set priority' : 'Snooze'} for ${rhythm.title}`}
          role="dialog"
          className="rhythm-period-popover"
          initialFocusSelector="input[type='radio']:checked"
          onClose={() => setEditing(null)}
        >
          <div className="rhythm-period-popover__content">
            <h2>{editing === 'priority' ? 'Set priority period' : 'Snooze this Rhythm'}</h2>
            <p className="rhythm-period-popover__rhythm">{rhythm.title}</p>
            <RhythmPeriodPicker
              status={editing}
              currentDate={currentDate}
              {...(editing === 'priority' && priority
                ? { initialPeriod: resolvedPeriod(priority) }
                : editing === 'snooze' && snoozeToEdit
                  ? { initialPeriod: resolvedPeriod(snoozeToEdit) }
                  : {})}
              conflictForPeriod={conflictFor}
              onCancel={() => setEditing(null)}
              onSave={save}
              {...(editing === 'priority' && priority
                ? { onEnd: endPriority }
                : editing === 'snooze' && (currentSnooze || snoozeToEdit)
                  ? { onEnd: endSnooze }
                  : {})}
            />
          </div>
        </AnchoredPopover>
      )}
    </div>
  );
}
