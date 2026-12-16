import { createRoot } from 'react-dom/client';
import { AheadView } from '../src/components/AheadView.tsx';
import type { CalendarEvent } from '../src/domain/calendar-events.ts';
import type { RhythmPreview, PersonPreview } from '../src/domain/preview-data.ts';
import type { SurveyAheadItem, SurveyAheadSelection } from '../src/domain/survey-ahead.ts';
import type { PlanningPlan, PlanningSetting } from '../src/domain/planning.ts';
import { planningSettingId } from '../src/domain/planning.ts';
import type { PersonSpark } from '../src/domain/person-sparks.ts';
import '../src/styles.css';

const query = new URLSearchParams(location.search);
const size = query.get('size') ?? 'medium';
const palette = query.get('palette') ?? 'soft';
document.documentElement.dataset.mobileTextSize = size === 'small' ? 'normal' : size === 'medium' ? 'large' : 'larger';
document.documentElement.dataset.mobileTextSizeLevel = size === 'large' ? 'larger' : size;
document.documentElement.dataset.scorePalette = palette;

const amy: PersonPreview = { id: 'preview-amy', displayName: 'Amy' };
const hannah: PersonPreview = { id: 'preview-hannah', displayName: 'Hannah' };
const leah: PersonPreview = { id: 'preview-leah', displayName: 'Leah' };

function rhythm(
  id: string,
  title: string,
  schedule: NonNullable<RhythmPreview['schedule']>,
  person: PersonPreview,
  overrides: Partial<RhythmPreview> = {}
): RhythmPreview {
  return {
    id,
    title,
    automation: 'manual',
    status: 'Due today',
    cadence: schedule.frequency === 'daily' ? 'Daily' : 'Weekly',
    timeLabel: 'Morning',
    timeOfDay: 'morning',
    schedule,
    completionHistory: [],
    personIds: [person.id],
    ...overrides
  };
}

function rhythmItem(source: RhythmPreview, date: string, readyToPrepare = false): SurveyAheadItem {
  return {
    id: `rhythm:${source.id}:${date}`,
    kind: 'rhythm',
    group: date <= '2026-12-13' ? 'this-week' : 'plan',
    title: source.title,
    date,
    periodLabel: source.cadence ?? 'Rhythm',
    rhythm: source,
    ...(source.schedule ? { schedule: source.schedule } : {}),
    people: (source.personIds ?? []).flatMap(id => {
      const person = [amy, hannah, leah].find(candidate => candidate.id === id);
      return person ? [person] : [];
    }),
    readyToPrepare,
    prepareOnDate: readyToPrepare ? '2026-12-12' : null
  };
}

const dateNight = rhythm(
  'date-night',
  'Date Night',
  { frequency: 'weekly', weekdays: [5] },
  amy,
  { priority: { startDate: '2026-12-13', endDateExclusive: '2026-12-20' } }
);
const reading = rhythm('reading', 'Bible Reading', { frequency: 'daily' }, amy);
const outing = rhythm('outing', 'Hannah Special Outing', {
  frequency: 'yearly',
  month: 12,
  pattern: { kind: 'dayOfMonth', day: 19 }
}, hannah);
const snoozedRhythm = rhythm(
  'bedtime',
  'Bedtime Prayer + Chat',
  { frequency: 'daily' },
  leah,
  {
    snoozePeriods: [{
      id: 'snooze-bedtime',
      startDate: '2026-12-13',
      endDateExclusive: '2026-12-14',
      timeZone: 'UTC',
      startsAt: '2026-12-13T00:00:00.000Z',
      scorePauseStartDate: '2026-12-13'
    }]
  }
);
const getaway = rhythm(
  'getaway',
  'A long getaway with Amy and a title that should wrap at the card width',
  { frequency: 'yearly', month: 3, pattern: { kind: 'dayOfMonth', day: 12 } },
  amy
);
const completedWalk = rhythm(
  'completed-walk',
  'Take a quiet walk after dinner',
  { frequency: 'weekly', weekdays: [5] },
  amy
);
const event = (source: RhythmPreview, date: string, readyToPrepare = false) =>
  rhythmItem(source, date, readyToPrepare);
const calendarEvent: CalendarEvent = {
  id: 'lexus-oil-change',
  sourceId: 'family-calendar',
  sourceName: 'Family Calendar',
  title: 'Lexus Oil Change',
  startsAt: Date.parse('2026-12-17T17:00:00.000Z'),
  endsAt: Date.parse('2026-12-17T18:00:00.000Z'),
  allDay: false
};
const calendarItem: SurveyAheadItem = {
  id: 'calendar:family-calendar:lexus-oil-change:2026-12-17',
  kind: 'information',
  group: 'this-week',
  title: calendarEvent.title,
  date: '2026-12-17',
  periodLabel: calendarEvent.sourceName,
  calendarEvent
};

const birthday: SurveyAheadItem = {
  id: 'occasion:birthday-amy:2026-12-18',
  kind: 'occasion',
  occasionKind: 'birthday',
  group: 'this-week',
  title: 'Amy’s birthday',
  date: '2026-12-18',
  periodLabel: 'Birthday'
};

const selection: SurveyAheadSelection = {
  currentDate: '2026-12-13',
  priorities: [event(dateNight, '2026-12-13')],
  thisWeek: [
    event(reading, '2026-12-13'),
    event(reading, '2026-12-14'),
    event(reading, '2026-12-18'),
    event(snoozedRhythm, '2026-12-13'),
    event(snoozedRhythm, '2026-12-14'),
    calendarItem,
    birthday
  ],
  timeToPlan: [
    event(outing, '2026-12-19', true),
    event(getaway, '2027-03-12', true),
    event(completedWalk, '2026-12-18')
  ],
  laterThisYear: [],
  yearEndDate: '2026-12-31'
};

const plan: PlanningPlan = {
  id: 'plan-hannah-outing',
  sourceKind: 'rhythm',
  sourceId: outing.id,
  occurrenceDate: '2026-12-19',
  firstStep: 'Choose somewhere fun together',
  revisitDate: '2026-12-13',
  linkedSparkId: 'spark-hannah-outing'
};
const spark: PersonSpark = {
  id: 'spark-hannah-outing',
  ownerId: hannah.id,
  title: 'Choose somewhere fun together',
  description: 'Prepare for Hannah Special Outing',
  dueDate: '2026-12-13',
  sharedWith: [],
  archived: false,
  completed: false,
  completionHistory: []
};
const completedWalkPlan: PlanningPlan = {
  id: 'plan-completed-walk',
  sourceKind: 'rhythm',
  sourceId: completedWalk.id,
  occurrenceDate: '2026-12-18',
  firstStep: 'Take a quiet walk after dinner',
  revisitDate: '2026-12-17',
  linkedSparkId: 'spark-completed-walk'
};
const completedWalkSpark: PersonSpark = {
  id: 'spark-completed-walk',
  ownerId: amy.id,
  title: 'Take a quiet walk after dinner',
  dueDate: '2026-12-17',
  sharedWith: [],
  archived: false,
  completed: true,
  completionHistory: [{ id: 'walk-completion', source: 'legacy' }]
};
const planningSettings: PlanningSetting[] = [{
  id: planningSettingId('rhythm', getaway.id),
  sourceKind: 'rhythm',
  sourceId: getaway.id,
  leadTime: { kind: 'three-months' }
}];

const noOp = () => null;
createRoot(document.getElementById('root')!).render(
  <div className="tend-app-preview">
    <AheadView
      selection={selection}
      onOpenDetails={() => undefined}
      onPersonSelect={() => undefined}
      evaluationInstant={new Date('2026-12-13T12:00:00.000Z')}
      localTimeZone="UTC"
      statusHandlers={{
        onSetPriority: noOp,
        onEndPriority: noOp,
        onSetSnooze: noOp,
        onEndSnooze: noOp
      }}
      planningSettings={planningSettings}
      planningPlans={[plan, completedWalkPlan]}
      rhythmSources={[dateNight, reading, outing, snoozedRhythm, getaway, completedWalk]}
      personSparks={[spark, completedWalkSpark]}
      onSavePlan={noOp}
      onAddPlanningSpark={noOp}
      onRestorePlanningSpark={noOp}
      onViewSpark={() => undefined}
    />
  </div>
);
