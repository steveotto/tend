import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PersonBadgeList } from '../src/components/PersonBadge.tsx';
import { PersonLinkIcon } from '../src/components/PersonLinkIcon.tsx';
import { RhythmDetailsDialog } from '../src/components/RhythmDetailsDialog.tsx';
import { RhythmCard } from '../src/components/Cards.tsx';
import connectionSvg from '../src/assets/tend-approved-icons/foundations/connection.svg?raw';
import { syntheticPeople, todayRhythms } from '../src/domain/preview-data.ts';
import type { RhythmPreview } from '../src/domain/preview-data.ts';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function peopleForCount(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    ...syntheticPeople[index % syntheticPeople.length]!,
    id: `sample-person-overflow-${index + 1}`,
    displayName: `${syntheticPeople[index % syntheticPeople.length]!.displayName} ${index + 1}`
  }));
}

describe('shared people badge overflow', () => {
  it('renders the registered Connection foundation geometry inline with currentColor', () => {
    const { container } = render(<PersonLinkIcon />);
    const renderedSvg = container.querySelector('svg');
    const sourceSvg = new DOMParser()
      .parseFromString(connectionSvg, 'image/svg+xml')
      .documentElement;
    expect(renderedSvg).toBeTruthy();
    expect(renderedSvg?.getAttribute('viewBox')).toBe('0 0 64 64');
    expect(renderedSvg?.getAttribute('fill')).toBe('none');
    expect(renderedSvg?.getAttribute('stroke')).toBe('currentColor');
    expect(renderedSvg?.getAttribute('stroke-width')).toBe('5');
    expect(renderedSvg?.getAttribute('stroke-linecap')).toBe('round');
    expect(renderedSvg?.getAttribute('stroke-linejoin')).toBe('round');
    expect(renderedSvg?.getAttribute('aria-hidden')).toBe('true');
    expect(renderedSvg?.getAttribute('focusable')).toBe('false');
    const shapeAttributes = (element: Element) => [...element.attributes]
      .map(attribute => [attribute.name, attribute.value])
      .sort(([left], [right]) => left!.localeCompare(right!));
    expect([...renderedSvg!.children].map(element => [
      element.tagName.toLowerCase(),
      shapeAttributes(element)
    ])).toEqual([...sourceSvg.children].map(element => [
      element.tagName.toLowerCase(),
      shapeAttributes(element)
    ]));
  });

  it('preserves the single-person name badge and shows multi-person assignments as ordered photos', () => {
    const onePerson = peopleForCount(1);
    const single = render(
      <PersonBadgeList people={onePerson} rhythmTitle="A shared Rhythm" onSelect={() => undefined} />
    );
    expect(screen.getByRole('button', { name: `Open synthetic profile for ${onePerson[0]!.displayName}` })
      .querySelector('.person-badge-name')?.textContent).toBe('Avery');
    single.unmount();

    const people = peopleForCount(3);
    render(<PersonBadgeList people={people} rhythmTitle="A shared Rhythm" onSelect={() => undefined} />);
    const personButtons = screen.getAllByRole('button', { name: /^Open synthetic profile/ });
    expect(personButtons).toHaveLength(3);
    expect(personButtons.map(button => button.getAttribute('data-person-id')))
      .toEqual(people.map(person => person.id));
    expect(personButtons.every(button => button.classList.contains('rhythm-person-badge--avatar-only'))).toBe(true);
    expect(personButtons.every(button => button.querySelector('.person-badge-name') === null)).toBe(true);
  });

  it('selects the maximum number of photos that fit and updates when the available width changes', () => {
    const people = peopleForCount(5);
    const { rerender } = render(
      <PersonBadgeList
        people={people}
        rhythmTitle="A shared Rhythm"
        onSelect={() => undefined}
        availableWidth={100}
      />
    );
    expect(screen.getAllByRole('button', { name: /^Open synthetic profile/ })).toHaveLength(1);
    expect(screen.getByRole('button', {
      name: 'Show 4 hidden people associated with A shared Rhythm'
    }).textContent).toBe('+4');

    rerender(
      <PersonBadgeList
        people={people}
        rhythmTitle="A shared Rhythm"
        onSelect={() => undefined}
        availableWidth={236}
      />
    );
    expect(screen.getAllByRole('button', { name: /^Open synthetic profile/ })).toHaveLength(5);
    expect(screen.queryByRole('button', { name: /hidden people associated/ })).toBeNull();
  });

  it('opens the hidden people list by keyboard, dismisses with Escape, restores focus, and selects a hidden person', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const people = peopleForCount(5);
    const list = (availableWidth: number) => (
      <PersonBadgeList
        people={people}
        rhythmTitle="A shared Rhythm"
        onSelect={onSelect}
        availableWidth={availableWidth}
      />
    );
    const { rerender } = render(list(100));
    let overflow = screen.getByRole('button', {
      name: 'Show 4 hidden people associated with A shared Rhythm'
    });
    overflow.focus();
    await user.keyboard('{Enter}');

    const popover = screen.getByRole('dialog', { name: 'Hidden people associated with A shared Rhythm' });
    const firstHiddenPerson = within(popover).getByRole('button', {
      name: `Open synthetic profile for ${people[1]!.displayName}`
    });
    expect(document.activeElement).toBe(firstHiddenPerson);
    expect(firstHiddenPerson.querySelector('.person-badge-avatar')).toBeTruthy();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Hidden people associated with A shared Rhythm' })).toBeNull();
    expect(document.activeElement).toBe(overflow);

    await user.keyboard('{Enter}');
    rerender(list(236));
    expect(screen.queryByRole('dialog', { name: 'Hidden people associated with A shared Rhythm' })).toBeNull();
    expect(document.activeElement).toBe(screen.getAllByRole('button', { name: /^Open synthetic profile/ })[0]);

    rerender(list(100));
    expect(screen.queryByRole('dialog', { name: 'Hidden people associated with A shared Rhythm' })).toBeNull();
    overflow = screen.getByRole('button', {
      name: 'Show 4 hidden people associated with A shared Rhythm'
    });
    overflow.focus();
    await user.keyboard('{Enter}');
    await user.click(screen.getByRole('button', {
      name: `Open synthetic profile for ${people[4]!.displayName}`
    }));
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(people[4]!.id);
    expect(screen.queryByRole('dialog', { name: 'Hidden people associated with A shared Rhythm' })).toBeNull();
  });

  it('keeps all assigned people visible when their measured row space is sufficient', () => {
    const people = peopleForCount(5);
    render(
      <PersonBadgeList
        people={people}
        rhythmTitle="Picker"
        onSelect={() => undefined}
        availableWidth={236}
      />
    );
    expect(screen.getAllByRole('button', { name: /^Open synthetic profile/ })).toHaveLength(5);
    expect(screen.queryByRole('button', { name: /hidden people associated/ })).toBeNull();
  });

  it('accounts for category icon width, gaps, and the narrow-row wrap fallback', () => {
    const people = peopleForCount(5);
    let rowWidth = 280;
    const rect = (width: number, height = 44): DOMRect => ({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: width,
      bottom: height,
      width,
      height,
      toJSON: () => ({})
    });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('today-rhythm-details__association-metadata-row')) {
        return rect(rowWidth);
      }
      if (this.classList.contains('today-rhythm-details__association-category-group')) {
        return rect(44);
      }
      if (this.classList.contains('rhythm-person-badge')
        || this.classList.contains('rhythm-person-badge-overflow')) {
        return rect(44);
      }
      if (this.classList.contains('rhythm-connection-indicator')) return rect(24, 24);
      return rect(0, 0);
    });

    const rhythm = {
      ...todayRhythms[0]!,
      categoryIds: ['faith', 'marriage'] as const,
      personIds: people.map(person => person.id)
    };
    const renderCard = (cardRhythm: RhythmPreview, assignedPeople = people) => (
      <RhythmCard
        rhythm={cardRhythm}
        variant="simple"
        people={assignedPeople}
        onPersonSelect={() => undefined}
        onOpenCategory={() => undefined}
        onDetails={() => undefined}
      />
    );
    const { container, rerender } = render(renderCard(rhythm));
    const associationGroup = screen.getByRole('group', {
      name: `People and categories associated with ${rhythm.title}`
    });
    expect(within(associationGroup).getAllByRole('button', { name: /^Open synthetic profile/ }))
      .toHaveLength(2);
    expect(within(associationGroup).getByRole('button', {
      name: 'Show 3 hidden people associated with Pray together'
    })).toBeTruthy();

    rowWidth = 220;
    fireEvent(window, new Event('resize'));
    expect(within(associationGroup).getAllByRole('button', { name: /^Open synthetic profile/ }))
      .toHaveLength(1);
    expect(within(associationGroup).getByRole('button', {
      name: 'Show 4 hidden people associated with Pray together'
    })).toBeTruthy();

    rowWidth = 140;
    fireEvent(window, new Event('resize'));
    expect(container.querySelector('.today-rhythm-details__association-people--wrap-fallback')).toBeTruthy();
    expect(within(associationGroup).getAllByRole('button', { name: /^Open synthetic profile/ }))
      .toHaveLength(2);

    const fewerCategories = { ...rhythm, categoryIds: ['faith'] as const };
    rerender(renderCard(fewerCategories));
    expect(container.querySelector('.today-rhythm-details__association-people--wrap-fallback')).toBeNull();
    expect(container.querySelectorAll('.rhythm-person-badge--avatar-only')).toHaveLength(0);

    rowWidth = 220;
    fireEvent(window, new Event('resize'));
    expect(container.querySelectorAll('.rhythm-person-badge--avatar-only')).toHaveLength(2);

    const reassignedPeople = [...people].reverse();
    const reassignedRhythm = {
      ...fewerCategories,
      personIds: reassignedPeople.map(person => person.id)
    };
    rerender(renderCard(reassignedRhythm, reassignedPeople));
    const updatedAssociationGroup = container.querySelector<HTMLElement>(
      '.today-rhythm-details__association-people'
    )!;
    expect(within(updatedAssociationGroup).getByRole('button', {
      name: `Open synthetic profile for ${reassignedPeople[0]!.displayName}`
    }).getAttribute('data-person-id')).toBe(reassignedPeople[0]!.id);
  });

  it('shows the shared Person + Link marker only when connection logging is enabled for attached people', () => {
    const people = peopleForCount(3);
    const rhythm = {
      ...todayRhythms[0]!,
      personIds: people.map(person => person.id),
      categoryIds: [],
      alsoLogConnection: true
    };
    const props = {
      rhythm,
      inline: true,
      people,
      onPersonSelect: () => undefined,
      onClose: () => undefined
    };
    const { rerender } = render(<RhythmDetailsDialog {...props} />);
    const peopleGroupName = `People associated with ${rhythm.title}`;
    const peopleGroup = screen.getByRole('group', { name: peopleGroupName });
    const indicator = within(peopleGroup).getByRole('img', { name: 'Also logs a connection.' });
    const lastPersonBadge = within(peopleGroup).getByRole('button', {
      name: `Open synthetic profile for ${people[2]!.displayName}`
    });

    expect(lastPersonBadge.compareDocumentPosition(indicator) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(indicator.getAttribute('title')).toBe('Also logs a connection.');
    expect(indicator.getAttribute('data-tooltip')).toBe('Also logs a connection.');
    expect(indicator.querySelector('svg')?.getAttribute('stroke')).toBe('currentColor');
    expect(indicator.querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 64 64');
    expect(indicator.querySelector('svg')?.getAttribute('stroke-width')).toBe('5');

    indicator.focus();
    expect(document.activeElement).toBe(indicator);

    rerender(<RhythmDetailsDialog {...props} rhythm={{ ...rhythm, alsoLogConnection: false }} />);
    expect(screen.queryByRole('img', { name: 'Also logs a connection.' })).toBeNull();

    const unsetRhythm: RhythmPreview = { ...rhythm };
    delete unsetRhythm.alsoLogConnection;
    rerender(<RhythmDetailsDialog {...props} rhythm={unsetRhythm} />);
    expect(screen.queryByRole('img', { name: 'Also logs a connection.' })).toBeNull();

    rerender(
      <RhythmDetailsDialog
        {...props}
        rhythm={{ ...rhythm, personIds: [], alsoLogConnection: true }}
        people={[]}
      />
    );
    expect(screen.queryByRole('img', { name: 'Also logs a connection.' })).toBeNull();
    expect(screen.queryByRole('group', { name: peopleGroupName })).toBeNull();
  });

});
