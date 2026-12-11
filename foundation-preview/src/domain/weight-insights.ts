import { isValidDate } from './money-goals.ts';
import type { WeightGoalSettings, WeightMeasurement, WeightUnit } from './weight.ts';
import { weightValueInUnit } from './weight.ts';

export const weightRangePresets = [
  { id: '7d', label: '7d', days: 7 },
  { id: '30d', label: '30d', days: 30 },
  { id: '90d', label: '90d', days: 90 },
  { id: '180d', label: '180d', days: 180 },
  { id: 'all', label: 'All', days: null }
] as const;

export type WeightRangePreset = typeof weightRangePresets[number]['id'];

export type WeightDateWindow = {
  startDate: string;
  endDate: string;
};

export type WeightWindowSummary = {
  records: WeightMeasurement[];
  count: number;
  changeKg: number | null;
};

export type WeightGoalJourney =
  | {
      kind: 'no-readings';
      start: number;
      target: number;
    }
  | {
      kind: 'maintenance';
      start: number;
      target: number;
      current: number;
    }
  | {
      kind: 'progress';
      start: number;
      target: number;
      current: number;
      progressAmount: number;
      progressPercent: number;
      remaining: number;
      reached: boolean;
      nextMilestone: {
        weight: number;
        progress: number;
        remaining: number;
        isGoal: boolean;
      } | null;
    };

export function shiftWeightDate(date: string, days: number): string {
  if (!isValidDate(date) || !Number.isInteger(days)) {
    throw new RangeError('A valid local date and whole-day offset are required.');
  }
  const [year, month, day] = date.split('-').map(Number);
  const shifted = new Date(Date.UTC(year!, month! - 1, day! + days));
  return [
    shifted.getUTCFullYear().toString().padStart(4, '0'),
    (shifted.getUTCMonth() + 1).toString().padStart(2, '0'),
    shifted.getUTCDate().toString().padStart(2, '0')
  ].join('-');
}

export function weightDateToTimestamp(date: string): number {
  if (!isValidDate(date)) throw new RangeError('A valid local date is required.');
  const [year, month, day] = date.split('-').map(Number);
  return Date.UTC(year!, month! - 1, day!, 12);
}

export function weightTimestampToDate(timestamp: number): string {
  if (!Number.isFinite(timestamp)) throw new RangeError('A finite chart timestamp is required.');
  const date = new Date(timestamp);
  return [
    date.getUTCFullYear().toString().padStart(4, '0'),
    (date.getUTCMonth() + 1).toString().padStart(2, '0'),
    date.getUTCDate().toString().padStart(2, '0')
  ].join('-');
}

export function weightDateWindowForPreset(
  preset: WeightRangePreset,
  axisStartDate: string,
  today: string,
  allEndDate = today
): WeightDateWindow {
  if (!isValidDate(axisStartDate) || !isValidDate(today) || !isValidDate(allEndDate)) {
    throw new RangeError('A valid chart start date and local today date are required.');
  }
  const option = weightRangePresets.find(item => item.id === preset);
  if (!option) throw new RangeError('Unknown Weight date-range preset.');
  const requestedStart = option.days === null ? axisStartDate : shiftWeightDate(today, 1 - option.days);
  return {
    startDate: requestedStart < axisStartDate ? axisStartDate : requestedStart,
    endDate: option.days === null && allEndDate > today ? allEndDate : today
  };
}
export function weightDateWindowToPercent(
  window: WeightDateWindow,
  axisStartDate: string,
  axisEndDate: string
): { start: number; end: number } {
  const start = weightDateToTimestamp(axisStartDate);
  const end = weightDateToTimestamp(axisEndDate);
  if (end <= start) return { start: 0, end: 100 };
  const span = end - start;
  const clamp = (value: number) => Math.max(0, Math.min(100, value));
  return {
    start: clamp((weightDateToTimestamp(window.startDate) - start) / span * 100),
    end: clamp((weightDateToTimestamp(window.endDate) - start) / span * 100)
  };
}

export function weightPercentWindowToDates(
  window: { start: number; end: number },
  axisStartDate: string,
  axisEndDate: string
): WeightDateWindow {
  const start = weightDateToTimestamp(axisStartDate);
  const end = weightDateToTimestamp(axisEndDate);
  if (end <= start) return { startDate: axisStartDate, endDate: axisEndDate };
  const clamp = (value: number) => Math.max(0, Math.min(100, value));
  return {
    startDate: weightTimestampToDate(start + (end - start) * clamp(window.start) / 100),
    endDate: weightTimestampToDate(start + (end - start) * clamp(window.end) / 100)
  };
}

export function matchingWeightRangePreset(
  window: WeightDateWindow,
  axisStartDate: string,
  today: string,
  allEndDate = today
): WeightRangePreset | null {
  return weightRangePresets.find(option => {
    const presetWindow = weightDateWindowForPreset(option.id, axisStartDate, today, allEndDate);
    return presetWindow.startDate === window.startDate && presetWindow.endDate === window.endDate;
  })?.id ?? null;
}

export function selectWeightWindowSummary(
  records: readonly WeightMeasurement[],
  window: WeightDateWindow
): WeightWindowSummary {
  const visible = records
    .filter(record => record.date >= window.startDate && record.date <= window.endDate)
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  return {
    records: visible,
    count: visible.length,
    changeKg: visible.length > 1
      ? visible.at(-1)!.weightKg - visible[0]!.weightKg
      : null
  };
}

export function selectWeightSevenDayAverages(
  records: readonly WeightMeasurement[]
): Array<{ date: string; averageKg: number | null }> {
  const averages: Array<{ date: string; averageKg: number | null }> = [];
  const ordered = [...records].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  let firstIndex = 0;
  let totalKg = 0;

  ordered.forEach((record, index) => {
    totalKg += record.weightKg;
    const earliestDate = shiftWeightDate(record.date, -6);
    while (firstIndex < index && ordered[firstIndex]!.date < earliestDate) {
      totalKg -= ordered[firstIndex]!.weightKg;
      firstIndex += 1;
    }
    const count = index - firstIndex + 1;
    averages.push({
      date: record.date,
      averageKg: count >= 2 ? totalKg / count : null
    });
  });

  return averages;
}

export function selectWeightGoalJourney(
  goals: WeightGoalSettings | null,
  latest: WeightMeasurement | null,
  unit: WeightUnit
): WeightGoalJourney | null {
  if (!goals) return null;
  const start = weightValueInUnit(goals.startWeightKg, unit);
  const target = weightValueInUnit(goals.targetWeightKg, unit);
  if (!latest) return { kind: 'no-readings', start, target };

  const current = weightValueInUnit(latest.weightKg, unit);
  const direction = Math.sign(target - start);
  if (direction === 0) return { kind: 'maintenance', start, target, current };

  const totalDistance = Math.abs(target - start);
  const rawProgress = (current - start) * direction;
  const progressAmount = Math.max(0, Math.min(totalDistance, rawProgress));
  const remaining = Math.max(0, totalDistance - progressAmount);
  const reached = rawProgress >= totalDistance;
  const progressPercent = progressAmount / totalDistance * 100;
  const nextStep = (Math.floor(progressAmount / 5) + 1) * 5;
  const milestoneProgress = Math.min(nextStep, totalDistance);
  const nextMilestone = reached ? null : {
    weight: start + direction * milestoneProgress,
    progress: milestoneProgress,
    remaining: Math.max(0, milestoneProgress - progressAmount),
    isGoal: milestoneProgress === totalDistance
  };

  return {
    kind: 'progress',
    start,
    target,
    current,
    progressAmount,
    progressPercent,
    remaining,
    reached,
    nextMilestone
  };
}
