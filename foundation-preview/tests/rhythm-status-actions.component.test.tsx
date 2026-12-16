import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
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

afterEach(cleanup);

describe('Ahead Rhythm Priority and Snooze actions', () => {
  it('shows labeled Priority and Snooze controls with accessible names', () => {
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

    const priority = screen.getByRole('button', { name: 'Prioritize A very long Rhythm title that should wrap naturally beside compact upper-right controls' });
    const snooze = screen.getByRole('button', { name: 'Snooze A very long Rhythm title that should wrap naturally beside compact upper-right controls' });

    expect(priority.textContent).toContain('Prioritize');
    expect(snooze.textContent).toContain('Snooze');
    expect(priority.getAttribute('title')).toContain('Prioritize');
    expect(priority.getAttribute('data-tooltip')).toContain('Prioritize');
    expect(priority.getAttribute('aria-pressed')).toBe('false');
    expect(snooze.getAttribute('title')).toContain('Snooze');
    expect(snooze.getAttribute('data-tooltip')).toBe('Snooze');
    expect(snooze.getAttribute('aria-pressed')).toBe('false');
  });

  it('keeps new Snooze date selection keyboard-accessible and dismissible', async () => {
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
    await user.click(scoped.getByRole('button', { name: /Snooze / }));
    const dialog = screen.getByRole('dialog', {
      name: 'Snooze A very long Rhythm title that should wrap naturally beside compact upper-right controls'
    });
    const picker = within(dialog);
    const today = picker.getByRole('radio', { name: 'Today' });
    expect(document.activeElement).toBe(today);
    await user.click(picker.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog', { name: /Snooze/ })).toBeNull();
    expect(document.activeElement).toBe(
      container.querySelector('.rhythm-status-actions__button--snooze')
    );
  });

  it('activates Priority immediately and replaces overlapping Snooze through the existing command', async () => {
    const user = userEvent.setup();
    const onSetPriority = vi.fn(() => null);
    const onActionMessage = vi.fn();
    render(
      <RhythmStatusActions
        rhythm={rhythm}
        currentDate="2026-12-11"
        evaluationInstant={new Date('2026-12-11T12:00:00Z')}
        onSetPriority={onSetPriority}
        onEndPriority={vi.fn(() => null)}
        onSetSnooze={vi.fn(() => null)}
        onEndSnooze={vi.fn(() => null)}
        onActionMessage={onActionMessage}
      />
    );

    await user.click(screen.getByRole('button', { name: `Prioritize ${rhythm.title}` }));
    expect(onSetPriority).toHaveBeenCalledWith(
      rhythm.id,
      { startDate: '2026-12-11', endDateExclusive: null },
      true
    );
    expect(onActionMessage).toHaveBeenCalledWith(`Prioritized · ${rhythm.title}`);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('marks active Priority and Snooze, and restores Snooze from its moon control', async () => {
    const user = userEvent.setup();
    const onEndPriority = vi.fn(() => null);
    const onEndSnooze = vi.fn(() => null);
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
        onEndPriority={onEndPriority}
        onSetSnooze={vi.fn(() => null)}
        onEndSnooze={onEndSnooze}
      />
    );

    const priority = screen.getByRole('button', {
      name: `Turn off Priority for ${rhythm.title}`
    });
    const snooze = screen.getByRole('button', { name: `Resume ${rhythm.title}` });
    expect(priority.getAttribute('aria-pressed')).toBe('true');
    expect(priority.textContent).toContain('Prioritized');
    expect(snooze.getAttribute('aria-pressed')).toBe('true');
    expect(snooze.textContent).toContain('Snoozed');

    await user.click(priority);
    await user.click(snooze);
    expect(onEndPriority).toHaveBeenCalledWith(rhythm.id);
    expect(onEndSnooze).toHaveBeenCalledWith(rhythm.id, 'snooze-1');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
