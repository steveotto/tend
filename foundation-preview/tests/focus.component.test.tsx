import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MouseEvent } from 'react';
import { FocusView } from '../src/components/FocusView.tsx';
import type { FocusBlock, FocusData } from '../src/domain/focus.ts';
import type { RhythmPreview } from '../src/domain/preview-data.ts';
import type { RhythmScoreResult, RhythmScoreSelection } from '../src/domain/rhythm-scoring.ts';
import type { Destination } from '../src/components/AppNavigation.tsx';

afterEach(cleanup);

function block(overrides: Partial<FocusBlock> = {}): FocusBlock {
  return {
    id: 'morning',
    name: 'Custom morning block with a long label',
    localDate: '2026-11-22',
    startsAt: Date.parse('2026-11-22T09:00:00Z'),
    endsAt: Date.parse('2026-11-22T11:30:00Z'),
    rangeLabel: '9:00am–11:30am',
    dateLabel: null,
    rhythms: [],
    calendarEvents: [],
    ...overrides
  };
}

function focusData(overrides: Partial<FocusData> = {}): FocusData {
  return {
    blocks: [
      block(),
      block({
        id: 'lunch',
        name: 'Lunch',
        startsAt: Date.parse('2026-11-22T11:30:00Z'),
        endsAt: Date.parse('2026-11-22T13:30:00Z'),
        rangeLabel: '11:30am–1:30pm',
        rhythms: []
      }),
      block({
        id: 'afternoon',
        name: 'Afternoon',
        startsAt: Date.parse('2026-11-22T13:30:00Z'),
        endsAt: Date.parse('2026-11-22T16:30:00Z'),
        rangeLabel: '1:30pm–4:30pm',
        rhythms: []
      })
    ],
    people: [],
    snoozedRhythmIds: [],
    ...overrides
  };
}

const rhythm: RhythmPreview = {
  id: 'rhythm-morning',
  title: 'Morning walk',
  automation: 'manual',
  status: 'Due today',
  personIds: ['person-a'],
  schedule: { frequency: 'daily' },
  timeOfDay: 'morning'
};

function scoredRhythm(value: number): RhythmScoreSelection {
  const consistencyEvidence = {
    frequency: 'daily' as const,
    windowStartDate: '2026-10-01',
    windowEndDate: '2026-10-27',
    eligibleDueCount: 1,
    completedCount: 1,
    notCompletedCount: 0,
    limitedHistoryDays: null,
    todayIncluded: true,
    occurrences: []
  };
  return {
    kind: 'rhythm-score',
    asOfDate: '2026-10-27',
    timeZone: 'UTC',
    trackingStartDate: '2026-10-01',
    consistency: {
      kind: 'scored',
      score: value,
      exactPercent: value,
      evidence: consistencyEvidence
    },
    onTrack: {
      kind: 'scored',
      score: value,
      evidence: {
        lastQualifyingCompletionDate: '2026-10-27',
        missedOccurrenceCount: 0,
        pointsPerMissedOccurrence: 10,
        deduction: 0,
        occurrences: [],
        repeatedZeroScoreSpans: [],
        scheduleChanges: []
      }
    },
    healthScore: value
  };
}

function renderFocus(
  data: FocusData,
  handlers: Partial<{
    onPersonSelect: (id: string) => void;
    onOpenFoundation: (id: string, openerId: string) => void;
    onOpenCategory: (id: Destination, openerId: string) => void;
    onRhythmHistory: (id: string, event: MouseEvent<HTMLButtonElement>) => void;
    onEditRhythm: (value: RhythmPreview, event: MouseEvent<HTMLButtonElement>) => void;
    onTendRhythm: (id: string, event: MouseEvent<HTMLButtonElement>) => void;
    onUndoRhythm: (id: string) => void;
  }> = {},
  extra: Partial<{
    rhythms: readonly RhythmPreview[];
    undoableRhythmIds: ReadonlySet<string>;
    rhythmScores: ReadonlyMap<string, RhythmScoreResult>;
    evaluationInstant: Date;
  }> = {}
) {
  return render(
    <FocusView
      data={data}
      people={[
        { id: 'person-a', displayName: 'Avery' },
        { id: 'person-b', displayName: 'Morgan' }
      ]}
      rhythms={extra.rhythms ?? [rhythm]}
      foundations={[]}
      rhythmScores={extra.rhythmScores ?? new Map()}
      categoryHealthScores={new Map()}
      undoableRhythmIds={extra.undoableRhythmIds ?? new Set()}
      todayDate="2026-11-22"
      {...(extra.evaluationInstant ? { evaluationInstant: extra.evaluationInstant } : {})}
      timeZone="UTC"
      onPersonSelect={handlers.onPersonSelect ?? (() => undefined)}
      onOpenFoundation={handlers.onOpenFoundation ?? (() => undefined)}
      onOpenCategory={handlers.onOpenCategory ?? (() => undefined)}
      onRhythmHistory={handlers.onRhythmHistory ?? (() => undefined)}
      onEditRhythm={handlers.onEditRhythm ?? (() => undefined)}
      onTendRhythm={handlers.onTendRhythm ?? (() => undefined)}
      onUndoRhythm={handlers.onUndoRhythm ?? (() => undefined)}
    />
  );
}

describe('Focus page', () => {
  it('keeps snoozed Rhythms out of recommendations and reveals their bordered cards on demand', async () => {
    const user = userEvent.setup();
    const snoozedRhythm: RhythmPreview = {
      ...rhythm,
      snoozePeriods: [{
        id: 'focus-snooze',
        startDate: '2026-11-22',
        endDateExclusive: '2026-11-25',
        timeZone: 'UTC',
        startsAt: '2026-11-22T00:00:00.000Z',
        scorePauseStartDate: '2026-11-22'
      }]
    };
    const data = focusData({ snoozedRhythmIds: [rhythm.id] });
    const { container } = renderFocus(data, {}, {
      rhythms: [snoozedRhythm],
      evaluationInstant: new Date('2026-11-22T10:00:00.000Z')
    });

    expect(screen.queryByRole('button', { name: /Morning walk/ })).toBeNull();
    const disclosure = screen.getByRole('button', { name: 'Snoozed · 1' });
    expect(disclosure.getAttribute('aria-expanded')).toBe('false');
    await user.click(disclosure);
    expect(screen.getByText('Morning walk')).toBeTruthy();
    expect(container.querySelector('.today-rhythm-details-dialog--snoozed')).toBeTruthy();
  });

  it('renders the three-block horizon and compact people cards with profile navigation', async () => {
    const user = userEvent.setup();
    const onPersonSelect = vi.fn();
    const onTendRhythm = vi.fn();
    const data = focusData({
      blocks: [
        block({
          rhythms: [{
            rhythmId: rhythm.id,
            personIds: ['person-a'],
            time: Date.parse('2026-11-22T10:15:00Z'),
            healthScore: 44,
            completed: false
          }]
        }),
        block({
          id: 'lunch',
          name: 'Lunch',
          startsAt: Date.parse('2026-11-22T11:30:00Z'),
          endsAt: Date.parse('2026-11-22T13:30:00Z'),
          rangeLabel: '11:30am–1:30pm'
        }),
        block({
          id: 'afternoon',
          name: 'Afternoon',
          startsAt: Date.parse('2026-11-22T13:30:00Z'),
          endsAt: Date.parse('2026-11-22T16:30:00Z'),
          rangeLabel: '1:30pm–4:30pm'
        })
      ],
      people: [{
        personId: 'person-a',
        score: 19.375,
        recencyLabel: 'No connection logged'
      }]
    });

    renderFocus(data, { onPersonSelect, onTendRhythm });

    const focus = screen.getByRole('main', { name: 'Focus' });
    expect(within(focus).getByRole('heading', { name: 'Now' })).toBeTruthy();
    expect(within(focus).getByRole('heading', { name: 'Coming up' })).toBeTruthy();
    expect(within(focus).getByText('Now and the next two blocks. Anytime Rhythms stay on Today.')).toBeTruthy();
    expect(within(focus).getByRole('heading', { name: 'Focus' })).toBeTruthy();
    expect(within(focus).getByText('Custom morning block with a long label')).toBeTruthy();
    expect(within(focus).getByText('11:30am–1:30pm')).toBeTruthy();
    expect(within(focus).getByRole('heading', { name: 'People who need attention' })).toBeTruthy();
    expect(within(focus).getByText('No connection logged')).toBeTruthy();
    expect(within(focus).getByRole('img', { name: 'Person Health 20 out of 100' })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Focus' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Close Focus' })).toBeNull();
    expect(document.activeElement).toBe(within(focus).getByRole('heading', { name: 'Focus' }));

    await user.click(within(focus).getByRole('button', { name: 'Tend Morning walk' }));
    expect(onTendRhythm).toHaveBeenCalledWith(rhythm.id, expect.objectContaining({ type: 'click' }));

    await user.click(within(focus).getByRole('button', {
      name: /Open Avery profile, Person Health 20, No connection logged/
    }));
    expect(onPersonSelect).toHaveBeenCalledWith('person-a');
  });

  it('uses the full-card Rhythm presentation for ordinary, activity, and completed items', async () => {
    const user = userEvent.setup();
    const onTendRhythm = vi.fn();
    const onUndoRhythm = vi.fn();
    const onPersonSelect = vi.fn();
    const onRhythmHistory = vi.fn();
    const ordinary: RhythmPreview = {
      ...rhythm,
      id: 'ordinary-focus-rhythm',
      title: 'Quiet morning',
      description: 'Read for ten minutes.',
      personIds: []
    };
    const run: RhythmPreview = {
      ...rhythm,
      id: 'activity-focus-rhythm',
      title: 'Five kilometre run',
      description: 'Keep an easy pace.',
      personIds: ['person-a'],
      healthLogCapability: 'cardio',
      healthCardioActivityType: 'run',
      healthRunTarget: { distance: 5, unit: 'km' },
      categoryIds: ['health']
    };
    const completed: RhythmPreview = {
      ...rhythm,
      id: 'completed-focus-rhythm',
      title: 'Evening reflection',
      personIds: ['person-a', 'person-b']
    };
    renderFocus(
      focusData({
        blocks: [
          block({
            rhythms: [{
              rhythmId: ordinary.id,
              personIds: [],
              time: Date.parse('2026-11-22T10:15:00Z'),
              healthScore: null,
              completed: false
            }]
          }),
          block({
            id: 'lunch',
            name: 'Lunch',
            rhythms: [{
              rhythmId: run.id,
              personIds: ['person-a'],
              time: Date.parse('2026-11-22T12:15:00Z'),
              healthScore: 86,
              completed: false
            }]
          }),
          block({
            id: 'afternoon',
            name: 'Afternoon',
            rhythms: [{
              rhythmId: completed.id,
              personIds: ['person-a', 'person-b'],
              time: Date.parse('2026-11-22T15:15:00Z'),
              healthScore: 72,
              completed: true
            }]
          })
        ]
      }),
      { onTendRhythm, onUndoRhythm, onPersonSelect, onRhythmHistory },
      {
        rhythms: [ordinary, run, completed],
        undoableRhythmIds: new Set([completed.id]),
        rhythmScores: new Map([[run.id, scoredRhythm(86)], [completed.id, scoredRhythm(72)]])
      }
    );

    const ordinaryCard = screen.getByRole('article', { name: ordinary.title });
    expect(ordinaryCard.classList.contains('today-rhythm-details-dialog--full-card')).toBe(true);
    expect(within(ordinaryCard).getByText(ordinary.description!)).toBeTruthy();
    expect(within(ordinaryCard).getByRole('button', {
      name: /View scores and history for Quiet morning, Health unavailable/
    })).toBeTruthy();
    expect(ordinaryCard.querySelector('.today-rhythm-details__footer')).toBeNull();
    expect(ordinaryCard.querySelector('.today-rhythm-details__association-people')).toBeNull();
    await user.click(within(ordinaryCard).getByRole('button', { name: 'Tend Quiet morning' }));
    expect(onTendRhythm).toHaveBeenCalledWith(ordinary.id, expect.objectContaining({ type: 'click' }));

    const runCard = screen.getByRole('article', { name: run.title });
    expect(runCard.classList.contains('today-rhythm-details-dialog--full-card')).toBe(true);
    expect(within(runCard).getByText('Target · 5 km')).toBeTruthy();
    expect(within(runCard).getByRole('button', {
      name: /View scores and history for Five kilometre run, Health 86 out of 100/
    })).toBeTruthy();
    expect(within(runCard).getByRole('button', { name: 'Start run Five kilometre run' })).toBeTruthy();
    expect(runCard.querySelectorAll('.today-rhythm-details__association-people .rhythm-person-badge'))
      .toHaveLength(1);
    expect(runCard.querySelector('.today-rhythm-details__footer')).toBeNull();
    await user.click(within(runCard).getByRole('button', { name: 'Open synthetic profile for Avery' }));
    expect(onPersonSelect).toHaveBeenCalledWith('person-a');
    await user.click(within(runCard).getByRole('button', {
      name: /View scores and history for Five kilometre run/
    }));
    expect(onRhythmHistory).toHaveBeenCalledWith(run.id, expect.objectContaining({ type: 'click' }));
    expect(onTendRhythm).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: /Evening reflection, Tended/ }));
    const completedCard = screen.getByRole('article', { name: completed.title });
    expect(completedCard.classList.contains('today-rhythm-details-dialog--full-card')).toBe(true);
    expect(completedCard.querySelector('.today-rhythm-details__footer')).toBeNull();
    expect(completedCard.querySelectorAll('.today-rhythm-details__association-people .rhythm-person-badge'))
      .toHaveLength(2);
    expect(within(completedCard).getByRole('button', { name: 'Tended Evening reflection' }).hasAttribute('disabled'))
      .toBe(true);
    expect(within(completedCard).getByRole('button', {
      name: 'Undo completion for Evening reflection'
    })).toBeTruthy();
    expect(onUndoRhythm).not.toHaveBeenCalled();
  });

  it('omits the Sleep block while retaining full-card presentation for prayer Rhythms', () => {
    const sleepRhythm: RhythmPreview = {
      ...rhythm,
      id: 'sleep-rhythm',
      title: 'Sleep meditation'
    };
    const prayerRhythm: RhythmPreview = {
      ...rhythm,
      id: 'bedtime-prayer',
      title: 'Bedtime Prayer + Chat',
      categoryIds: ['faith'],
      timeOfDay: 'evening'
    };
    const data = focusData({
      blocks: [
        block({
          id: 'sleep',
          name: 'Sleep',
          rangeLabel: '10:00pm–4:00am',
          dateLabel: 'Overnight · into tomorrow',
          rhythms: [{
            rhythmId: sleepRhythm.id,
            personIds: [],
            time: Date.parse('2026-11-22T23:00:00Z'),
            healthScore: null,
            completed: false
          }]
        }),
        block({
          id: 'morning',
          name: 'Morning',
          rhythms: [{
            rhythmId: prayerRhythm.id,
            personIds: [],
            time: Date.parse('2026-11-22T09:15:00Z'),
            healthScore: null,
            completed: false
          }]
        }),
        block({ id: 'lunch', name: 'Lunch' })
      ]
    });

    renderFocus(data, {}, { rhythms: [sleepRhythm, prayerRhythm] });

    expect(screen.queryByRole('heading', { name: 'Sleep' })).toBeNull();
    expect(screen.queryByText('10:00pm–4:00am')).toBeNull();
    expect(screen.queryByText('Overnight · into tomorrow')).toBeNull();
    const prayerCard = screen.getByRole('article', { name: prayerRhythm.title });
    expect(prayerCard.classList.contains('today-rhythm-details-dialog--full-card')).toBe(true);
    expect(prayerCard.querySelector('.today-rhythm-details__footer')).toBeNull();
    expect(prayerCard.querySelector('.rhythm-metadata-schedule-group')).toBeNull();
  });

  it('keeps completed rows expandable and routes Undo through the shared Rhythm action', async () => {
    const user = userEvent.setup();
    const onUndoRhythm = vi.fn();
    renderFocus(
      focusData({
        blocks: [
          block({
            rhythms: [{
              rhythmId: rhythm.id,
              personIds: ['person-a'],
              time: Date.parse('2026-11-22T10:15:00Z'),
              healthScore: null,
              completed: true
            }]
          }),
          block({ id: 'lunch', name: 'Lunch' }),
          block({ id: 'afternoon', name: 'Afternoon' })
        ]
      }),
      { onUndoRhythm },
      { undoableRhythmIds: new Set([rhythm.id]) }
    );

    const row = screen.getByRole('button', { name: /Morning walk, Tended today/ });
    await user.click(row);
    await user.click(screen.getByRole('button', { name: 'Undo completion for Morning walk' }));
    expect(onUndoRhythm).toHaveBeenCalledWith(rhythm.id);
  });

  it('omits Rhythm schedule and last-tended footers without adding an Overdue section', () => {
    const eveningRhythm: RhythmPreview = {
      id: 'daily-connection',
      title: 'Daily connection',
      automation: 'manual',
      status: 'Due today',
      timeLabel: 'Evening',
      schedule: { frequency: 'daily' },
      completionHistory: [{ id: 'dated-completion', effectiveDate: '2020-10-20' }]
    };
    const neverTendedRhythm: RhythmPreview = {
      ...eveningRhythm,
      id: 'never-tended-evening',
      title: 'Evening question',
      completionHistory: []
    };
    const rhythms = [eveningRhythm, neverTendedRhythm];
    renderFocus(
      focusData({
        blocks: [
          block({
            id: 'early-morning',
            name: 'Early morning',
            rhythms: rhythms.map(rhythmItem => ({
              rhythmId: rhythmItem.id,
              personIds: [],
              time: Date.parse('2026-11-22T06:55:00Z'),
              healthScore: null,
              completed: false
            }))
          }),
          block({ id: 'morning', name: 'Morning' }),
          block({ id: 'lunch', name: 'Lunch' })
        ]
      }),
      {},
      { rhythms }
    );

    for (const item of [eveningRhythm, neverTendedRhythm]) {
      const focusCard = screen.getByRole('article', { name: item.title });
      expect(focusCard.closest('.focus-horizon')).toBeTruthy();
      expect(focusCard.classList.contains('today-rhythm-details-dialog--full-card')).toBe(true);
      expect(focusCard.querySelector('.today-rhythm-details__footer')).toBeNull();
      expect(focusCard.querySelector('.rhythm-metadata-schedule-group')).toBeNull();
      expect(focusCard.querySelector('.rhythm-metadata-status')).toBeNull();
    }

    expect(screen.queryByRole('heading', { name: 'Overdue' })).toBeNull();
    expect(eveningRhythm.timeOfDay).toBeUndefined();
    expect(eveningRhythm.timeLabel).toBe('Evening');
  });

  it('keeps guided activity actions available through the shared Focus Rhythm card', async () => {
    const user = userEvent.setup();
    const onTendRhythm = vi.fn();
    const stretchRhythm: RhythmPreview = {
      ...rhythm,
      id: 'guided-stretch',
      title: 'Daily stretches',
      healthLogCapability: 'flexibility',
      categoryIds: ['health'],
      timeOfDay: 'evening'
    };
    renderFocus(
      focusData({
        blocks: [
          block({
            rhythms: [{
              rhythmId: stretchRhythm.id,
              personIds: [],
              time: Date.parse('2026-11-22T10:15:00Z'),
              healthScore: 40,
              completed: false
            }]
          }),
          block({ id: 'lunch', name: 'Lunch' }),
          block({ id: 'afternoon', name: 'Afternoon' })
        ]
      }),
      { onTendRhythm },
      { rhythms: [stretchRhythm] }
    );

    await user.click(screen.getByRole('button', { name: 'Start stretch routine Daily stretches' }));
    expect(onTendRhythm).toHaveBeenCalledWith(
      stretchRhythm.id,
      expect.objectContaining({ type: 'click' })
    );
  });

  it('remains open as a page on Escape', async () => {
    const user = userEvent.setup();
    renderFocus(focusData());
    const focus = screen.getByRole('main', { name: 'Focus' });
    await user.keyboard('{Escape}');
    expect(screen.getByRole('main', { name: 'Focus' })).toBe(focus);
    expect(screen.queryByRole('dialog', { name: 'Focus' })).toBeNull();
  });
});
