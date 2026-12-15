import { isValidDate } from './money-goals.ts';
import { deletePersonSpark, createPersonSpark } from './person-sparks.ts';
import type { FriendshipData } from './friendships.ts';
import type { PersonId } from './preview-data.ts';
import type { PersonSpark } from './person-sparks.ts';
import type { SurveyAheadItem } from './survey-ahead.ts';

export type PlanningSourceKind = 'rhythm' | 'birthday' | 'anniversary' | 'calendar' | 'spark';

export type PlanningLeadTime =
  | { kind: 'same-day' }
  | { kind: 'one-week' }
  | { kind: 'two-weeks' }
  | { kind: 'one-month' }
  | { kind: 'three-months' }
  | { kind: 'custom-days'; days: number }
  | { kind: 'custom-start'; startDate: string };

export type PlanningSetting = {
  id: string;
  sourceKind: PlanningSourceKind;
  sourceId: string;
  leadTime: PlanningLeadTime;
};

export type PlanningPlan = {
  id: string;
  sourceKind: PlanningSourceKind;
  sourceId: string;
  occurrenceDate: string;
  firstStep: string;
  revisitDate: string;
  linkedSparkId?: string;
};

export function planningSourceForAheadItem(
  item: SurveyAheadItem
): { sourceKind: PlanningSourceKind; sourceId: string } | null {
  if (item.kind === 'rhythm' && item.rhythm) {
    return { sourceKind: 'rhythm', sourceId: item.rhythm.id };
  }
  if (item.kind === 'information') return { sourceKind: 'calendar', sourceId: item.id };
  if (item.kind === 'occasion') {
    return {
      sourceKind: item.occasionKind
        ?? (item.periodLabel === 'Anniversary' ? 'anniversary' : 'birthday'),
      sourceId: item.id
    };
  }
  return null;
}

export function planningPlanForOccurrence(
  item: SurveyAheadItem,
  plans: readonly PlanningPlan[]
): PlanningPlan | undefined {
  const source = planningSourceForAheadItem(item);
  return source
    ? plans.find(plan =>
        plan.sourceKind === source.sourceKind
        && plan.sourceId === source.sourceId
        && plan.occurrenceDate === item.date)
    : undefined;
}

export function formatPlanningDate(value: string): string {
  if (!isValidDate(value)) return 'Date unavailable';
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC'
  }).format(new Date(`${value}T12:00:00Z`));
}

export function formatPlanningDateRange(startDate: string, endDate?: string): string {
  if (!isValidDate(startDate)) return 'Date unavailable';
  if (!endDate || !isValidDate(endDate) || endDate <= startDate) {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC'
    }).format(new Date(`${startDate}T12:00:00Z`));
  }

  const start = new Date(`${startDate}T12:00:00Z`);
  const end = new Date(`${endDate}T12:00:00Z`);
  const startParts = dateDisplayParts(startDate);
  const endParts = dateDisplayParts(endDate);
  if (startParts.year !== endParts.year) {
    return `${formatPlanningDateRange(startDate)}–${formatPlanningDateRange(endDate)}`;
  }
  if (startParts.month === endParts.month) {
    return `${new Intl.DateTimeFormat(undefined, {
      month: 'short',
      timeZone: 'UTC'
    }).format(start)} ${startParts.day}–${endParts.day}, ${endParts.year}`;
  }
  return `${new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC'
  }).format(start)}–${new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC'
  }).format(end)}`;
}

function dateDisplayParts(value: string): { year: number; month: number; day: number } {
  const [year, month, day] = value.split('-').map(Number);
  return { year: year!, month: month!, day: day! };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSourceKind(value: unknown): value is PlanningSourceKind {
  return value === 'rhythm' || value === 'birthday' || value === 'anniversary'
    || value === 'calendar' || value === 'spark';
}

export function validatePlanningLeadTime(value: unknown): value is PlanningLeadTime {
  if (!isRecord(value)) return false;
  if (value.kind === 'same-day' || value.kind === 'one-week' || value.kind === 'two-weeks'
    || value.kind === 'one-month' || value.kind === 'three-months') {
    return Object.keys(value).length === 1;
  }
  if (value.kind === 'custom-days') {
    return Object.keys(value).length === 2
      && typeof value.days === 'number'
      && Number.isInteger(value.days)
      && value.days >= 0
      && value.days <= 365;
  }
  if (value.kind === 'custom-start') {
    return Object.keys(value).length === 2
      && typeof value.startDate === 'string'
      && isValidDate(value.startDate);
  }
  return false;
}

export function validatePlanningSettings(value: unknown): value is PlanningSetting[] {
  if (!Array.isArray(value)) return false;
  const ids = new Set<string>();
  const sources = new Set<string>();
  for (const item of value) {
    if (!isRecord(item)
      || Object.keys(item).length !== 4
      || typeof item.id !== 'string'
      || item.id.length === 0
      || ids.has(item.id)
      || !isSourceKind(item.sourceKind)
      || typeof item.sourceId !== 'string'
      || item.sourceId.length === 0
      || !validatePlanningLeadTime(item.leadTime)) return false;
    const sourceKey = `${item.sourceKind}:${item.sourceId}`;
    if (sources.has(sourceKey)) return false;
    ids.add(item.id);
    sources.add(sourceKey);
  }
  return true;
}

export function validatePlanningPlans(value: unknown): value is PlanningPlan[] {
  if (!Array.isArray(value)) return false;
  const ids = new Set<string>();
  const occurrences = new Set<string>();
  for (const item of value) {
    if (!isRecord(item)
      || typeof item.id !== 'string'
      || item.id.length === 0
      || ids.has(item.id)
      || !isSourceKind(item.sourceKind)
      || typeof item.sourceId !== 'string'
      || item.sourceId.length === 0
      || typeof item.occurrenceDate !== 'string'
      || !isValidDate(item.occurrenceDate)
      || typeof item.firstStep !== 'string'
      || item.firstStep.trim().length === 0
      || item.firstStep.length > 500
      || typeof item.revisitDate !== 'string'
      || !isValidDate(item.revisitDate)
      || (item.linkedSparkId !== undefined
        && (typeof item.linkedSparkId !== 'string' || item.linkedSparkId.length === 0))) return false;
    const occurrenceKey = `${item.sourceKind}:${item.sourceId}:${item.occurrenceDate}`;
    if (occurrences.has(occurrenceKey)) return false;
    ids.add(item.id);
    occurrences.add(occurrenceKey);
  }
  return true;
}

export function planningSettingId(sourceKind: PlanningSourceKind, sourceId: string): string {
  return `planning-setting:${sourceKind}:${sourceId}`;
}

export function planningPlanKey(
  sourceKind: PlanningSourceKind,
  sourceId: string,
  occurrenceDate: string
): string {
  return `planning-plan:${sourceKind}:${sourceId}:${occurrenceDate}`;
}

export function planningSparkId(planId: string, previousSparkId?: string): string {
  const value = `${planId}\u0000${previousSparkId ?? 'first'}`;
  let first = 0x811c9dc5;
  let second = 0x9e3779b9;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193);
    second = Math.imul(second ^ (code + index), 0x85ebca6b);
  }
  return `planning-spark-${(first >>> 0).toString(36)}-${(second >>> 0).toString(36)}`;
}

export type PlanningPlanSaveMode = 'new' | 'edit' | 'next-step';
export type PlanningPlanCommandResult =
  | {
      ok: true;
      plans: PlanningPlan[];
      settings: PlanningSetting[];
      sparks: PersonSpark[];
    }
  | { ok: false; error: string };

export function savePlanningPlanCommand(input: {
  plan: PlanningPlan;
  leadTime: PlanningLeadTime;
  mode: PlanningPlanSaveMode;
  plans: readonly PlanningPlan[];
  settings: readonly PlanningSetting[];
  sparks: readonly PersonSpark[];
  ownerId?: PersonId | undefined;
}): PlanningPlanCommandResult {
  const { plan, leadTime, mode } = input;
  if (!validatePlanningLeadTime(leadTime) || !validatePlanningPlans([plan])) {
    return { ok: false, error: 'The plan contains an invalid date, step, or planning period.' };
  }
  const existingIndex = input.plans.findIndex(item =>
    item.sourceKind === plan.sourceKind
    && item.sourceId === plan.sourceId
    && item.occurrenceDate === plan.occurrenceDate);
  const existing = existingIndex >= 0 ? input.plans[existingIndex] : undefined;
  if (mode === 'new' && existing) {
    return { ok: false, error: 'A plan for this occurrence already exists. Reopen it to review the saved step.' };
  }
  if (mode !== 'new' && (!existing || existing.id !== plan.id)) {
    return { ok: false, error: 'This plan changed before it could be saved. Reopen it and try again.' };
  }

  let savedPlan = plan;
  let sparks = [...input.sparks];
  if (mode === 'new' || mode === 'next-step') {
    if (mode === 'next-step') {
      const previousSpark = existing?.linkedSparkId
        ? sparks.find(spark => spark.id === existing.linkedSparkId)
        : undefined;
      if (!existing?.linkedSparkId || !previousSpark) {
        return { ok: false, error: 'The previous planning Spark is unavailable. No new step was created.' };
      }
      if (!previousSpark.completed) {
        return { ok: false, error: 'Complete the current preparation step before adding another.' };
      }
    }
    if (!input.ownerId) return { ok: false, error: 'Add a person before creating a planning Spark.' };
    const sparkId = planningSparkId(
      plan.id,
      mode === 'next-step' ? existing?.linkedSparkId : undefined
    );
    const created = createPersonSpark(
      sparks,
      input.ownerId,
      {
        title: plan.firstStep,
        dueDate: plan.revisitDate,
        sharedWith: [],
        alsoLogConnection: false
      },
      sparkId
    );
    if (!created.ok) return { ok: false, error: created.error };
    sparks = created.value;
    savedPlan = { ...plan, linkedSparkId: sparkId };
  } else if (existing?.linkedSparkId) {
    if (plan.linkedSparkId !== existing.linkedSparkId) {
      return {
        ok: false,
        error: 'The linked Spark changed before this plan could be saved. Reopen the plan and try again.'
      };
    }
    const linkedSpark = sparks.find(spark => spark.id === existing.linkedSparkId);
    if (!linkedSpark) return { ok: false, error: 'The linked Spark is unavailable. No plan changes were saved.' };
    if (linkedSpark.completed
      && (linkedSpark.title !== plan.firstStep || linkedSpark.dueDate !== plan.revisitDate)) {
      return { ok: false, error: 'Completed planning-step history cannot be changed. Add a next step instead.' };
    }
    if (!linkedSpark.completed) {
      sparks = sparks.map(spark => spark.id === linkedSpark.id
        ? { ...spark, title: plan.firstStep, dueDate: plan.revisitDate }
        : spark);
    }
    savedPlan = { ...plan, linkedSparkId: existing.linkedSparkId };
  } else {
    const { linkedSparkId: _linkedSparkId, ...withoutLink } = plan;
    savedPlan = withoutLink;
  }

  const plans = [...input.plans];
  if (existingIndex >= 0) plans[existingIndex] = savedPlan;
  else plans.push(savedPlan);
  const settingId = planningSettingId(plan.sourceKind, plan.sourceId);
  const settings = [...input.settings];
  const settingIndex = settings.findIndex(item => item.id === settingId);
  const setting: PlanningSetting = { id: settingId, sourceKind: plan.sourceKind, sourceId: plan.sourceId, leadTime };
  if (settingIndex >= 0) settings[settingIndex] = setting;
  else settings.push(setting);

  return { ok: true, plans, settings, sparks };
}

export function addPlanningSparkCommand(input: {
  planId: string;
  plans: readonly PlanningPlan[];
  sparks: readonly PersonSpark[];
  ownerId?: PersonId | undefined;
}): { ok: true; plans: PlanningPlan[]; sparks: PersonSpark[] } | { ok: false; error: string } {
  const plan = input.plans.find(item => item.id === input.planId);
  if (!plan) return { ok: false, error: 'This plan is no longer available.' };
  if (plan.linkedSparkId
    && input.sparks.some(spark => spark.id === plan.linkedSparkId)) {
    return { ok: false, error: 'This plan already has a linked Spark. No duplicate was created.' };
  }
  if (!input.ownerId) return { ok: false, error: 'Add a person before creating a planning Spark.' };
  const sparkId = planningSparkId(plan.id, plan.linkedSparkId);
  const created = createPersonSpark(
    input.sparks,
    input.ownerId,
    {
      title: plan.firstStep,
      dueDate: plan.revisitDate,
      sharedWith: [],
      alsoLogConnection: false
    },
    sparkId
  );
  if (!created.ok) return { ok: false, error: created.error };
  return {
    ok: true,
    sparks: created.value,
    plans: input.plans.map(item => item.id === plan.id ? { ...item, linkedSparkId: sparkId } : item)
  };
}

export function deletePlanningPlanCommand(input: {
  planId: string;
  plans: readonly PlanningPlan[];
  sparks: readonly PersonSpark[];
  friendships: FriendshipData;
  viewerId?: PersonId;
}): {
  ok: true;
  plans: PlanningPlan[];
  sparks: PersonSpark[];
  friendships: FriendshipData;
} | { ok: false; error: string } {
  const plan = input.plans.find(item => item.id === input.planId);
  if (!plan) return { ok: false, error: 'This planning step is no longer available.' };

  let sparks = [...input.sparks];
  let friendships = input.friendships;
  if (plan.linkedSparkId) {
    const linkedSpark = sparks.find(spark => spark.id === plan.linkedSparkId);
    if (linkedSpark && linkedSpark.ownerId !== input.viewerId) {
      return { ok: false, error: 'The linked planning Spark is not owned by this profile. No data was changed.' };
    }
    if (linkedSpark) {
      if (!input.viewerId) {
        return { ok: false, error: 'A profile is required to remove the linked planning Spark.' };
      }
      const deleted = deletePersonSpark(
        sparks,
        friendships,
        linkedSpark.id,
        input.viewerId
      );
      if (!deleted.ok) return { ok: false, error: deleted.error };
      sparks = deleted.value.sparks;
      friendships = deleted.value.friendships;
    }
  }

  return {
    ok: true,
    plans: input.plans.filter(item => item.id !== plan.id),
    sparks,
    friendships
  };
}

export function addPlanningCalendarMonths(value: string, amount: number): string {
  if (!isValidDate(value) || !Number.isInteger(amount)) {
    throw new RangeError('A valid date and whole-month offset are required.');
  }
  const [year, month, day] = value.split('-').map(Number);
  const monthIndex = year! * 12 + month! - 1 + amount;
  const targetYear = Math.floor(monthIndex / 12);
  const targetMonth = (monthIndex % 12 + 12) % 12 + 1;
  const daysInMonth = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  return `${String(targetYear).padStart(4, '0')}-${String(targetMonth).padStart(2, '0')}-${String(Math.min(day!, daysInMonth)).padStart(2, '0')}`;
}

export function planningStartDate(occurrenceDate: string, leadTime: PlanningLeadTime): string {
  if (leadTime.kind === 'same-day') return occurrenceDate;
  if (leadTime.kind === 'one-week') {
    const date = new Date(`${occurrenceDate}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() - 7);
    return date.toISOString().slice(0, 10);
  }
  if (leadTime.kind === 'two-weeks') {
    const date = new Date(`${occurrenceDate}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() - 14);
    return date.toISOString().slice(0, 10);
  }
  if (leadTime.kind === 'one-month') return addPlanningCalendarMonths(occurrenceDate, -1);
  if (leadTime.kind === 'three-months') return addPlanningCalendarMonths(occurrenceDate, -3);
  if (leadTime.kind === 'custom-days') {
    const date = new Date(`${occurrenceDate}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() - leadTime.days);
    return date.toISOString().slice(0, 10);
  }
  return leadTime.startDate;
}
