import type { PreviewData } from './preview-state.ts';
import type { PersonId } from './preview-data.ts';

export type DeletePersonResult =
  | { valid: true; data: PreviewData }
  | { valid: false; error: string };

export function deletePersonFromPreviewData(
  data: PreviewData,
  personId: PersonId
): DeletePersonResult {
  if (!data.people.some(person => person.id === personId)) {
    return { valid: false, error: 'This person is no longer available.' };
  }

  const ownedNotes = data.personNotes.filter(note => note.personId === personId);
  const conflictNote = ownedNotes.find(note => (note.sharedWith ?? []).length === 0);
  if (conflictNote) {
    return {
      valid: false,
      error: 'Deletion is blocked because a private note is owned only by this Person. A shared recipient is required before the note can be safely preserved.'
    };
  }

  const ownedSparks = data.personSparks.filter(spark => spark.ownerId === personId);
  const conflictSpark = ownedSparks.find(spark => spark.sharedWith.length === 0);
  if (conflictSpark) {
    return {
      valid: false,
      error: 'Deletion is blocked because a Spark is owned only by this Person. Share the Spark with another Person before deleting this Person.'
    };
  }

  const remainingPeople = data.people.filter(person => person.id !== personId);
  if (remainingPeople.length === data.people.length) {
    return { valid: false, error: 'This person is no longer available.' };
  }

  const reassignedOwnerBySpark = new Map<string, PersonId>();
  const personSparks = data.personSparks.flatMap(spark => {
    if (spark.ownerId !== personId) {
      return [{
        ...spark,
        sharedWith: spark.sharedWith.filter(id => id !== personId),
        completionHistory: spark.completionHistory.map(completion => {
          if (!completion.participantIds) return completion;
          const participantIds = completion.participantIds.filter(id => id !== personId);
          return participantIds.length
            ? { ...completion, participantIds }
            : Object.fromEntries(Object.entries(completion).filter(([key]) => key !== 'participantIds')) as typeof completion;
        })
      }];
    }
    const nextOwner = spark.sharedWith[0];
    if (!nextOwner) return [];
    reassignedOwnerBySpark.set(spark.id, nextOwner);
    return [{
      ...spark,
      ownerId: nextOwner,
      sharedWith: spark.sharedWith.slice(1).filter(id => id !== personId),
      completionHistory: spark.completionHistory.map(completion => {
        if (!completion.participantIds) return completion;
        const participantIds = completion.participantIds.filter(id => id !== personId);
        return participantIds.length
          ? { ...completion, participantIds }
          : Object.fromEntries(Object.entries(completion).filter(([key]) => key !== 'participantIds')) as typeof completion;
      })
    }];
  });

  const personNotes = data.personNotes.flatMap(note => {
    if (note.personId !== personId) {
      return [{
        ...note,
        ...(note.sharedWith ? { sharedWith: note.sharedWith.filter(id => id !== personId) } : {})
      }];
    }
    const nextOwner = note.sharedWith?.[0];
    if (!nextOwner) return [];
    return [{
      ...note,
      personId: nextOwner,
      sharedWith: note.sharedWith?.slice(1).filter(id => id !== personId) ?? []
    }];
  });

  const friendships = {
    ...data.friendships,
    cadenceSettings: data.friendships.cadenceSettings
      .filter(setting => setting.personId !== personId),
    connections: data.friendships.connections.flatMap(connection => {
      const participantIds = connection.participantIds.filter(id => id !== personId);
      if (participantIds.length === 0) return [];
      const reassignedSparkOwner = connection.sparkId
        ? reassignedOwnerBySpark.get(connection.sparkId)
        : undefined;
      return [{
        ...connection,
        participantIds,
        ...(reassignedSparkOwner
          ? { sparkOwnerId: reassignedSparkOwner }
          : connection.sparkOwnerId === personId
            ? {}
            : {})
      }];
    })
  };

  return {
    valid: true,
    data: {
      ...data,
      people: remainingPeople,
      peopleGroups: data.peopleGroups.map(group => ({
        ...group,
        memberIds: group.memberIds.filter(id => id !== personId)
      })),
      personDetails: data.personDetails.filter(details => details.personId !== personId),
      personNotes,
      personSparks,
      friendships,
      prayerRequests: data.prayerRequests.map(request => ({
        ...request,
        personId: request.personId === personId ? null : request.personId,
        ...(request.sharedWith
          ? { sharedWith: request.sharedWith.filter(id => id !== personId) }
          : {})
      })),
      savedRhythms: data.savedRhythms.map(rhythm => ({
        ...rhythm,
        ...(rhythm.personIds
          ? { personIds: rhythm.personIds.filter(id => id !== personId) }
          : {})
      })),
      strength: {
        ...data.strength,
        ...(data.strength.savedWorkouts
          ? {
              savedWorkouts: data.strength.savedWorkouts.map(workout => ({
                ...workout,
                sharedWith: workout.sharedWith.filter(id => id !== personId)
              }))
            }
          : {}),
        ...(data.strength.workouts
          ? {
              workouts: data.strength.workouts.map(workout => ({
                ...workout,
                ...(workout.sharedWith
                  ? { sharedWith: workout.sharedWith.filter(id => id !== personId) }
                  : {})
              }))
            }
          : {}),
        ...(data.strength.guidedSessionDraft
          ? {
              guidedSessionDraft: {
                ...data.strength.guidedSessionDraft,
                sharedWith: data.strength.guidedSessionDraft.sharedWith.filter(id => id !== personId)
              }
            }
          : {})
      }
    }
  };
}
