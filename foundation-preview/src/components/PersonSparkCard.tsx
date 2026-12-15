import { useId, useRef, useState } from 'react';
import type { FriendshipConnection } from '../domain/friendships.ts';
import type { PersonPreview } from '../domain/preview-data.ts';
import { formatPersonSparkDueDate } from '../domain/home-sparks.ts';
import type { PersonSpark, PersonSparkCompletion } from '../domain/person-sparks.ts';
import { AnchoredPopover } from './AnchoredPopover.tsx';
import { confirmPlanningStepDeletion } from './confirmPlanningStepDeletion.ts';
import { PersonBadge } from './PersonBadge.tsx';
import { RecordCardFrame } from './RecordCardFrame.tsx';

export function PersonSparkCard({
  spark,
  associatedPeople,
  linkedConnection,
  today,
  onComplete,
  onEdit,
  onPersonSelect,
  planningStep
}: {
  spark: PersonSpark;
  associatedPeople: readonly PersonPreview[];
  linkedConnection?: FriendshipConnection;
  today: string;
  onComplete: (spark: PersonSpark, opener: HTMLButtonElement) => void | string | null;
  onEdit: (spark: PersonSpark, opener: HTMLButtonElement) => void;
  onPersonSelect: (personId: string) => void;
  planningStep?: {
    sourceName: string;
    eventDateLabel: string;
    onViewPlan: () => void;
    onDeleteStep?: () => string | null;
    onUndo?: () => string | null;
  };
}) {
  const headingId = useId();
  const planningMenuId = useId();
  const planningMenuButtonRef = useRef<HTMLButtonElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [actionError, setActionError] = useState('');
  const [planningMenuOpen, setPlanningMenuOpen] = useState(false);
  const completion = activeCompletion(spark);
  const completedLabel = completion
    ? formatCompletionLabel(completion, linkedConnection)
    : '';
  const statusLabel = spark.archived
    ? 'Archived'
    : spark.completed
      ? `Completed${completedLabel ? ` · ${completedLabel}` : ''}`
      : '';

  if (planningStep) {
    return (
      <RecordCardFrame
        className={`rhythm-card--simple person-spark-card person-spark-card--planning${spark.completed ? ' person-spark-card--completed' : ''}`}
        headingId={headingId}
      >
        <div className="person-spark-card__planning-header">
          <div className="person-spark-card__planning-label">PLANNING STEP</div>
          <button
            ref={planningMenuButtonRef}
            type="button"
            className="person-spark-card__planning-menu-trigger"
            aria-label={`Planning step actions for ${spark.title}`}
            aria-haspopup="menu"
            aria-expanded={planningMenuOpen}
            aria-controls={planningMenuOpen ? planningMenuId : undefined}
            onClick={() => setPlanningMenuOpen(open => !open)}
          >
            <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <circle cx="4" cy="10" r="1" />
              <circle cx="10" cy="10" r="1" />
              <circle cx="16" cy="10" r="1" />
            </svg>
          </button>
        </div>
        <h3 id={headingId} className="person-spark-card__title">{spark.title}</h3>
        <div className="person-spark-card__planning-source">
          <strong>For: {planningStep.sourceName}</strong>
          <span>{planningStep.eventDateLabel}</span>
        </div>
        <div className="person-spark-card__planning-footer">
          <span className="person-spark-card__due-date">
            {formatPersonSparkDueDate(spark.dueDate, today)}
          </span>
          {!spark.archived && !spark.completed && (
            <button
              type="button"
              className="person-spark-card__do-it"
              onClick={event => {
                const error = onComplete(spark, event.currentTarget);
                if (error) setActionError(error);
              }}
            >
              ✓ Done
            </button>
          )}
          {spark.completed && (
            <span className="person-spark-card__status">
              ✓ Done{completedLabel ? ` · ${completedLabel}` : ''}
            </span>
          )}
          {spark.archived && !spark.completed && (
            <span className="person-spark-card__status">Archived</span>
          )}
          {spark.completed && !spark.archived && planningStep.onUndo && (
            <button
              type="button"
              className="person-spark-card__planning-link person-spark-card__planning-undo"
              aria-label={`Undo completion of ${spark.title}`}
              onClick={() => {
                const error = planningStep.onUndo?.();
                if (error) setActionError(error);
              }}
            >
              Undo
            </button>
          )}
        </div>
        {planningMenuOpen && (
          <AnchoredPopover
            anchorRef={planningMenuButtonRef}
            id={planningMenuId}
            label={`Planning step actions for ${spark.title}`}
            role="menu"
            className="person-spark-card__planning-menu"
            onClose={() => setPlanningMenuOpen(false)}
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setPlanningMenuOpen(false);
                planningStep.onViewPlan();
              }}
            >
              View plan
            </button>
            {!spark.archived && !spark.completed && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setPlanningMenuOpen(false);
                  if (planningMenuButtonRef.current) onEdit(spark, planningMenuButtonRef.current);
                }}
              >
                Do later
              </button>
            )}
            {planningStep.onDeleteStep && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setPlanningMenuOpen(false);
                  if (!confirmPlanningStepDeletion()) return;
                  const error = planningStep.onDeleteStep?.();
                  if (error) setActionError(error);
                }}
              >
                Delete step
              </button>
            )}
          </AnchoredPopover>
        )}
        {actionError && <p className="person-spark-card__planning-error" role="alert">{actionError}</p>}
      </RecordCardFrame>
    );
  }

  return (
    <RecordCardFrame
      className={`rhythm-card--simple person-spark-card${spark.completed ? ' person-spark-card--completed' : ''}${spark.archived ? ' person-spark-card--archived' : ''}${expanded ? ' person-spark-card--expanded' : ' person-spark-card--collapsed'}`}
      headingId={headingId}
    >
      {!expanded ? (
        <button
          type="button"
          className="person-spark-card__disclosure"
          aria-expanded="false"
          aria-label={`Expand Spark ${spark.title}`}
          onClick={() => setExpanded(true)}
        >
          <span id={headingId} className="person-spark-card__compact-title" role="heading" aria-level={3}>
            {spark.title}
          </span>
          <span className="person-spark-card__chevron" aria-hidden="true">
            <svg viewBox="0 0 20 20" fill="none">
              <path d="m7.5 4.5 5 5.5-5 5.5" />
            </svg>
          </span>
        </button>
      ) : (
        <>
          <div className="person-spark-card__title-row">
            <h3 id={headingId} className="person-spark-card__title">{spark.title}</h3>
            <button
              type="button"
              className="person-spark-card__collapse"
              aria-label={`Collapse Spark ${spark.title}`}
              aria-expanded="true"
              onClick={() => setExpanded(false)}
            >
              <span aria-hidden="true">›</span>
            </button>
          </div>
          {spark.description && <p className="person-spark-card__description">{spark.description}</p>}
          <div className="person-spark-card__people-actions">
          <div className={`person-spark-card__association-row${associatedPeople.length === 0 ? ' person-spark-card__association-row--without-people' : ''}`}>
            {associatedPeople.length > 0 && (
              <div className="person-spark-card__people" role="group" aria-label="People associated with this Spark">
                {associatedPeople.map(person => (
                  <PersonBadge
                    key={person.id}
                    person={person}
                    presentation="interactive"
                    displayNameMode="none"
                    onSelect={() => onPersonSelect(person.id)}
                  />
                ))}
              </div>
            )}
          </div>
          <div className="person-spark-card__action-row">
            {!spark.archived && !spark.completed && (
              <button
                type="button"
                className="rhythm-card__tend person-spark-card__do-it"
                onClick={event => onComplete(spark, event.currentTarget)}
              >
                Do it
              </button>
            )}
          </div>
          </div>
          <footer className="person-spark-card__footer">
            <span className="person-spark-card__due-date">
              {formatPersonSparkDueDate(spark.dueDate, today)}
            </span>
            {statusLabel && <span className="person-spark-card__status">{statusLabel}</span>}
            <button
              type="button"
              className="person-spark-card__edit"
              aria-label="Edit Spark"
              onClick={event => onEdit(spark, event.currentTarget)}
            >
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none">
                <path d="m12.9 3.1 4 4M3 17l3.6-.8L16 6.8a1.8 1.8 0 0 0-2.6-2.6L4 13.5 3 17Z" />
              </svg>
            </button>
          </footer>
        </>
      )}
    </RecordCardFrame>
  );
}

function activeCompletion(spark: PersonSpark): PersonSparkCompletion | null {
  for (let index = spark.completionHistory.length - 1; index >= 0; index--) {
    const completion = spark.completionHistory[index];
    if (completion && completion.undone !== true) return completion;
  }
  return null;
}

function formatCompletionLabel(
  completion: PersonSparkCompletion,
  linkedConnection?: FriendshipConnection
): string {
  if (completion.completedAt) {
    return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
      .format(new Date(completion.completedAt));
  }
  if (!completion.date) return 'Completed';
  const date = formatDate(completion.date);
  const time = linkedConnection?.time ?? completion.time;
  return time ? `${date} · ${formatTime(time)}` : date;
}

function formatDate(value: string): string {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year!, month! - 1, day!, 12).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
}

function formatTime(value: string): string {
  const [hour, minute] = value.split(':').map(Number);
  return new Date(2000, 0, 1, hour, minute).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit'
  });
}
