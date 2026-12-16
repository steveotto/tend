import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { AheadView } from '../src/components/AheadView.tsx';
import type { CalendarEvent } from '../src/domain/calendar-events.ts';
import type { RhythmPreview, PersonPreview } from '../src/domain/preview-data.ts';
import type { SurveyAheadItem, SurveyAheadSelection } from '../src/domain/survey-ahead.ts';
import type { PlanningPlan } from '../src/domain/planning.ts';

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
  localTimeZone = 'UTC',
  onPersonSelect = () => undefined
}: {
  selected: SurveyAheadSelection;
  rhythms?: readonly RhythmPreview[];
  plans?: readonly PlanningPlan[];
  localTimeZone?: string;
  onPersonSelect?: (personId: PersonPreview['id']) => void;
}) {
  return render(
    <AheadView
      selection={selected}
      onOpenDetails={() => undefined}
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
      personSparks={[]}
      onSavePlan={() => null}
      onAddPlanningSpark={() => null}
      onRestorePlanningSpark={() => null}
      onViewSpark={() => undefined}
    />
  );
}

describe('Survey Ahead combined list', () => {
  it('combines priority and planning dates into one Rhythm card and asks which occurrence to plan', async () => {
    const user = userEvent.setup();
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
      rhythms: [dateNight]
    });

    expect(screen.getAllByRole('heading', { name: 'Date Night' })).toHaveLength(1);
    expect(screen.getByText('Make room for what matters.')).toBeTruthy();
    expect(screen.getByText(/Give it attention/)).toBeTruthy();
    const card = document.querySelector('.rhythm-card--planning') as HTMLElement;
    expect(within(card).queryByRole('button', { name: 'Show 1 more date for Date Night' })).toBeNull();
    expect(within(card).queryByText(/Prioritized · through/)).toBeNull();
    expect(within(card).queryByText('Fri, Dec 18')).toBeNull();

    await user.click(within(card).getByRole('button', { name: 'Plan Date Night' }));
    expect(within(card).getByRole('button', { name: 'Expand Date Night' }).getAttribute('aria-expanded'))
      .toBe('false');
    expect(screen.getByText('Which date would you like to plan?')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Plan · Fri, Dec 18/ }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Make a plan/ })).toBeTruthy();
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

    expect(screen.queryByText('Today · Wed, Dec 30')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Expand Date Night' }));
    const disclosure = screen.getByRole('button', { name: 'Show 4 more dates for Date Night' });
    expect(screen.getByText('Today · Wed, Dec 30')).toBeTruthy();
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
    expect(screen.getByText('Which date would you like to plan?')).toBeTruthy();
  });

  it('keeps actively snoozed Rhythms in the collapsed Snoozed group', async () => {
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
    expect(group?.getAttribute('open')).toBeNull();
    const snoozedGroup = screen.getByText('Snoozed · 1');
    await user.click(snoozedGroup);
    expect(screen.getByRole('heading', { name: 'Bedtime Prayer + Chat' })).toBeTruthy();
    expect(screen.queryByRole('status', { name: /Snoozed/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Expand Bedtime Prayer + Chat' }));
    expect(screen.getByRole('status', { name: /Snoozed/ })).toBeTruthy();
  });

  it('starts Rhythm cards collapsed and keeps the single action footer independent from expansion', async () => {
    const user = userEvent.setup();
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
      revisitDate: '2026-12-17'
    };
    const { container } = renderAhead({
      selected: selection({ thisWeek: [item] }),
      rhythms: [dateNight],
      plans: [plan]
    });

    const card = container.querySelector('.rhythm-card--planning') as HTMLElement;
    const disclosure = within(card).getByRole('button', { name: 'Expand Date Night' });
    expect(disclosure.getAttribute('aria-expanded')).toBe('false');
    expect(within(card).queryByText('Protect time to reconnect.')).toBeNull();
    expect(within(card).queryByText('Fri, Dec 18')).toBeNull();
    expect(within(card).getByRole('button', { name: 'Edit plan for Date Night' })).toBeTruthy();
    expect(card.querySelectorAll('.rhythm-card__planning-actions')).toHaveLength(1);
    expect(within(card).getByRole('button', { name: 'Details for Date Night' })).toBeTruthy();

    await user.click(disclosure);
    expect(within(card).getByRole('button', { name: 'Collapse Date Night' }).getAttribute('aria-expanded'))
      .toBe('true');
    expect(within(card).getByText('Protect time to reconnect.')).toBeTruthy();
    expect(within(card).getByText('Fri, Dec 18')).toBeTruthy();
    expect(within(card).getByText('Choose a place')).toBeTruthy();
    expect(within(card).getByRole('button', { name: 'Edit plan for Date Night' })).toBeTruthy();
    expect(card.querySelectorAll('.rhythm-card__planning-actions')).toHaveLength(1);

    await user.click(within(card).getByRole('button', { name: 'Edit plan for Date Night' }));
    expect(screen.getByRole('dialog', { name: 'Edit plan' })).toBeTruthy();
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

    await user.click(within(card).getByRole('button', { name: `Details for ${title}` }));
    expect(within(card).getByRole('button', { name: `Expand ${title}` }).getAttribute('aria-expanded'))
      .toBe('false');
    await user.click(within(card).getByRole('button', { name: `Expand ${title}` }));

    expect(within(card).getByText('Details stay available after expansion.')).toBeTruthy();
    expect(within(card).getByRole('button', { name: `Show 1 more date for ${title}` })).toBeTruthy();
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

  it('shows a linked-step repair action without repeating the source card', async () => {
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
    expect(screen.getByText('Choose somewhere fun together')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add Spark' })).toBeTruthy();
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
