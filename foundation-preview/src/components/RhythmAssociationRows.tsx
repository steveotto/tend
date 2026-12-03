import { useLayoutEffect, useRef, useState } from 'react';
import {
  foundationTerminologyForCategory,
  peopleForRhythm,
  type FoundationPreview,
  type PersonId,
  type PersonPreview,
  type RhythmPreview
} from '../domain/preview-data.ts';
import {
  resolveRhythmFoundationLinks
} from '../domain/foundation-rhythm-associations.ts';
import type { Destination } from './AppNavigation.tsx';
import { PersonBadgeList } from './PersonBadge.tsx';
import { RhythmCategoryBadges } from './RhythmCategoryBadges.tsx';
import { RhythmFoundationBadges } from './RhythmFoundationBadges.tsx';
import { PersonLinkIcon } from './PersonLinkIcon.tsx';
import { useAvailableCategories, useAreaAvailability } from './CategoryAvailabilityContext.tsx';
import {
  selectAvailableCategoryIds,
  selectAvailableFoundationIds
} from '../domain/category-availability.ts';

type RhythmAssociationRowsProps = {
  rhythm: RhythmPreview;
  people?: readonly PersonPreview[];
  foundations?: readonly FoundationPreview[];
  onPersonSelect?: (personId: PersonId) => void;
  onOpenCategory?: (categoryId: Destination, openerId: string) => void;
  onOpenFoundation?: (foundationId: string, openerId: string) => void;
  showFoundationLinks?: boolean;
};

export function RhythmAssociationRows({
  rhythm,
  people,
  foundations,
  onPersonSelect,
  onOpenCategory,
  onOpenFoundation,
  showFoundationLinks = true
}: RhythmAssociationRowsProps) {
  const metadataRowRef = useRef<HTMLDivElement>(null);
  const peopleGroupRef = useRef<HTMLDivElement>(null);
  const [peopleLayout, setPeopleLayout] = useState<{
    maxWidth: number;
    availableWidth: number;
    wrap: boolean;
  } | null>(null);
  const availability = useAreaAvailability();
  const availableCategories = useAvailableCategories();
  const availableCategoryIds = selectAvailableCategoryIds(availability.categoryPreferences);
  const availableFoundationIds = selectAvailableFoundationIds(availability, foundations ?? []);
  const associatedPeople = people ? peopleForRhythm(rhythm, people) : [];
  const categories = availableCategories.filter(area => rhythm.categoryIds?.includes(area.id) === true);
  const resolvedLinks = foundations
    ? resolveRhythmFoundationLinks(rhythm, foundations)
    : undefined;
  const linkedFoundations = resolvedLinks?.foundations.filter(foundation =>
    availableFoundationIds.has(foundation.id)
  ) ?? [];
  const assignedCategoryIds = new Set(categories.map(category => category.id));
  const categoryGroups = categories.map(category => ({
    category,
    linkedFoundations: linkedFoundations.filter(foundation =>
      foundation.categoryId === category.id && availableCategoryIds.has(foundation.categoryId)
    )
  }));
  const unmatchedFoundations = resolvedLinks?.foundations.filter(foundation =>
    !assignedCategoryIds.has(foundation.categoryId)
    && availableCategoryIds.has(foundation.categoryId)
    && availableFoundationIds.has(foundation.id)
  ) ?? [];
  const hasVisibleFoundationLinks = showFoundationLinks
    && (categoryGroups.some(group => group.linkedFoundations.length > 0) || unmatchedFoundations.length > 0);
  const measurementKey = [
    associatedPeople.map(person => `${person.id}:${person.displayName}`).join(','),
    categories.map(category => category.id).join(','),
    linkedFoundations.map(foundation => foundation.id).join(','),
    showFoundationLinks,
    rhythm.alsoLogConnection === true
  ].join('|');

  useLayoutEffect(() => {
    if (associatedPeople.length < 2 || !onPersonSelect) {
      setPeopleLayout(null);
      return;
    }

    function measurePeopleSpace(row: HTMLDivElement, peopleGroup: HTMLDivElement) {
      const rowWidth = row.clientWidth || row.getBoundingClientRect().width;
      if (rowWidth <= 0) return;

      const rowChildren = [...row.children].filter(child =>
        child !== peopleGroup && !child.classList.contains('visually-hidden')
      );
      const rowGapValue = Number.parseFloat(getComputedStyle(row).columnGap);
      const rowGap = Number.isFinite(rowGapValue) ? rowGapValue : 6;
      const availableForPeopleGroup = Math.max(
        0,
        rowWidth
          - rowChildren.reduce((width, child) => width + child.getBoundingClientRect().width, 0)
          - rowGap * rowChildren.length
      );
      const peopleGapValue = Number.parseFloat(getComputedStyle(peopleGroup).columnGap);
      const peopleGap = Number.isFinite(peopleGapValue) ? peopleGapValue : 6;
      const connection = peopleGroup.querySelector<HTMLElement>('.rhythm-connection-indicator');
      const connectionWidth = connection
        ? connection.getBoundingClientRect().width + peopleGap
        : 0;
      const control = peopleGroup.querySelector<HTMLElement>(
        '.rhythm-person-badge, .rhythm-person-badge-overflow'
      );
      const controlWidth = control?.getBoundingClientRect().width || 44;
      const needsWrap = availableForPeopleGroup - connectionWidth < controlWidth;
      const maxWidth = needsWrap ? rowWidth : availableForPeopleGroup;
      const availableWidth = Math.max(0, maxWidth - connectionWidth);
      setPeopleLayout(previous =>
        previous
        && previous.maxWidth === maxWidth
        && previous.availableWidth === availableWidth
        && previous.wrap === needsWrap
          ? previous
          : { maxWidth, availableWidth, wrap: needsWrap }
      );
    }

    const row = metadataRowRef.current;
    const peopleGroup = peopleGroupRef.current;
    if (!row || !peopleGroup) return;
    const measure = () => measurePeopleSpace(row, peopleGroup);

    measure();
    const resizeObserver = typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(measure);
    resizeObserver?.observe(row);
    resizeObserver?.observe(peopleGroup);
    for (const child of row.children) resizeObserver?.observe(child);
    window.addEventListener('resize', measure);
    const mutationObserver = typeof MutationObserver === 'undefined'
      ? null
      : new MutationObserver(measure);
    mutationObserver?.observe(row, { childList: true, subtree: true });

    return () => {
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [measurementKey, associatedPeople.length, onPersonSelect]);

  return (
    <>
      {((associatedPeople.length && onPersonSelect) || categoryGroups.length > 0
        || (showFoundationLinks && (unmatchedFoundations.length > 0 || (resolvedLinks?.unresolvedIds.length ?? 0) > 0))) ? (
        <div
          ref={metadataRowRef}
          className="today-rhythm-details__association-metadata-row"
          role="group"
          aria-label={hasVisibleFoundationLinks
            ? `People, categories, and Foundations associated with ${rhythm.title}`
            : `People and categories associated with ${rhythm.title}`}
        >
          {associatedPeople.length > 0 && onPersonSelect && (
            <div
              ref={peopleGroupRef}
              className={[
                'today-rhythm-details__association-people',
                associatedPeople.length > 1 ? 'today-rhythm-details__association-people--adaptive' : '',
                peopleLayout?.wrap ? 'today-rhythm-details__association-people--wrap-fallback' : ''
              ].filter(Boolean).join(' ')}
              style={associatedPeople.length > 1 && peopleLayout
                ? { maxWidth: peopleLayout.wrap ? '100%' : `${peopleLayout.maxWidth}px` }
                : undefined}
              role="group"
              aria-label={`People associated with ${rhythm.title}`}
            >
              <PersonBadgeList
                people={associatedPeople}
                rhythmTitle={rhythm.title}
                onSelect={onPersonSelect}
                {...(peopleLayout ? { availableWidth: peopleLayout.availableWidth } : {})}
                itemsOnly
              />
              {rhythm.alsoLogConnection === true && rhythm.personIds?.length ? (
                <span
                  className="rhythm-connection-indicator"
                  role="img"
                  aria-label="Also logs a connection."
                  title="Also logs a connection."
                  data-tooltip="Also logs a connection."
                  tabIndex={0}
                >
                  <PersonLinkIcon />
                </span>
              ) : null}
            </div>
          )}
          {categoryGroups.map(({ category, linkedFoundations }) => (
            <div
              className="today-rhythm-details__association-category-group"
              key={category.id}
              role="group"
              aria-label={showFoundationLinks && linkedFoundations.length > 0
                ? `${category.label} category and linked ${foundationTerminologyForCategory(category.id).plural}`
                : `${category.label} category`}
            >
              <RhythmCategoryBadges
                rhythm={{ ...rhythm, categoryIds: [category.id] }}
                {...(foundations ? { foundations } : {})}
                itemsOnly
                {...(onOpenCategory ? { onOpenCategory } : {})}
              />
              {showFoundationLinks && foundations && linkedFoundations.length > 0 && (
                <>
                  <RhythmFoundationBadges
                    rhythm={rhythmWithFoundationIds(rhythm, linkedFoundations.map(foundation => foundation.id))}
                    foundations={foundations}
                    presentation={onOpenFoundation ? 'interactive' : 'static'}
                    accessibleLabel={`${category.label} Foundations linked to ${rhythm.title}`}
                    {...(onOpenFoundation ? { onOpenFoundation } : {})}
                  />
                  <ul
                    className="today-rhythm-details__category-foundation-names"
                    aria-label={`${category.label} linked ${foundationTerminologyForCategory(category.id).plural}`}
                  >
                    {linkedFoundations.map(foundation => (
                      <li key={foundation.id}>{foundation.name}</li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          ))}
          {showFoundationLinks && foundations && unmatchedFoundations.length > 0 && (
            <div
              className="today-rhythm-details__association-unmatched"
            >
              <RhythmFoundationBadges
                rhythm={rhythmWithFoundationIds(rhythm, unmatchedFoundations.map(foundation => foundation.id))}
                foundations={foundations}
                presentation={onOpenFoundation ? 'interactive' : 'static'}
                accessibleLabel={`Foundations without an assigned Category for ${rhythm.title}`}
                {...(onOpenFoundation ? { onOpenFoundation } : {})}
              />
            </div>
          )}
          {showFoundationLinks && resolvedLinks && resolvedLinks.unresolvedIds.length > 0 && (
            <span className="visually-hidden">
              {`${resolvedLinks.unresolvedIds.length} linked Foundation ${
                resolvedLinks.unresolvedIds.length === 1 ? 'reference could' : 'references could'
              } not be resolved to a Foundation record.`}
            </span>
          )}
        </div>
      ) : null}
    </>
  );
}

function rhythmWithFoundationIds(rhythm: RhythmPreview, foundationIds: readonly string[]): RhythmPreview {
  const ids = new Set(foundationIds);
  const primaryFoundationId = rhythm.primaryFoundationId && ids.has(rhythm.primaryFoundationId)
    ? rhythm.primaryFoundationId
    : foundationIds[0] ?? null;
  return {
    ...rhythm,
    primaryFoundationId,
    secondaryFoundationIds: foundationIds.filter(id => id !== primaryFoundationId)
  };
}
