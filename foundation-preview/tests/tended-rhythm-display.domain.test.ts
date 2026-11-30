import { describe, expect, it } from 'vitest';
import {
  selectTendedRhythmDisplayItems,
  selectTendedRhythmSectionOrder
} from '../src/domain/category-rhythms.ts';
import type { RhythmPreview } from '../src/domain/preview-data.ts';

const rhythm = (id: string, title: string, completionHistory?: RhythmPreview['completionHistory']): RhythmPreview => ({
  id,
  title,
  automation: 'manual',
  status: 'Due today',
  ...(completionHistory ? { completionHistory } : {})
});

describe('tended Rhythm display items', () => {
  it('preserves schedule order while formatting saved local completion times', () => {
    const rhythms = [
      rhythm('late', 'Evening walk', [{
        id: 'late-completion',
        effectiveDate: '2026-03-10',
        localTime: '17:30',
        completedAt: '2026-03-10T21:30:00.000Z'
      }]),
      rhythm('early', 'Morning prayer', [{
        id: 'early-completion',
        effectiveDate: '2026-03-10',
        localTime: '07:12',
        completedAt: '2026-03-10T11:12:00.000Z'
      }])
    ];

    expect(selectTendedRhythmDisplayItems(
      rhythms,
      new Set(['late', 'early']),
      '2026-03-10'
    ).map(item => [item.rhythm.id, item.timeLabel])).toEqual([
      ['late', 'Tended 5:30 pm'],
      ['early', 'Tended 7:12 am']
    ]);
  });

  it('marks a prior-day completion as carry-over without treating older history as today', () => {
    const rhythms = [
      rhythm('yesterday', 'Stretch', [{
        id: 'yesterday-completion',
        effectiveDate: '2026-03-09',
        localTime: '22:05',
        completedAt: '2026-03-10T02:05:00.000Z'
      }]),
      rhythm('earlier', 'Weekly planning', [{
        id: 'earlier-completion',
        effectiveDate: '2026-03-06',
        localTime: '16:00',
        completedAt: '2026-03-06T20:00:00.000Z'
      }])
    ];

    expect(selectTendedRhythmDisplayItems(
      rhythms,
      new Set(['yesterday', 'earlier']),
      '2026-03-10'
    ).map(item => [item.rhythm.id, item.timeLabel, item.carriesOver])).toEqual([
      ['yesterday', 'Tended yesterday', true],
      ['earlier', 'Tended 4 days ago', true]
    ]);
  });

  it('does not invent a time when only a tended state is available', () => {
    const rows = selectTendedRhythmDisplayItems(
      [rhythm('legacy', 'Legacy Rhythm')],
      new Set(['legacy']),
      '2026-03-10'
    );

    expect(rows).toEqual([{
      rhythm: rhythm('legacy', 'Legacy Rhythm'),
      timeLabel: 'Tended today',
      carriesOver: false
    }]);
  });

  it('puts untended cards first and sorts tended cards by completion timestamp newest first', () => {
    const rhythms = [
      rhythm('first', 'First', [{
        id: 'first-completion',
        effectiveDate: '2026-03-10',
        localTime: '10:00',
        completedAt: '2026-03-10T14:00:00.000Z'
      }]),
      rhythm('untended-a', 'Untended A'),
      rhythm('second', 'Second', [{
        id: 'second-completion',
        effectiveDate: '2026-03-10',
        localTime: '16:00',
        completedAt: '2026-03-10T20:00:00.000Z'
      }]),
      rhythm('untended-b', 'Untended B')
    ];
    const displayItems = selectTendedRhythmDisplayItems(
      rhythms,
      new Set(['first', 'second']),
      '2026-03-10'
    );
    expect(selectTendedRhythmSectionOrder(
      rhythms,
      new Set(['first', 'second']),
      displayItems
    ).map(item => item.id)).toEqual([
      'untended-a',
      'untended-b',
      'second',
      'first'
    ]);
  });

  it('does not use save times and keeps ties and unavailable timestamps stable', () => {
    const tiedAt = '2026-03-10T18:00:00.000Z';
    const rhythms = [
      rhythm('tie-one', 'Tie one', [{
        id: 'tie-one-completion',
        effectiveDate: '2026-03-10',
        localTime: '14:00',
        completedAt: tiedAt,
        recordedAt: '2026-03-11T01:00:00.000Z'
      }]),
      rhythm('no-time', 'No time'),
      rhythm('tie-two', 'Tie two', [{
        id: 'tie-two-completion',
        effectiveDate: '2026-03-10',
        localTime: '14:00',
        completedAt: tiedAt,
        recordedAt: '2026-03-09T01:00:00.000Z'
      }])
    ];
    const displayItems = selectTendedRhythmDisplayItems(
      rhythms,
      new Set(['tie-one', 'tie-two', 'no-time']),
      '2026-03-10'
    );
    expect(selectTendedRhythmSectionOrder(
      rhythms,
      new Set(['tie-one', 'tie-two', 'no-time']),
      displayItems
    ).map(item => item.id)).toEqual(['tie-one', 'tie-two', 'no-time']);

    const withoutTime = selectTendedRhythmSectionOrder(
      [rhythm('unknown-a', 'Unknown A'), rhythm('unknown-b', 'Unknown B')],
      new Set(['unknown-a', 'unknown-b']),
      selectTendedRhythmDisplayItems(
        [rhythm('unknown-a', 'Unknown A'), rhythm('unknown-b', 'Unknown B')],
        new Set(['unknown-a', 'unknown-b']),
        '2026-03-10'
      )
    );
    expect(withoutTime.map(item => item.id)).toEqual(['unknown-a', 'unknown-b']);
  });

  it('handles a backdated completion without treating it as current-date evidence', () => {
    const rhythms = [
      rhythm('backdated', 'Backdated', [{
        id: 'backdated-completion',
        effectiveDate: '2026-03-09',
        localTime: '22:00',
        completedAt: '2026-03-10T02:00:00.000Z'
      }])
    ];
    const items = selectTendedRhythmDisplayItems(
      rhythms,
      new Set(['backdated']),
      '2026-03-10'
    );
    expect(items).toHaveLength(1);
    expect(items[0]?.carriesOver).toBe(true);
    expect(items[0]?.dateTime).toBe('2026-03-10T02:00:00.000Z');
  });

  it('leaves legacy local completion times unordered when no actual timestamp is available', () => {
    const rhythms = [
      rhythm('legacy-late', 'Legacy late', [{
        id: 'legacy-late-completion',
        effectiveDate: '2026-03-10',
        localTime: '21:00',
        timeZone: 'America/Los_Angeles'
      }]),
      rhythm('legacy-early', 'Legacy early', [{
        id: 'legacy-early-completion',
        effectiveDate: '2026-03-10',
        localTime: '08:00',
        timeZone: 'Asia/Tokyo'
      }])
    ];
    const tended = new Set(rhythms.map(item => item.id));
    const displayItems = selectTendedRhythmDisplayItems(rhythms, tended, '2026-03-10');
    expect(displayItems.map(item => item.dateTime)).toEqual([undefined, undefined]);
    expect(selectTendedRhythmSectionOrder(rhythms, tended, displayItems)
      .map(item => item.id)).toEqual(['legacy-late', 'legacy-early']);
  });
});
