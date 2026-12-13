import type { RhythmPreview } from './preview-data.ts';
import type { TimeBlockSettings } from './time-blocks.ts';
import { currentTodayBlock, selectTodayPlanSections } from './today-plan.ts';
import type { TodayPlanSection } from './today-plan.ts';

/** Home-only ordering. Existing eligibility, targets, and completion logic are inputs. */
export function selectHomeTodayPresentation(
  rhythms: readonly RhythmPreview[],
  tendedIds: ReadonlySet<string>,
  instant: Date,
  settings: TimeBlockSettings
) {
  const sections = selectTodayPlanSections(rhythms, 'all-today', instant, settings);
  const activeSections = sections.filter(section => section.category !== 'snoozed');
  const snoozedSections = sections.filter(section => section.category === 'snoozed');
  const activeRhythmIds = new Set(activeSections.flatMap(section => section.rhythms.map(rhythm => rhythm.id)));
  const snoozedIds = new Set(snoozedSections.flatMap(section => section.rhythms.map(rhythm => rhythm.id)));
  const flexible: TodayPlanSection = {
    id: 'flexible', title: 'Flexible', category: 'anytime',
    rhythms: [...activeSections.filter(section => section.category !== 'scheduled').flatMap(section => section.rhythms),
      ...rhythms.filter(rhythm => !activeRhythmIds.has(rhythm.id) && !snoozedIds.has(rhythm.id))]
  };
  const groups = [
    ...activeSections.filter(section => section.category === 'scheduled'),
    flexible,
    ...snoozedSections
  ].filter(section => section.rhythms.length > 0);
  const currentId = currentTodayBlock(instant, settings);
  const dueNow = groups.find(group => group.id === currentId)?.rhythms.filter(rhythm => !tendedIds.has(rhythm.id)) ?? [];
  let featured = dueNow;
  let featuredGroup = groups.find(group => group.id === currentId);
  let featuredKind: 'now' | 'next' = 'now';
  if (featured.length === 0) {
    const minute = instant.getHours() * 60 + instant.getMinutes();
    featuredGroup = groups.find(group => group.category === 'scheduled'
      && settings.blocks.some(block => block.id === group.id
        && Number(block.start.slice(0, 2)) * 60 + Number(block.start.slice(3)) > minute)
      && group.rhythms.some(rhythm => !tendedIds.has(rhythm.id)));
    featuredGroup ??= flexible.rhythms.some(rhythm => !tendedIds.has(rhythm.id)) ? flexible : undefined;
    const next = featuredGroup?.rhythms.find(rhythm => !tendedIds.has(rhythm.id));
    featured = next ? [next] : [];
    featuredKind = 'next';
  }
  const featuredIds = new Set(featured.map(rhythm => rhythm.id));
  return {
    featured, featuredGroup, featuredKind,
    groups: groups.map(group => ({ ...group, rhythms: group.category === 'snoozed'
      ? group.rhythms
      : group.rhythms.filter(rhythm => !featuredIds.has(rhythm.id)),
      total: group.rhythms.length,
      tended: group.rhythms.filter(rhythm => tendedIds.has(rhythm.id)).length
    })).filter(group => group.rhythms.length > 0)
  };
}
