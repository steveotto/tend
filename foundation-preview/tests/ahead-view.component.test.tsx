import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { AheadView } from '../src/components/AheadView.tsx';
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
  plans = []
}: {
  selected: SurveyAheadSelection;
  rhythms?: readonly RhythmPreview[];
  plans?: readonly PlanningPlan[];
}) {
  return render(
    <AheadView
      selection={selected}
      onOpenDetails={() => undefined}
      onPersonSelect={() => undefined}
      evaluationInstant={new Date('2026-12-13T12:00:00.000Z')}
      localTimeZone="UTC"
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
    expect(screen.getByRole('button', { name: 'Show 1 more date for Date Night' })).toBeTruthy();
    expect(screen.getByText(/Prioritized · through/)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Plan Date Night' }));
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
    expect(screen.getByRole('status', { name: /Snoozed/ })).toBeTruthy();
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

  it('shows a linked-step repair action without repeating the source card', () => {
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
