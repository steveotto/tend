import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { Ref } from 'react';
import type { PersonId, PersonPreview } from '../domain/preview-data.ts';
import { AnchoredPopover } from './AnchoredPopover.tsx';

type PersonBadgeProps = {
  person: PersonPreview;
  displayNameMode?: 'first' | 'full' | 'none';
} & (
  | {
      presentation?: 'interactive';
      onSelect: (personId: PersonId) => void;
      buttonRef?: Ref<HTMLButtonElement>;
    }
  | {
      presentation: 'static';
      onSelect?: never;
      buttonRef?: never;
    }
);

export function PersonBadge(props: PersonBadgeProps) {
  const { person, displayNameMode = 'first' } = props;
  if (props.presentation === 'static') {
    return (
      <span
        className="rhythm-person-badge rhythm-person-badge--static"
        role="img"
        aria-label={person.displayName}
        title={person.displayName}
      >
        <PersonBadgeVisual person={person} displayNameMode={displayNameMode} />
      </span>
    );
  }

  return (
    <button
      ref={props.buttonRef}
      type="button"
      className={`rhythm-person-badge${displayNameMode === 'none' ? ' rhythm-person-badge--avatar-only' : ''}`}
      aria-label={`Open synthetic profile for ${person.displayName}`}
      data-person-id={person.id}
      onClick={() => props.onSelect(person.id)}
    >
      <PersonBadgeVisual person={person} displayNameMode={displayNameMode} />
    </button>
  );
}

export function PersonBadgeVisual({
  person,
  displayNameMode = 'first',
  theme
}: {
  person: PersonPreview;
  displayNameMode?: 'first' | 'full' | 'none';
  theme?: 'prayer' | 'spark';
}) {
  return (
    <span className={`person-badge-visual${theme ? ` person-badge-visual--${theme}` : ''}`}>
      <PersonAvatar person={person} />
      {displayNameMode !== 'none' && (
        <span className="person-badge-name">
          {displayNameMode === 'full' ? person.displayName : personFirstName(person.displayName)}
        </span>
      )}
    </span>
  );
}

export function PersonAvatar({ person }: { person: PersonPreview }) {
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null);
  const imageAvailable = person.avatarUrl !== undefined && failedImageUrl !== person.avatarUrl;

  return (
    <span className="person-badge-avatar" aria-hidden="true">
      {imageAvailable
        ? <img src={person.avatarUrl} alt="" onError={() => setFailedImageUrl(person.avatarUrl ?? null)} />
        : <span>{personInitials(person.displayName)}</span>}
    </span>
  );
}

export function PersonBadgeList({
  people,
  rhythmTitle,
  onSelect,
  itemsOnly = false,
  availableWidth
}: {
  people: readonly PersonPreview[];
  rhythmTitle: string;
  onSelect: (personId: PersonId) => void;
  itemsOnly?: boolean;
  availableWidth?: number;
}) {
  const [controlMetrics, setControlMetrics] = useState({ size: 44, gap: 4 });
  const [popoverOpen, setPopoverOpen] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const overflowButtonRef = useRef<HTMLButtonElement>(null);
  const popoverId = useId();

  useLayoutEffect(() => {
    if (people.length < 2) return;
    const list = listRef.current;
    if (!list) return;

    function measureControls() {
      const control = list?.querySelector<HTMLElement>(
        '.rhythm-person-badge, .rhythm-person-badge-overflow'
      );
      const measuredSize = control?.getBoundingClientRect().width ?? 0;
      const measuredGap = Number.parseFloat(getComputedStyle(list!).columnGap);
      setControlMetrics(previous => {
        const next = {
          size: measuredSize > 0 ? measuredSize : 44,
          gap: Number.isFinite(measuredGap) ? measuredGap : 4
        };
        return previous.size === next.size && previous.gap === next.gap ? previous : next;
      });
    }

    measureControls();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measureControls);
    observer?.observe(list);
    window.addEventListener('resize', measureControls);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measureControls);
    };
  }, [people.length]);

  const visibleCount = rhythmPeopleVisibleCount(
    people.length,
    availableWidth,
    controlMetrics.size,
    controlMetrics.gap
  );
  const visiblePeople = people.slice(0, visibleCount);
  const hiddenPeople = people.slice(visibleCount);
  useLayoutEffect(() => {
    if (hiddenPeople.length > 0 || !popoverOpen) return;
    setPopoverOpen(false);
    listRef.current?.querySelector<HTMLButtonElement>('.rhythm-person-badge')
      ?.focus({ preventScroll: true });
  }, [hiddenPeople.length, popoverOpen]);
  const badges = visiblePeople.map((person, index) => (
    <PersonBadge
      key={`${person.id}-${index}`}
      person={person}
      displayNameMode={people.length === 1 ? 'first' : 'none'}
      onSelect={onSelect}
    />
  ));
  const overflowControl = hiddenPeople.length > 0 && (
    <button
      ref={overflowButtonRef}
      type="button"
      className="rhythm-person-badge-overflow"
      aria-label={`Show ${hiddenPeople.length} hidden ${hiddenPeople.length === 1 ? 'person' : 'people'} associated with ${rhythmTitle}`}
      aria-haspopup="dialog"
      aria-expanded={popoverOpen}
      aria-controls={popoverOpen ? popoverId : undefined}
      onClick={() => setPopoverOpen(true)}
    >
      <span className="rhythm-person-badge-overflow__visual">+{hiddenPeople.length}</span>
    </button>
  );
  if (people.length === 0) return null;
  if (people.length === 1) {
    const [badge] = badges;
    return itemsOnly ? badge ?? null : (
      <div className="rhythm-person-badge-list" role="group" aria-label={`People associated with ${rhythmTitle}`}>
        {badge}
      </div>
    );
  }

  const list = (
    <div
      ref={listRef}
      className="rhythm-person-badge-list rhythm-person-badge-list--photos"
      role={itemsOnly ? 'presentation' : 'group'}
      aria-label={itemsOnly ? undefined : `People associated with ${rhythmTitle}`}
    >
      {badges}
      {overflowControl}
    </div>
  );
  return (
    <>
      {list}
      {popoverOpen && hiddenPeople.length > 0 && (
        <AnchoredPopover
          anchorRef={overflowButtonRef}
          id={popoverId}
          label={`Hidden people associated with ${rhythmTitle}`}
          role="dialog"
          className="rhythm-person-overflow-popover"
          onClose={() => setPopoverOpen(false)}
        >
          <ul className="rhythm-person-overflow-popover__list">
            {hiddenPeople.map(person => (
              <li key={person.id}>
                <button
                  type="button"
                  className="rhythm-person-overflow-popover__person"
                  aria-label={`Open synthetic profile for ${person.displayName}`}
                  data-person-id={person.id}
                  onClick={() => {
                    setPopoverOpen(false);
                    onSelect(person.id);
                  }}
                >
                  <PersonAvatar person={person} />
                  <span>{person.displayName}</span>
                </button>
              </li>
            ))}
          </ul>
        </AnchoredPopover>
      )}
    </>
  );
}

export function rhythmPeopleVisibleCount(
  peopleCount: number,
  availableWidth: number | undefined,
  controlSize: number,
  gap: number
): number {
  if (peopleCount <= 1 || availableWidth === undefined || !Number.isFinite(availableWidth)) {
    return peopleCount;
  }
  const fullWidth = peopleCount * controlSize + Math.max(0, peopleCount - 1) * gap;
  if (fullWidth <= availableWidth) return peopleCount;
  for (let visibleCount = peopleCount - 1; visibleCount >= 0; visibleCount -= 1) {
    const widthWithOverflow = visibleCount * controlSize
      + visibleCount * gap
      + controlSize;
    if (widthWithOverflow <= availableWidth) return visibleCount;
  }
  return 0;
}

function personInitials(name: string): string {
  return name.trim().split(/\s+/).slice(0, 2).map(part => [...part][0] ?? '').join('').toLocaleUpperCase();
}

export function personFirstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? '';
}
