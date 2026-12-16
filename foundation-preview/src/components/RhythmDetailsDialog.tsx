import { useEffect, useRef, useState } from 'react';
import type { MouseEvent, ReactNode, RefObject } from 'react';
import {
  areas,
  peopleForRhythm,
  rhythmLastActivityLabel,
  type FoundationPreview,
  type PersonId,
  type PersonPreview,
  type RhythmPreview
} from '../domain/preview-data.ts';
import { localDateInTimeZone } from '../domain/rhythm-occurrences.ts';
import { RhythmArchivedBadge } from './RhythmArchivedBadge.tsx';
import { RhythmPersonalBadge } from './RhythmPersonalBadge.tsx';
import { RhythmMetadata, RhythmUndoButton } from './RhythmMetadata.tsx';
import { RhythmCompletionActions } from './RhythmCompletionActions.tsx';
import { RhythmHistoryView } from './RhythmHistoryView.tsx';
import { RhythmCompletionForm } from './RhythmCompletionForm.tsx';
import type { DatedRhythmCompletion, RhythmCompletionRecord } from '../domain/rhythm-completion.ts';
import type { RhythmSeasonEditDraft } from '../domain/rhythm-season-edit.ts';
import type { RhythmSeasonDeletionUndo } from '../domain/rhythm-season-delete.ts';
import { RhythmMetadataIcon } from './RhythmMetadataIcon.tsx';
import { foundationRhythmIds } from '../domain/foundation-rhythm-associations.ts';
import type { Destination } from './AppNavigation.tsx';
import { RhythmAssociationRows } from './RhythmAssociationRows.tsx';
import { rhythmTimeLabel } from '../domain/rhythm-schedule.ts';
import { useRhythmTimeOptions } from './TimeBlocksContext.tsx';
import { isRhythmPriorityActiveOnDate } from '../domain/rhythm-priority.ts';
import { activeRhythmSnooze } from '../domain/rhythm-snooze.ts';
import type { RhythmScoreResult } from '../domain/rhythm-scoring.ts';
import type { StrengthMode } from '../domain/strength.ts';
import { RhythmActivityMetadata } from './StrengthRhythmMetadata.tsx';
import { useScrollLock } from '../hooks/useScrollLock.ts';
import { RhythmPriorityIndicator } from './RhythmPriorityStar.tsx';
import { RhythmSnoozeIndicator } from './RhythmSnoozeIndicator.tsx';
import { formatScore } from '../domain/score-display.ts';
import { useScoreTone } from './ScoreColorSettings.tsx';
import { rhythmHealthScore } from '../domain/rhythm-scoring.ts';

type InlineCompletionActionsContext = {
  actionLabel: string | undefined;
  actionAccessibleLabel: string | undefined;
  completedLabel: string | undefined;
  tendButtonRef: RefObject<HTMLButtonElement | null>;
};

type RhythmDetailsDialogProps = {
  rhythm: RhythmPreview;
  evaluationInstant?: Date;
  healthWorkoutSetting?: { mode: StrengthMode; workoutName?: string };
  inline?: boolean;
  suppressHeaderTitleStatus?: boolean;
  suppressInlineTitle?: boolean;
  suppressInlineHistoryAction?: boolean;
  presentation?: 'default' | 'full-card';
  initialView?: 'details' | 'history';
  statusLabel?: string;
  completionActionLabel?: string;
  completionActionAccessibleLabel?: string;
  completedActionLabel?: string;
  onTend?: (event: MouseEvent<HTMLButtonElement>) => void;
  renderInlineCompletionActions?: (context: InlineCompletionActionsContext) => ReactNode;
  onHistory?: (event: MouseEvent<HTMLButtonElement>) => void;
  headingId?: string;
  people?: readonly PersonPreview[];
  foundations?: readonly FoundationPreview[];
  relatedRhythms?: readonly RhythmPreview[];
  rhythmScores?: ReadonlyMap<string, RhythmScoreResult>;
  categoryHealthScores?: ReadonlyMap<string, number | null>;
  archivedRhythmIds?: readonly string[];
  onPersonSelect?: (personId: PersonId) => void;
  onOpenFoundation?: (foundationId: string, openerId: string) => void;
  onOpenCategory?: (categoryId: Destination, openerId: string) => void;
  completed?: boolean;
  datedCompletions?: readonly DatedRhythmCompletion[];
  completionHistoryAvailable?: boolean;
  onSaveCompletion?: (
    record: RhythmCompletionRecord,
    connectionParticipantIds?: PersonId[]
  ) => string | null;
  onLogCompletion?: (
    record: RhythmCompletionRecord,
    connectionParticipantIds?: PersonId[]
  ) => string | null;
  onUpdateCompletion?: (record: RhythmCompletionRecord) => string | null;
  onDeleteCompletion?: (completionId: string) => string | null;
  onEditSeason?: (rhythmId: string, draft: RhythmSeasonEditDraft) => string | null;
  onDeleteSeason?: (rhythmId: string, seasonId: string) => string | null;
  seasonDeletionUndo?: RhythmSeasonDeletionUndo | null;
  onUndoSeasonDeletion?: () => string | null;
  seasonRangeUndo?: { rhythmId: string } | null;
  onUndoSeasonRange?: () => string | null;
  onUndo?: () => void;
  undoPlacement?: 'footer' | 'actions';
  onEdit?: (event: MouseEvent<HTMLButtonElement>) => void;
  showInlineEdit?: boolean;
  archived?: boolean;
  embedded?: boolean;
  onClose: () => void;
};

export function RhythmHistoryControl({
  rhythm,
  rhythmScores,
  inline = false,
  onActivate
}: {
  rhythm: RhythmPreview;
  rhythmScores?: ReadonlyMap<string, RhythmScoreResult>;
  inline?: boolean;
  onActivate: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  const scoreTone = useScoreTone();
  const healthScore = rhythmHealthScore(rhythmScores?.get(rhythm.id));

  return (
    <button
      type="button"
      className="today-rhythm-details__history-button"
      data-score-tone={inline ? scoreTone(healthScore) : undefined}
      aria-label={inline
        ? `View scores and history for ${rhythm.title}, Health ${healthScore === null
          ? 'unavailable'
          : `${formatScore(healthScore)} out of 100`}`
        : `View scores and history for ${rhythm.title}`}
      onClick={onActivate}
    >
      <span className="rhythm-card__history-content">
        <RhythmMetadataIcon kind="history" />
        {inline && (
          <span className={`today-rhythm-details__history-score${healthScore !== null && Number.isFinite(healthScore) ? ' score-number-badge' : ''}`}>
            {formatScore(healthScore)}
          </span>
        )}
      </span>
    </button>
  );
}

export function RhythmDetailsDialog({
  rhythm,
  evaluationInstant,
  healthWorkoutSetting,
  people,
  foundations,
  relatedRhythms,
  rhythmScores,
  categoryHealthScores,
  archivedRhythmIds,
  onPersonSelect,
  onOpenFoundation,
  onOpenCategory,
  completed = false,
  datedCompletions = [],
  completionHistoryAvailable = false,
  onSaveCompletion,
  onLogCompletion,
  onUpdateCompletion,
  onDeleteCompletion,
  onEditSeason,
  onDeleteSeason,
  seasonDeletionUndo,
  onUndoSeasonDeletion,
  seasonRangeUndo,
  onUndoSeasonRange,
  onUndo,
  undoPlacement = 'footer',
  onEdit,
  showInlineEdit = false,
  archived = false,
  embedded = false,
  inline = false,
  suppressHeaderTitleStatus = false,
  suppressInlineTitle = false,
  suppressInlineHistoryAction = false,
  presentation = 'default',
  initialView = 'details',
  statusLabel,
  completionActionLabel,
  completionActionAccessibleLabel,
  completedActionLabel,
  onTend,
  renderInlineCompletionActions,
  onHistory,
  headingId,
  onClose
}: RhythmDetailsDialogProps) {
  const timeOptions = useRhythmTimeOptions();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const tendButtonRef = useRef<HTMLButtonElement>(null);
  const wasCompletionRef = useRef(false);
  const wasArchivedRef = useRef(archived);
  const [showHistory, setShowHistory] = useState(initialView === 'history');
  const [showCompletion, setShowCompletion] = useState(false);
  const titleId = headingId ?? (inline ? `today-rhythm-${rhythm.id}-title` : 'rhythm-details-title');
  useScrollLock(!inline && !embedded);
  useEffect(() => {
    if (inline) return;
    if (embedded) {
      titleRef.current?.focus({ preventScroll: true });
      return;
    }
    const dialog = dialogRef.current;
    if (!dialog) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement
      && document.activeElement !== document.body
      ? document.activeElement
      : null;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    titleRef.current?.focus({ preventScroll: true });
    return () => {
      if (dialog.open && typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
      if (!previouslyFocused) return;
      window.requestAnimationFrame(() => {
        const containingDialog = previouslyFocused.closest('dialog');
        if (previouslyFocused.isConnected
          && !previouslyFocused.matches(':disabled')
          && !previouslyFocused.closest('[inert], [hidden]')
          && !(containingDialog instanceof HTMLDialogElement && !containingDialog.open)) {
          previouslyFocused.focus({ preventScroll: true });
        }
      });
    };
  }, [embedded, inline]);

  useEffect(() => {
    if (!showCompletion && wasCompletionRef.current) {
      if (completed) closeButtonRef.current?.focus({ preventScroll: true });
      else tendButtonRef.current?.focus({ preventScroll: true });
    }
    wasCompletionRef.current = showCompletion;
  }, [showCompletion, completed]);

  function closeCompletion() {
    setShowCompletion(false);
  }

  useEffect(() => {
    if (archived && !wasArchivedRef.current) closeButtonRef.current?.focus({ preventScroll: true });
    wasArchivedRef.current = archived;
  }, [archived]);

  function closeFromEvent(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === event.currentTarget) onClose();
  }

  const hasPeople = Boolean(people && peopleForRhythm(rhythm, people).length > 0 && onPersonSelect);
  const hasCategories = Boolean(rhythm.categoryIds?.some(id => areas.some(area => area.id === id)));
  const hasFoundationLinks = Boolean(!inline && foundations && foundationRhythmIds(rhythm).length);
  const scoringTimeZone = rhythm.scoring?.timeZone
    ?? rhythm.createdTimeZone
    ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const statusInstant = evaluationInstant ?? new Date();
  const asOfDate = localDateInTimeZone(statusInstant, scoringTimeZone);
  const prioritized = isRhythmPriorityActiveOnDate(rhythm.priority, asOfDate);
  const snoozePeriod = activeRhythmSnooze(rhythm.snoozePeriods, statusInstant);
  const usesRegularTend = rhythm.healthLogCapability === 'none';
  const configuredActionLabels = rhythm.healthLogCapability === 'workout'
    ? { action: 'Workout', accessible: 'Start workout', completed: 'Logged' }
    : rhythm.healthLogCapability === 'weight'
      ? { action: 'Weigh in', accessible: 'Log weigh-in', completed: 'Weighed in' }
      : rhythm.healthLogCapability === 'flexibility'
        ? { action: 'Stretch', accessible: 'Start stretch routine', completed: 'Stretched' }
        : rhythm.healthLogCapability === 'cardio'
          ? rhythm.healthCardioActivityType === 'walk'
            ? { action: 'Walk', accessible: 'Start walk', completed: 'Walked' }
            : rhythm.healthCardioActivityType === 'run'
              ? { action: 'Run', accessible: 'Start run', completed: 'Ran' }
              : { action: 'Activity', accessible: 'Log activity', completed: 'Recorded' }
          : null;
  const activityActionLabel = usesRegularTend
    ? undefined
    : configuredActionLabels?.action ?? completionActionLabel;
  const activityActionAccessibleLabel = usesRegularTend
    ? undefined
    : configuredActionLabels?.accessible ?? completionActionAccessibleLabel;
  const activityCompletedActionLabel = usesRegularTend
    ? undefined
    : configuredActionLabels?.completed ?? completedActionLabel;
  const activityMetadata = rhythm.healthLogCapability === 'workout' || rhythm.healthLogCapability === 'cardio'
    ? <RhythmActivityMetadata rhythm={rhythm} />
    : null;
  const timeLabel = rhythm.timeOfDay
    ? rhythmTimeLabel(rhythm.timeOfDay, timeOptions)
    : rhythm.timeLabel;

  const completionAction = ((inline && onTend) || (!inline && (onSaveCompletion || onTend))) && !archived
    ? (
      <RhythmCompletionActions
        rhythmId={rhythm.id}
        rhythmTitle={rhythm.title}
        completed={completed}
        actionLabel={activityActionLabel}
        actionAccessibleLabel={activityActionAccessibleLabel}
        completedLabel={activityCompletedActionLabel}
        onTend={inline || onTend ? onTend! : () => setShowCompletion(true)}
        tendButtonRef={tendButtonRef}
      />
    )
    : null;
  const inlineCompletionActions = renderInlineCompletionActions
    ? renderInlineCompletionActions({
        actionLabel: activityActionLabel,
        actionAccessibleLabel: activityActionAccessibleLabel,
        completedLabel: activityCompletedActionLabel,
        tendButtonRef
      })
    : completionAction;
  const hasAssociations = hasPeople || hasCategories || hasFoundationLinks;
  const hasInlineDescription = Boolean(rhythm.description?.trim());
  const historyAction = (
    <RhythmHistoryControl
      rhythm={rhythm}
      {...(rhythmScores ? { rhythmScores } : {})}
      inline={inline}
        onActivate={event => {
          if (inline) onHistory?.(event);
          else setShowHistory(true);
        }}
    />
  );
  const suppressInlineHeading = suppressHeaderTitleStatus || suppressInlineTitle;
  const showEmptyTitlelessHeader = inline
    && suppressInlineHeading
    && suppressInlineHistoryAction
    && !hasInlineDescription
    && !prioritized
    && !snoozePeriod;
  const showInlineTitleRow = !suppressInlineHeading
    || prioritized
    || Boolean(snoozePeriod)
    || !suppressInlineHistoryAction;
  const showHistoryAction = !suppressInlineHistoryAction;
  const showActionUndo = inline && undoPlacement === 'actions' && completed && Boolean(onUndo);
  const detailsActions = inline
    ? inlineCompletionActions && (
      <div className={`today-rhythm-details__actions today-rhythm-details__actions--inline${hasAssociations
        ? ' today-rhythm-details__actions--inline-with-associations'
        : ''}${showActionUndo ? ' today-rhythm-details__actions--with-undo' : ''}`}
      >
        {inlineCompletionActions}
        {undoPlacement === 'actions' && <RhythmUndoButton completed={completed} onUndo={onUndo} rhythmTitle={rhythm.title} tendButtonRef={tendButtonRef} />}
      </div>
    )
    : (
      <div className="today-rhythm-details__actions">
        {completionAction}
        {historyAction}
      </div>
    );
  const editButton = (!embedded || inline) && onEdit && (
    <button
      type="button"
      className="today-rhythm-details__edit-icon"
      aria-label={`Edit ${rhythm.title}`}
      onClick={event => onEdit(event)}
    >
      <span className="today-rhythm-details__edit-visual" aria-hidden="true">
        <RhythmMetadataIcon kind="edit" />
      </span>
    </button>
  );
  const surface = (
    <div className={`today-rhythm-details__surface${showCompletion ? ' today-rhythm-details__surface--completion' : ''}`}>
        {!showHistory && !showEmptyTitlelessHeader && (
        <header className={`today-rhythm-details__header${showCompletion ? ' today-rhythm-details__header--completion' : ''}`}>
          {!showHistory && !showCompletion && (
            <div className="today-rhythm-details__title-group">
              {inline
                ? (
                  <div className="today-rhythm-details__title-copy">
                    {showInlineTitleRow && (
                      <div className={`today-rhythm-details__title-score-row${prioritized ? ' is-prioritized' : ''}`}>
                        {!suppressInlineHeading && <h3 ref={titleRef} id={titleId}>{rhythm.title}</h3>}
                        {!suppressHeaderTitleStatus && prioritized && <RhythmPriorityIndicator />}
                        {!suppressHeaderTitleStatus && snoozePeriod && <RhythmSnoozeIndicator period={snoozePeriod} />}
                        {showHistoryAction && historyAction}
                      </div>
                    )}
                    {hasInlineDescription && (
                      <p className="today-rhythm-details__description">{rhythm.description}</p>
                    )}
                  </div>
                )
                : (
                  <h2 ref={titleRef} id={titleId} tabIndex={embedded ? -1 : undefined}>
                    {rhythm.title}
                    {prioritized && <RhythmPriorityIndicator />}
                    {snoozePeriod && <RhythmSnoozeIndicator period={snoozePeriod} />}
                  </h2>
                )}
              {(!inline || showInlineEdit) && editButton}
              {archived && <RhythmArchivedBadge />}
              {rhythm.personal && <RhythmPersonalBadge />}
            </div>
          )}
          {!embedded && !inline && (
            <button
              ref={closeButtonRef}
              type="button"
              className={`today-rhythm-details__close${showCompletion ? ' today-rhythm-details__close--completion' : ''}`}
              aria-label={showCompletion ? 'Close completion' : 'Close details'}
              onClick={showCompletion ? closeCompletion : onClose}
            >
              ×
            </button>
          )}
        </header>
        )}

        <div className={`today-rhythm-details__body${showHistory ? ' today-rhythm-details__body--history' : ''}`}>
          {archived && !embedded && !inline && !showHistory && (
            <p className="today-rhythm-details__archived-note" role="status">
              Archived · not in active lists. This Rhythm’s identity, associations, and completion history are retained.
            </p>
          )}

          {showCompletion && onSaveCompletion
            ? (
              <RhythmCompletionForm
                rhythm={rhythm}
                embedded
                dialogLayout
                headingId="rhythm-details-title"
                people={people ?? []}
                onSave={(record, participantIds) => {
                  return onSaveCompletion(record, participantIds);
                }}
                onCancel={closeCompletion}
                onSaved={onClose}
              />
            )
            : showHistory
            ? (
              <RhythmHistoryView
                rhythm={rhythm}
                {...(healthWorkoutSetting ? { healthWorkoutSetting } : {})}
                datedCompletions={datedCompletions}
                completionHistoryAvailable={completionHistoryAvailable}
                {...(onUpdateCompletion ? { onUpdateCompletion } : {})}
                {...(onDeleteCompletion ? { onDeleteCompletion } : {})}
                {...(onEditSeason ? { onEditSeason } : {})}
                {...(onDeleteSeason ? { onDeleteSeason } : {})}
                {...(seasonDeletionUndo !== undefined ? { seasonDeletionUndo } : {})}
                {...(onUndoSeasonDeletion ? { onUndoSeasonDeletion } : {})}
                {...(seasonRangeUndo !== undefined ? { seasonRangeUndo } : {})}
                {...(onUndoSeasonRange ? { onUndoSeasonRange } : {})}
                {...(onLogCompletion ? { onSaveCompletion: onLogCompletion } : {})}
                {...(onEdit ? { onChooseSchedule: onEdit } : {})}
                {...(onEdit ? { onEditRhythm: onEdit } : {})}
                {...(people ? { people } : {})}
                {...(onPersonSelect ? { onPersonSelect } : {})}
                {...(onOpenCategory ? { onOpenCategory } : {})}
                {...(foundations ? { foundations } : {})}
                {...(relatedRhythms ? { relatedRhythms } : {})}
                {...(rhythmScores ? { rhythmScores } : {})}
                {...(categoryHealthScores ? { categoryHealthScores } : {})}
                {...(archivedRhythmIds ? { archivedRhythmIds } : {})}
                {...(onOpenFoundation ? { onOpenFoundation } : {})}
                onClose={onClose}
                closeButtonRef={closeButtonRef}
                archived={archived}
                {...(evaluationInstant ? { evaluationInstant } : {})}
              />
            )
            : (
              <>
                <div
                  className={`today-rhythm-details__content${inline ? ' today-rhythm-details__content--inline' : ''}`}
                >
                  {inline ? (
                    <>
                      {activityMetadata}
                      {hasAssociations && (
                        <div
                          className="today-rhythm-details__association-row"
                          role="group"
                          aria-label={`Associations for ${rhythm.title}`}
                        >
                          <RhythmAssociationRows
                            rhythm={rhythm}
                            {...(hasPeople && people ? { people } : {})}
                            {...(foundations ? { foundations } : {})}
                            {...(onPersonSelect ? { onPersonSelect } : {})}
                            {...(onOpenCategory ? { onOpenCategory } : {})}
                            {...(onOpenFoundation ? { onOpenFoundation } : {})}
                            showFoundationLinks={!inline}
                          />
                        </div>
                      )}
                      {!showCompletion && detailsActions}
                    </>
                  ) : (
                    <>
                      <div className="today-rhythm-details__summary">
                        {activityMetadata}
                        {rhythm.description?.trim() && (
                          <p className="tend-type-description today-rhythm-details__description">{rhythm.description}</p>
                        )}
                        <RhythmAssociationRows
                          rhythm={rhythm}
                          {...(people ? { people } : {})}
                          {...(foundations ? { foundations } : {})}
                          {...(onPersonSelect ? { onPersonSelect } : {})}
                          {...(onOpenCategory ? { onOpenCategory } : {})}
                          {...(onOpenFoundation ? { onOpenFoundation } : {})}
                          showFoundationLinks={!inline}
                        />
                      </div>
                      {detailsActions}
                    </>
                  )}
                </div>
                {presentation !== 'full-card' && (
                  <footer className="today-rhythm-details__footer">
                    <RhythmMetadata
                      variant="footer"
                      cadence={rhythm.cadence}
                      schedule={rhythm.schedule}
                      timeLabel={timeLabel}
                      lastTended={statusLabel ?? rhythmLastActivityLabel(rhythm, asOfDate)}
                      rhythmTitle={rhythm.title}
                      completed={completed}
                      onUndo={inline && undoPlacement === 'actions' ? undefined : onUndo}
                      tendButtonRef={tendButtonRef}
                    />
                  </footer>
                )}
              </>
            )}
        </div>
    </div>
  );

  if (embedded) {
    return (
      <section
        className="today-rhythm-details-dialog today-rhythm-details-dialog--embedded"
        aria-labelledby="rhythm-details-title"
        role="region"
      >
        {surface}
      </section>
    );
  }

  if (inline) {
    return (
      <article
        className={`today-rhythm-details-dialog today-rhythm-details-dialog--inline${presentation === 'full-card'
          ? ' today-rhythm-details-dialog--full-card'
          : ''}${prioritized
          ? ' today-rhythm-details-dialog--prioritized'
          : ''}${snoozePeriod ? ' today-rhythm-details-dialog--snoozed' : ''}`}
        {...(suppressInlineHeading && suppressInlineHistoryAction
          ? { 'data-titleless-inline-header': true }
          : {})}
        {...(prioritized || snoozePeriod ? { 'data-has-inline-status': true } : {})}
        {...(suppressInlineHeading
          ? { 'aria-label': rhythm.title }
          : { 'aria-labelledby': titleId })}
      >
        {surface}
      </article>
    );
  }

  return (
    <dialog
      ref={dialogRef}
      className={`today-rhythm-details-dialog dialog--phone-fullscreen${showHistory ? ' today-rhythm-details-dialog--history' : ''}`}
      aria-labelledby="rhythm-details-title"
      tabIndex={-1}
      onClick={closeFromEvent}
      onCancel={event => {
        event.preventDefault();
        if (showCompletion) closeCompletion();
        else onClose();
      }}
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.preventDefault();
          if (showCompletion) closeCompletion();
          else onClose();
        }
      }}
    >
      {surface}
    </dialog>
  );
}
