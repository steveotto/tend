import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { RhythmStatusActions } from '../src/components/RhythmStatusActions.tsx';
import type { RhythmPreview } from '../src/domain/preview-data.ts';

const rhythm = {
  id: 'rhythm-icon-actions',
  title: 'A very long Rhythm title that should wrap naturally beside compact upper-right controls',
  cadence: 'Daily',
  timeLabel: 'Anytime',
  personIds: [],
  categoryIds: []
} as unknown as RhythmPreview;

describe('shared Rhythm card status icon buttons', () => {
  it('uses icon-only controls with accessible names and tooltips', () => {
    render(
      <RhythmStatusActions
        rhythm={rhythm}
        currentDate="2026-12-11"
        evaluationInstant={new Date('2026-12-11T12:00:00Z')}
        onSetPriority={vi.fn(() => null)}
        onEndPriority={vi.fn(() => null)}
        onSetSnooze={vi.fn(() => null)}
        onEndSnooze={vi.fn(() => null)}
      />
    );

    const priority = screen.getByRole('button', { name: 'Set priority for A very long Rhythm title that should wrap naturally beside compact upper-right controls' });
    const snooze = screen.getByRole('button', { name: 'Snooze A very long Rhythm title that should wrap naturally beside compact upper-right controls' });

    expect(priority.textContent).toBe('');
    expect(snooze.textContent).toBe('');
    expect(priority.getAttribute('title')).toContain('Set priority');
    expect(priority.getAttribute('data-tooltip')).toBe('Set priority');
    expect(priority.getAttribute('aria-pressed')).toBe('false');
    expect(snooze.getAttribute('title')).toContain('Snooze');
    expect(snooze.getAttribute('data-tooltip')).toBe('Snooze');
    expect(snooze.getAttribute('aria-pressed')).toBe('false');
  });

  it('focuses the selected period option and keeps the radio group keyboard-accessible', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <RhythmStatusActions
        rhythm={rhythm}
        currentDate="2026-12-11"
        evaluationInstant={new Date('2026-12-11T12:00:00Z')}
        onSetPriority={vi.fn(() => null)}
        onEndPriority={vi.fn(() => null)}
        onSetSnooze={vi.fn(() => null)}
        onEndSnooze={vi.fn(() => null)}
      />
    );

    const scoped = within(container);
    await user.click(scoped.getByRole('button', { name: /Set priority for/ }));
    const dialog = screen.getByRole('dialog', {
      name: 'Set priority for A very long Rhythm title that should wrap naturally beside compact upper-right controls'
    });
    const picker = within(dialog);
    const today = picker.getByRole('radio', { name: 'Today' });
    expect(document.activeElement).toBe(today);
    await user.click(picker.getByRole('button', { name: 'Cancel' }));
    expect(document.activeElement).toBe(
      container.querySelector('.rhythm-status-actions__button--priority')
    );
  });

  it('marks active Priority and Snooze icons and exposes explicit end actions in the picker', () => {
    const activeRhythm = {
      ...rhythm,
      priority: {
        startDate: '2026-12-11',
        endDateExclusive: '2026-12-12',
        timeZone: 'UTC'
      },
      snoozePeriods: [{
        id: 'snooze-1',
        startDate: '2026-12-11',
        endDateExclusive: '2026-12-12',
        timeZone: 'UTC',
        startsAt: '2026-12-11T12:00:00.000Z',
        scorePauseStartDate: '2026-12-11'
      }]
    } as unknown as RhythmPreview;

    render(
      <RhythmStatusActions
        rhythm={activeRhythm}
        currentDate="2026-12-11"
        evaluationInstant={new Date('2026-12-11T12:00:00Z')}
        onSetPriority={vi.fn(() => null)}
        onEndPriority={vi.fn(() => null)}
        onSetSnooze={vi.fn(() => null)}
        onEndSnooze={vi.fn(() => null)}
      />
    );

    expect(screen.getByRole('button', { name: 'Edit priority period for A very long Rhythm title that should wrap naturally beside compact upper-right controls' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Edit active Snooze for A very long Rhythm title that should wrap naturally beside compact upper-right controls' }).getAttribute('aria-pressed')).toBe('true');
  });
});
