import { isValidDate } from './money-goals.ts';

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
