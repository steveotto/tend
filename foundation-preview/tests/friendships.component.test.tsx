import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConnectionHistoryList } from '../src/components/FriendshipConnectionControls.tsx';
import { FriendshipsView } from '../src/components/FriendshipsView.tsx';
import { addOrUpdateConnection, createFriendshipData, setFriendCadence } from '../src/domain/friendships.ts';
import type { FriendshipConnection, FriendshipData } from '../src/domain/friendships.ts';
import type { PersonDetails } from '../src/domain/person-details.ts';
import { foundationCatalogue, createPersonPickerGroups, setPersonGroupMembership } from '../src/domain/preview-data.ts';
import type { PersonId, PersonPickerGroup, RhythmPreview } from '../src/domain/preview-data.ts';
import { PeopleView } from '../src/components/PeopleView.tsx';
import { PeopleCard } from '../src/components/PeopleCard.tsx';
import type { RhythmScoreResult } from '../src/domain/rhythm-scoring.ts';
import { syntheticPeople } from '../src/domain/preview-data.ts';

afterEach(cleanup);

const zeroHealthScore: RhythmScoreResult = {
  kind: 'rhythm-score',
  asOfDate: '2026-10-21',
  timeZone: 'UTC',
  trackingStartDate: null,
  consistency: {
    kind: 'unscored',
    reasonCode: 'ready-for-first-tend',
    explanation: 'No eligible occurrences yet.'
  },
  onTrack: {
    kind: 'unscored',
    reasonCode: 'ready-for-first-tend',
    explanation: 'No eligible occurrences yet.'
  },
  healthScore: 0
};

function FriendshipsHarness({
  initialData = createFriendshipData(),
  initialGroups = setPersonGroupMembership(createPersonPickerGroups(), 'friends', 'sample-person-morgan', true),
  onPersonSelect = vi.fn(),
  onGoToPeople = vi.fn(),
  rhythms = [],
  personDetails = [],
  healthScores,
  onEditRhythm = vi.fn(),
  onRhythmHistory = vi.fn(),
  onTend = vi.fn(),
  rhythmScores = new Map<string, RhythmScoreResult>()
}: {
  initialData?: FriendshipData;
  initialGroups?: PersonPickerGroup[];
  onPersonSelect?: (personId: PersonId) => void;
  onGoToPeople?: () => void;
  rhythms?: readonly RhythmPreview[];
  personDetails?: readonly PersonDetails[];
  healthScores?: ReadonlyMap<PersonId, number | null>;
  onEditRhythm?: (rhythm: RhythmPreview, event: ReactMouseEvent<HTMLButtonElement>) => void;
  onRhythmHistory?: (id: string, event: ReactMouseEvent<HTMLButtonElement>) => void;
  onTend?: (id: string, event: ReactMouseEvent<HTMLButtonElement>) => void;
  rhythmScores?: ReadonlyMap<string, RhythmScoreResult>;
}) {
  const [data, setData] = useState(initialData);
  const [peopleGroups] = useState(initialGroups);
  return (
    <FriendshipsView
      data={data}
      peopleGroups={peopleGroups}
      personDetails={personDetails}
      {...(healthScores ? { healthScores } : {})}
      today="2026-10-21"
      rhythms={rhythms}
      archivedRhythms={[]}
      foundations={foundationCatalogue}
      rhythmScores={rhythmScores}
      completedRhythms={new Set()}
      undoableRhythms={new Set()}
      onHome={vi.fn()}
      onChange={setData}
      onAddRhythm={vi.fn()}
      onEditRhythm={onEditRhythm}
      onRhythmHistory={onRhythmHistory}
      onTend={onTend}
      onUndo={vi.fn()}
      onPersonSelect={onPersonSelect}
      onGoToPeople={onGoToPeople}
      onRestoreRhythm={vi.fn()}
      onOpenFoundation={vi.fn()}
      onOpenCategory={vi.fn()}
    />
  );
}

describe('Friendships view', () => {
  it('uses the shared Category header tagline', () => {
    render(<FriendshipsHarness />);

    const header = screen.getByRole('heading', { name: 'Friendships' }).closest('.category-header');
    expect(header?.querySelector('p')?.textContent).toBe('Structure beats good intentions.');
  });

  it('uses one card-wide keyboard target and keeps quick actions outside profile navigation', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <PeopleCard
        person={{ ...syntheticPeople[0]!, displayName: 'Alexandria Brooks-Williams' }}
        classifications={[]}
        relationshipLabel="A long-standing synthetic relationship"
        relationshipTone="marriage"
        birthday={{ dateLabel: 'Dec 2', countdownLabel: 'in 32d', age: 47 }}
        connectionRecency={{ date: '2026-09-28', label: '3 wk ago' }}
        onSelect={onSelect}
      >
        <button type="button" onClick={vi.fn()}>Log a connection</button>
      </PeopleCard>
    );
    const navigation = screen.getByRole('button', { name: 'Open profile for Alexandria Brooks-Williams' });
    expect(navigation.querySelector('.people-card__menu')).toBeNull();
    expect(screen.queryByLabelText('More actions for Alexandria Brooks-Williams')).toBeNull();
    expect(within(navigation).getByText('Age 47').tagName).toBe('STRONG');
    expect(within(navigation).getByText('Dec 2')).toBeTruthy();
    expect(within(navigation).getByText('Alexandria')).toBeTruthy();
    expect(navigation.querySelector('.people-card__name')?.nextElementSibling?.textContent)
      .toContain('A long-standing synthetic relationship');
    expect(within(navigation).queryByText('Alexandria Brooks-Williams')).toBeNull();
    expect(within(navigation).queryByText('Score unavailable')).toBeNull();
    expect(within(navigation).queryByText('No connections yet')).toBeNull();
    expect(within(navigation).getByText('in 32d')).toBeTruthy();
    expect(within(navigation).getByText('Connected')).toBeTruthy();
    expect(within(navigation).queryByText('Last connected')).toBeNull();
    expect(within(navigation).getByText('3 wk ago')).toBeTruthy();
    expect(navigation.querySelector('.people-card__connection-icon')?.getAttribute('aria-hidden')).toBe('true');
    const birthdayFooter = navigation.querySelector('.people-card__birthday-footer');
    expect(birthdayFooter?.children[0]?.classList.contains('people-card__birthday')).toBe(true);
    expect(birthdayFooter?.children[1]?.classList.contains('people-card__age')).toBe(true);

    await user.tab();
    expect(document.activeElement).toBe(navigation);
    await user.keyboard('{Enter}');
    expect(onSelect).toHaveBeenCalledWith(syntheticPeople[0]!.id);
    await user.click(screen.getByRole('button', { name: 'Log a connection' }));
    expect(onSelect).toHaveBeenCalledOnce();
  });

  it('shows every existing category badge before the right-aligned connection detail', () => {
    const person = {
      ...syntheticPeople[0]!,
      displayName: 'Alexandria Brooks-Williams'
    };
    render(
      <PeopleCard
        person={person}
        classifications={[
          { id: 'marriage', label: 'Marriage' },
          { id: 'parenting', label: 'Parenting' },
          { id: 'friends', label: 'Friends' }
        ]}
        score={0}
        connectionRecency={{ date: '2026-09-28', label: '3 wk ago' }}
        onSelect={vi.fn()}
      />
    );
    const identity = screen.getByRole('button', { name: 'Open profile for Alexandria Brooks-Williams' });
    const connectionDetail = identity.querySelector<HTMLElement>('.people-card__connection-detail')!;
    expect(within(connectionDetail).getByText('Connected')).toBeTruthy();
    expect(within(connectionDetail).getByText('3 wk ago').getAttribute('datetime')).toBe('2026-09-28');
    expect(connectionDetail.querySelector('.people-card__connection-icon')?.getAttribute('aria-hidden')).toBe('true');
    expect(within(identity).getByText('Alexandria')).toBeTruthy();
    const zeroScore = within(identity).getByRole('img', { name: 'Person Health 0' });
    expect(zeroScore.textContent).toBe('0');
    expect(zeroScore.classList.contains('red')).toBe(true);
    expect(within(identity).queryByText('Score unavailable')).toBeNull();
    expect(within(identity).queryByText('No connections yet')).toBeNull();
    const relationshipGroup = within(identity).getByRole('group', {
      name: 'Alexandria Brooks-Williams relationship group'
    });
    expect(relationshipGroup.textContent).toBe('MarriageParentingFriends');
    expect(relationshipGroup.children).toHaveLength(3);
    const metaRow = identity.querySelector('.people-card__meta-row');
    expect(metaRow?.contains(relationshipGroup)).toBe(true);
    expect(metaRow?.contains(connectionDetail)).toBe(true);
    expect(relationshipGroup.compareDocumentPosition(connectionDetail) & Node.DOCUMENT_POSITION_FOLLOWING)
      .toBeTruthy();
    expect(within(connectionDetail).getByText('3 wk ago').previousElementSibling?.textContent).toBe('Connected');
    expect(within(connectionDetail).getByText('3 wk ago').classList.contains('people-card__connection-time')).toBe(true);
    expect(relationshipGroup.classList.contains('people-card__classifications')).toBe(true);
  });

  it('shows a quiet unavailable score and omits empty connection rows', () => {
    render(
      <PeopleCard
        person={{ ...syntheticPeople[0]!, displayName: 'Alexandria Brooks-Williams' }}
        classifications={[{ id: 'friends', label: 'Friends' }]}
        score={null}
        onSelect={vi.fn()}
      />
    );
    const identity = screen.getByRole('button', { name: 'Open profile for Alexandria Brooks-Williams' });
    expect(within(identity).queryByText('Score unavailable')).toBeNull();
    expect(within(identity).queryByText('No connections yet')).toBeNull();
    const unavailableScore = within(identity).getByRole('img', { name: 'Person Health unavailable' });
    expect(unavailableScore.textContent).toBe('—');
    expect(unavailableScore.classList.contains('neutral')).toBe(true);
    expect(identity.querySelector('.people-card__score.category-health-badge')).toBeTruthy();
    expect(identity.querySelector('.people-card__health')).toBeNull();
    expect(identity.querySelector('.people-card__connection-detail')).toBeNull();
    expect(identity.querySelector('.people-card__connection-block')).toBeNull();
    const metaRow = identity.querySelector('.people-card__meta-row');
    expect(metaRow?.querySelector('.people-card__classifications')).toBeTruthy();
    expect(metaRow?.querySelector('.people-card__connection-detail')).toBeNull();
  });

  it('uses the shared whole-number score in the Person badge and accessible label', () => {
    render(
      <PeopleCard
        person={syntheticPeople[0]!}
        classifications={[]}
        score={99.6}
        onSelect={vi.fn()}
      />
    );
    const identity = screen.getByRole('button', { name: `Open profile for ${syntheticPeople[0]!.displayName}` });
    const score = within(identity).getByRole('img', { name: 'Person Health 99' });
    expect(score.textContent).toBe('99');
  });

  it('uses the latest valid, non-deleted connection date in People cards, ignoring edit timestamps', () => {
    const onOpenPerson = vi.fn();
    const friendships = {
      ...createFriendshipData(),
      connections: [
        {
          id: 'older',
          type: 'text' as const,
          date: '2025-01-01',
          participantIds: ['sample-person-avery' as PersonId],
          createdAt: '2025-02-27',
          updatedAt: '2025-02-28'
        },
        {
          id: 'edited-latest',
          type: 'call' as const,
          date: '2025-02-25',
          participantIds: ['sample-person-avery' as PersonId],
          createdAt: '2025-02-01',
          updatedAt: '2025-02-28'
        },
        {
          id: 'invalid-date',
          type: 'text' as const,
          date: '2025-99-99',
          participantIds: ['sample-person-avery' as PersonId]
        },
        {
          id: 'soft-deleted',
          type: 'text' as const,
          date: '2025-02-27',
          participantIds: ['sample-person-avery' as PersonId],
          deletedAt: '2025-02-28'
        },
        {
          id: 'another-person',
          type: 'text' as const,
          date: '2025-02-27',
          participantIds: ['sample-person-morgan' as PersonId]
        }
      ]
    };
    render(
      <PeopleView
        groups={createPersonPickerGroups()}
        friendships={friendships}
        today="2025-02-28"
        onOpenPerson={onOpenPerson}
      />
    );

    const avery = screen.getByRole('button', { name: 'Open profile for Avery Brooks' });
    expect(within(avery).getByText('Connected')).toBeTruthy();
    expect(within(avery).getByText('3 days ago').getAttribute('datetime')).toBe('2025-02-25');
    const morgan = screen.getByRole('button', { name: 'Open profile for Morgan Reed' });
    expect(within(morgan).getByText('Connected')).toBeTruthy();
    expect(within(morgan).getByText('Yesterday').getAttribute('datetime')).toBe('2025-02-27');
  });

  it('renders only supported People details and filters by explicit classifications', async () => {
    const user = userEvent.setup();
    const openPerson = vi.fn();
    render(
      <PeopleView
        groups={createPersonPickerGroups()}
        friendships={createFriendshipData()}
        today="2025-02-28"
        healthScores={new Map([
          ['sample-person-avery', 35],
          ['sample-person-morgan', 0]
        ])}
        personDetails={[{
          personId: 'sample-person-avery',
          relationshipLabel: 'Sister',
          birthday: { monthDay: '02-29', year: 74 }
        }]}
        onOpenPerson={openPerson}
      />
    );

    expect(screen.getAllByRole('button', { name: /^Open profile for/ })).toHaveLength(3);
    expect(screen.getByRole('button', { name: 'Marriage' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Parenting' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Friends' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('button', { name: 'All' })).toBeNull();
    const avery = screen.getByRole('button', { name: 'Open profile for Avery Brooks' });
    const averyGroup = within(avery).getByRole('group', { name: 'Avery Brooks relationship group' });
    expect(averyGroup.textContent).toBe('Marriage');
    expect(averyGroup.children).toHaveLength(1);
    expect(within(avery).getByRole('img', { name: 'Person Health 35' }).textContent).toBe('35');
    expect(within(avery).queryByText('Score unavailable')).toBeNull();
    expect(within(avery).queryByText('No connections yet')).toBeNull();
    expect(within(avery).queryByText('Needs attention')).toBeNull();
    expect(within(avery).getByText('Mar 1')).toBeTruthy();
    expect(within(avery).queryByText(/^Age/)).toBeNull();
    await user.click(avery);
    expect(openPerson).toHaveBeenCalledWith('sample-person-avery');

    await user.click(screen.getByRole('button', { name: 'Marriage' }));
    await user.click(screen.getByRole('button', { name: 'Parenting' }));
    await user.click(screen.getByRole('button', { name: 'Friends' }));
    expect(screen.getByText('Select a group to show people.')).toBeTruthy();
    expect(screen.queryAllByRole('button', { name: /^Open profile for/ })).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Marriage' }));
    expect(screen.getAllByRole('button', { name: /^Open profile for/ })).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Open profile for Jordan Bell' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Open profile for Avery Brooks' })
      .querySelector('.people-card__score')?.textContent).toBe('35');
    expect(screen.getByRole('button', { name: 'Open profile for Morgan Reed' })
      .querySelector('.people-card__score')?.textContent).toBe('0');
  });

  it('opens the shared People list with the Friends classification selected', () => {
    const groups = setPersonGroupMembership(
      createPersonPickerGroups(),
      'friends',
      'sample-person-morgan',
      true
    );
    render(
      <PeopleView
        groups={groups}
        friendships={createFriendshipData()}
        today="2026-10-21"
        initialFilters={['friends']}
        onOpenPerson={vi.fn()}
      />
    );

    expect(screen.getByRole('button', { name: 'Friends' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getAllByRole('button', { name: /^Open profile for/ })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Open profile for Morgan Reed' })).toBeTruthy();
  });

  it('renders the assigned group only when all relationship filter options are available', () => {
    const person = { id: 'synthetic-person-amy', displayName: 'Amy Sample' };
    const groups = createPersonPickerGroups().map(group => ({
      ...group,
      memberIds: group.id === 'marriage' ? [person.id] : []
    }));
    render(
      <PeopleView
        people={[person]}
        groups={groups}
        friendships={createFriendshipData()}
        today="2026-10-21"
        onOpenPerson={vi.fn()}
      />
    );
    const card = screen.getByRole('button', { name: 'Open profile for Amy Sample' });
    const relationshipGroup = within(card).getByRole('group', { name: 'Amy Sample relationship group' });
    expect(relationshipGroup.textContent).toBe('Marriage');
    expect(relationshipGroup.children).toHaveLength(1);
  });

  it('uses the assigned relationship group on Friendship cards regardless of linked Rhythm categories', async () => {
    const user = userEvent.setup();
    const groups = setPersonGroupMembership(
      setPersonGroupMembership(createPersonPickerGroups(), 'marriage', 'sample-person-avery', false),
      'friends',
      'sample-person-avery',
      true
    );
    const linkedRhythm: RhythmPreview = {
      id: 'synthetic-multi-category-rhythm',
      title: 'Multi-category connection',
      automation: 'manual',
      status: 'Not confirmed',
      categoryIds: ['faith', 'marriage', 'parenting', 'health', 'friendships'],
      personIds: ['sample-person-avery']
    };
    render(
      <FriendshipsHarness
        initialGroups={groups}
        rhythms={[linkedRhythm]}
        initialData={{
          ...createFriendshipData(),
          connections: [{
            id: 'avery-recent',
            type: 'call',
            date: '2026-10-18',
            participantIds: ['sample-person-avery']
          }]
        }}
        healthScores={new Map([['sample-person-avery', 35]])}
        personDetails={[{
          personId: 'sample-person-avery',
          relationshipLabel: 'A lifelong friend',
          birthday: { monthDay: '10-22' }
        }]}
      />
    );
    await user.click(screen.getByRole('tab', { name: 'Friends' }));
    const row = screen.getByRole('article').closest('.friendships-friend-row');
    expect(row).toBeTruthy();
    expect(within(row as HTMLElement).getByText('A lifelong friend')).toBeTruthy();
    expect(within(row as HTMLElement).getByText('Oct 22')).toBeTruthy();
    expect(within(row as HTMLElement).getByText('Avery')).toBeTruthy();
    expect(within(row as HTMLElement).getByText('Connected')).toBeTruthy();
    expect(within(row as HTMLElement).getByText('3 days ago').getAttribute('datetime')).toBe('2026-10-18');
    expect(within(row as HTMLElement).queryByText('Avery Brooks')).toBeNull();
    expect(within(row as HTMLElement).queryByText('Score unavailable')).toBeNull();
    expect(within(row as HTMLElement).queryByText('No connections yet')).toBeNull();
    expect(within(row as HTMLElement).getByRole('img', { name: 'Person Health 35' }).textContent).toBe('35');
    const relationshipGroup = within(row as HTMLElement).getByRole('group', {
      name: 'Avery Brooks relationship group'
    });
    expect(relationshipGroup.textContent).toBe('Friends');
    expect(relationshipGroup.children).toHaveLength(1);
  });

  it('projects People friend categorization into Friends while preserving cadence and shared history', async () => {
    const user = userEvent.setup();
    const initialData = addOrUpdateConnection(
      setFriendCadence(createFriendshipData(), 'sample-person-morgan', 'weekly', '2026-10-01'),
      {
        id: 'preserved-shared-event',
        type: 'call',
        date: '2026-10-10',
        participantIds: ['sample-person-morgan', 'sample-person-avery']
      }
    );
    function IntegratedHarness() {
      const peopleGroups = setPersonGroupMembership(
        createPersonPickerGroups(),
        'friends',
        'sample-person-morgan',
        true
      );
      const [data, setData] = useState(initialData);
      return (
        <>
          <FriendshipsView
            data={data}
            peopleGroups={peopleGroups}
            today="2026-10-21"
            rhythms={[]}
            archivedRhythms={[]}
            foundations={foundationCatalogue}
            onHome={vi.fn()}
            rhythmScores={new Map()}
            completedRhythms={new Set()}
            undoableRhythms={new Set()}
            onChange={setData}
            onAddRhythm={vi.fn()}
            onEditRhythm={vi.fn()}
            onRhythmHistory={vi.fn()}
            onTend={vi.fn()}
            onUndo={vi.fn()}
            onPersonSelect={vi.fn()}
            onGoToPeople={vi.fn()}
            onRestoreRhythm={vi.fn()}
            onOpenFoundation={vi.fn()}
            onOpenCategory={vi.fn()}
          />
        </>
      );
    }

    render(<IntegratedHarness />);
    await user.click(screen.getByRole('tab', { name: 'Friends' }));
    const morganProfileLink = screen.getByRole('button', { name: 'Open profile for Morgan Reed' });
    const morganCard = morganProfileLink.closest('article');
    expect(morganCard).toBeTruthy();
    expect(morganCard!.querySelector('.people-card__menu')).toBeNull();
    expect(within(morganCard as HTMLElement).getByRole('combobox', { name: 'Connection cadence: Weekly' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'View connections (1)' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'View connections (1)' }));
    const history = screen.getByRole('dialog', { name: 'Morgan Reed · connection history' });
    expect(within(history).getByText('Call')).toBeTruthy();
  });

  it('keeps the empty states distinct and implements accessible tab keyboard navigation', async () => {
    const user = userEvent.setup();
    const onPersonSelect = vi.fn();
    const onGoToPeople = vi.fn();
    render(
      <FriendshipsHarness
        initialGroups={createPersonPickerGroups()}
        onPersonSelect={onPersonSelect}
        onGoToPeople={onGoToPeople}
      />
    );
    const todayTab = screen.getByRole('tab', { name: 'Today' });
    const friendsTab = screen.getByRole('tab', { name: 'Friends' });

    expect(todayTab.getAttribute('aria-selected')).toBe('true');
    expect(todayTab.getAttribute('tabindex')).toBe('0');
    expect(within(screen.getByRole('tabpanel', { name: 'Today' })).getByText('No friends yet.')).toBeTruthy();

    await user.click(friendsTab);
    const friendsPanel = screen.getByRole('tabpanel', { name: 'Friends' });
    expect(within(friendsPanel).getByText('Add people and mark them as friends.')).toBeTruthy();
    await user.click(within(friendsPanel).getByRole('button', { name: 'Go to People' }));
    expect(onGoToPeople).toHaveBeenCalledOnce();

    expect(screen.getByRole('tab', { name: 'Friends' }).getAttribute('aria-selected')).toBe('true');

    todayTab.focus();
    await user.keyboard('{ArrowLeft}');
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Rhythms' }));
    expect(screen.getByRole('tab', { name: 'Rhythms' }).getAttribute('aria-selected')).toBe('true');
    await user.keyboard('{Home}');
    expect(document.activeElement).toBe(todayTab);
    expect(todayTab.getAttribute('aria-selected')).toBe('true');
    await user.keyboard('{End}');
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Rhythms' }));
  });

  it('shows compact local dates without inventing time or a date for malformed history', () => {
    const connections: FriendshipConnection[] = [
      {
        id: 'current-year',
        type: 'text',
        date: '2026-11-23',
        time: '10:15',
        participantIds: ['sample-person-morgan']
      },
      {
        id: 'prior-year',
        type: 'call',
        date: '2025-11-23',
        participantIds: ['sample-person-morgan']
      },
      {
        id: 'invalid-date',
        type: 'time-together',
        date: '2026-99-99',
        participantIds: ['sample-person-morgan']
      }
    ];
    render(<ConnectionHistoryList connections={connections} today="2026-12-01" onEdit={vi.fn()} />);

    const rows = screen.getAllByRole('button');
    expect(rows[0]?.getAttribute('aria-label')).toContain('Nov 23.');
    expect(rows[0]?.textContent).toContain('Nov 23');
    expect(rows[0]?.textContent).not.toContain('10:15');
    expect(rows[0]?.querySelector('time')?.getAttribute('datetime')).toBe('2026-11-23');
    expect(rows[1]?.textContent).toContain('Nov 23, 2025');
    expect(rows[1]?.querySelector('time')?.getAttribute('datetime')).toBe('2025-11-23');
    expect(rows[2]?.textContent).toContain('Date not recorded');
    expect(rows[2]?.querySelector('time')?.getAttribute('datetime')).toBeNull();
  });

  it('sets cadence, logs one shared connection for actual participants, and updates history and due status on edit/delete', async () => {
    const user = userEvent.setup();
    render(<FriendshipsHarness />);

    await user.click(screen.getByRole('tab', { name: 'Friends' }));
    await user.click(screen.getByRole('combobox', { name: 'Connection cadence: No cadence' }));
    await user.click(within(screen.getByRole('listbox', { name: 'Connection cadence' })).getByRole('option', { name: 'Weekly' }));

    await user.click(screen.getByRole('button', { name: 'Call Morgan Reed' }));
    const editor = screen.getByRole('dialog', { name: 'Log connection' });
    expect(editor.classList.contains('dialog--phone-fullscreen')).toBe(true);
    expect(within(editor).getByRole('combobox', { name: 'Connection type: Call' })).toBeTruthy();
    await user.type(within(editor).getByLabelText('Time (optional)'), '10:15');
    await user.type(within(editor).getByLabelText('Notes (optional)'), 'Talked about the weekend.');
    const peopleRow = within(editor).getByRole('button', { name: 'Choose people, Morgan Reed' });
    await user.click(peopleRow);
    const peoplePicker = screen.getByRole('dialog', { name: 'Choose people' });
    await user.click(within(peoplePicker).getByRole('button', { name: 'Avery Brooks' }));
    await user.click(within(peoplePicker).getByRole('button', { name: 'Done' }));
    expect(document.activeElement).toBe(peopleRow);
    expect(within(editor).getByRole('button', {
      name: 'Choose people, Avery Brooks and Morgan Reed'
    })).toBeTruthy();
    await user.click(within(editor).getByRole('button', { name: 'Save connection' }));

    await user.click(screen.getByRole('button', { name: 'View connections (1)' }));
    const history = screen.getByRole('dialog', { name: 'Morgan Reed · connection history' });
    const connectionRow = within(history).getByRole('button', { name: /^Call, Manual connection,/ });
    expect(within(connectionRow).getByText('Call')).toBeTruthy();
    expect(within(connectionRow).getByText('Manual')).toBeTruthy();
    expect(within(connectionRow).queryByText('Talked about the weekend.')).toBeNull();
    expect(within(connectionRow).queryByText('10:15 AM')).toBeNull();
    expect(within(connectionRow).getByText('Oct 21')).toBeTruthy();
    expect(connectionRow.querySelector('.friendships-connection-row__check')?.textContent).toBe('✓');
    expect(connectionRow.querySelector('.friendships-connection-row__check')?.classList.contains(
      'friendships-connection-row__check--manual'
    )).toBe(true);
    expect(connectionRow.querySelector('.friendships-connection-row__timestamp')).toBeTruthy();
    expect(connectionRow.querySelector('.friendships-connection-row__calendar-icon')).toBeTruthy();
    expect(within(connectionRow).queryByText('Avery')).toBeNull();
    expect(within(connectionRow).queryByText('Morgan')).toBeNull();
    expect(within(connectionRow).queryByRole('button')).toBeNull();
    expect(within(history).queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(within(history).queryByRole('button', { name: 'Delete' })).toBeNull();
    connectionRow.focus();
    await user.keyboard('{Enter}');
    const details = screen.getByRole('dialog', { name: 'Connection details' });
    expect(within(details).getByRole('button', { name: 'Close connection editor' })).toBeTruthy();
    expect((within(details).getByLabelText('Notes (optional)') as HTMLTextAreaElement).value)
      .toBe('Talked about the weekend.');
    expect(within(details).getByText('25 / 4,000 characters')).toBeTruthy();
    await user.click(within(details).getByRole('button', { name: 'Cancel' }));
    expect(document.activeElement).toBe(connectionRow);
    connectionRow.focus();
    await user.keyboard('{Enter}');
    const edit = screen.getByRole('dialog', { name: 'Connection details' });
    const editPeopleRow = within(edit).getByRole('button', {
      name: 'Choose people, Avery Brooks and Morgan Reed'
    });
    await user.click(editPeopleRow);
    const editPeoplePicker = screen.getByRole('dialog', { name: 'Choose people' });
    expect(within(editPeoplePicker).getByRole('button', { name: 'Avery Brooks' }).getAttribute('aria-pressed'))
      .toBe('true');
    expect(within(editPeoplePicker).getByRole('button', { name: 'Morgan Reed' }).getAttribute('aria-pressed'))
      .toBe('true');
    await user.click(within(editPeoplePicker).getByRole('button', { name: 'Avery Brooks' }));
    await user.click(within(editPeoplePicker).getByRole('button', { name: 'Done' }));
    expect(document.activeElement).toBe(editPeopleRow);
    await user.clear(within(edit).getByLabelText('Date'));
    await user.type(within(edit).getByLabelText('Date'), '2026-10-14');
    await user.clear(within(edit).getByLabelText('Time (optional)'));
    await user.clear(within(edit).getByLabelText('Notes (optional)'));
    await user.click(within(edit).getByRole('button', { name: 'Save changes' }));
    expect(document.activeElement).toBe(connectionRow);
    const updatedRow = within(history).getByRole('button', {
      name: /^Call, Manual connection, Oct 14/
    });
    expect(within(updatedRow).getByText('Call')).toBeTruthy();
    expect(within(updatedRow).getByText('Manual')).toBeTruthy();
    expect(within(updatedRow).getByText('Oct 14')).toBeTruthy();
    expect(within(updatedRow).queryByText('Talked about the weekend.')).toBeNull();
    expect(within(history).queryByText('Talked about the weekend.')).toBeNull();
    expect(within(history).queryByText('10:15 AM')).toBeNull();

    await user.click(within(history).getByRole('button', { name: 'Close connection history' }));
    await user.click(screen.getByRole('tab', { name: 'Today' }));
    expect(within(screen.getByRole('tabpanel', { name: 'Today' })).getByText('Last connected Oct 14')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Log connection' })).toBeTruthy();
    await user.click(screen.getByRole('tab', { name: 'Friends' }));
    await user.click(screen.getByRole('button', { name: 'View connections (1)' }));
    const historyAfterEdit = screen.getByRole('dialog', { name: 'Morgan Reed · connection history' });
    await user.click(within(historyAfterEdit).getByRole('button', {
      name: /^Call, Manual connection,/
    }));
    const deleteEditor = screen.getByRole('dialog', { name: 'Connection details' });
    await user.click(within(deleteEditor).getByRole('button', { name: 'Delete connection' }));
    let confirmation = screen.getByRole('alertdialog');
    await user.click(within(confirmation).getByRole('button', { name: 'Cancel' }));
    expect(document.activeElement).toBe(within(deleteEditor).getByRole('button', { name: 'Delete connection' }));
    await user.click(within(deleteEditor).getByRole('button', { name: 'Delete connection' }));
    confirmation = screen.getByRole('alertdialog');
    await user.click(within(confirmation).getByRole('button', { name: 'Delete connection' }));
    expect(within(historyAfterEdit).queryByRole('button', {
      name: /^Call, Manual connection,/
    })).toBeNull();
    expect(document.activeElement).toBe(within(historyAfterEdit).getByRole('button', { name: 'Close connection history' }));
    expect(within(historyAfterEdit).getByText('No connections yet.')).toBeTruthy();
    await user.click(within(historyAfterEdit).getByRole('button', { name: 'Close connection history' }));
    await user.click(screen.getByRole('tab', { name: 'Today' }));
    expect(screen.getByText('You’re caught up.')).toBeTruthy();
  });

  it('cancels or escapes the editor without creating a connection and restores opener focus', async () => {
    const user = userEvent.setup();
    render(<FriendshipsHarness />);
    await user.click(screen.getByRole('tab', { name: 'Friends' }));
    const opener = screen.getByRole('button', { name: 'Text Morgan Reed' });

    await user.click(opener);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog', { name: 'Log connection' })).toBeNull();
    expect(document.activeElement).toBe(opener);
    expect(screen.getByRole('button', { name: 'View connections' })).toBeTruthy();

    await user.click(opener);
    const dialog = screen.getByRole('dialog', { name: 'Log connection' });
    fireEvent(dialog, new Event('cancel', { bubbles: false, cancelable: true }));
    expect(screen.queryByRole('dialog', { name: 'Log connection' })).toBeNull();
    expect(document.activeElement).toBe(opener);
    expect(screen.getByRole('button', { name: 'View connections' })).toBeTruthy();
  });

  it('opens each quick connection action as an uncommitted draft with only that friend preselected', async () => {
    const user = userEvent.setup();
    render(<FriendshipsHarness />);
    await user.click(screen.getByRole('tab', { name: 'Friends' }));

    for (const label of ['Text', 'Call', 'Time Together']) {
      const opener = screen.getByRole('button', { name: `${label} Morgan Reed` });
      await user.click(opener);
      const dialog = screen.getByRole('dialog', { name: 'Log connection' });
      expect(within(dialog).getByRole('combobox', { name: `Connection type: ${label}` })).toBeTruthy();
      const peopleRow = within(dialog).getByRole('button', { name: 'Choose people, Morgan Reed' });
      await user.click(peopleRow);
      const picker = screen.getByRole('dialog', { name: 'Choose people' });
      expect(within(picker).getByRole('button', { name: 'Morgan Reed' }).getAttribute('aria-pressed'))
        .toBe('true');
      expect(within(picker).getByRole('button', { name: 'Avery Brooks' }).getAttribute('aria-pressed'))
        .toBe('false');
      await user.click(within(picker).getByRole('button', { name: 'Cancel' }));
      expect(document.activeElement).toBe(peopleRow);
      await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
      expect(document.activeElement).toBe(opener);
      expect(screen.getByRole('button', { name: 'View connections' })).toBeTruthy();
    }
  });

  it('keeps an invalid connection draft open and creates no event until participants are selected', async () => {
    const user = userEvent.setup();
    render(<FriendshipsHarness />);
    await user.click(screen.getByRole('tab', { name: 'Friends' }));
    const opener = screen.getByRole('button', { name: 'Text Morgan Reed' });
    await user.click(opener);
    const dialog = screen.getByRole('dialog', { name: 'Log connection' });
    const peopleRow = within(dialog).getByRole('button', { name: 'Choose people, Morgan Reed' });
    await user.click(peopleRow);
    const picker = screen.getByRole('dialog', { name: 'Choose people' });
    await user.click(within(picker).getByRole('button', { name: 'Morgan Reed' }));
    await user.click(within(picker).getByRole('button', { name: 'Done' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save connection' }));
    expect(within(dialog).getByRole('alert').textContent).toContain('Choose at least one participant.');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(document.activeElement).toBe(opener);
    expect(screen.getByRole('button', { name: 'View connections' })).toBeTruthy();
  });

  it('offers the full cadence set and clears cadence without removing connection history', async () => {
    const user = userEvent.setup();
    const initialData = addOrUpdateConnection(
      setFriendCadence(createFriendshipData(), 'sample-person-morgan', 'weekly', '2026-10-01'),
      {
        id: 'cadence-preserves-history',
        type: 'text',
        date: '2026-10-10',
        participantIds: ['sample-person-morgan']
      }
    );
    render(<FriendshipsHarness initialData={initialData} />);
    await user.click(screen.getByRole('tab', { name: 'Friends' }));

    const cadenceButton = screen.getByRole('combobox', { name: 'Connection cadence: Weekly' });
    await user.click(cadenceButton);
    const listbox = screen.getByRole('listbox', { name: 'Connection cadence' });
    for (const label of ['No cadence', 'Daily', 'Twice weekly', 'Weekly', 'Every 2 weeks', 'Monthly']) {
      expect(within(listbox).getByRole('option', { name: label })).toBeTruthy();
    }
    await user.click(within(listbox).getByRole('option', { name: 'Monthly' }));
    expect(document.activeElement).toBe(cadenceButton);
    await user.click(cadenceButton);
    await user.click(within(screen.getByRole('listbox', { name: 'Connection cadence' })).getByRole('option', { name: 'No cadence' }));

    expect(screen.getByRole('combobox', { name: 'Connection cadence: No cadence' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'View connections (1)' }));
    const history = screen.getByRole('dialog', { name: 'Morgan Reed · connection history' });
    expect(within(history).getByText('Text')).toBeTruthy();
  });

  it('shows unmet Twice weekly progress in the attention list without a due-date claim', () => {
    const data = setFriendCadence(createFriendshipData(), 'sample-person-morgan', 'twice-weekly', '2026-10-19');
    render(<FriendshipsHarness
      initialData={data}
      initialGroups={setPersonGroupMembership(createPersonPickerGroups(), 'friends', 'sample-person-morgan', true)}
    />);
    expect(screen.getByText('0 of 2 days this week')).toBeTruthy();
    expect(screen.queryByText(/overdue|next due/i)).toBeNull();
  });

  it('moves focus to the selected tab when saving removes the due-row opener', async () => {
    const user = userEvent.setup();
    const initialData = setFriendCadence(
      createFriendshipData(),
      'sample-person-morgan',
      'daily',
      '2026-10-19'
    );
    render(<FriendshipsHarness
      initialData={initialData}
      initialGroups={setPersonGroupMembership(createPersonPickerGroups(), 'friends', 'sample-person-morgan', true)}
    />);
    const opener = screen.getByRole('button', { name: 'Log connection' });
    await user.click(opener);
    const editor = screen.getByRole('dialog', { name: 'Log connection' });
    await user.click(within(editor).getByRole('button', { name: 'Save connection' }));

    expect(screen.getByText('You’re caught up.')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Today' }));
  });

  it('keeps active Friendship Rhythms in the shared card flow', async () => {
    const user = userEvent.setup();
    const addRhythm = vi.fn();
    const editRhythm = vi.fn();
    const rhythmHistory = vi.fn();
    const tend = vi.fn();
    const restoreRhythm = vi.fn();
    const groups = setPersonGroupMembership(createPersonPickerGroups(), 'friends', 'sample-person-morgan', true);
    const rhythm: RhythmPreview = {
      id: 'user-rhythm-77777777-7777-4777-8777-777777777777',
      title: 'Monthly breakfast',
      description: 'Share breakfast and conversation.',
      automation: 'manual',
      status: 'Not confirmed',
      cadence: 'Monthly',
      categoryIds: ['friendships', 'marriage'],
      primaryFoundationId: 'marriage-connection',
      personIds: ['sample-person-morgan']
    };
    const archivedRhythm: RhythmPreview = {
      ...rhythm,
      id: 'user-rhythm-88888888-8888-4888-8888-888888888888',
      title: 'Archived breakfast'
    };
    function RhythmHarness() {
      return (
        <FriendshipsView
          data={createFriendshipData()}
          peopleGroups={groups}
          today="2026-10-21"
          rhythms={[rhythm]}
          archivedRhythms={[archivedRhythm]}
          foundations={foundationCatalogue}
          onHome={vi.fn()}
          rhythmScores={new Map([[rhythm.id, zeroHealthScore]])}
          completedRhythms={new Set()}
          undoableRhythms={new Set()}
          onChange={vi.fn()}
          onAddRhythm={addRhythm}
          onEditRhythm={editRhythm}
          onRhythmHistory={rhythmHistory}
          onTend={tend}
          onUndo={vi.fn()}
          onPersonSelect={vi.fn()}
          onGoToPeople={vi.fn()}
          onRestoreRhythm={restoreRhythm}
          onOpenFoundation={vi.fn()}
          onOpenCategory={vi.fn()}
        />
      );
    }

    render(<RhythmHarness />);
    await user.click(screen.getByRole('tab', { name: 'Rhythms' }));
    expect(screen.getByText('Monthly breakfast')).toBeTruthy();
    expect(screen.getByText('Share breakfast and conversation.')).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Associations for Monthly breakfast' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open synthetic profile for Morgan Reed' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Marriage/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'View scores and history for Monthly breakfast, Health 0 out of 100' }).textContent).toContain('0');
    expect(screen.getByText('Not yet')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tend Monthly breakfast' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Add Rhythm' }));
    expect(addRhythm).toHaveBeenCalledOnce();
    expect(screen.queryByText('No active Rhythms yet.')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit Monthly breakfast' })).toBeNull();
    expect(editRhythm).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Tend Monthly breakfast' }));
    expect(tend).toHaveBeenCalledWith(rhythm.id, expect.anything());
    await user.click(screen.getByRole('button', { name: 'View scores and history for Monthly breakfast, Health 0 out of 100' }));
    expect(rhythmHistory).toHaveBeenCalledWith(rhythm.id, expect.anything());
    await user.click(screen.getByRole('button', { name: 'Archived rhythms (1)' }));
    const archiveDialog = screen.getByRole('dialog', { name: 'Archived rhythms' });
    await user.click(within(archiveDialog).getByRole('button', { name: 'Restore rhythm Archived breakfast' }));
    expect(restoreRhythm).toHaveBeenCalledWith(archivedRhythm.id);
  });
});
