import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ScoringFeedbackPanel } from '../src/components/ScoringFeedbackPanel.tsx';
import type { ScoringFeedbackImpact } from '../src/domain/scoring-feedback.ts';
import { foundationCatalogue } from '../src/domain/preview-data.ts';

afterEach(cleanup);

function impact(overrides: Partial<ScoringFeedbackImpact> = {}): ScoringFeedbackImpact {
  return {
    completionId: 'completion-1',
    rhythmId: 'rhythm-1',
    rhythmTitle: 'Read together',
    rhythm: {
      id: 'rhythm-1',
      type: 'rhythm',
      before: 48.3,
      after: 49.2,
      change: 'increased',
      consistency: { before: 62, after: 63 },
      onTrack: { before: 80, after: 80 }
    },
    affected: [
      {
        id: 'connection',
        type: 'foundation',
        before: 47,
        after: 50,
        change: 'increased',
        consistency: { before: 45, after: 50 },
        onTrack: { before: 60, after: 65 }
      },
      {
        id: 'faith',
        type: 'category',
        before: 48.1,
        after: 48.3,
        change: 'increased',
        consistency: { before: null, after: null },
        onTrack: { before: null, after: null }
      },
      {
        id: 'marriage',
        type: 'category',
        before: 54,
        after: 55,
        change: 'increased',
        consistency: { before: null, after: null },
        onTrack: { before: null, after: null }
      }
    ],
    hasScoreIncrease: true,
    ...overrides
  };
}

describe('scoring feedback presentation', () => {
  it('keeps the confirmation compact and opens the complete impact with accessible focus restoration', async () => {
    const user = userEvent.setup();
    const onUndo = vi.fn();
    const onClose = vi.fn();
    render(
      <ScoringFeedbackPanel
        impact={impact()}
        foundations={foundationCatalogue}
        canUndo
        onUndo={onUndo}
        onClose={onClose}
      />
    );

    const panel = screen.getByRole('complementary', { name: 'Scoring feedback' });
    expect(within(panel).getByRole('heading', { name: 'Read together tended' })).toBeTruthy();
    expect(within(panel).getByText('Rhythm Health')).toBeTruthy();
    expect(within(panel).getByRole('heading', { name: 'Also strengthened' })).toBeTruthy();
    expect(within(panel).getAllByRole('listitem')).toHaveLength(2);
    expect(within(panel).getByText('Foundation')).toBeTruthy();
    expect(within(panel).getByText('Category')).toBeTruthy();
    expect(within(panel).queryByText('+0')).toBeNull();
    expect(within(panel).getAllByText(/^\+\d+$/).map(element => element.textContent))
      .toEqual(['+1', '+3']);
    expect(within(within(panel).getAllByRole('listitem')[1]!)
      .queryByText(/^\+\d+$/)).toBeNull();
    expect(within(panel).queryByText(
      'The underlying score improved without changing its displayed point.'
    )).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('Read together tended.');

    const viewImpact = within(panel).getByRole('button', { name: 'View impact' });
    await user.click(viewImpact);
    const dialog = screen.getByRole('dialog', { name: 'Read together scoring impact' });
    expect(dialog.classList.contains('scoring-feedback-dialog')).toBe(true);
    expect(within(dialog).getByRole('heading', { name: 'Read together scoring impact' })).toBeTruthy();
    expect(within(dialog).getAllByRole('listitem')).toHaveLength(3);
    expect(within(dialog).getAllByText('Consistency')).toHaveLength(2);
    expect(within(dialog).getByText('On Track')).toBeTruthy();
    expect(within(dialog).getByText(
      'The underlying score improved without changing its displayed point.'
    )).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Close scoring impact' }));
    await waitFor(() => expect(document.activeElement).toBe(viewImpact));

    await user.click(within(panel).getByRole('button', { name: 'Undo' }));
    expect(onUndo).toHaveBeenCalledOnce();
    await user.click(within(panel).getByRole('button', { name: 'Close scoring feedback' }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('does not call an unchanged displayed value an increase and distinguishes newly scored results', async () => {
    const user = userEvent.setup();
    render(
      <ScoringFeedbackPanel
        impact={impact({
          rhythm: {
            id: 'rhythm-1',
            type: 'rhythm',
            before: null,
            after: 48.3,
            change: 'became-scored',
            consistency: { before: null, after: 48.3 },
            onTrack: { before: null, after: 49 }
          },
          affected: [{
            id: 'connection',
            type: 'foundation',
            before: null,
            after: 48.3,
            change: 'became-scored',
            consistency: { before: null, after: 48.3 },
            onTrack: { before: null, after: 49 }
          }],
          hasScoreIncrease: false
        })}
        foundations={foundationCatalogue}
        canUndo={false}
        onClose={() => undefined}
      />
    );

    const panel = screen.getByRole('complementary', { name: 'Scoring feedback' });
    expect(within(panel).getByText('Tended · Your progress is recorded.')).toBeTruthy();
    expect(within(panel).queryByRole('heading', { name: 'Also strengthened' })).toBeNull();
    await user.click(within(panel).getByRole('button', { name: 'View impact' }));
    const dialog = screen.getByRole('dialog', { name: 'Read together scoring impact' });
    expect(within(dialog).getAllByText('Now scored')).toHaveLength(2);
    expect(within(panel).queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('announces a Rhythm-only score increase without claiming a linked score changed', () => {
    render(
      <ScoringFeedbackPanel
        impact={impact({ affected: [], hasScoreIncrease: true })}
        foundations={foundationCatalogue}
        canUndo={false}
        onClose={() => undefined}
      />
    );

    expect(screen.getByRole('status').textContent).toContain('A score improved.');
    expect(screen.getByRole('status').textContent).not.toContain('linked');
  });
});
