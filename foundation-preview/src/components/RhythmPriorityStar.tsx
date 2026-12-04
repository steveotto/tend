export function RhythmPriorityStar({
  filled = false,
  className
}: {
  filled?: boolean;
  className?: string;
}) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      fill={filled ? 'currentColor' : 'none'}
    >
      <path
        d="m12 3 2.75 5.57 6.15.9-4.45 4.34 1.05 6.13L12 17.05l-5.5 2.89 1.05-6.13L3.1 9.47l6.15-.9L12 3Z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function RhythmPriorityIndicator() {
  return (
    <span className="rhythm-priority-indicator" role="img" aria-label="Prioritized">
      <RhythmPriorityStar filled />
    </span>
  );
}
