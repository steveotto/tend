import { describe, expect, it } from 'vitest';
import {
  buildDiagnosticReport,
  DIAGNOSTIC_REPORT_MAX_BYTES
} from '../src/domain/diagnostics.ts';
import type { DiagnosticIncident } from '../src/domain/diagnostics.ts';

function incident(overrides: Partial<DiagnosticIncident> = {}): DiagnosticIncident {
  return {
    code: 'preview.strength.completion-link.invalid',
    stage: 'data-validation',
    operation: 'save',
    occurredAt: '2026-12-06T14:00:00.000Z',
    appBuild: '1.5.6',
    deviceSave: 'rejected',
    accountSave: 'not-attempted',
    cause: {
      certainty: 'confirmed',
      code: 'preview.strength.completion-link.invalid'
    },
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
      relatedRecordAliases: ['R2'],
      title: 'Private workout title',
      effectiveAt: '2026-12-07'
    }],
    affectedRecordErrorCount: 1,
    affectedRecordUniqueCount: 1,
    affectedRecordsTruncated: false,
    recoveryActions: [{
      code: 'review-saved-source',
      prerequisite: 'Inspect the exact source before choosing any recovery action.'
    }],
    ...overrides
  };
}

describe('diagnostic report privacy and bounds', () => {
  it('omits personal labels and identifiers by default while retaining aliases and relationships', () => {
    const report = buildDiagnosticReport(incident({
      affectedRecords: [{
        alias: 'R1',
        recordType: 'strength-workout',
        fieldPaths: ['data.strength.workouts[0].completionId'],
        explanationCode: 'preview.strength.completion-link.missing',
        relatedRecordAliases: ['R2'],
        title: 'Private workout title',
        effectiveAt: '2026-12-07',
      }]
    }));
    const parsed = JSON.parse(report.text) as {
      affectedRecords: Array<{ alias: string; relatedRecordAliases: string[] }>;
      saveStatus: { device: string; account: string };
    };

    expect(report.text).toContain('"alias": "R1"');
    expect(parsed.affectedRecords[0]?.relatedRecordAliases).toEqual(['R2']);
    expect(report.text).not.toContain('Private workout title');
    expect(report.text).not.toContain('2026-12-07');
    expect(report.text).not.toContain('email@example.com');
    expect(parsed.saveStatus).toEqual({ device: 'rejected', account: 'not-attempted' });
  });

  it('includes personal labels only when explicitly requested', () => {
    const report = buildDiagnosticReport(incident(), { includePersonalLabels: true });

    expect(report.text).toContain('Private workout title');
    expect(report.text).toContain('2026-12-07');
  });

  it('bounds large reports and marks omitted record details as truncated', () => {
    const records = Array.from({ length: 250 }, (_, index) => ({
      alias: `R${index + 1}`,
      recordType: 'strength-workout' as const,
      fieldPaths: [`data.strength.workouts[${index}].completionId`],
      explanationCode: 'preview.strength.completion-link.missing',
      title: `Synthetic title ${index}`,
      effectiveAt: '2026-12-06'
    }));
    const result = buildDiagnosticReport(incident({
      affectedRecords: records,
      affectedRecordErrorCount: 300,
      affectedRecordUniqueCount: 250
    }), { includePersonalLabels: true });
    const parsed = JSON.parse(result.text) as {
      affectedRecordCounts: {
        errors: number;
        uniqueRecords: number;
        truncated: boolean;
      };
    };

    expect(new TextEncoder().encode(result.text).length).toBeLessThanOrEqual(DIAGNOSTIC_REPORT_MAX_BYTES);
    expect(result.truncated).toBe(true);
    expect(parsed.affectedRecordCounts).toMatchObject({
      errors: 300,
      uniqueRecords: 250,
      truncated: true
    });
  });

  it('keeps only allowlisted status metadata and does not export raw error text', () => {
    const report = buildDiagnosticReport(incident({
      safeError: {
        category: 'server',
        httpStatus: 503,
        backendCode: 'P0001'
      }
    }));

    expect(report.text).toContain('"category": "server"');
    expect(report.text).toContain('"httpStatus": 503');
    expect(report.text).toContain('"backendCode": "P0001"');
  });
});
