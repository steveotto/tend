import type { PersonSpark } from '../domain/person-sparks.ts';

export function TendNudge({
  spark,
  rhythmTitle,
  workDateLabel,
  occurrenceDateLabel,
  onViewSpark
}: {
  spark: PersonSpark;
  rhythmTitle: string;
  workDateLabel: string;
  occurrenceDateLabel: string;
  onViewSpark: (sparkId: string) => void;
}) {
  return (
    <section
      className="ahead-view__tend-nudge"
      aria-label={`Tend Nudge for ${rhythmTitle}`}
      data-state={spark.completed ? 'done' : 'planned'}
    >
      <header className="ahead-view__tend-nudge-header">
        <img src="/brand/tend-logo.png" alt="" />
        <span className="ahead-view__tend-nudge-brand">Tend</span>
        <span className="ahead-view__tend-nudge-chip">
          {spark.completed ? 'Spark · Done' : `Planned · ${workDateLabel}`}
        </span>
      </header>
      <p className="ahead-view__tend-nudge-step">{spark.title}</p>
      <p className="ahead-view__tend-nudge-copy">
        {spark.completed
          ? `This step is complete. The ${occurrenceDateLabel} occurrence remains scheduled.`
          : `Work date · ${workDateLabel} · For the ${occurrenceDateLabel} occurrence.`}
      </p>
      <button
        type="button"
        className="ahead-view__tend-nudge-link"
        onClick={() => onViewSpark(spark.id)}
      >
        {spark.completed ? 'Review Spark →' : 'Open Spark →'}
      </button>
    </section>
  );
}
