import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { SurveyRhythmPeriodSheet } from '../src/components/SurveyRhythmPeriodSheet.tsx';
import type { SurveyPeriodRhythm } from '../src/domain/survey-review.ts';
import type { RhythmPreview } from '../src/domain/preview-data.ts';

afterEach(cleanup);

describe('Survey Review Rhythm period details', () => {
  it('stacks icon, multi-digit count, and label while preserving unavailable details', () => {
    const rhythm: RhythmPreview = {
      id: 'synthetic-review-rhythm',
      title: 'Synthetic Review Rhythm',
      automation: 'manual',
      status: 'Not confirmed',
      categoryIds: [],
      personIds: [],
      secondaryFoundationIds: []
    };
    const item: SurveyPeriodRhythm = {
      rhythm,
      firstDate: '2026-03-02',
      lastDate: '2026-03-08',
      occurrenceDates: ['2026-03-02', '2026-03-03'],
      scheduledOccurrenceCount: 12,
      tendedCount: 10,
      eligibleCount: 11,
      missedCount: 1,
      openCount: 1,
      score: null,
      previousScore: null,
      delta: null,
      unavailableReason: 'History is unavailable for this period.'
    };
    const { container } = render(
      <SurveyRhythmPeriodSheet
        item={item}
        periodLabel="Mar 2–8, 2026"
        onClose={() => undefined}
        onOpenFullDetails={() => undefined}
      />
    );
    const expected = [
      ['Calendar', 'Scheduled', '12'],
      ['Circle-check', 'Tended', '10'],
      ['Circle-X', 'Missed', '1'],
      ['Clock', 'Open', '1']
    ];
    const metrics = [...container.querySelectorAll<HTMLElement>('.survey-period-sheet__metric')];

    expect(metrics).toHaveLength(expected.length);
    for (const [index, [icon, label, value]] of expected.entries()) {
      const metric = metrics[index]!;
      const valueGroup = metric.querySelector<HTMLElement>('.survey-period-sheet__metric-value');
      expect(metric.getAttribute('role')).toBe('group');
      expect(metric.getAttribute('aria-label')).toBe(`${icon}: ${value}`);
      expect(metric.firstElementChild?.tagName.toLowerCase()).toBe('svg');
      expect(valueGroup?.querySelector('strong')?.textContent).toBe(value);
      expect(valueGroup?.lastElementChild?.textContent).toBe(label);
      expect([...metric.children].map(element => element.tagName.toLowerCase()))
        .toEqual(['svg', 'span']);
    }

    const dialog = screen.getByRole('dialog', { name: rhythm.title });
    expect(within(dialog).getByText('History is unavailable for this period.')).toBeTruthy();
    expect(within(dialog).getByRole('group', { name: 'Calendar: 12' })).toBeTruthy();
    expect(within(dialog).getByRole('img', { name: 'Period score unavailable' })).toBeTruthy();
  });
});
