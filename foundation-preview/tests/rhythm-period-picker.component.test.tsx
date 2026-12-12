import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RhythmPeriodPicker } from '../src/components/RhythmPeriodPicker.tsx';
import type { ResolvedRhythmPeriod } from '../src/domain/rhythm-period.ts';

const currentDate = '2026-12-12';

afterEach(cleanup);

describe('shared Priority/Snooze period picker', () => {
  it.each(['priority', 'snooze'] as const)('shows selectable presets for %s', async status => {
    const user = userEvent.setup();
    const onSave = vi.fn(() => null);
    render(
      <RhythmPeriodPicker
        status={status}
        currentDate={currentDate}
        onCancel={vi.fn()}
        onSave={onSave}
      />
    );

    const radios = [
      'Today',
      'This week',
      'This month',
      'Until I turn it off',
      'Custom dates…'
    ];
    for (const label of radios) {
      expect(screen.getByRole('radio', { name: label })).toBeTruthy();
    }

    const group = screen.getByRole('group', { name: 'Period' });
    expect(group.className).toContain(`rhythm-period-picker__options--${status}`);
    expect((screen.getByRole('radio', { name: 'Today' }) as HTMLInputElement).checked).toBe(true);

    await user.click(screen.getByRole('radio', { name: 'This week' }));
    expect((screen.getByRole('radio', { name: 'This week' }) as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByLabelText('Starts')).toBeNull();

    await user.click(screen.getByRole('radio', { name: 'This month' }));
    expect((screen.getByRole('radio', { name: 'This month' }) as HTMLInputElement).checked).toBe(true);

    await user.click(screen.getByRole('radio', { name: 'Until I turn it off' }));
    expect((screen.getByRole('radio', { name: 'Until I turn it off' }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText(status === 'priority'
      ? 'Prioritized until you turn it off.'
      : 'Snoozed until you turn it off.')).toBeTruthy();

    await user.click(screen.getByRole('radio', { name: 'Custom dates…' }));
    expect(screen.getByLabelText('Starts')).toBeTruthy();
    expect(screen.getByLabelText('Ends (inclusive)')).toBeTruthy();
    expect(screen.getByRole('button', { name: status === 'priority' ? 'Set priority' : 'Snooze' })).toBeTruthy();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('keeps existing custom dates on open and cancels without saving', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(() => null);
    const onCancel = vi.fn();
    const initialPeriod: ResolvedRhythmPeriod = {
      startDate: '2026-12-15',
      endDateExclusive: '2026-12-21'
    };

    render(
      <RhythmPeriodPicker
        status="snooze"
        currentDate={currentDate}
        initialPeriod={initialPeriod}
        onCancel={onCancel}
        onSave={onSave}
        onEnd={vi.fn()}
      />
    );

    expect((screen.getByRole('radio', { name: 'Custom dates…' }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText('Starts') as HTMLInputElement).value).toBe('2026-12-15');
    expect((screen.getByLabelText('Ends (inclusive)') as HTMLInputElement).value).toBe('2026-12-20');
    expect(screen.getByText(/Snoozes Tuesday, Dec 15/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'End snooze' })).toBeTruthy();

    await user.click(screen.getByRole('radio', { name: 'This week' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(onCancel).toHaveBeenCalledOnce();
    expect(onSave).not.toHaveBeenCalled();
    expect(initialPeriod).toEqual({
      startDate: '2026-12-15',
      endDateExclusive: '2026-12-21'
    });
  });

  it('shows custom date fields directly below the selected choice and resolves the summary', async () => {
    const user = userEvent.setup();
    render(
      <RhythmPeriodPicker
        status="priority"
        currentDate={currentDate}
        onCancel={vi.fn()}
        onSave={vi.fn(() => null)}
      />
    );

    const customRow = screen.getByText('Custom dates…').closest(
      '.rhythm-period-picker__choice-wrap'
    ) as HTMLElement | null;
    if (!customRow) throw new Error('Custom option row was not rendered.');
    await user.click(within(customRow).getByRole('radio'));
    const customFields = within(customRow).getByLabelText('Starts').closest('.rhythm-period-picker__custom-fields');
    expect(customFields).toBeTruthy();
    expect(customFields?.parentElement).toBe(customRow);

    fireEvent.change(screen.getByLabelText('Starts'), { target: { value: '2026-12-20' } });
    fireEvent.change(screen.getByLabelText('Ends (inclusive)'), { target: { value: '2026-12-21' } });
    expect(screen.getByText('Starts Sunday, Dec 20; through Monday, Dec 21.')).toBeTruthy();
  });
});
