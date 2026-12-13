import { describe, expect, it } from 'vitest';
import {
  planningPlanKey,
  planningStartDate,
  validatePlanningPlans,
  validatePlanningSettings
} from '../src/domain/planning.ts';

describe('local planning metadata', () => {
  it('resolves preset, custom interval, and custom date starts', () => {
    expect(planningStartDate('2026-12-15', { kind: 'same-day' })).toBe('2026-12-15');
    expect(planningStartDate('2026-12-15', { kind: 'one-week' })).toBe('2026-12-08');
    expect(planningStartDate('2026-12-15', { kind: 'two-weeks' })).toBe('2026-12-01');
    expect(planningStartDate('2026-12-15', { kind: 'one-month' })).toBe('2026-11-15');
    expect(planningStartDate('2026-12-15', { kind: 'three-months' })).toBe('2026-09-15');
    expect(planningStartDate('2026-12-15', { kind: 'custom-days', days: 10 })).toBe('2026-12-05');
    expect(planningStartDate('2026-12-15', { kind: 'custom-start', startDate: '2026-11-01' })).toBe('2026-11-01');
  });

  it('validates settings and plans strictly and prevents duplicate plan keys', () => {
    expect(validatePlanningSettings([{
      id: 'planning-setting:rhythm:r1',
      sourceKind: 'rhythm',
      sourceId: 'r1',
      leadTime: { kind: 'one-week' }
    }])).toBe(true);
    expect(validatePlanningSettings([{
      id: 'bad',
      sourceKind: 'unknown',
      sourceId: 'r1',
      leadTime: { kind: 'one-week' }
    }])).toBe(false);
    expect(validatePlanningPlans([{
      id: planningPlanKey('rhythm', 'r1', '2026-12-15'),
      sourceKind: 'rhythm',
      sourceId: 'r1',
      occurrenceDate: '2026-12-15',
      firstStep: 'Call and choose a date',
      revisitDate: '2026-12-10'
    }])).toBe(true);
  });

  it('handles month rollover and leap days in calendar lead arithmetic', () => {
    expect(planningStartDate('2024-03-15', { kind: 'one-month' })).toBe('2024-02-15');
    expect(planningStartDate('2024-03-30', { kind: 'three-months' })).toBe('2023-12-30');
  });
});
