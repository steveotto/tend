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
        before: 99,
        after: 100,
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
  it('shows one modal with score boxes, entity-specific component deltas, and explicit close', async () => {
    const user = userEvent.setup();
    const longFoundationName = 'A remarkably long Foundation name that wraps cleanly at narrow widths';
    const foundations = [
      ...foundationCatalogue.filter(foundation => foundation.id !== 'connection'),
      { id: 'connection', name: longFoundationName }
    ];
    const opener = document.createElement('button');
    opener.textContent = 'Tend Read together';
    document.body.append(opener);
    opener.focus();
    const onUndo = vi.fn();
    const onClose = vi.fn();
    const { rerender } = render(
      <ScoringFeedbackPanel
        impact={impact()}
        foundations={foundations}
        canUndo
        undoPending={false}
        undoError={null}
        onUndo={onUndo}
        onClose={onClose}
      />
    );

    const dialog = screen.getByRole('dialog', { name: 'Read together tended' });
    expect(document.querySelectorAll('dialog[open]')).toHaveLength(1);
    expect(dialog.classList.contains('scoring-feedback-dialog')).toBe(true);
    expect(within(dialog).getByRole('heading', { name: 'Read together tended' })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Close scoring feedback' })).toBeTruthy();
    expect(within(dialog).getByText('Rhythm Health')).toBeTruthy();
    expect(within(dialog).getByRole('heading', { name: 'Also strengthened' })).toBeTruthy();
    expect(within(dialog).getAllByRole('listitem')).toHaveLength(3);
    expect(within(dialog).getByText('Foundation')).toBeTruthy();
    expect(within(dialog).getAllByText('Category')).toHaveLength(2);
    expect(within(dialog).queryByRole('button', { name: 'View impact' })).toBeNull();
    expect(screen.queryByRole('complementary', { name: 'Scoring feedback' })).toBeNull();
    expect(within(dialog).queryByText(/underlying score improved/i)).toBeNull();

    const rhythmSection = within(dialog).getByRole('region', { name: 'Rhythm Health' });
    const rhythmBoxes = within(rhythmSection).getAllByRole('img');
    expect(rhythmBoxes.map(box => box.textContent)).toEqual(['49', '50']);
    expect(rhythmBoxes[0]?.classList.contains('red')).toBe(true);
    expect(rhythmBoxes[1]?.classList.contains('red')).toBe(true);
    expect(within(rhythmSection).getAllByText('+1')).toHaveLength(2);
    expect(within(rhythmSection).getByLabelText('On Track unchanged').textContent).toBe('—');
    expect(within(rhythmSection).getByText('Consistency').parentElement?.textContent).toContain('+1');

    const entries = within(dialog).getAllByRole('listitem');
    expect(entries.map(entry => within(entry).getByText(/^(Category|Foundation)$/).textContent))
      .toEqual(['Category', 'Category', 'Foundation']);

    const roundedCategory = entries[0]!;
    const categoryIdentity = roundedCategory.querySelector('.scoring-feedback__entry-name');
    const categoryType = roundedCategory.querySelector('.scoring-feedback__type');
    const categoryLabel = roundedCategory.querySelector('.scoring-feedback__entry-label');
    const categoryIcon = categoryLabel?.querySelector('.area-svg-icon');
    const categoryName = categoryLabel?.querySelector('strong');
    expect(categoryIdentity && categoryType && categoryLabel && categoryIcon && categoryName).toBeTruthy();
    expect(categoryType!.compareDocumentPosition(categoryLabel!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(categoryLabel!.firstElementChild).toBe(categoryIcon);
    expect(categoryLabel!.lastElementChild).toBe(categoryName);

    const connection = entries[2]!;
    expect(within(connection).getByText(longFoundationName)).toBeTruthy();
    expect(within(connection).getByText('On Track').parentElement?.textContent).toContain('+5');
    expect(within(connection).getByText('Consistency').parentElement?.textContent).toContain('+5');
    const roundedBoxes = within(roundedCategory).getAllByRole('img');
    expect(roundedBoxes.map(box => box.textContent)).toEqual(['49', '49']);
    expect(within(roundedCategory).queryByText(/^\+\d+$/)).toBeNull();
    const reservedChangeSlot = roundedCategory.querySelector('.scoring-feedback__change-slot');
    expect(reservedChangeSlot?.textContent?.trim()).toBe('');
    expect(within(roundedCategory).getByLabelText('On Track unavailable').textContent).toBe('—');
    const hundredBox = within(dialog).getByRole('img', { name: 'category after: 100' });
    expect(hundredBox.textContent).toBe('100');
    expect(hundredBox.classList.contains('green')).toBe(true);
    expect(within(dialog).queryByText('+0')).toBeNull();

    expect(within(dialog).getByRole('status').textContent).toContain('Read together tended.');
    await user.click(within(dialog).getByRole('button', { name: 'Undo' }));
    expect(onUndo).toHaveBeenCalledOnce();
    await user.click(within(dialog).getByRole('button', { name: 'Close scoring feedback' }));
    expect(onClose).toHaveBeenCalledOnce();
    rerender(null);
    await waitFor(() => expect(document.activeElement).toBe(opener));
    opener.remove();
  });

  it('shows unavailable-to-scored without treating it as a numeric increase', () => {
    render(
      <ScoringFeedbackPanel
        impact={impact({
          rhythm: {
            id: 'rhythm-1',
            type: 'rhythm',
            before: null,
            after: 48.3,
            change: 'became-scored',
            consistency: { before: null, after: null },
            onTrack: { before: null, after: null }
          },
          affected: [{
            id: 'connection',
            type: 'foundation',
            before: null,
            after: 48.3,
            change: 'became-scored',
            consistency: { before: null, after: null },
            onTrack: { before: null, after: null }
          }],
          hasScoreIncrease: false
        })}
        foundations={foundationCatalogue}
        canUndo={false}
        undoPending={false}
        undoError={null}
        onClose={() => undefined}
      />
    );

    const dialog = screen.getByRole('dialog', { name: 'Read together tended' });
    expect(within(dialog).getByText('Tended · Your progress is recorded.')).toBeTruthy();
    expect(within(dialog).getAllByText('Now scored')).toHaveLength(1);
    expect(within(dialog).getByRole('img', { name: 'Rhythm Health before: Not scored' }).textContent).toBe('—');
    expect(within(dialog).queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('shows undo errors without closing the modal and disables Undo while pending', () => {
    const { rerender } = render(
      <ScoringFeedbackPanel
        impact={impact()}
        foundations={foundationCatalogue}
        canUndo
        undoPending
        undoError={null}
        onUndo={() => undefined}
        onClose={() => undefined}
      />
    );
    const dialog = screen.getByRole('dialog', { name: 'Read together tended' });
    expect((within(dialog).getByRole('button', { name: 'Undo' }) as HTMLButtonElement).disabled)
      .toBe(true);
    rerender(
      <ScoringFeedbackPanel
        impact={impact()}
        foundations={foundationCatalogue}
        canUndo
        undoPending={false}
        undoError="Preview data was not saved on this device."
        onUndo={() => undefined}
        onClose={() => undefined}
      />
    );
    expect(screen.getByRole('dialog', { name: 'Read together tended' })).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('Preview data was not saved');
  });
});
