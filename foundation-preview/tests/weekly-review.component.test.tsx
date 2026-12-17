import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { SurveyReviewTrend } from '../src/components/SurveyReviewTrend.tsx';
import { WeeklyReviewView } from '../src/components/WeeklyReviewView.tsx';
import { foundationCatalogue } from '../src/domain/preview-data.ts';
import { formatPlanningDateRange } from '../src/domain/planning.ts';
import type { SurveyPeriodRhythm, SurveyReviewTrendPoint } from '../src/domain/survey-review.ts';
import type { SurveyReviewOccurrenceSelection } from '../src/domain/weekly-review.ts';
import type { SurveyAheadItem, SurveyAheadSelection } from '../src/domain/survey-ahead.ts';
import type { PlanningPlan } from '../src/domain/planning.ts';
import type { PersonPreview, RhythmPreview } from '../src/domain/preview-data.ts';

afterEach(cleanup);

describe('Survey Review score-change badges', () => {
  it('omits pts from Category, Foundation, and highlight values in Week and Month views', async () => {
    const user = userEvent.setup();
    const faithFoundations = foundationCatalogue.filter(item => item.categoryId === 'faith').slice(0, 2);
    const selection: SurveyReviewOccurrenceSelection = {
      firstDate: '2026-03-02',
      lastDate: '2026-03-08',
      tended: [],
      missed: [],
      open: [],
      historyWarnings: [],
      followThroughPercent: null
    };
    const trend: SurveyReviewTrendPoint[] = [{
      firstDate: '2026-03-02',
      lastDate: '2026-03-04',
      label: 'This week so far',
      axisLabel: 'Mar 2',
      partial: true,
      tendedCount: 0,
      missedCount: 0,
      eligibleCount: 0,
      followThroughPercent: null,
      historyWarningCount: 0
    }];
    const categoryScores = [
      {
        categoryId: 'faith',
        score: 86,
        delta: 20,
        foundations: [
          { foundationId: faithFoundations[0]!.id, score: 91, delta: 20 },
          { foundationId: faithFoundations[1]!.id, score: 72, delta: -5 }
        ]
      },
      { categoryId: 'marriage', score: 74, delta: -5, foundations: [] }
    ] as const;

    for (const scope of ['week', 'month'] as const) {
      const { container } = render(
        <WeeklyReviewView
          selection={selection}
          currentWeekStartDate="2026-03-02"
          currentDate="2026-03-04"
          categoryScores={categoryScores}
          categoryIds={['faith', 'marriage']}
          trend={trend}
          comparisonDate="2026-02-25"
          scope={scope}
          monthAnchorDate="2026-03-01"
          onScopeChange={() => undefined}
          onDayChange={() => undefined}
          onWeekChange={() => undefined}
          onMonthChange={() => undefined}
          onOpenDetails={() => undefined}
        />
      );

      expect(
        [...container.querySelectorAll('.weekly-review__category-toggle .weekly-review__category-delta')]
          .map(element => element.textContent?.trim())
      ).toEqual(['↑ +20', '↓ −5']);
      expect(container.querySelector('.weekly-review__insight')).toBeNull();
      expect(container.querySelector('.weekly-review__history-notice')).toBeNull();
      expect(container.querySelector('.weekly-review__trend-inspection')?.textContent)
        .toContain('No results yet');

      const comparisonPeriod = scope === 'week'
        ? 'the same weekday last week'
        : 'the same date last month';
      const faithToggle = screen.getByRole('button', {
        name: new RegExp(`Faith, 86 points, Faith: up 20 points compared with ${comparisonPeriod}`)
      });
      await user.click(faithToggle);
      expect(screen.getByText(faithFoundations[0]!.name)).toBeTruthy();
      expect(screen.getByText(faithFoundations[1]!.name)).toBeTruthy();
      expect(
        [...container.querySelectorAll('.weekly-review__category-delta')]
          .map(element => element.textContent?.trim())
      ).toEqual(['↑ +20', '↑ +20', '↓ −5', '↓ −5']);
      expect(faithToggle.getAttribute('aria-label')).toContain('up 20 points');
      cleanup();
    }
  });

  it('withholds aggregate counts and exposes every affected Rhythm through accessible help', async () => {
    const user = userEvent.setup();
    const selection: SurveyReviewOccurrenceSelection = {
      firstDate: '2026-03-02',
      lastDate: '2026-03-08',
      tended: [{
        rhythmId: 'known-rhythm',
        rhythmTitle: 'Known Rhythm',
        date: '2026-03-02',
        completionDate: '2026-03-02',
        status: 'tended',
        recordIds: ['known-completion'],
        personNames: [],
        unresolvedPersonCount: 0
      }],
      missed: [],
      open: [],
      historyWarnings: [{
        rhythmId: 'missing-rhythm',
        rhythmTitle: 'Missing Rhythm',
        reason: 'Schedule history is unavailable.'
      }, {
        rhythmId: 'archived-rhythm',
        rhythmTitle: 'Archived Rhythm',
        reason: 'Completion records are unavailable.'
      }, {
        rhythmId: 'long-rhythm',
        rhythmTitle: 'A deliberately long Rhythm name for the affected-history list',
        reason: 'Its schedule could not be reconstructed.'
      }],
      followThroughPercent: 100
    };
    const { container } = render(
      <WeeklyReviewView
        selection={selection}
        currentWeekStartDate="2026-03-02"
        currentDate="2026-03-04"
        categoryScores={[]}
        categoryIds={[]}
        trend={[{
          firstDate: '2026-03-02',
          lastDate: '2026-03-04',
          label: 'This week so far',
          axisLabel: 'Mar 2',
          partial: true,
          tendedCount: 1,
          missedCount: 0,
          eligibleCount: 1,
          followThroughPercent: null,
          historyWarningCount: 1
        }]}
        comparisonDate="2026-02-25"
        scope="week"
        monthAnchorDate="2026-03-01"
        onScopeChange={() => undefined}
        onDayChange={() => undefined}
        onWeekChange={() => undefined}
        onMonthChange={() => undefined}
        onOpenDetails={() => undefined}
      />
    );

    expect(container.querySelector('.weekly-review__metric--tended strong')?.textContent)
      .toBe('—');
    expect(container.querySelector('.weekly-review__metric--missed strong')?.textContent)
      .toBe('—');
    expect(container.querySelector('.weekly-review__metric--follow-through strong')?.textContent)
      .toBe('—');
    expect(container.querySelector('.weekly-review__metric--follow-through')?.textContent)
      .toContain('Follow-through');
    expect(container.querySelector('.weekly-review__metric--follow-through')?.textContent)
      .not.toContain('Tended occurrences as a share');
    expect(container.querySelector('.weekly-review__summary-title')?.textContent)
      .toContain('This week so far');
    expect(container.querySelector('.weekly-review__summary-title [aria-label="About Follow-through"]'))
      .toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Tended · —' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Missed · —' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Open · —' })).toBeTruthy();
    expect(screen.getByRole('status', { name: 'Some history is missing.' }).textContent)
      .toContain('Some history is missing.');
    expect(container.querySelector('.weekly-review__trend-inspection')?.textContent)
      .toBe('This week · —');
    expect(container.querySelector('.weekly-review__history-notice')?.textContent)
      .toContain('Your results may be incomplete.');
    expect(container.querySelectorAll('.weekly-review__history-notice')).toHaveLength(1);
    expect(container.textContent?.match(/Some history is missing\./g)).toHaveLength(1);
    expect(container.querySelector('.weekly-review__open-note')).toBeNull();

    const followThroughTrigger = screen.getByRole('button', { name: 'About Follow-through' });
    const metrics = container.querySelector('.weekly-review__summary-metrics') as HTMLElement;
    const metricsBeforeHelp = metrics.innerHTML;
    await user.click(followThroughTrigger);
    const followThroughHelp = screen.getByRole('tooltip');
    expect(within(followThroughHelp).getByText('How often you followed through')).toBeTruthy();
    expect(within(followThroughHelp).getByText('The percentage you tended out of the Rhythms you tended or missed. Open items don’t count yet.')).toBeTruthy();
    expect(within(followThroughHelp).getByText('— Not enough information to show a percentage.')).toBeTruthy();
    expect(followThroughHelp.classList.contains('help-popover__content--inline')).toBe(true);
    const helpSlot = container.querySelector('.weekly-review__summary-help-slot') as HTMLElement;
    expect(helpSlot.contains(followThroughHelp)).toBe(true);
    expect(metrics.contains(followThroughHelp)).toBe(false);
    expect(metrics.innerHTML).toBe(metricsBeforeHelp);
    expect([...metrics.querySelectorAll('.weekly-review__metric > span')].map(element => element.textContent))
      .toEqual(['Tended', 'Missed', 'Follow-through']);
    expect([...metrics.querySelectorAll('.weekly-review__metric > strong')].map(element => element.textContent))
      .toEqual(['—', '—', '—']);
    await user.keyboard('{Escape}');
    expect(document.activeElement).toBe(followThroughTrigger);

    const affectedRhythms = container.querySelector('.weekly-review__history-details') as HTMLDetailsElement;
    expect(affectedRhythms.open).toBe(false);
    await user.click(screen.getByText('See affected Rhythms'));
    expect(affectedRhythms.open).toBe(true);
    expect(within(affectedRhythms).getByText('Missing Rhythm')).toBeTruthy();
    expect(within(affectedRhythms).getByText('Archived Rhythm')).toBeTruthy();
    expect(within(affectedRhythms).getByText('A deliberately long Rhythm name for the affected-history list')).toBeTruthy();
    expect(affectedRhythms.textContent).not.toContain('Schedule history is unavailable');
    expect(affectedRhythms.textContent).not.toContain('Its schedule could not be reconstructed');
  });

  it('offers an occurrence-specific Tend action for an expanded Missed card', async () => {
    const user = userEvent.setup();
    let opened = false;
    let tended: string | null = null;
    const selection: SurveyReviewOccurrenceSelection = {
      firstDate: '2026-03-02',
      lastDate: '2026-03-08',
      tended: [],
      missed: [{
        rhythmId: 'missed-rhythm',
        rhythmTitle: 'Missed Rhythm',
        date: '2026-03-03',
        completionDate: null,
        status: 'missed',
        recordIds: [],
        personNames: [],
        unresolvedPersonCount: 0
      }],
      open: [],
      historyWarnings: [],
      followThroughPercent: 0
    };
    render(
      <WeeklyReviewView
        selection={selection}
        currentWeekStartDate="2026-03-02"
        currentDate="2026-03-04"
        categoryScores={[]}
        categoryIds={[]}
        trend={[]}
        comparisonDate="2026-02-25"
        scope="week"
        monthAnchorDate="2026-03-01"
        onScopeChange={() => undefined}
        onDayChange={() => undefined}
        onWeekChange={() => undefined}
        onMonthChange={() => undefined}
        onOpenDetails={() => { opened = true; }}
        onTendOccurrence={occurrence => { tended = `${occurrence.rhythmId}:${occurrence.date}`; }}
      />
    );

    const toggle = screen.getByRole('button', { name: /Missed Rhythm.*Show details/ });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByRole('button', { name: 'View period details for Missed Rhythm' })).toBeTruthy();
    await user.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    await user.click(screen.getByRole('button', {
      name: 'Tend Missed Rhythm occurrence on Mar 3, 2026'
    }));
    expect(tended).toBe('missed-rhythm:2026-03-03');
    expect(opened).toBe(false);
    await user.click(screen.getByRole('button', { name: 'View period details for Missed Rhythm' }));
    expect(opened).toBe(true);
  });

  it('explains unavailable scores and changes instead of implying a zero', async () => {
    const user = userEvent.setup();
    const faithFoundation = foundationCatalogue.find(item => item.categoryId === 'faith');
    if (!faithFoundation) throw new Error('Faith Foundation fixture is missing.');
    const selection: SurveyReviewOccurrenceSelection = {
      firstDate: '2026-03-02',
      lastDate: '2026-03-08',
      tended: [],
      missed: [],
      open: [],
      historyWarnings: [],
      followThroughPercent: null
    };
    const { container } = render(
      <WeeklyReviewView
        selection={selection}
        currentWeekStartDate="2026-03-02"
        currentDate="2026-03-04"
        categoryScores={[{
          categoryId: 'faith',
          score: null,
          delta: null,
          foundations: [{
            foundationId: faithFoundation.id,
            score: null,
            delta: null
          }]
        }]}
        categoryIds={['faith']}
        trend={[]}
        comparisonDate="2026-02-25"
        scope="week"
        monthAnchorDate="2026-03-01"
        onScopeChange={() => undefined}
        onDayChange={() => undefined}
        onWeekChange={() => undefined}
        onMonthChange={() => undefined}
        onOpenDetails={() => undefined}
      />
    );

    expect(container.querySelector('.weekly-review__category-score')?.textContent?.trim())
      .toBe('—');
    expect(container.querySelector('.weekly-review__delta-placeholder')?.getAttribute('aria-label'))
      .toBe('Faith change: no comparable change');
    await user.click(screen.getByRole('button', { name: 'About Category balance' }));
    const help = await screen.findByRole('tooltip');
    expect(within(help).getByText('Balance across your life')).toBeTruthy();
    expect(within(help).getByText('See each category’s score and how it changed. Expand a category to see its Foundations.')).toBeTruthy();
    expect(within(help).getByText('— Not enough information to show a score or change.')).toBeTruthy();
    expect(container.querySelector('.weekly-review__category-heading')?.contains(help)).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Expand Category balance' }));
    expect(screen.getByRole('button', { name: 'Collapse Category balance' }).getAttribute('aria-expanded'))
      .toBe('true');
    expect(screen.getByText('Score')).toBeTruthy();
    expect(screen.getByText('Change')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Faith, Unavailable/ }));
    expect(container.querySelectorAll('.weekly-review__delta-placeholder[title="No comparable change"]'))
      .toHaveLength(2);
  });
});

describe('Survey Review period disclosures and comparisons', () => {
  const selection: SurveyReviewOccurrenceSelection = {
    firstDate: '2026-03-02',
    lastDate: '2026-03-04',
    tended: [],
    missed: [],
    open: [],
    historyWarnings: [],
    followThroughPercent: null
  };
  const categoryScores = [{
    categoryId: 'faith',
    score: 72,
    delta: 4,
    foundations: []
  }] as const;
  const comparableTrend: SurveyReviewTrendPoint[] = [{
    firstDate: '2026-02-23',
    lastDate: '2026-02-25',
    label: 'Week of Feb 23',
    axisLabel: 'Feb 23',
    partial: true,
    tendedCount: 1,
    missedCount: 1,
    eligibleCount: 2,
    followThroughPercent: 50,
    historyWarningCount: 0
  }, {
    firstDate: '2026-03-02',
    lastDate: '2026-03-04',
    label: 'This week so far',
    axisLabel: 'Mar 2',
    partial: true,
    tendedCount: 5,
    missedCount: 3,
    eligibleCount: 8,
    followThroughPercent: 62.5,
    historyWarningCount: 0
  }];

  it('keeps explicit Trends and Category balance disclosure choices across period and tab changes', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <WeeklyReviewView
        selection={selection}
        currentWeekStartDate="2026-03-02"
        currentDate="2026-03-04"
        categoryScores={categoryScores}
        categoryIds={['faith']}
        trend={comparableTrend}
        comparisonDate="2026-02-25"
        scope="week"
        monthAnchorDate="2026-03-01"
        onScopeChange={() => undefined}
        onDayChange={() => undefined}
        onWeekChange={() => undefined}
        onMonthChange={() => undefined}
        onOpenDetails={() => undefined}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Collapse Trends' }));
    await user.click(screen.getByRole('button', { name: 'Collapse Category balance' }));
    expect(screen.getByRole('button', { name: 'Expand Trends' }).getAttribute('aria-expanded'))
      .toBe('false');
    expect(screen.getByRole('button', { name: 'Expand Category balance' }).getAttribute('aria-expanded'))
      .toBe('false');

    rerender(
      <WeeklyReviewView
        selection={{ ...selection, firstDate: '2026-03-04', lastDate: '2026-03-04' }}
        currentWeekStartDate="2026-03-02"
        currentDate="2026-03-04"
        categoryScores={[]}
        categoryIds={[]}
        trend={[]}
        comparisonDate="2026-03-03"
        scope="day"
        monthAnchorDate="2026-03-01"
        onScopeChange={() => undefined}
        onDayChange={() => undefined}
        onWeekChange={() => undefined}
        onMonthChange={() => undefined}
        onOpenDetails={() => undefined}
        occurrenceTab="open"
      />
    );

    expect(screen.getByRole('tab', { name: 'Open · 0' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('button', { name: 'Expand Trends' }).getAttribute('aria-expanded'))
      .toBe('false');
    expect(screen.getByRole('button', { name: 'Expand Category balance' }).getAttribute('aria-expanded'))
      .toBe('false');
  });

  it('shows one occurrence-count comparison only for complete, equivalent elapsed periods', () => {
    const { container, rerender } = render(
      <WeeklyReviewView
        selection={selection}
        currentWeekStartDate="2026-03-02"
        currentDate="2026-03-04"
        categoryScores={[]}
        categoryIds={[]}
        trend={comparableTrend}
        comparisonDate="2026-02-25"
        scope="week"
        monthAnchorDate="2026-03-01"
        onScopeChange={() => undefined}
        onDayChange={() => undefined}
        onWeekChange={() => undefined}
        onMonthChange={() => undefined}
        onOpenDetails={() => undefined}
      />
    );

    expect(container.querySelectorAll('.weekly-review__period-comparison')).toHaveLength(1);
    expect(container.querySelector('.weekly-review__period-comparison')?.textContent)
      .toBe('You tended 4 more Rhythms than the same days last week.');

    rerender(
      <WeeklyReviewView
        selection={{ ...selection, firstDate: '2026-02-23', lastDate: '2026-02-25' }}
        currentWeekStartDate="2026-03-02"
        currentDate="2026-03-08"
        categoryScores={[]}
        categoryIds={[]}
        trend={[
          { ...comparableTrend[0]!, firstDate: '2026-02-16', lastDate: '2026-02-18', tendedCount: 1 },
          { ...comparableTrend[0]!, firstDate: '2026-02-23', lastDate: '2026-02-25', tendedCount: 3 },
          comparableTrend[1]!
        ]}
        comparisonDate="2026-02-18"
        scope="week"
        monthAnchorDate="2026-03-01"
        onScopeChange={() => undefined}
        onDayChange={() => undefined}
        onWeekChange={() => undefined}
        onMonthChange={() => undefined}
        onOpenDetails={() => undefined}
      />
    );

    expect(container.querySelector('.weekly-review__period-comparison')?.textContent)
      .toBe('You tended 2 more Rhythms than the previous week.');

    rerender(
      <WeeklyReviewView
        selection={{
          ...selection,
          historyWarnings: [{
            rhythmId: 'missing-rhythm',
            rhythmTitle: 'Missing Rhythm',
            reason: 'Schedule history is unavailable.'
          }]
        }}
        currentWeekStartDate="2026-03-02"
        currentDate="2026-03-04"
        categoryScores={[]}
        categoryIds={[]}
        trend={comparableTrend.map((point, index) => ({
          ...point,
          historyWarningCount: index === 1 ? 1 : 0
        }))}
        comparisonDate="2026-02-25"
        scope="week"
        monthAnchorDate="2026-03-01"
        onScopeChange={() => undefined}
        onDayChange={() => undefined}
        onWeekChange={() => undefined}
        onMonthChange={() => undefined}
        onOpenDetails={() => undefined}
      />
    );

    expect(container.querySelector('.weekly-review__period-comparison')).toBeNull();
  });
});

describe('Survey Review trend', () => {
  it('lets a selected column inspect its period and percentage without changing period navigation', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <SurveyReviewTrend
        scope="month"
        points={[
          {
            firstDate: '2026-02-01',
            lastDate: '2026-02-28',
            label: 'Feb 2026',
            axisLabel: 'Feb',
            partial: false,
            tendedCount: 5,
            missedCount: 5,
            eligibleCount: 10,
            followThroughPercent: 50,
            historyWarningCount: 0
          },
          {
            firstDate: '2026-03-01',
            lastDate: '2026-03-31',
            label: 'Mar 2026',
            axisLabel: 'Mar',
            partial: false,
            tendedCount: 3,
            missedCount: 1,
            eligibleCount: 4,
            followThroughPercent: 75,
            historyWarningCount: 0
          },
          {
            firstDate: '2026-04-01',
            lastDate: '2026-04-30',
            label: 'Apr 2026',
            axisLabel: 'Apr',
            partial: false,
            tendedCount: 3,
            missedCount: 2,
            eligibleCount: 5,
            followThroughPercent: 60,
            historyWarningCount: 0
          }
        ]}
      />
    );

    expect(screen.getByRole('heading', { name: 'Trends' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Follow-through by recent months; horizontally scrollable' })).toBeTruthy();
    expect(screen.getByText('↓ 15 points from last month')).toBeTruthy();
    expect(screen.getByText('Apr 2026 · 60%')).toBeTruthy();
    expect(screen.queryByText(/Comparison unavailable/)).toBeNull();
    expect(screen.queryByText('View trend data')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'About Trends' }));
    const trendHelp = await screen.findByRole('tooltip');
    expect(within(trendHelp).getByText('Your progress over time')).toBeTruthy();
    expect(within(trendHelp).getByText('Each bar shows your follow-through for that day, week, or month.')).toBeTruthy();
    expect(within(trendHelp).getByText('— Not enough information yet.')).toBeTruthy();
    expect(container.querySelector('.weekly-review__trend-title')?.contains(trendHelp)).toBe(true);
    const marchColumn = screen.getByRole('button', { name: 'Mar 2026: 75%' });
    await user.click(marchColumn);

    expect(marchColumn.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('↑ 25 points from previous month')).toBeTruthy();
    expect(screen.getByText('Mar 2026 · 75%')).toBeTruthy();
  });

  it('labels partial periods and distinguishes incomplete history from no results', () => {
    const { container } = render(
      <SurveyReviewTrend
        scope="month"
        points={[
          {
            firstDate: '2026-02-01',
            lastDate: '2026-02-28',
            label: 'Feb 2026',
            axisLabel: 'Feb',
            partial: false,
            tendedCount: 7,
            missedCount: 3,
            eligibleCount: 10,
            followThroughPercent: 70,
            historyWarningCount: 0
          },
          {
            firstDate: '2026-03-01',
            lastDate: '2026-03-10',
            label: 'This month so far',
            axisLabel: 'Mar',
            partial: true,
            tendedCount: 1,
            missedCount: 0,
            eligibleCount: 1,
            followThroughPercent: null,
            historyWarningCount: 1
          }
        ]}
      />
    );

    expect(screen.getByRole('button', {
      name: 'This month so far: result unavailable, partial period; comparisons use the same elapsed portion'
    })).toBeTruthy();
    expect(screen.getByText('—')).toBeTruthy();
    expect(screen.getByText('This month · —')).toBeTruthy();
    expect(screen.getByText('Some values unavailable')).toBeTruthy();
    expect(container.querySelector('.weekly-review__chart-scroll')).not.toBeNull();
    expect(container.querySelector('.weekly-review__chart-controls')).not.toBeNull();
    expect(screen.queryByText(/Comparison unavailable/)).toBeNull();
  });

  it('starts unavailable trend sections collapsed and shows no-results periods without treating them as zero', async () => {
    const user = userEvent.setup();
    const point: SurveyReviewTrendPoint = {
      firstDate: '2026-03-01',
      lastDate: '2026-03-10',
      label: 'This month so far',
      axisLabel: 'Mar',
      partial: true,
      tendedCount: 0,
      missedCount: 0,
      eligibleCount: 0,
      followThroughPercent: null,
      historyWarningCount: 0
    };
    const { container } = render(<SurveyReviewTrend scope="month" points={[point]} />);

    expect(screen.getByText('No results yet')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Expand Trends' }).getAttribute('aria-expanded'))
      .toBe('false');
    await user.click(screen.getByRole('button', { name: 'Expand Trends' }));
    expect(screen.getByText('This month · No results yet')).toBeTruthy();
    expect(screen.getByRole('list', { name: 'Values for recent months' }).textContent)
      .toContain('This month so far: no results yet, partial period; comparisons use the same elapsed portion');
    expect(container.querySelector('.weekly-review__chart-scroll')).toBeNull();
    expect(screen.queryByText('0%')).toBeNull();
  });

  it('keeps incomplete history values unavailable and distinct from a genuine zero-percent result', async () => {
    const user = userEvent.setup();
    const point: SurveyReviewTrendPoint = {
      firstDate: '2026-03-01',
      lastDate: '2026-03-10',
      label: 'This month so far',
      axisLabel: 'Mar',
      partial: true,
      tendedCount: 1,
      missedCount: 0,
      eligibleCount: 1,
      followThroughPercent: null,
      historyWarningCount: 1
    };
    const { container } = render(<SurveyReviewTrend scope="month" points={[point]} />);

    expect(screen.getByText('Values unavailable')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Expand Trends' }).getAttribute('aria-expanded'))
      .toBe('false');
    await user.click(screen.getByRole('button', { name: 'Expand Trends' }));
    expect(screen.getByText('This month · —')).toBeTruthy();
    expect(screen.getByRole('list', { name: 'Values for recent months' }).textContent)
      .toContain('This month so far: result unavailable, partial period; comparisons use the same elapsed portion');
    expect(container.querySelector('.weekly-review__chart-scroll')).toBeNull();
    expect(screen.queryByText('0%')).toBeNull();
  });

  it('shows exact zero and hides display approximation markers while preserving their accessible meaning', async () => {
    const user = userEvent.setup();
    const points: SurveyReviewTrendPoint[] = [{
      firstDate: '2026-03-01',
      lastDate: '2026-03-01',
      label: 'Mar 1',
      axisLabel: 'Mar 1',
      partial: false,
      tendedCount: 0,
      missedCount: 3,
      eligibleCount: 3,
      followThroughPercent: 0,
      historyWarningCount: 0
    }, {
      firstDate: '2026-03-02',
      lastDate: '2026-03-02',
      label: 'Mar 2',
      axisLabel: 'Mar 2',
      partial: false,
      tendedCount: 1,
      missedCount: 2,
      eligibleCount: 3,
      followThroughPercent: 100 / 3,
      historyWarningCount: 0
    }];
    render(<SurveyReviewTrend scope="day" points={points} />);

    expect(screen.getByRole('button', { name: 'Mar 1: 0%' })).toBeTruthy();
    const approximate = screen.getByRole('button', { name: 'Mar 2: approximately 34%' });
    expect(approximate.textContent).toContain('34%');
    expect(approximate.textContent).not.toMatch(/[≈=]/);
    await user.click(approximate);
    expect(screen.getByText('↑ 33 points from yesterday')).toBeTruthy();
    expect(screen.getByText('Mar 2 · 34%').getAttribute('aria-label'))
      .toBe('Mar 2: approximately 34%');
  });

  it('uses the same elapsed portion of the previous week for a partial comparison', () => {
    render(
      <SurveyReviewTrend
        scope="week"
        points={[{
          firstDate: '2026-03-02',
          lastDate: '2026-03-04',
          label: 'Week of Mar 2',
          axisLabel: 'Mar 2',
          partial: true,
          tendedCount: 2,
          missedCount: 3,
          eligibleCount: 5,
          followThroughPercent: 40,
          historyWarningCount: 0
        }, {
          firstDate: '2026-03-09',
          lastDate: '2026-03-11',
          label: 'This week so far',
          axisLabel: 'Mar 9',
          partial: true,
          tendedCount: 3,
          missedCount: 2,
          eligibleCount: 5,
          followThroughPercent: 60,
          historyWarningCount: 0
        }]}
      />
    );

    expect(screen.getByText('↑ 20 points from the same elapsed portion of last week')).toBeTruthy();
  });

  it('scrolls chart history with the previous and next controls without changing Review navigation', async () => {
    const user = userEvent.setup();
    const points: SurveyReviewTrendPoint[] = Array.from({ length: 4 }, (_, index) => ({
      firstDate: `2026-03-0${index + 1}`,
      lastDate: `2026-03-0${index + 1}`,
      label: `Mar ${index + 1}`,
      axisLabel: `Mar ${index + 1}`,
      partial: false,
      tendedCount: 1,
      missedCount: 1,
      eligibleCount: 2,
      followThroughPercent: 50,
      historyWarningCount: 0
    }));
    const originalClientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    const originalScrollWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollWidth');
    Object.defineProperties(HTMLElement.prototype, {
      clientWidth: {
        configurable: true,
        get(this: HTMLElement) {
          return this.classList.contains('weekly-review__chart-scroll')
            ? 100
            : originalClientWidth?.get?.call(this) ?? 0;
        }
      },
      scrollWidth: {
        configurable: true,
        get(this: HTMLElement) {
          return this.classList.contains('weekly-review__chart-scroll')
            ? 400
            : originalScrollWidth?.get?.call(this) ?? 0;
        }
      }
    });
    let container: HTMLElement | undefined;
    try {
      container = render(<SurveyReviewTrend scope="day" points={points} />).container;
    } finally {
      if (originalClientWidth) Object.defineProperty(HTMLElement.prototype, 'clientWidth', originalClientWidth);
      else Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth');
      if (originalScrollWidth) Object.defineProperty(HTMLElement.prototype, 'scrollWidth', originalScrollWidth);
      else Reflect.deleteProperty(HTMLElement.prototype, 'scrollWidth');
    }
    if (!container) throw new Error('The rendered chart container is missing.');
    const chart = screen.getByRole('region', {
      name: 'Follow-through by recent days; horizontally scrollable'
    }) as HTMLDivElement;
    Object.defineProperties(chart, {
      clientWidth: { configurable: true, value: 100 },
      scrollWidth: { configurable: true, value: 400 },
      scrollLeft: { configurable: true, writable: true, value: chart.scrollLeft }
    });
    Object.defineProperty(chart, 'scrollBy', {
      configurable: true,
      value: ({ left }: ScrollToOptions) => {
        chart.scrollLeft += left ?? 0;
        act(() => {
          fireEvent.scroll(chart);
        });
      }
    });
    chart.dispatchEvent(new Event('scroll', { bubbles: true }));

    const earlier = screen.getByRole('button', { name: 'Show previous chart periods' });
    const later = screen.getByRole('button', { name: 'Show next chart periods' });
    expect(earlier.textContent).toBe('‹');
    expect(later.textContent).toBe('›');
    expect(chart.compareDocumentPosition(earlier) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect((earlier as HTMLButtonElement).disabled).toBe(false);
    expect((later as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Swipe for earlier days')).toBeTruthy();
    const selectedStatus = container.querySelector('.weekly-review__trend-inspection')?.textContent;
    await user.click(earlier);
    expect(chart.scrollLeft).toBe(225);
    expect((later as HTMLButtonElement).disabled).toBe(false);
    await user.click(later);
    expect(chart.scrollLeft).toBe(300);
    for (let index = 0; index < 4; index += 1) await user.click(earlier);
    expect(chart.scrollLeft).toBe(0);
    expect((earlier as HTMLButtonElement).disabled).toBe(true);
    expect((later as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByText('Swipe for earlier days')).toBeNull();
    expect(container.querySelector('.weekly-review__trend-inspection')?.textContent).toBe(selectedStatus);
    await user.click(later);
    expect(screen.getByText('Swipe for earlier days')).toBeTruthy();
  });
});

describe('Survey Review period navigation and outcome tabs', () => {
  it('navigates by one day, blocks future navigation, and exposes only the selected results', async () => {
    const user = userEvent.setup();
    let navigatedDate = '';
    const selection: SurveyReviewOccurrenceSelection = {
      firstDate: '2026-03-08',
      lastDate: '2026-03-08',
      tended: [],
      missed: [],
      open: [{
        rhythmId: 'open-rhythm',
        rhythmTitle: 'Open Rhythm',
        date: '2026-03-08',
        completionDate: null,
        status: 'open',
        recordIds: [],
        personNames: [],
        unresolvedPersonCount: 0
      }],
      historyWarnings: [],
      followThroughPercent: null
    };

    render(
      <WeeklyReviewView
        selection={selection}
        currentWeekStartDate="2026-03-02"
        currentDate="2026-03-08"
        categoryScores={[]}
        categoryIds={[]}
        trend={[]}
        comparisonDate="2026-03-07"
        scope="day"
        monthAnchorDate="2026-03-01"
        onScopeChange={() => undefined}
        onDayChange={date => { navigatedDate = date; }}
        onWeekChange={() => undefined}
        onMonthChange={() => undefined}
        onOpenDetails={() => undefined}
        occurrenceTab="open"
      />
    );

    expect(screen.getByRole('tab', { name: 'Day' }).getAttribute('aria-selected')).toBe('true');
    expect((screen.getByRole('button', { name: 'Next day' }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Previous day' }));
    expect(navigatedDate).toBe('2026-03-07');
    expect(screen.getByRole('tab', { name: 'Open · 1' })).toBeTruthy();
    expect(screen.getByText('Open Rhythm')).toBeTruthy();
    expect(screen.queryByText('No open occurrences in Mar 8, 2026.')).toBeNull();
  });

  it('limits occurrence history until the user expands it', async () => {
    const user = userEvent.setup();
    const selection: SurveyReviewOccurrenceSelection = {
      firstDate: '2026-03-02',
      lastDate: '2026-03-08',
      tended: Array.from({ length: 8 }, (_, index) => ({
        rhythmId: `rhythm-${index}`,
        rhythmTitle: `Rhythm ${index}`,
        date: '2026-03-02',
        completionDate: '2026-03-02',
        status: 'tended' as const,
        recordIds: [`completion-${index}`],
        personNames: [],
        unresolvedPersonCount: 0
      })),
      missed: [],
      open: [],
      historyWarnings: [],
      followThroughPercent: 100
    };

    const { container } = render(
      <WeeklyReviewView
        selection={selection}
        currentWeekStartDate="2026-03-02"
        currentDate="2026-03-08"
        categoryScores={[]}
        categoryIds={[]}
        trend={[]}
        comparisonDate="2026-03-01"
        scope="week"
        monthAnchorDate="2026-03-01"
        onScopeChange={() => undefined}
        onDayChange={() => undefined}
        onWeekChange={() => undefined}
        onMonthChange={() => undefined}
        onOpenDetails={() => undefined}
        occurrenceTab="tended"
      />
    );

    expect(container.querySelectorAll('.weekly-review__list:not(.weekly-review__list--grouped) > li'))
      .toHaveLength(6);
    await user.click(screen.getByRole('button', { name: 'View all 8 occurrences' }));
    expect(container.querySelectorAll('.weekly-review__list:not(.weekly-review__list--grouped) > li'))
      .toHaveLength(8);
  });

  it('groups all outcomes by Rhythm ID while preserving occurrence totals and occurrence-specific actions', async () => {
    const user = userEvent.setup();
    const repeated = {
      rhythmId: 'breakfast-devo',
      rhythmTitle: 'Breakfast Devo',
      completionDate: '2026-03-02',
      status: 'tended' as const,
      recordIds: ['completion-1'],
      timeOfDay: 'morning' as const,
      timeLabel: 'Morning',
      personNames: ['Amy'],
      unresolvedPersonCount: 0
    };
    const distinctSameTitle = {
      ...repeated,
      rhythmId: 'breakfast-devo-other',
      date: '2026-03-03',
      recordIds: ['completion-other']
    };
    const firstOccurrence = { ...repeated, date: '2026-03-02' };
    const secondOccurrence = {
      ...repeated,
      date: '2026-03-04',
      completionDate: '2026-03-04',
      recordIds: ['completion-2']
    };
    const missedOccurrences = [{
      ...repeated,
      rhythmId: 'missed-rhythm',
      rhythmTitle: 'Missed Rhythm',
      date: '2026-03-02',
      completionDate: null,
      status: 'missed' as const,
      recordIds: []
    }, {
      ...repeated,
      rhythmId: 'missed-rhythm',
      rhythmTitle: 'Missed Rhythm',
      date: '2026-03-05',
      completionDate: null,
      status: 'missed' as const,
      recordIds: []
    }];
    const selection: SurveyReviewOccurrenceSelection = {
      firstDate: '2026-03-02',
      lastDate: '2026-03-08',
      tended: [secondOccurrence, distinctSameTitle, firstOccurrence],
      missed: missedOccurrences,
      open: [],
      historyWarnings: [],
      followThroughPercent: 60
    };
    let opened: string | null = null;
    const tended: string[] = [];
    function ControlledReview() {
      const [tab, setTab] = useState<'tended' | 'missed' | 'open'>('tended');
      return (
        <WeeklyReviewView
          selection={selection}
          currentWeekStartDate="2026-03-02"
          currentDate="2026-03-08"
          categoryScores={[]}
          categoryIds={[]}
          trend={[]}
          comparisonDate="2026-03-01"
          scope="week"
          monthAnchorDate="2026-03-01"
          onScopeChange={() => undefined}
          onDayChange={() => undefined}
          onWeekChange={() => undefined}
          onMonthChange={() => undefined}
          onOpenDetails={occurrence => { opened = occurrence.rhythmId; }}
          onTendOccurrence={occurrence => { tended.push(occurrence.date); }}
          occurrenceTab={tab}
          onOccurrenceTabChange={setTab}
        />
      );
    }
    const { container } = render(<ControlledReview />);

    expect(screen.getByRole('tab', { name: 'Tended · 3' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Missed · 2' })).toBeTruthy();
    expect(container.querySelectorAll('.weekly-review__rhythm-card')).toHaveLength(2);
    expect(container.querySelectorAll('.weekly-review__rhythm-expanded:not([hidden]) [data-weekly-review-details]'))
      .toHaveLength(0);
    const sameTitleGroups = container.querySelectorAll('[data-weekly-review-rhythm-id]');
    expect([...sameTitleGroups].map(group => group.getAttribute('data-weekly-review-rhythm-id')))
      .toEqual(['breakfast-devo', 'breakfast-devo-other']);
    const secondSameTitle = screen.getByRole('button', {
      name: /Breakfast Devo, Tue, Mar 3 · Morning, tended\. Show details/
    });
    await user.click(secondSameTitle);
    expect(container.querySelectorAll('.weekly-review__rhythm-expanded:not([hidden]) [data-weekly-review-details]'))
      .toHaveLength(1);
    await user.click(screen.getByRole('button', {
      name: /View details for Breakfast Devo, Tue, Mar 3 · Morning, tended/
    }));
    expect(opened).toBe('breakfast-devo-other');

    await user.click(screen.getByRole('tab', { name: 'Missed · 2' }));
    expect(container.querySelectorAll('.weekly-review__rhythm-card')).toHaveLength(1);
    const missedToggle = screen.getByRole('button', { name: /Missed Rhythm.*Show details/ });
    await user.click(missedToggle);
    expect(container.querySelectorAll('.weekly-review__rhythm-expanded:not([hidden]) [data-weekly-review-details]'))
      .toHaveLength(2);
    const tendButtons = screen.getAllByRole('button', { name: /Tend Missed Rhythm occurrence on/ });
    expect(tendButtons).toHaveLength(2);
    await user.click(tendButtons[1]!);
    expect(tended).toEqual(['2026-03-05']);
  });

  it('keeps unresolved Open groups accessible without implying a resolved Rhythm card', async () => {
    const user = userEvent.setup();
    const occurrence = {
      rhythmId: 'open-rhythm',
      rhythmTitle: 'Open Rhythm',
      date: '2026-03-08',
      completionDate: null,
      status: 'open' as const,
      recordIds: [],
      timeOfDay: 'evening' as const,
      timeLabel: 'Evening',
      personNames: ['Amy'],
      unresolvedPersonCount: 0
    };
    const selection: SurveyReviewOccurrenceSelection = {
      firstDate: '2026-03-08',
      lastDate: '2026-03-08',
      tended: [],
      missed: [],
      open: [occurrence],
      historyWarnings: [],
      followThroughPercent: null
    };
    let opened: string | null = null;
    let tended: string | null = null;
    const { container } = render(
      <WeeklyReviewView
        selection={selection}
        currentWeekStartDate="2026-03-02"
        currentDate="2026-03-08"
        categoryScores={[]}
        categoryIds={[]}
        trend={[]}
        comparisonDate="2026-03-07"
        scope="day"
        monthAnchorDate="2026-03-01"
        onScopeChange={() => undefined}
        onDayChange={() => undefined}
        onWeekChange={() => undefined}
        onMonthChange={() => undefined}
        onOpenDetails={value => { opened = `${value.rhythmId}:${value.date}`; }}
        onTendOccurrence={value => { tended = `${value.rhythmId}:${value.date}`; }}
        occurrenceTab="open"
      />
    );

    const row = screen.getByRole('button', { name: 'Open Rhythm. Show details' });
    expect(row.classList.contains('home-today-plan__row')).toBe(true);
    expect(row.querySelector('.home-today-plan__status')).toBeTruthy();
    expect(row.querySelector('.home-today-plan__chevron')).toBeTruthy();
    expect(row.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByRole('button', { name: 'View period details for Open Rhythm' })).toBeTruthy();
    await user.click(row);
    expect(row.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('Rhythm details are unavailable for this occurrence.')).toBeTruthy();
    expect(screen.queryByText('Open', { selector: '.weekly-review__occurrence-status' })).toBeNull();
    const tendButton = screen.getByRole('button', { name: 'Tend Open Rhythm, Sun, Mar 8 · Evening' });
    await user.click(tendButton);
    expect(tended).toBe('open-rhythm:2026-03-08');
    await user.click(screen.getByRole('button', { name: 'View period details for Open Rhythm' }));
    expect(opened).toBe('open-rhythm:2026-03-08');
    expect(container.querySelectorAll('.weekly-review__rhythm-card')).toHaveLength(1);
  });

  it('uses Today Full Day details for Open cards and keeps each Tend action tied to its occurrence', async () => {
    const user = userEvent.setup();
    const people: PersonPreview[] = [
      { id: 'person-amy', displayName: 'Amy Chen' },
      { id: 'person-jordan', displayName: 'Jordan Lee' }
    ];
    const rhythm: RhythmPreview = {
      id: 'open-rhythm',
      title: 'Morning reflection',
      description: 'Take a few minutes to reflect before the day begins.',
      automation: 'manual',
      status: 'Not confirmed',
      categoryIds: ['faith'],
      personIds: people.map(person => person.id),
      secondaryFoundationIds: []
    };
    const item: SurveyPeriodRhythm = {
      rhythm,
      firstDate: '2026-03-02',
      lastDate: '2026-03-08',
      occurrenceDates: ['2026-03-02', '2026-03-08'],
      scheduledOccurrenceCount: 2,
      tendedCount: 0,
      eligibleCount: 2,
      missedCount: 0,
      openCount: 2,
      score: null,
      previousScore: null,
      delta: null
    };
    const occurrences = item.occurrenceDates.map(date => ({
      rhythmId: rhythm.id,
      rhythmTitle: rhythm.title,
      date,
      completionDate: null,
      status: 'open' as const,
      recordIds: [],
      timeOfDay: 'morning' as const,
      timeLabel: 'Morning',
      personNames: people.map(person => person.displayName),
      unresolvedPersonCount: 0
    }));
    const selection: SurveyReviewOccurrenceSelection = {
      firstDate: item.firstDate,
      lastDate: item.lastDate,
      tended: [],
      missed: [],
      open: occurrences,
      historyWarnings: [],
      followThroughPercent: null
    };
    const tended: string[] = [];
    const selectedPeople: string[] = [];
    const { container } = render(
      <WeeklyReviewView
        selection={selection}
        currentWeekStartDate="2026-03-02"
        currentDate="2026-03-08"
        categoryScores={[]}
        categoryIds={[]}
        trend={[]}
        periodRhythms={[item]}
        people={people}
        comparisonDate="2026-03-01"
        scope="week"
        monthAnchorDate="2026-03-01"
        onScopeChange={() => undefined}
        onDayChange={() => undefined}
        onWeekChange={() => undefined}
        onMonthChange={() => undefined}
        onOpenDetails={() => undefined}
        onPersonSelect={personId => selectedPeople.push(personId)}
        onOpenCategory={() => undefined}
        onTendOccurrence={occurrence => tended.push(occurrence.date)}
        occurrenceTab="open"
      />
    );

    const card = container.querySelector<HTMLElement>('[data-weekly-review-rhythm-id="open-rhythm"]')!;
    const toggle = within(card).getByRole('button', { name: 'Morning reflection. Show details' });
    expect(toggle.querySelector('.home-today-plan__status')).toBeTruthy();
    expect(toggle.querySelector('.home-today-plan__chevron')).toBeTruthy();
    expect(toggle.textContent).not.toContain('Mar 2');
    expect(toggle.textContent).not.toContain('Mar 8');

    await user.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText(rhythm.description!)).toBeTruthy();
    expect(container.querySelectorAll('[data-review-open-occurrence-date]')).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: /Tend Morning reflection,/ })).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Open synthetic profile for Amy Chen' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open synthetic profile for Jordan Lee' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Faith' })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Tend Morning reflection, Mon, Mar 2 · Morning' }));
    expect(tended).toEqual(['2026-03-02']);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    await user.click(screen.getByRole('button', { name: 'Open synthetic profile for Amy Chen' }));
    expect(selectedPeople).toEqual(['person-amy']);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
  });

  it('shows person badges and chronological full-screen period details, then restores Review expansion', async () => {
    const user = userEvent.setup();
    const people: PersonPreview[] = [
      { id: 'person-amy', displayName: 'Amy Chen' },
      { id: 'person-jordan', displayName: 'Jordan Lee' }
    ];
    const rhythm: RhythmPreview = {
      id: 'reflection-rhythm',
      title: 'Morning reflection',
      description: 'Take a few minutes to reflect before the day begins.',
      automation: 'manual',
      status: 'Not confirmed',
      categoryIds: ['faith'],
      personIds: people.map(person => person.id),
      secondaryFoundationIds: []
    };
    const item: SurveyPeriodRhythm = {
      rhythm,
      firstDate: '2026-03-02',
      lastDate: '2026-03-08',
      occurrenceDates: ['2026-03-02', '2026-03-08'],
      scheduledOccurrenceCount: 2,
      tendedCount: 0,
      eligibleCount: 1,
      missedCount: 1,
      openCount: 1,
      score: null,
      previousScore: null,
      delta: null
    };
    const missed = {
      rhythmId: rhythm.id,
      rhythmTitle: rhythm.title,
      date: '2026-03-02',
      completionDate: null,
      status: 'missed' as const,
      recordIds: [],
      timeOfDay: 'morning' as const,
      timeLabel: 'Morning',
      personNames: ['Amy Chen', 'Jordan Lee'],
      unresolvedPersonCount: 0
    };
    const open = {
      ...missed,
      date: '2026-03-08',
      status: 'open' as const
    };
    const selection: SurveyReviewOccurrenceSelection = {
      firstDate: item.firstDate,
      lastDate: item.lastDate,
      tended: [],
      missed: [missed],
      open: [open],
      historyWarnings: [],
      followThroughPercent: 0
    };
    const selectedPeople: string[] = [];
    const { container } = render(
      <WeeklyReviewView
        selection={selection}
        currentWeekStartDate="2026-03-02"
        currentDate="2026-03-08"
        categoryScores={[]}
        categoryIds={[]}
        trend={[]}
        periodRhythms={[item]}
        people={people}
        comparisonDate="2026-03-01"
        scope="week"
        monthAnchorDate="2026-03-01"
        onScopeChange={() => undefined}
        onDayChange={() => undefined}
        onWeekChange={() => undefined}
        onMonthChange={() => undefined}
        onOpenDetails={() => undefined}
        onPersonSelect={personId => selectedPeople.push(personId)}
        occurrenceTab="missed"
      />
    );

    const missedToggle = screen.getByRole('button', { name: /Morning reflection.*Show details/ });
    await user.click(missedToggle);
    expect(screen.getByText(rhythm.description!)).toBeTruthy();
    const amyBadge = screen.getByRole('button', { name: 'Open synthetic profile for Amy Chen' });
    const jordanBadge = screen.getByRole('button', { name: 'Open synthetic profile for Jordan Lee' });
    expect(amyBadge.textContent).toBe('AC');
    expect(jordanBadge.textContent).toBe('JL');
    expect(screen.queryByText('Amy Chen')).toBeNull();
    await user.click(jordanBadge);
    expect(selectedPeople).toEqual(['person-jordan']);
    expect(missedToggle.getAttribute('aria-expanded')).toBe('true');

    await user.click(screen.getByRole('button', { name: 'View period details for Morning reflection' }));
    const dialog = screen.getByRole('dialog', { name: 'Morning reflection' });
    expect(within(dialog).getByRole('button', { name: 'Back to Review' })).toBeTruthy();
    expect(within(dialog).getByText('Occurrence history')).toBeTruthy();
    expect(within(dialog).getByText('Monday, March 2, 2026')).toBeTruthy();
    expect(within(dialog).getByText('Sunday, March 8, 2026')).toBeTruthy();
    expect(within(dialog).getByText('Missed', { selector: 'strong' })).toBeTruthy();
    expect(within(dialog).getByText('Open', { selector: 'strong' })).toBeTruthy();

    await user.click(within(dialog).getByRole('button', { name: 'Back to Review' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: rhythm.title })).toBeNull());
    expect(missedToggle.getAttribute('aria-expanded')).toBe('true');
    await user.click(screen.getByRole('tab', { name: 'Open · 1' }));
    expect(screen.getByRole('button', { name: /Morning reflection.*Hide details/ })
      .getAttribute('aria-expanded')).toBe('true');
    expect(container.querySelectorAll('.weekly-review__rhythm-card')).toHaveLength(1);
  });

  it('opens the existing plan for the next eligible occurrence without collapsing the Review card', async () => {
    const user = userEvent.setup();
    const rhythm: RhythmPreview = {
      id: 'planning-rhythm',
      title: 'Morning reflection',
      description: 'Take a few minutes to reflect before the day begins.',
      automation: 'manual',
      status: 'Not confirmed',
      categoryIds: ['faith'],
      personIds: [],
      secondaryFoundationIds: []
    };
    const periodRhythm: SurveyPeriodRhythm = {
      rhythm,
      firstDate: '2026-03-02',
      lastDate: '2026-03-08',
      occurrenceDates: ['2026-03-08'],
      scheduledOccurrenceCount: 1,
      tendedCount: 0,
      eligibleCount: 1,
      missedCount: 0,
      openCount: 1,
      score: null,
      previousScore: null,
      delta: null
    };
    const futureItem: SurveyAheadItem = {
      id: 'rhythm:planning-rhythm:2026-03-20',
      kind: 'rhythm',
      group: 'plan',
      title: rhythm.title,
      date: '2026-03-20',
      periodLabel: 'Weekly',
      rhythm
    };
    const aheadSelection: SurveyAheadSelection = {
      currentDate: '2026-03-08',
      priorities: [],
      thisWeek: [],
      timeToPlan: [futureItem],
      laterThisYear: [],
      yearEndDate: '2026-12-31'
    };
    const existingPlan: PlanningPlan = {
      id: 'existing-reflection-plan',
      sourceKind: 'rhythm',
      sourceId: rhythm.id,
      occurrenceDate: futureItem.date,
      firstStep: 'Prepare a quiet place',
      revisitDate: '2026-03-19'
    };
    const saved: { plan: PlanningPlan; mode: string }[] = [];
    const selection: SurveyReviewOccurrenceSelection = {
      firstDate: periodRhythm.firstDate,
      lastDate: periodRhythm.lastDate,
      tended: [],
      missed: [],
      open: [{
        rhythmId: rhythm.id,
        rhythmTitle: rhythm.title,
        date: '2026-03-08',
        completionDate: null,
        status: 'open',
        recordIds: [],
        personNames: [],
        unresolvedPersonCount: 0
      }],
      historyWarnings: [],
      followThroughPercent: null
    };
    const { container } = render(
      <WeeklyReviewView
        selection={selection}
        currentWeekStartDate="2026-03-02"
        currentDate="2026-03-08"
        categoryScores={[]}
        categoryIds={[]}
        trend={[]}
        periodRhythms={[periodRhythm]}
        comparisonDate="2026-03-01"
        scope="week"
        monthAnchorDate="2026-03-01"
        onScopeChange={() => undefined}
        onDayChange={() => undefined}
        onWeekChange={() => undefined}
        onMonthChange={() => undefined}
        onOpenDetails={() => undefined}
        occurrenceTab="open"
        planning={{
          selection: aheadSelection,
          settings: [],
          plans: [existingPlan],
          personSparks: [],
          onSavePlan: (plan, _leadTime, mode) => {
            saved.push({ plan, mode });
            return null;
          }
        }}
      />
    );

    const card = container.querySelector<HTMLElement>('[data-weekly-review-rhythm-id="planning-rhythm"]')!;
    const toggle = within(card).getByRole('button', { name: 'Morning reflection. Show details' });
    await user.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    await user.click(screen.getByRole('button', { name: 'Edit plan for Morning reflection' }));

    const dialog = screen.getByRole('dialog', { name: 'Edit plan' });
    expect(within(dialog).getByText(formatPlanningDateRange(futureItem.date))).toBeTruthy();
    expect((within(dialog).getByLabelText('First step') as HTMLInputElement).value)
      .toBe('Prepare a quiet place');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    await user.click(within(dialog).getByRole('button', { name: 'Save plan' }));

    expect(saved).toHaveLength(1);
    expect(saved[0]?.plan.id).toBe(existingPlan.id);
    expect(saved[0]?.plan.occurrenceDate).toBe(futureItem.date);
    expect(saved[0]?.mode).toBe('edit');
    expect(screen.getByRole('tab', { name: 'Open · 1' }).getAttribute('aria-selected')).toBe('true');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
  });

  it('explains when no upcoming eligible occurrence can be planned', async () => {
    const user = userEvent.setup();
    const rhythm: RhythmPreview = {
      id: 'no-future-rhythm',
      title: 'No future rhythm',
      automation: 'manual',
      status: 'Not confirmed',
      categoryIds: ['faith'],
      personIds: [],
      secondaryFoundationIds: []
    };
    const periodRhythm: SurveyPeriodRhythm = {
      rhythm,
      firstDate: '2026-03-02',
      lastDate: '2026-03-08',
      occurrenceDates: ['2026-03-08'],
      scheduledOccurrenceCount: 1,
      tendedCount: 0,
      eligibleCount: 1,
      missedCount: 0,
      openCount: 1,
      score: null,
      previousScore: null,
      delta: null
    };
    render(
      <WeeklyReviewView
        selection={{
          firstDate: periodRhythm.firstDate,
          lastDate: periodRhythm.lastDate,
          tended: [],
          missed: [],
          open: [{
            rhythmId: rhythm.id,
            rhythmTitle: rhythm.title,
            date: '2026-03-08',
            completionDate: null,
            status: 'open',
            recordIds: [],
            personNames: [],
            unresolvedPersonCount: 0
          }],
          historyWarnings: [],
          followThroughPercent: null
        }}
        currentWeekStartDate="2026-03-02"
        currentDate="2026-03-08"
        categoryScores={[]}
        categoryIds={[]}
        trend={[]}
        periodRhythms={[periodRhythm]}
        comparisonDate="2026-03-01"
        scope="week"
        monthAnchorDate="2026-03-01"
        onScopeChange={() => undefined}
        onDayChange={() => undefined}
        onWeekChange={() => undefined}
        onMonthChange={() => undefined}
        onOpenDetails={() => undefined}
        occurrenceTab="open"
        planning={{
          selection: {
            currentDate: '2026-03-08',
            priorities: [],
            thisWeek: [],
            timeToPlan: [],
            laterThisYear: [],
            yearEndDate: '2026-12-31'
          },
          settings: [],
          plans: [],
          personSparks: [],
          onSavePlan: () => null
        }}
      />
    );

    await user.click(screen.getByRole('button', { name: 'No future rhythm. Show details' }));
    expect(screen.getByRole('status').textContent)
      .toBe('No upcoming eligible occurrence is available in this planning horizon.');
    expect(screen.queryByRole('button', { name: 'Plan next time for No future rhythm' })).toBeNull();
  });
});
