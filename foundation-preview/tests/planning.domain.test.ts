import { describe, expect, it } from 'vitest';
import {
  addPlanningCalendarMonths,
  addPlanningSparkCommand,
  deletePlanningPlanCommand,
  formatPlanningDateRange,
  planningPlanKey,
  planningStartDate,
  savePlanningPlanCommand,
  validatePlanningPlans,
  validatePlanningSettings
} from '../src/domain/planning.ts';
import type { PlanningPlan } from '../src/domain/planning.ts';
import { completePersonSpark } from '../src/domain/person-sparks.ts';
import { createFriendshipData } from '../src/domain/friendships.ts';
import { selectHomePersonSparks } from '../src/domain/home-sparks.ts';
import { createPreviewEnvelope, createSamplePreviewData, parsePreviewBackup } from '../src/domain/preview-state.ts';

const ownerId = 'sample-person-avery';
const sourceId = 'rhythm-plan-source';
const occurrenceDate = '2027-01-03';
const planId = planningPlanKey('rhythm', sourceId, occurrenceDate);

function plan(overrides: Partial<PlanningPlan> = {}): PlanningPlan {
  return {
    id: planId,
    sourceKind: 'rhythm',
    sourceId,
    occurrenceDate,
    firstStep: 'Choose a place',
    revisitDate: '2026-12-27',
    ...overrides
  };
}

function save(
  currentPlan: PlanningPlan,
  mode: 'new' | 'edit' | 'next-step',
  plans: readonly PlanningPlan[] = [],
  sparks: Parameters<typeof savePlanningPlanCommand>[0]['sparks'] = []
) {
  return savePlanningPlanCommand({
    plan: currentPlan,
    leadTime: { kind: 'one-week' },
    mode,
    plans,
    settings: [],
    sparks,
    ownerId
  });
}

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

  it('creates one linked Spark and updates it with an edited step without duplicating it', () => {
    const created = save(plan(), 'new');
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.plans).toHaveLength(1);
    expect(created.sparks).toHaveLength(1);
    const linkedId = created.plans[0]?.linkedSparkId;
    expect(linkedId).toBeTruthy();
    if (!linkedId) throw new Error('Expected the new plan to link a Spark.');
    expect(created.sparks[0]).toMatchObject({
      id: linkedId,
      title: 'Choose a place',
      dueDate: '2026-12-27',
      alsoLogConnection: false
    });

    const editedPlan = plan({
      firstStep: 'Book the table',
      revisitDate: '2026-12-28',
      linkedSparkId: linkedId
    });
    const edited = save(editedPlan, 'edit', created.plans, created.sparks);
    expect(edited.ok).toBe(true);
    if (!edited.ok) return;
    expect(edited.plans).toHaveLength(1);
    expect(edited.sparks).toHaveLength(1);
    expect(edited.sparks[0]).toMatchObject({
      id: linkedId,
      title: 'Book the table',
      dueDate: '2026-12-28'
    });

    const repeated = save(plan(), 'new', edited.plans, edited.sparks);
    expect(repeated).toMatchObject({ ok: false });
    if (!repeated.ok) expect(repeated.error).toContain('already exists');
  });

  it('surfaces the Hannah-style dated planning step when due and keeps completion separate from its source event', () => {
    const outing = plan({
      id: planningPlanKey('rhythm', 'hannah-special-outing', '2026-12-19'),
      sourceId: 'hannah-special-outing',
      occurrenceDate: '2026-12-19',
      firstStep: 'Test',
      revisitDate: '2026-12-13'
    });
    const saved = save(outing, 'new');
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(saved.plans[0]).toMatchObject({
      occurrenceDate: '2026-12-19',
      revisitDate: '2026-12-13'
    });
    const spark = saved.sparks[0]!;
    const linkedSparkId = saved.plans[0]?.linkedSparkId;
    if (!linkedSparkId) throw new Error('Expected the new plan to link a Spark.');
    expect(spark).toMatchObject({
      id: linkedSparkId,
      title: 'Test',
      dueDate: '2026-12-13',
      completed: false,
      archived: false,
      alsoLogConnection: false
    });
    expect(selectHomePersonSparks(saved.sparks, '2026-12-12')).toEqual([]);
    expect(selectHomePersonSparks(saved.sparks, '2026-12-13').map(item => item.id)).toEqual([spark.id]);
    expect(selectHomePersonSparks(saved.sparks, '2026-12-14').map(item => item.id)).toEqual([spark.id]);

    const edited = save(plan({
      ...outing,
      firstStep: 'Test edited',
      linkedSparkId
    }), 'edit', saved.plans, saved.sparks);
    expect(edited.ok).toBe(true);
    if (!edited.ok) return;
    expect(edited.plans).toHaveLength(1);
    expect(edited.sparks).toHaveLength(1);
    expect(edited.sparks[0]).toMatchObject({
      id: linkedSparkId,
      title: 'Test edited',
      dueDate: '2026-12-13'
    });

    const completed = completePersonSpark(
      edited.sparks,
      createFriendshipData(),
      spark.id,
      {
        id: 'hannah-planning-step-completion',
        type: 'time-together',
        date: '2026-12-13',
        participantIds: [ownerId]
      }
    );
    expect(completed.ok).toBe(true);
    if (!completed.ok) return;
    expect(selectHomePersonSparks(completed.value.sparks, '2026-12-13')).toEqual([]);
    expect(edited.plans[0]?.occurrenceDate).toBe('2026-12-19');
    expect(completed.value.friendships.connections).toHaveLength(0);

    const next = save(plan({
      ...outing,
      firstStep: 'Confirm the outing',
      revisitDate: '2026-12-14',
      linkedSparkId
    }), 'next-step', edited.plans, completed.value.sparks);
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    expect(next.sparks).toHaveLength(2);
    expect(next.sparks.find(item => item.id === spark.id)?.completed).toBe(true);
    expect(selectHomePersonSparks(next.sparks, '2026-12-14').map(item => item.title))
      .toEqual(['Confirm the outing']);
  });

  it('requires an explicit action to add a Spark for a legacy unlinked plan', () => {
    const existing = plan();
    const saved = save(existing, 'edit', [existing]);
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(saved.plans[0]).not.toHaveProperty('linkedSparkId');
    expect(saved.sparks).toHaveLength(0);

    const added = addPlanningSparkCommand({
      planId,
      plans: saved.plans,
      sparks: saved.sparks,
      ownerId
    });
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    expect(added.plans[0]?.linkedSparkId).toBeTruthy();
    expect(added.sparks).toHaveLength(1);
    const repeated = addPlanningSparkCommand({
      planId,
      plans: added.plans,
      sparks: added.sparks,
      ownerId
    });
    expect(repeated).toMatchObject({ ok: false });
    if (!repeated.ok) expect(repeated.error).toContain('already has a linked Spark');
  });

  it('does not edit completed steps and preserves their history when adding a next step', () => {
    const created = save(plan(), 'new');
    if (!created.ok) throw new Error('Expected plan creation to succeed.');
    const sparkId = created.plans[0]!.linkedSparkId!;
    const completed = completePersonSpark(
      created.sparks,
      createFriendshipData(),
      sparkId,
      {
        id: 'planning-step-completion',
        type: 'time-together',
        date: '2026-12-27',
        participantIds: [ownerId]
      }
    );
    expect(completed.ok).toBe(true);
    if (!completed.ok) return;

    const changedCompleted = save(plan({
      firstStep: 'Replace the completed step',
      linkedSparkId: sparkId
    }), 'edit', created.plans, completed.value.sparks);
    expect(changedCompleted).toMatchObject({ ok: false });
    if (!changedCompleted.ok) expect(changedCompleted.error).toContain('Completed planning-step history');

    const next = save(plan({
      firstStep: 'Confirm the reservation',
      revisitDate: '2026-12-30',
      linkedSparkId: sparkId
    }), 'next-step', created.plans, completed.value.sparks);
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    expect(next.plans[0]?.linkedSparkId).not.toBe(sparkId);
    expect(next.sparks).toHaveLength(2);
    expect(next.sparks.find(spark => spark.id === sparkId)).toMatchObject({
      completed: true,
      title: 'Choose a place',
      dueDate: '2026-12-27'
    });
    expect(next.sparks.find(spark => spark.id === next.plans[0]?.linkedSparkId)).toMatchObject({
      completed: false,
      title: 'Confirm the reservation',
      dueDate: '2026-12-30',
      alsoLogConnection: false
    });
    expect(completed.value.friendships.connections).toHaveLength(0);
  });

  it('reports missing linked Sparks and never silently recreates them while editing', () => {
    const existing = plan({ linkedSparkId: 'missing-planning-spark' });
    const result = save(existing, 'edit', [existing]);
    expect(result).toMatchObject({ ok: false });
    if (!result.ok) expect(result.error).toContain('unavailable');
  });

  it('deletes a planning step and linked completion history atomically while preserving other plans and preferences', () => {
    const first = save(plan(), 'new');
    if (!first.ok) throw new Error('Expected plan creation to succeed.');
    const otherPlan = plan({
      id: planningPlanKey('rhythm', 'another-rhythm', occurrenceDate),
      sourceId: 'another-rhythm',
      firstStep: 'Choose a different place'
    });
    const second = savePlanningPlanCommand({
      plan: otherPlan,
      leadTime: { kind: 'two-weeks' },
      mode: 'new',
      plans: first.plans,
      settings: first.settings,
      sparks: first.sparks,
      ownerId
    });
    if (!second.ok) throw new Error('Expected the unrelated plan to be created.');
    const deletedSparkId = first.plans[0]!.linkedSparkId!;
    const completed = completePersonSpark(
      second.sparks,
      createFriendshipData(),
      deletedSparkId,
      {
        id: 'planning-step-delete-completion',
        type: 'time-together',
        date: occurrenceDate,
        participantIds: [ownerId]
      }
    );
    if (!completed.ok) throw new Error('Expected planning step completion to succeed.');

    const deleted = deletePlanningPlanCommand({
      planId,
      plans: second.plans,
      sparks: completed.value.sparks,
      friendships: completed.value.friendships,
      viewerId: ownerId
    });
    expect(deleted.ok).toBe(true);
    if (!deleted.ok) return;
    expect(deleted.plans).toEqual([second.plans.find(item => item.id === otherPlan.id)]);
    expect(deleted.sparks.some(spark => spark.id === deletedSparkId)).toBe(false);
    expect(deleted.sparks.map(spark => spark.title)).toEqual(['Choose a different place']);
    expect(deleted.friendships.connections).toEqual(completed.value.friendships.connections);

    const data = createSamplePreviewData();
    data.planningPlans = deleted.plans;
    data.planningSettings = second.settings;
    data.personSparks = deleted.sparks;
    data.friendships = deleted.friendships;
    const parsed = parsePreviewBackup(JSON.stringify(createPreviewEnvelope(data)), occurrenceDate);
    expect(parsed.valid).toBe(true);
    if (!parsed.valid) return;
    expect(parsed.envelope.data.planningPlans.some(item => item.id === planId)).toBe(false);
    expect(parsed.envelope.data.personSparks.some(spark => spark.id === deletedSparkId)).toBe(false);
    expect(parsed.envelope.data.planningSettings).toContainEqual({
      id: 'planning-setting:rhythm:rhythm-plan-source',
      sourceKind: 'rhythm',
      sourceId,
      leadTime: { kind: 'one-week' }
    });
    const staleAdd = addPlanningSparkCommand({
      planId,
      plans: parsed.envelope.data.planningPlans,
      sparks: parsed.envelope.data.personSparks,
      ownerId
    });
    expect(staleAdd).toMatchObject({ ok: false });
    if (!staleAdd.ok) expect(staleAdd.error).toContain('no longer available');
  });

  it('removes a plan with a missing linked Spark without recreating that Spark', () => {
    const orphaned = plan({ linkedSparkId: 'missing-planning-spark' });
    const deleted = deletePlanningPlanCommand({
      planId,
      plans: [orphaned],
      sparks: [],
      friendships: createFriendshipData(),
      viewerId: ownerId
    });
    expect(deleted).toMatchObject({ ok: true, plans: [], sparks: [] });
  });

  it('preserves a linked plan and Spark through the current backup envelope', () => {
    const created = save(plan(), 'new');
    if (!created.ok) throw new Error('Expected plan creation to succeed.');
    const data = createSamplePreviewData();
    data.planningPlans = created.plans;
    data.planningSettings = created.settings;
    data.personSparks = created.sparks;

    const parsed = parsePreviewBackup(JSON.stringify(createPreviewEnvelope(data)), occurrenceDate);
    expect(parsed.valid).toBe(true);
    if (!parsed.valid) return;
    expect(parsed.envelope.data.planningPlans).toEqual(created.plans);
    expect(parsed.envelope.data.planningSettings).toEqual(created.settings);
    expect(parsed.envelope.data.personSparks).toEqual(created.sparks);
  });

  it('formats calendar ranges across month and year boundaries without exposing ISO text', () => {
    expect(addPlanningCalendarMonths('2026-03-31', -1)).toBe('2026-02-28');
    expect(addPlanningCalendarMonths('2027-01-31', -3)).toBe('2026-10-31');
    expect(planningStartDate('2027-01-03', { kind: 'one-week' })).toBe('2026-12-27');
    expect(planningStartDate('2027-01-03', { kind: 'custom-start', startDate: '2026-11-18' }))
      .toBe('2026-11-18');
    const range = formatPlanningDateRange('2026-12-30', '2027-01-02');
    expect(range).toContain('2026');
    expect(range).toContain('2027');
    expect(range).not.toContain('2026-12-30');
  });
});
