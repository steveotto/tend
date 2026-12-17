import type { MouseEvent } from 'react';

export function PlanningTaskListIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M8.5 6h12M8.5 12h12M8.5 18h12M3.5 6h.01M3.5 12h.01M3.5 18h.01"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function PlanningPlanAction({
  title,
  existing,
  actionLabel = 'Plan',
  compact = false,
  onClick
}: {
  title: string;
  existing: boolean;
  actionLabel?: string;
  compact?: boolean;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  const label = existing ? 'Edit plan' : actionLabel;
  const accessibleLabel = existing
    ? `Edit plan for ${title}`
    : actionLabel === 'Plan'
      ? `Plan ${title}`
      : `${actionLabel} for ${title}`;
  return (
    <button
      type="button"
      className={`ahead-view__plan-action${compact ? ' ahead-view__plan-action--compact' : ''}`}
      aria-label={accessibleLabel}
      onClick={onClick}
    >
      <PlanningTaskListIcon />
      {label}
    </button>
  );
}
