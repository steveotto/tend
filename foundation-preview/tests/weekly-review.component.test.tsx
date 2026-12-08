import { cleanup, render, screen } from '@testing-library/react';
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
          periodRhythms={[]}
          trend={trend}
          comparisonDate="2026-02-25"
          periodLabel="March 2–8, 2026"
          scope={scope}
          monthAnchorDate="2026-03-01"
          onScopeChange={() => undefined}
          onWeekChange={() => undefined}
          onMonthChange={() => undefined}
          onOpenDetails={() => undefined}
          onOpenFullDetails={() => undefined}
        />
      );

      expect(
        [...container.querySelectorAll('.weekly-review__category-toggle .weekly-review__category-delta')]
          .map(element => element.textContent?.trim())
      ).toEqual(['↑ +20', '↓ −5']);
      expect(container.querySelector('.weekly-review__insight')?.textContent)
        .toBe('Largest rise Faith +20Largest dip Marriage −5');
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
      expect(container.querySelector('.weekly-review__insight')?.textContent).not.toContain('pts');
      expect(faithToggle.getAttribute('aria-label')).toContain('up 20 points');
      cleanup();
    }
  });

  it('withholds aggregate counts when Rhythm history is incomplete', () => {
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
        periodRhythms={[]}
        trend={[{
          firstDate: '2026-03-02',
          lastDate: '2026-03-04',
          label: 'This week so far',
          partial: true,
          tendedCount: 1,
          missedCount: 0,
          eligibleCount: 1,
          followThroughPercent: null,
          historyWarningCount: 1
        }]}
        comparisonDate="2026-02-25"
        periodLabel="March 2–8, 2026"
        scope="week"
        monthAnchorDate="2026-03-01"
        onScopeChange={() => undefined}
        onWeekChange={() => undefined}
        onMonthChange={() => undefined}
        onOpenDetails={() => undefined}
        onOpenFullDetails={() => undefined}
      />
    );

    expect(container.querySelector('.weekly-review__metric--tended strong')?.textContent)
      .toBe('—');
    expect(container.querySelector('.weekly-review__metric--missed strong')?.textContent)
      .toBe('—');
    expect(container.querySelector('.weekly-review__metric--follow-through strong')?.textContent)
      .toBe('—');
    expect(screen.getByRole('tab', { name: 'Tended · —' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Missed · —' })).toBeTruthy();
    expect(screen.getByRole('status', { name: 'History unavailable' }).textContent)
      .toContain('Counts and trend may be incomplete');
    expect(container.querySelector('.weekly-review__trend-empty')?.textContent)
      .toContain('No complete trend values are available');
    expect(container.querySelectorAll('.weekly-review__history-warning')).toHaveLength(1);
    expect(container.querySelector('.weekly-review__open-note')).toBeNull();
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
        periodRhythms={[]}
        trend={[]}
        comparisonDate="2026-02-25"
        periodLabel="March 2–8, 2026"
        scope="week"
        monthAnchorDate="2026-03-01"
        onScopeChange={() => undefined}
        onWeekChange={() => undefined}
        onMonthChange={() => undefined}
        onOpenDetails={() => { opened = true; }}
        onOpenFullDetails={() => undefined}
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
        periodRhythms={[]}
        trend={[]}
        comparisonDate="2026-02-25"
        periodLabel="March 2–8, 2026"
        scope="week"
        monthAnchorDate="2026-03-01"
        onScopeChange={() => undefined}
        onWeekChange={() => undefined}
        onMonthChange={() => undefined}
        onOpenDetails={() => undefined}
        onOpenFullDetails={() => undefined}
      />
    );

    expect(container.querySelector('.weekly-review__category-score')?.textContent?.trim())
      .toBe('—');
    expect(container.querySelector('.weekly-review__delta-placeholder')?.getAttribute('aria-label'))
      .toBe('Faith change: no comparable change');
    expect(screen.getByText(/A dash means no score or comparable change is available/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Faith, Unscored/ }));
    expect(container.querySelectorAll('.weekly-review__delta-placeholder[title="No comparable change"]'))
      .toHaveLength(2);
  });
});

describe('Survey Review trend', () => {
  it('labels partial periods and explains a withheld result when history is incomplete', () => {
    render(
      <SurveyReviewTrend
        scope="month"
        points={[
          {
            firstDate: '2026-02-01',
            lastDate: '2026-02-28',
            label: 'Feb 2026',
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

    expect(screen.getByRole('listitem', {
      name: 'This month so far: not shown; 1 history warning'
    })).toBeTruthy();
    expect(screen.getByText('—')).toBeTruthy();
    expect(screen.getByText(/partial periods are labeled/i)).toBeTruthy();
  });

  it('replaces an all-empty trend with a compact message', () => {
    const point: SurveyReviewTrendPoint = {
      firstDate: '2026-03-01',
      lastDate: '2026-03-10',
      label: 'This month so far',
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
    expect(document.querySelector('.weekly-review__trend-list')).toBeNull();
  });

  it('summarizes an all-incomplete trend without rendering blank bars', () => {
    const point: SurveyReviewTrendPoint = {
      firstDate: '2026-03-01',
      lastDate: '2026-03-10',
      label: 'This month so far',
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
    expect(document.querySelector('.weekly-review__trend-list')).toBeNull();
  });
});
