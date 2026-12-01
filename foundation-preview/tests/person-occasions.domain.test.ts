import { describe, expect, it } from 'vitest';
import { calendarLocalDateKey } from '../src/domain/calendar-event-presentation.ts';
import { selectUpcomingPersonOccasions } from '../src/domain/person-occasions.ts';
import type { PersonDetails } from '../src/domain/person-details.ts';
import type { PersonPickerGroup, PersonPreview } from '../src/domain/preview-data.ts';

const people: PersonPreview[] = [
  { id: 'person-avery', displayName: 'Avery' },
  { id: 'person-morgan', displayName: 'Morgan' },
  { id: 'person-jordan', displayName: 'Jordan' },
  { id: 'person-casey', displayName: 'Casey' }
];

describe('upcoming Person occasions', () => {
  it('uses the established time zone when deriving a local date key', () => {
    expect(calendarLocalDateKey(
      Date.parse('2026-01-01T04:30:00.000Z'),
      'America/New_York'
    )).toBe('2025-12-31');
    expect(calendarLocalDateKey(
      Date.parse('2026-03-08T07:30:00.000Z'),
      'America/New_York'
    )).toBe('2026-03-08');
  });

  it('selects only saved dates inside the inclusive local-date range', () => {
    const details: PersonDetails[] = [
      { personId: 'person-avery', birthday: { monthDay: '12-01' } },
      { personId: 'person-morgan', anniversary: { monthDay: '12-07', year: 2020 } },
      { personId: 'person-jordan', birthday: { monthDay: '12-08' } },
      { personId: 'person-casey' }
    ];

    expect(selectUpcomingPersonOccasions(
      people,
      details,
      [],
      '2026-11-30',
      '2026-12-07'
    )).toMatchObject([
      {
        kind: 'birthday',
        personIds: ['person-avery'],
        personNames: ['Avery'],
        occurrenceDate: '2026-12-01',
        daysUntil: 1
      },
      {
        kind: 'anniversary',
        personIds: ['person-morgan'],
        occurrenceDate: '2026-12-07',
        daysUntil: 7
      }
    ]);
  });

  it('applies the existing year-boundary and February 29 observation rules', () => {
    const yearBoundary = selectUpcomingPersonOccasions(
      people.slice(0, 1),
      [{ personId: 'person-avery', birthday: { monthDay: '01-01' } }],
      [],
      '2026-12-31',
      '2027-01-01'
    );
    expect(yearBoundary[0]).toMatchObject({
      occurrenceDate: '2027-01-01',
      daysUntil: 1
    });

    const leapDay = selectUpcomingPersonOccasions(
      people.slice(0, 1),
      [{ personId: 'person-avery', birthday: { monthDay: '02-29' } }],
      [],
      '2025-02-28',
      '2025-03-01'
    );
    expect(leapDay[0]).toMatchObject({
      occurrenceDate: '2025-03-01',
      daysUntil: 1
    });
  });

  it('combines only explicitly shared spouse anniversaries, not unrelated matching dates', () => {
    const marriageGroup: PersonPickerGroup = {
      id: 'marriage',
      label: 'Marriage',
      memberIds: ['person-avery', 'person-morgan']
    };
    const details: PersonDetails[] = [
      {
        personId: 'person-avery',
        relationshipLabel: 'Spouse',
        anniversary: { monthDay: '06-12', year: 2018 }
      },
      {
        personId: 'person-morgan',
        relationshipLabel: ' spouse ',
        anniversary: { monthDay: '06-12', year: 2018 }
      },
      { personId: 'person-jordan', anniversary: { monthDay: '06-12', year: 2018 } },
      {
        personId: 'person-casey',
        relationshipLabel: 'Spouse',
        anniversary: { monthDay: '06-12', year: 2019 }
      }
    ];

    expect(selectUpcomingPersonOccasions(
      people,
      details,
      [marriageGroup],
      '2026-06-01',
      '2026-06-30'
    )).toMatchObject([
      {
        kind: 'anniversary',
        personIds: ['person-avery', 'person-morgan'],
        personNames: ['Avery', 'Morgan']
      },
      { personIds: ['person-jordan'] },
      { personIds: ['person-casey'] }
    ]);
  });

  it('keeps birthdays as separate occasions even for people who share a birthday', () => {
    const result = selectUpcomingPersonOccasions(
      people.slice(0, 2),
      [
        { personId: 'person-avery', birthday: { monthDay: '06-12' } },
        { personId: 'person-morgan', birthday: { monthDay: '06-12' } }
      ],
      [],
      '2026-06-01',
      '2026-06-30'
    );

    expect(result.map(occasion => occasion.personIds)).toEqual([
      ['person-avery'],
      ['person-morgan']
    ]);
  });
});
