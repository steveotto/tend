import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PeopleView } from '../src/components/PeopleView.tsx';
import { CategoryAvailabilityProvider } from '../src/components/CategoryAvailabilityContext.tsx';
import { defaultCategoryPreferences } from '../src/domain/category-availability.ts';
import { createEmptyPreviewData } from '../src/domain/preview-state.ts';
import {
  createPersonPickerGroups,
  setPersonGroupMembership,
  syntheticPeople
} from '../src/domain/preview-data.ts';

describe('PeopleView', () => {
  afterEach(cleanup);

  it('shows first names and an accessible zero Health score while retaining full-name navigation', () => {
    const person = {
      ...syntheticPeople[0]!,
      displayName: 'Alexandria Brooks-Williams'
    };
    const groups = createPersonPickerGroups().map(group => ({
      ...group,
      memberIds: group.id === 'marriage' ? [person.id] : []
    }));
    const onOpenPerson = vi.fn();
    render(
      <PeopleView
        people={[person]}
        groups={groups}
        friendships={createEmptyPreviewData().friendships}
        today="2026-10-19"
        healthScores={new Map([[person.id, 0]])}
        onOpenPerson={onOpenPerson}
      />
    );

    const profileButton = screen.getByRole('button', {
      name: 'Open profile for Alexandria Brooks-Williams'
    });
    expect(within(profileButton).getByText('Alexandria')).toBeTruthy();
    expect(within(profileButton).queryByText(person.displayName)).toBeNull();
    expect(within(profileButton).getByRole('img', { name: 'Person Health 0' }).textContent).toBe('0');

    fireEvent.click(profileButton);
    expect(onOpenPerson).toHaveBeenCalledExactlyOnceWith(person.id);
  });

  it('keeps relationship filters in one row, preserves Dating access, and places Add person below them', async () => {
    const user = userEvent.setup();
    const people = [...syntheticPeople];
    const groups = setPersonGroupMembership(
      createPersonPickerGroups(),
      'dating',
      'sample-person-jordan',
      true
    );
    const onFilterChange = vi.fn();
    render(
      <CategoryAvailabilityProvider preferences={{
        ...defaultCategoryPreferences,
        marriage: false,
        dating: true
      }}>
        <PeopleView
          people={people}
          groups={groups}
          friendships={createEmptyPreviewData().friendships}
          today="2026-10-19"
          initialFilter="marriage"
          onFilterChange={onFilterChange}
          onOpenPerson={vi.fn()}
          onCreatePerson={() => null}
        />
      </CategoryAvailabilityProvider>
    );

    const heading = screen.getByRole('heading', { name: 'People' });
    expect(heading.tagName).toBe('H2');
    expect(heading.parentElement?.classList.contains('dashboard-greeting')).toBe(true);
    const filters = screen.getByRole('group', { name: 'Filter People by classification' });
    expect(within(filters).queryByRole('button', { name: 'All' })).toBeNull();
    expect(Array.from(filters.querySelectorAll('button'), button => button.textContent?.trim()))
      .toEqual(['Marriage', 'Parenting', 'Friends', 'Dating']);
    const addPerson = screen.getByRole('button', { name: 'Add person' });
    const peopleList = document.querySelector('.people-view__list');
    expect(peopleList).not.toBeNull();
    expect(Boolean(filters.compareDocumentPosition(addPerson) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    expect(Boolean(addPerson.compareDocumentPosition(peopleList!) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);

    await user.click(within(filters).getByRole('button', { name: 'Dating' }));
    expect(within(filters).getByRole('button', { name: 'Dating' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getAllByRole('button', { name: /^Open profile for/ })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Open profile for Jordan Bell' })).toBeTruthy();
    expect(onFilterChange).toHaveBeenCalledExactlyOnceWith('dating');
  });
});
