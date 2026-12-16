import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AheadView } from '../src/components/AheadView.tsx';
import type { CalendarEvent } from '../src/domain/calendar-events.ts';
import type { RhythmPreview, PersonPreview } from '../src/domain/preview-data.ts';
import type { SurveyAheadItem, SurveyAheadSelection } from '../src/domain/survey-ahead.ts';
import type { PlanningLeadTime, PlanningPlan } from '../src/domain/planning.ts';
import type { PersonSpark } from '../src/domain/person-sparks.ts';
import type { PlanningDialogMode } from '../src/components/PlanningPlanDialog.tsx';

afterEach(cleanup);

const person: PersonPreview = { id: 'person-amy', displayName: 'Amy' };

function rhythm(overrides: Partial<RhythmPreview> = {}): RhythmPreview {
  return {
    id: 'rhythm-date-night',
    title: 'Date Night',
    automation: 'manual',
    status: 'Due today',
    cadence: 'Weekly',
    timeLabel: 'Evening',
    timeOfDay: 'evening',
    schedule: { frequency: 'weekly', weekdays: [5] },
    completionHistory: [],
    personIds: [person.id],
    ...overrides
  };
}

function rhythmItem(source: RhythmPreview, date: string): SurveyAheadItem {
  return {
    id: `rhythm:${source.id}:${date}`,
    kind: 'rhythm',
    group: date <= '2026-12-19' ? 'this-week' : 'plan',
    title: source.title,
    date,
    periodLabel: 'Weekly',
    rhythm: source,
    ...(source.schedule ? { schedule: source.schedule } : {}),
    people: [person]
  };
}

function spark(overrides: Partial<PersonSpark> = {}): PersonSpark {
  return {
    id: 'spark-date-night',
    ownerId: person.id,
    title: 'Choose a place',
    dueDate: '2026-12-17',
    sharedWith: [],
    archived: false,
    completed: false,
    completionHistory: [],
    ...overrides
  };
}

function selection(
  items: Partial<SurveyAheadSelection> = {}
): SurveyAheadSelection {
  return {
    currentDate: '2026-12-13',
    priorities: [],
    thisWeek: [],
    timeToPlan: [],
    laterThisYear: [],
    yearEndDate: '2026-12-31',
    ...items
  };
}

function renderAhead({
  selected,
  rhythms = [],
  plans = [],
  personSparks = [],
  localTimeZone = 'UTC',
  onPersonSelect = () => undefined,
  onOpenDetails = () => undefined,
  onSavePlan = () => null,
  onViewSpark = () => undefined
}: {
  selected: SurveyAheadSelection;
  rhythms?: readonly RhythmPreview[];
  plans?: readonly PlanningPlan[];
  personSparks?: readonly PersonSpark[];
  localTimeZone?: string;
  onPersonSelect?: (personId: PersonPreview['id']) => void;
  onOpenDetails?: (rhythmId: string) => void;
  onSavePlan?: (
    plan: PlanningPlan,
    leadTime: PlanningLeadTime,
    mode: PlanningDialogMode
  ) => string | null;
  onViewSpark?: (sparkId: string) => void;
}) {
  return render(
    <AheadView
      selection={selected}
      onOpenDetails={rhythmId => onOpenDetails(rhythmId)}
      onPersonSelect={onPersonSelect}
      evaluationInstant={new Date('2026-12-13T12:00:00.000Z')}
      localTimeZone={localTimeZone}
      statusHandlers={{
        onSetPriority: () => null,
        onEndPriority: () => null,
        onSetSnooze: () => null,
        onEndSnooze: () => null
      }}
      planningSettings={[]}
      planningPlans={plans}
      rhythmSources={rhythms}
      personSparks={personSparks}
      onSavePlan={onSavePlan}
      onAddPlanningSpark={() => null}
      onRestorePlanningSpark={() => null}
      onViewSpark={onViewSpark}
    />
  );
}

describe('Survey Ahead combined list', () => {
  it('combines priority and planning dates and lets the planning sheet select an occurrence', async () => {
    const user = userEvent.setup();
    const onSavePlan = vi.fn(() => null);
    const dateNight = rhythm({
      priority: { startDate: '2026-12-13', endDateExclusive: '2026-12-15' }
    });
    const first = rhythmItem(dateNight, '2026-12-13');
    const second = rhythmItem(dateNight, '2026-12-18');
    renderAhead({
      selected: selection({
        priorities: [first],
        thisWeek: [second]
      }),
      rhythms: [dateNight],
      onSavePlan
    });

    expect(screen.getAllByRole('heading', { name: 'Date Night' })).toHaveLength(1);
    expect(screen.getByText('Make room for what matters.')).toBeTruthy();
    expect(screen.getByText(/Give it attention/)).toBeTruthy();
    const card = document.querySelector('.rhythm-card--planning') as HTMLElement;
    expect(within(card).queryByRole('button', { name: 'Show 1 more date for Date Night' })).toBeNull();
    expect(within(card).queryByText('Today · Evening')).toBeNull();
    expect(within(card).getByRole('button', { name: 'Turn off Priority for Date Night' })).toBeTruthy();
    expect(within(card).getByRole('button', { name: 'Snooze Date Night' })).toBeTruthy();
    expect(within(card).queryByText(/Prioritized · through/)).toBeNull();
    expect(within(card).queryByText('Fri, Dec 18')).toBeNull();

    await user.click(within(card).getByRole('button', { name: 'Plan Date Night' }));
    expect(within(card).getByRole('button', { name: 'Expand Date Night' }).getAttribute('aria-expanded'))
      .toBe('false');
    const dialog = screen.getByRole('dialog', { name: 'Date Night' });
    expect(within(dialog).getByText('Which date?')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Today · Evening' })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Fri, Dec 18 · Evening' })).toBeTruthy();
    expect(within(dialog).queryByLabelText('First step')).toBeNull();
    expect(onSavePlan).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Fri, Dec 18 · Evening' }));
    expect((within(dialog).getByLabelText('Work on this step') as HTMLInputElement).value)
      .toBe('2026-12-18');
    expect(onSavePlan).not.toHaveBeenCalled();
  });

  it('keeps future occurrence choices available from a prioritized Rhythm card', async () => {
    const user = userEvent.setup();
    const dateNight = rhythm({
      cadence: 'Daily',
      schedule: { frequency: 'daily' },
      priority: { startDate: '2026-12-13', endDateExclusive: null }
    });
    const today = rhythmItem(dateNight, '2026-12-13');
    const tomorrow = rhythmItem(dateNight, '2026-12-14');
    const plan: PlanningPlan = {
      id: 'plan-date-night',
      sourceKind: 'rhythm',
      sourceId: dateNight.id,
      occurrenceDate: today.date,
      firstStep: 'Choose a place',
      revisitDate: today.date,
      linkedSparkId: 'spark-date-night'
    };
    const completedSpark = spark({ completed: true });
    renderAhead({
      selected: selection({
        priorities: [today],
        allRhythmOccurrences: [today, tomorrow]
      }),
      rhythms: [dateNight],
      plans: [plan],
      personSparks: [completedSpark]
    });

    await user.click(screen.getByRole('button', { name: 'Plan another date for Date Night' }));
    const dialog = screen.getByRole('dialog', { name: 'Date Night' });
    expect(within(dialog).getByRole('button', { name: 'Tomorrow · Evening' })).toBeTruthy();
  });

  it('opens the exact saved plan directly and lets the user plan another occurrence', async () => {
    const user = userEvent.setup();
    const onSavePlan = vi.fn(() => null);
    const dateNight = rhythm();
    const first = rhythmItem(dateNight, '2026-12-15');
    const second = rhythmItem(dateNight, '2026-12-18');
    const plan: PlanningPlan = {
      id: 'plan-date-night',
      sourceKind: 'rhythm',
      sourceId: dateNight.id,
      occurrenceDate: first.date,
      firstStep: 'Choose a place',
      revisitDate: '2026-12-17'
    };
    renderAhead({
      selected: selection({ thisWeek: [first, second] }),
      rhythms: [dateNight],
      plans: [plan],
      onSavePlan
    });

    await user.click(screen.getByRole('button', { name: 'Edit plan for Date Night' }));
    const dialog = screen.getByRole('dialog', { name: 'Date Night' });
    expect((within(dialog).getByLabelText('First step') as HTMLInputElement).value).toBe('Choose a place');
    expect(within(dialog).getByRole('button', { name: /Tue, Dec 15 · Evening/ }).getAttribute('aria-pressed'))
      .toBe('true');
    expect(within(dialog).getByText('Planned')).toBeTruthy();

    await user.click(within(dialog).getByRole('button', { name: 'Fri, Dec 18 · Evening' }));
    const firstStep = within(dialog).getByLabelText('First step');
    expect((firstStep as HTMLInputElement).value).toBe('');
    await user.type(firstStep, 'Book a table');
    await user.click(within(dialog).getByRole('button', { name: 'Save plan' }));
    expect(onSavePlan).toHaveBeenCalledWith(
      {
        id: 'planning-plan:rhythm:rhythm-date-night:2026-12-18',
        sourceKind: 'rhythm',
        sourceId: dateNight.id,
        occurrenceDate: '2026-12-18',
        firstStep: 'Book a table',
        revisitDate: '2026-12-18'
      },
      { kind: 'same-day' },
      'new'
    );
  });

  it('dismisses the planning sheet with Escape and restores focus to its opener', async () => {
    const user = userEvent.setup();
    const dateNight = rhythm();
    renderAhead({
      selected: selection({
        thisWeek: [
          rhythmItem(dateNight, '2026-12-15'),
          rhythmItem(dateNight, '2026-12-18')
        ]
      }),
      rhythms: [dateNight]
    });
    const trigger = screen.getByRole('button', { name: 'Plan Date Night' });

    await user.click(trigger);
    expect(screen.getByRole('dialog', { name: 'Date Night' })).toBeTruthy();
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Date Night' })).toBeNull();
      expect(document.activeElement).toBe(trigger);
    });
  });

  it('shows the complete expanded schedule with full weekdays and year-aware dates', async () => {
    const user = userEvent.setup();
    const dateNight = rhythm({ timeLabel: '7:30 PM' });
    const occurrences = [
      rhythmItem(dateNight, '2026-12-30'),
      rhythmItem(dateNight, '2026-12-31'),
      rhythmItem(dateNight, '2027-01-01'),
      {
        ...rhythmItem(dateNight, '2027-01-01'),
        id: 'rhythm:rhythm-date-night:2027-01-01-second'
      },
      rhythmItem(dateNight, '2027-01-02')
    ].map(item => ({ ...item, group: 'this-week' as const }));
    renderAhead({
      selected: selection({
        currentDate: '2026-12-30',
        thisWeek: occurrences
      }),
      rhythms: [dateNight]
    });

    const card = document.querySelector('.rhythm-card--planning') as HTMLElement;
    expect(within(card).queryByText('Today · 7:30 PM')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Expand Date Night' }));
    expect(screen.getByText('Today · 7:30 PM')).toBeTruthy();
    const disclosure = screen.getByRole('button', { name: 'Show 4 more dates for Date Night' });
    expect(screen.getByText('Today · 7:30 PM')).toBeTruthy();
    await user.click(disclosure);

    const table = screen.getByRole('table', { name: 'Dates for Date Night' });
    expect(within(table).getAllByRole('row')).toHaveLength(6);
    expect(within(table).getByRole('columnheader', { name: 'Day' })).toBeTruthy();
    expect(within(table).getByRole('columnheader', { name: 'Date' })).toBeTruthy();
    expect(within(table).getByText('Today')).toBeTruthy();
    expect(within(table).getByText('Tomorrow')).toBeTruthy();
    expect(within(table).getAllByText('Friday')).toHaveLength(2);
    expect(within(table).getByText('Saturday')).toBeTruthy();
    expect(within(table).getAllByText('Jan 1, 2027 · 7:30 PM')).toHaveLength(2);
    expect(within(table).getByText('Jan 2, 2027 · 7:30 PM')).toBeTruthy();
    expect([...table.querySelectorAll('tbody tr')].map(row => row.getAttribute('data-ahead-occurrence-id')))
      .toEqual(occurrences.map(item => item.id));

    await user.click(disclosure);
    expect(disclosure.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByRole('button', { name: 'Plan Date Night' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Plan Date Night' }));
    const planningDialog = screen.getByRole('dialog', { name: 'Date Night' });
    expect(within(planningDialog).getByText('Which date?')).toBeTruthy();
    expect(within(planningDialog).getAllByRole('button', { name: /Today|Tomorrow|Friday|Saturday/ }).length)
      .toBeGreaterThan(0);
  });

  it('shows active Snoozes in the final, visible Snoozed section', async () => {
    const user = userEvent.setup();
    const snoozed = rhythm({
      id: 'rhythm-snoozed',
      title: 'Bedtime Prayer + Chat',
      snoozePeriods: [{
        id: 'snooze-1',
        startDate: '2026-12-13',
        endDateExclusive: '2026-12-15',
        timeZone: 'UTC',
        startsAt: '2026-12-13T00:00:00.000Z',
        scorePauseStartDate: '2026-12-13'
      }]
    });
    const { container } = renderAhead({
      selected: selection({
        thisWeek: [rhythmItem(snoozed, '2026-12-18')]
      }),
      rhythms: [snoozed]
    });

    const group = container.querySelector('.ahead-view__snoozed');
    expect(group).toBeTruthy();
    expect(group?.querySelector('h2')?.textContent).toContain('Snoozed');
    expect(screen.getByRole('heading', { name: 'Bedtime Prayer + Chat' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Expand Bedtime Prayer + Chat' }));
    expect(screen.getByText('Paused · wakes Dec 15')).toBeTruthy();
  });

  it('starts Rhythm cards collapsed and keeps the single action footer independent from expansion', async () => {
    const user = userEvent.setup();
    const openedDetails: string[] = [];
    const dateNight = rhythm({
      description: 'Protect time to reconnect.',
      priority: { startDate: '2026-12-13', endDateExclusive: '2026-12-15' }
    });
    const item = rhythmItem(dateNight, '2026-12-18');
    const plan: PlanningPlan = {
      id: 'plan-date-night',
      sourceKind: 'rhythm',
      sourceId: dateNight.id,
      occurrenceDate: item.date,
      firstStep: 'Choose a place',
      revisitDate: '2026-12-17',
      linkedSparkId: 'spark-date-night'
    };
    const { container } = renderAhead({
      selected: selection({ thisWeek: [item] }),
      rhythms: [dateNight],
      plans: [plan],
      personSparks: [spark()],
      onOpenDetails: rhythmId => openedDetails.push(rhythmId)
    });

    const card = container.querySelector('.rhythm-card--planning') as HTMLElement;
    const disclosure = within(card).getByRole('button', { name: 'Expand Date Night' });
    expect(disclosure.getAttribute('aria-expanded')).toBe('false');
    expect(within(card).queryByText('Protect time to reconnect.')).toBeNull();
    expect(within(card).queryByText('Dec 18 · Evening')).toBeNull();
    expect(within(card).queryByRole('region', { name: 'Tend Nudge for Date Night' })).toBeNull();
    expect(within(card).getByRole('button', { name: 'Edit plan for Date Night' })).toBeTruthy();
    expect(card.querySelectorAll('.rhythm-card__planning-actions')).toHaveLength(1);
    expect(within(card).queryByRole('button', { name: 'Details for Date Night' })).toBeNull();
    expect(within(card).queryByRole('button', { name: /View scores and history for Date Night/ })).toBeNull();

    await user.click(disclosure);
    expect(within(card).getByRole('button', { name: 'Collapse Date Night' }).getAttribute('aria-expanded'))
      .toBe('true');
    expect(within(card).getByText('Protect time to reconnect.')).toBeTruthy();
    expect(within(card).getByText('Dec 18 · Evening')).toBeTruthy();
    expect(within(card).getByText('Choose a place')).toBeTruthy();
    expect(within(card).getByText(/Work date · Dec 17 · For the Dec 18 occurrence/)).toBeTruthy();
    expect(within(card).getByText('Planned: Dec 18')).toBeTruthy();
    expect(within(card).getAllByText('Choose a place')).toHaveLength(1);
    expect(within(card).getByRole('button', { name: 'Open Spark →' })).toBeTruthy();
    const historyButton = within(card).getByRole('button', {
      name: 'View scores and history for Date Night, Health unavailable'
    });
    expect(card.querySelectorAll('.rhythm-card__planning-actions')).toHaveLength(1);

    await user.click(historyButton);
    expect(openedDetails).toEqual([dateNight.id]);
    expect(within(card).getByRole('button', { name: 'Collapse Date Night' }).getAttribute('aria-expanded'))
      .toBe('true');

    await user.click(within(card).getByRole('button', { name: 'Edit plan for Date Night' }));
    expect(screen.getByRole('dialog', { name: 'Date Night' })).toBeTruthy();
    expect(within(card).getByRole('button', { name: 'Collapse Date Night' }).getAttribute('aria-expanded'))
      .toBe('true');
  });

  it('shows Ahead people only as accessible badges in expanded cards', async () => {
    const user = userEvent.setup();
    const secondPerson: PersonPreview = { id: 'person-jordan', displayName: 'Jordan Lee' };
    const title = 'A deliberately long Rhythm title that should remain readable';
    const source = rhythm({
      id: 'rhythm-long-title',
      title,
      description: 'Details stay available after expansion.',
      personIds: [person.id, secondPerson.id],
      priority: { startDate: '2026-12-13', endDateExclusive: '2026-12-20' }
    });
    const first = {
      ...rhythmItem(source, '2026-12-18'),
      people: [person, secondPerson]
    };
    const second = {
      ...rhythmItem(source, '2026-12-19'),
      id: 'rhythm:rhythm-long-title:2026-12-19',
      people: [person, secondPerson]
    };
    const selectedPeople: string[] = [];
    const { container } = renderAhead({
      selected: selection({ thisWeek: [first, second] }),
      rhythms: [source],
      onPersonSelect: personId => selectedPeople.push(personId)
    });

    const card = container.querySelector('.rhythm-card--planning') as HTMLElement;
    expect(card.classList.contains('rhythm-card--prioritized')).toBe(true);
    expect(within(card).queryByText('Details stay available after expansion.')).toBeNull();
    expect(within(card).queryByRole('button', { name: 'Show 1 more date for ' + title })).toBeNull();
    expect(within(card).queryByRole('button', { name: /Open synthetic profile for/ })).toBeNull();
    expect(within(card).queryByRole('button', { name: `Details for ${title}` })).toBeNull();
    expect(within(card).queryByRole('button', { name: /View scores and history for/ })).toBeNull();
    await user.click(within(card).getByRole('button', { name: `Expand ${title}` }));

    expect(within(card).getByText('Details stay available after expansion.')).toBeTruthy();
    expect(within(card).getByRole('button', { name: `Show 1 more date for ${title}` })).toBeTruthy();
    expect(card.querySelector('.today-rhythm-details__title-group h3')).toBeNull();
    expect(within(card).getAllByRole('heading', { name: title })).toHaveLength(1);
    const historyButton = within(card).getByRole('button', {
      name: `View scores and history for ${title}, Health unavailable`
    });
    await user.click(historyButton);
    expect(within(card).getByRole('button', { name: `Collapse ${title}` }).getAttribute('aria-expanded'))
      .toBe('true');
    const amyBadge = within(card).getByRole('button', { name: 'Open synthetic profile for Amy' });
    const jordanBadge = within(card).getByRole('button', { name: 'Open synthetic profile for Jordan Lee' });
    expect(amyBadge.textContent).toBe('A');
    expect(jordanBadge.textContent).toBe('JL');
    expect(within(card).queryByText('Amy')).toBeNull();
    expect(within(card).queryByText('Jordan Lee')).toBeNull();
    await user.click(jordanBadge);
    expect(selectedPeople).toEqual([secondPerson.id]);
  });

  it('renders an expandable Ahead calendar event with timezone details and an independent Plan footer', async () => {
    const user = userEvent.setup();
    const event: CalendarEvent = {
      id: 'lexus-oil-change',
      sourceId: 'family-calendar',
      sourceName: 'Family calendar',
      title: 'Lexus Oil Change',
      startsAt: Date.parse('2026-12-19T01:00:00.000Z'),
      endsAt: Date.parse('2026-12-19T02:00:00.000Z'),
      allDay: false,
      location: 'North parking lot',
      description: 'Bring the service records.'
    };
    const item: SurveyAheadItem = {
      id: 'calendar:family-calendar:lexus-oil-change:2026-12-18',
      kind: 'information',
      group: 'this-week',
      title: event.title,
      date: '2026-12-18',
      periodLabel: event.sourceName,
      calendarEvent: event
    };
    const { container } = renderAhead({
      selected: selection({ thisWeek: [item] }),
      localTimeZone: 'America/Los_Angeles'
    });

    const eventRow = container.querySelector('.calendar-event--expandable');
    expect(eventRow).toBeTruthy();
    expect(eventRow?.querySelector('.calendar-event__date-tile')?.textContent).toContain('DEC');
    expect(within(eventRow as HTMLElement).getByText('Lexus Oil Change')).toBeTruthy();
    const expandButton = within(eventRow as HTMLElement).getByRole('button', { name: /Lexus Oil Change.*Show event details/ });
    expect(expandButton.getAttribute('aria-expanded')).toBe('false');
    expect(within(eventRow as HTMLElement).queryByText('Bring the service records.')).toBeNull();
    expect(within(eventRow as HTMLElement).queryByText('Fri, Dec 18 · 5:00 PM–6:00 PM')).toBeNull();
    expect(within(eventRow as HTMLElement).getAllByRole('button')).toHaveLength(2);

    await user.click(within(eventRow as HTMLElement).getByRole('button', { name: 'Plan Lexus Oil Change' }));
    expect(screen.getByRole('dialog', { name: 'Make a plan' })).toBeTruthy();
    expect(within(screen.getByRole('dialog', { name: 'Make a plan' })).getByText('Dec 18, 2026')).toBeTruthy();
    expect(expandButton.getAttribute('aria-expanded')).toBe('false');
    await user.keyboard('{Escape}');
    await user.click(expandButton);
    expect(expandButton.getAttribute('aria-expanded')).toBe('true');
    expect(within(eventRow as HTMLElement).getByText('Fri, Dec 18 · 5:00 PM–6:00 PM')).toBeTruthy();
    expect(within(eventRow as HTMLElement).getByText('Calendar · Family calendar')).toBeTruthy();
    expect(within(eventRow as HTMLElement).getByText('Location · North parking lot')).toBeTruthy();
    expect(within(eventRow as HTMLElement).getByText('Bring the service records.')).toBeTruthy();
    expect(within(eventRow as HTMLElement).getAllByRole('button')).toHaveLength(2);
  });

  it('offers Plan for occasions without adding unsupported Priority or Snooze actions', () => {
    const birthday: SurveyAheadItem = {
      id: 'occasion:birthday-amy:2026-12-28',
      kind: 'occasion',
      occasionKind: 'birthday',
      group: 'this-week',
      title: 'Amy’s birthday',
      date: '2026-12-18',
      periodLabel: 'Birthday'
    };
    const { container } = renderAhead({
      selected: selection({ thisWeek: [birthday] })
    });
    const card = container.querySelector('.ahead-view__source-card');
    expect(card).toBeTruthy();
    expect(within(card as HTMLElement).getByRole('button', { name: 'Plan Amy’s birthday' })).toBeTruthy();
    expect(within(card as HTMLElement).queryByRole('button', { name: /Snooze/ })).toBeNull();
    expect(within(card as HTMLElement).queryByRole('button', { name: /priority/i })).toBeNull();
  });

  it('keeps linked-Spark repair actions without rendering the old next-step panel', async () => {
    const user = userEvent.setup();
    const outing = rhythm({ id: 'rhythm-outing', title: 'Special Outing' });
    const item = rhythmItem(outing, '2026-12-19');
    const plan: PlanningPlan = {
      id: 'plan-outing',
      sourceKind: 'rhythm',
      sourceId: outing.id,
      occurrenceDate: item.date,
      firstStep: 'Choose somewhere fun together',
      revisitDate: '2026-12-13'
    };
    renderAhead({
      selected: selection({ thisWeek: [item] }),
      rhythms: [outing],
      plans: [plan]
    });
    expect(screen.getAllByRole('heading', { name: 'Special Outing' })).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Expand Special Outing' }));
    expect(screen.queryByText('Choose somewhere fun together')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Tend Nudge for Special Outing' })).toBeNull();
    expect(screen.getByText('This plan has no linked Spark yet. Add one to show the step in Today.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add Spark' })).toBeTruthy();
  });

  it('derives planned and done Nudge states from the linked Spark without storing progress', async () => {
    const user = userEvent.setup();
    const onSavePlan = vi.fn(() => null);
    const onViewSpark = vi.fn();
    const dateNight = rhythm();
    const first = rhythmItem(dateNight, '2026-12-15');
    const second = rhythmItem(dateNight, '2026-12-18');
    const plan: PlanningPlan = {
      id: 'plan-date-night',
      sourceKind: 'rhythm',
      sourceId: dateNight.id,
      occurrenceDate: first.date,
      firstStep: 'Choose a place',
      revisitDate: '2026-12-17',
      linkedSparkId: 'spark-date-night'
    };
    const completedSpark = spark({
      completed: true,
      completionHistory: [{ id: 'completion-1', source: 'legacy' }]
    });
    const plannedView = renderAhead({
      selected: selection({ thisWeek: [first, second] }),
      rhythms: [dateNight],
      plans: [plan],
      personSparks: [spark()],
      onViewSpark,
      onSavePlan
    });

    await user.click(screen.getByRole('button', { name: 'Expand Date Night' }));
    const plannedNudge = within(plannedView.container).getByRole('region', { name: 'Tend Nudge for Date Night' });
    expect(plannedNudge.getAttribute('data-state')).toBe('planned');
    expect(within(plannedNudge).getByText('Planned · Dec 17')).toBeTruthy();
    expect(within(plannedNudge).getByText('Choose a place')).toBeTruthy();
    expect(within(plannedNudge).getByText(/Work date · Dec 17 · For the Dec 15 occurrence/)).toBeTruthy();
    expect(within(plannedNudge).getByRole('button', { name: 'Open Spark →' })).toBeTruthy();
    expect(plannedNudge.querySelector('[role="progressbar"]')).toBeNull();
    await user.click(within(plannedNudge).getByRole('button', { name: 'Open Spark →' }));
    expect(onViewSpark).toHaveBeenCalledWith('spark-date-night');
    plannedView.unmount();

    const completedView = renderAhead({
      selected: selection({ thisWeek: [first, second] }),
      rhythms: [dateNight],
      plans: [plan],
      personSparks: [completedSpark],
      onViewSpark,
      onSavePlan
    });
    await user.click(screen.getByRole('button', { name: 'Expand Date Night' }));
    const doneNudge = within(completedView.container).getByRole('region', {
      name: 'Tend Nudge for Date Night'
    });
    expect(doneNudge.getAttribute('data-state')).toBe('done');
    expect(within(doneNudge).getByText('Spark · Done')).toBeTruthy();
    expect(within(doneNudge).getByText(/This step is complete\. The Dec 15 occurrence remains scheduled\./)).toBeTruthy();
    expect(within(doneNudge).getByRole('button', { name: 'Review Spark →' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Plan another date for Date Night' })).toBeTruthy();
    expect(onSavePlan).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Plan another date for Date Night' }));
    const dialog = screen.getByRole('dialog', { name: 'Date Night' });
    expect(within(dialog).getByRole('button', { name: 'Fri, Dec 18 · Evening' }).getAttribute('aria-pressed'))
      .toBe('true');
    expect(onSavePlan).not.toHaveBeenCalled();
    await user.type(within(dialog).getByLabelText('First step'), 'Book the table');
    await user.click(within(dialog).getByRole('button', { name: 'Save plan' }));
    expect(onSavePlan).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'planning-plan:rhythm:rhythm-date-night:2026-12-18',
        occurrenceDate: '2026-12-18',
        firstStep: 'Book the table'
      }),
      { kind: 'same-day' },
      'new'
    );
    expect(plan).toEqual({
      id: 'plan-date-night',
      sourceKind: 'rhythm',
      sourceId: dateNight.id,
      occurrenceDate: '2026-12-15',
      firstStep: 'Choose a place',
      revisitDate: '2026-12-17',
      linkedSparkId: 'spark-date-night'
    });
    expect(completedView.container.querySelector('.ahead-view__toast')?.textContent).toBe('Plan saved');
    expect(dateNight.completionHistory).toEqual([]);
    completedView.unmount();
  });

  it('shows no Nudge for unresolved or archived Spark links and preserves recovery actions', async () => {
    const user = userEvent.setup();
    const outing = rhythm({ id: 'rhythm-outing', title: 'Special Outing' });
    const item = rhythmItem(outing, '2026-12-19');
    const plan: PlanningPlan = {
      id: 'plan-outing',
      sourceKind: 'rhythm',
      sourceId: outing.id,
      occurrenceDate: item.date,
      firstStep: 'Choose somewhere fun together',
      revisitDate: '2026-12-13',
      linkedSparkId: 'missing-spark'
    };
    const view = renderAhead({
      selected: selection({ thisWeek: [item] }),
      rhythms: [outing],
      plans: [plan]
    });
    await user.click(screen.getByRole('button', { name: 'Expand Special Outing' }));
    expect(screen.queryByRole('region', { name: 'Tend Nudge for Special Outing' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Create replacement Spark' })).toBeTruthy();
    view.unmount();

    renderAhead({
      selected: selection({ thisWeek: [item] }),
      rhythms: [outing],
      plans: [plan],
      personSparks: [spark({ id: 'missing-spark', archived: true })]
    });
    await user.click(screen.getByRole('button', { name: 'Expand Special Outing' }));
    expect(screen.queryByRole('region', { name: 'Tend Nudge for Special Outing' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Restore Spark' })).toBeTruthy();
  });

  it('requires an explicit date when multiple saved plans make the target ambiguous', async () => {
    const user = userEvent.setup();
    const dateNight = rhythm();
    const first = rhythmItem(dateNight, '2026-12-15');
    const second = rhythmItem(dateNight, '2026-12-18');
    const firstPlan: PlanningPlan = {
      id: 'plan-first',
      sourceKind: 'rhythm',
      sourceId: dateNight.id,
      occurrenceDate: first.date,
      firstStep: 'Choose a place',
      revisitDate: '2026-12-14'
    };
    const secondPlan: PlanningPlan = {
      ...firstPlan,
      id: 'plan-second',
      occurrenceDate: second.date,
      firstStep: 'Confirm the time',
      revisitDate: '2026-12-17'
    };
    const onSavePlan = vi.fn(() => null);
    renderAhead({
      selected: selection({ thisWeek: [first, second] }),
      rhythms: [dateNight],
      plans: [firstPlan, secondPlan],
      onSavePlan
    });

    await user.click(screen.getByRole('button', { name: 'Choose date for Date Night' }));
    const dialog = screen.getByRole('dialog', { name: 'Date Night' });
    const options = within(dialog).getAllByRole('button', { name: /Planned/ });
    expect(options).toHaveLength(2);
    expect(within(dialog).queryByLabelText('First step')).toBeNull();
    expect(onSavePlan).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: /Fri, Dec 18 · Evening/ }));
    expect((within(dialog).getByLabelText('First step') as HTMLInputElement).value)
      .toBe('Confirm the time');
    expect((within(dialog).getByLabelText('Work on this step') as HTMLInputElement).value)
      .toBe('2026-12-17');
    expect(onSavePlan).not.toHaveBeenCalled();
  });

  it('keeps prayer-related Rhythms in Ahead with Rhythm actions', () => {
    const prayTogether = rhythm({
      id: 'rhythm-pray-together',
      title: 'Pray together'
    });
    const { container } = renderAhead({
      selected: selection({ thisWeek: [rhythmItem(prayTogether, '2026-12-13')] }),
      rhythms: [prayTogether]
    });
    expect(screen.getByRole('heading', { name: 'Pray together' })).toBeTruthy();
    expect(container.querySelector('.rhythm-status-actions')).toBeTruthy();
    expect(container.querySelector('.ahead-view__plan-action')).toBeTruthy();
    expect(container.querySelector('.person-prayer-card')).toBeNull();
  });

  it('preserves the collapsed later-this-year horizon', async () => {
    const user = userEvent.setup();
    const annual = rhythm({
      id: 'rhythm-annual',
      title: 'Annual retreat',
      schedule: { frequency: 'yearly', month: 12, pattern: { kind: 'dayOfMonth', day: 20 } }
    });
    const item = rhythmItem(annual, '2026-12-20');
    const { container } = renderAhead({
      selected: selection({
        currentDate: '2026-10-01',
        yearEndDate: '2026-12-31',
        laterThisYear: [item]
      }),
      rhythms: [annual]
    });
    const later = container.querySelector('.ahead-view__later');
    expect(later?.getAttribute('open')).toBeNull();
    await user.click(screen.getByText('Later this year · 1'));
    expect(screen.getByRole('heading', { name: 'Annual retreat' })).toBeTruthy();
  });
});
