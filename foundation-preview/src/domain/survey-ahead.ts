import type { CalendarEvent } from './calendar-events.ts';
import { calendarLocalDateKey } from './calendar-event-presentation.ts';
import type { PersonPrayerRequest } from './person-prayers.ts';
import type { PersonPreview, PersonPickerGroup, RhythmPreview } from './preview-data.ts';
import { addCalendarDays, isPeriodBasedRhythmSchedule, isScheduledDate, localDateInTimeZone, rhythmOccurrencePeriod } from './rhythm-occurrences.ts';
import { aheadPeriodLabel, planningStartDate } from './ahead.ts';
import { rhythmSeasonForDate } from './rhythm-seasons.ts';
import { rhythmScheduleForDate } from './rhythm-schedule.ts';
import type { RhythmSchedule } from './rhythm-schedule.ts';
import { isRhythmPriorityActiveOnDate } from './rhythm-priority.ts';
import { selectUpcomingPersonOccasions } from './person-occasions.ts';
import type { PersonDetails } from './person-details.ts';

export type SurveyAheadGroupId = 'this-week' | 'plan' | 'later';
export type SurveyAheadItemKind = 'rhythm' | 'prayer' | 'information' | 'occasion';

export type SurveyAheadItem = {
  id: string;
  kind: SurveyAheadItemKind;
  group: SurveyAheadGroupId;
  title: string;
  date: string;
  endDate?: string;
  periodLabel: string;
  occasionKind?: 'birthday' | 'anniversary';
  rhythm?: RhythmPreview;
  prayerRequest?: PersonPrayerRequest;
  person?: PersonPreview;
  people?: readonly PersonPreview[];
  schedule?: RhythmSchedule;
  prepareOnDate?: string | null;
  readyToPrepare?: boolean;
};

export type SurveyAheadSelection = {
  currentDate: string;
  priorities: readonly SurveyAheadItem[];
  thisWeek: readonly SurveyAheadItem[];
  timeToPlan: readonly SurveyAheadItem[];
  laterThisYear: readonly SurveyAheadItem[];
  yearEndDate: string;
};

function mondayStart(value: string): string {
  const day = new Date(`${value}T00:00:00.000Z`).getUTCDay();
  return addCalendarDays(value, -((day + 6) % 7));
}

function scheduleForPrayerDate(
  request: PersonPrayerRequest,
  date: string,
  timeZone: string
): RhythmSchedule | undefined {
  if (request.scoring) {
    const season = rhythmSeasonForDate(request.scoring.scheduleHistory, date);
    return season?.kind === 'scheduled' ? season.schedule : undefined;
  }
  if (!request.schedule) return undefined;
  const createdDate = Number.isFinite(Date.parse(request.createdAt))
    ? localDateInTimeZone(new Date(request.createdAt), timeZone)
    : date;
  return date >= createdDate ? request.schedule : undefined;
}

function prayerLogDate(
  log: PersonPrayerRequest['prayerLogs'][number],
  timeZone: string
): string | null {
  if (log.prayedOn) return log.prayedOn;
  if (!log.prayedAt || !Number.isFinite(Date.parse(log.prayedAt))) return null;
  return localDateInTimeZone(new Date(log.prayedAt), timeZone);
}

function rhythmOccurrenceAlreadyCompleted(
  rhythm: RhythmPreview,
  schedule: RhythmSchedule,
  date: string
): boolean {
  const period = rhythmOccurrencePeriod(schedule, date);
  const season = rhythm.scoring
    ? rhythmSeasonForDate(rhythm.scoring.scheduleHistory, date)
    : undefined;
  const trackingStart = rhythm.scoring?.trackingStartDate ?? rhythm.createdLocalDate;
  const firstDate = trackingStart && trackingStart > period.startDate
    ? trackingStart
    : period.startDate;
  return (rhythm.completionHistory ?? []).some(record => {
    if (record.effectiveDate < firstDate || record.effectiveDate > period.endDate) return false;
    if (isPeriodBasedRhythmSchedule(schedule)) {
      const recordSeason = rhythm.scoring
        ? rhythmSeasonForDate(rhythm.scoring.scheduleHistory, record.effectiveDate)
        : undefined;
      return (recordSeason?.id ?? null) === (season?.id ?? null);
    }
    return record.effectiveDate === date;
  });
}

function prayerOccurrenceAlreadyCompleted(
  request: PersonPrayerRequest,
  schedule: RhythmSchedule,
  date: string,
  timeZone: string
): boolean {
  const period = rhythmOccurrencePeriod(schedule, date);
  return request.prayerLogs.some(log => {
    const logDate = prayerLogDate(log, timeZone);
    return logDate !== null && logDate >= period.startDate && logDate <= period.endDate;
  });
}

function frequencyLabel(schedule: RhythmSchedule, date: string, today: string): string {
  if (schedule.frequency === 'monthly' || schedule.frequency === 'quarterly'
    || schedule.frequency === 'yearly'
    || schedule.frequency === 'custom' && (schedule.unit === 'months' || schedule.unit === 'years')) {
    return aheadPeriodLabel(schedule, date, today);
  }
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC'
  }).format(new Date(`${date}T12:00:00Z`));
}

function itemSort(left: SurveyAheadItem, right: SurveyAheadItem): number {
  return left.date.localeCompare(right.date)
    || left.title.localeCompare(right.title)
    || left.id.localeCompare(right.id);
}

function isPlanningFrequency(schedule: RhythmSchedule): boolean {
  return schedule.frequency === 'monthly'
    || schedule.frequency === 'quarterly'
    || schedule.frequency === 'yearly'
    || schedule.frequency === 'custom' && (schedule.unit === 'months' || schedule.unit === 'years');
}

function dateToYearEnd(value: string): string {
  return `${value.slice(0, 4)}-12-31`;
}

export function selectSurveyAhead(input: {
  rhythms: readonly RhythmPreview[];
  prayerRequests: readonly PersonPrayerRequest[];
  people: readonly PersonPreview[];
  personDetails?: readonly PersonDetails[];
  peopleGroups?: readonly PersonPickerGroup[];
  calendarEvents: readonly CalendarEvent[];
  currentDate: string;
  localTimeZone: string;
}): SurveyAheadSelection {
  const currentWeekEnd = addCalendarDays(mondayStart(input.currentDate), 6);
  const sixWeekEnd = addCalendarDays(input.currentDate, 42);
  const yearEndDate = dateToYearEnd(input.currentDate);
  const groups: Record<SurveyAheadGroupId, SurveyAheadItem[]> = {
    'this-week': [],
    plan: [],
    later: []
  };
  const laterByRhythmId = new Map<string, SurveyAheadItem>();
  const peopleById = new Map(input.people.map(person => [person.id, person]));

  for (const rhythm of input.rhythms) {
    const start = rhythm.scoring?.trackingStartDate ?? rhythm.createdLocalDate ?? input.currentDate;
    const generationEnd = sixWeekEnd > yearEndDate ? sixWeekEnd : yearEndDate;
    for (let date = input.currentDate; date <= generationEnd; date = addCalendarDays(date, 1)) {
      if (date < start) continue;
      const schedule = rhythmScheduleForDate(rhythm, date);
      if (!schedule || !isScheduledDate(schedule, date)
        || rhythmOccurrenceAlreadyCompleted(rhythm, schedule, date)) continue;
      const planningDate = planningStartDate(date, rhythm.planningLeadTime);
      const hasPreparationWindow = rhythm.planningLeadTime !== undefined
        && rhythm.planningLeadTime !== null;
      const readyToPrepare = hasPreparationWindow
        && planningDate !== null
        && planningDate <= input.currentDate;
      const itemId = `rhythm:${rhythm.id}:${date}`;
      const common = {
        id: itemId,
        kind: 'rhythm' as const,
        title: rhythm.title,
        date,
        periodLabel: frequencyLabel(schedule, date, input.currentDate),
        rhythm,
        schedule,
        people: (rhythm.personIds ?? [])
          .map(personId => peopleById.get(personId))
          .filter((person): person is PersonPreview => Boolean(person)),
        prepareOnDate: planningDate,
        readyToPrepare
      };
      if (date <= currentWeekEnd) {
        groups[readyToPrepare ? 'plan' : 'this-week'].push({
          ...common,
          group: readyToPrepare ? 'plan' : 'this-week'
        });
      } else if (date <= sixWeekEnd
        && (readyToPrepare || isPlanningFrequency(schedule))) {
        groups.plan.push({ ...common, group: 'plan' });
      } else if (date > sixWeekEnd && date <= yearEndDate
        && !laterByRhythmId.has(rhythm.id)) {
        laterByRhythmId.set(rhythm.id, { ...common, group: 'later' });
      }
    }
  }

  for (const request of input.prayerRequests) {
    if (request.status !== 'active') continue;
    const timeZone = request.scoring?.timeZone ?? input.localTimeZone;
    for (let date = input.currentDate; date <= currentWeekEnd; date = addCalendarDays(date, 1)) {
      const schedule = scheduleForPrayerDate(request, date, timeZone);
      if (!schedule || !isScheduledDate(schedule, date)
        || prayerOccurrenceAlreadyCompleted(request, schedule, date, timeZone)) continue;
      const item = {
        id: `prayer:${request.id}:${date}`,
        kind: 'prayer' as const,
        title: request.title,
        date,
        periodLabel: frequencyLabel(schedule, date, input.currentDate),
        schedule,
        prayerRequest: request,
        ...(request.personId && peopleById.has(request.personId)
          ? { person: peopleById.get(request.personId)! }
          : {})
      };
      groups['this-week'].push({ ...item, group: 'this-week' });
    }
  }

  for (const event of input.calendarEvents) {
    const date = calendarLocalDateKey(event.startsAt, input.localTimeZone);
    if (date < input.currentDate || date > currentWeekEnd) continue;
    const endDate = calendarLocalDateKey(
      event.endsAt - (event.allDay ? 1 : 0),
      input.localTimeZone
    );
    const item = {
      id: `calendar:${event.sourceId}:${event.id}:${date}`,
      kind: 'information' as const,
      title: event.title,
      date,
      ...(endDate > date ? { endDate } : {}),
      periodLabel: event.sourceName
    };
    groups['this-week'].push({ ...item, group: 'this-week' });
  }

  const occasions = selectUpcomingPersonOccasions(
    input.people,
    input.personDetails ?? [],
    input.peopleGroups ?? [],
    input.currentDate,
    currentWeekEnd
  );
  for (const occasion of occasions) {
    groups['this-week'].push({
      id: `occasion:${occasion.id}:${occasion.occurrenceDate}`,
      kind: 'occasion',
      title: `${occasion.kind === 'birthday' ? 'Birthday' : 'Anniversary'} · ${occasion.personNames.join(' & ')}`,
      date: occasion.occurrenceDate,
      occasionKind: occasion.kind,
      periodLabel: occasion.kind === 'birthday' ? 'Birthday' : 'Anniversary',
      group: 'this-week'
    });
  }

  groups.later = [...laterByRhythmId.values()];
  for (const items of Object.values(groups)) items.sort(itemSort);
  const priorityItems = new Map<string, SurveyAheadItem>();
  for (const item of [...groups['this-week'], ...groups.plan, ...groups.later]) {
    const rhythm = item.rhythm;
    if (!rhythm || !isRhythmPriorityActiveOnDate(rhythm.priority, item.date)) continue;
    const existing = priorityItems.get(rhythm.id);
    if (!existing || itemSort(item, existing) < 0) priorityItems.set(rhythm.id, item);
  }
  const prioritizedRhythmIds = new Set(priorityItems.keys());
  for (const group of Object.keys(groups) as SurveyAheadGroupId[]) {
    groups[group] = groups[group].filter(item =>
      !item.rhythm
      || !prioritizedRhythmIds.has(item.rhythm.id)
      || !isRhythmPriorityActiveOnDate(item.rhythm.priority, item.date)
    );
  }
  const priorities = [...priorityItems.values()].sort(itemSort);
  return {
    currentDate: input.currentDate,
    priorities,
    thisWeek: groups['this-week'],
    timeToPlan: groups.plan,
    laterThisYear: groups.later,
    yearEndDate
  };
}
