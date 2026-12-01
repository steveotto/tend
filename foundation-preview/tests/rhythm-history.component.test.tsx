import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RhythmDetailsDialog } from '../src/components/RhythmDetailsDialog.tsx';
import {
  RhythmActivityMetadata,
  StrengthRhythmMetadataProvider
} from '../src/components/StrengthRhythmMetadata.tsx';
import { RhythmHealthScoringDetails } from '../src/components/RhythmHealthScoringDetails.tsx';
import { HealthScoreMeter, RhythmHistoryView } from '../src/components/RhythmHistoryView.tsx';
import { RhythmMetadata } from '../src/components/RhythmMetadata.tsx';
import {
  formatRhythmSeasonDateRange,
  RhythmSeasonCard
} from '../src/components/RhythmSeasonCard.tsx';
import { RhythmScoreCircle } from '../src/components/RhythmScoreCircle.tsx';
import {
  dailyRhythmScoreExample,
  calculateBlendedHealth,
  prepareCompletionHistory,
  prepareDailyCompletionCounts,
  prepareRhythmScoreExample,
  resolveSeedCompletionRecords,
  rhythmScoreExampleFor,
  unavailableRhythmScoreExample
} from '../src/domain/rhythm-history.ts';
import { scoreTone } from '../src/domain/score-tone.ts';
import { foundationCatalogue, marriageRhythms, syntheticPeople, todayRhythms } from '../src/domain/preview-data.ts';
import type { RhythmPreview } from '../src/domain/preview-data.ts';
import type { DatedRhythmCompletion } from '../src/domain/rhythm-completion.ts';
import { addCalendarDays, localDateInTimeZone } from '../src/domain/rhythm-scoring.ts';
import type { RhythmSchedule, RhythmWeekday } from '../src/domain/rhythm-schedule.ts';
import {
  createRhythmSeason,
  createUnknownRhythmSeason,
  rhythmSeasonPaletteAssignments,
  rhythmSeasonPaletteForOrdinal
} from '../src/domain/rhythm-seasons.ts';
import { localDateString } from '../src/domain/money-goals.ts';
import { formatRhythmSchedule } from '../src/domain/rhythm-schedule.ts';
import type { ScoredConsistencyMetric, ScoredOnTrackMetric } from '../src/domain/rhythm-scoring.ts';
import { createStrengthData } from '../src/domain/strength.ts';
import type { StrengthSavedWorkout, StrengthWorkoutLog } from '../src/domain/strength.ts';
import {
  latestOnTrackHistoryEntries,
  onTrackHistoryDisplayEntries,
  recentOnTrackHistoryEntries,
  ON_TRACK_SCORE_HISTORY_DISPLAY_LIMIT
} from '../src/domain/rhythm-score-presentation.ts';
import { historyButtonName } from './history-button-name.ts';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const connection = marriageRhythms.find(rhythm => rhythm.id === 'sample-marriage-connection')!;
const todayConnection = todayRhythms.find(rhythm => rhythm.id === 'sample-connect')!;

function savedRecord(id: string, effectiveDate: string, localTime: string, memory?: string): DatedRhythmCompletion {
  return {
    id,
    rhythmId: todayConnection.id,
    effectiveDate,
    localTime,
    timeZone: 'UTC',
    completedAt: `${effectiveDate}T${localTime}:00.000Z`,
    recordedAt: '2026-10-22T11:00:00.000Z',
    ...(memory === undefined ? {} : { memory })
  };
}

function expandSeasons(history: HTMLElement): void {
  const toggle = within(history).getByRole('button', { name: /^(Show|Hide) Seasons$/ });
  if (toggle.getAttribute('aria-expanded') !== 'true') fireEvent.click(toggle);
}

function seasonDateLabel(value: string): string {
  return new Date(`${value}T12:00:00`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
}

function scoredTodayFixture() {
  const asOfDate = localDateInTimeZone(new Date(), 'UTC');
  const trackingStartDate = addCalendarDays(asOfDate, -30);
  const schedule = { frequency: 'daily' as const };
  const scoring = {
    trackingStartDate,
    timeZone: 'UTC',
    scheduleHistory: [createRhythmSeason('history-fixture', trackingStartDate, schedule, 'anytime')]
  };
  const records = Array.from({ length: 30 }, (_, index) => ({
    date: addCalendarDays(trackingStartDate, index)
  }))
    .filter((_, index) => index >= 4 && index <= 26)
    .map(({ date }, index) => ({
      ...savedRecord(`scored-${index}`, date, '12:00'),
      recordedAt: `${date}T12:01:00.000Z`
    }));
  return {
    rhythm: {
      ...todayConnection,
      schedule,
      createdLocalDate: trackingStartDate,
      createdTimeZone: 'UTC',
      scoring,
      completionHistory: []
    },
    records
  };
}

function rhythmForSchedule(schedule: RhythmSchedule, trackingStartDate: string) {
  return {
    ...todayConnection,
    id: `score-fixture-${schedule.frequency}-${trackingStartDate}`,
    schedule,
    createdLocalDate: trackingStartDate,
    createdTimeZone: 'UTC',
    scoring: {
      trackingStartDate,
      timeZone: 'UTC',
      scheduleHistory: [createRhythmSeason('history-fixture', trackingStartDate, schedule)]
    },
    completionHistory: []
  };
}

function shortTestDate(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function longTestDate(date: string): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric'
  });
}

async function openRhythmScoringDetails(user: ReturnType<typeof userEvent.setup>): Promise<HTMLElement> {
  await user.click(screen.getByRole('button', { name: 'Show Consistency and On Track score details' }));
  const dialog = screen.getByRole('dialog', { name: 'Rhythm Health details' });
  await user.click(within(dialog).getByRole('button', { name: 'How this Rhythm was scored' }));
  await user.click(within(dialog).getByRole('button', { name: 'How this Rhythm contributes' }));
  return dialog;
}

function isDatedRecord(record: DatedRhythmCompletion | import('../src/domain/rhythm-completion.ts').RhythmCompletionRecord): record is DatedRhythmCompletion {
  return Boolean(record.localTime && record.timeZone && record.completedAt && record.recordedAt);
}

function EditableHistoryHarness() {
  const [records, setRecords] = useState([
    savedRecord('editable-newer', '2026-10-21', '10:10'),
    savedRecord('editable-older', '2026-10-19', '09:15', 'A long memory\nthat preserves its line break.')
  ]);
  return (
    <RhythmHistoryView
      rhythm={todayConnection}
      datedCompletions={records}
      completionHistoryAvailable
      onUpdateCompletion={record => {
        if (!isDatedRecord(record)) {
          return 'A complete time is required in this fixture.';
        }
        setRecords(current => current.map(item => item.id === record.id ? record : item));
        return null;
      }}
      onDeleteCompletion={id => {
        setRecords(current => current.filter(item => item.id !== id));
        return null;
      }}
    />
  );
}

describe('shared Rhythm history', () => {
  it('shows the selected Rhythm and omits Health & Fitness associations unsupported by Rhythm scoring', async () => {
    const user = userEvent.setup();
    const rhythm = {
      ...todayConnection,
      id: 'health-rollup-rhythm',
      title: 'Move outside',
      primaryFoundationId: 'health-cardio',
      secondaryFoundationIds: ['health-weight'],
      categoryIds: ['health'] as const
    };
    const cardioRhythm = {
      ...rhythm,
      id: 'cardio-linked-rhythm',
      title: 'Cardio intervals',
      primaryFoundationId: 'health-cardio',
      secondaryFoundationIds: []
    };
    const weightRhythm = {
      ...rhythm,
      id: 'weight-linked-rhythm',
      title: 'Weekly weigh-in',
      primaryFoundationId: 'health-weight',
      secondaryFoundationIds: []
    };
    const unrelatedRhythm = {
      ...rhythm,
      id: 'unrelated-rhythm',
      title: 'Date night',
      primaryFoundationId: 'connection',
      secondaryFoundationIds: [],
      categoryIds: ['marriage'] as const
    };
    render(
      <RhythmHistoryView
        rhythm={rhythm}
        foundations={foundationCatalogue}
        relatedRhythms={[cardioRhythm, weightRhythm, unrelatedRhythm]}
      />
    );

    expect(screen.queryByText(/Calculated from saved completion records/)).toBeNull();
    const rhythmDetailsCard = within(screen.getByRole('region', {
      name: `History for ${rhythm.title}`
    })).getByRole('article', { name: rhythm.title });
    expect(within(rhythmDetailsCard).getByRole('heading', { name: rhythm.title, level: 3 })).toBeTruthy();
    expect(within(rhythmDetailsCard).queryByText('Rhythm', { exact: true })).toBeNull();
    expect(rhythmDetailsCard.querySelector('.rhythm-history-view__association-summary')).toBeNull();
    expect(rhythmDetailsCard.querySelector('.today-rhythm-details__association-category-group')).toBeTruthy();
    expect(within(rhythmDetailsCard).queryByRole('button', { name: /Tend|Log|Tended|View scores/ })).toBeNull();
    await openRhythmScoringDetails(user);
    const dialog = screen.getByRole('dialog', { name: 'Rhythm Health details' });
    expect(within(dialog).getByRole('heading', { name: 'Overall Health', level: 4 })).toBeTruthy();
    expect(within(dialog).getByRole('heading', { name: 'Categories' })).toBeTruthy();
    expect(within(dialog).getByRole('heading', { name: 'Foundations' })).toBeTruthy();
    expect(within(dialog).getByRole('heading', { name: 'Rhythm' })).toBeTruthy();
    expect(within(dialog).getByRole('group', {
      name: 'Rhythm identity: Move outside, Daily · Evening'
    })).toBeTruthy();
    expect(within(dialog).queryByText('Cardio')).toBeNull();
    expect(within(dialog).queryByText('Weight')).toBeNull();
    expect(within(dialog).queryByText('Health & Fitness')).toBeNull();
    expect(within(dialog).queryByText('Date night')).toBeNull();
    expect(within(dialog).getByText('No linked Foundations contribute to scoring.')).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: /Next / })).toBeNull();
    expect(within(dialog).queryByRole('button', { name: /Previous / })).toBeNull();
  });

  it('uses the shared summary card content and edit action without duplicate card controls', async () => {
    const user = userEvent.setup();
    const title = 'A Long Rhythm Title That Wraps Without Colliding With the Edit Button';
    const rhythm = {
      ...connection,
      title,
      categoryIds: ['marriage', 'faith'] as const,
      description: '',
      automation: 'external' as const
    };
    const onEditRhythm = vi.fn();
    render(
      <RhythmHistoryView
        rhythm={rhythm}
        people={syntheticPeople.slice(0, 2)}
        foundations={foundationCatalogue}
        onPersonSelect={() => undefined}
        onEditRhythm={onEditRhythm}
        onClose={() => undefined}
      />
    );

    const history = screen.getByRole('region', { name: `History for ${title}` });
    const card = within(history).getByRole('article', { name: title });
    expect(within(card).getByRole('heading', { name: title, level: 3 })).toBeTruthy();
    expect(within(card).queryByText('Rhythm', { exact: true })).toBeNull();
    expect(within(card).queryByText(/edit rhythm description/i)).toBeNull();
    expect(within(card).getByText('Automated at bank')).toBeTruthy();
    expect(within(card).getByRole('group', {
      name: `People, categories, and Foundations associated with ${title}`
    })).toBeTruthy();
    expect(within(card).getByText('5 times a week')).toBeTruthy();
    expect(within(card).queryByRole('button', { name: /Tend|Log|Tended|View scores/ })).toBeNull();
    expect(within(history).queryByRole('button', { name: `Edit ${title}` })).toBe(card.querySelector('button'));
    const headerActions = within(history.querySelector('.rhythm-history-view__header-actions')!);
    expect(headerActions.getByRole('button', { name: 'Close details' })).toBeTruthy();
    expect(headerActions.queryByRole('button', { name: `Edit ${title}` })).toBeNull();

    await user.click(within(card).getByRole('button', { name: `Edit ${title}` }));
    expect(onEditRhythm).toHaveBeenCalledOnce();
  });

  it('orders history before Seasons and Logged moments, with the correct accessible Season Undo action', async () => {
    const user = userEvent.setup();
    const fixture = scoredTodayFixture();
    const rhythm = {
      ...fixture.rhythm,
      title: 'A Long Rhythm Title That Must Wrap Without Colliding With Header Actions'
    };
    const onUndoSeasonDeletion = vi.fn(() => null);
    function SeasonUndoHarness() {
      const [undoAvailable, setUndoAvailable] = useState(true);
      return (
        <RhythmHistoryView
          rhythm={rhythm}
          onClose={() => undefined}
          seasonRangeUndo={undoAvailable ? { rhythmId: rhythm.id } : null}
          onUndoSeasonRange={() => {
            setUndoAvailable(false);
            return null;
          }}
          onUndoSeasonDeletion={onUndoSeasonDeletion}
        />
      );
    }

    render(<SeasonUndoHarness />);
    const history = screen.getByRole('region', { name: `History for ${rhythm.title}` });
    const body = history.querySelector('.rhythm-history-view__body')!;
    const orderedSections = [
      body.querySelector('.rhythm-card--details-summary'),
      body.querySelector('.rhythm-history-view__score-section'),
      body.querySelector('.rhythm-history-view__completions'),
      body.querySelector('.rhythm-history-view__seasons'),
      body.querySelector('.rhythm-history-view__logged-moments')
    ];
    const childOrder = [...body.children];
    expect(orderedSections.every(section => section !== null)).toBe(true);
    expect(orderedSections.map(section => childOrder.indexOf(section!)))
      .toEqual([...orderedSections.map(section => childOrder.indexOf(section!))].sort((a, b) => a - b));

    const header = history.querySelector('.rhythm-history-view__rhythm-header') as HTMLElement;
    const actions = header.querySelector('.rhythm-history-view__header-actions')!;
    expect([...actions.querySelectorAll('button')].map(button => button.getAttribute('aria-label')))
      .toEqual(['Undo season change', 'Close details']);
    expect(header.querySelector('.rhythm-history-view__undo-announcement')?.textContent)
      .toContain('A Season change was saved. You can undo it.');
    expect(header.querySelector('.rhythm-history-view__season-undo')).toBeNull();
    expect(within(header).getByRole('heading', { name: rhythm.title, level: 3 })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Undo season change' }));
    expect(onUndoSeasonDeletion).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Undo season change' })).toBeNull();
    expect(header.querySelector('.rhythm-history-view__undo-announcement')?.textContent)
      .toContain('Season change undone.');
  });

  it('selects the latest five chronological On Track history entries, including Today when present', () => {
    const makeEntries = (count: number) => Array.from({ length: count }, (_, index) => ({
      kind: 'occurrence' as const,
      key: `entry-${index + 1}`,
      date: `2026-01-${String(index + 1).padStart(2, '0')}`,
      status: index === count - 1 ? 'today' as const : 'missed' as const,
      score: Math.max(0, 100 - (index + 1) * 10)
    }));

    const fewer = makeEntries(4);
    const exactlyFive = makeEntries(5);
    const more = makeEntries(10);

    expect(latestOnTrackHistoryEntries(fewer, ON_TRACK_SCORE_HISTORY_DISPLAY_LIMIT)).toEqual(fewer);
    expect(latestOnTrackHistoryEntries(exactlyFive, ON_TRACK_SCORE_HISTORY_DISPLAY_LIMIT)).toEqual(exactlyFive);
    expect(latestOnTrackHistoryEntries(more, ON_TRACK_SCORE_HISTORY_DISPLAY_LIMIT)).toEqual(more.slice(-5));
    expect(latestOnTrackHistoryEntries(more, ON_TRACK_SCORE_HISTORY_DISPLAY_LIMIT).map(entry =>
      entry.kind === 'zero-score-span' ? entry.startDate : entry.date
    ))
      .toEqual(['2026-01-06', '2026-01-07', '2026-01-08', '2026-01-09', '2026-01-10']);
    const newest = latestOnTrackHistoryEntries(more, ON_TRACK_SCORE_HISTORY_DISPLAY_LIMIT).at(-1);
    expect(newest?.kind === 'occurrence' ? newest.status : undefined).toBe('today');
  });

  it('filters Recent history by the inclusive local 30-day window before limiting and clips grouped spans', () => {
    const entries = [
      { kind: 'occurrence' as const, key: 'outside', date: '2026-02-28', status: 'missed' as const, score: 0 },
      { kind: 'zero-score-span' as const, key: 'span', startDate: '2026-02-27', endDate: '2026-03-04', occurrenceCount: 4, recentOccurrenceDates: ['2026-02-28', '2026-03-01', '2026-03-03', '2026-03-04'], score: 0 as const },
      { kind: 'occurrence' as const, key: 'boundary', date: '2026-03-01', status: 'missed' as const, score: 0 },
      { kind: 'occurrence' as const, key: 'as-of', date: '2026-03-30', status: 'today' as const, score: 0 },
      { kind: 'occurrence' as const, key: 'future', date: '2026-03-31', status: 'missed' as const, score: 0 }
    ];
    const recent = recentOnTrackHistoryEntries(entries, '2026-03-30');

    expect(recent.map(entry => entry.key)).toEqual(['boundary', 'span', 'as-of']);
    expect(recent.find(entry => entry.kind === 'zero-score-span')).toMatchObject({
      startDate: '2026-03-01',
      endDate: '2026-03-04',
      occurrenceCount: 3
    });
    expect(latestOnTrackHistoryEntries(recent, ON_TRACK_SCORE_HISTORY_DISPLAY_LIMIT)).toEqual(recent);
    expect(recentOnTrackHistoryEntries(entries.filter(entry => entry.key === 'outside'), '2026-03-30')).toEqual([]);
  });

  it('shows an empty recent scope and preserves older entries in Full history', () => {
    const asOfDate = '2026-03-30';
    const consistency: ScoredConsistencyMetric = {
      kind: 'scored',
      score: 80,
      exactPercent: 80,
      evidence: {
        frequency: 'daily',
        windowStartDate: '2026-03-01',
        windowEndDate: '2026-03-29',
        eligibleDueCount: 29,
        completedCount: 23,
        notCompletedCount: 6,
        limitedHistoryDays: null,
        todayIncluded: false,
        occurrences: []
      }
    };
    const onTrack: ScoredOnTrackMetric = {
      kind: 'scored',
      score: 90,
      evidence: {
        lastQualifyingCompletionDate: '2026-02-01',
        missedOccurrenceCount: 1,
        pointsPerMissedOccurrence: 10,
        deduction: 10,
        occurrences: [{ date: '2026-02-01', status: 'missed', score: 90 }],
        repeatedZeroScoreSpans: [],
        scheduleChanges: []
      }
    };
    render(
      <RhythmHealthScoringDetails
        id="recent-history-empty-fixture"
        consistency={consistency}
        onTrack={onTrack}
        healthScore={82.5}
        schedule={{ frequency: 'daily' }}
        asOfDate={asOfDate}
        createdOnTrackScore={null}
        formatDate={shortTestDate}
      />
    );

    const timeline = screen.getByRole('list', { name: 'On Track score changes' });
    const recentScope = screen.getByText('Last 30 days', {
      selector: '.rhythm-health-scoring-card__history-count'
    });
    expect(recentScope.textContent).toBe('Last 30 days');
    expect(within(timeline).queryAllByRole('listitem')).toHaveLength(0);
    expect(screen.getByRole('status').textContent).toBe('No score history in the last 30 days.');
    expect(screen.getByRole('button', { name: 'Show full history' })).toBeTruthy();
    expect(recentScope.closest('section')?.querySelector('.rhythm-health-scoring-card__note')).toBeNull();
    expect(screen.getByRole('region', { name: 'Consistency scoring evidence' })
      .querySelector('.rhythm-health-scoring-card__note')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Show full history' }));
    expect(screen.getByRole('button', { name: 'Show recent history' })).toBeTruthy();
    expect(within(timeline).getByRole('listitem').textContent).toContain('Feb 1');
    expect(screen.queryByText('No score history in the last 30 days.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show recent history' }));
    expect(within(timeline).queryAllByRole('listitem')).toHaveLength(0);
    expect(screen.getByText('No score history in the last 30 days.')).toBeTruthy();
  });

  it('adds a Created history entry only from a reliable date and preserves an unavailable creation score', () => {
    const evidence = {
      lastQualifyingCompletionDate: null,
      missedOccurrenceCount: 0,
      pointsPerMissedOccurrence: 10 as const,
      deduction: 0,
      occurrences: [{ date: '2026-01-10', status: 'today' as const, score: 100 }],
      repeatedZeroScoreSpans: [],
      scheduleChanges: []
    };
    expect(onTrackHistoryDisplayEntries(evidence).some(entry => entry.kind === 'created')).toBe(false);
    expect(onTrackHistoryDisplayEntries(evidence, '2026-01-09', null)[0]).toMatchObject({
      kind: 'created',
      date: '2026-01-09',
      score: null
    });
  });

  it('formats Season date ranges compactly while retaining full accessible dates', () => {
    expect(formatRhythmSeasonDateRange('2026-09-01', '2026-10-16')).toEqual({
      display: 'Sep 1 – Oct 16, 2026',
      accessible: 'Sep 1, 2026 – Oct 16, 2026'
    });
    expect(formatRhythmSeasonDateRange('2026-10-17', '2026-10-20')).toEqual({
      display: 'Oct 17 – Oct 20, 2026',
      accessible: 'Oct 17, 2026 – Oct 20, 2026'
    });
    expect(formatRhythmSeasonDateRange('2025-12-01', '2026-01-31')).toEqual({
      display: 'Dec 1, 2025 – Jan 31, 2026',
      accessible: 'Dec 1, 2025 – Jan 31, 2026'
    });
    expect(formatRhythmSeasonDateRange('2026-10-25', undefined, 'Present')).toEqual({
      display: 'Oct 25, 2026 – Present',
      accessible: 'Oct 25, 2026 – Present'
    });
    expect(formatRhythmSeasonDateRange(undefined, '2026-10-16')).toEqual({
      display: 'Start unknown – Oct 16, 2026',
      accessible: 'Start date not recorded – Oct 16, 2026'
    });
  });

  it('shortens missing Season metadata visibly and keeps the complete labels accessible', () => {
    render(
      <RhythmSeasonCard
        seasonKind="unknown"
        paletteToken="clay"
        seasonId="unknown-season"
        title="Earlier schedule needs details"
        dateRange={{ endDate: '2026-10-19' }}
        timeLabel="Time of day not recorded"
        scheduleLabel="Schedule details unavailable."
      />
    );
    const card = screen.getByRole('article', { name: 'Earlier schedule needs details' });
    const timeframe = card.querySelector('.rhythm-history-view__season-card-timeframe')!;
    const metadata = card.querySelector('.rhythm-history-view__season-card-metadata')!;
    expect(timeframe.textContent).toBe('Start unknown – Oct 19, 2026');
    expect(timeframe.getAttribute('aria-label')).toBe('Start date not recorded – Oct 19, 2026');
    expect(metadata.textContent).toContain('Time unknown');
    expect(metadata.querySelector('[aria-label="Time of day not recorded"]')).toBeTruthy();
  });

  it('shows a collapsed single known Season without an Earlier heading or timeline', () => {
    const startDate = localDateInTimeZone(new Date(), 'UTC');
    const schedule = { frequency: 'daily' as const };
    const season = createRhythmSeason(todayConnection.id, startDate, schedule);
    render(
      <RhythmHistoryView
        rhythm={{
          ...todayConnection,
          schedule,
          completionHistory: [],
          scoring: {
            trackingStartDate: startDate,
            timeZone: 'UTC',
            scheduleHistory: [season]
          }
        }}
      />
    );
    const history = screen.getByRole('region', { name: `History for ${todayConnection.title}` });
    expect(within(history).getByText('1 season')).toBeTruthy();
    expect(within(history).queryByRole('button', { name: 'Add a Season' })).toBeNull();
    expect(within(history).getByRole('button', { name: 'Show Seasons' }).getAttribute('aria-expanded'))
      .toBe('false');
    expect(within(history).queryByRole('heading', { name: 'Daily' })).toBeNull();
    expect(within(history).getByRole('button', { name: 'Show Seasons explanation' }).getAttribute('aria-expanded'))
      .toBe('false');
    expandSeasons(history);
    expect(within(history).getByRole('heading', { name: 'Daily' })).toBeTruthy();
    expect(within(history).queryByRole('heading', { name: 'Earlier Seasons' })).toBeNull();
    expect(within(history).queryByRole('group', { name: /schedule history timeline/i })).toBeNull();

    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    fireEvent.click(within(history).getByRole('button', { name: 'Show Seasons explanation' }));
    expect(within(history).getByRole('heading', { name: 'Daily' })).toBeTruthy();
    const card = within(history).getByRole('heading', { name: 'Daily' }).closest('article')!;
    expect(card.querySelector('.rhythm-history-view__season-card-timeframe')?.textContent)
      .toBe(`${seasonDateLabel(startDate)} – Present`);
    expect(card.querySelector('.rhythm-history-view__season-date-range')).toBeNull();
    expect(within(history).queryByRole('heading', { name: 'Earlier Seasons' })).toBeNull();
    expect(within(history).queryByRole('group', { name: /schedule history timeline/i })).toBeNull();
    expect(setItem).not.toHaveBeenCalled();
    setItem.mockRestore();
  });

  it('defaults a display-only current Season to the earliest dated log', async () => {
    const user = userEvent.setup();
    const schedule = { frequency: 'daily' as const };
    const onChooseSchedule = vi.fn();
    const onEditSeason = vi.fn(() => null);
    render(
      <RhythmHistoryView
        rhythm={{ ...todayConnection, schedule }}
        onChooseSchedule={onChooseSchedule}
        onEditSeason={onEditSeason}
      />
    );
    const history = screen.getByRole('region', { name: `History for ${todayConnection.title}` });
    expect(within(history).getByText('1 season')).toBeTruthy();
    expandSeasons(history);
    await user.click(within(history).getByRole('button', { name: 'Show Seasons explanation' }));
    expect(within(history).getByRole('heading', { name: 'Daily' })).toBeTruthy();
    expect(within(history).getByText('Start unknown – Present')).toBeTruthy();
    expect(within(history).getByRole('button', { name: 'Edit Daily' })).toBeTruthy();
    const opener = within(history).getByRole('button', { name: 'Edit Daily' });
    await user.click(opener);
    const editor = screen.getByRole('dialog', { name: 'Edit season' });
    expect(within(editor).getByRole('combobox', { name: /^Frequency:/ }).textContent).toContain('Daily');
    const startDate = within(editor).getByLabelText('Starting date');
    expect(startDate).toHaveProperty('value', '2026-10-17');
    await user.click(within(editor).getByRole('button', { name: 'Starting date help' }));
    expect(screen.getByRole('dialog', { name: 'Starting date' }).textContent)
      .toContain('Starting date defaults to the earliest logged moment, or today if there are no logs.');
    await user.click(screen.getByRole('button', { name: 'Close starting date help' }));
    expect(onChooseSchedule).not.toHaveBeenCalled();
    fireEvent(editor, new Event('cancel', { cancelable: true }));
    expect(screen.queryByRole('dialog', { name: 'Edit season' })).toBeNull();
    expect(document.activeElement).toBe(opener);
    expect(onEditSeason).not.toHaveBeenCalled();
  });

  it('defaults a display-only current Season to today when there are no dated logs', async () => {
    const user = userEvent.setup();
    const schedule = { frequency: 'daily' as const };
    const rhythm = {
      ...todayConnection,
      schedule,
      completionHistory: [],
      scoring: { trackingStartDate: '2026-10-01', timeZone: 'UTC', scheduleHistory: [] }
    };
    render(<RhythmHistoryView rhythm={rhythm} onEditSeason={() => null} />);
    const history = screen.getByRole('region', { name: `History for ${todayConnection.title}` });
    expandSeasons(history);
    await user.click(within(history).getByRole('button', { name: 'Show Seasons explanation' }));
    await user.click(within(history).getByRole('button', { name: 'Edit Daily' }));

    expect(screen.getByLabelText('Starting date'))
      .toHaveProperty('value', localDateInTimeZone(new Date(), 'UTC'));
  });

  it('collapses Season content by default and keeps its disclosure state through rerenders', async () => {
    const user = userEvent.setup();
    const startDate = localDateInTimeZone(new Date(), 'UTC');
    const schedule = { frequency: 'daily' as const };
    const season = createRhythmSeason(todayConnection.id, startDate, schedule);
    const onEditSeason = vi.fn(() => null);
    const { rerender } = render(
      <RhythmHistoryView
        rhythm={{
          ...todayConnection,
          schedule,
          completionHistory: [],
          scoring: { trackingStartDate: startDate, timeZone: 'UTC', scheduleHistory: [season] }
        }}
        onEditSeason={onEditSeason}
      />
    );
    const history = screen.getByRole('region', { name: `History for ${todayConnection.title}` });
    const header = within(history).getByRole('heading', { name: 'Seasons' }).parentElement!;
    expect(header.querySelector('.rhythm-history-view__seasons-count')?.textContent).toBe('1 season');
    const toggle = within(header).getByRole('button', { name: 'Show Seasons' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.getAttribute('aria-controls')).toBeTruthy();
    expect(toggle.querySelector('svg path')?.getAttribute('d')).toBe('m3 6 5 5 5-5');
    const content = document.getElementById(toggle.getAttribute('aria-controls')!)!;
    expect(content.hidden).toBe(true);
    expect(within(history).queryByRole('button', { name: 'Add a Season' })).toBeNull();
    expect(within(history).queryByRole('heading', { name: 'Daily' })).toBeNull();
    await user.click(toggle);
    expect(content.hidden).toBe(false);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(within(history).getByRole('button', { name: 'Add a Season' })).toBeTruthy();
    expect(within(history).getByRole('heading', { name: 'Daily' })).toBeTruthy();
    rerender(
      <RhythmHistoryView
        rhythm={{
          ...todayConnection,
          schedule,
          completionHistory: [],
          scoring: { trackingStartDate: startDate, timeZone: 'UTC', scheduleHistory: [season] }
        }}
        onEditSeason={onEditSeason}
      />
    );
    expect(within(history).getByRole('button', { name: 'Hide Seasons' }).getAttribute('aria-expanded'))
      .toBe('true');

    const explanationToggle = within(header).getByRole('button', { name: 'Show Seasons explanation' });
    expect(explanationToggle.getAttribute('aria-expanded')).toBe('false');
    expect(explanationToggle.getAttribute('aria-controls')).toBeTruthy();
    const explanation = document.getElementById(explanationToggle.getAttribute('aria-controls')!)!;
    expect(explanation.hidden).toBe(true);
    expect(explanation.querySelectorAll('p')).toHaveLength(1);
    expect(explanation.contains(within(history).getByRole('button', { name: 'Add a Season' }))).toBe(false);
    explanationToggle.focus();
    await user.keyboard('{Enter}');
    expect(explanation.hidden).toBe(false);
    expect(explanationToggle.getAttribute('aria-expanded')).toBe('true');
    expect(explanationToggle.getAttribute('aria-label')).toBe('Hide Seasons explanation');
    expect(within(explanation).getByText(
      'Seasons organize your schedule as it changes. Your logs stay saved, and each is scored using the schedule in place at the time.'
    )).toBeTruthy();
    const addButton = within(history).getByRole('button', { name: 'Add a Season' });
    addButton.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('dialog', { name: 'Add a season' })).toBeTruthy();
    expect(onEditSeason).not.toHaveBeenCalled();
  });

  it('shows an unrecorded start date in the current card footer without inventing a date', async () => {
    const user = userEvent.setup();
    const rhythm = {
      ...todayConnection,
      schedule: { frequency: 'daily' as const },
      completionHistory: [],
      scoring: { trackingStartDate: '2026-10-01', timeZone: 'UTC', scheduleHistory: [] }
    };
    render(<RhythmHistoryView rhythm={rhythm} onEditSeason={() => null} />);
    const history = screen.getByRole('region', { name: `History for ${todayConnection.title}` });
    expandSeasons(history);
    await user.click(within(history).getByRole('button', { name: 'Show Seasons explanation' }));
    const card = within(history).getByRole('heading', { name: 'Daily' }).closest('article')!;
    expect(card.querySelector('.rhythm-history-view__season-card-timeframe')?.textContent)
      .toBe('Start unknown – Present');
    expect(card.querySelector('.rhythm-history-view__season-card-timeframe')?.getAttribute('aria-label'))
      .toBe('Start date not recorded – Present');
    expect(card.querySelector('.rhythm-history-view__season-card-metadata')?.textContent)
      .toContain('Time unknown');
    expect(card.querySelector('.rhythm-history-view__season-card-metadata [aria-label="Time of day not recorded"]'))
      .toBeTruthy();
  });

  it('shows a single structured Season with saved logs and keeps archived schedules read-only', async () => {
    const user = userEvent.setup();
    const asOfDate = localDateInTimeZone(new Date(), 'UTC');
    const schedule = { frequency: 'daily' as const };
    const season = createRhythmSeason(todayConnection.id, asOfDate, schedule);
    const rhythm = {
      ...todayConnection,
      schedule,
      completionHistory: [],
      scoring: {
        trackingStartDate: asOfDate,
        timeZone: 'UTC',
        scheduleHistory: [season]
      }
    };
    const onChooseSchedule = vi.fn();
    render(
      <RhythmHistoryView
        rhythm={rhythm}
        datedCompletions={[savedRecord('single-season-log', asOfDate, '09:30')]}
        completionHistoryAvailable
        onChooseSchedule={onChooseSchedule}
        archived
      />
    );
    const history = screen.getByRole('region', { name: `History for ${todayConnection.title}` });
    expect(within(history).getByText('1 season')).toBeTruthy();
    expect(within(history).getByRole('button', { name: /Logged moments \(\d+\)/ }).getAttribute('aria-label'))
      .toBe('Logged moments (1)');
    expandSeasons(history);
    await user.click(within(history).getByRole('button', { name: 'Show Seasons explanation' }));
    expect(within(history).getByRole('heading', { name: 'Daily' })).toBeTruthy();
    expect(within(history).queryByRole('button', { name: 'Edit Daily' })).toBeNull();
    expect(within(history).queryByRole('button', { name: 'Choose a schedule' })).toBeNull();
    expect(within(history).queryByRole('button', { name: 'Add a Season' })).toBeNull();
    expect(onChooseSchedule).not.toHaveBeenCalled();
  });

  it('shows Choose a schedule for descriptive and missing schedules while counting unknown history', async () => {
    const user = userEvent.setup();
    const onChooseSchedule = vi.fn();
    const unknownStart = addCalendarDays(localDateInTimeZone(new Date(), 'UTC'), -10);
    const cases: RhythmPreview[] = [
      { ...todayConnection, cadence: '3 times a week' },
      {
        ...todayConnection,
        cadence: 'A few times weekly',
        scoring: {
          trackingStartDate: unknownStart,
          timeZone: 'UTC',
          scheduleHistory: [createUnknownRhythmSeason(todayConnection.id, unknownStart, 'A few times weekly')]
        }
      }
    ];
    for (const rhythm of cases) {
      const { unmount } = render(
        <RhythmHistoryView rhythm={rhythm} onChooseSchedule={onChooseSchedule} archived />
      );
      const history = screen.getByRole('region', { name: `History for ${todayConnection.title}` });
      expect(within(history).getByText(rhythm.scoring ? '1 season' : '0 seasons')).toBeTruthy();
      expandSeasons(history);
      await user.click(within(history).getByRole('button', { name: 'Show Seasons explanation' }));
      expect(within(history).getByText('Choose a schedule to see your current Season.')).toBeTruthy();
      expect(within(history).queryByRole('button', { name: 'Choose a schedule' })).toBeNull();
      expect(within(history).queryByRole('button', { name: /^Edit / })).toBeNull();
      if (rhythm.scoring?.scheduleHistory[0]?.kind === 'unknown') {
        expect(within(history).getByRole('button', { name: 'Set earlier schedule' }).hasAttribute('disabled'))
          .toBe(true);
      }
      unmount();
    }
    expect(onChooseSchedule).not.toHaveBeenCalled();
  });

  it('offers the schedule chooser in editable history when no structured schedule exists', async () => {
    const user = userEvent.setup();
    const onChooseSchedule = vi.fn();
    render(
      <RhythmHistoryView
        rhythm={{ ...todayConnection, cadence: '3 times a week' }}
        onChooseSchedule={onChooseSchedule}
      />
    );
    const history = screen.getByRole('region', { name: `History for ${todayConnection.title}` });
    expandSeasons(history);
    await user.click(within(history).getByRole('button', { name: 'Show Seasons explanation' }));
    await user.click(within(history).getByRole('button', { name: 'Choose a schedule' }));
    expect(onChooseSchedule).toHaveBeenCalledOnce();
  });

  it('keeps one-season Seasons available with a singular count and hidden Undo until expanded', async () => {
    const user = userEvent.setup();
    const asOfDate = localDateInTimeZone(new Date(), 'UTC');
    const schedule = { frequency: 'daily' as const };
    const season = createRhythmSeason(todayConnection.id, asOfDate, schedule);
    const scoring = {
      trackingStartDate: asOfDate,
      timeZone: 'UTC',
      scheduleHistory: [season]
    };
    render(
      <RhythmHistoryView
        rhythm={{ ...todayConnection, schedule, scoring }}
        seasonDeletionUndo={{
          rhythmId: todayConnection.id,
          season,
          index: 1,
          expectedScoring: scoring,
          expectedSchedule: schedule,
          expectedCadence: 'Daily',
          expectedTimeLabel: 'Anytime',
          restoreSchedule: schedule,
          restoreCadence: 'Daily',
          restoreTimeLabel: 'Anytime',
          restoreTrackingStartDate: asOfDate
        }}
        onUndoSeasonDeletion={() => null}
      />
    );
    const history = screen.getByRole('region', { name: `History for ${todayConnection.title}` });
    expect(within(history).getByRole('heading', { name: 'Seasons' })).toBeTruthy();
    expect(within(history).getByText('1 season')).toBeTruthy();
    expect(within(history).getByRole('button', { name: 'Show Seasons explanation' }).getAttribute('aria-expanded'))
      .toBe('false');
    expect(within(history).queryByRole('button', { name: 'Undo' })).toBeNull();
    expandSeasons(history);
    expect(within(history).getByRole('button', { name: 'Undo' })).toBeTruthy();
    await user.click(within(history).getByRole('button', { name: 'Show Seasons explanation' }));
    expect(within(history).getByRole('button', { name: 'Hide Seasons explanation' }).getAttribute('aria-expanded'))
      .toBe('true');
    expect(within(history).getByRole('button', { name: 'Undo' })).toBeTruthy();
  });

  it('resets Seasons to collapsed when the displayed Rhythm changes or history is reopened', async () => {
    const user = userEvent.setup();
    const asOfDate = localDateInTimeZone(new Date(), 'UTC');
    const firstStart = addCalendarDays(asOfDate, -10);
    const currentSchedule = { frequency: 'daily' as const };
    const rhythm = {
      ...todayConnection,
      scoring: {
        trackingStartDate: firstStart,
        timeZone: 'UTC',
        scheduleHistory: [
          createRhythmSeason(todayConnection.id, firstStart, { frequency: 'weekly', weekdays: [1] }),
          createRhythmSeason(todayConnection.id, asOfDate, currentSchedule)
        ]
      }
    };
    const { rerender, unmount } = render(<RhythmHistoryView rhythm={rhythm} />);
    let history = screen.getByRole('region', { name: `History for ${todayConnection.title}` });
    expandSeasons(history);
    await user.click(within(history).getByRole('button', { name: 'Show Seasons explanation' }));
    expect(within(history).getByRole('button', { name: 'Hide Seasons explanation' })).toBeTruthy();

    const otherRhythm = {
      ...rhythm,
      id: 'sample-other-rhythm',
      title: 'Another Rhythm',
      scoring: {
        ...rhythm.scoring,
        scheduleHistory: [
          createRhythmSeason('sample-other-rhythm', firstStart, { frequency: 'weekly', weekdays: [1] }),
          createRhythmSeason('sample-other-rhythm', asOfDate, currentSchedule)
        ]
      }
    };
    rerender(<RhythmHistoryView rhythm={otherRhythm} />);
    history = screen.getByRole('region', { name: 'History for Another Rhythm' });
    expect(within(history).getByRole('button', { name: 'Show Seasons explanation' }).getAttribute('aria-expanded'))
      .toBe('false');
    expect(within(history).getByRole('button', { name: 'Show Seasons' }).getAttribute('aria-expanded'))
      .toBe('false');
    expandSeasons(history);
    expect(within(history).getByRole('heading', { name: 'Earlier Seasons' })).toBeTruthy();

    unmount();
    render(<RhythmHistoryView rhythm={otherRhythm} />);
    history = screen.getByRole('region', { name: 'History for Another Rhythm' });
    expect(within(history).getByRole('button', { name: 'Show Seasons explanation' }).getAttribute('aria-expanded'))
      .toBe('false');
    expect(within(history).queryByRole('heading', { name: 'Earlier Seasons' })).toBeNull();
  });

  it('shows the expanded Seasons history, accessible info disclosure and clickable duration-based timeline', async () => {
    const user = userEvent.setup();
    const asOfDate = localDateInTimeZone(new Date(), 'UTC');
    const firstStart = addCalendarDays(asOfDate, -297);
    const secondStart = addCalendarDays(asOfDate, -207);
    const currentStart = addCalendarDays(asOfDate, -24);
      const rhythm = {
        ...todayConnection,
        schedule: { frequency: 'weekly' as const, weekdays: [1, 3] as (1 | 3)[] },
        completionHistory: [],
        scoring: {
          trackingStartDate: firstStart,
          timeZone: 'UTC',
          scheduleHistory: [
            {
              ...createRhythmSeason(todayConnection.id, firstStart, { frequency: 'daily' }, 'afternoon'),
              name: 'Daily grounding',
              note: 'A preserved note.'
            },
            createRhythmSeason(todayConnection.id, secondStart, {
              frequency: 'weekly',
              weekdays: [1, 3]
            }, 'evening'),
            {
              ...createRhythmSeason(todayConnection.id, currentStart, {
                frequency: 'weekly',
                weekdays: [1, 3]
              }, 'morning'),
              name: 'Avery time'
            }
          ]
        }
      };
      render(<RhythmHistoryView rhythm={rhythm} archived onDeleteSeason={() => null} />);
      const history = screen.getByRole('region', { name: `History for ${todayConnection.title}` });
      const seasonsHeading = within(history).getByRole('heading', { name: 'Seasons' });
      expandSeasons(history);
      expect(within(history).queryByRole('button', { name: /Delete Season/ })).toBeNull();
      const completionHeading = within(history).getByRole('heading', { name: 'All completion history' });
      expect(completionHeading.compareDocumentPosition(seasonsHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      const info = within(history).getByRole('button', { name: 'Show Seasons explanation' });
      expect(info.getAttribute('aria-expanded')).toBe('false');
      expect(info.getAttribute('aria-controls')).toBeTruthy();
      const controlledContent = document.getElementById(info.getAttribute('aria-controls')!)!;
      expect(controlledContent.hidden).toBe(true);
      expect(controlledContent.querySelector('.rhythm-history-view__seasons-info-copy')?.textContent)
        .toBe('Seasons organize your schedule as it changes. Your logs stay saved, and each is scored using the schedule in place at the time.');
      expect(controlledContent.querySelector('.rhythm-history-view__seasons-content__intro')).toBeNull();
      expect(controlledContent.querySelector('.rhythm-history-view__seasons-content')).toBeNull();
      expect(within(history).getByRole('heading', { name: 'Current Season' })).toBeTruthy();
      expect(within(history).getByRole('heading', { name: 'Earlier Seasons' })).toBeTruthy();
      expect(history.querySelectorAll('.rhythm-history-view__season-timeline-segment')).toHaveLength(3);
      expect(within(history).queryByRole('button', { name: 'Edit Avery time' })).toBeNull();
      expect(history.querySelector('.rhythm-history-view__seasons-divider')).not.toBeNull();
      info.focus();
      await user.keyboard('{Enter}');
      expect(document.activeElement).toBe(info);
      expect(info.getAttribute('aria-expanded')).toBe('true');
      expect(controlledContent.hidden).toBe(false);
      expect(within(history).getAllByText(
        'Seasons organize your schedule as it changes. Your logs stay saved, and each is scored using the schedule in place at the time.'
      )).toHaveLength(1);
      expect(within(history).queryByText('See how your schedule has changed.')).toBeNull();
      expect(within(history).queryByText('Earlier dates keep their earlier schedule. Your logged moments stay with this rhythm.')).toBeNull();
      expect(within(history).getByRole('heading', { name: 'Avery time' })).toBeTruthy();
      expect(within(history).getByText(`${seasonDateLabel(currentStart)} – Present`)).toBeTruthy();
      expect(history.querySelectorAll('.rhythm-history-view__season-card-footer')).toHaveLength(3);
      expect(within(history).queryByText('Current')).toBeNull();
      const currentHeading = within(history).getByRole('heading', { name: 'Current Season' });
      const earlierHeading = within(history).getByRole('heading', { name: 'Earlier Seasons' });
      expect(currentHeading.className).toBe(earlierHeading.className);
      expect(earlierHeading.parentElement?.querySelector('.rhythm-history-view__season-cards')?.children)
        .toHaveLength(2);
      const currentCard = within(history).getByRole('heading', { name: 'Avery time' }).closest('article')!;
      expect(currentCard.querySelector('.rhythm-history-view__season-current-badge')).toBeNull();
      const currentFooter = currentCard?.querySelector('.rhythm-history-view__season-card-footer')!;
      const currentFooterGroup = currentFooter.querySelector('.rhythm-metadata-schedule-group')!;
      expect([...currentFooterGroup.children]
        .filter(item => !item.classList.contains('visually-hidden'))
        .map(item => item.querySelector('span')?.textContent ?? item.textContent))
        .toEqual(['Mon · Wed', 'Morning']);
      expect(currentFooter.querySelectorAll('svg')).toHaveLength(2);
      expect(currentFooter.querySelector('.rhythm-history-view__season-card-timeframe')?.textContent)
        .toBe(`${seasonDateLabel(currentStart)} – Present`);
      expect(currentCard?.querySelector('.rhythm-history-view__season-date-range')).toBeNull();
      expect(currentHeading.compareDocumentPosition(currentCard) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(within(history).getByRole('heading', { name: 'Earlier Seasons' })).toBeTruthy();
      expect(within(history).getByText('3 seasons')).toBeTruthy();

      const earlierSection = earlierHeading.parentElement!;
      const earlierHeadings = [...earlierSection.querySelectorAll('.rhythm-history-view__season-card h4')];
      expect(earlierHeadings.map(heading => heading.textContent)).toEqual([
        'Mon · Wed',
        'Daily grounding'
      ]);
      const earlierCard = earlierHeadings[0]?.closest('article')!;
      const earlierFooterGroup = earlierCard.querySelector('.rhythm-metadata-schedule-group')!;
      expect([...earlierFooterGroup.children]
        .filter(item => !item.classList.contains('visually-hidden'))
        .map(item => item.querySelector('span')?.textContent ?? item.textContent))
        .toEqual(['Mon · Wed', 'Evening']);
      expect(currentCard.className).toContain('rhythm-history-view__season-card');
      expect(earlierCard.className).toContain('rhythm-history-view__season-card');
      const assignedPalette = rhythmSeasonPaletteAssignments(rhythm.scoring.scheduleHistory);
      expect(currentCard.className)
        .toContain(`rhythm-history-view__season-visual--${assignedPalette.get(rhythm.scoring.scheduleHistory[2]!.id)}`);
      expect(earlierCard.className)
        .toContain(`rhythm-history-view__season-visual--${assignedPalette.get(rhythm.scoring.scheduleHistory[1]!.id)}`);
      const firstCard = within(earlierSection).getByRole('heading', { name: 'Daily grounding' }).closest('article')!;
      expect(firstCard.className)
        .toContain(`rhythm-history-view__season-visual--${assignedPalette.get(rhythm.scoring.scheduleHistory[0]!.id)}`);
      expect(within(earlierSection).queryByText('Current')).toBeNull();
      expect(within(history).getByText('A preserved note.')).toBeTruthy();
      const dailyCard = within(earlierSection).getByRole('heading', { name: 'Daily grounding' }).closest('article')!;
      const dailyFooterGroup = dailyCard.querySelector('.rhythm-metadata-schedule-group')!;
      expect([...dailyFooterGroup.children]
        .filter(item => !item.classList.contains('visually-hidden'))
        .map(item => item.querySelector('span')?.textContent ?? item.textContent))
        .toEqual(['Daily', 'Afternoon']);
      expect(firstCard.querySelector('.rhythm-history-view__season-card-timeframe')?.textContent)
        .toBe(`${shortTestDate(firstStart)} – ${seasonDateLabel(addCalendarDays(secondStart, -1))}`);
      expect(firstCard.querySelector('.rhythm-history-view__season-card-timeframe')?.getAttribute('aria-label'))
        .toBe(`${seasonDateLabel(firstStart)} – ${seasonDateLabel(addCalendarDays(secondStart, -1))}`);
      expect(within(history).queryByRole('button', { name: /details for/i })).toBeNull();
      const timelineSegments = [...history.querySelectorAll<HTMLElement>(
        '.rhythm-history-view__season-timeline-segment'
      )];
      expect(timelineSegments).toHaveLength(3);
      expect(timelineSegments[0]?.getAttribute('aria-label'))
        .toContain(`${shortTestDate(firstStart)} to ${shortTestDate(addCalendarDays(secondStart, -1))}`);
      expect(timelineSegments[0]?.className)
        .toContain(`rhythm-history-view__season-visual--${assignedPalette.get(rhythm.scoring.scheduleHistory[0]!.id)}`);
      expect(timelineSegments[2]?.className)
        .toContain(`rhythm-history-view__season-visual--${assignedPalette.get(rhythm.scoring.scheduleHistory[2]!.id)}`);
      expect(timelineSegments.map(segment => Number((segment as HTMLElement).style.flexGrow)))
        .toEqual([90, 183, 25]);
      expect(within(history).queryByRole('button', { name: /Change schedule|Edit Season|Delete Season/ })).toBeNull();

      await user.click(within(history).getByRole('button', { name: 'Hide Seasons explanation' }));
      expect(controlledContent.hidden).toBe(true);
      expect(within(history).getByRole('heading', { name: 'Current Season' })).toBeTruthy();
      expect(within(history).getByRole('heading', { name: 'Earlier Seasons' })).toBeTruthy();
      expect(history.querySelectorAll('.rhythm-history-view__season-timeline-segment')).toHaveLength(3);
      expect(within(history).getByRole('button', { name: 'Show Seasons explanation' }).getAttribute('aria-expanded'))
        .toBe('false');
      await user.click(within(history).getByRole('button', { name: 'Show Seasons explanation' }));
      expect(controlledContent.hidden).toBe(false);

      const firstTimelineButton = timelineSegments[0]!;
      expect(firstTimelineButton.tagName).toBe('BUTTON');
      expect(firstTimelineButton.getAttribute('aria-label')).toContain('Daily grounding');
      firstTimelineButton.focus();
      await user.keyboard('{Enter}');
      expect(document.activeElement).toBe(earlierHeadings[1]?.closest('article'));
      expect(earlierHeadings[1]?.closest('article')?.className).toContain('rhythm-history-view__season-card--highlighted');
      expect(currentCard.className).not.toContain('rhythm-history-view__season-card--highlighted');

      cleanup();
      render(<RhythmHistoryView rhythm={rhythm} onEditSeason={() => null} />);
      const editableHistory = screen.getByRole('region', { name: `History for ${todayConnection.title}` });
      expandSeasons(editableHistory);
      await user.click(within(editableHistory).getByRole('button', { name: 'Show Seasons explanation' }));
      expect(within(editableHistory).getByText('A preserved note.')).toBeTruthy();
      expect(within(editableHistory).queryByRole('button', { name: /details for/i })).toBeNull();
      const editableEarlierCard = within(editableHistory).getByRole('heading', { name: 'Daily grounding' }).closest('article')!;
      const earlierEditButton = within(editableEarlierCard).getByRole('button', { name: 'Edit Daily grounding' });
      expect(editableEarlierCard.querySelector('.rhythm-history-view__season-card-actions')?.children).toHaveLength(1);
      expect(earlierEditButton.className).toContain('today-rhythm-details__edit-icon');
      const editButton = within(editableHistory).getByRole('button', { name: 'Edit Avery time' });
      expect(editButton.className).toContain('today-rhythm-details__edit-icon');
      expect(editButton.querySelector('.today-rhythm-details__edit-visual svg')).toBeTruthy();
  });

  it('shows distinct accessible Health scores for current and historical Season cards', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-30T12:00:00.000Z'));
    const rhythmId = 'season-health-card-fixture';
    const asOfDate = localDateInTimeZone(new Date(), 'UTC');
    const firstStart = addCalendarDays(asOfDate, -5);
    const currentStart = addCalendarDays(asOfDate, -2);
    const firstEnd = addCalendarDays(currentStart, -1);
    const currentSchedule = { frequency: 'daily' as const };
    const firstSeason = {
      ...createRhythmSeason(rhythmId, firstStart, currentSchedule, 'morning', 'season-health-earlier', 'plum'),
      name: 'Earlier daily plan'
    };
    const currentSeason = {
      ...createRhythmSeason(rhythmId, currentStart, currentSchedule, 'evening', 'season-health-current', 'fern'),
      name: 'Current daily plan'
    };
    const completionFor = (id: string, date: string) => ({
      ...savedRecord(id, date, '12:00'),
      rhythmId
    });
    const rhythm = {
      ...todayConnection,
      id: rhythmId,
      schedule: currentSchedule,
      createdLocalDate: firstStart,
      createdTimeZone: 'UTC',
      scoring: {
        trackingStartDate: firstStart,
        timeZone: 'UTC',
        scheduleHistory: [firstSeason, currentSeason]
      }
    };
    render(
      <RhythmHistoryView
        rhythm={rhythm}
        datedCompletions={[
          completionFor('earlier-season-tend-two', firstStart),
          completionFor('earlier-season-tend', firstEnd),
          completionFor('current-season-tend', addCalendarDays(asOfDate, -1))
        ]}
      />
    );
    const history = screen.getByRole('region', { name: `History for ${rhythm.title}` });
    expandSeasons(history);
    fireEvent.click(within(history).getByRole('button', { name: 'Show Seasons explanation' }));

    const currentCard = within(history).getByRole('heading', { name: 'Current daily plan' }).closest('article')!;
    const earlierCard = within(history).getByRole('heading', { name: 'Earlier daily plan' }).closest('article')!;
    const currentHealth = within(currentCard).getByRole('img', { name: 'Season Health: 63 out of 100' });
    const earlierHealth = within(earlierCard).getByRole('img', { name: 'Season Health: 100 out of 100' });
    expect(currentHealth.querySelector('.ma-score__label')?.textContent).toBe('Health');
    expect(currentHealth.querySelector('.ma-score__value')?.textContent).toBe('63');
    expect(earlierHealth.querySelector('.ma-score__label')?.textContent).toBe('Health');
    expect(earlierHealth.querySelector('.ma-score__value')?.textContent).toBe('100');
    expect(currentCard.querySelector('.rhythm-history-view__season-current-badge')).toBeNull();
    expect(currentCard.querySelector('.rhythm-history-view__season-health-badge')?.className)
      .toContain('rhythm-history-view__season-health-badge');
    expect(earlierCard.querySelector('.rhythm-history-view__season-health-badge')?.className)
      .toContain('rhythm-history-view__season-health-badge');
  });

  it('shows upcoming Season cards with their own schedule and time footer', async () => {
    const user = userEvent.setup();
    const asOfDate = localDateInTimeZone(new Date(), 'UTC');
    const futureStart = addCalendarDays(asOfDate, 14);
    const currentSchedule = { frequency: 'daily' as const };
    const futureSchedule = {
      frequency: 'monthly' as const,
      pattern: { kind: 'dayOfMonth' as const, day: 15 }
    };
    const rhythm = {
      ...todayConnection,
      schedule: currentSchedule,
      timeOfDay: 'morning' as const,
      scoring: {
        trackingStartDate: asOfDate,
        timeZone: 'UTC',
        scheduleHistory: [
          createRhythmSeason(todayConnection.id, asOfDate, currentSchedule, 'morning'),
          createRhythmSeason(todayConnection.id, futureStart, futureSchedule, 'bedtime'),
          createUnknownRhythmSeason(todayConnection.id, addCalendarDays(futureStart, 30))
        ]
      }
    };
    render(<RhythmHistoryView rhythm={rhythm} archived />);
    const history = screen.getByRole('region', { name: `History for ${todayConnection.title}` });
    expandSeasons(history);
    await user.click(within(history).getByRole('button', { name: 'Show Seasons explanation' }));

    const upcoming = within(history).getByRole('heading', { name: 'Upcoming Seasons' }).parentElement!;
    const futureCard = within(upcoming).getByRole('heading', { name: 'Monthly · 15th' }).closest('article')!;
    expect([...futureCard.querySelectorAll<HTMLElement>(
      '.rhythm-metadata-schedule-group > span:not(.visually-hidden)'
    )].map(item => item.textContent)).toEqual(['Monthly · 15th', 'Bedtime']);
    const futureEnd = addCalendarDays(futureStart, 29);
    // Cross-year ranges include both years; this fixture must remain valid as today's date advances.
    const futureStartLabel = futureStart.slice(0, 4) === futureEnd.slice(0, 4)
      ? shortTestDate(futureStart)
      : seasonDateLabel(futureStart);
    expect(futureCard.querySelector('.rhythm-history-view__season-card-timeframe')?.textContent)
      .toBe(`${futureStartLabel} – ${seasonDateLabel(futureEnd)}`);
    const unknownFuture = within(upcoming)
      .getByRole('heading', { name: 'Upcoming schedule needs details' }).closest('article')!;
    const unavailableHealth = within(unknownFuture).getByRole('img', { name: 'Season Health unavailable' });
    expect(unavailableHealth.querySelector('.ma-score__label')?.textContent).toBe('Health');
    expect(unavailableHealth.querySelector('.ma-score__value')?.textContent).toBe('—');
    expect(unknownFuture.querySelector('.rhythm-history-view__season-card-metadata')?.textContent)
      .toContain('Schedule details unavailable.');
    expect(unknownFuture.querySelector('.rhythm-history-view__season-card-metadata')?.textContent)
      .toContain('Time unknown');
    expect(unknownFuture.querySelector('.rhythm-history-view__season-card-metadata [aria-label="Time of day not recorded"]'))
      .toBeTruthy();
    expect(unknownFuture.querySelector('.rhythm-history-view__season-card-timeframe')?.textContent)
      .toBe(`${seasonDateLabel(addCalendarDays(futureStart, 30))} – Upcoming`);
    expect(within(upcoming).queryByRole('button', { name: /details for/i })).toBeNull();
  });

  it('uses each Season palette token for its matching card and timeline segment across palette cycles', async () => {
    const user = userEvent.setup();
    const asOfDate = localDateInTimeZone(new Date(), 'UTC');
    const scheduleHistory = Array.from({ length: 7 }, (_, index) => {
      const startDate = addCalendarDays(asOfDate, index - 6);
      return createRhythmSeason(
        todayConnection.id,
        startDate,
        { frequency: 'weekly', weekdays: [index as 0 | 1 | 2 | 3 | 4 | 5 | 6] },
        undefined,
        undefined,
        rhythmSeasonPaletteForOrdinal(index)
      );
    });
    render(
      <RhythmHistoryView
        rhythm={{
          ...todayConnection,
          schedule: scheduleHistory.at(-1)!.schedule,
          scoring: {
            trackingStartDate: scheduleHistory[0]!.startDate,
            timeZone: 'UTC',
            scheduleHistory
          }
        }}
      />
    );
    const history = screen.getByRole('region', { name: `History for ${todayConnection.title}` });
    await user.click(within(history).getByRole('button', { name: 'Show Seasons explanation' }));

    const timelineSegments = [...history.querySelectorAll<HTMLElement>(
      '.rhythm-history-view__season-timeline-segment'
    )];
    const cards = [...history.querySelectorAll<HTMLElement>('.rhythm-history-view__season-card')];
    expect(timelineSegments).toHaveLength(7);
    expect(cards).toHaveLength(7);
    scheduleHistory.forEach((season, index) => {
      const visualClass = `rhythm-history-view__season-visual--${season.paletteToken}`;
      expect(timelineSegments[index]?.classList.contains(visualClass)).toBe(true);
      expect(cards[cards.length - 1 - index]?.classList.contains(visualClass)).toBe(true);
    });
    expect(scheduleHistory.map(season => season.paletteToken)).toEqual([
      'fern', 'sage', 'sky', 'ocean', 'plum', 'fern', 'sage'
    ]);
  });

  it('renders colliding stored colors distinctly and consistently across timeline and cards', async () => {
    const user = userEvent.setup();
    const asOfDate = localDateInTimeZone(new Date(), 'UTC');
    const scheduleHistory = Array.from({ length: 3 }, (_, index) =>
      createRhythmSeason(
        todayConnection.id,
        addCalendarDays(asOfDate, index - 2),
        { frequency: 'daily' },
        undefined,
        `same-color-season-${index}`,
        'fern'
      )
    );
    render(
      <RhythmHistoryView
        rhythm={{
          ...todayConnection,
          schedule: { frequency: 'daily' },
          scoring: {
            trackingStartDate: scheduleHistory[0]!.startDate,
            timeZone: 'UTC',
            scheduleHistory
          }
        }}
      />
    );
    const history = screen.getByRole('region', { name: `History for ${todayConnection.title}` });
    await user.click(within(history).getByRole('button', { name: 'Show Seasons explanation' }));

    const timelineSegments = [...history.querySelectorAll<HTMLElement>(
      '.rhythm-history-view__season-timeline-segment'
    )];
    const cards = [...history.querySelectorAll<HTMLElement>('.rhythm-history-view__season-card')];
    const assignedColors = scheduleHistory.map((_, index) => {
      const card = cards[cards.length - 1 - index];
      const assignedClass = card?.className.split(' ').find(className =>
        className.startsWith('rhythm-history-view__season-visual--')
      );
      expect(assignedClass).toBeTruthy();
      expect(timelineSegments[index]?.className).toContain(assignedClass);
      return assignedClass;
    });
    expect(new Set(assignedColors).size).toBe(3);
    expect(assignedColors[0]).toBe('rhythm-history-view__season-visual--fern');
    expect(assignedColors.slice(0, 3)).toEqual([
      'rhythm-history-view__season-visual--fern',
      'rhythm-history-view__season-visual--sage',
      'rhythm-history-view__season-visual--sky'
    ]);
  });

  it('shows unknown history as neutral and offers its repair action only in the timeline row', async () => {
    const user = userEvent.setup();
    const asOfDate = localDateInTimeZone(new Date(), 'UTC');
    const currentSchedule = { frequency: 'weekly' as const, weekdays: [1] as (1)[] };
    const unknownStart = addCalendarDays(asOfDate, -20);
    const rhythm = {
      ...todayConnection,
      schedule: currentSchedule,
      scoring: {
        trackingStartDate: asOfDate,
        timeZone: 'UTC',
        scheduleHistory: [
          { ...createUnknownRhythmSeason(todayConnection.id, unknownStart), descriptiveCadence: 'A few times weekly' },
          createRhythmSeason(todayConnection.id, asOfDate, currentSchedule)
        ]
      }
    };
    render(<RhythmHistoryView rhythm={rhythm} onEditSeason={() => null} />);
    const history = screen.getByRole('region', { name: `History for ${todayConnection.title}` });
    expandSeasons(history);
    await user.click(within(history).getByRole('button', { name: 'Show Seasons explanation' }));
    expect(within(history).getByRole('heading', { name: 'Earlier schedule needs details' })).toBeTruthy();
    expect(within(history).getByText('Original description: A few times weekly')).toBeTruthy();
    expect(within(history).queryByRole('button', { name: /details for/i })).toBeNull();
    expect(within(history).getByText(`${shortTestDate(unknownStart)} – ${seasonDateLabel(addCalendarDays(asOfDate, -1))}`)).toBeTruthy();
    expect(within(history).getByRole('button', { name: 'Set earlier schedule' })).toBeTruthy();
    expect(within(history).getAllByRole('button', { name: 'Set earlier schedule' })).toHaveLength(1);
    const unknownEntry = within(history).getByRole('heading', { name: 'Earlier schedule needs details' }).closest('article')!;
    expect(unknownEntry.className).toContain('rhythm-history-view__season-card');
    expect(unknownEntry.className).toContain('rhythm-history-view__season-visual--unknown');
    expect(unknownEntry.querySelector('.rhythm-history-view__season-card-timeframe')?.textContent)
      .toBe(`${shortTestDate(unknownStart)} – ${seasonDateLabel(addCalendarDays(asOfDate, -1))}`);
    expect(unknownEntry.querySelector('.rhythm-history-view__season-card-timeframe')?.getAttribute('aria-label'))
      .toBe(`${seasonDateLabel(unknownStart)} – ${seasonDateLabel(addCalendarDays(asOfDate, -1))}`);
    await user.click(within(unknownEntry).getByRole('button', { name: 'Set earlier schedule' }));
    expect(screen.getByRole('dialog', { name: 'Set earlier schedule' })).toBeTruthy();
  });

  it('keeps one-day current timeline segments operable and focuses their matching card under reduced motion', async () => {
    const user = userEvent.setup();
    const currentDate = localDateInTimeZone(new Date(), 'UTC');
    const previousDate = addCalendarDays(currentDate, -20);
    const schedule = { frequency: 'daily' as const };
    const rhythm = {
      ...todayConnection,
      schedule,
      scoring: {
        trackingStartDate: previousDate,
        timeZone: 'UTC',
        scheduleHistory: [
          createRhythmSeason(todayConnection.id, previousDate, { frequency: 'weekly', weekdays: [1] }),
          createRhythmSeason(todayConnection.id, currentDate, schedule)
        ]
      }
    };
    render(<RhythmHistoryView rhythm={rhythm} />);
    const history = screen.getByRole('region', { name: `History for ${todayConnection.title}` });
    expandSeasons(history);
    await user.click(within(history).getByRole('button', { name: 'Show Seasons explanation' }));
    const segments = within(history).getAllByRole('button', { name: /^Go to / });
    expect(segments).toHaveLength(2);
    expect(segments[0]?.getAttribute('aria-label')).toContain(
      `${shortTestDate(previousDate)} to ${shortTestDate(addCalendarDays(currentDate, -1))}`
    );
    expect(segments[1]?.getAttribute('aria-label')).toContain(
      `${shortTestDate(currentDate)} to ${shortTestDate(currentDate)}`
    );
    expect((segments[1] as HTMLButtonElement).style.flexGrow).toBe('1');

    const originalMatchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: true,
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => true
    })) as typeof window.matchMedia;
    try {
      await user.click(segments[1]!);
    } finally {
      window.matchMedia = originalMatchMedia;
    }

    const currentCard = within(history).getByRole('heading', { name: 'Daily' }).closest('article')!;
    expect(document.activeElement).toBe(currentCard);
    expect(currentCard.className).toContain('rhythm-history-view__season-card--highlighted');
    expect(screen.queryByRole('dialog', { name: 'Edit season' })).toBeNull();
  });

  it('refreshes daily scores at scoring-timezone midnight and after returning from suspension', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-24T03:59:00.000Z'));
    try {
      const trackingStartDate = '2026-10-20';
      const schedule = { frequency: 'daily' as const };
      const rhythm = {
        ...todayConnection,
        schedule,
        createdLocalDate: trackingStartDate,
        createdTimeZone: 'America/New_York',
        scoring: {
          trackingStartDate,
          timeZone: 'America/New_York',
          scheduleHistory: [createRhythmSeason('history-fixture', trackingStartDate, schedule)]
        },
        completionHistory: []
      };
      const completed = {
        ...savedRecord('midnight-check', '2026-10-22', '12:00'),
        timeZone: 'America/New_York'
      };
      render(
        <RhythmHistoryView
          rhythm={rhythm}
          datedCompletions={[completed]}
          completionHistoryAvailable
        />
      );
      fireEvent.click(screen.getByRole('button', {
        name: 'Show Health Consistency and On Track breakdown'
      }));

      const expectScores = (health: string, consistency: string, onTrack: string) => {
        expect(Number(screen.getByRole('meter', { name: 'Health score' }).getAttribute('aria-valuenow')))
          .toBeCloseTo(Number(health), 6);
        expect(Number(screen.getByRole('meter', { name: 'Consistency score' }).getAttribute('aria-valuenow')))
          .toBeCloseTo(Number(consistency), 3);
        expect(Number(screen.getByRole('meter', { name: 'On Track score' }).getAttribute('aria-valuenow')))
          .toBeCloseTo(Number(onTrack), 6);
      };
      const expectChartToday = (date: string) => {
        const days = [...screen.getByRole('list', {
          name: 'Recorded completion count by date'
        }).querySelectorAll('li')];
        expect(days.at(-1)?.querySelector('time')?.getAttribute('dateTime')).toBe(date);
        expect(days.at(-1)?.querySelector('time')?.textContent).toBe('Today');
        expect(days.at(-1)?.getAttribute('aria-label')).toContain('no completion recorded yet, today');
      };
      expectScores('47.5', '33.333', '90');
      expectChartToday('2026-10-23');

      await act(async () => {
        await vi.advanceTimersByTimeAsync(120_000);
      });
      expectScores('47.5', '33.333', '90');
      expectChartToday('2026-10-24');

      act(() => {
        vi.setSystemTime(new Date('2026-10-24T22:01:00.000Z'));
        fireEvent(document, new Event('visibilitychange'));
      });
      expectScores('38.75', '25', '80');
      expectChartToday('2026-10-24');

      act(() => {
        vi.setSystemTime(new Date('2026-10-25T04:01:00.000Z'));
        fireEvent(document, new Event('visibilitychange'));
      });
      expectScores('38.75', '25', '80');
      expectChartToday('2026-10-25');

      act(() => {
        vi.setSystemTime(new Date('2026-10-25T22:01:00.000Z'));
        fireEvent(document, new Event('visibilitychange'));
      });
      expectScores('32.5', '20', '70');
      expectChartToday('2026-10-25');
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the full-details recording draft open when saving fails', async () => {
    const user = userEvent.setup();
    const onSaveCompletion = vi.fn(() => 'The preview could not save this completion.');
    const onClose = vi.fn();
    render(
      <RhythmDetailsDialog
        rhythm={todayConnection}
        onSaveCompletion={onSaveCompletion}
        onClose={onClose}
      />
    );

    const details = screen.getByRole('dialog', { name: todayConnection.title });
    await user.click(within(details).getByRole('button', { name: `Tend ${todayConnection.title}` }));
    const recording = screen.getByRole('dialog', { name: 'When did you tend it?' });
    const memory = within(recording).getByLabelText(/Notes/);
    await user.type(memory, 'Keep this draft.');
    await user.click(within(recording).getByRole('button', { name: 'Save' }));

    expect(onSaveCompletion).toHaveBeenCalledOnce();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'When did you tend it?' })).toBe(recording);
    expect(within(recording).getByLabelText(/Notes/)).toHaveProperty('value', 'Keep this draft.');
    expect(within(recording).getByRole('alert').textContent)
      .toBe('The preview could not save this completion.');
  });

  it('resolves seeded completion overrides and tombstones by stable ID', () => {
    const original = todayConnection.completionHistory!;
    const result = resolveSeedCompletionRecords(original, [{
      id: original[0]!.id,
      rhythmId: todayConnection.id,
      effectiveDate: '2026-10-16',
      memory: 'Edited fixture memory.'
    }], [original[1]!.id]);
    expect(result).toEqual([
      {
        id: original[0]!.id,
        rhythmId: todayConnection.id,
        effectiveDate: '2026-10-16',
        memory: 'Edited fixture memory.'
      },
      original[2]
    ]);
    expect(resolveSeedCompletionRecords(undefined, [], [])).toBeUndefined();
    expect(resolveSeedCompletionRecords([], [], [])).toEqual([]);
  });

  it('prepares the explicit daily illustration consistently without deriving it from completion logs', () => {
    const example = prepareRhythmScoreExample(dailyRhythmScoreExample);

    expect(rhythmScoreExampleFor(todayConnection.id)).toBe(dailyRhythmScoreExample);
    expect(rhythmScoreExampleFor(connection.id)).toBeUndefined();
    expect(example).toMatchObject({
      asOfDate: '2026-10-23',
      healthScore: 75,
      consistency: {
        kind: 'scored',
        score: 76.66666666666667,
        eligibleDueCount: 30,
        completedCount: 23,
        notCompletedCount: 7,
        exactPercent: 76.66666666666667
      },
      onTrack: {
        kind: 'scored',
        score: 70,
        lastTendedDate: '2026-10-19',
        missedOccurrenceCount: 3,
        pointsPerMissedOccurrence: 10
      }
    });
    if (example.consistency.kind !== 'scored' || example.onTrack.kind !== 'scored') {
      throw new Error('The explicit daily illustration should be scored.');
    }
    expect(example.consistency.occurrences).toHaveLength(30);
    expect(example.consistency.occurrences.filter(item => item.status === 'completed')).toHaveLength(23);
    expect(example.consistency.occurrences.filter(item => item.status === 'not-completed')).toHaveLength(7);
    expect(example.consistency.occurrences[0]?.date).toBe('2026-09-23');
    expect(example.consistency.occurrences.at(-1)?.date).toBe('2026-10-22');
    expect(example.onTrack.occurrences.map(item => [item.date, item.status, item.score])).toEqual([
      ['2026-10-19', 'completed', 100],
      ['2026-10-20', 'missed', 90],
      ['2026-10-21', 'missed', 80],
      ['2026-10-22', 'missed', 70],
      ['2026-10-23', 'today', 70]
    ]);
    expect(prepareCompletionHistory(todayConnection.completionHistory)).toMatchObject({
      kind: 'recorded',
      count: 3,
      firstDate: '2026-10-17',
      lastDate: '2026-10-20',
      dailyCounts: [
        { date: '2026-10-17', count: 1, recordIds: ['sample-connect-2026-10-17'] },
        { date: '2026-10-18', count: 1, recordIds: ['sample-connect-2026-10-18'] },
        { date: '2026-10-19', count: 0, recordIds: [] },
        { date: '2026-10-20', count: 1, recordIds: ['sample-connect-2026-10-20'] }
      ]
    });
    expect(prepareCompletionHistory(connection.completionHistory)).toMatchObject({
      kind: 'recorded',
      count: 3,
      firstDate: '2026-10-17',
      lastDate: '2026-10-20',
      dailyCounts: [
        { date: '2026-10-17', count: 1, recordIds: ['sample-marriage-connection-2026-10-17'] },
        { date: '2026-10-18', count: 1, recordIds: ['sample-marriage-connection-2026-10-18'] },
        { date: '2026-10-19', count: 0, recordIds: [] },
        { date: '2026-10-20', count: 1, recordIds: ['sample-marriage-connection-2026-10-20'] }
      ]
    });
    expect(example.consistency.occurrences).not.toEqual(connection.completionHistory);
  });

  it('blends Health from validated unrounded Consistency and On Track scores', () => {
    expect(calculateBlendedHealth(80, 40)).toBe(70);
    expect(calculateBlendedHealth(0, 100)).toBe(25);
    expect(calculateBlendedHealth(0, 0)).toBe(0);
    expect(calculateBlendedHealth(null, 40)).toBeNull();
    expect(calculateBlendedHealth(80, null)).toBeNull();
    const unrounded = calculateBlendedHealth(76.66666666666667, 70);
    expect(unrounded).toBe(75);
    expect(Math.round(unrounded!)).toBe(75);
    const fractional = calculateBlendedHealth(0.49, 1.49);
    expect(fractional).toBeCloseTo(0.74);
    expect(Math.round(fractional!)).toBe(1);
    for (const invalid of [Number.NaN, Number.POSITIVE_INFINITY, -0.01, 100.01]) {
      expect(() => calculateBlendedHealth(invalid, 50)).toThrow(RangeError);
      expect(() => calculateBlendedHealth(50, invalid)).toThrow(RangeError);
    }
  });

  it('keeps zero eligible due occurrences unscored and unavailable data distinct', () => {
    const zeroEligible = prepareRhythmScoreExample({
      ...dailyRhythmScoreExample,
      consistencyOccurrences: []
    });
    expect(zeroEligible.consistency).toEqual({
      kind: 'unscored',
      explanation: 'There are no eligible due occurrences in this window, so Consistency is unscored.'
    });
    expect(zeroEligible.healthScore).toBeNull();
    expect(zeroEligible.onTrack).toMatchObject({ kind: 'scored', score: 70 });

    const noQualifyingTend = prepareRhythmScoreExample({
      ...dailyRhythmScoreExample,
      onTrack: {
        ...dailyRhythmScoreExample.onTrack,
        days: [{ date: dailyRhythmScoreExample.asOfDate, status: 'as-of' }]
      }
    });
    expect(noQualifyingTend.onTrack.kind).toBe('unscored');
    expect(unavailableRhythmScoreExample.healthScore).toBeNull();
    expect(unavailableRhythmScoreExample.consistency.kind).toBe('unavailable');
    expect(unavailableRhythmScoreExample.onTrack.kind).toBe('unavailable');
  });

  it('renders accessible score circles with scored zero, unscored and unavailable states', () => {
    const { rerender } = render(<RhythmScoreCircle label="Health" score={0} state="scored" />);
    const meter = screen.getByRole('meter', { name: 'Health score' });
    expect(meter.getAttribute('aria-valuenow')).toBe('0');
    expect(meter.getAttribute('aria-valuetext')).toBe('0 out of 100');
    expect(screen.getByText('0')).toBeTruthy();

    rerender(<RhythmScoreCircle label="Health" score={36.25} state="scored" />);
    const fractionalMeter = screen.getByRole('meter', { name: 'Health score' });
    expect(fractionalMeter.getAttribute('aria-valuenow')).toBe('36.25');
    expect(fractionalMeter.getAttribute('aria-valuetext')).toBe('37 out of 100');
    expect(screen.getByText('37')).toBeTruthy();

    rerender(<RhythmScoreCircle label="Health" score={null} state="unscored" />);
    expect(screen.getByRole('img', { name: 'Health: Unscored because there are no eligible due occurrences' }))
      .toBeTruthy();
    expect(screen.getByText('—')).toBeTruthy();
    expect(screen.queryByText('unscored')).toBeNull();

    rerender(<RhythmScoreCircle label="Health" score={null} state="unavailable" />);
    expect(screen.getByRole('img', { name: 'Health: Score unavailable' })).toBeTruthy();
    expect(screen.getByText('—')).toBeTruthy();
    expect(screen.queryByText('unavailable')).toBeNull();
    expect([scoreTone(80), scoreTone(79), scoreTone(50), scoreTone(0), scoreTone(null)]).toEqual([
      'green', 'yellow', 'yellow', 'red', 'neutral'
    ]);
  });

  it('renders the Health bar with accessible zero and unavailable states', () => {
    const { rerender } = render(<HealthScoreMeter score={0} />);
    const zeroMeter = screen.getByRole('meter', { name: 'Health score' });
    expect(zeroMeter.getAttribute('aria-valuenow')).toBe('0');
    expect(zeroMeter.getAttribute('aria-valuetext')).toBe('0 out of 100');
    expect(zeroMeter.classList.contains('red')).toBe(true);
    expect(zeroMeter.querySelector('.health-score-meter__fill')?.getAttribute('style')).toContain('0%');

    rerender(<HealthScoreMeter score={null} />);
    const unavailable = screen.getByRole('img', { name: 'Health: Not enough data' });
    expect(unavailable.hasAttribute('aria-valuenow')).toBe(false);
    expect(unavailable.classList.contains('neutral')).toBe(true);
    expect(unavailable.querySelector('.health-score-meter__fill')?.getAttribute('style')).toContain('0%');
  });

  it('prepares out-of-order dated records as chronological daily counts without losing IDs', () => {
    const dailyCounts = prepareDailyCompletionCounts([
      { id: 'later', effectiveDate: '2026-03-10' },
      { id: 'same-day-a', effectiveDate: '2026-03-08' },
      { id: 'middle', effectiveDate: '2026-03-09' },
      { id: 'same-day-b', effectiveDate: '2026-03-08' }
    ]);

    expect(dailyCounts).toEqual([
      { date: '2026-03-08', count: 2, recordIds: ['same-day-a', 'same-day-b'] },
      { date: '2026-03-09', count: 1, recordIds: ['middle'] },
      { date: '2026-03-10', count: 1, recordIds: ['later'] }
    ]);
    expect(prepareDailyCompletionCounts([
      { id: 'latest', effectiveDate: '2026-10-20' }
    ], '2026-10-24')).toEqual([
      { date: '2026-10-20', count: 1, recordIds: ['latest'] },
      { date: '2026-10-21', count: 0, recordIds: [] },
      { date: '2026-10-22', count: 0, recordIds: [] },
      { date: '2026-10-23', count: 0, recordIds: [] },
      { date: '2026-10-24', count: 0, recordIds: [] }
    ]);
    expect(prepareDailyCompletionCounts([
      { id: 'dst-start', effectiveDate: '2026-03-07' }
    ], '2026-03-10').map(item => item.date)).toEqual([
      '2026-03-07', '2026-03-08', '2026-03-09', '2026-03-10'
    ]);
  });

  it('prepares a single local date and keeps empty and unavailable history distinct', () => {
    expect(prepareDailyCompletionCounts([
      { id: 'one', effectiveDate: '2026-11-01' }
    ])).toEqual([{ date: '2026-11-01', count: 1, recordIds: ['one'] }]);
    expect(prepareDailyCompletionCounts([
      { id: 'future', effectiveDate: '2026-11-02' }
    ], '2026-11-01')).toEqual([]);
    expect(prepareCompletionHistory([])).toEqual({ kind: 'empty', records: [] });
    expect(prepareCompletionHistory(undefined)).toEqual({ kind: 'unavailable' });
  });

  it('keeps illustrative scores out of ordinary Today views and preserves factual completion history', async () => {
    const user = userEvent.setup();
    render(
      <RhythmHistoryView
        rhythm={todayConnection}
        people={syntheticPeople.slice(0, 2)}
        onPersonSelect={() => undefined}
      />
    );
    await user.click(screen.getByRole('button', {
      name: 'Show Health Consistency and On Track breakdown'
    }));
    const history = screen.getByRole('region', { name: 'History for Daily connection' });
    const title = within(history.querySelector('.rhythm-history-view__rhythm-header')!)
      .getByRole('heading', { name: 'Daily connection' });
    const schedule = history.querySelector('.rhythm-card__details-summary-footer')!;
    const description = within(history).getByText('Set aside a few minutes to share how your day went.');
    const people = within(history).getByRole('group', { name: 'People associated with Daily connection' });
    expect(title.compareDocumentPosition(description) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(description.compareDocumentPosition(people) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(people.compareDocumentPosition(schedule) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(schedule.textContent).toContain('Daily');
    const summaryGroup = schedule.querySelector('.rhythm-metadata-schedule-group')!;
    expect([...summaryGroup.children]
      .filter(item => !item.classList.contains('visually-hidden'))
      .map(item => item.querySelector('span')?.textContent ?? item.textContent))
      .toEqual(['Daily', 'Evening']);
    expect(schedule.querySelectorAll('svg')).toHaveLength(3);
    expect(schedule.querySelector('.rhythm-metadata-last-tended .rhythm-metadata-status')?.textContent).toBeTruthy();
    expect(within(history).getByText('Evening')).toBeTruthy();
    const completionSummary = history.querySelector('.rhythm-history-view__completion-summary')!;
    expect(completionSummary.querySelector('.rhythm-history-view__completion-total strong')?.textContent).toBe('3');
    expect(completionSummary.querySelector('.rhythm-history-view__completion-total > span')?.textContent)
      .toBe('moments tended');
    const today = localDateString(new Date());
    const displayedDates = [];
    for (let date = '2026-10-17'; date <= today; date = addCalendarDays(date, 1)) {
      displayedDates.push(date);
    }
    expect(completionSummary.querySelector('.rhythm-history-view__completion-span')?.textContent)
      .toBe(`across ${displayedDates.length} days`);
    expect(within(history).queryByRole('heading', { name: 'Recent opportunities' })).toBeNull();
    expect(within(history).queryByText(/past opportunities completed/)).toBeNull();
    expect(history.querySelector('.rhythm-history-view__opportunity-list, .rhythm-history-view__legend')).toBeNull();
    expect(within(history).queryByText(/Illustrative example/)).toBeNull();
    expect(screen.getByRole('meter', { name: 'Health score' })).toBeTruthy();
    expect(screen.getByRole('meter', { name: 'Consistency score' })).toBeTruthy();
    expect(screen.getByRole('meter', { name: 'On Track score' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Set tracking start' })).toBeNull();
    expect(screen.queryByText(/Confirm when tracking starts/)).toBeNull();
    const scoreSection = within(history).getByRole('region', { name: 'Health, Consistency, and On Track scores' });
    const completionSection = within(history).getByRole('region', { name: 'All completion history' });
    const seasonsHeading = within(history).getByRole('heading', { name: 'Seasons' });
    expect(scoreSection.compareDocumentPosition(completionSection) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(completionSection.compareDocumentPosition(seasonsHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(completionSection.contains(seasonsHeading)).toBe(false);
    const loggedMoments = within(history).getByRole('button', { name: /Logged moments \(/ }).closest('details')!;
    expect(completionSection.contains(loggedMoments)).toBe(false);
    expect(seasonsHeading.compareDocumentPosition(loggedMoments) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const chart = within(history).getByRole('list', { name: 'Recorded completion count by date' });
    const chartDates = [...chart.querySelectorAll('time')].map(time => time.getAttribute('dateTime'));
    expect(chartDates).toEqual(displayedDates);
    expect([...chart.querySelectorAll('li')].slice(0, 4).map(item => item.getAttribute('aria-label'))).toEqual([
      'Saturday, October 17, 2026: 1 completion',
      'Sunday, October 18, 2026: 1 completion',
      'Monday, October 19, 2026: no recorded completions',
      'Tuesday, October 20, 2026: 1 completion'
    ]);
    const todayLabel = new Date(`${today}T12:00:00Z`).toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC'
    });

    expect([...chart.querySelectorAll('li')].at(-1)?.getAttribute('aria-label'))
      .toBe(`${todayLabel}: no completion recorded yet, today`);
    expect(chart.querySelectorAll('.rhythm-history-view__completion-zero').length).toBe(displayedDates.length - 3);
    expect(chart.querySelectorAll('.rhythm-history-view__completion-bar')).toHaveLength(3);
    expect(within(history).getByRole('region', {
      name: 'Completion history chart; scroll horizontally for older dates'
    }).getAttribute('tabindex')).toBe('0');

    await user.click(within(history).getByRole('button', { name: 'Logged moments (3)' }));
    const loggedList = history.querySelector('.rhythm-history-view__logged-moments ol') as HTMLOListElement;
    expect([...loggedList.querySelectorAll('time')].map(time => time.getAttribute('dateTime'))).toEqual([
      '2026-10-20', '2026-10-18', '2026-10-17'
    ]);
    expect(loggedList.querySelector('.rhythm-history-view__logged-entry-date')?.textContent)
      .toContain('Time not recorded');
    expect(within(loggedList).queryByRole('button', { name: /^Edit logged moment/ })).toBeNull();
    expect(within(loggedList).queryByRole('button', { name: /^Delete logged moment/ })).toBeNull();
    expect(loggedList.querySelectorAll('li')).toHaveLength(
      [...chart.querySelectorAll('li')].reduce((total, day) => (
        total + Number(day.getAttribute('aria-label')?.match(/: (\d+) completion/)?.[1] ?? 0)
      ), 0)
    );
  });

  it.each([
    ['daily', { frequency: 'daily' } satisfies RhythmSchedule, 'Daily', 'Daily', 'Morning'],
    ['selected days', {
      frequency: 'weekly',
      weeklyMode: 'select-days',
      weekdays: [1, 3, 5]
    } satisfies RhythmSchedule, 'Select days · Mon · Wed · Fri', 'Select days · M · W · F', 'Evening'],
    ['Monday, Wednesday, Friday', {
      frequency: 'weekly',
      weekdays: [1, 3, 5]
    } satisfies RhythmSchedule, 'Mon · Wed · Fri', 'M · W · F', 'Evening'],
    ['weekday frequency', {
      frequency: 'weekly',
      weekdays: [1, 2, 3, 4, 5]
    } satisfies RhythmSchedule, 'Weekdays', 'M · T · W · R · F', 'Afternoon'],
    ['daily early morning', {
      frequency: 'daily'
    } satisfies RhythmSchedule, 'Daily', 'Daily', 'Early morning'],
    ['monthly', {
      frequency: 'monthly',
      pattern: { kind: 'dayOfMonth', day: 15 }
    } satisfies RhythmSchedule, 'Monthly · 15th', 'Monthly · 15th', 'Bedtime']
  ])('uses compact accessible Rhythm footer wording for %s schedules', (
    _label, schedule, expected, visibleExpected, timeLabel
  ) => {
    const rhythm = {
      id: 'schedule-summary-contract',
      title: 'Schedule summary',
      automation: 'manual' as const,
      status: 'Due today' as const,
      schedule,
      timeLabel
    };
    render(
      <>
        <RhythmHistoryView rhythm={rhythm} />
        <RhythmMetadata
          variant="footer"
          schedule={schedule}
          timeLabel={timeLabel}
          lastTended="Not yet tended"
        />
      </>
    );
    const history = screen.getByRole('region', { name: 'History for Schedule summary' });
    const summary = history.querySelector('.rhythm-card__details-summary-footer')!;
    const group = summary.querySelector('.rhythm-metadata-schedule-group')!;
    const visibleLabels = [...group.children]
      .filter(item => !item.classList.contains('visually-hidden'))
      .map(item => item.querySelector('span')?.textContent ?? item.textContent);
    expect(formatRhythmSchedule(schedule, 'compact')).toBe(expected);
    const visibleTimeLabel = timeLabel === 'Early morning' ? 'Early am' : timeLabel;
    expect(visibleLabels).toEqual([visibleExpected, visibleTimeLabel]);
    if (timeLabel === 'Early morning') {
      expect(group.querySelector(':scope > span:last-child > span')?.getAttribute('aria-label')).toBe('Early morning');
    }
    expect(summary.querySelectorAll('svg')).toHaveLength(3);
    expect(summary.textContent).toContain('Not yet');
    expect(summary.className).toContain('rhythm-metadata-footer');
    expect(group).toBeTruthy();
    const footerGroup = document.querySelector('.rhythm-metadata-footer:not(.rhythm-card__details-summary-footer) .rhythm-metadata-schedule-group')!;
    const footerLabels = [...footerGroup.children]
      .filter(item => !item.classList.contains('visually-hidden'))
      .map(item => item.querySelector('span')?.textContent ?? item.textContent);
    expect(visibleLabels).toEqual(footerLabels);
  });

  it('uses the active Season schedule and time in the detail summary', () => {
    const asOfDate = localDateInTimeZone(new Date(), 'UTC');
    const currentSchedule: RhythmSchedule = {
      frequency: 'weekly',
      weeklyMode: 'select-days',
      weekdays: [2, 4]
    };
    const activeSeason = createRhythmSeason(
      'effective-detail-summary',
      addCalendarDays(asOfDate, -30),
      currentSchedule,
      'bedtime'
    );
    render(
      <RhythmHistoryView
        rhythm={{
          id: 'effective-detail-summary',
          title: 'Season-backed schedule',
          automation: 'manual',
          status: 'Due today',
          schedule: currentSchedule,
          timeLabel: 'Stale time',
          scoring: {
            trackingStartDate: activeSeason.startDate,
            timeZone: 'UTC',
            scheduleHistory: [activeSeason]
          }
        }}
      />
    );
    const summary = screen.getByRole('region', { name: 'History for Season-backed schedule' })
      .querySelector('.rhythm-card__details-summary-footer')!;
    expect(summary.textContent).toContain(formatRhythmSchedule(currentSchedule, 'card-footer'));
    expect(summary.textContent).toContain(`Full schedule: ${formatRhythmSchedule(currentSchedule, 'detailed')}`);
    expect(summary.textContent).toContain('Bedtime');
    expect(summary.textContent).not.toContain('Stale time');
  });

  it('uses singular total/span wording for one actual dated record', () => {
    const singleRecordRhythm = { ...todayConnection, completionHistory: [] };
    render(
      <RhythmHistoryView
        rhythm={singleRecordRhythm}
        datedCompletions={[savedRecord('single-record', '2026-10-23', '12:00')]}
        completionHistoryAvailable
      />
    );

    const completionSection = screen.getByRole('region', { name: 'All completion history' });
    const summary = completionSection.querySelector('.rhythm-history-view__completion-summary')!;
    expect(summary.querySelector('.rhythm-history-view__completion-total strong')?.textContent).toBe('1');
    expect(summary.querySelector('.rhythm-history-view__completion-total > span')?.textContent)
      .toBe('moment tended');
    const chartDays = Math.floor((Date.parse(`${localDateString(new Date())}T00:00:00Z`)
      - Date.parse('2026-10-23T00:00:00Z')) / 86_400_000) + 1;
    expect(summary.querySelector('.rhythm-history-view__completion-span')?.textContent)
      .toBe(`across ${chartDays} ${chartDays === 1 ? 'day' : 'days'}`);
    expect(within(completionSection).getByRole('listitem', {
      name: `Friday, October 23, 2026: 1 completion${localDateString(new Date()) === '2026-10-23' ? ', today' : ''}`
    })).toBeTruthy();
  });

  it('shows Health and both breakdowns from one saved daily-occurrence result', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-30T12:00:00.000Z'));
    const user = userEvent.setup();
    const { rhythm, records } = scoredTodayFixture();
    render(
      <RhythmHistoryView
        rhythm={rhythm}
        datedCompletions={records}
        completionHistoryAvailable
      />
    );

    expect(screen.getAllByRole('meter')).toHaveLength(1);
    const healthMeter = screen.getByRole('meter', { name: 'Health score' });
    expect(Number(healthMeter.getAttribute('aria-valuenow'))).toBeCloseTo(74.4827586, 6);
    expect(healthMeter.getAttribute('aria-valuetext')).toBe('75 out of 100');
    expect(screen.getByRole('heading', { name: 'Health' })).toBeTruthy();
    expect(screen.queryByText('75% Consistency · 25% On Track')).toBeNull();
    expect(screen.queryByRole('meter', { name: 'Consistency score' })).toBeNull();
    expect(screen.queryByRole('meter', { name: 'On Track score' })).toBeNull();
    const measureToggle = screen.getByRole('button', {
      name: 'Show Health Consistency and On Track breakdown'
    });
    expect(measureToggle.getAttribute('aria-expanded')).toBe('false');
    expect(document.getElementById(measureToggle.getAttribute('aria-controls')!)?.hidden).toBe(true);
    await user.click(measureToggle);
    expect(measureToggle.getAttribute('aria-expanded')).toBe('true');
    expect(Number(screen.getByRole('meter', { name: 'Consistency score' }).getAttribute('aria-valuenow')))
      .toBeCloseTo(79.3103448275862, 6);
    expect(screen.getByRole('meter', { name: 'On Track score' }).getAttribute('aria-valuenow')).toBe('60');
    expect(screen.getByText('Follow-through over time')).toBeTruthy();
    expect(screen.getByText('How up to date you are')).toBeTruthy();
    const consistency = screen.getByRole('region', { name: 'Consistency' });
    const onTrack = screen.getByRole('region', { name: 'On Track' });
    const info = screen.getByRole('button', { name: 'Show Consistency and On Track score details' });
    const detailsId = info.getAttribute('aria-controls')!;
    expect(document.querySelectorAll('.rhythm-history-view__score-card')).toHaveLength(1);
    expect(document.querySelectorAll('.health-score-measures__item')).toHaveLength(2);
    expect(document.querySelectorAll('.rhythm-history-view__score-summary-divider')).toHaveLength(0);
    expect(document.querySelectorAll('.rhythm-history-view__score-card .rhythm-history-view__score-info')).toHaveLength(1);
    expect(info.getAttribute('aria-expanded')).toBe('false');
    expect(detailsId).toBeTruthy();
    expect(document.getElementById(detailsId)).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'Rhythm Health details' })).toBeNull();
    expect(within(consistency).queryByText('30 moments')).toBeNull();
    expect(within(onTrack).queryByText('3 days')).toBeNull();
    await user.click(info);
    expect(info.getAttribute('aria-expanded')).toBe('true');
    const dialog = screen.getByRole('dialog', { name: 'Rhythm Health details' });
    expect(document.activeElement).toBe(within(dialog).getByRole('heading', { name: 'Rhythm Health details' }));
    await user.click(within(dialog).getByRole('button', { name: 'How this Rhythm was scored' }));
    const scoreDetails = within(dialog).getByRole('region', { name: 'Rhythm Health score details score summary' });
    expect(within(scoreDetails).getByRole('meter', { name: 'Health score' }).getAttribute('aria-valuenow'))
      .toBe(healthMeter.getAttribute('aria-valuenow'));
    expect(Number(within(scoreDetails).getByRole('meter', { name: 'Consistency score' }).getAttribute('aria-valuenow')))
      .toBeCloseTo(79.3103, 4);
    expect(within(scoreDetails).getByRole('meter', { name: 'On Track score' }).getAttribute('aria-valuenow')).toBe('60');
    const details = document.getElementById(detailsId)!;
    expect(details.hidden).toBe(false);
    expect(info.getAttribute('aria-label')).toBe('Show Consistency and On Track score details');
    expect(details.classList.contains('rhythm-health-scoring-card')).toBe(true);
    const healthCalculation = details.querySelector('.rhythm-health-scoring-card__calculation') as HTMLElement;
    expect(within(healthCalculation).getByRole('heading', { name: 'How Health is calculated' })).toBeTruthy();
    expect(healthCalculation.getAttribute('aria-labelledby')).toBeTruthy();
    const weightPanels = [...healthCalculation.querySelectorAll('.rhythm-history-view__health-weight-panel')];
    expect(weightPanels).toHaveLength(2);
    expect(weightPanels.map(panel => [
      panel.querySelector('.rhythm-history-view__health-weight-value strong')?.textContent,
      panel.querySelector('.rhythm-history-view__health-weight-name')?.textContent,
      panel.querySelector('.rhythm-history-view__health-weight-formula')?.getAttribute('aria-label')
    ])).toEqual([
      ['75%', 'Consistency', '75% times 80 approximately equals 60 points'],
      ['25%', 'On Track', '25% times 60 equals 15 points']
    ]);
    expect(healthCalculation.querySelector('.rhythm-history-view__health-weight-score')).toBeNull();
    expect(healthCalculation.querySelectorAll('.rhythm-history-view__health-weight-panel svg[aria-hidden="true"]')).toHaveLength(2);
    expect(healthCalculation.textContent).toContain('75% × 80 ≈ 60 points');
    expect(healthCalculation.textContent).toContain('25% × 60 = 15 points');
    expect(healthCalculation.textContent).toContain('60 + 15 ≈ 75');
    const summaryCard = dialog.querySelector('.health-info-summary-card') as HTMLElement;
    expect(summaryCard.querySelector('.health-info-calculation')).toBeNull();
    expect(summaryCard.querySelectorAll('.health-score-measures__item')).toHaveLength(2);
    const healthDetails = details.querySelector('[aria-label="Consistency scoring evidence"]') as HTMLElement;
    const onTrackDetails = details.querySelector('[aria-label="On Track scoring evidence"]') as HTMLElement;
    expect(within(healthDetails).getByText('29', { exact: true })).toBeTruthy();
    expect(within(healthDetails).getByText('23', { exact: true })).toBeTruthy();
    const consistencyRows = [...healthDetails.querySelectorAll('.rhythm-history-view__breakdown-rows > div')];
    expect(consistencyRows.map(row => [
      row.querySelector('dt')?.textContent,
      row.querySelector('dd')?.textContent
    ])).toEqual([
      ['Last 30 days', consistencyRows[0]?.querySelector('dd')?.textContent],
      ['Completed', '23'],
      ['Scheduled', '29']
    ]);
    expect(consistencyRows[0]?.querySelector('dd')?.textContent)
      .toMatch(/^[A-Z][a-z]{2} \d{1,2}–[A-Z][a-z]{2} \d{1,2}$/);
    const healthFormula = healthDetails.querySelector('.rhythm-health-scoring-card__formula')!;
    expect(healthFormula.textContent?.replace(/\s+/g, '')).toBe('23÷29×100≈80%');
    expect(healthFormula.querySelector('strong')?.textContent).toBe('80%');

    expect(within(onTrackDetails).getByText(/Last tended/)).toBeTruthy();
    expect(within(onTrackDetails).queryByText('Today', { exact: true })).toBeNull();
    expect(within(onTrackDetails).queryByText('No deduction')).toBeNull();
    const lastTendedDate = records.at(-1)!.effectiveDate;
    expect(within(onTrackDetails).getAllByText(new RegExp(shortTestDate(lastTendedDate))).length).toBeGreaterThan(0);
    expect(within(onTrackDetails).getByText('4')).toBeTruthy();
    expect(within(onTrackDetails).getByText('Per incomplete opportunity')).toBeTruthy();
    expect(within(onTrackDetails).queryByText('Per miss')).toBeNull();
    expect(within(onTrackDetails).queryByText('Per missed occurrence')).toBeNull();
    expect(within(onTrackDetails).getByText('10 points')).toBeTruthy();
    const onTrackFormula = onTrackDetails.querySelector('.rhythm-health-scoring-card__formula')!;
    expect(onTrackFormula.textContent?.replace(/\s+/g, '')).toBe('100−(4×10)=60');
    expect(onTrackFormula.querySelector('strong')?.textContent).toBe('60');
    const onTrackItems = within(onTrackDetails).getAllByRole('listitem').map(item => {
      const label = item.querySelector('span:nth-child(2)')?.textContent?.replace(/\s+/g, ' ').trim();
      const score = item.querySelector('strong')?.textContent;
      return `${label} ${score}`;
    });
    expect(onTrackItems).toHaveLength(ON_TRACK_SCORE_HISTORY_DISPLAY_LIMIT);
    expect(within(onTrackDetails).getByRole('button', { name: 'Show full history' })).toBeTruthy();
    expect(onTrackItems.some(item => item.includes(' · Tended '))).toBe(false);
    expect(onTrackItems.some(item => item.includes(' · Grace expired '))).toBe(true);
    expect(onTrackItems.at(-2)).toContain(` · Outstanding `);
    expect(onTrackItems.at(-1)).toBe(`Today · ${shortTestDate(localDateInTimeZone(new Date(), 'UTC'))} 60`);
    const currentOccurrence = within(onTrackDetails).getAllByRole('listitem').find(item =>
      item.getAttribute('aria-label')?.startsWith('Opportunity opened on Monday, November 30, 2026')
    )!;
    expect(currentOccurrence.getAttribute('aria-label')).not.toContain('Its grace deadline has passed.');
    await user.click(within(onTrackDetails).getByRole('button', { name: 'Show full history' }));
    const allOnTrackItems = within(onTrackDetails).getAllByRole('listitem');
    expect(allOnTrackItems.length).toBeGreaterThan(ON_TRACK_SCORE_HISTORY_DISPLAY_LIMIT);
    const completedEntry = allOnTrackItems.find(item => item.getAttribute('aria-label')?.startsWith('Qualifying completion'))!;
    expect(completedEntry.getAttribute('aria-label')).toMatch(
      /Qualifying completion on .* reset the incomplete-opportunity count and On Track score to 100/
    );
    const incompleteEntries = allOnTrackItems.filter(item =>
      item.getAttribute('aria-label')?.startsWith('Opportunity opened on')
    );
    expect(incompleteEntries.some(item =>
      item.getAttribute('aria-label')?.includes('before the first qualifying Tend; On Track stays at 0')
    )).toBe(true);
    expect(incompleteEntries.some(item =>
      /10-point deduction applies\. Completing it in its eligible window restores credit\. Resulting On Track score: \d+\./
        .test(item.getAttribute('aria-label') ?? '')
    )).toBe(true);
    const todayEntry = allOnTrackItems.at(-1)!;
    expect(todayEntry.getAttribute('aria-label')).toMatch(/Current On Track state as of .* Current score: 60\./);
    expect(todayEntry.getAttribute('aria-label')).not.toMatch(/today|pending|not counted as incomplete/i);
    expect(healthDetails.querySelector('.rhythm-health-scoring-card__note')).toBeNull();
    expect(onTrackDetails.querySelector('.rhythm-health-scoring-card__note')).toBeNull();
    expect(within(healthDetails).queryByText(/eligible due occurrence counts once|overdue time|pre-activation|Foundation-weighted|Health windows are/)).toBeNull();
    expect(within(onTrackDetails).queryByText(/calendar-day span|floors at zero|rules for weekly/)).toBeNull();
    expect(within(healthDetails).queryByText(/76\.7|→/)).toBeNull();
    expect(within(details).getByRole('heading', { name: 'Recent score history' })).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Back to Rhythm details' }));
    await waitFor(() => expect(document.activeElement).toBe(info));
  });

  it('explains shared monthly-period credit while retaining every logged moment', async () => {
    const user = userEvent.setup();
    const trackingStartDate = '2026-10-01';
    const schedule: RhythmSchedule = {
      frequency: 'monthly',
      pattern: { kind: 'dayOfMonth', day: 1 }
    };
    const records = [
      savedRecord('period-oct-17', '2026-10-17', '09:00'),
      savedRecord('period-oct-18', '2026-10-18', '09:00'),
      savedRecord('period-oct-20', '2026-10-20', '09:00')
    ];
    const rhythm = {
      ...todayConnection,
      id: 'monthly-period-copy',
      schedule,
      createdLocalDate: trackingStartDate,
      createdTimeZone: 'UTC',
      scoring: {
        trackingStartDate,
        timeZone: 'UTC',
        scheduleHistory: [createRhythmSeason('monthly-period-copy', trackingStartDate, schedule)]
      },
      completionHistory: []
    };
    render(
      <RhythmHistoryView
        rhythm={rhythm}
        datedCompletions={records}
        completionHistoryAvailable
      />
    );
    const history = screen.getByRole('region', { name: `History for ${todayConnection.title}` });
    await user.click(within(history).getByRole('button', {
      name: 'Show Consistency and On Track score details'
    }));
    const scoreDetails = screen.getByRole('dialog', { name: 'Rhythm Health details' });
    await user.click(within(scoreDetails).getByRole('button', { name: 'How this Rhythm was scored' }));
    expect(within(scoreDetails).getByText(
      'Any completion in its eligible calendar period counts once; extra logs stay in your history.'
    )).toBeTruthy();
    await user.click(within(scoreDetails).getByRole('button', { name: 'Show full history' }));
    expect(within(scoreDetails).getByRole('listitem', {
      name: /Completion on .*October 17, 2026 satisfied the occurrence due .*October 1, 2026 within its eligible period, .*October 1, 2026–.*October 31, 2026\. Extra logs stay in your history\./
    })).toBeTruthy();
    expect(within(history).getByRole('button', { name: 'Logged moments (3)' })).toBeTruthy();
  });

  it('explains once-weekly credit by any day while retaining the planned weekday', async () => {
    const user = userEvent.setup();
    const asOfDate = localDateInTimeZone(new Date(), 'UTC');
    const trackingStartDate = addCalendarDays(asOfDate, -2);
    const schedule: RhythmSchedule = { frequency: 'weekly', weekdays: [5] };
    const rhythm = rhythmForSchedule(schedule, trackingStartDate);
    const completion: DatedRhythmCompletion = {
      ...savedRecord('weekly-early', asOfDate, '12:00'),
      rhythmId: rhythm.id
    };
    render(
      <RhythmHistoryView
        rhythm={rhythm}
        datedCompletions={[completion]}
        completionHistoryAvailable
      />
    );
    const history = screen.getByRole('region', { name: `History for ${todayConnection.title}` });
    await user.click(within(history).getByRole('button', {
      name: 'Show Consistency and On Track score details'
    }));
    const scoreDetails = screen.getByRole('dialog', { name: 'Rhythm Health details' });
    expect(within(scoreDetails).getByText(
      /Once each week\. Any day counts; Friday is your planned day\. Each eligible week counts once\./
    )).toBeTruthy();
    expect(within(scoreDetails).getByText('Dates')).toBeTruthy();
  });

  it('renders eligible Consistency occurrences and independently scores Custom On Track', async () => {
    const user = userEvent.setup();
    const asOfDate = localDateInTimeZone(new Date(), 'UTC');
    const trackingStartDate = addCalendarDays(asOfDate, -900);
    const cases: { schedule: RhythmSchedule; frequencyName: string }[] = [
      { schedule: { frequency: 'daily' }, frequencyName: 'Daily' },
      { schedule: { frequency: 'weekly', weekdays: [1, 3, 5] }, frequencyName: 'Weekly' },
      { schedule: { frequency: 'weekly', weekdays: [1] }, frequencyName: 'Weekly' },
      { schedule: { frequency: 'weekly', weekdays: [1], weeklyMode: 'select-days' }, frequencyName: 'Weekly' },
      { schedule: { frequency: 'monthly', pattern: { kind: 'dayOfMonth', day: 15 } }, frequencyName: 'Monthly' },
      { schedule: { frequency: 'quarterly', monthInQuarter: 1, pattern: { kind: 'dayOfMonth', day: 15 } }, frequencyName: 'Quarterly' },
      { schedule: { frequency: 'yearly', month: 1, pattern: { kind: 'dayOfMonth', day: 15 } }, frequencyName: 'Yearly' }
    ];

    for (const [index, fixture] of cases.entries()) {
      const view = render(
        <RhythmHistoryView
          rhythm={{ ...rhythmForSchedule(fixture.schedule, trackingStartDate), id: `frequency-fixture-${index}` }}
          completionHistoryAvailable
        />
      );
      await openRhythmScoringDetails(user);
      const consistencyEvidence = screen.getByRole('region', { name: 'Consistency scoring evidence' });
      expect(within(consistencyEvidence).getByText('Scheduled')).toBeTruthy();
      expect(within(consistencyEvidence).getByText('Completed')).toBeTruthy();
      const measurement = consistencyEvidence.querySelector('.rhythm-health-scoring-card__measurement')!;
      expect(measurement.querySelector('strong')?.textContent).toBe(fixture.frequencyName);
      expect(measurement.textContent).toMatch(
        new RegExp(`^${fixture.frequencyName} frequency based on \\d+ days of tracking\\.$`)
      );
      expect(measurement.querySelectorAll('strong')).toHaveLength(1);
      expect(within(consistencyEvidence).getByText(
        fixture.schedule.frequency === 'daily' ? 'Last 30 days' : 'Dates'
      )).toBeTruthy();
      if (fixture.schedule.frequency === 'monthly'
        || fixture.schedule.frequency === 'quarterly'
        || fixture.schedule.frequency === 'yearly') {
        expect(within(consistencyEvidence).getByText(
          'Any completion in its eligible calendar period counts once; extra logs stay in your history.'
        )).toBeTruthy();
      }
      view.unmount();
    }

    const customSchedule: RhythmSchedule = {
      frequency: 'custom',
      unit: 'days',
      interval: 3,
      startDate: trackingStartDate
    };
    render(
      <RhythmHistoryView
        rhythm={rhythmForSchedule(customSchedule, trackingStartDate)}
        completionHistoryAvailable
      />
    );
    await openRhythmScoringDetails(user);
    expect(screen.getByText('Consistency for Custom intervals is unavailable because a lookback policy has not been approved.')).toBeTruthy();
    const details = screen.getByRole('dialog', { name: 'Rhythm Health details' });
    expect(within(details).getByRole('meter', { name: 'On Track score' }).getAttribute('aria-valuenow'))
      .toMatch(/^\d+$/);
    expect(screen.queryByRole('list', { name: /eligible .* occurrences from/ })).toBeNull();
    expect(screen.queryByText(/÷ .* × 100/)).toBeNull();
  });

  it('offers an explicit schedule-conversion action for descriptive cadence without inferring weekdays', async () => {
    const user = userEvent.setup();
    const onChooseSchedule = vi.fn();
    const cadenceOnly = {
      ...todayConnection,
      cadence: '3 times a week',
      completionHistory: []
    };
    delete cadenceOnly.schedule;
    delete cadenceOnly.scoring;
    render(
      <RhythmHistoryView
        rhythm={cadenceOnly}
        completionHistoryAvailable
        onChooseSchedule={onChooseSchedule}
      />
    );
    await openRhythmScoringDetails(user);
    expect(document.querySelector('.rhythm-health-scoring-card__unscored')?.textContent)
      .toBe('Choose a schedule to calculate On Track. Descriptive cadence alone does not define due dates.');
    const conversion = screen.getByRole('button', { name: 'Choose a schedule to calculate On Track' });
    await user.click(conversion);
    expect(onChooseSchedule).toHaveBeenCalledOnce();
    expect(screen.queryByRole('meter', { name: 'On Track score' })).toBeNull();
  });

  it('shows five recent On Track entries and discloses full history without changing scores', async () => {
    const user = userEvent.setup();
    const asOfDate = localDateInTimeZone(new Date(), 'UTC');
    const trackingStartDate = addCalendarDays(asOfDate, -20);
    const rhythm = {
      ...rhythmForSchedule({ frequency: 'daily' }, trackingStartDate),
      timeOfDay: 'anytime' as const,
      scoring: {
        ...rhythmForSchedule({ frequency: 'daily' }, trackingStartDate).scoring,
        scheduleHistory: [createRhythmSeason('history-fixture', trackingStartDate, { frequency: 'daily' }, 'anytime')]
      },
      completionHistory: [{ id: 'initial-completion', effectiveDate: trackingStartDate }]
    };
    const { rerender } = render(
      <RhythmHistoryView rhythm={rhythm} completionHistoryAvailable />
    );
    await openRhythmScoringDetails(user);

    const timeline = screen.getByRole('list', { name: 'On Track score changes' });
    const details = screen.getByRole('dialog', { name: 'Rhythm Health details' });
    const initialScore = within(details).getByRole('meter', { name: 'On Track score' }).getAttribute('aria-valuenow');
    const initialFormula = document.querySelector('.rhythm-health-scoring-card__metric[aria-label="On Track scoring evidence"] .rhythm-health-scoring-card__formula')?.textContent;
    const displayedEntries = within(timeline).getAllByRole('listitem');
    expect(displayedEntries.length).toBeLessThanOrEqual(ON_TRACK_SCORE_HISTORY_DISPLAY_LIMIT);
    expect(details.querySelector('.rhythm-health-scoring-card__history-count')?.textContent)
      .toBe('Last 30 days · Latest 5 entries');
    expect(screen.getByRole('button', { name: 'Show full history' })).toBeTruthy();
    expect(within(timeline).getAllByRole('listitem').at(-1)?.querySelector('span:nth-child(2)')?.textContent)
      .toBe(`Today · ${shortTestDate(asOfDate)}`);
    expect(displayedEntries.map(item => item.textContent).join(' '))
      .toMatch(/more incomplete opportunities/);

    expect(within(details).getByRole('meter', { name: 'On Track score' }).getAttribute('aria-valuenow')).toBe(initialScore);
    expect(document.querySelector('.rhythm-health-scoring-card__metric[aria-label="On Track scoring evidence"] .rhythm-health-scoring-card__formula')?.textContent)
      .toBe(initialFormula);
    await user.click(screen.getByRole('button', { name: 'Show full history' }));
    expect(within(timeline).getAllByRole('listitem').length).toBeGreaterThan(ON_TRACK_SCORE_HISTORY_DISPLAY_LIMIT);
    await user.click(screen.getByRole('button', { name: 'Show recent history' }));
    expect(within(timeline).getAllByRole('listitem')).toHaveLength(ON_TRACK_SCORE_HISTORY_DISPLAY_LIMIT);

    rerender(
      <RhythmHistoryView
        rhythm={{
          ...rhythmForSchedule({ frequency: 'daily' }, addCalendarDays(asOfDate, -2)),
          timeOfDay: 'anytime',
          timeLabel: undefined
        }}
        completionHistoryAvailable
      />
    );
    expect(screen.getByRole('button', { name: 'Show Consistency and On Track score details' })
      .getAttribute('aria-expanded')).toBe('false');
    await user.click(screen.getByRole('button', { name: 'Show Consistency and On Track score details' }));
    await user.click(screen.getByRole('button', { name: 'How this Rhythm was scored' }));
    expect(screen.getByRole('list', { name: 'On Track score changes' })).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'On Track score changes' })).getAllByRole('listitem'))
      .toHaveLength(4);
    expect(screen.getByText('Last 30 days')).toBeTruthy();
    expect(screen.queryByText('Latest 5 entries')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Show full history' })).toBeNull();
  });

  it('limits Recent history across Seasons without truncating older completion records', async () => {
    const user = userEvent.setup();
    const asOfDate = localDateInTimeZone(new Date(), 'UTC');
    const trackingStartDate = addCalendarDays(asOfDate, -70);
    const currentSeasonStart = addCalendarDays(asOfDate, -20);
    const oldCompletionDate = addCalendarDays(trackingStartDate, 7);
    const recentCompletionDate = addCalendarDays(asOfDate, -10);
    const weekday = new Date(`${trackingStartDate}T12:00:00Z`).getUTCDay() as RhythmWeekday;
    const firstSchedule: RhythmSchedule = { frequency: 'weekly', weekdays: [weekday] };
    const currentSchedule: RhythmSchedule = { frequency: 'daily' };
    const rhythm = {
      ...rhythmForSchedule(currentSchedule, trackingStartDate),
      createdLocalDate: trackingStartDate,
      scoring: {
        trackingStartDate,
        timeZone: 'UTC',
        scheduleHistory: [
          createRhythmSeason(todayConnection.id, trackingStartDate, firstSchedule),
          createRhythmSeason(todayConnection.id, currentSeasonStart, currentSchedule)
        ]
      }
    };
    render(
      <RhythmHistoryView
        rhythm={rhythm}
        datedCompletions={[
          savedRecord('older-season-completion', oldCompletionDate, '12:00'),
          savedRecord('recent-season-completion', recentCompletionDate, '12:00')
        ]}
        completionHistoryAvailable
      />
    );
    const history = screen.getByRole('region', { name: `History for ${todayConnection.title}` });
    await user.click(within(history).getByRole('button', {
      name: 'Show Consistency and On Track score details'
    }));
    const details = screen.getByRole('dialog', { name: 'Rhythm Health details' });
    await user.click(within(details).getByRole('button', { name: 'How this Rhythm was scored' }));
    const timeline = within(details).getByRole('list', { name: 'On Track score changes' });
    const scoreBeforeToggle = within(details).getByRole('meter', { name: 'On Track score' }).getAttribute('aria-valuenow');
    const recentLabels = within(timeline).getAllByRole('listitem').map(item => item.getAttribute('aria-label') ?? '');
    expect(recentLabels.length).toBeLessThanOrEqual(ON_TRACK_SCORE_HISTORY_DISPLAY_LIMIT);
    expect(recentLabels.join(' ')).not.toContain(shortTestDate(oldCompletionDate));
    expect(within(details).getByText('Last 30 days')).toBeTruthy();
    expect(within(details).getByRole('button', { name: 'Show full history' })).toBeTruthy();

    await user.click(within(details).getByRole('button', { name: 'Show full history' }));
    const fullLabels = within(timeline).getAllByRole('listitem').map(item => item.getAttribute('aria-label') ?? '');
    expect(fullLabels.join(' ')).toContain(`Rhythm created on ${longTestDate(trackingStartDate)}`);
    expect(fullLabels.join(' ')).toContain(`Schedule changed on ${longTestDate(currentSeasonStart)}`);
    expect(within(details).getByRole('meter', { name: 'On Track score' }).getAttribute('aria-valuenow'))
      .toBe(scoreBeforeToggle);
    await user.click(within(details).getByRole('button', { name: 'Show recent history' }));
    expect(within(timeline).getAllByRole('listitem').map(item => item.getAttribute('aria-label') ?? '').join(' '))
      .not.toContain(`Rhythm created on ${shortTestDate(trackingStartDate)}`);

    await user.click(within(details).getByRole('button', { name: 'Back to Rhythm details' }));
    await user.click(within(history).getByRole('button', { name: 'Logged moments (2)' }));
    expect([...history.querySelectorAll('.rhythm-history-view__logged-entry')]
      .map(entry => entry.querySelector('time')?.getAttribute('dateTime')))
      .toEqual([recentCompletionDate, oldCompletionDate]);
  });

  it('renders only the inclusive 30-day Recent window and restores older dates only in Full history', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-05T12:00:00.000Z'));
    try {
      const trackingStartDate = '2026-09-22';
      const schedule: RhythmSchedule = { frequency: 'daily' };
      render(
        <RhythmHistoryView
          rhythm={{
            ...todayConnection,
            schedule,
            createdLocalDate: trackingStartDate,
            createdTimeZone: 'UTC',
            completionHistory: [],
            scoring: {
              trackingStartDate,
              timeZone: 'UTC',
              scheduleHistory: [createRhythmSeason(todayConnection.id, trackingStartDate, schedule)]
            }
          }}
          completionHistoryAvailable
        />
      );
      fireEvent.click(screen.getByRole('button', { name: 'Show Consistency and On Track score details' }));
      fireEvent.click(screen.getByRole('button', { name: 'How this Rhythm was scored' }));

      const timeline = screen.getByRole('list', { name: 'On Track score changes' });
      const labels = () => within(timeline).getAllByRole('listitem')
        .map(item => item.getAttribute('aria-label') ?? '').join(' ');
      expect(labels()).not.toContain('September 22, 2026');
      expect(labels()).not.toContain('October 6, 2026');
      expect(labels()).toContain('October 7, 2026');
      expect(labels()).toContain('November 5, 2026');

      fireEvent.click(screen.getByRole('button', { name: 'Show full history' }));
      expect(labels()).toContain('September 22, 2026');

      fireEvent.click(screen.getByRole('button', { name: 'Show recent history' }));
      expect(labels()).not.toContain('September 22, 2026');
      expect(labels()).not.toContain('October 6, 2026');
      expect(labels()).toContain('October 7, 2026');
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the scoring card summary keyboard-operable and displays valid zero contributions', async () => {
    const user = userEvent.setup();
    const asOfDate = localDateInTimeZone(new Date(), 'UTC');
    const rhythm = rhythmForSchedule(
      { frequency: 'daily' },
      addCalendarDays(asOfDate, -40)
    );
    const { rerender } = render(<RhythmHistoryView rhythm={rhythm} completionHistoryAvailable />);
    expect(screen.getByRole('meter', { name: 'Health score' }).getAttribute('aria-valuenow')).toBe('0');
    await user.click(screen.getByRole('button', { name: 'Show Consistency and On Track score details' }));

    const dialog = screen.getByRole('dialog', { name: 'Rhythm Health details' });
    const disclosure = within(dialog).getByRole('button', { name: 'How this Rhythm was scored' });
    const contributionDisclosure = within(dialog).getByRole('button', {
      name: 'How this Rhythm contributes'
    });
    const content = document.getElementById(disclosure.getAttribute('aria-controls')!)!;
    const contributionContent = document.getElementById(contributionDisclosure.getAttribute('aria-controls')!)!;
    expect(disclosure.classList.contains('health-details-expandable-header')).toBe(true);
    expect(contributionDisclosure.className).toBe(disclosure.className);
    expect(disclosure.querySelector('.disclosure-chevron')).toBeTruthy();
    expect(contributionDisclosure.querySelector('.disclosure-chevron')).toBeTruthy();
    expect(disclosure.getAttribute('aria-expanded')).toBe('false');
    expect(contributionDisclosure.getAttribute('aria-expanded')).toBe('false');
    expect(content.hidden).toBe(true);
    expect(contributionContent.hidden).toBe(true);
    expect(within(dialog).queryByText('— unavailable · 0 is a valid score')).toBeNull();
    expect(within(dialog).getByRole('meter', { name: 'Health score' }).getAttribute('aria-valuenow')).toBe('0');
    expect(within(dialog).getByRole('meter', { name: 'Consistency score' }).getAttribute('aria-valuenow')).toBe('0');
    expect(within(dialog).getByRole('meter', { name: 'On Track score' }).getAttribute('aria-valuenow')).toBe('0');

    disclosure.focus();
    await user.keyboard('{Enter}');
    expect(disclosure.getAttribute('aria-expanded')).toBe('true');
    expect(content.hidden).toBe(false);
    expect(contributionDisclosure.getAttribute('aria-expanded')).toBe('false');
    expect(contributionContent.hidden).toBe(true);
    expect(within(content).getByLabelText('75% times 0 equals 0 points')).toBeTruthy();
    expect(within(content).getByLabelText('25% times 0 equals 0 points')).toBeTruthy();

    await user.click(contributionDisclosure);
    expect(disclosure.getAttribute('aria-expanded')).toBe('true');
    expect(contributionDisclosure.getAttribute('aria-expanded')).toBe('true');
    expect(contributionContent.hidden).toBe(false);

    const nestedExplanation = within(contributionContent).getByRole('button', { name: 'About Rhythm scoring' });
    await user.click(nestedExplanation);
    expect(screen.getByRole('dialog', { name: 'Rhythm scoring' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Close scoring explanation' }));
    expect(disclosure.getAttribute('aria-expanded')).toBe('true');
    expect(contributionDisclosure.getAttribute('aria-expanded')).toBe('true');

    rerender(<RhythmHistoryView rhythm={rhythm} completionHistoryAvailable />);
    expect(screen.getByRole('button', { name: 'How this Rhythm was scored' }).getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button', { name: 'How this Rhythm contributes' }).getAttribute('aria-expanded')).toBe('true');

    await user.click(within(dialog).getByRole('button', { name: 'Back to Rhythm details' }));
    expect(screen.queryByRole('dialog', { name: 'Rhythm Health details' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Show Consistency and On Track score details' }));
    const reopenedDialog = screen.getByRole('dialog', { name: 'Rhythm Health details' });
    expect(within(reopenedDialog).getByRole('button', { name: 'How this Rhythm was scored' })
      .getAttribute('aria-expanded')).toBe('false');
    expect(within(reopenedDialog).getByRole('button', { name: 'How this Rhythm contributes' })
      .getAttribute('aria-expanded')).toBe('false');
  });

  it('keeps a completed-today state visible when the short timeline has no disclosure', async () => {
    const user = userEvent.setup();
    const asOfDate = localDateInTimeZone(new Date(), 'UTC');
    const rhythm = rhythmForSchedule({ frequency: 'daily' }, asOfDate);
    const record = {
      ...savedRecord('completed-today', asOfDate, '12:00'),
      rhythmId: rhythm.id
    };
    render(
      <RhythmHistoryView
        rhythm={rhythm}
        datedCompletions={[record]}
        completionHistoryAvailable
      />
    );
    await openRhythmScoringDetails(user);
    const timeline = screen.getByRole('list', { name: 'On Track score changes' });
    expect(within(timeline).getAllByRole('listitem')).toHaveLength(2);
    const todayEntry = within(timeline).getAllByRole('listitem').find(item =>
      item.getAttribute('aria-label')?.startsWith('Qualifying completion')
    )!;
    expect(todayEntry.querySelector('span:nth-child(2)')?.textContent)
      .toBe(`${shortTestDate(asOfDate)} · Tended`);
    expect(todayEntry.getAttribute('aria-label')).toMatch(
      /Qualifying completion on .* reset the incomplete-opportunity count and On Track score to 100/
    );
    expect(screen.queryByRole('button', { name: 'Show earlier steps' })).toBeNull();
    const details = screen.getByRole('dialog', { name: 'Rhythm Health details' });
    expect(within(details).getByRole('meter', { name: 'On Track score' }).getAttribute('aria-valuenow')).toBe('100');
  });

  it('labels a pending current date as current state rather than as a missed occurrence', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const scoringInstant = new Date('2026-11-27T19:00:00.000Z');
    vi.setSystemTime(scoringInstant);
    const user = userEvent.setup();
    const asOfDate = localDateInTimeZone(scoringInstant, 'UTC');
    const rhythm = rhythmForSchedule({ frequency: 'daily' }, addCalendarDays(asOfDate, -2));
    render(<RhythmHistoryView rhythm={rhythm} completionHistoryAvailable />);
    await openRhythmScoringDetails(user);
    const timeline = screen.getByRole('list', { name: 'On Track score changes' });
    const entries = within(timeline).getAllByRole('listitem');
    expect(entries.map(entry => entry.querySelector('span:nth-child(2)')?.textContent)).toEqual([
      `${shortTestDate(addCalendarDays(asOfDate, -2))} · Created`,
      `${shortTestDate(addCalendarDays(asOfDate, -2))} · Grace expired`,
      `1 more incomplete opportunities · ${shortTestDate(addCalendarDays(asOfDate, -1))}–${shortTestDate(addCalendarDays(asOfDate, -1))}`,
      `Today · ${shortTestDate(asOfDate)}`
    ]);
    expect(entries[1]?.getAttribute('aria-label')).toMatch(/Opportunity opened on/);
    expect(entries[2]?.getAttribute('aria-label')).not.toMatch(/today is pending and is not counted as incomplete/);
  });

  it('keeps schedule changes distinct in the compact On Track history', async () => {
    const user = userEvent.setup();
    const asOfDate = localDateInTimeZone(new Date(), 'UTC');
    const trackingStartDate = addCalendarDays(asOfDate, -5);
    const changeDate = addCalendarDays(asOfDate, -2);
    const earlierSchedule = { frequency: 'daily' as const };
    const currentSchedule = { frequency: 'weekly' as const, weekdays: [1] as (1)[] };
    const rhythm = {
      ...rhythmForSchedule(currentSchedule, trackingStartDate),
      scoring: {
        trackingStartDate,
        timeZone: 'UTC',
        scheduleHistory: [
          createRhythmSeason(todayConnection.id, trackingStartDate, earlierSchedule),
          createRhythmSeason(todayConnection.id, changeDate, currentSchedule)
        ]
      }
    };
    render(<RhythmHistoryView rhythm={rhythm} completionHistoryAvailable />);
    await openRhythmScoringDetails(user);
    const timeline = screen.getByRole('list', { name: 'On Track score changes' });
    const scheduleChange = within(timeline).getAllByRole('listitem').find(entry =>
      entry.querySelector('span:nth-child(2)')?.textContent === `${shortTestDate(changeDate)} · Schedule changed`
    );
    expect(scheduleChange).toBeTruthy();
    expect(scheduleChange?.getAttribute('aria-label')).toMatch(
      /Schedule changed on .* On Track score at that point: \d+\./
    );
  });

  it('toggles both score breakdowns with the shared Info control by pointer and keyboard', async () => {
    const user = userEvent.setup();
    render(<RhythmHistoryView rhythm={todayConnection} />);
    const info = screen.getByRole('button', { name: 'Show Consistency and On Track score details' });
    const detailsId = info.getAttribute('aria-controls')!;

    await user.click(info);
    expect(screen.getByRole('dialog', { name: 'Rhythm Health details' })).toBeTruthy();
    expect(document.getElementById(detailsId)).toBeTruthy();
    expect(info.getAttribute('aria-expanded')).toBe('true');

    const dialog = screen.getByRole('dialog', { name: 'Rhythm Health details' });
    const back = within(dialog).getByRole('button', { name: 'Back to Rhythm details' });
    expect(within(dialog).queryByRole('button', { name: 'Close Health details' })).toBeNull();
    expect(dialog.querySelector('.money-goal-dialog__title-row')?.contains(back)).toBe(true);
    expect(back.nextElementSibling).toBe(within(dialog).getByRole('heading', { name: 'Rhythm Health details' }));
    await user.click(back);
    expect(screen.queryByRole('dialog', { name: 'Rhythm Health details' })).toBeNull();
    expect(info.getAttribute('aria-expanded')).toBe('false');
    await waitFor(() => expect(document.activeElement).toBe(info));

    await user.keyboard('{Enter}');
    expect(screen.getByRole('dialog', { name: 'Rhythm Health details' })).toBeTruthy();
    expect(info.getAttribute('aria-expanded')).toBe('true');
    const keyboardBack = screen.getByRole('button', { name: 'Back to Rhythm details' });
    keyboardBack.focus();
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('dialog', { name: 'Rhythm Health details' })).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(info));
    await user.keyboard(' ');
    expect(screen.getByRole('dialog', { name: 'Rhythm Health details' })).toBeTruthy();
    expect(info.getAttribute('aria-expanded')).toBe('true');
  });

  it('derives the automatic start from the oldest dated completion and shows short-history context', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 24, 23, 0, 0));
    const user = userEvent.setup();
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const currentDate = localDateInTimeZone(new Date(), timeZone);
    const firstRecordedDate = addCalendarDays(currentDate, -3);
    render(
      <RhythmHistoryView
        rhythm={{ ...todayConnection, completionHistory: [] }}
        datedCompletions={[{
          ...savedRecord('first-recorded', firstRecordedDate, '12:00'),
          timeZone
        }]}
        completionHistoryAvailable
      />
    );
    await user.click(screen.getByRole('button', {
      name: 'Show Health Consistency and On Track breakdown'
    }));
    expect(screen.getByRole('meter', { name: 'On Track score' }).getAttribute('aria-valuenow')).toBe('70');
    const consistency = screen.getByRole('meter', { name: 'Consistency score' });
    expect(Number(consistency.getAttribute('aria-valuenow'))).toBeCloseTo(33.333, 3);
    expect(consistency).toBeTruthy();
    await openRhythmScoringDetails(user);
    expect(document.querySelector('.rhythm-health-scoring-card__measurement')?.textContent)
      .toBe('Daily frequency based on 3 days of tracking.');
    expect(screen.queryByRole('button', { name: 'Set tracking start' })).toBeNull();
  });

  it('explains a zero On Track score from missed dates before the first completion', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 24, 23, 0, 0));
    const user = userEvent.setup();
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const currentDate = localDateInTimeZone(new Date(), timeZone);
    const trackingStartDate = addCalendarDays(currentDate, -2);
    render(
      <RhythmHistoryView
        rhythm={{
          ...todayConnection,
          schedule: { frequency: 'daily' },
          createdLocalDate: trackingStartDate,
          createdTimeZone: timeZone,
          completionHistory: []
        }}
        completionHistoryAvailable
      />
    );
    await user.click(screen.getByRole('button', {
      name: 'Show Health Consistency and On Track breakdown'
    }));

    expect(screen.getByRole('button', { name: 'Logged moments (0)' })).toBeTruthy();
    expect(screen.getByRole('meter', { name: 'On Track score' }).getAttribute('aria-valuenow')).toBe('0');
    await openRhythmScoringDetails(user);
    const breakdown = screen.getByRole('dialog', { name: 'Rhythm Health details' });
    const incompleteOccurrences = within(breakdown).getByText('Incomplete opportunities');
    expect(incompleteOccurrences.parentElement?.querySelector('dd')?.textContent).toBe('2');
    expect(breakdown.textContent).toContain('0 until the first qualifying Tend');
    expect(within(breakdown).getAllByRole('listitem', {
      name: /before the first qualifying Tend; On Track stays at 0/
    })).toHaveLength(1);
    expect(within(breakdown).getByRole('listitem', {
      name: /On Track remained at 0 through 1 additional incomplete opportunity/
    })).toBeTruthy();
  });

  it('shows the selected Rhythm identity, updates its schedule, and restores focus when dismissed', async () => {
    const user = userEvent.setup();
    const takeAWalk = todayRhythms.find(rhythm => rhythm.id === 'sample-walk')!;
    const { rerender } = render(<RhythmHistoryView rhythm={takeAWalk} completionHistoryAvailable />);

    const info = screen.getByRole('button', { name: 'Show Consistency and On Track score details' });
    await user.click(info);
    const dialog = screen.getByRole('dialog', { name: 'Rhythm Health details' });
    const identity = within(dialog).getByRole('group', {
      name: 'Rhythm identity: Take a walk, 3 times a week · Afternoon'
    });
    expect(identity.querySelector('strong')?.textContent).toBe('Take a walk');
    expect(identity.querySelector('.rhythm-health-identity__schedule')?.textContent)
      .toBe('3 times a week · Afternoon');
    const summary = dialog.querySelector('.health-score-breakdown')!;
    expect(identity.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(identity.querySelector('.rhythm-health-identity__repeat-icon')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Back to Rhythm details' }));
    await waitFor(() => expect(document.activeElement).toBe(info));

    const schedule: RhythmSchedule = { frequency: 'weekly', weekdays: [1, 2, 3, 4, 5] };
    const weekdays = {
      ...takeAWalk,
      id: 'weekday-rhythm',
      title: 'A very long Rhythm name that should wrap without clipping',
      cadence: undefined,
      schedule,
      timeOfDay: 'afternoon' as const,
      timeLabel: undefined
    };
    rerender(<RhythmHistoryView rhythm={weekdays} completionHistoryAvailable />);
    await user.click(screen.getByRole('button', { name: 'Show Consistency and On Track score details' }));
    expect(screen.getByRole('group', {
      name: 'Rhythm identity: A very long Rhythm name that should wrap without clipping, Weekdays · Afternoon'
    })).toBeTruthy();
  });

  it('omits the identity schedule line when no schedule parts are available', async () => {
    const user = userEvent.setup();
    const rhythm: RhythmPreview = {
      id: 'unscheduled-identity',
      title: 'Unscheduled practice',
      automation: 'manual',
      status: 'Due today'
    };
    render(<RhythmHistoryView rhythm={rhythm} />);
    await user.click(screen.getByRole('button', { name: 'Show Consistency and On Track score details' }));
    const identity = screen.getByRole('group', { name: 'Rhythm identity: Unscheduled practice' });
    expect(identity.querySelector('.rhythm-health-identity__schedule')).toBeNull();
  });

  it('announces the short confirmed tracking period beside the matching breakdown', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 24, 23, 0, 0));
    const user = userEvent.setup();
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const currentDate = localDateInTimeZone(new Date(), timeZone);
    const trackingStartDate = addCalendarDays(currentDate, -3);
    const schedule = { frequency: 'daily' as const };
    render(
      <RhythmHistoryView
        rhythm={{
          ...todayConnection,
          schedule,
          scoring: {
            trackingStartDate,
            timeZone,
            scheduleHistory: [createRhythmSeason('history-fixture', trackingStartDate, schedule)]
          },
          completionHistory: []
        }}
        datedCompletions={[
          savedRecord('short-history-one', trackingStartDate, '12:00'),
          savedRecord('short-history-two', addCalendarDays(trackingStartDate, 1), '12:00')
        ].map(record => ({ ...record, timeZone }))}
        completionHistoryAvailable
      />
    );

    await user.click(screen.getByRole('button', {
      name: 'Show Health Consistency and On Track breakdown'
    }));
    expect(Number(screen.getByRole('meter', { name: 'Consistency score' }).getAttribute('aria-valuenow')))
      .toBeCloseTo(66.6667, 4);
    expect(screen.getByRole('meter', { name: 'Consistency score' }).getAttribute('aria-valuetext'))
      .toBe('67 out of 100');
    expect(screen.getByRole('meter', { name: 'On Track score' }).getAttribute('aria-valuenow')).toBe('80');
    expect(screen.getByRole('meter', { name: 'Health score' }).getAttribute('aria-valuenow')).toBe('70');
    await user.click(screen.getByRole('button', { name: 'Show Consistency and On Track score details' }));
    const details = screen.getByRole('dialog', { name: 'Rhythm Health details' });
    const measurement = details.querySelector('.rhythm-health-scoring-card__measurement')!;
    expect(measurement.textContent).toBe('Daily frequency based on 3 days of tracking.');
    expect(measurement.querySelector('strong')?.textContent).toBe('Daily');
    expect(details.querySelector('.rhythm-health-scoring-card__metric[aria-label="Consistency scoring evidence"] .rhythm-health-scoring-card__formula')?.textContent?.replace(/\s+/g, ''))
      .toBe('2÷3×100≈67%');
  });

  it('orders history metadata and actual associations before schedule metadata', () => {
    render(
      <RhythmHistoryView
        rhythm={{ ...connection, categoryIds: ['marriage', 'faith'] }}
        people={syntheticPeople.slice(0, 2)}
        onPersonSelect={() => undefined}
      />
    );

    const metadata = document.querySelector('.rhythm-card--details-summary') as HTMLElement;
    const header = document.querySelector('.rhythm-history-view__rhythm-header') as HTMLElement;
    expect(within(header).getByRole('heading', { name: 'Daily Connection' })).toBeTruthy();
    const description = within(metadata).getByText('Make a little room each day to connect in a way that fits your life.') as HTMLElement;
    const associations = within(metadata).getByRole('group', {
      name: 'People and categories associated with Daily Connection'
    }) as HTMLElement;
    const people = within(associations).getByRole('group', {
      name: 'People associated with Daily Connection'
    }) as HTMLElement;
    const categories = within(associations).getAllByRole('group', { name: / category$/ });
    const schedule = within(metadata).getByText('5 times a week') as HTMLElement;
    const order = (before: Node, after: Node) => Boolean(
      before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING
    );

    expect(order(description, associations)).toBe(true);
    expect(order(people, categories[0]!)).toBe(true);
    expect(order(associations, schedule)).toBe(true);
    expect(within(associations).getAllByRole('img').map(icon => icon.getAttribute('aria-label'))).toEqual([
      'Faith',
      'Marriage'
    ]);
  });

  it('uses the five shared detail cards and shows workout mode only for its configured Rhythm', () => {
    const workoutRhythm: RhythmPreview = {
      ...todayConnection,
      id: 'weekday-workout',
      title: 'Weekday Workout',
      categoryIds: ['health'],
      primaryFoundationId: 'health-strength',
      secondaryFoundationIds: [],
      iconId: 'health-strength',
      healthLogCapability: 'workout'
    };
    const { rerender } = render(
      <RhythmHistoryView
        rhythm={workoutRhythm}
        foundations={foundationCatalogue}
        healthWorkoutSetting={{ mode: 'recommended' }}
      />
    );

    const history = screen.getByRole('region', { name: 'History for Weekday Workout' });
    const body = history.querySelector('.rhythm-history-view__body')!;
    const cards = body.querySelectorAll('.rhythm-history-view__card, .rhythm-card--details-summary');
    expect(cards).toHaveLength(5);
    expect([...cards].map(card => card.classList[0])).toEqual([
      'rhythm-card',
      'rhythm-history-view__score-section',
      'rhythm-history-view__completions',
      'rhythm-history-view__seasons',
      'rhythm-history-view__logged-moments'
    ]);

    const detailsCard = body.querySelector('.rhythm-card--details-summary') as HTMLElement;
    expect(detailsCard.querySelector('.rhythm-card__details-summary-title')?.textContent).toBe('Weekday Workout');
    expect(detailsCard.querySelector('.rhythm-history-view__association-summary')).toBeNull();
    expect(detailsCard.querySelector('.today-rhythm-details__association-category-group')).toBeTruthy();
    expect(within(detailsCard).getByRole('img', { name: 'Health & Fitness' })).toBeTruthy();
    expect(detailsCard.querySelector('.today-rhythm-details__category-foundation-names')?.textContent)
      .toBe('Strength');
    expect(detailsCard.querySelector('.rhythm-card__suggestion-icon')).toBeNull();
    expect(within(detailsCard).queryByRole('button', { name: /Tend|Log|Tended|View scores/ })).toBeNull();
    expect(detailsCard.textContent).toContain('Weekday Workout');
    expect(within(detailsCard).getByText('Recommended')).toBeTruthy();

    rerender(
      <RhythmHistoryView
        rhythm={workoutRhythm}
        foundations={foundationCatalogue}
        healthWorkoutSetting={{ mode: 'specific', workoutName: 'Full-body strength' }}
      />
    );
    expect(within(detailsCard).queryByText('Recommended')).toBeNull();
    expect(within(detailsCard).getByText('Specific workout · Full-body strength')).toBeTruthy();

    const runRhythm: RhythmPreview = {
      ...workoutRhythm,
      title: 'Saturday Run',
      healthLogCapability: 'cardio',
      iconId: 'health-cardio'
    };
    rerender(<RhythmHistoryView rhythm={runRhythm} foundations={foundationCatalogue} />);
    expect(within(detailsCard).getByText('Run')).toBeTruthy();
    expect(within(detailsCard).queryByText('Recommended')).toBeNull();

    const weighInRhythm: RhythmPreview = {
      ...workoutRhythm,
      title: 'Weekly Weigh-in',
      healthLogCapability: 'weight',
      iconId: 'health-weight'
    };
    rerender(<RhythmHistoryView rhythm={weighInRhythm} foundations={foundationCatalogue} />);
    expect(within(detailsCard).getByText('Weigh-in')).toBeTruthy();
    expect(within(detailsCard).queryByText('Recommended')).toBeNull();

    rerender(<RhythmHistoryView rhythm={todayConnection} />);
    expect(within(detailsCard).queryByText('Rhythm', { exact: true })).toBeNull();
    expect(within(detailsCard).queryByText('Recommended')).toBeNull();
  });

  it('keeps Close in an independent header column from long title and description content', () => {
    const title = 'A deliberately long Rhythm title that wraps across multiple lines in a narrow dialog';
    const description = 'A long description with enough words to wrap several times and verify that none can flow underneath the top-right Close control.';
    render(
      <RhythmHistoryView
        rhythm={{ ...todayConnection, title, description }}
        onClose={() => undefined}
      />
    );

    const header = document.querySelector('.rhythm-history-view__rhythm-header') as HTMLElement;
    const body = document.querySelector('.rhythm-history-view__body') as HTMLElement;
    const titleRow = header.querySelector('.rhythm-history-view__title-row')!;
    const closeButton = within(header).getByRole('button', { name: 'Close details' });
    expect(titleRow.contains(closeButton)).toBe(false);
    expect(within(header).getByRole('heading', { name: title })).toBeTruthy();
    expect(within(body).getByText(description)).toBeTruthy();
    expect(within(header).queryByText(description)).toBeNull();
    expect(header.classList.contains('rhythm-history-view__rhythm-header')).toBe(true);
    expect(closeButton.classList.contains('today-rhythm-details__close--history')).toBe(true);
    expect(closeButton.getAttribute('aria-label')).toBe('Close details');
  });

  it('keeps the modal heading and Close in the fixed header while history content is in its scroll body', () => {
    render(<RhythmHistoryView rhythm={todayConnection} onClose={() => undefined} />);

    const header = document.querySelector('.rhythm-history-view__rhythm-header') as HTMLElement;
    const body = document.querySelector('.rhythm-history-view__body--dialog') as HTMLElement;
    expect(within(header).getAllByRole('heading', { name: 'Daily connection' })).toHaveLength(1);
    expect(within(header).getAllByRole('button', { name: 'Close details' })).toHaveLength(1);
    expect(within(header).queryByText('Health')).toBeNull();
    expect(within(body).getByRole('heading', { name: 'Health' })).toBeTruthy();
    expect(within(body).getByRole('heading', { name: 'All completion history' })).toBeTruthy();
    expect(body.querySelector('.rhythm-history-view__logged-moments')).toBeTruthy();
    expect(body.contains(header)).toBe(false);
  });

  it('keeps the shared Info control keyboard-focusable', () => {
    render(<RhythmHistoryView rhythm={todayConnection} />);

    const disclosure = screen.getByRole('button', { name: 'Show Consistency and On Track score details' });
    disclosure.focus();
    expect(document.activeElement).toBe(disclosure);
  });

  it('distinguishes missing facts and fixtures without deriving or inventing data', async () => {
    const user = userEvent.setup();
    const rhythmWithoutHistory = {
      ...todayConnection,
      id: 'unillustrated-rhythm',
      completionHistory: undefined
    };
    const { rerender } = render(<RhythmHistoryView rhythm={rhythmWithoutHistory} />);

    expect(screen.getByRole('img', { name: 'Health: Not enough data' })).toBeTruthy();
    expect(screen.queryByText('Not enough data.')).toBeNull();
    expect(document.querySelector('.health-score-breakdown__header > span')?.textContent).toBe('—');
    expect(document.querySelector('.health-score-meter')?.classList.contains('neutral')).toBe(true);
    expect(document.querySelector('.health-score-meter__fill')?.getAttribute('style')).toContain('0%');
    expect(screen.getByText('Dated completion history is unavailable for this Rhythm.')).toBeTruthy();
    expect(screen.queryByText('Your story starts with the first Tend.')).toBeNull();
    expect(screen.queryByRole('list', { name: 'Recorded completion count by date' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Show Consistency and On Track score details' }));
    await user.click(screen.getByRole('button', { name: 'How this Rhythm was scored' }));
    const unavailableCalculation = document.querySelector('.rhythm-health-scoring-card__calculation') as HTMLElement;
    expect(within(unavailableCalculation).getByRole('heading', { name: 'How Health is calculated' })).toBeTruthy();
    const unavailableBreakdown = within(screen.getByRole('dialog', { name: 'Rhythm Health details' }))
      .getByRole('region', { name: 'Rhythm Health score details score summary' });
    expect([...unavailableBreakdown.querySelectorAll('.health-score-measures__item .rhythm-score-circle__value')]
      .map(value => value.textContent)).toEqual(['—', '—']);
    expect(within(document.querySelector('.health-info-what-counts') as HTMLElement)
      .getByRole('button', { name: 'How this Rhythm contributes' })).toBeTruthy();
    expect(within(unavailableCalculation).getByText(/Health requires both scores/)).toBeTruthy();
    expect(unavailableCalculation.querySelectorAll('.rhythm-health-scoring-card__unavailable')).toHaveLength(1);
    expect(within(unavailableCalculation).getByLabelText('75% times unavailable equals unavailable')).toBeTruthy();
    expect(within(unavailableCalculation).getByLabelText('25% times unavailable equals unavailable')).toBeTruthy();
    rerender(<RhythmHistoryView rhythm={{ ...rhythmWithoutHistory, completionHistory: [] }} />);
    expect(screen.getByText('Your story starts with the first Tend.')).toBeTruthy();
    expect(screen.queryByText('Dated completion history is unavailable for this Rhythm.')).toBeNull();
    expect(document.querySelector('.rhythm-history-view__chart-placeholder-plot')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'unillustrated-rhythm' })).toBeNull();
    expect(prepareCompletionHistory(undefined)).toEqual({ kind: 'unavailable' });
    expect(prepareCompletionHistory([])).toEqual({ kind: 'empty', records: [] });
  });

  it('shows the effective Daily Season from sample cadence with and without completion records', async () => {
    const user = userEvent.setup();
    const structuredDailyWithoutStart = { ...todayConnection };
    render(<RhythmHistoryView rhythm={structuredDailyWithoutStart} />);

    await user.click(screen.getByRole('button', {
      name: 'Show Health Consistency and On Track breakdown'
    }));
    expect(screen.getByRole('meter', { name: 'Health score' })).toBeTruthy();
    expect(screen.getByRole('meter', { name: 'Consistency score' })).toBeTruthy();
    expect(screen.getByRole('meter', { name: 'On Track score' })).toBeTruthy();
    expect(screen.queryByText(/Confirm when tracking starts/)).toBeNull();
    expect(document.querySelector('.rhythm-history-view__completion-total strong')?.textContent).toBe('3');
    expect(screen.queryByText('Dated completion history is unavailable for this Rhythm.')).toBeNull();
    let history = screen.getByRole('region', { name: `History for ${todayConnection.title}` });
    expect(within(history).getByText('1 season')).toBeTruthy();
    expandSeasons(history);
    await user.click(within(history).getByRole('button', { name: 'Show Seasons explanation' }));
    expect(within(history).getByRole('heading', { name: 'Daily' })).toBeTruthy();
    expect(within(history).getByText('Start unknown – Present')).toBeTruthy();

    cleanup();
    render(
      <RhythmHistoryView
        rhythm={{ ...todayConnection, completionHistory: [] }}
      />
    );
    history = screen.getByRole('region', { name: `History for ${todayConnection.title}` });
    expect(within(history).getByText('1 season')).toBeTruthy();
    expandSeasons(history);
    await user.click(within(history).getByRole('button', { name: 'Show Seasons explanation' }));
    expect(within(history).getByRole('heading', { name: 'Daily' })).toBeTruthy();
    expect(document.querySelector('.rhythm-history-view__completion-total strong')?.textContent ?? '0')
      .toBe('0');
  });

  it('renders compact recommendation and rotation metadata and explicit Cardio targets', () => {
    const rhythmId = 'metadata-workout-rhythm';
    const workoutRhythm: RhythmPreview = {
      ...todayConnection,
      id: rhythmId,
      title: 'Morning Abs',
      categoryIds: ['health'],
      healthLogCapability: 'workout',
      schedule: { frequency: 'daily' },
      scoring: {
        trackingStartDate: '2026-06-01',
        timeZone: 'UTC',
        scheduleHistory: [createRhythmSeason(rhythmId, '2026-06-01', { frequency: 'daily' })]
      }
    };
    const workout = (id: string, name: string): StrengthSavedWorkout => ({
      id,
      name,
      muscleIds: ['abs'],
      sharedWith: [],
      includeWarmup: false,
      exercises: [{
        id: `${id}-exercise`,
        name: 'Crunch',
        muscleIds: ['abs'],
        equipment: 'Bodyweight',
        restDurationSeconds: 0,
        sets: [{ id: `${id}-set`, targetReps: 8 }]
      }]
    });
    const data = createStrengthData();
    data.savedWorkouts = [workout('workout-a', 'Ab Roller')];
    const { rerender } = render(
      <StrengthRhythmMetadataProvider data={data} date="2026-06-01" completions={[]}>
        <RhythmActivityMetadata rhythm={workoutRhythm} />
      </StrengthRhythmMetadataProvider>
    );
    let plan = screen.getByRole('group', { name: 'Workout plan' });
    expect(within(plan).getByText('Recommended')).toBeTruthy();
    expect(within(plan).getByText('Ab Roller')).toBeTruthy();
    expect(within(plan).getByLabelText('Estimated duration: 1 minute').textContent).toBe('1 min');

    data.savedWorkouts.push(workout('workout-b', 'Back & Biceps'));
    rerender(
      <StrengthRhythmMetadataProvider data={data} date="2026-06-01" completions={[]}>
        <RhythmActivityMetadata rhythm={workoutRhythm} />
      </StrengthRhythmMetadataProvider>
    );
    plan = screen.getByRole('group', { name: 'Workout plan' });
    expect(within(plan).getByText('2 options')).toBeTruthy();
    expect(within(plan).queryByText('Ab Roller')).toBeNull();
    expect(within(plan).queryByLabelText(/Estimated duration/)).toBeNull();
    expect(within(plan).queryByText(/\+ \d+ more/)).toBeNull();

    data.savedWorkouts = [];
    rerender(
      <StrengthRhythmMetadataProvider data={data} date="2026-06-01" completions={[]}>
        <RhythmActivityMetadata rhythm={workoutRhythm} />
      </StrengthRhythmMetadataProvider>
    );
    plan = screen.getByRole('group', { name: 'Workout plan' });
    expect(within(plan).getByText('No eligible saved workouts')).toBeTruthy();
    expect(within(plan).queryByLabelText(/Estimated duration/)).toBeNull();

    data.savedWorkouts = [
      workout('workout-a', 'Ab Roller'),
      { ...workout('workout-b', 'Back & Biceps'), includeWarmup: true, warmupDurationMinutes: 10 }
    ];
    data.rhythmModes = [{
      rhythmId,
      mode: 'rotation',
      rotationHistory: [{
        effectiveFrom: '2026-06-01',
        workoutIds: ['workout-a', 'workout-b'],
        workoutNames: ['Ab Roller', 'Back & Biceps'],
        advanceMode: 'after-completion',
        startIndex: 0
      }]
    }];
    const rotationCompletion: DatedRhythmCompletion = {
      id: 'rotation-completion',
      rhythmId,
      effectiveDate: '2026-06-01',
      localTime: '06:51',
      timeZone: 'UTC',
      completedAt: '2026-06-01T06:51:00.000Z',
      recordedAt: '2026-06-01T06:51:00.000Z'
    };
    const completedWorkoutLog: StrengthWorkoutLog = {
      id: 'rotation-log',
      date: '2026-06-01',
      muscleIds: ['abs'],
      savedWorkoutId: 'workout-a',
      workoutName: 'Ab Roller',
      rhythmId,
      rhythmOccurrence: '2026-06-01',
      completionId: rotationCompletion.id
    };
    data.workouts = [completedWorkoutLog];
    rerender(
      <StrengthRhythmMetadataProvider data={data} date="2026-06-01" completions={[rotationCompletion]}>
        <RhythmActivityMetadata rhythm={workoutRhythm} />
      </StrengthRhythmMetadataProvider>
    );
    plan = screen.getByRole('group', { name: 'Workout plan' });
    expect(within(plan).getByText('Rotation')).toBeTruthy();
    expect(within(plan).getByText('Next: Back & Biceps')).toBeTruthy();
    expect(within(plan).getByLabelText('Estimated duration: 11 minutes').textContent).toBe('11 min');

    const cardioBase: RhythmPreview = {
      ...workoutRhythm,
      id: 'metadata-cardio-rhythm',
      title: 'Cardio activity',
      healthLogCapability: 'cardio'
    };
    rerender(
      <StrengthRhythmMetadataProvider data={data} date="2026-06-01" completions={[]}>
        <RhythmActivityMetadata rhythm={{
          ...cardioBase,
          healthCardioActivityType: 'run',
          healthRunTarget: { distance: 6.2, unit: 'mi' }
        }} />
      </StrengthRhythmMetadataProvider>
    );
    let activity = screen.getByRole('group', { name: 'Activity plan' });
    expect(within(activity).getByText('Run')).toBeTruthy();
    expect(within(activity).getByText('Target · 6.2 mi')).toBeTruthy();

    rerender(
      <StrengthRhythmMetadataProvider data={data} date="2026-06-01" completions={[]}>
        <RhythmActivityMetadata rhythm={{
          ...cardioBase,
          healthCardioActivityType: 'walk',
          healthRunTarget: { distance: 2, unit: 'km' }
        }} />
      </StrengthRhythmMetadataProvider>
    );
    activity = screen.getByRole('group', { name: 'Activity plan' });
    expect(within(activity).getByText('Walk')).toBeTruthy();
    expect(within(activity).getByText('Target · 2 km')).toBeTruthy();

    rerender(
      <StrengthRhythmMetadataProvider data={data} date="2026-06-01" completions={[]}>
        <RhythmActivityMetadata rhythm={{
          ...cardioBase,
          healthCardioActivityType: 'walk'
        }} />
      </StrengthRhythmMetadataProvider>
    );
    activity = screen.getByRole('group', { name: 'Activity plan' });
    expect(within(activity).getByText('Walk')).toBeTruthy();
    expect(within(activity).queryByText(/Target/)).toBeNull();
    expect(activity.querySelectorAll('.rhythm-card__details-summary-badge')).toHaveLength(1);

    rerender(
      <StrengthRhythmMetadataProvider data={data} date="2026-06-01" completions={[]}>
        <RhythmActivityMetadata rhythm={{
          ...cardioBase,
          healthRunTarget: { distance: 5, unit: 'km' }
        }} />
      </StrengthRhythmMetadataProvider>
    );
    activity = screen.getByRole('group', { name: 'Activity plan' });
    expect(within(activity).getByText('Activity')).toBeTruthy();
    expect(within(activity).getByText('Target · 5 km')).toBeTruthy();
    expect(within(activity).queryByText('Run')).toBeNull();
    expect(within(activity).queryByText('Walk')).toBeNull();
  });

  it('shows the workout name saved with the linked completion, not the renamed routine or current recommendation', async () => {
    const user = userEvent.setup();
    const asOfDate = localDateInTimeZone(new Date(), 'UTC');
    const rhythmId = 'history-workout-rhythm';
    const completionId = 'history-workout-completion';
    const rhythm: RhythmPreview = {
      ...todayConnection,
      id: rhythmId,
      title: 'Morning Abs',
      categoryIds: ['health'],
      healthLogCapability: 'workout',
      completionHistory: [],
      scoring: {
        trackingStartDate: asOfDate,
        timeZone: 'UTC',
        scheduleHistory: [createRhythmSeason(rhythmId, asOfDate, { frequency: 'daily' })]
      }
    };
    const completionRecord: DatedRhythmCompletion = {
      id: completionId,
      rhythmId,
      effectiveDate: asOfDate,
      localTime: '06:51',
      timeZone: 'UTC',
      completedAt: `${asOfDate}T06:51:00.000Z`,
      recordedAt: `${asOfDate}T06:51:00.000Z`,
      memory: 'Felt strong.'
    };
    const data = createStrengthData();
    data.savedWorkouts = [{
      id: 'workout-ab-roller',
      name: 'Renamed routine',
      muscleIds: ['abs'],
      sharedWith: []
    }];
    data.workouts = [{
      id: 'logged-workout',
      date: asOfDate,
      muscleIds: ['abs'],
      savedWorkoutId: 'workout-ab-roller',
      workoutName: 'Ab Roller',
      rhythmId,
      rhythmOccurrence: asOfDate,
      completionId
    }];

    render(
      <StrengthRhythmMetadataProvider data={data} date={asOfDate} completions={[completionRecord]}>
        <RhythmHistoryView
          rhythm={rhythm}
          datedCompletions={[completionRecord]}
          completionHistoryAvailable
        />
      </StrengthRhythmMetadataProvider>
    );
    const history = screen.getByRole('region', { name: `History for ${rhythm.title}` });
    await user.click(within(history).getByRole('button', { name: 'Logged moments (1)' }));
    const loggedEntry = within(history).getByText('Felt strong.').closest('li')!;
    expect(within(loggedEntry).getByText('Ab Roller')).toBeTruthy();
    expect(within(loggedEntry).queryByText('Renamed routine')).toBeNull();
    expect(within(loggedEntry).getByText('Felt strong.')).toBeTruthy();
    expect(within(loggedEntry).getByText(/6:51 AM/)).toBeTruthy();
  });

  it('shows the first missed Rhythm opportunity as zero with an honest never-tended explanation', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const user = userEvent.setup();
    const asOfDate = localDateInTimeZone(new Date(), 'UTC');
    vi.setSystemTime(new Date(`${asOfDate}T19:00:00.000Z`));
    const trackingStartDate = addCalendarDays(asOfDate, -1);
    const schedule = { frequency: 'daily' as const };
    const rhythmId = 'never-tended-daily-connection';
    const rhythm: RhythmPreview = {
      ...todayConnection,
      id: rhythmId,
      title: 'Daily connection',
      schedule,
      createdLocalDate: trackingStartDate,
      createdTimeZone: 'UTC',
      scoring: {
        trackingStartDate,
        timeZone: 'UTC',
        scheduleHistory: [createRhythmSeason(rhythmId, trackingStartDate, schedule)]
      },
      completionHistory: []
    };

    render(<RhythmHistoryView rhythm={rhythm} />);
    expect(screen.getByRole('meter', { name: 'Health score' }).getAttribute('aria-valuenow')).toBe('0');
    await user.click(screen.getByRole('button', { name: 'Show Health Consistency and On Track breakdown' }));
    expect(screen.getByRole('meter', { name: 'Consistency score' }).getAttribute('aria-valuenow')).toBe('0');
    expect(screen.getByRole('meter', { name: 'On Track score' }).getAttribute('aria-valuenow')).toBe('0');

    await user.click(screen.getByRole('button', { name: 'Show Consistency and On Track score details' }));
    const dialog = screen.getByRole('dialog', { name: 'Rhythm Health details' });
    await user.click(within(dialog).getByRole('button', { name: 'How this Rhythm was scored' }));
    const onTrack = within(dialog).getByRole('region', { name: 'On Track scoring evidence' });
    expect(within(onTrack).getByText('None yet')).toBeTruthy();
    expect(onTrack.textContent).toContain('0 until the first qualifying Tend');
    expect(within(onTrack).getAllByRole('listitem').some(item =>
      item.getAttribute('aria-label')?.includes('before the first qualifying Tend; On Track stays at 0')
    )).toBe(true);
  });

  it('keeps the rhythm title first and omits absent details while allowing long-title wrapping', () => {
    const longTitle = 'A deliberately long rhythm title that must wrap naturally without a description or schedule';
    const rhythmWithoutDetails = {
      ...todayConnection,
      title: longTitle,
      cadence: undefined,
      timeLabel: undefined,
      description: '   '
    };
    render(
      <RhythmHistoryView
        rhythm={rhythmWithoutDetails}
        people={syntheticPeople.slice(0, 2)}
        onPersonSelect={() => undefined}
        onClose={() => undefined}
      />
    );

    const history = screen.getByRole('region', { name: `History for ${longTitle}` });
    const card = within(history).getByRole('article', { name: longTitle });
    const title = within(card).getByRole('heading', { name: longTitle });
    const people = within(card).getByRole('group', { name: `People associated with ${longTitle}` });
    expect(title.compareDocumentPosition(people) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const titleRow = title.closest('.rhythm-title-row') as HTMLElement | null;
    expect(titleRow).toBeTruthy();
    const header = history.querySelector('.rhythm-history-view__rhythm-header') as HTMLElement;
    expect(within(header).getByRole('button', { name: 'Close details' })).toBeTruthy();
    expect(titleRow!.querySelector('button')).toBeNull();
    const footer = history.querySelector('.rhythm-card__details-summary-footer');
    expect(footer).toBeTruthy();
    expect(footer?.querySelector('.rhythm-metadata-schedule-group')?.textContent).toBe('');
    expect(document.querySelector('.rhythm-history-view__description')).toBeNull();
    expect(within(history).getAllByRole('heading', { name: longTitle })).toHaveLength(2);
  });

  it('prefills the shared editor, updates the full log while preserving identity, and restores Edit focus', async () => {
    const user = userEvent.setup();
    const record = savedRecord('editable-record', '2026-10-20', '10:10');
    const onUpdate = vi.fn(() => null);
    render(
      <RhythmHistoryView
        rhythm={todayConnection}
        datedCompletions={[record]}
        completionHistoryAvailable
        onUpdateCompletion={onUpdate}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Logged moments (4)' }));
    const editLabel = /Edit logged moment for Daily connection, Tuesday, October 20, 2026 at 10:10 AM/;
    await user.click(screen.getByRole('button', { name: editLabel }));

    expect(screen.getByRole('heading', { name: 'Edit logged moment' })).toBeTruthy();
    expect((screen.getByLabelText('Date') as HTMLInputElement).value).toBe('2026-10-20');
    expect(screen.getByRole('spinbutton', { name: 'Hour' }).getAttribute('aria-valuetext')).toBe('10');
    expect(screen.getByRole('spinbutton', { name: 'Minute' }).getAttribute('aria-valuetext')).toBe('10');
    expect(screen.getByRole('spinbutton', { name: 'AM / PM' }).getAttribute('aria-valuetext')).toBe('AM');

    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-10-18' } });
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onUpdate).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: editLabel }));
    await user.click(screen.getByRole('button', { name: editLabel }));
    expect((screen.getByLabelText('Date') as HTMLInputElement).value).toBe('2026-10-20');

    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-10-19' } });
    fireEvent.change(screen.getByLabelText(/Notes/), { target: { value: 'First line\nSecond line' } });
    fireEvent.keyDown(screen.getByRole('spinbutton', { name: 'Minute' }), { key: 'ArrowDown' });
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(onUpdate).toHaveBeenCalledOnce();
    expect(onUpdate).toHaveBeenCalledWith(expect.objectContaining({
      id: record.id,
      rhythmId: record.rhythmId,
      effectiveDate: '2026-10-19',
      localTime: '10:11',
      timeZone: 'UTC',
      recordedAt: record.recordedAt,
      memory: 'First line\nSecond line'
    }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: editLabel }));
  });

  it.each(['Cancel', 'Escape', 'Close'] as const)(
    'discards a new Logged moments draft with %s and restores the logging opener',
    async action => {
      const user = userEvent.setup();
      const onSave = vi.fn(() => null);
      const onClose = vi.fn();
      render(
        <RhythmHistoryView
          rhythm={{ ...todayConnection, completionHistory: [] }}
          completionHistoryAvailable
          onSaveCompletion={onSave}
          onClose={onClose}
        />
      );
      await user.click(screen.getByRole('button', { name: 'Logged moments (0)' }));
      const history = screen.getByRole('region', { name: `History for ${todayConnection.title}` });
      const opener = screen.getByRole('button', { name: '+ Log a moment' });
      expect(opener.classList.contains('btn')).toBe(true);
      expect(opener.classList.contains('mini')).toBe(true);
      expect(opener.classList.contains('ghost')).toBe(true);
      await user.click(opener);
      const recording = screen.getByRole('dialog', { name: 'Log a moment' });
      expect(recording.getAttribute('aria-modal')).toBe('true');
      expect(history.hasAttribute('inert')).toBe(true);
      expect(history.querySelector('.rhythm-history-view__logged-moments')).toBeTruthy();
      expect(within(recording).getByRole('heading', { name: 'When did you tend it?' })).toBeTruthy();
      expect(recording.contains(document.activeElement)).toBe(true);
      expect(within(recording).getByRole('button', { name: 'Close Log a moment' }).getAttribute('type'))
        .toBe('button');
      fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-10-14' } });
      fireEvent.change(screen.getByLabelText(/Notes/), { target: { value: 'Unsaved note' } });

      if (action === 'Cancel') {
        await user.click(screen.getByRole('button', { name: 'Cancel' }));
      } else if (action === 'Escape') {
        await user.keyboard('{Escape}');
      } else {
        await user.click(screen.getByRole('button', { name: 'Close Log a moment' }));
      }

      expect(onSave).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();
      expect(screen.queryByRole('heading', { name: 'When did you tend it?' })).toBeNull();
      expect(document.activeElement).toBe(screen.getByRole('button', { name: '+ Log a moment' }));
      expect(screen.getByRole('button', { name: 'Logged moments (0)' })).toBeTruthy();
      expect((screen.getByRole('button', { name: '+ Log a moment' }).closest('details') as HTMLDetailsElement).open)
        .toBe(true);
    }
  );

  it('keeps the logging popup open after validation and save errors', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(() => 'The preview could not save this completion.');
    render(
      <RhythmHistoryView
        rhythm={{ ...todayConnection, completionHistory: [] }}
        completionHistoryAvailable
        onSaveCompletion={onSave}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Logged moments (0)' }));
    await user.click(screen.getByRole('button', { name: '+ Log a moment' }));

    const recording = screen.getByRole('dialog', { name: 'Log a moment' });

    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '' } });
    await user.click(within(recording).getByRole('button', { name: 'Save' }));
    expect(within(recording).getByLabelText('Date').getAttribute('aria-invalid')).toBe('true');
    expect(onSave).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-10-14' } });
    fireEvent.change(screen.getByLabelText(/Notes/), { target: { value: 'Keep this draft.' } });
    await user.click(within(recording).getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('dialog', { name: 'Log a moment' })).toBe(recording);
    expect(within(recording).getByLabelText(/Notes/)).toHaveProperty('value', 'Keep this draft.');
    expect(within(recording).getByRole('alert').textContent)
      .toBe('The preview could not save this completion.');
  });

  it.each(['Cancel', 'Escape', 'Close click', 'Close keyboard'] as const)(
    'dismisses a logged-moment draft with %s and returns to its Edit control',
    async action => {
      const user = userEvent.setup();
      const record = savedRecord('dismiss-edit', '2026-10-16', '10:10', 'Original note');
      const onUpdate = vi.fn(() => null);
      const onClose = vi.fn();
      render(
        <RhythmHistoryView
          rhythm={todayConnection}
          datedCompletions={[record]}
          completionHistoryAvailable
          onUpdateCompletion={onUpdate}
          onClose={onClose}
        />
      );
      await user.click(screen.getByRole('button', { name: /^Logged moments/ }));
      const editLabel = /Edit logged moment for Daily connection, Friday, October 16, 2026 at 10:10 AM/;
      await user.click(screen.getByRole('button', { name: editLabel }));
      fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-10-18' } });
      fireEvent.change(screen.getByLabelText(/Notes/), { target: { value: 'Unsaved note' } });

      if (action === 'Cancel') {
        await user.click(screen.getByRole('button', { name: action }));
      } else if (action === 'Escape') {
        await user.keyboard('{Escape}');
      } else {
        const close = screen.getByRole('button', { name: 'Cancel editing logged moment' });
        expect(close.getAttribute('type')).toBe('button');
        if (action === 'Close keyboard') {
          close.focus();
          await user.keyboard(' ');
        } else {
          await user.click(close);
        }
      }

      expect(onUpdate).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();
      expect(screen.queryByRole('heading', { name: 'Edit logged moment' })).toBeNull();
      expect(screen.getByText('Original note')).toBeTruthy();
      expect(document.activeElement).toBe(screen.getByRole('button', { name: editLabel }));
    }
  );

  it.each(['Cancel', 'Escape', 'Close click', 'Close keyboard'] as const)(
    'dismisses full-details completion entry with %s and restores Tend focus',
    async action => {
      const user = userEvent.setup();
      const onSave = vi.fn(() => null);
      const onClose = vi.fn();
      render(<RhythmDetailsDialog rhythm={connection} onSaveCompletion={onSave} onClose={onClose} />);
      await user.click(screen.getByRole('button', { name: 'Tend Daily Connection' }));
      const formDialog = screen.getByRole('dialog', { name: 'When did you tend it?' });
      fireEvent.change(within(formDialog).getByLabelText('Date'), { target: { value: '2026-10-18' } });
      fireEvent.change(within(formDialog).getByLabelText(/Notes/), { target: { value: 'Unsaved note' } });

      if (action === 'Cancel') {
        await user.click(within(formDialog).getByRole('button', { name: action }));
      } else if (action === 'Escape') {
        await user.keyboard('{Escape}');
      } else {
        const close = within(formDialog).getByRole('button', { name: 'Close completion' });
        if (action === 'Close keyboard') {
          close.focus();
          await user.keyboard('{Enter}');
        } else {
          await user.click(close);
        }
      }

      expect(onSave).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();
      expect(screen.getByRole('dialog', { name: 'Daily Connection' })).toBeTruthy();
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Tend Daily Connection' }));
    }
  );

  it('omits empty memory, preserves long multiline memory, and confirms deletion of one record', async () => {
    const user = userEvent.setup();
    render(<EditableHistoryHarness />);
    await user.click(screen.getByRole('button', { name: 'Logged moments (5)' }));

    const entries = document.querySelectorAll('.rhythm-history-view__logged-entry');
    const emptyMemoryEntry = [...entries].find(entry => entry.textContent?.includes('Wednesday, October 21, 2026'))!;
    expect(emptyMemoryEntry.querySelector('.rhythm-history-view__logged-entry-memory')).toBeNull();
    const memoryEntry = [...entries].find(entry => entry.textContent?.includes('Monday, October 19, 2026'))!;
    expect(memoryEntry.querySelector('.rhythm-history-view__logged-entry-memory')?.textContent)
      .toBe('A long memory\nthat preserves its line break.');

    const deleteLabel = /Delete logged moment for Daily connection, Wednesday, October 21, 2026 at 10:10 AM/;
    await user.click(screen.getByRole('button', { name: deleteLabel }));
    const confirmation = screen.getByRole('alertdialog');
    expect(within(confirmation).getByText(/Delete Daily connection from Wednesday, October 21, 2026 at 10:10 AM/)).toBeTruthy();
    expect(document.activeElement).toBe(within(confirmation).getByRole('button', { name: 'Cancel' }));
    await user.click(within(confirmation).getByRole('button', { name: 'Cancel' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: deleteLabel }));

    await user.click(screen.getByRole('button', { name: deleteLabel }));
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete moment' }));
    expect(screen.getByRole('button', { name: 'Logged moments (4)' })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('button', {
      name: /Delete logged moment for Daily connection, Monday, October 19, 2026 at 9:15 AM/
    }));
    expect(document.querySelector('.rhythm-history-view__completion-total strong')?.textContent).toBe('4');
    const chart = screen.getByRole('list', { name: 'Recorded completion count by date' });
    expect([...chart.querySelectorAll('li')].reduce((total, day) =>
      total + Number(day.getAttribute('aria-label')?.match(/: (\d+)/)?.[1] ?? 0), 0
    )).toBe(4);
    expect(chart.querySelector('li:last-child time')?.getAttribute('dateTime'))
      .toBe(localDateString(new Date()));
    expect(chart.querySelector('li:last-child')?.getAttribute('aria-label'))
      .toContain('no completion recorded yet, today');
  });

  it('keeps the chart through today when the latest completion is edited and deleted', async () => {
    const user = userEvent.setup();
    render(<EditableHistoryHarness />);
    await user.click(screen.getByRole('button', { name: 'Logged moments (5)' }));

    const editButton = screen.getByRole('button', {
      name: /Edit logged moment for Daily connection, Wednesday, October 21, 2026 at 10:10 AM/
    });
    await user.click(editButton);
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-10-22' } });
    await user.click(screen.getByRole('button', { name: 'Save' }));

    let chart = screen.getByRole('list', { name: 'Recorded completion count by date' });
    expect(chart.querySelector('li:last-child time')?.getAttribute('dateTime'))
      .toBe(localDateString(new Date()));
    expect(within(chart).getByRole('listitem', {
      name: 'Thursday, October 22, 2026: 1 completion'
    })).toBeTruthy();

    await user.click(screen.getByRole('button', {
      name: /Delete logged moment for Daily connection, Thursday, October 22, 2026 at 10:10 AM/
    }));
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete moment' }));

    chart = screen.getByRole('list', { name: 'Recorded completion count by date' });
    expect(chart.querySelector('li:last-child time')?.getAttribute('dateTime'))
      .toBe(localDateString(new Date()));
    expect(chart.querySelector('li:last-child')?.getAttribute('aria-label'))
      .toContain('no completion recorded yet, today');
    expect(within(chart).queryByRole('listitem', {
      name: 'Thursday, October 22, 2026: 1 completion'
    })).toBeNull();
  });

  it('keeps archived history read-only and routes its close action to the outer modal', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<RhythmDetailsDialog rhythm={connection} archived onClose={onClose} />);
    const historyButton = screen.getByRole('button', { name: historyButtonName('View scores and history for Daily Connection') });
    await user.click(historyButton);

    expect(screen.getByRole('region', { name: 'History for Daily Connection' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Tend/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Edit / })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Delete logged moment/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Close details' }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('keeps the existing modal Close control in its independent header column', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<RhythmDetailsDialog rhythm={connection} onClose={onClose} />);
    await user.click(screen.getByRole('button', { name: historyButtonName('View scores and history for Daily Connection') }));

    const history = screen.getByRole('region', { name: 'History for Daily Connection' });
    expect(document.activeElement).toBe(history);
    expect(history.tabIndex).toBe(-1);

    const header = history.querySelector('.rhythm-history-view__rhythm-header') as HTMLElement;
    expect(within(header).getByRole('heading', { name: 'Daily Connection' })).toBeTruthy();
    await user.tab();
    const closeButton = within(header).getByRole('button', { name: 'Close details' });
    expect(document.activeElement).toBe(closeButton);
    await user.click(closeButton);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('opens history with Enter and preserves keyboard tab order through controls', async () => {
    const user = userEvent.setup();
    render(
      <RhythmDetailsDialog
        rhythm={todayConnection}
        onClose={vi.fn()}
        onUpdateCompletion={() => null}
        onDeleteCompletion={() => null}
      />
    );

    const historyButton = screen.getByRole('button', {
      name: historyButtonName(`View scores and history for ${todayConnection.title}`)
    });
    let reachedHistoryButton = false;
    for (let index = 0; index < 12 && !reachedHistoryButton; index += 1) {
      await user.tab();
      reachedHistoryButton = document.activeElement === historyButton;
    }
    expect(reachedHistoryButton).toBe(true);
    await user.keyboard('{Enter}');

    const history = screen.getByRole('region', { name: `History for ${todayConnection.title}` });
    expect(document.activeElement).toBe(history);
    expect(history.tabIndex).toBe(-1);

    const tabUntil = async (target: HTMLElement) => {
      for (let index = 0; index < 24 && document.activeElement !== target; index += 1) {
        await user.tab();
      }
      return document.activeElement === target;
    };

    await user.tab();
    const closeButton = screen.getByRole('button', { name: 'Close details' });
    expect(document.activeElement).toBe(closeButton);

    const healthDisclosure = screen.getByRole('button', { name: 'Show Consistency and On Track score details' });
    expect(await tabUntil(healthDisclosure)).toBe(true);

    const chart = screen.getByRole('region', {
      name: 'Completion history chart; scroll horizontally for older dates'
    });
    expect(await tabUntil(chart)).toBe(true);

    const loggedMoments = screen.getByRole('button', { name: 'Logged moments (3)' });
    expect(await tabUntil(loggedMoments)).toBe(true);
    await user.keyboard(' ');

    const editButton = screen.getAllByRole('button', {
      name: /Edit logged moment for Daily connection/
    })[0]!;
    expect(await tabUntil(editButton)).toBe(true);
    const deleteButton = screen.getAllByRole('button', {
      name: /Delete logged moment for Daily connection/
    })[0]!;
    expect(await tabUntil(deleteButton)).toBe(true);
  });

  it('keeps seeded completion entries read-only when mutation callbacks are absent', async () => {
    const user = userEvent.setup();
    render(<RhythmHistoryView rhythm={todayConnection} completionHistoryAvailable />);
    await user.click(screen.getByRole('button', { name: 'Logged moments (3)' }));
    expect(screen.queryByRole('button', { name: /Edit logged moment for Daily connection/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Delete logged moment for Daily connection/ })).toBeNull();
  });

  it('routes Escape through the existing outer dialog close flow', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<RhythmDetailsDialog rhythm={connection} onClose={onClose} />);
    await user.click(screen.getByRole('button', { name: historyButtonName('View scores and history for Daily Connection') }));
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledOnce();
  });
});
