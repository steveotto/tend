/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DiagnosticReportDisclosure } from '../src/components/DiagnosticReportDisclosure.tsx';
import type { DiagnosticIncident } from '../src/domain/diagnostics.ts';

const incident: DiagnosticIncident = {
  code: 'preview.strength.completion-link.invalid',
  stage: 'data-validation',
  operation: 'save',
  occurredAt: '2026-12-06T14:00:00.000Z',
  appBuild: '1.5.6',
  deviceSave: 'rejected',
  accountSave: 'not-attempted',
  cause: { certainty: 'confirmed', code: 'preview.strength.completion-link.invalid' },
  sourceSchemaVersion: 65,
  applicationSchemaVersion: 65,
  accountSchemaVersion: null,
  deviceRevision: null,
  accountRevision: null,
  fieldPaths: ['data.strength.workouts[*].completionId'],
  affectedRecords: [{
    alias: 'R1',
    recordType: 'strength-workout',
    fieldPaths: ['data.strength.workouts[0].completionId'],
    explanationCode: 'preview.strength.completion-link.missing',
    title: 'Private synthetic workout',
    effectiveAt: '2026-12-07'
  }],
  affectedRecordErrorCount: 1,
  affectedRecordUniqueCount: 1,
  affectedRecordsTruncated: false,
  recoveryActions: []
};

const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');

afterEach(() => {
  cleanup();
  if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard);
  else Reflect.deleteProperty(navigator, 'clipboard');
  vi.restoreAllMocks();
});

describe('diagnostic report disclosure', () => {
  it('reaches the affected-record viewer disclosure with keyboard navigation', async () => {
    const user = userEvent.setup();
    render(<DiagnosticReportDisclosure incident={incident} />);
    const toggle = screen.getByText(/View affected records/);

    await user.tab();

    expect(toggle.tagName).toBe('SUMMARY');
    expect(document.activeElement).toBe(toggle);
  });

  it('shows the private-label-free preview before copying and requires opt-in for titles and dates', () => {
    render(<DiagnosticReportDisclosure incident={incident} />);
    const preview = screen.getByRole('textbox', { name: 'Diagnostic report preview' }) as HTMLTextAreaElement;

    expect(preview.value).not.toContain('Private synthetic workout');
    expect(preview.value).not.toContain('"effectiveAt"');
    expect(screen.getByText(/titles and dates may be personal/i)).toBeTruthy();
    fireEvent.click(screen.getByText(/View affected records/));
    expect(screen.getByText(/Private synthetic workout — Known date: 2026-12-07/)).toBeTruthy();
    expect(screen.getByText(/missing completion’s date and details are unknown/i)).toBeTruthy();
    expect(screen.getByText('data.strength.workouts[0].completionId')).toBeTruthy();

    fireEvent.click(screen.getByRole('checkbox', { name: /include affected-record titles and dates/i }));
    expect(preview.value).toContain('Private synthetic workout');
    expect(preview.value).toContain('2026-12-07');
  });

  it('copies the exact visible preview when clipboard access succeeds', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText }
    });
    render(<DiagnosticReportDisclosure incident={incident} />);
    const preview = screen.getByRole('textbox', { name: 'Diagnostic report preview' }) as HTMLTextAreaElement;

    fireEvent.click(screen.getByRole('button', { name: 'Copy diagnostic report' }));

    expect(await screen.findByText('Diagnostic report copied.')).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith(preview.value);
  });

  it('provides a selected, selectable-text fallback when clipboard access fails', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn(async () => { throw new Error('synthetic clipboard failure'); }) }
    });
    render(<DiagnosticReportDisclosure incident={incident} />);
    const preview = screen.getByRole('textbox', { name: 'Diagnostic report preview' }) as HTMLTextAreaElement;

    fireEvent.click(screen.getByRole('button', { name: 'Copy diagnostic report' }));

    expect(await screen.findByRole('alert').then(node => node.textContent)).toMatch(/copy it manually/i);
    expect(preview.selectionStart).toBe(0);
    expect(preview.selectionEnd).toBe(preview.value.length);
  });
});
