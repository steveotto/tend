import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import type { CalendarEvent } from '../domain/calendar-events.ts';
import { formatCalendarEventPresentation } from '../domain/calendar-event-presentation.ts';
import type { PersonOccasion } from '../domain/person-occasions.ts';
import type { PersonId, PersonPreview } from '../domain/preview-data.ts';
import { BirthdayCakeIcon } from './BirthdayCakeIcon.tsx';
import { PersonAvatar } from './PersonBadge.tsx';

type CalendarEventRowProps = {
  now: number;
  timeZone: string;
} & (
  | {
    event: CalendarEvent;
    occasion?: never;
    onPersonSelect?: never;
    eventAction?: ReactNode;
    eventContext?: string;
    eventDetails?: ReactNode;
    expandable?: boolean;
  }
  | {
    event?: never;
    occasion: PersonOccasion;
    person?: PersonPreview | undefined;
    onPersonSelect: (personId: PersonId) => void;
    eventAction?: never;
    eventContext?: never;
    eventDetails?: never;
  }
);

function formatPersonOccasionPresentation(occasion: PersonOccasion) {
  const noonUtc = new Date(`${occasion.occurrenceDate}T12:00:00.000Z`);
  const month = new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    month: 'short'
  }).format(noonUtc);
  const day = Number(occasion.occurrenceDate.slice(-2));
  const date = new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    weekday: 'short',
    month: 'short',
    day: 'numeric'
  }).format(noonUtc);
  const relativeDate = occasion.daysUntil === 0
    ? 'Today'
    : `In ${occasion.daysUntil} ${occasion.daysUntil === 1 ? 'day' : 'days'}`;
  return {
    month: month.toLocaleUpperCase('en-US'),
    day: String(day),
    dateTime: `${date} · All day`,
    relativeDate
  };
}

export function CalendarEventRow(props: CalendarEventRowProps) {
  const [expanded, setExpanded] = useState(false);
  const detailsId = useId();
  if (props.occasion) {
    const { occasion, person, onPersonSelect } = props;
    const presentation = formatPersonOccasionPresentation(occasion);
    const personNames = occasion.personNames.join(' & ');
    const occasionLabel = occasion.kind === 'birthday' ? 'Birthday' : 'Anniversary';
    const accessibleLabel = `${occasionLabel} for ${personNames}, ${presentation.dateTime}, ${presentation.relativeDate}`;
    return (
      <li>
        <button
          type="button"
          className={`calendar-event calendar-event--occasion calendar-event--occasion-${occasion.kind} calendar-event__occasion-button`}
          aria-label={accessibleLabel}
          onClick={() => onPersonSelect(occasion.personIds[0]!)}
        >
          <time className="calendar-event__date-tile" dateTime={occasion.occurrenceDate}>
            <span className="calendar-event__month">{presentation.month}</span>
            <span className="calendar-event__day">{presentation.day}</span>
          </time>
          <span className="calendar-event__details">
            <strong>{occasionLabel} · {personNames}</strong>
            <span className="calendar-event__date-time">{presentation.dateTime}</span>
            <span className="calendar-event__relative">{presentation.relativeDate}</span>
          </span>
          {person && (
            <span className="calendar-event__occasion-avatar">
              <PersonAvatar person={person} />
              <span className="calendar-event__occasion-badge" aria-hidden="true">
                {occasion.kind === 'birthday' ? <BirthdayCakeIcon /> : <LinkedHeartsIcon />}
              </span>
            </span>
          )}
        </button>
      </li>
    );
  }

  const { event, now, timeZone, eventAction, eventContext, eventDetails } = props;
  if (!event) return null;
  const presentation = formatCalendarEventPresentation(event, now, timeZone);
  if (props.expandable) {
    return (
      <li
        className={`calendar-event calendar-event--expandable${presentation.isPast ? ' calendar-event--past' : ''}`}
        data-calendar-event-id={event.id}
      >
        <button
          type="button"
          className="calendar-event__expand-toggle"
          aria-expanded={expanded}
          aria-controls={detailsId}
          aria-label={`${event.title}, ${presentation.dateTime}. ${expanded ? 'Hide' : 'Show'} event details`}
          onClick={() => setExpanded(value => !value)}
        >
          <span className="calendar-event__expand-title">
            <strong>{event.title}</strong>
            <span className={`calendar-event__expand-chevron${expanded ? ' is-expanded' : ''}`} aria-hidden="true">
              <svg viewBox="0 0 16 16" focusable="false">
                <path d="m5 6 3 3 3-3" />
              </svg>
            </span>
          </span>
          <time className="calendar-event__date-tile" dateTime={new Date(event.startsAt).toISOString()}>
            <span className="calendar-event__month">{presentation.month}</span>
            <span className="calendar-event__day">{presentation.day}</span>
          </time>
        </button>
        {expanded && (
          <div className="calendar-event__expanded-details" id={detailsId}>
            <p className="calendar-event__date-time">{presentation.dateTime}</p>
            <p className="calendar-event__calendar-name">Calendar · {event.sourceName}</p>
            {eventContext && eventContext !== event.sourceName && (
              <p className="calendar-event__context">{eventContext}</p>
            )}
            {event.location && <p className="calendar-event__location">Location · {event.location}</p>}
            {event.description && <p className="calendar-event__description">{event.description}</p>}
            {eventDetails && <div className="calendar-event__planning-details">{eventDetails}</div>}
          </div>
        )}
        {eventAction && <div className="calendar-event__expand-footer">{eventAction}</div>}
      </li>
    );
  }
  return (
    <li className={`calendar-event${presentation.isPast ? ' calendar-event--past' : ''}${eventAction ? ' calendar-event--with-action' : ''}${eventDetails ? ' calendar-event--ahead' : ''}`}>
      <time className="calendar-event__date-tile" dateTime={new Date(event.startsAt).toISOString()}>
        <span className="calendar-event__month">{presentation.month}</span>
        <span className="calendar-event__day">{presentation.day}</span>
      </time>
      <span className="calendar-event__details">
        <strong>{event.title}</strong>
        <span className="calendar-event__date-time">{presentation.dateTime}</span>
        {eventContext && <span className="calendar-event__context">{eventContext}</span>}
      </span>
      <span className="calendar-event__relative">{presentation.relativeDate}</span>
      {eventAction && <div className="calendar-event__action">{eventAction}</div>}
      {eventDetails && <div className="calendar-event__planning-details">{eventDetails}</div>}
    </li>
  );
}

function LinkedHeartsIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" focusable="false">
      <path d="M10.9 8.2 9.5 6.8a3.3 3.3 0 0 0-4.7 4.7l5.1 5.1a3 3 0 0 0 4.2 0l.9-.9" />
      <path d="m13.1 15.8 1.4 1.4a3.3 3.3 0 0 0 4.7-4.7l-5.1-5.1a3 3 0 0 0-4.2 0l-.9.9" />
      <path d="m9.2 12.2 2.2 2.2 3.4-3.4" />
    </svg>
  );
}
