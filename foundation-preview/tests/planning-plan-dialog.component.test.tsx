import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlanningPlanDialog } from '../src/components/PlanningPlanDialog.tsx';
import type { PlanningPlan } from '../src/domain/planning.ts';

afterEach(cleanup);

const existingPlan: PlanningPlan = {
  id: 'planning-plan:rhythm:source:2027-01-03',
  sourceKind: 'rhythm',
  sourceId: 'source',
  occurrenceDate: '2027-01-03',
  firstStep: 'Choose a place',
  revisitDate: '2026-12-27',
  linkedSparkId: 'linked-spark'
};

describe('planning plan editor', () => {
  it('lets completed planning steps be deleted with a clear linked-Spark confirmation', async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    const onDeleteStep = vi.fn(() => null);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(
      <PlanningPlanDialog
        open
        sourceKind="rhythm"
        sourceId="source"
        sourceName="Dinner with Avery"
        occurrenceDate="2027-01-03"
        existing={existingPlan}
        mode="edit"
        completedStep
        onCancel={onCancel}
        onSave={() => null}
        onDeleteStep={onDeleteStep}
      />
    );

    const dialog = screen.getByRole('dialog', { name: 'Edit plan' });
    expect((within(dialog).getByLabelText('First step') as HTMLInputElement).disabled).toBe(true);
    await user.click(within(dialog).getByRole('button', { name: 'Delete step' }));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('linked planning Spark'));
    expect(confirm.mock.results[0]?.value).toBe(true);
    expect(onDeleteStep).toHaveBeenCalledWith(existingPlan.id);
    expect(onCancel).toHaveBeenCalledOnce();
    confirm.mockRestore();
  });

  it('shows a human-readable source summary and cancels without saving draft edits', async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    const onSave = vi.fn(() => null);
    render(
      <PlanningPlanDialog
        open
        sourceKind="rhythm"
        sourceId="source"
        sourceName="Dinner with Avery"
        occurrenceDate="2027-01-03"
        eventDateLabel="Jan 3, 2027"
        onCancel={onCancel}
        onSave={onSave}
      />
    );

    const dialog = screen.getByRole('dialog', { name: 'Make a plan' });
    expect(within(dialog).getByText('Give an upcoming moment a first step.')).toBeTruthy();
    expect(within(dialog).getByText('PLANNING FOR')).toBeTruthy();
    expect(within(dialog).getByText('Dinner with Avery')).toBeTruthy();
    expect(within(dialog).getByText('Jan 3, 2027')).toBeTruthy();
    expect(within(dialog).getByText(/Planning starts/).textContent).not.toContain('2027-01-03');

    await user.click(within(dialog).getByRole('button', { name: /Start planning/ }));
    expect(within(dialog).getByRole('radio', { name: 'On the day' })).toBeTruthy();
    await user.click(within(dialog).getByRole('radio', { name: '2 weeks before' }));
    expect((within(dialog).getByRole('radio', { name: '2 weeks before' }) as HTMLInputElement).checked).toBe(true);

    await user.type(within(dialog).getByLabelText('First step'), 'Book a table');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledOnce();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('reopens existing values, saves the selected occurrence-specific start, and leaves errors visible', async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    const onSave = vi.fn(() => null);
    render(
      <PlanningPlanDialog
        open
        sourceKind="rhythm"
        sourceId="source"
        sourceName="Dinner with Avery"
        occurrenceDate="2027-01-03"
        eventDateLabel="Dec 30, 2026–Jan 3, 2027"
        existing={existingPlan}
        existingLeadTime={{ kind: 'one-month' }}
        mode="edit"
        onCancel={onCancel}
        onSave={onSave}
      />
    );

    const dialog = screen.getByRole('dialog', { name: 'Edit plan' });
    expect((within(dialog).getByLabelText('First step') as HTMLInputElement).value).toBe('Choose a place');
    expect((within(dialog).getByLabelText('Work on this step') as HTMLInputElement).value).toBe('2026-12-27');
    await user.click(within(dialog).getByRole('button', { name: /Start planning/ }));
    expect((within(dialog).getByRole('radio', { name: '1 month before' }) as HTMLInputElement).checked).toBe(true);
    await user.click(within(dialog).getByRole('radio', { name: 'Custom' }));
    await user.click(within(dialog).getByRole('radio', { name: 'Occurrence-specific planning-start date' }));
    const customDate = within(dialog).getByLabelText('Planning-start date') as HTMLInputElement;
    await user.clear(customDate);
    await user.type(customDate, '2026-11-18');

    await user.click(within(dialog).getByRole('button', { name: 'Save plan' }));
    expect(onSave).toHaveBeenCalledOnce();
    expect(onSave).toHaveBeenCalledWith(
      { ...existingPlan, firstStep: 'Choose a place' },
      { kind: 'custom-start', startDate: '2026-11-18' },
      'edit'
    );
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it('keeps the editor open and reports a failed save', async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    render(
      <PlanningPlanDialog
        open
        sourceKind="rhythm"
        sourceId="source"
        sourceName="Dinner with Avery"
        occurrenceDate="2027-01-03"
        onCancel={onCancel}
        onSave={() => 'The local save could not be verified.'}
      />
    );

    const dialog = screen.getByRole('dialog', { name: 'Make a plan' });
    await user.type(within(dialog).getByLabelText('First step'), 'Confirm the reservation');
    await user.click(within(dialog).getByRole('button', { name: 'Save plan' }));
    expect(within(dialog).getByRole('alert').textContent).toBe('The local save could not be verified.');
    expect(onCancel).not.toHaveBeenCalled();
  });
});
