import type { ReactNode } from 'react';

export function RecordCardFrame({
  className,
  headingId,
  children,
  prioritized = false
}: {
  className?: string;
  headingId: string;
  children: ReactNode;
  prioritized?: boolean;
}) {
  return (
    <article
      className={['rhythm-card', className, prioritized && 'rhythm-card--prioritized'].filter(Boolean).join(' ')}
      aria-labelledby={headingId}
    >
      {children}
    </article>
  );
}
