import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CatalogApp } from '../src/CatalogApp.tsx';
import { AreaIcon } from '../src/components/AreaIcon.tsx';
import { CategoryHeader } from '../src/components/CategoryHeader.tsx';
import marriageCategorySvg from '../src/assets/tend-approved-icons/categories/marriage.svg?raw';
import healthFlexibilitySvg from '../src/assets/tend-approved-icons/foundations/health-flexibility.svg?raw';
import { CategoryHealthBadge, FoundationCard, FoundationProgress, GoalCard, OverallHealthValue, RhythmCard, ScoreMeter } from '../src/components/Cards.tsx';
import { FoundationIcon } from '../src/components/FoundationIcon.tsx';
import { FoundationDetailHeader } from '../src/components/FoundationDetailHeader.tsx';
import { MarriageIcon } from '../src/components/MarriageIcon.tsx';
import { RhythmCategoryBadges } from '../src/components/RhythmCategoryBadges.tsx';
import { historyButtonName } from './history-button-name.ts';
import { PersonBadge, PersonBadgeList } from '../src/components/PersonBadge.tsx';
import { ToolZone, ToolZoneTrendingUpIcon } from '../src/components/ToolZone.tsx';
import { RhythmDetailsDialog } from '../src/components/RhythmDetailsDialog.tsx';
import { RhythmMetadata } from '../src/components/RhythmMetadata.tsx';
import { RhythmSuggestionPicker } from '../src/components/RhythmSuggestionPicker.tsx';
import { formatScore } from '../src/domain/score-display.ts';
import { createRhythmSeason } from '../src/domain/rhythm-seasons.ts';
import { selectRhythmScore } from '../src/domain/rhythm-scoring.ts';
import type { RhythmSchedule } from '../src/domain/rhythm-schedule.ts';
import {
  financeFoundations,
  areas,
  goals,
  rhythmLastActivityLabel,
  marriageExampleFixtures,
  marriageFoundation,
  marriageFoundations,
  marriageRhythms,
  faithPractices,
  parentingFoundations,
  rhythms,
  syntheticPeople,
  todayRhythms
} from '../src/domain/preview-data.ts';

afterEach(cleanup);

function scoreMap(rhythmId: string, healthScore: number | null) {
  const result = selectRhythmScore({
    rhythmId,
    schedule: { frequency: 'daily' },
    records: [{ id: `${rhythmId}-completion`, rhythmId, effectiveDate: '2026-10-27' }],
    recordsAvailable: true,
    asOfDate: '2026-10-27',
    timeZone: 'UTC'
  });
  if (result.kind !== 'rhythm-score') throw new Error('Expected a scored component-test Rhythm.');
  return new Map([[rhythmId, { ...result, healthScore }]]);
}

describe('shared preview components', () => {
  it('shows the shared priority border and star only when the rendered date is inside the interval', () => {
    const rhythm = {
      ...todayRhythms[0]!,
      priority: { startDate: '2026-03-02', endDateExclusive: '2026-03-09' }
    };
    const { container, rerender } = render(
      <RhythmCard
        variant="simple"
        rhythm={rhythm}
        priorityDate="2026-03-08"
        onDetails={() => undefined}
      />
    );
    expect(container.querySelector('.rhythm-card--prioritized')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Prioritized' })).toBeTruthy();

    rerender(
      <RhythmCard
        variant="simple"
        rhythm={rhythm}
        priorityDate="2026-03-09"
        onDetails={() => undefined}
      />
    );
    expect(container.querySelector('.rhythm-card--prioritized')).toBeNull();
    expect(screen.queryByRole('img', { name: 'Prioritized' })).toBeNull();
  });

  it('renders an accessible ToolZone with optional explanation and header actions', async () => {
    const user = userEvent.setup();
    const onExplain = vi.fn();
    const { container, rerender } = render(
      <ToolZone
        icon={<ToolZoneTrendingUpIcon />}
        purposeLabel="Progress tracker"
        subtitle="Track balances, targets, and dated check-ins."
        scoringFootnote="Goal balances don’t change your Health score."
        headerAction={<button type="button">Add goal</button>}
        explanationAction={<button type="button" aria-label="About goal scoring" onClick={onExplain}>i</button>}
      >
        <div role="group" aria-label="Synthetic goal cards">Goal cards</div>
      </ToolZone>
    );

    const zone = screen.getByRole('region', { name: 'Progress tracker' });
    expect(within(zone).getByText('Track balances, targets, and dated check-ins.')).toBeTruthy();
    expect(within(zone).getByText('Goal balances don’t change your Health score.')).toBeTruthy();
    expect(within(zone).getByRole('button', { name: 'Add goal' })).toBeTruthy();
    expect(within(zone).getByRole('button', { name: 'About goal scoring' })).toBeTruthy();
    expect(within(zone).getByRole('group', { name: 'Synthetic goal cards' })).toBeTruthy();
    expect(container.querySelector('.tool-zone__icon')?.getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelector('.tool-zone__icon svg')?.getAttribute('focusable')).toBe('false');

    await user.click(within(zone).getByRole('button', { name: 'About goal scoring' }));
    expect(onExplain).toHaveBeenCalledOnce();

    rerender(
      <ToolZone
        icon={<ToolZoneTrendingUpIcon />}
        purposeLabel="Progress tracker"
        subtitle="Track balances, targets, and dated check-ins."
        scoringFootnote="Goal balances don’t change your Health score."
      >
        <div role="group" aria-label="Synthetic goal cards">Goal cards</div>
      </ToolZone>
    );
    expect(screen.queryByRole('button', { name: 'About goal scoring' })).toBeNull();
  });

  it('places the shared Home link before each category hero and invokes its navigation action', async () => {
    const user = userEvent.setup();
    const onHome = vi.fn();
    const { container } = render(
      <CategoryHeader
        title="Faith"
        titleId="faith-title"
        icon={<AreaIcon id="faith" />}
        onHome={onHome}
      />
    );
    const stack = container.querySelector<HTMLElement>('.category-header-stack')!;
    const home = within(stack).getByRole('button', { name: 'Home' });
    const hero = stack.querySelector('.category-header--hero');
    expect(hero?.querySelector('.category-header__copy p')?.textContent)
      .toBe('Structure beats good intentions.');
    expect(home.className).toContain('tend-back-button--plain');
    expect(stack.firstElementChild).toBe(home);
    expect(home.nextElementSibling).toBe(hero);

    await user.click(home);
    expect(onHome).toHaveBeenCalledOnce();
  });

  it('shows no-history wording before and after the due window and preserves qualifying dates', () => {
    const noHistory = { completionHistory: [] };
    for (const asOfDate of ['2026-10-25', '2026-11-01']) {
      render(
        <RhythmMetadata
          variant="footer"
          lastTended={rhythmLastActivityLabel(noHistory, asOfDate)}
        />
      );
      const status = document.querySelector('.rhythm-metadata-last-tended .rhythm-metadata-status')!;
      expect(status.textContent).toBe('Not yet');
      expect(status.getAttribute('aria-label')).toBe('Not tended yet');
      cleanup();
    }

    render(
      <RhythmMetadata
        variant="footer"
        lastTended={rhythmLastActivityLabel({
          completionHistory: [{ id: 'qualifying-completion', effectiveDate: '2026-10-20' }]
        }, '2026-10-25')}
      />
    );
    const status = document.querySelector('.rhythm-metadata-last-tended .rhythm-metadata-status')!;
    expect(status.textContent).toBe('Oct 20');
    expect(status.getAttribute('aria-label')).toBe('Last tended: Oct 20');
  });

  it('uses the same suggestion reuse view for another Category catalogue', async () => {
    const user = userEvent.setup();
    const onAdd = vi.fn((_event, returnToPicker) => returnToPicker(false));
    const onEdit = vi.fn((_event, returnToPicker) => returnToPicker(false));
    const onRestore = vi.fn();
    render(
      <RhythmSuggestionPicker
        title="Faith Foundation suggestions"
        open
        groups={[{
          id: 'foundations',
          title: 'Foundations',
          subtitle: 'A synthetic fixture proving shared picker composition.',
          items: [{
            id: 'faith.prayer',
            title: 'Prayer',
            scheduleHint: 'Daily · Flexible',
            icon: <span aria-hidden="true">✦</span>,
            instances: [
              {
                id: 'user-rhythm-one',
                title: 'Pray together',
                peopleLabel: 'Avery Brooks',
                scheduleSummary: 'Every Mon · Evening',
                archived: false,
                onEdit
              },
              {
                id: 'user-rhythm-two',
                title: 'Quiet prayer',
                scheduleSummary: 'Daily',
                archived: false,
                onEdit
              },
              {
                id: 'user-rhythm-old',
                title: 'Morning prayer',
                scheduleSummary: 'Every Tue',
                archived: true,
                onRestore
              }
            ],
            onAdd
          }]
        }]}
        onClose={vi.fn()}
        onReopen={vi.fn()}
      />
    );

    const picker = screen.getByRole('dialog', { name: 'Faith Foundation suggestions' });
    expect(picker.classList.contains('dialog--phone-fullscreen')).toBe(true);
    const row = within(picker).getByRole('heading', { name: 'Prayer', level: 4 }).closest('li')!;
    expect(within(row).getByText('2 added')).toBeTruthy();
    expect(within(row).getByRole('button', { name: 'Add' })).toBeTruthy();
    await user.click(within(row).getByRole('button', { name: 'Add' }));
    expect(within(picker).getByRole('heading', { name: 'You’ve added Prayer' })).toBeTruthy();
    expect(within(picker).getByText('Pray together')).toBeTruthy();
    expect(within(picker).getByText('Avery Brooks')).toBeTruthy();
    expect(within(picker).getByText('Every Mon · Evening')).toBeTruthy();
    expect(within(picker).getByRole('heading', { name: 'Archived' })).toBeTruthy();
    expect(within(picker).getByText('Morning prayer')).toBeTruthy();
    await user.click(within(picker).getByRole('button', { name: '＋ Add another' }));
    expect(onAdd).toHaveBeenCalledOnce();
    expect(onEdit).not.toHaveBeenCalled();
    await user.click(within(picker).getByRole('button', { name: 'Restore' }));
    expect(onRestore).toHaveBeenCalledOnce();
  });

  it('renders every associated Category as a navigable badge with accessible names', async () => {
    const visibleAreas = areas.filter(area => area.id !== 'dating');
    const rhythm = { ...todayRhythms[0]!, categoryIds: visibleAreas.map(area => area.id) };
    const onOpenCategory = vi.fn();
    const { container } = render(
      <RhythmCategoryBadges rhythm={rhythm} onOpenCategory={onOpenCategory} />
    );
    const group = screen.getByRole('group', { name: 'Associated categories' });
    const badges = within(group).getAllByRole('button');

    expect(badges.map(badge => badge.getAttribute('aria-label'))).toEqual(
      visibleAreas.map(area => area.label)
    );
    expect(badges.every(badge => badge.getAttribute('data-tooltip') === badge.getAttribute('aria-label'))).toBe(true);
    expect(badges.every(badge => badge.getAttribute('title') === null)).toBe(true);
    expect(badges.every(badge => badge.querySelector('.rhythm-area-badge__visual .area-svg-icon'))).toBe(true);
    expect(badges.every(badge => badge.querySelector('.rhythm-area-badge__visual > .area-svg-icon'))).toBe(true);
    expect(container.querySelectorAll('.rhythm-area-badge')).toHaveLength(6);

    const user = userEvent.setup();
    await user.tab();
    expect(document.activeElement).toBe(badges[0]);
    await user.keyboard('{Enter}');
    expect(onOpenCategory).toHaveBeenCalledWith(
      areas[0]!.id,
      `rhythm-category-badge-${rhythm.id}-${areas[0]!.id}`
    );
    await user.click(badges[0]!);
    expect(onOpenCategory).toHaveBeenCalledTimes(2);
  });

  it('maps every stable Category ID to its approved production symbol', () => {
    const expectedSymbols = [
      'M12 3v18M6 9h12',
      'M19 14c1.49-1.46',
      'M19 14c1.49-1.46',
      'M15 21v-8a1 1 0 0 0-1-1',
      'M22 12h-2.48',
      'M12 2v20M17 5H9.5',
      'M18 21a8 8 0 0 0-16 0'
    ];
    const { container } = render(<>{areas.map(area => <AreaIcon key={area.id} id={area.id} />)}</>);
    const icons = [...container.querySelectorAll<HTMLElement>('.area-svg-icon')];

    expect(icons).toHaveLength(7);
    expect(icons.every(icon => icon.getAttribute('aria-hidden') === 'true')).toBe(true);
    icons.forEach((icon, index) => {
      expect(decodeURIComponent(icon.style.getPropertyValue('--area-icon')))
        .toContain(expectedSymbols[index]);
    });
    expect(marriageCategorySvg).toContain('fill="none"');
    expect(marriageCategorySvg).toContain('stroke="currentColor"');
  });

  it('uses crisp summary-only Category symbols without changing shared badge assets', () => {
    const { container } = render(
      <>
        {areas.map(area => <AreaIcon key={area.id} id={area.id} variant="today-summary" />)}
      </>
    );
    const icons = [...container.querySelectorAll<HTMLElement>('.area-svg-icon--today-summary')];
    const decodeAsset = (icon: HTMLElement) => {
      const url = icon.style.getPropertyValue('--area-icon').slice(5, -2);
      return decodeURIComponent(url.startsWith('data:') ? url.slice(url.indexOf(',') + 1) : url);
    };
    const summaryAssets = icons.map(decodeAsset);
    const defaultFaith = render(<AreaIcon id="faith" />);
    const defaultFaithAsset = decodeURIComponent(
      defaultFaith.container.querySelector<HTMLElement>('.area-svg-icon')!
        .style.getPropertyValue('--area-icon').slice(5, -2)
    );

    expect(icons).toHaveLength(7);
    expect(summaryAssets[0]).toContain('stroke-width="2.75"');
    expect(summaryAssets[0]).toContain('M12 3v18M6 9h12');
    expect(summaryAssets[1]).toMatch(/fill=['"]none['"]/);
    expect(summaryAssets[1]).toContain('stroke=');
    expect(summaryAssets[1]).toBe(summaryAssets[2]);
    expect(summaryAssets[3]).not.toContain('fill-opacity="0.12"');
    expect(summaryAssets[4]).not.toContain('fill-opacity="0.12"');
    expect(summaryAssets[5]).toContain('M12 2v20M17 5H9.5');
    expect(summaryAssets[6]).not.toContain('fill-opacity="0.12"');
    expect(defaultFaithAsset).toMatch(/stroke-width=['"]2\.5['"]/);
  });

  it('renders accessible multi-person photos with initials fallback and stable identity', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const people = [
      ...syntheticPeople.slice(0, 2),
      { ...syntheticPeople[2]!, displayName: 'JordanWithAnExceptionallyLongFirstName Bell' }
    ];
    render(<PersonBadgeList people={people} rhythmTitle="A shared Rhythm" onSelect={onSelect} />);

    const group = screen.getByRole('group', { name: 'People associated with A shared Rhythm' });
    const badges = within(group).getAllByRole('button');
    expect(badges).toHaveLength(3);
    expect(badges.map(badge => badge.classList.contains('rhythm-person-badge--avatar-only')))
      .toEqual([true, true, true]);
    expect(badges[0]?.getAttribute('data-person-id')).toBe('sample-person-avery');
    expect(badges[0]?.getAttribute('aria-label')).toBe('Open synthetic profile for Avery Brooks');
    expect(badges[0]?.querySelector('.person-badge-avatar')?.textContent).toBe('AB');
    expect(badges[2]?.querySelector('.person-badge-name')).toBeNull();
    expect(badges[2]?.getAttribute('aria-label'))
      .toBe('Open synthetic profile for JordanWithAnExceptionallyLongFirstName Bell');

    badges[1]!.focus();
    await user.keyboard('{Enter}');
    expect(onSelect).toHaveBeenCalledExactlyOnceWith('sample-person-morgan');
  });

  it('renders a static shared person badge without a navigation control', () => {
    const { container } = render(
      <PersonBadge person={syntheticPeople[1]!} presentation="static" />
    );
    const badge = screen.getByRole('img', { name: 'Morgan Reed' });

    expect(badge.className).toContain('rhythm-person-badge--static');
    expect(badge.querySelector('.person-badge-visual')).toBeTruthy();
    expect(badge.querySelector('.person-badge-avatar')?.textContent).toBe('MR');
    expect(badge.querySelector('.person-badge-name')?.textContent).toBe('Morgan');
    expect(container.querySelector('button')).toBeNull();
  });

  it('shows a saved Person photo in the shared badge and falls back to initials when it fails', () => {
    const person = {
      ...syntheticPeople[0]!,
      avatarUrl: 'data:image/jpeg;base64,/9j/2Q=='
    };
    const { container } = render(<PersonBadge person={person} onSelect={() => undefined} />);
    const badge = screen.getByRole('button', { name: 'Open synthetic profile for Avery Brooks' });
    const image = container.querySelector<HTMLImageElement>('.person-badge-avatar img');

    expect(image?.getAttribute('src')).toBe(person.avatarUrl);
    fireEvent.error(image!);
    expect(badge.querySelector('.person-badge-avatar')?.textContent).toBe('AB');
    expect(badge.querySelector('.person-badge-name')?.textContent).toBe('Avery');
    expect(badge.getAttribute('data-person-id')).toBe(person.id);
  });

  it('keeps Person badges and deduplicated Category badges together without Foundation badges on Rhythm cards', () => {
    const rhythm = {
      ...todayRhythms[0]!,
      categoryIds: ['marriage', 'marriage', 'faith'] as const,
      primaryFoundationId: 'connection',
      secondaryFoundationIds: ['communication']
    };
    const onOpenCategory = vi.fn();
    render(
      <RhythmCard
        rhythm={rhythm}
        variant="simple"
        people={syntheticPeople.slice(0, 2)}
        onPersonSelect={vi.fn()}
        onOpenCategory={onOpenCategory}
        onDetails={vi.fn()}
      />
    );
    const associations = screen.getByRole('group', {
      name: `People and categories associated with ${rhythm.title}`
    });
    const personBadge = within(associations).getByRole('button', {
      name: 'Open synthetic profile for Avery Brooks'
    });
    const categoryBadges = within(associations).getAllByRole('button', {
      name: /^(Faith|Marriage)( category|$)/
    });

    expect(personBadge.compareDocumentPosition(categoryBadges[0]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(categoryBadges.map(badge => badge.getAttribute('aria-label')?.replace(/ category.*$/, '')))
      .toEqual(['Faith', 'Marriage']);
    expect(associations.querySelectorAll('.rhythm-foundation-badge')).toHaveLength(0);
    expect(associations.querySelectorAll('.rhythm-area-badge__visual')).toHaveLength(2);
    expect(categoryBadges.every(badge => badge.querySelector('.area-svg-icon') !== null)).toBe(true);
    fireEvent.click(categoryBadges[0]!);
    expect(onOpenCategory).toHaveBeenCalledWith(
      'faith',
      `rhythm-category-badge-${rhythm.id}-faith`
    );
  });

  it('renders accessible Category badges in the catalogue RhythmCard variant', () => {
    const rhythm = {
      ...todayRhythms[0]!,
      description: 'Catalogue variant description.',
      automation: 'external' as const,
      categoryIds: ['marriage', 'faith', 'marriage'] as const,
      primaryFoundationId: 'connection',
      secondaryFoundationIds: ['communication']
    };
    const onOpenCategory = vi.fn();
    render(
      <RhythmCard
        rhythm={rhythm}
        people={syntheticPeople.slice(0, 1)}
        onPersonSelect={vi.fn()}
        onOpenCategory={onOpenCategory}
      />
    );

    const card = screen.getByRole('article', { name: rhythm.title });
    expect(within(card).getByRole('heading', { name: rhythm.title })).toBeTruthy();
    expect(within(card).getByText(rhythm.description)).toBeTruthy();
    expect(within(card).getByText(/Automated at bank/)).toBeTruthy();
    const associations = within(card).getByRole('group', {
      name: `People and categories associated with ${rhythm.title}`
    });
    const person = within(associations).getByRole('button', {
      name: 'Open synthetic profile for Avery Brooks'
    });
    const categories = within(associations).getAllByRole('button', { name: /^(Faith|Marriage)( category|$)/ });
    expect(categories.map(category => category.getAttribute('aria-label')?.replace(/ category.*$/, '')))
      .toEqual(['Faith', 'Marriage']);
    expect(person.compareDocumentPosition(categories[0]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(associations.querySelectorAll('.rhythm-foundation-badge')).toHaveLength(0);
    fireEvent.click(categories[0]!);
    expect(onOpenCategory).toHaveBeenCalledWith('faith', `rhythm-category-badge-${rhythm.id}-faith`);
  });

  it('keeps person navigation independent from Info and Tend actions', async () => {
    const user = userEvent.setup();
    const onPersonSelect = vi.fn();
    const onDetails = vi.fn();
    const onTend = vi.fn();
    render(
      <RhythmCard
        rhythm={todayRhythms[0]!}
        variant="simple"
        people={syntheticPeople.slice(0, 2)}
        onPersonSelect={onPersonSelect}
        onDetails={onDetails}
        onTend={onTend}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Open synthetic profile for Avery Brooks' }));
    expect(onPersonSelect).toHaveBeenCalledExactlyOnceWith('sample-person-avery');
    expect(onDetails).not.toHaveBeenCalled();
    expect(onTend).not.toHaveBeenCalled();

    const info = screen.getByRole('button', { name: 'Details for Pray together' });
    info.focus();
    await user.keyboard('{Enter}');
    expect(onDetails).toHaveBeenCalledOnce();
    expect(onTend).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Tend Pray together' }));
    expect(onTend).toHaveBeenCalledOnce();
    expect(onPersonSelect).toHaveBeenCalledOnce();
  });

  it('prevents duplicate direct completion and shows the completed action state', async () => {
    const user = userEvent.setup();
    const onTend = vi.fn();
    const onUndo = vi.fn();
    const props = {
      rhythm: todayRhythms[0]!,
      variant: 'simple' as const,
      onDetails: () => undefined,
      onTend,
      onUndo
    };
    const { rerender } = render(<RhythmCard {...props} />);
    const tend = screen.getByRole('button', { name: 'Tend Pray together' });
    expect(screen.queryByRole('button', { name: 'Undo completion for Pray together' })).toBeNull();
    expect(document.querySelector('.rhythm-metadata-undo-slot')).toBeNull();
    expect(screen.getByText('Due today').previousElementSibling?.tagName.toLowerCase()).toBe('svg');
    expect(tend.getAttribute('type')).toBe('button');
    await user.click(tend);
    expect(onTend).toHaveBeenCalledOnce();

    rerender(<RhythmCard {...props} completed />);
    const completed = screen.getByRole('button', { name: 'Tended Pray together' });
    expect(completed.matches(':disabled')).toBe(true);
    expect(screen.getByText('Pray together marked tended.').getAttribute('aria-live')).toBe('polite');
    expect(completed.querySelector('svg.rhythm-card__tend-check')?.getAttribute('aria-hidden')).toBe('true');
    await user.click(completed);
    expect(onTend).toHaveBeenCalledOnce();

    const undo = screen.getByRole('button', { name: 'Undo completion for Pray together' });
    expect(undo.title).toBe('Undo completion for Pray together');
    expect(undo.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(undo.textContent).toBe('');
    const statusGroup = document.querySelector('.rhythm-card--simple > .rhythm-metadata-status-group');
    expect(statusGroup?.children[0]).toBe(undo);
    expect(statusGroup?.children[1]?.tagName.toLowerCase()).toBe('svg');
    expect(statusGroup?.children[2]?.textContent).toBe('Tended today');
    expect(screen.getByText('Tended today').previousElementSibling?.tagName.toLowerCase()).toBe('svg');
    undo.focus();
    await user.keyboard('{Enter}');
    expect(onUndo).toHaveBeenCalledOnce();
    rerender(<RhythmCard {...props} />);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Tend Pray together' }));
  });

  it('routes catalogue person badges to the shared synthetic profile and back', async () => {
    const user = userEvent.setup();
    render(<CatalogApp />);
    const rhythm = screen.getByRole('article', { name: 'Monthly savings transfer' });
    const badge = within(rhythm).getByRole('button', { name: 'Open synthetic profile for Avery Brooks' });
    expect(badge.querySelector('.person-badge-name')).toBeNull();
    expect(badge.className).toContain('rhythm-person-badge--avatar-only');
    await user.click(badge);
    expect(screen.getByRole('heading', { name: 'Avery Brooks' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Rhythms' })).toBeTruthy();
    await user.click(screen.getByRole('tab', { name: 'Connections' }));
    expect(screen.getByText('No connections yet.')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Back to previous page' }));
    expect(screen.getByRole('heading', { name: 'Goals' })).toBeTruthy();
  });

  it('shows an ongoing Marriage foundation without a completion action', () => {
    render(<FoundationCard foundation={marriageFoundation} />);

    expect(screen.getByRole('heading', { name: 'Connection' })).toBeTruthy();
    expect(screen.getByText('Ongoing', { selector: '.lifecycle-badge' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /mark milestone complete/i })).toBeNull();
  });

  it('omits descriptions from Category Foundation cards while preserving non-Category copy', () => {
    const oneLineFoundation = {
      ...marriageFoundation,
      id: 'foundation-one-line-description',
      name: 'One-line Foundation',
      description: 'A short description.'
    };
    const twoLineFoundation = {
      ...marriageFoundation,
      id: 'foundation-two-line-description',
      name: 'Two-line Foundation',
      description: 'A description that remains fully visible when it wraps to another line.'
    };
    const onSelect = vi.fn();
    const { container } = render(
      <>
        <FoundationCard
          foundation={oneLineFoundation}
          variant="compact"
          score={50}
          onSelect={onSelect}
        />
        <FoundationCard
          foundation={twoLineFoundation}
          variant="compact"
          score={50}
          onSelect={onSelect}
        />
        <FoundationCard
          foundation={oneLineFoundation}
          variant="compact"
          score={50}
          scoreEvidence="1 of 2 linked Rhythms scored"
        >
          <div className="foundation-detail-linked-rhythms">Linked Rhythms</div>
        </FoundationCard>
        <FoundationCard foundation={marriageFoundation} variant="compact" score={50} />
      </>
    );

    const overviewCards = container.querySelectorAll('.foundation-card--interactive');
    expect(overviewCards).toHaveLength(2);
    for (const card of overviewCards) {
      expect(card.querySelector('.foundation-card__description')).toBeNull();
    }
    const catalogueDescription = container.querySelectorAll(
      '.foundation-card--compact:not(.foundation-card--interactive) .foundation-card__description'
    ).item(0);
    expect(catalogueDescription?.textContent).toBe(oneLineFoundation.description);
    expect(catalogueDescription?.classList.contains('foundation-card__description--reserved')).toBe(false);
    const detailCard = container.querySelector('.foundation-detail-linked-rhythms')?.parentElement;
    expect(detailCard?.querySelector('.foundation-card__description')?.textContent)
      .toBe(oneLineFoundation.description);
    expect(detailCard?.querySelector('.foundation-card__description')?.classList.contains(
      'foundation-card__description--reserved'
    )).toBe(false);
    expect(detailCard?.querySelector('.foundation-card__coverage')?.textContent)
      .toBe('1 of 2 linked Rhythms scored');
    expect(detailCard?.querySelector('.foundation-progress')).toBeTruthy();
    expect(detailCard?.querySelector('.foundation-card__content')?.contains(
      detailCard.querySelector('.foundation-detail-linked-rhythms')
    )).toBe(false);
  });

  it('renders the five shared Finance Foundations', () => {
    const { container } = render(
      <div>
        {financeFoundations.map(foundation => (
          <FoundationCard foundation={foundation} key={foundation.id} />
        ))}
      </div>
    );

    expect(container.querySelectorAll('.foundation-card')).toHaveLength(5);
    for (const name of [
      'Planning & Spending',
      'Saving & Reserves',
      'Debt Reduction',
      'Investing & Future',
      'Generosity'
    ]) {
      expect(screen.getByRole('heading', { name })).toBeTruthy();
    }
  });

  it('uses the same goal-card structure for increasing savings and decreasing debt', () => {
    const { container } = render(
      <>
        {goals.map(goal => <GoalCard goal={goal} key={goal.id} />)}
      </>
    );

    expect(container.querySelectorAll('.goal-card')).toHaveLength(2);
    expect(screen.getByText(/Savings goal · USD/)).toBeTruthy();
    expect(screen.getByText(/Debt goal · USD/)).toBeTruthy();
    expect(screen.getByText('$1,250.00')).toBeTruthy();
    expect(screen.getByText('$6,800.00')).toBeTruthy();
    expect(screen.getByText(/Target balance · Dec 31, 2027/)).toBeTruthy();
  });

  it('keeps catalogue cards descriptive and simple cards composed from Info and optional Tend actions', () => {
    const rhythm = rhythms[0]!;
    const onDetails = vi.fn();
    const { rerender } = render(<RhythmCard rhythm={rhythm} />);
    const catalogueCard = screen.getByRole('article', { name: rhythm.title });
    expect(within(catalogueCard).getByRole('heading', { name: rhythm.title, level: 3 })).toBeTruthy();
    expect(within(catalogueCard).getByText(rhythm.description!)).toBeTruthy();
    expect(within(catalogueCard).getByText('Automated at bank')).toBeTruthy();
    expect(within(catalogueCard).getByText(/Not confirmed/, { selector: '.rhythm-cadence' })).toBeTruthy();
    expect(within(catalogueCard).queryByRole('button')).toBeNull();

    rerender(
      <RhythmCard
        rhythm={rhythm}
        variant="simple"
        onDetails={onDetails}
      />
    );
    const simpleCard = screen.getByRole('article', { name: rhythm.title });
    expect(within(simpleCard).getByRole('heading', { name: rhythm.title, level: 3 })).toBeTruthy();
    expect(within(simpleCard).getByText('Automated at bank')).toBeTruthy();
    expect(within(simpleCard).queryByText(rhythm.description!)).toBeNull();
    expect(within(simpleCard).getByText('Not yet tended')).toBeTruthy();
    const detailsButton = within(simpleCard).getByRole('button', { name: 'Details for Monthly savings transfer' });
    expect(detailsButton).toBeTruthy();
    expect(detailsButton.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(detailsButton.querySelector('svg circle')).toBeNull();
    expect(detailsButton.querySelectorAll('svg path')).toHaveLength(2);
    expect(within(simpleCard).queryByRole('button', { name: /^Tend/ })).toBeNull();

    rerender(
      <RhythmCard
        rhythm={todayRhythms[0]!}
        variant="simple"
        completed
        onDetails={onDetails}
        onTend={() => undefined}
      />
    );
    expect(screen.getByText('Tended today')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tended Pray together' }).matches(':disabled')).toBe(true);
  });

  it('keeps optional details content absent without empty wrappers or no-op actions', () => {
    const rhythm = {
      id: 'optional-fields-rhythm',
      title: 'Optional fields example',
      cadence: 'Daily',
      timeLabel: 'Morning',
      automation: 'manual' as const,
      status: 'Due today' as const
    };
    render(<RhythmDetailsDialog rhythm={rhythm} onClose={() => undefined} />);

    const dialog = screen.getByRole('dialog', { name: rhythm.title });
    expect(within(dialog).queryByText(rhythm.title)).toBeTruthy();
    expect(within(dialog).queryByText(/quiet moment/)).toBeNull();
    expect(within(dialog).queryByRole('group', { name: /People associated/ })).toBeNull();
    expect(within(dialog).queryByRole('button', { name: /^Tend/ })).toBeNull();
    expect(within(dialog).queryByRole('button', { name: /^Undo/ })).toBeNull();
    expect(within(dialog).queryByRole('region', { name: /completion history/ })).toBeNull();
    expect(within(dialog).getByText('Not yet')).toBeTruthy();
    expect(within(dialog).getByText('Not yet').getAttribute('aria-label')).toBe('Not tended yet');
    expect(within(dialog).getByText('Not yet').previousElementSibling?.tagName.toLowerCase()).toBe('svg');
    const footer = dialog.querySelector('.rhythm-metadata-footer')!;
    const scheduleGroup = footer.querySelector('.rhythm-metadata-schedule-group')!;
    const statusGroup = footer.querySelector('.rhythm-metadata-last-tended')!;
    expect(footer.children).toHaveLength(2);
    expect(footer.firstElementChild).toBe(scheduleGroup);
    expect(footer.lastElementChild).toBe(statusGroup);
    expect(scheduleGroup.querySelectorAll(':scope > span')).toHaveLength(2);
    expect(scheduleGroup.textContent).toContain('Daily');
    expect(scheduleGroup.textContent).toContain('Morning');
    expect(statusGroup.textContent).toContain('Not yet');
    expect(statusGroup.querySelector('.rhythm-metadata-status-group')?.children[0]?.tagName.toLowerCase())
      .toBe('svg');
  });

  it('keeps schedule changes out of the last-activity footer', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-25T12:00:00.000Z'));
    try {
      const quarterly = {
        id: 'quarterly-next-due',
        title: 'Quarterly verify',
        cadence: 'Quarterly',
        automation: 'manual' as const,
        status: 'Due today' as const,
        schedule: {
          frequency: 'quarterly' as const,
          monthInQuarter: 1 as const,
          pattern: { kind: 'dayOfMonth' as const, day: 1 }
        },
        createdLocalDate: '2026-10-25',
        createdTimeZone: 'UTC',
        scoring: {
          trackingStartDate: '2026-10-25',
          timeZone: 'UTC',
          scheduleHistory: [createRhythmSeason('quarterly-next-due', '2026-10-25', {
              frequency: 'quarterly' as const,
              monthInQuarter: 1 as const,
              pattern: { kind: 'dayOfMonth' as const, day: 1 }
            })]
        }
      };
      const { rerender } = render(<RhythmDetailsDialog rhythm={quarterly} onClose={() => undefined} />);
      const footer = document.querySelector('.rhythm-metadata-footer') as HTMLElement;
      expect(within(footer).getByText('Not yet')).toBeTruthy();
      expect(within(footer).queryByText('Next due Jan 1')).toBeNull();

      const dailySchedule = { frequency: 'daily' as const };
      rerender(
        <RhythmDetailsDialog
          rhythm={{
            ...quarterly,
            schedule: dailySchedule,
            scoring: {
              ...quarterly.scoring,
              scheduleHistory: [createRhythmSeason('quarterly-next-due', '2026-10-25', dailySchedule)]
            }
          }}
          onClose={() => undefined}
        />
      );
      expect(within(document.querySelector('.rhythm-metadata-footer') as HTMLElement).getByText('Not yet')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps Undo directly before the right-aligned footer status group', () => {
    const rhythm = todayRhythms[0]!;
    render(
      <RhythmDetailsDialog
        rhythm={rhythm}
        completed
        onUndo={() => undefined}
        onClose={() => undefined}
      />
    );

    const footer = document.querySelector('.rhythm-metadata-footer')!;
    const statusCluster = footer.querySelector('.rhythm-metadata-status-cluster') as HTMLElement;
    const undo = within(statusCluster).getByRole('button', { name: `Undo completion for ${rhythm.title}` });
    const statusGroup = statusCluster.querySelector('.rhythm-metadata-status-group')!;
    expect(statusCluster.children[0]).toBe(undo);
    expect(statusCluster.children[1]).toBe(statusGroup);
    expect(statusGroup.querySelector('.rhythm-metadata-status')?.textContent).toBe('Not yet');
  });

  it('uses a compact structured footer label with accessible full details and the shared refresh icon', async () => {
    const user = userEvent.setup();
    const rhythm = {
      ...todayRhythms[0]!,
      cadence: 'Older descriptive cadence',
      schedule: {
        frequency: 'quarterly' as const,
        monthInQuarter: 2 as const,
        pattern: { kind: 'dayOfMonth' as const, day: 15 }
      },
      timeLabel: 'Afternoon'
    };
    render(<RhythmDetailsDialog rhythm={rhythm} onClose={() => undefined} />);

    const footer = document.querySelector('.rhythm-metadata-footer')!;
    const scheduleGroup = footer.querySelector('.rhythm-metadata-schedule-group')!;
    const scheduleLabel = scheduleGroup.querySelector('.rhythm-metadata-schedule-label')!;
    expect(scheduleLabel.textContent).toBe('Quarterly');
    expect(scheduleGroup.querySelector('.visually-hidden')?.textContent)
      .toBe('Full schedule: The 15th day of the second month of every quarter.');
    expect(scheduleGroup.textContent).toContain('Afternoon');
    const icon = scheduleGroup.querySelector('svg')!;
    expect(icon.getAttribute('viewBox')).toBe('0 0 24 24');
    expect(icon.getAttribute('stroke-width')).toBe('1.8');
    expect(icon.querySelector('path')?.getAttribute('d')).toBe('M3 12a9 9 0 0 1 15.36-6.36L21 8');

    await user.click(screen.getByRole('button', { name: historyButtonName(`View scores and history for ${rhythm.title}`) }));
    const history = screen.getByRole('region', { name: `History for ${rhythm.title}` });
    expect(within(history).getAllByText(
      'Full schedule: The 15th day of the second month of every quarter.'
    ).length).toBeGreaterThan(0);
    expect(within(history).getByText('Afternoon')).toBeTruthy();
  });

  it('uses compact weekday labels in shared card footers while exposing full names to assistive technology', () => {
    const fixtures: readonly {
      schedule: RhythmSchedule;
      visible: string;
      accessible: string;
    }[] = [
      {
        schedule: { frequency: 'weekly', weekdays: [1, 2, 3, 4] },
        visible: 'M · T · W · R',
        accessible: 'Full schedule: Every week on Monday, Tuesday, Wednesday, and Thursday.'
      },
      {
        schedule: { frequency: 'weekly', weekdays: [1, 2, 3, 4, 5, 6] },
        visible: 'M · T · W · R · F · S',
        accessible: 'Full schedule: Every week on Monday, Tuesday, Wednesday, Thursday, Friday, and Saturday.'
      },
      {
        schedule: { frequency: 'weekly', weekdays: [6, 0] },
        visible: 'Su · S',
        accessible: 'Full schedule: Every week on Sunday and Saturday.'
      },
      {
        schedule: { frequency: 'weekly', weekdays: [0] },
        visible: 'Sunday',
        accessible: 'Full schedule: Every week on Sunday.'
      }
    ];

    render(
      <>
        {fixtures.map(({ schedule }, index) => (
          <div
            key={index}
            className="tend-app-preview"
            data-text-size={['small', 'medium', 'large'][index % 3]}
            style={{ width: `${[320, 390, 430, 320][index]}px` }}
          >
            <RhythmMetadata
              variant="footer"
              schedule={schedule}
              lastTended="Never"
            />
          </div>
        ))}
      </>
    );

    const footers = document.querySelectorAll('.rhythm-metadata-footer');
    expect(footers).toHaveLength(fixtures.length);
    footers.forEach((footer, index) => {
      const visibleLabel = footer.querySelector('.rhythm-metadata-schedule-label')!;
      expect(visibleLabel.textContent).toBe(fixtures[index]!.visible);
      expect(visibleLabel.getAttribute('aria-hidden')).toBe('true');
      expect(footer.querySelector('.rhythm-metadata-schedule-group .visually-hidden')?.textContent)
        .toBe(fixtures[index]!.accessible);
    });
  });

  it('renders shared full details inline with complete action targets and no modal controls', async () => {
    const user = userEvent.setup();
    const onTend = vi.fn();
    const onHistory = vi.fn();
    const onEdit = vi.fn();
    const onUndo = vi.fn();
    render(
      <RhythmDetailsDialog
        rhythm={todayRhythms[0]!}
        inline
        headingId="today-sample-title"
        people={syntheticPeople.slice(0, 1)}
        onPersonSelect={() => undefined}
        onTend={onTend}
        onHistory={onHistory}
        onEdit={onEdit}
        onUndo={onUndo}
        onClose={() => undefined}
      />
    );

    const card = screen.getByRole('article', { name: todayRhythms[0]!.title });
    const header = card.querySelector('.today-rhythm-details__header');
    const titleScoreRow = card.querySelector('.today-rhythm-details__title-score-row');
    const actions = card.querySelector('.today-rhythm-details__actions');
    const content = card.querySelector('.today-rhythm-details__content');
    expect(within(card).getByRole('heading', { name: todayRhythms[0]!.title, level: 3 })).toBeTruthy();
    expect(actions?.parentElement).toBe(content);
    expect(actions?.classList.contains('today-rhythm-details__actions--inline')).toBe(true);
    expect(header?.contains(actions)).toBe(false);
    expect(within(card).getByText(todayRhythms[0]!.description!)).toBeTruthy();
    expect(within(card).getByRole('group', { name: `Associations for ${todayRhythms[0]!.title}` })).toBeTruthy();
    expect(within(card).getByRole('button', { name: `Tend ${todayRhythms[0]!.title}` })).toBeTruthy();
    const historyButton = within(card).getByRole('button', {
      name: historyButtonName(`View scores and history for ${todayRhythms[0]!.title}`)
    });
    expect(historyButton.closest('.today-rhythm-details__header')).toBe(header);
    expect(historyButton.closest('.today-rhythm-details__title-score-row')).toBe(titleScoreRow);
    expect(within(card).queryByRole('button', { name: `Edit ${todayRhythms[0]!.title}` })).toBeNull();
    expect(actions?.firstElementChild?.classList.contains('rhythm-card__tend')).toBe(true);
    expect(within(card).queryByRole('button', { name: 'Close details' })).toBeNull();
    expect(within(card).queryByRole('button', { name: /^Back/ })).toBeNull();

    await user.click(within(card).getByRole('button', { name: `Tend ${todayRhythms[0]!.title}` }));
    await user.click(historyButton);
    expect(onTend).toHaveBeenCalledOnce();
    expect(onHistory).toHaveBeenCalledOnce();
    expect(onEdit).not.toHaveBeenCalled();
    expect(onUndo).not.toHaveBeenCalled();
  });

  it('shows the rounded Health score as part of the shared history action name', () => {
    const rhythm = todayRhythms[0]!;
    const toneCases = [
      { score: 0, tone: 'red' },
      { score: 49, tone: 'red' },
      { score: 49.6, tone: 'red' },
      { score: 50, tone: 'yellow' },
      { score: 79, tone: 'yellow' },
      { score: 79.6, tone: 'yellow' },
      { score: 80, tone: 'green' },
      { score: 100, tone: 'green' },
      { score: null, tone: 'neutral' }
    ] as const;
    render(
      <>
        <RhythmDetailsDialog
          rhythm={{ ...rhythm, id: 'scored-inline' }}
          inline
          rhythmScores={scoreMap('scored-inline', 42.6)}
          onClose={() => undefined}
        />
        <RhythmDetailsDialog
          rhythm={{ ...rhythm, id: 'zero-inline' }}
          inline
          rhythmScores={scoreMap('zero-inline', 0)}
          onClose={() => undefined}
        />
        <RhythmDetailsDialog
          rhythm={{ ...rhythm, id: 'unavailable-inline' }}
          inline
          rhythmScores={scoreMap('unavailable-inline', null)}
          onClose={() => undefined}
        />
        {toneCases.map(({ score }) => (
          <RhythmDetailsDialog
            key={`tone-${score ?? 'unavailable'}`}
            rhythm={{
              ...rhythm,
              id: `tone-${score ?? 'unavailable'}`,
              title: `Score ${score ?? 'unavailable'}`
            }}
            inline
            rhythmScores={scoreMap(`tone-${score ?? 'unavailable'}`, score)}
            onClose={() => undefined}
          />
        ))}
      </>
    );

    const scoreButton = screen.getByRole('button', {
      name: historyButtonName(`View scores and history for ${rhythm.title}, Health 43 out of 100`)
    });

    expect(scoreButton.querySelector('.today-rhythm-details__history-score')?.textContent).toBe('43');
    expect(scoreButton.querySelector('.rhythm-card__history-content')).toBeTruthy();
    expect(scoreButton.querySelectorAll('svg.rhythm-metadata-icon--history rect')).toHaveLength(3);
    expect(scoreButton.querySelector('.rhythm-card__history-content')
      ?.lastElementChild?.classList.contains('today-rhythm-details__history-score')).toBe(true);
    for (const { score, tone } of toneCases) {
      const toneButton = screen.getByRole('button', {
        name: historyButtonName(`View scores and history for Score ${score ?? 'unavailable'}`
          + (score === null ? ', Health unavailable' : `, Health ${formatScore(score)} out of 100`))
      });
      expect(toneButton?.getAttribute('data-score-tone')).toBe(tone);
      expect(toneButton?.querySelector('.today-rhythm-details__history-score')?.textContent)
        .toBe(formatScore(score));
      expect(toneButton.querySelector('.rhythm-card__history-content')).toBeTruthy();
      expect(toneButton.querySelectorAll('svg.rhythm-metadata-icon--history rect')).toHaveLength(3);
      expect(toneButton.querySelector('.rhythm-card__history-content')
        ?.lastElementChild?.classList.contains('today-rhythm-details__history-score')).toBe(true);
      expect(toneButton.querySelectorAll('svg')).toHaveLength(1);
    }
  });

  it('keeps Rhythm editing in the score and history modal, not on the inline card', async () => {
    const user = userEvent.setup();
    const rhythm = todayRhythms[0]!;
    const onEdit = vi.fn();
    render(
      <RhythmDetailsDialog
        rhythm={rhythm}
        initialView="history"
        onEdit={onEdit}
        onClose={() => undefined}
      />
    );

    const history = screen.getByRole('region', { name: `History for ${rhythm.title}` });
    const edit = within(history).getByRole('button', { name: `Edit ${rhythm.title}` });
    expect(edit.classList.contains('today-rhythm-details__edit-icon')).toBe(true);
    await user.click(edit);
    expect(onEdit).toHaveBeenCalledOnce();
  });

  it('keeps the bottom action row when description and associations are absent', () => {
    const rhythm = {
      id: 'sparse-layout-test',
      title: 'Simple Rhythm Test',
      cadence: 'Quarterly',
      automation: 'manual' as const,
      status: 'Due today' as const,
      schedule: {
        frequency: 'quarterly' as const,
        monthInQuarter: 1 as const,
        pattern: { kind: 'dayOfMonth' as const, day: 1 }
      }
    };
    render(
      <RhythmDetailsDialog
        rhythm={rhythm}
        inline
        onTend={() => undefined}
        onClose={() => undefined}
      />
    );

    const card = screen.getByRole('article', { name: rhythm.title });
    const header = card.querySelector('.today-rhythm-details__header');
    const actions = card.querySelector('.today-rhythm-details__actions');
    const body = card.querySelector('.today-rhythm-details__content');
    expect(actions?.parentElement).toBe(body);
    expect(actions?.classList.contains('today-rhythm-details__actions--inline')).toBe(true);
    expect(actions?.classList.contains('today-rhythm-details__actions--inline-with-associations')).toBe(false);
    expect(header?.contains(actions)).toBe(false);
    expect(within(card).getByRole('button', { name: `Tend ${rhythm.title}` })).toBeTruthy();
    expect(within(card).getByRole('button', { name: historyButtonName(`View scores and history for ${rhythm.title}`) })).toBeTruthy();
    expect(body).toBeTruthy();
  });

  it('wraps long inline copy, omits empty associations, and gives repeated cards unique heading IDs', () => {
    const rhythm = {
      id: 'inline-empty-example',
      title: 'An intentionally long Rhythm title that needs to wrap naturally without colliding with Edit',
      description: 'A deliberately long description that should wrap naturally in the shared inline presentation without horizontal overflow or a reserved association row.',
      automation: 'manual' as const,
      status: 'Due today' as const
    };
    render(
      <>
        <RhythmDetailsDialog rhythm={rhythm} inline onTend={() => undefined} onClose={() => undefined} />
        <RhythmDetailsDialog
          rhythm={{ ...rhythm, id: 'inline-empty-example-2', description: '' }}
          inline
          onTend={() => undefined}
          onClose={() => undefined}
        />
        <RhythmDetailsDialog
          rhythm={{
            ...rhythm,
            id: 'inline-associated-example',
            description: '',
            personIds: [syntheticPeople[0]!.id]
          }}
          inline
          people={syntheticPeople.slice(0, 1)}
          onPersonSelect={() => undefined}
          onTend={() => undefined}
          onClose={() => undefined}
        />
      </>
    );
    const cards = screen.getAllByRole('article');
    expect(cards).toHaveLength(3);
    expect(within(cards[0]!).getByRole('heading', { name: rhythm.title })).toBeTruthy();
    expect(within(cards[0]!).getByText(rhythm.description)).toBeTruthy();
    expect(within(cards[0]!).queryByRole('group', { name: /People associated/ })).toBeNull();
    expect(within(cards[0]!).queryByRole('group', { name: 'Associated categories' })).toBeNull();
    expect(cards[1]?.querySelector('.today-rhythm-details__description')).toBeNull();
    expect(cards[1]?.querySelector('.today-rhythm-details__actions--inline')).toBeTruthy();
    expect(within(cards[2]!).queryByText(rhythm.description)).toBeNull();
    expect(within(cards[2]!).getByRole('group', {
      name: `Associations for ${rhythm.title}`
    })).toBeTruthy();
    expect(within(cards[2]!).queryByRole('group', { name: /category and linked Foundations/ })).toBeNull();
    expect(cards.map(card => card.querySelector('h3')?.id)).toEqual([
      'today-rhythm-inline-empty-example-title',
      'today-rhythm-inline-empty-example-2-title',
      'today-rhythm-inline-associated-example-title'
    ]);
  });

  it('shows selected category badges without substituting Foundation associations', () => {
    const rhythm = {
      ...todayRhythms[0]!,
      description: '',
      categoryIds: ['marriage', 'faith'] as const,
      primaryFoundationId: 'connection'
    };
    render(
      <>
        <RhythmDetailsDialog
          rhythm={rhythm}
          inline
          people={syntheticPeople.slice(0, 1)}
          onPersonSelect={() => undefined}
          onTend={() => undefined}
          onClose={() => undefined}
        />
        <RhythmDetailsDialog
          rhythm={{
            ...rhythm,
            id: 'inline-foundation-only',
            categoryIds: [],
            primaryFoundationId: 'connection'
          }}
          inline
          onTend={() => undefined}
          onClose={() => undefined}
        />
        <RhythmDetailsDialog
          rhythm={{
            ...rhythm,
            id: 'inline-categories-only',
            title: 'Categories only'
          }}
          inline
          onTend={() => undefined}
          onClose={() => undefined}
        />
      </>
    );

    const [card, foundationOnlyCard, categoriesOnlyCard] = screen.getAllByRole('article');
    expect(card).toBeTruthy();
    expect(foundationOnlyCard).toBeTruthy();
    expect(categoriesOnlyCard).toBeTruthy();
    const associationRow = within(card!).getByRole('group', { name: `Associations for ${rhythm.title}` });
    expect(within(associationRow).getAllByRole('img').map(icon =>
      icon.getAttribute('aria-label')?.replace(/ category.*$/, '')
    )).toEqual(['Faith', 'Marriage']);
    const people = within(associationRow).getAllByRole('button');
    const categoryIcons = within(associationRow).getAllByRole('img');
    expect(associationRow.classList.contains('today-rhythm-details__association-row')).toBe(true);
    expect(people[0]!.getAttribute('aria-label')).toBe('Open synthetic profile for Avery Brooks');
    expect(people[0]!.compareDocumentPosition(categoryIcons[0]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(card!).queryByText('Connection')).toBeNull();
    expect(within(foundationOnlyCard!).queryByRole('group', { name: 'Associated categories' })).toBeNull();
    expect(foundationOnlyCard!.querySelector('.today-rhythm-details__summary')).toBeNull();
    const categoriesOnlyAssociations = within(categoriesOnlyCard!).getByRole('group', {
      name: 'Associations for Categories only'
    });
    expect(within(categoriesOnlyAssociations).getAllByRole('img').map(icon =>
      icon.getAttribute('aria-label')?.replace(/ category.*$/, '')
    )).toEqual(['Faith', 'Marriage']);
    expect(within(categoriesOnlyAssociations).queryByRole('button')).toBeNull();
  });

  it('keeps inline card metadata to People and Categories and shows linked Foundations in Score/Chart details', async () => {
    const user = userEvent.setup();
    const faithPractice = faithPractices[0]!;
    const unmatchedFoundation = parentingFoundations[0]!;
    const foundations = [...marriageFoundations, faithPractice, unmatchedFoundation];
    const rhythm = {
      ...todayRhythms[0]!,
      id: 'card-and-chart-associations',
      title: 'Card and chart associations',
      categoryIds: ['faith', 'marriage'] as const,
      primaryFoundationId: 'connection',
      secondaryFoundationIds: [
        faithPractice.id,
        ...marriageFoundations.filter(foundation => foundation.id !== 'connection').map(foundation => foundation.id),
        unmatchedFoundation.id
      ]
    };
    const props = {
      rhythm,
      people: syntheticPeople,
      foundations,
      onPersonSelect: () => undefined,
      onOpenCategory: () => undefined,
      onOpenFoundation: () => undefined,
      onTend: () => undefined,
      onClose: () => undefined
    };
    const { rerender } = render(
      <RhythmDetailsDialog
        {...props}
        inline
      />
    );

    const associations = screen.getByRole('group', { name: `Associations for ${rhythm.title}` });
    const peopleRow = within(associations).getByRole('group', { name: `People associated with ${rhythm.title}` });
    const categoryGroup = within(associations).getByRole('group', { name: 'Marriage category' });
    expect(peopleRow.compareDocumentPosition(categoryGroup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(associations).getByRole('group', { name: 'Faith category' })).toBeTruthy();
    expect(within(categoryGroup).getByRole('button', { name: /^Marriage category/ })).toBeTruthy();
    expect(associations.querySelector('.today-rhythm-details__association-foundations-row')).toBeNull();
    expect(associations.querySelector('.rhythm-foundation-badges')).toBeNull();

    rerender(<RhythmDetailsDialog {...props} />);
    const detailsDialog = screen.getByRole('dialog');
    await user.click(within(detailsDialog).getByRole('button', {
      name: `View scores and history for ${rhythm.title}`
    }));

    const chartAssociations = within(detailsDialog).getByRole('group', {
      name: `People, categories, and Foundations associated with ${rhythm.title}`
    });
    const peopleGroup = within(chartAssociations).getByRole('group', {
      name: `People associated with ${rhythm.title}`
    });
    const faithGroup = within(chartAssociations).getByRole('group', { name: 'Faith category and linked Foundations' });
    const marriageGroup = within(chartAssociations).getByRole('group', { name: 'Marriage category and linked Foundations' });
    const faithCategory = within(faithGroup).getByRole('button', { name: /^Faith category/ });
    const faithFoundation = within(faithGroup).getByRole('button', {
      name: `Faith Foundation: ${faithPractice.name}`
    });
    const marriageCategory = within(marriageGroup).getByRole('button', { name: /^Marriage category/ });
    const marriageFoundationGroup = within(marriageGroup).getByRole('group', {
      name: `Marriage Foundations linked to ${rhythm.title}`
    });
    const marriageFoundation = within(marriageFoundationGroup).getByRole('button', {
      name: 'Marriage: Connection'
    });
    const unmatchedGroup = within(chartAssociations).getByRole('group', {
      name: `Foundations without an assigned Category for ${rhythm.title}`
    });
    const unmatchedBadge = within(unmatchedGroup).getByRole('button', {
      name: `Parenting: ${unmatchedFoundation.name}`
    });
    expect(peopleGroup.compareDocumentPosition(faithGroup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(faithCategory.compareDocumentPosition(faithFoundation) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(faithGroup.compareDocumentPosition(marriageGroup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(marriageCategory.compareDocumentPosition(marriageFoundation) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(marriageGroup.compareDocumentPosition(unmatchedGroup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(unmatchedBadge.getAttribute('aria-label')).toContain(unmatchedFoundation.name);

    expect(within(marriageFoundationGroup).getByRole('button', {
      name: 'Open 4 more linked Foundations'
    })).toBeTruthy();
    await user.click(within(marriageFoundationGroup).getByRole('button', {
      name: 'Open 4 more linked Foundations'
    }));
    const popover = screen.getByRole('dialog', { name: '4 more linked Foundations' });
    expect(within(popover).getAllByRole('button').map(button => button.getAttribute('aria-label'))).toEqual([
      ...marriageFoundations.slice(2).map(foundation => `Marriage: ${foundation.name}`)
    ]);
  });

  it('does not leave an empty visible Foundation row for an unresolved association', () => {
    const rhythm = {
      ...todayRhythms[0]!,
      id: 'unassigned-finance-foundation',
      title: 'Unassigned Foundation',
      categoryIds: ['marriage'] as const,
      primaryFoundationId: 'missing-foundation'
    };
    render(
      <RhythmDetailsDialog
        rhythm={rhythm}
        initialView="history"
        foundations={[]}
        onOpenFoundation={() => undefined}
        onOpenCategory={() => undefined}
        onTend={() => undefined}
        onClose={() => undefined}
      />
    );

    const detailsDialog = screen.getByRole('dialog');
    const associations = within(detailsDialog).getByRole('group', {
      name: `People and categories associated with ${rhythm.title}`
    });
    expect(within(associations).getByRole('button', { name: /^Marriage(?: category|$)/ })).toBeTruthy();
    expect(within(associations).queryByRole('button', { name: 'Finances: Finance Foundation' })).toBeNull();
    expect(detailsDialog.querySelector('.today-rhythm-details__association-foundations-row')).toBeNull();
    expect(within(detailsDialog).getByText(/1 linked Foundation reference could not be resolved to a Foundation record/))
      .toBeTruthy();
  });

  it('orders the shared inline card as title, full-width description, associations, actions, and footer', () => {
    const rhythm = {
      ...todayRhythms[0]!,
      id: 'full-width-associations',
      title: 'A deliberately long title that wraps naturally without colliding with Edit',
      description: 'A long description wraps within the upper content area without narrowing the associations below.',
      categoryIds: ['marriage'] as const,
      primaryFoundationId: 'connection'
    };
    const props = {
      rhythm,
      inline: true,
      people: syntheticPeople.slice(0, 2),
      onPersonSelect: () => undefined,
      onOpenCategory: () => undefined,
      foundations: marriageFoundations,
      onOpenFoundation: () => undefined,
      onEdit: () => undefined,
      onTend: () => undefined,
      onUndo: () => undefined,
      onClose: () => undefined
    };
    const { rerender } = render(<RhythmDetailsDialog {...props} />);
    const card = screen.getByRole('article', { name: rhythm.title });
    const header = card.querySelector('.today-rhythm-details__header');
    const titleGroup = card.querySelector('.today-rhythm-details__title-group');
    const titleCopy = card.querySelector('.today-rhythm-details__title-copy');
    const actions = card.querySelector('.today-rhythm-details__actions');
    const body = card.querySelector('.today-rhythm-details__body');
    const content = card.querySelector('.today-rhythm-details__content');
    const associations = within(card).getByRole('group', { name: `Associations for ${rhythm.title}` });
    const footer = card.querySelector('.today-rhythm-details__footer');

    expect(within(card).getByText(rhythm.description).parentElement).toBe(titleCopy);
    expect(titleCopy?.parentElement).toBe(titleGroup);
    expect(actions?.parentElement).toBe(content);
    expect(body?.previousElementSibling).toBe(header);
    expect(content?.parentElement).toBe(body);
    expect(associations.parentElement).toBe(content);
    expect(content?.querySelector('.today-rhythm-details__summary')).toBeNull();
    expect(content?.nextElementSibling).toBe(footer);
    expect(content?.firstElementChild).toBe(associations);
    expect(actions?.classList.contains('today-rhythm-details__actions--inline')).toBe(true);
    expect(actions?.classList.contains('today-rhythm-details__actions--inline-with-associations')).toBe(true);
    expect(associations.compareDocumentPosition(actions!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(associations).getAllByRole('button').length).toBeGreaterThan(2);
    expect(within(card).getByRole('button', { name: `Tend ${rhythm.title}` })).toBeTruthy();
    expect(within(card).getByRole('button', {
      name: historyButtonName(`View scores and history for ${rhythm.title}`)
    }).closest('.today-rhythm-details__header')).toBe(header);
    expect(within(card).queryByRole('button', { name: `Edit ${rhythm.title}` })).toBeNull();

    rerender(<RhythmDetailsDialog {...props} archived />);
    expect(screen.queryByRole('button', { name: `Tend ${rhythm.title}` })).toBeNull();
    expect(within(screen.getByRole('article', { name: rhythm.title }))
      .getByRole('group', { name: `Associations for ${rhythm.title}` })).toBeTruthy();

    rerender(<RhythmDetailsDialog {...props} completed />);
    const completedCard = screen.getByRole('article', { name: rhythm.title });
    expect(completedCard.querySelector('.today-rhythm-details__actions--inline')?.parentElement)
      .toBe(completedCard.querySelector('.today-rhythm-details__content'));
    expect(within(completedCard).getByRole('button', {
      name: `Undo completion for ${rhythm.title}`
    })).toBeTruthy();
  });

  it('keeps the quiet edit control beside short and long titles while Close stays separate', () => {
    const onEdit = vi.fn();
    const rhythm = {
      id: 'details-header-rhythm',
      title: 'Short title',
      automation: 'manual' as const,
      status: 'Due today' as const
    };
    const { rerender } = render(
      <RhythmDetailsDialog rhythm={rhythm} onEdit={onEdit} onClose={() => undefined} />
    );

    for (const title of [
      'Pray together',
      'A deliberately long title to see how wrapping does and make sure it still looks'
    ]) {
      const titledRhythm = { ...rhythm, title };
      rerender(
        <RhythmDetailsDialog rhythm={titledRhythm} onEdit={onEdit} onClose={() => undefined} />
      );

      const dialog = screen.getByRole('dialog', { name: title });
      const heading = within(dialog).getByRole('heading', { name: title });
      const editButton = within(dialog).getByRole('button', { name: `Edit ${title}` });
      const closeButton = within(dialog).getByRole('button', { name: 'Close details' });
      const header = heading.closest('header');

      expect(editButton.previousElementSibling).toBe(heading);
      expect(editButton.parentElement).toBe(heading.parentElement);
      expect(editButton.querySelector('.today-rhythm-details__edit-visual')?.getAttribute('aria-hidden')).toBe('true');
      expect(editButton.querySelector('.today-rhythm-details__edit-visual svg')).toBeTruthy();
      expect(closeButton.parentElement).toBe(header);
      expect(closeButton).not.toBe(editButton.parentElement);
    }
  });

  it('keeps the shared edit control keyboard-focusable', async () => {
    const user = userEvent.setup();
    const rhythm = {
      id: 'keyboard-details-header-rhythm',
      title: 'Pray together',
      automation: 'manual' as const,
      status: 'Due today' as const
    };
    render(<RhythmDetailsDialog rhythm={rhythm} onEdit={() => undefined} onClose={() => undefined} />);

    const editButton = screen.getByRole('button', { name: 'Edit Pray together' });
    await user.tab();

    expect(document.activeElement).toBe(editButton);
  });

  it('keeps the named chart/history control available in both Tend states', async () => {
    const user = userEvent.setup();
    const rhythm = todayRhythms[0]!;

    for (const completed of [false, true]) {
      const onClose = vi.fn();
      render(<RhythmDetailsDialog rhythm={rhythm} completed={completed} onClose={onClose} />);
      const dialog = screen.getByRole('dialog', { name: rhythm.title });
      const historyButton = within(dialog).getByRole('button', {
        name: historyButtonName(`View scores and history for ${rhythm.title}`)
      });
      expect(historyButton.querySelector('svg')).toBeTruthy();
      historyButton.focus();
      expect(document.activeElement).toBe(historyButton);
      await user.keyboard('{Enter}');
      expect(within(dialog).getByRole('region', { name: `History for ${rhythm.title}` })).toBeTruthy();
      expect(within(dialog).queryByRole('button', { name: 'Back to rhythm details' })).toBeNull();
      await user.click(within(dialog).getByRole('button', { name: 'Close details' }));
      expect(onClose).toHaveBeenCalledOnce();
      cleanup();
    }
  });

  it('keeps sample Marriage details read-only and exposes associated categories through the history view', async () => {
    const user = userEvent.setup();
    const rhythm = marriageRhythms.find(item => item.id === 'sample-marriage-prayer')!;
    const onClose = vi.fn();
    render(
      <RhythmDetailsDialog
        rhythm={{ ...rhythm, categoryIds: ['faith', 'marriage'] }}
        people={syntheticPeople.slice(0, 2)}
        onPersonSelect={() => undefined}
        onClose={onClose}
      />
    );
    const dialog = screen.getByRole('dialog', { name: rhythm.title });
    expect(within(dialog).getByRole('button', { name: 'Open synthetic profile for Avery Brooks' })).toBeTruthy();
    const metadataRow = within(dialog).getByRole('group', { name: `People and categories associated with ${rhythm.title}` });
    const categoryGroups = within(metadataRow).getAllByRole('group', { name: / category/ });
    expect(categoryGroups.flatMap(group => within(group).getAllByRole('img').map(icon =>
      icon.getAttribute('aria-label')?.replace(/ category.*$/, '')
    ))).toEqual(['Faith', 'Marriage']);
    const historyButton = within(dialog).getByRole('button', {
      name: historyButtonName('View scores and history for Pray Together')
    });
    expect(historyButton.querySelector('svg')).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: /^Tend/ })).toBeNull();
    expect(within(dialog).queryByRole('button', { name: /^Undo/ })).toBeNull();
    expect(within(dialog).queryByRole('button', { name: /Edit/ })).toBeNull();

    await user.click(historyButton);
    expect(within(dialog).getByRole('region', { name: 'History for Pray Together' })).toBeTruthy();
    expect(within(dialog).getByText('Your story starts with the first Tend.')).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: 'Back to rhythm details' })).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Close details' }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('keeps the history control independent of legacy score values', () => {
    const rhythm = marriageRhythms.find(item => item.id === 'sample-marriage-connection')!;
    const { rerender } = render(<RhythmDetailsDialog rhythm={rhythm} onClose={() => undefined} />);

    for (const score of [82, 0, null] as const) {
      rerender(
        <RhythmDetailsDialog
          rhythm={{ ...rhythm, illustrativeScore: score }}
          onClose={() => undefined}
        />
      );
      expect(screen.getByRole('button', {
        name: historyButtonName('View scores and history for Daily Connection')
      })).toBeTruthy();
    }
  });

  it('shows the five Finance Foundations in the catalogue preview without milestone actions', () => {
    render(<CatalogApp />);

    const finance = screen.getByRole('region', { name: 'Finances' });
    for (const name of [
      'Planning & Spending',
      'Saving & Reserves',
      'Debt Reduction',
      'Investing & Future',
      'Generosity'
    ]) {
      expect(within(finance).getByRole('heading', { name })).toBeTruthy();
    }
    expect(within(finance).queryByRole('button', { name: /Mark milestone complete/ })).toBeNull();
  });

  it.each([0, 45, 100])('shows the existing Overall health value %s rather than a placeholder', score => {
    const { container } = render(<OverallHealthValue score={score} />);
    expect(container.querySelector('.ov-score.is-scored')?.textContent).toBe(String(score));
  });
  it('keeps Overall health unscored when no numeric data exists', () => {
    const { container } = render(<OverallHealthValue score={null} />);
    expect(container.querySelector('.ov-score.neutral')?.textContent).toBe('—');
  });

  it('clamps shared score-meter markers to endpoints and omits the marker when unavailable', () => {
    const { rerender, container } = render(<ScoreMeter label="Synthetic score" score={0} markerPlacement="below" />);
    let meter = screen.getByRole('meter', { name: 'Synthetic score' });
    let marker = container.querySelector<HTMLElement>('.preview-score-marker');
    expect(meter.getAttribute('aria-valuenow')).toBe('0');
    expect(meter.classList.contains('red')).toBe(true);
    expect(meter.style.getPropertyValue('--score')).toBe('0%');
    expect(marker?.style.getPropertyValue('--score')).toBe('0%');
    expect(meter.classList.contains('preview-score-meter--marker-below')).toBe(true);

    rerender(<ScoreMeter label="Synthetic score" score={50} markerPlacement="below" />);
    meter = screen.getByRole('meter', { name: 'Synthetic score' });
    marker = container.querySelector<HTMLElement>('.preview-score-marker');
    expect(meter.getAttribute('aria-valuenow')).toBe('50');
    expect(marker?.style.getPropertyValue('--score')).toBe('50%');

    rerender(<ScoreMeter label="Synthetic score" score={100} markerPlacement="below" />);
    meter = screen.getByRole('meter', { name: 'Synthetic score' });
    marker = container.querySelector<HTMLElement>('.preview-score-marker');
    expect(meter.getAttribute('aria-valuenow')).toBe('100');
    expect(marker?.style.getPropertyValue('--score')).toBe('100%');

    rerender(<ScoreMeter label="Synthetic score" score={150} />);
    meter = screen.getByRole('meter', { name: 'Synthetic score' });
    marker = container.querySelector<HTMLElement>('.preview-score-marker');
    expect(meter.getAttribute('aria-valuenow')).toBe('100');
    expect(marker?.style.getPropertyValue('--score')).toBe('100%');

    rerender(<ScoreMeter label="Marriage score unavailable" score={null} markerPlacement="below" />);
    meter = screen.getByRole('meter', { name: 'Marriage score unavailable' });
    expect(meter.getAttribute('aria-valuenow')).toBeNull();
    expect(meter.getAttribute('aria-valuetext')).toBe('Score unavailable');
    expect(container.querySelector('.preview-score-marker')).toBeNull();
  });

  it('renders Foundation fills proportionally, distinguishes zero from unavailable, and has no triangle', () => {
    const { rerender, container } = render(
      <FoundationProgress label="Foundation example score" score={0} />
    );
    let meter = screen.getByRole('meter', { name: 'Foundation example score' });
    let fill = container.querySelector<HTMLElement>('.foundation-progress__fill');
    expect(meter.getAttribute('aria-valuenow')).toBe('0');
    expect(fill?.style.width).toBe('0%');
    expect(fill?.classList.contains('red')).toBe(true);
    expect(container.querySelector('.preview-score-marker')).toBeNull();

    rerender(<FoundationProgress label="Foundation example score" score={46} />);
    meter = screen.getByRole('meter', { name: 'Foundation example score' });
    fill = container.querySelector<HTMLElement>('.foundation-progress__fill');
    expect(meter.getAttribute('aria-valuenow')).toBe('46');
    expect(fill?.style.width).toBe('46%');
    expect(fill?.classList.contains('red')).toBe(true);

    rerender(<FoundationProgress label="Foundation example score" score={null} />);
    meter = screen.getByRole('meter', { name: 'Foundation example score' });
    fill = container.querySelector<HTMLElement>('.foundation-progress__fill');
    expect(meter.getAttribute('aria-valuenow')).toBeNull();
    expect(meter.getAttribute('aria-valuetext')).toBe('Score unavailable');
    expect(fill?.style.width).toBe('0%');
    expect(fill?.classList.contains('neutral')).toBe(true);
    expect(container.querySelector('.preview-score-marker')).toBeNull();
  });

  it('uses the same score tone for compact Foundation numbers and fills across categories', () => {
    const categories = [
      { foundation: faithPractices[0]!, score: 100, tone: 'green' },
      { foundation: marriageFoundations[0]!, score: 50, tone: 'yellow' },
      { foundation: parentingFoundations[0]!, score: 18, tone: 'red' }
    ] as const;
    const { container } = render(
      <>
        {categories.map(({ foundation, score }) => (
          <FoundationCard
            key={foundation.id}
            foundation={foundation}
            variant="compact"
            score={score}
          />
        ))}
      </>
    );

    const cards = container.querySelectorAll('.foundation-card--compact');
    expect(cards).toHaveLength(3);
    categories.forEach(({ score, tone }, index) => {
      const card = cards[index]!;
      const number = card.querySelector('.foundation-card__score');
      const fill = card.querySelector('.foundation-progress__fill');
      expect(number?.textContent).toBe(String(score));
      expect(number?.classList.contains(tone)).toBe(true);
      expect(fill?.classList.contains(tone)).toBe(true);
      expect(fill?.getAttribute('style')).toContain(`width: ${score}%`);
    });
  });

  it('rounds calculated Foundation Health for display while preserving the exact meter value', () => {
    const { container } = render(
      <FoundationCard
        foundation={{ ...marriageFoundation, name: 'Calculated Foundation' }}
        variant="compact"
        score={65.2875}
        scoreLabel="Calculated Foundation Health score"
      />
    );

    expect(container.querySelector('.foundation-card__score')?.textContent).toBe('66');
    expect(screen.getByRole('meter', { name: 'Calculated Foundation Health score' }).getAttribute('aria-valuenow'))
      .toBe('65.2875');
    expect(container.querySelector('.foundation-progress__fill')?.getAttribute('style'))
      .toContain('width: 65.2875%');
  });

  it('keeps zero and unavailable Foundation row values distinguishable and keyboard-actionable', async () => {
    const user = userEvent.setup();
    const foundation = { ...marriageFoundation, id: 'foundation-score-example', name: 'Sample Foundation' };
    const onSelect = vi.fn();
    const { rerender, container } = render(
      <FoundationCard
        foundation={foundation}
        variant="compact"
        illustrativeScore={0}
        rhythmCoverage={{ scored: 0, total: 2 }}
        onSelect={onSelect}
      />
    );
    let row = screen.getByRole('button', { name: /Open Sample Foundation foundation details, illustrative score 0 out of 100/ });
    const zeroScore = row.querySelector('.foundation-card__score');
    const zeroChevron = row.querySelector('.foundation-card__chevron');
    expect(zeroScore?.textContent).toBe('0');
    const zeroFill = row.querySelector('.foundation-progress__fill');
    expect(zeroFill?.getAttribute('style')).toContain('width: 0%');
    expect(zeroScore?.classList.contains('red')).toBe(true);
    expect(zeroFill?.classList.contains('red')).toBe(true);
    expect(zeroChevron?.textContent).toBe('›');
    expect(Boolean(zeroScore && zeroChevron && (zeroScore.compareDocumentPosition(zeroChevron) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
    expect(row.querySelector('.preview-score-marker')).toBeNull();
    expect(row.querySelector('button')).toBeNull();

    row.focus();
    expect(document.activeElement).toBe(row);
    await user.keyboard('{Enter}');
    expect(onSelect).toHaveBeenCalledOnce();

    rerender(
      <FoundationCard
        foundation={foundation}
        variant="compact"
        illustrativeScore={null}
        rhythmCoverage={{ scored: 0, total: 2 }}
        onSelect={onSelect}
      />
    );
    row = screen.getByRole('button', { name: /Open Sample Foundation foundation details, score unavailable/ });
    const unavailableScore = row.querySelector('.foundation-card__score');
    const unavailableFill = row.querySelector('.foundation-progress__fill');
    expect(unavailableScore?.textContent).toBe('—');
    expect(unavailableScore?.classList.contains('neutral')).toBe(true);
    expect(unavailableFill?.getAttribute('style')).toContain('width: 0%');
    expect(unavailableFill?.classList.contains('neutral')).toBe(true);
    expect(row.querySelector('.foundation-card__chevron')?.textContent).toBe('›');
    expect(container.querySelector('.preview-score-marker')).toBeNull();
  });

  it('uses score colors for available values and the unavailable badge treatment only for a dash', () => {
    const { rerender, container } = render(<CategoryHealthBadge score={30} appearance="rounded" />);
    let badge = container.querySelector('.ma-score');
    expect(badge?.textContent).toBe('30');
    expect(badge?.classList.contains('red')).toBe(true);
    expect(badge?.classList.contains('category-health-badge')).toBe(true);
    expect(badge?.classList.contains('ma-score--unavailable')).toBe(false);

    rerender(<CategoryHealthBadge score={36.25} appearance="rounded" />);
    badge = container.querySelector('.ma-score');
    expect(badge?.textContent).toBe('37');
    expect(badge?.classList.contains('ma-score--unavailable')).toBe(false);

    rerender(<CategoryHealthBadge score={0} appearance="rounded" />);
    badge = container.querySelector('.ma-score');
    expect(badge?.textContent).toBe('0');
    expect(badge?.classList.contains('red')).toBe(true);
    expect(badge?.classList.contains('ma-score--unavailable')).toBe(false);

    rerender(<CategoryHealthBadge score={null} appearance="rounded" />);
    badge = container.querySelector('.ma-score');
    expect(badge?.textContent).toBe('—');
    expect(badge?.classList.contains('neutral')).toBe(true);
    expect(badge?.classList.contains('ma-score--unavailable')).toBe(true);
  });

  it('keeps Foundation headers focused on their icon, title, and description', () => {
    const community = faithPractices.find(item => item.id === 'faith-community')!;
    const sabbath = faithPractices.find(item => item.id === 'faith-sabbath')!;
    const { container } = render(
      <>
        <FoundationDetailHeader
          foundation={community}
          headingId="community-title"
          backLabel="All Foundations"
          onBack={() => undefined}
        />
        <FoundationDetailHeader
          foundation={sabbath}
          headingId="sabbath-title"
          backLabel="All Foundations"
          onBack={() => undefined}
        />
      </>
    );

    const [communityHeader, sabbathHeader] = container.querySelectorAll('.foundation-detail-header');
    expect(within(communityHeader as HTMLElement).getByRole('heading', { name: 'Community' })).toBeTruthy();
    expect(within(communityHeader as HTMLElement).getByText(community.description)).toBeTruthy();
    expect(within(sabbathHeader as HTMLElement).getByText(sabbath.description)).toBeTruthy();
    expect(communityHeader?.parentElement?.classList.contains('page-hero-header-stack')).toBe(true);
    expect(within(communityHeader?.parentElement as HTMLElement)
      .getByRole('button', { name: 'All Foundations' })).toBeTruthy();
    expect(communityHeader?.querySelectorAll('.foundation-detail-header__circle').length).toBe(3);
    expect(communityHeader?.querySelector('.foundation-detail-header__circles')?.getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelector('.foundation-detail-header__actions')).toBeNull();
    expect(container.querySelector('.foundation-detail-header .category-health-badge')).toBeNull();
  });

  it('formats a fractional shared Score/Chart button to a whole number and keeps the full-precision tone', () => {
    const rhythm = todayRhythms[0]!;
    render(
      <RhythmDetailsDialog
        rhythm={{ ...rhythm, id: 'fractional-score-inline' }}
        inline
        rhythmScores={scoreMap('fractional-score-inline', 49.6)}
        onClose={() => undefined}
      />
    );

    const scoreButton = screen.getByRole('button', {
      name: historyButtonName(`View scores and history for ${rhythm.title}, Health 50 out of 100`)
    });
    expect(scoreButton.getAttribute('data-score-tone')).toBe('red');
    expect(scoreButton.querySelector('.today-rhythm-details__history-score')?.textContent).toBe('50');
  });

  it('shows only explicitly synthetic zero, midpoint, and full-scale catalogue meters', () => {
    render(<CatalogApp />);
    expect(screen.getByRole('heading', { name: 'Score meter examples · synthetic UI only' })).toBeTruthy();
    for (const score of [0, 50, 100]) {
      const meter = screen.getByRole('meter', { name: `Synthetic score meter example: ${score} out of 100` });
      expect(meter.getAttribute('aria-valuenow')).toBe(String(score));
      expect(meter.classList.contains('preview-score-meter--marker-below')).toBe(true);
    }
    expect(screen.getByText(/no Marriage score is calculated or implied/i)).toBeTruthy();
  });

  it('maps approved Marriage SVGs by stable identity and uses an inert fallback for unknown icons', () => {
    const { container, rerender } = render(
      <MarriageIcon group="foundations" id="connection" className="mapped-icon" />
    );
    let icon = container.querySelector<HTMLElement>('.marriage-svg-icon');
    const connectionSource = decodeURIComponent(icon?.style.getPropertyValue('--marriage-icon') ?? '');
    expect(connectionSource).toContain("viewBox='0 0 64 64'");
    expect(connectionSource).toContain("cx='20' cy='16' r='8'");
    expect(connectionSource).toContain("stroke-width='5'");
    expect(connectionSource).toContain("M43 48.35");
    expect(icon?.getAttribute('aria-hidden')).toBe('true');

    rerender(<MarriageIcon group="rhythms" id="date-night" />);
    icon = container.querySelector<HTMLElement>('.marriage-svg-icon');
    expect(decodeURIComponent(icon?.style.getPropertyValue('--marriage-icon') ?? '')).toContain("aria-label='Date Night'");
    expect(icon?.getAttribute('aria-hidden')).toBe('true');

    rerender(<MarriageIcon group="foundations" id="not-a-known-foundation" />);
    expect(container.querySelector('.marriage-svg-icon')).toBeNull();
    expect(container.querySelector('[aria-hidden="true"]')?.textContent).toBe('♡');
  });

  it('maps the supplied Flexibility line icon alongside the Health & Fitness foundation icons', () => {
    const foundationIds = ['health-strength', 'health-cardio', 'health-weight', 'health-flexibility'];
    const { container } = render(
      <div>
        {foundationIds.map(id => (
          <MarriageIcon key={id} group="foundations" id={id} />
        ))}
      </div>
    );
    const icons = [...container.querySelectorAll<HTMLElement>('.marriage-svg-icon')];

    expect(icons).toHaveLength(4);
    expect(icons.every(icon => icon.getAttribute('aria-hidden') === 'true')).toBe(true);
    expect(icons.every(icon => icon.className === 'marriage-svg-icon')).toBe(true);
    const flexibilityIconSource = decodeURIComponent(
      icons[3]!.style.getPropertyValue('--marriage-icon')
    );
    expect(flexibilityIconSource).toContain('<circle');
    expect(flexibilityIconSource).toContain('<path');
    expect(icons[3]!.classList.contains('marriage-svg-icon')).toBe(true);
    expect(healthFlexibilitySvg).toContain('viewBox="0 0 32 32"');
    expect(healthFlexibilitySvg).toContain('fill="none"');
    expect(healthFlexibilitySvg).toContain('<circle');
    expect(healthFlexibilitySvg).toContain('<path');
    expect(healthFlexibilitySvg).not.toContain('<image');
    expect(healthFlexibilitySvg).toContain('stroke="currentColor"');
    expect(healthFlexibilitySvg).toContain('stroke-width="3.7"');
    expect(healthFlexibilitySvg).toContain('M5 26 12 14 Q15 10 21 11');
    expect(healthFlexibilitySvg).toContain('M12 15 18 26');
    expect(healthFlexibilitySvg).toContain('M21 4 23 24');
    expect(healthFlexibilitySvg).toContain('cx="27" cy="12" r="2.7"');
    expect(flexibilityIconSource).toContain("viewBox='0 0 32 32'");
    expect(flexibilityIconSource).toContain("stroke-width='3.7'");
  });

  it('preserves the existing ID-specific icons for representative non-Cardio Foundations', () => {
    const foundationIds = ['health-strength', 'faith-sabbath', 'finance-planning-spending', 'connection'];
    const { container } = render(
      <>
        <div data-testid="foundation-icons">
          {foundationIds.map(id => <FoundationIcon key={id} id={id} />)}
        </div>
        <div data-testid="existing-icons">
          {foundationIds.map(id => <MarriageIcon key={id} group="foundations" id={id} />)}
        </div>
      </>
    );
    const readIconSources = (selector: string) => [...container.querySelectorAll<HTMLElement>(selector)]
      .map(icon => icon.style.getPropertyValue('--marriage-icon'));
    const foundationSources = readIconSources('[data-testid="foundation-icons"] .marriage-svg-icon');
    const existingSources = readIconSources('[data-testid="existing-icons"] .marriage-svg-icon');

    expect(foundationSources).toEqual(existingSources);
    expect(new Set(foundationSources).size).toBe(foundationIds.length);
  });

  it('provides approved icon mappings for each retained Marriage Foundation and populated Rhythm', () => {
    const expectedFoundationLabels = [
      'Connection', 'Communication', 'Fun & Adventure', 'Spiritual Growth', 'Partnership', 'Intimacy'
    ];
    expect(marriageFoundations.map(item => item.name)).toEqual(expectedFoundationLabels);
    for (const foundation of marriageFoundations) {
      expect(foundation.iconId).toBe(foundation.id);
    }
    const supportedRhythmIcons = marriageRhythms.map(rhythm => rhythm.iconId);
    expect(supportedRhythmIcons).toEqual(['daily-connection', 'date-night', 'pray-together', 'dream-together']);
    expect(marriageExampleFixtures.empty.foundations.map(item => item.id)).toEqual(marriageFoundations.map(item => item.id));

    const { container } = render(
      <>
        {marriageFoundations.map(foundation => (
          <MarriageIcon key={foundation.id} group="foundations" id={foundation.iconId ?? foundation.id} />
        ))}
        {marriageRhythms.map(rhythm => (
          <MarriageIcon key={rhythm.id} group="rhythms" id={rhythm.iconId ?? ''} />
        ))}
      </>
    );
    const mappedIcons = [...container.querySelectorAll<HTMLElement>('.marriage-svg-icon')];
    expect(mappedIcons).toHaveLength(10);
    const sources = mappedIcons.map(icon => decodeURIComponent(icon.style.getPropertyValue('--marriage-icon')));
    const expectedFoundationSymbols = [
      "viewBox='0 0 64 64'",
      'M14 9a2 2 0 0 1-2 2H6',
      'm16.24 7.76-1.804 5.411',
      'M7 20h10',
      'm11 17 2 2',
      'M19 14c1.49-1.46'
    ];
    expectedFoundationSymbols.forEach((symbol, index) => {
      expect(sources[index]).toContain(symbol);
    });
    for (const rhythmLabel of ['Daily Connection', 'Date Night', 'Pray Together', 'Dream Together']) {
      expect(sources.some(source => source.includes(`aria-label='${rhythmLabel}'`))).toBe(true);
    }
    expect(mappedIcons.every(icon => icon.getAttribute('aria-hidden') === 'true')).toBe(true);
  });
});
