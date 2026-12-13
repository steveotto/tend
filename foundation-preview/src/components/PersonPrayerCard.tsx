import { useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { selectPersonPrayerHistory } from '../domain/person-prayer-history.ts';
import type {
  PersonPrayerLog,
  PersonPrayerLogUndo,
  PersonPrayerRequest,
  PrayerRequestTransition
} from '../domain/person-prayers.ts';
import type { PersonPrayerHealthSelection } from '../domain/person-prayer-health.ts';
import { formatRhythmActivityDate } from '../domain/preview-data.ts';
import type { PersonPreview } from '../domain/preview-data.ts';
import { AnchoredPopover } from './AnchoredPopover.tsx';
import { PersonBadge } from './PersonBadge.tsx';
import { PersonPrayerHistoryDialog } from './PersonPrayerHistoryDialog.tsx';
import { PersonPrayerCountBadge } from './PersonPrayerCountBadge.tsx';
import { RecordCardFrame } from './RecordCardFrame.tsx';
import { RhythmCalendarIcon, RhythmScheduleSummary } from './RhythmMetadata.tsx';
import { RhythmMetadataIcon } from './RhythmMetadataIcon.tsx';
import { rhythmTimeLabel } from '../domain/rhythm-schedule.ts';
import { useRhythmTimeOptions } from './TimeBlocksContext.tsx';

export function PersonPrayerCard({
  request,
  person,
  owner,
  sharedPeople,
  today,
  timeZone,
  personPrayerHealth,
  statusLabel,
  showOwner = false,
  themeVariant = 'default',
  onPray,
  onTransition,
  onEdit,
  onSaveLog,
  onDeleteLog,
  onUndoDeleteLog,
  undoLog,
  planning
}: {
  request: PersonPrayerRequest;
  person?: PersonPreview;
  owner?: PersonPreview;
  sharedPeople: readonly PersonPreview[];
  today: string;
  timeZone: string;
  personPrayerHealth?: PersonPrayerHealthSelection;
  statusLabel?: string;
  showOwner?: boolean;
  themeVariant?: 'default' | 'survey-ahead';
  onPray: (request: PersonPrayerRequest) => void;
  onTransition: (request: PersonPrayerRequest, transition: PrayerRequestTransition) => void;
  onEdit: (
    request: PersonPrayerRequest,
    opener: HTMLButtonElement,
    onReturn?: () => void
  ) => void;
  onSaveLog?: (
    requestId: string,
    expectedUpdatedAt: string,
    actorId: PersonPreview['id'] | null,
    log: PersonPrayerLog
  ) => string | null;
  onDeleteLog?: (
    requestId: string,
    expectedUpdatedAt: string,
    actorId: PersonPreview['id'] | null,
    logId: string
  ) => PersonPrayerLogUndo | string;
  onUndoDeleteLog?: (undo: PersonPrayerLogUndo, actorId: PersonPreview['id'] | null) => string | null;
  undoLog?: PersonPrayerLogUndo | null;
  planning?: {
    headerAction?: ReactNode;
    footer?: ReactNode;
  };
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const actionsRef = useRef<HTMLButtonElement>(null);
  const historyOpenerRef = useRef<HTMLButtonElement>(null);
  const history = useMemo(
    () => selectPersonPrayerHistory(request, today, timeZone),
    [request, today, timeZone]
  );
  const headingId = `person-prayer-title-${request.id}`;
  const menuId = `person-prayer-actions-${request.id}`;
  const showOwnerAssociation = showOwner || request.personId !== person?.id;
  const timeOptions = useRhythmTimeOptions();
  const lastPrayed = history.lastPrayedDate
    ? formatRhythmActivityDate(history.lastPrayedDate, today)
    : history.totalCount > 0
      ? 'Date not recorded'
      : 'Not yet';

  return (
    <>
      <RecordCardFrame
        className={[
          'rhythm-card--simple person-prayer-card',
          themeVariant === 'survey-ahead' && 'person-prayer-card--survey-ahead prayer-theme'
        ].filter(Boolean).join(' ')}
        headingId={headingId}
      >
        <div className="rhythm-card__simple-content person-prayer-card__content">
          <div className={[
            'person-prayer-card__heading',
            planning && 'person-prayer-card__heading--planning',
            planning?.headerAction && 'person-prayer-card__heading--planning-action'
          ].filter(Boolean).join(' ')}>
            <div className="person-prayer-card__heading-main">
              {themeVariant === 'survey-ahead' && (
                <div className="person-prayer-card__theme-label">
                  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                    <path d="M12 20.25 6.1 14.6a3.7 3.7 0 0 1 5.2-5.3L12 10l.7-.7a3.7 3.7 0 0 1 5.2 5.3L12 20.25Z" />
                    <path d="M2.5 14.5h3l2.2 3h4.4l1.5-1.6a1.8 1.8 0 0 1 2.7 0l2.2-2.2h2" />
                  </svg>
                  <span>PRAYER</span>
                </div>
              )}
              {planning
                ? (
                  <button
                    type="button"
                    className="person-prayer-card__planning-title"
                    aria-label={`Open ${request.title} prayer details`}
                    onClick={() => setHistoryOpen(true)}
                  >
                    <span id={headingId} role="heading" aria-level={3}>{request.title}</span>
                  </button>
                )
                : <h3 id={headingId} className="person-prayer-card__title">{request.title}</h3>}
              {statusLabel && (
                <span className={`person-prayer-card__status person-prayer-card__status--${request.status}`}>
                  {statusLabel}
                </span>
              )}
              {request.details && <p className="person-prayer-card__details">{request.details}</p>}
            </div>
            {planning
              ? planning.headerAction && <span className="person-prayer-card__planning-star">{planning.headerAction}</span>
              : (
                <button
                  ref={historyOpenerRef}
                  type="button"
                  className="person-prayer-card__history"
                  aria-label={`View prayer history for ${request.title}`}
                  title="View prayer history"
                  onClick={() => setHistoryOpen(true)}
                >
                  <span className="rhythm-card__history-content" aria-hidden="true">
                    <RhythmMetadataIcon kind="history" />
                  </span>
                </button>
              )}
          </div>
          {(!planning || showOwnerAssociation || sharedPeople.length > 0) && (
            <div className="person-prayer-card__associations">
              {showOwnerAssociation && (
                <div
                  className="person-prayer-card__association"
                  role="group"
                  aria-label={request.personId === null ? 'Person association' : 'Request owner'}
                >
                  <span>{request.personId === null ? 'Person association' : 'Owned by'}</span>
                  {owner
                    ? <PersonBadge person={owner} presentation="static" displayNameMode="full" />
                    : <span>No person</span>}
                </div>
              )}
              {sharedPeople.length > 0 && (
                <div className="person-prayer-card__association" role="group" aria-label="Shared with">
                  <span>Shared with</span>
                  <span className="person-prayer-card__badges">
                    {sharedPeople.map(sharedPerson => (
                      <PersonBadge
                        key={sharedPerson.id}
                        person={sharedPerson}
                        presentation="static"
                        displayNameMode="full"
                      />
                    ))}
                  </span>
                </div>
              )}
            </div>
          )}
          {!planning && !request.schedule && (
            <button
              type="button"
              className="person-prayer-card__set-frequency"
              onClick={event => onEdit(request, event.currentTarget)}
            >
              Set prayer frequency
            </button>
          )}
          {!planning && (
            <div className="person-prayer-card__actions">
              <PersonPrayerCountBadge count={history.totalCount} />
              <button
                ref={actionsRef}
                id={`${menuId}-trigger`}
                type="button"
                className="person-prayer-card__actions-trigger rhythm-card__tend"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-controls={menuOpen ? menuId : undefined}
                aria-label={`Actions for ${request.title}`}
                onClick={() => setMenuOpen(open => !open)}
              >
                Actions
                <span aria-hidden="true">⌄</span>
              </button>
            </div>
          )}
        </div>
        {planning
          ? planning.footer && <footer className="rhythm-card__meta person-prayer-card__footer rhythm-card__planning-footer">{planning.footer}</footer>
          : (
            <footer className="rhythm-card__meta person-prayer-card__footer">
              <div className="rhythm-metadata-footer">
                {request.schedule && (
                  <RhythmScheduleSummary
                    schedule={request.schedule}
                    timeLabel={request.timeOfDay
                      ? rhythmTimeLabel(request.timeOfDay, timeOptions)
                      : 'Time of day not set'}
                    presentation="card-footer"
                  />
                )}
                <span
                  className="person-prayer-card__last-prayed"
                  aria-label={`Last prayed: ${lastPrayed}`}
                >
                  <RhythmCalendarIcon />
                  <span>{lastPrayed}</span>
                </span>
              </div>
            </footer>
          )}
      </RecordCardFrame>

      {menuOpen && (
        <AnchoredPopover
          anchorRef={actionsRef}
          id={menuId}
          label={`Actions for ${request.title}`}
          role="menu"
          className="person-prayer-menu prayer-theme"
          onClose={() => setMenuOpen(false)}
        >
          {request.status === 'active' ? (
            <>
              <PrayerMenuItem onClick={() => { setMenuOpen(false); onPray(request); }}>Pray</PrayerMenuItem>
              <PrayerMenuItem onClick={() => { setMenuOpen(false); onTransition(request, 'answer'); }}>
                Mark answered
              </PrayerMenuItem>
              <PrayerMenuItem onClick={() => { setMenuOpen(false); onTransition(request, 'archive'); }}>
                Archive
              </PrayerMenuItem>
            </>
          ) : (
            <PrayerMenuItem onClick={() => { setMenuOpen(false); onTransition(request, 'reopen'); }}>
              Reopen
            </PrayerMenuItem>
          )}
        </AnchoredPopover>
      )}

      {historyOpen && (
        <PersonPrayerHistoryDialog
          request={request}
          {...(person ? { person } : {})}
          {...(owner ? { owner } : {})}
          sharedPeople={sharedPeople}
          history={history}
          today={today}
          timeZone={timeZone}
          {...(personPrayerHealth ? { personPrayerHealth } : {})}
          undoLog={undoLog ?? null}
          onEditRequest={() => {
            setHistoryOpen(false);
            if (historyOpenerRef.current) {
              onEdit(request, historyOpenerRef.current, () => setHistoryOpen(true));
            }
          }}
          {...(onSaveLog ? {
            onSaveLog: (log, expectedUpdatedAt) =>
              onSaveLog(request.id, expectedUpdatedAt, person?.id ?? request.personId, log)
          } : {})}
          {...(onDeleteLog ? {
            onDeleteLog: (logId, expectedUpdatedAt) =>
              onDeleteLog(request.id, expectedUpdatedAt, person?.id ?? request.personId, logId)
          } : {})}
          {...(onUndoDeleteLog ? {
            onUndoDeleteLog: undo => onUndoDeleteLog(undo, person?.id ?? request.personId)
          } : {})}
          onClose={() => setHistoryOpen(false)}
        />
      )}
    </>
  );
}

function PrayerMenuItem({ children, onClick }: { children: string; onClick: () => void }) {
  return (
    <button type="button" role="menuitem" className="person-prayer-menu__item" onClick={onClick}>
      {children}
    </button>
  );
}
