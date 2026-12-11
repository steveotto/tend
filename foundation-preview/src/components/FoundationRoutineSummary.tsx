import type { ReactNode } from 'react';

export function FoundationRoutineSummary({
  className,
  title,
  titleId,
  description,
  metadata,
  metadataClassName,
  titleAdornment,
  children
}: {
  className: string;
  title: string;
  titleId?: string;
  description: ReactNode;
  metadata?: ReactNode;
  metadataClassName?: string;
  titleAdornment?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className={className}>
      {titleAdornment === undefined ? (
        <h3 id={titleId}>{title}</h3>
      ) : (
        <div className="foundation-routine-summary__title-row">
          <h3 id={titleId}>{title}</h3>
          {titleAdornment}
        </div>
      )}
      <p>{description}</p>
      {metadata !== undefined && (
        <p className={metadataClassName}>{metadata}</p>
      )}
      {children}
    </div>
  );
}
