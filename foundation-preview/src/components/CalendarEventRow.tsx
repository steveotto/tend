import type { CalendarEvent } from '../domain/calendar-events.ts';
import { formatCalendarEventPresentation } from '../domain/calendar-event-presentation.ts';
import type { PersonOccasion } from '../domain/person-occasions.ts';
import type { PersonId } from '../domain/preview-data.ts';

type CalendarEventRowProps = {
  now: number;
  timeZone: string;
} & (
  | { event: CalendarEvent; occasion?: never; onPersonSelect?: never }
  | {
    event?: never;
    occasion: PersonOccasion;
    onPersonSelect: (personId: PersonId) => void;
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
  if (props.occasion) {
    const { occasion, onPersonSelect } = props;
    const presentation = formatPersonOccasionPresentation(occasion);
    const personNames = occasion.personNames.join(' & ');
    const occasionLabel = occasion.kind === 'birthday' ? 'Birthday' : 'Anniversary';
    const accessibleLabel = `${occasionLabel} for ${personNames}, ${presentation.dateTime}, ${presentation.relativeDate}`;
    return (
      <li>
        <button
          type="button"
          className="calendar-event calendar-event__occasion-button"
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
          </span>
          <span className="calendar-event__relative">{presentation.relativeDate}</span>
        </button>
      </li>
    );
  }

  const { event, now, timeZone } = props;
  if (!event) return null;
  const presentation = formatCalendarEventPresentation(event, now, timeZone);
  return (
    <li className={`calendar-event${presentation.isPast ? ' calendar-event--past' : ''}`}>
      <time className="calendar-event__date-tile" dateTime={new Date(event.startsAt).toISOString()}>
        <span className="calendar-event__month">{presentation.month}</span>
        <span className="calendar-event__day">{presentation.day}</span>
      </time>
      <span className="calendar-event__details">
        <strong>{event.title}</strong>
        <span className="calendar-event__date-time">{presentation.dateTime}</span>
      </span>
      <span className="calendar-event__relative">{presentation.relativeDate}</span>
    </li>
  );
}
