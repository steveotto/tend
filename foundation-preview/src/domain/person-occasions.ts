import { annualDateSummary, type PersonDetails } from './person-details.ts';
import type { PersonId, PersonPickerGroup, PersonPreview } from './preview-data.ts';

export type PersonOccasion = {
  id: string;
  kind: 'birthday' | 'anniversary';
  personIds: PersonId[];
  personNames: string[];
  occurrenceDate: string;
  daysUntil: number;
};

type OccasionCandidate = {
  kind: PersonOccasion['kind'];
  personId: PersonId;
  personName: string;
  occurrenceDate: string;
  daysUntil: number;
  sharedAnniversaryKey?: string;
};

export function selectUpcomingPersonOccasions(
  people: readonly PersonPreview[],
  details: readonly PersonDetails[],
  peopleGroups: readonly PersonPickerGroup[],
  today: string,
  rangeEndDate: string
): PersonOccasion[] {
  const detailsByPersonId = new Map(details.map(item => [item.personId, item]));
  const marriagePersonIds = new Set(
    peopleGroups.find(group => group.id === 'marriage')?.memberIds ?? []
  );
  const candidates: OccasionCandidate[] = [];

  for (const person of people) {
    const personDetails = detailsByPersonId.get(person.id);
    if (!personDetails) continue;

    for (const kind of ['birthday', 'anniversary'] as const) {
      const savedDate = personDetails[kind];
      if (!savedDate) continue;
      const occurrence = annualDateSummary(savedDate.monthDay, today);
      if (!occurrence || occurrence.date > rangeEndDate) continue;
      const isExplicitlySharedAnniversary = kind === 'anniversary'
        && marriagePersonIds.has(person.id)
        && personDetails.relationshipLabel?.trim().toLocaleLowerCase('en-US') === 'spouse';
      candidates.push({
        kind,
        personId: person.id,
        personName: person.displayName,
        occurrenceDate: occurrence.date,
        daysUntil: occurrence.daysUntil,
        ...(isExplicitlySharedAnniversary
          ? {
            sharedAnniversaryKey: `${savedDate.year ?? 'unknown'}:${savedDate.monthDay}`
          }
          : {})
      });
    }
  }

  const occasions: PersonOccasion[] = [];
  const sharedAnniversaryIndexes = new Map<string, number>();
  for (const candidate of candidates) {
    if (candidate.sharedAnniversaryKey) {
      const existingIndex = sharedAnniversaryIndexes.get(candidate.sharedAnniversaryKey);
      if (existingIndex !== undefined) {
        const existing = occasions[existingIndex]!;
        if (!existing.personIds.includes(candidate.personId)) {
          occasions[existingIndex] = {
            ...existing,
            personIds: [...existing.personIds, candidate.personId],
            personNames: [...existing.personNames, candidate.personName]
          };
        }
        continue;
      }
    }
    const occasion: PersonOccasion = {
      id: candidate.sharedAnniversaryKey
        ? `anniversary:shared:${candidate.sharedAnniversaryKey}`
        : `${candidate.kind}:${candidate.personId}`,
      kind: candidate.kind,
      personIds: [candidate.personId],
      personNames: [candidate.personName],
      occurrenceDate: candidate.occurrenceDate,
      daysUntil: candidate.daysUntil
    };
    if (candidate.sharedAnniversaryKey) {
      sharedAnniversaryIndexes.set(candidate.sharedAnniversaryKey, occasions.length);
    }
    occasions.push(occasion);
  }

  return occasions;
}
