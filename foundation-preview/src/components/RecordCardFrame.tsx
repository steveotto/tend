import type { ReactNode } from 'react';

export function RecordCardFrame({
  className,
  headingId,
  children,
  prioritized = false,
  snoozed = false
}: {
  className?: string;
  headingId: string;
  children: ReactNode;
  prioritized?: boolean;
  snoozed?: boolean;
}) {
  return (
    <article
      className={[
        'rhythm-card',
        className,
        prioritized && 'rhythm-card--prioritized',
        snoozed && 'rhythm-card--snoozed'
      ].filter(Boolean).join(' ')}
      aria-labelledby={headingId}
    >
      {children}
    </article>
  );
}
