import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { WeeklyReviewView } from '../src/components/WeeklyReviewView.tsx';
import { foundationCatalogue } from '../src/domain/preview-data.ts';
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
          scheduledOccurrenceCount={0}
          periodLabel="March 2–8, 2026"
          scope={scope}
          monthAnchorDate="2026-03-01"
          onScopeChange={() => undefined}
          onWeekChange={() => undefined}
          onMonthChange={() => undefined}
          onOpenDetails={() => undefined}
          onLogMoment={() => undefined}
          onOpenFullDetails={() => undefined}
          onEditRhythm={() => undefined}
        />
      );

      expect(
        [...container.querySelectorAll('.weekly-review__category-toggle .weekly-review__category-delta')]
          .map(element => element.textContent?.trim())
      ).toEqual(['↑ +20', '↓ −5']);
      expect(container.querySelector('.weekly-review__insight')?.textContent)
        .toBe('Largest rise Faith +20Largest dip Marriage −5');

      const faithToggle = screen.getByRole('button', {
        name: new RegExp(`Faith, 86 points, Faith: up 20 points compared with the previous ${scope}`)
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
});
