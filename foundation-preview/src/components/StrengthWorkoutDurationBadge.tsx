export function StrengthWorkoutDurationBadge({
  minutes,
  maxMinutes
}: {
  minutes: number;
  maxMinutes?: number;
}) {
  const maximum = maxMinutes ?? minutes;
  const durationLabel = maximum === minutes
    ? `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`
    : `${minutes} to ${maximum} minutes`;
  return (
    <span
      className="rhythm-card__details-summary-badge strength-workout-duration-badge"
      role="note"
      aria-label={`Estimated duration: ${durationLabel}`}
    >
      {maximum === minutes ? `${minutes} min` : `${minutes}–${maximum} min`}
    </span>
  );
}
