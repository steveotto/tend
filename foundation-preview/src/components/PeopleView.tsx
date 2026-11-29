import { useEffect, useRef, useState } from 'react';
import { createSamplePeople } from '../domain/preview-data.ts';
import type { PersonPickerGroup, PersonId, PersonPickerGroupId, PersonPreview } from '../domain/preview-data.ts';
import type { FriendshipData } from '../domain/friendships.ts';
import {
  formatConnectionRecency,
  latestValidConnectionForPerson
} from '../domain/friendships.ts';
import { resolvePersonCategory } from '../domain/person-categories.ts';
import { PeopleCard } from './PeopleCard.tsx';
import {
  birthdayCardSummary,
  personDetailsForId,
  personWithSavedPhoto
} from '../domain/person-details.ts';
import type { PersonDetails } from '../domain/person-details.ts';
import { PersonCreationDialog } from './PersonCreationDialog.tsx';
import { useAvailablePersonGroups, useCategoryAvailability } from './CategoryAvailabilityContext.tsx';
import { categoryIdForPersonGroup, isCategoryEnabled } from '../domain/category-availability.ts';

const classificationFilters: readonly { id: PersonPickerGroupId; label: string }[] = [
  { id: 'marriage', label: 'Marriage' },
  { id: 'parenting', label: 'Parenting' },
  { id: 'friends', label: 'Friends' },
  { id: 'dating', label: 'Dating' }
];

export function PeopleView({
  people = createSamplePeople(),
  groups,
  friendships,
  today,
  personDetails = [],
  healthScores,
  initialFilter = 'marriage',
  onOpenPerson,
  onCreatePerson,
  onFilterChange
}: {
  people?: readonly PersonPreview[];
  groups: readonly PersonPickerGroup[];
  friendships: FriendshipData;
  today: string;
  personDetails?: readonly PersonDetails[];
  healthScores?: ReadonlyMap<PersonId, number | null>;
  initialFilter?: PersonPickerGroupId;
  onOpenPerson: (personId: PersonId) => void;
  onCreatePerson?: (person: PersonPreview, groupIds: readonly PersonPickerGroupId[]) => string | null;
  onFilterChange?: (filter: PersonPickerGroupId) => void;
}) {
  const [selectedFilter, setSelectedFilter] = useState<PersonPickerGroupId>(initialFilter);
  const categoryPreferences = useCategoryAvailability();
  const availableGroups = useAvailablePersonGroups(groups);
  const availableFilters = classificationFilters.filter(filter =>
    filter.id !== 'dating'
    || isCategoryEnabled(categoryPreferences, categoryIdForPersonGroup(filter.id))
  );
  const [addingPerson, setAddingPerson] = useState(false);
  const addPersonButton = useRef<HTMLButtonElement>(null);
  const wasAddingPerson = useRef(false);
  const isSelectedFilterAvailable = availableFilters.some(filter => filter.id === selectedFilter);
  const filterablePersonIds = new Set(
    groups
      .filter(group => availableFilters.some(filter => filter.id === group.id))
      .flatMap(group => [...group.memberIds])
  );
  const visiblePeople = isSelectedFilterAvailable
    ? people.filter(person =>
        groups.some(group => group.id === selectedFilter && group.memberIds.includes(person.id))
        || !filterablePersonIds.has(person.id)
      )
    : people;

  useEffect(() => {
    setSelectedFilter(initialFilter);
  }, [initialFilter]);

  useEffect(() => {
    if (addingPerson) {
      wasAddingPerson.current = true;
      return;
    }
    if (wasAddingPerson.current) {
      wasAddingPerson.current = false;
      addPersonButton.current?.focus();
    }
  }, [addingPerson]);

  return (
    <main className="category-page people-view" aria-labelledby="people-view-title">
      <div className="sectiontitle dashboard-greeting">
        <h2 id="people-view-title">People</h2>
      </div>
      <div className="people-view__filters" role="group" aria-label="Filter People by classification">
        {availableFilters.map(filter => (
          <button
            key={filter.id}
            type="button"
            className={`people-view__filter people-view__filter--${filter.id}`}
            aria-pressed={selectedFilter === filter.id}
            onClick={() => {
              setSelectedFilter(filter.id);
              onFilterChange?.(filter.id);
            }}
          >
            <span aria-hidden="true" />
            {filter.label}
          </button>
        ))}
      </div>
      {onCreatePerson && (
        <div className="people-view__actions">
          <button
            ref={addPersonButton}
            type="button"
            className="btn mini"
            onClick={() => setAddingPerson(true)}
          >
            Add person
          </button>
        </div>
      )}
      {visiblePeople.length > 0 ? (
        <div className="people-view__list">
          {visiblePeople.map(person => {
            const lastConnection = latestValidConnectionForPerson(friendships, person.id);
            const connectionLabel = lastConnection
              ? formatConnectionRecency(lastConnection.date, today)
              : null;
            const details = personDetailsForId(personDetails, person.id);
            const displayPerson = personWithSavedPhoto(person, personDetails);
            const birthday = details?.birthday
              ? birthdayCardSummary(details.birthday, today) ?? undefined
              : undefined;
            const personClassifications = availableGroups.filter(group => group.memberIds.includes(person.id));
            const tone = resolvePersonCategory(personClassifications.map(group => group.id)) ?? undefined;
            return (
              <PeopleCard
                key={person.id}
                person={displayPerson}
                classifications={personClassifications}
                {...(details?.relationshipLabel ? { relationshipLabel: details.relationshipLabel } : {})}
                {...(tone ? { relationshipTone: tone } : {})}
                {...(birthday ? { birthday } : {})}
                {...(lastConnection && connectionLabel
                  ? { connectionRecency: {
                      date: lastConnection.date,
                      label: connectionLabel
                    } }
                  : {})}
                score={healthScores?.get(person.id) ?? null}
                onSelect={onOpenPerson}
                className="people-view__row"
              />
            );
          })}
        </div>
      ) : (
        <p className="people-view__empty">No people match these classifications.</p>
      )}
      {addingPerson && onCreatePerson && (
        <PersonCreationDialog
          existingPeople={people}
          onCreate={onCreatePerson}
          onClose={() => setAddingPerson(false)}
        />
      )}
    </main>
  );
}
