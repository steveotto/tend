export function StrengthWorkoutDurationBadge({ minutes }: { minutes: number }) {
  return (
    <span
      className="rhythm-card__details-summary-badge strength-workout-duration-badge"
      role="note"
      aria-label={`Estimated duration: ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`}
    >
      {minutes} min
    </span>
  );
}
