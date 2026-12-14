import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { SurveyReviewTrend } from '../src/components/SurveyReviewTrend.tsx';
import { WeeklyReviewView } from '../src/components/WeeklyReviewView.tsx';
import { foundationCatalogue } from '../src/domain/preview-data.ts';
import type { SurveyReviewTrendPoint } from '../src/domain/survey-review.ts';
import type { SurveyReviewOccurrenceSelection } from '../src/domain/weekly-review.ts';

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
      expect(container.querySelector('.weekly-review__trend-empty')?.textContent)
        .toContain('A trend will appear when recent periods include eligible outcomes.');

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
    expect(screen.getByRole('tab', { name: 'Tended · —' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Missed · —' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Open · —' })).toBeTruthy();
    expect(screen.getByRole('status', { name: 'Some history unavailable' }).textContent)
      .toContain('Some history unavailable');
    expect(container.querySelector('.weekly-review__trend-empty')?.textContent)
      .toContain('No complete trend values are available');
    expect(container.querySelectorAll('.weekly-review__history-notice')).toHaveLength(1);
    expect(container.querySelector('.weekly-review__open-note')).toBeNull();

    const trigger = screen.getByRole('button', {
      name: 'Explain unavailable Review history and list affected Rhythms'
    });
    await user.click(trigger);
    const help = await screen.findByRole('dialog', {
      name: 'Explain unavailable Review history and list affected Rhythms'
    });
    expect(within(help).getByText('Some Rhythm history is unavailable. Counts and trends may be incomplete; unavailable occurrences are not counted as missed.')).toBeTruthy();
    expect(within(help).getByText('Missing Rhythm: Schedule history is unavailable.')).toBeTruthy();
    expect(within(help).getByText('Archived Rhythm: Completion records are unavailable.')).toBeTruthy();
    expect(within(help).getByText('A deliberately long Rhythm name for the affected-history list: Its schedule could not be reconstructed.')).toBeTruthy();
    await user.keyboard('{Escape}');
    expect(document.activeElement).toBe(trigger);
  });

  it('keeps missed occurrences inspectable without offering a completion action', async () => {
    const user = userEvent.setup();
    let opened = false;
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
      />
    );

    expect(screen.queryByRole('button', { name: /Log a moment/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: /Missed Rhythm/ }));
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
    await user.click(screen.getByRole('button', { name: 'About category scores' }));
    expect(screen.getByText(/Foundation assignments are not stored historically/)).toBeTruthy();
    expect(screen.getByText(/unavailable values are shown as a dash/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Faith, Unavailable/ }));
    expect(container.querySelectorAll('.weekly-review__delta-placeholder[title="No comparable change"]'))
      .toHaveLength(2);
  });
});

describe('Survey Review trend', () => {
  it('lets a selected column inspect its period and percentage without changing period navigation', async () => {
    const user = userEvent.setup();
    render(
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
    expect(screen.getByRole('group', { name: 'Follow-through by recent months' })).toBeTruthy();
    expect(screen.getByText('↓ 15 pts')).toBeTruthy();
    expect(screen.getByText('Apr 2026: 60%')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'About Follow-through trends' }));
    expect((await screen.findByRole('tooltip')).textContent).toContain('Follow-through');
    const marchColumn = screen.getByRole('button', { name: 'Mar 2026: =75%' });
    await user.click(marchColumn);

    expect(marchColumn.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('↑ 25 pts')).toBeTruthy();
    expect(screen.getByText(/Mar 2026\s*:\s*=75%/)).toBeTruthy();
  });

  it('labels partial periods and explains a withheld result when history is incomplete', () => {
    render(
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
      name: 'This month so far: not shown; 1 history warning, partial period'
    })).toBeTruthy();
    expect(screen.getByText('—')).toBeTruthy();
    expect(screen.getByText('so far vs the same elapsed portion of Feb 2026')).toBeTruthy();
  });

  it('replaces an all-empty trend with a compact message', () => {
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
    render(<SurveyReviewTrend scope="month" points={[point]} />);

    expect(screen.getByRole('status').textContent)
      .toBe('A trend will appear when recent periods include eligible outcomes.');
    expect(document.querySelector('.weekly-review__chart-columns')).toBeNull();
  });

  it('summarizes an all-incomplete trend without rendering blank bars', () => {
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
    render(<SurveyReviewTrend scope="month" points={[point]} />);

    expect(screen.getByRole('status').textContent)
      .toBe('No complete trend values are available while Rhythm history is incomplete.');
    expect(document.querySelector('.weekly-review__chart-columns')).toBeNull();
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

    expect(container.querySelectorAll('.weekly-review__list > li')).toHaveLength(6);
    await user.click(screen.getByRole('button', { name: 'View all 8' }));
    expect(container.querySelectorAll('.weekly-review__list > li')).toHaveLength(8);
  });
});
