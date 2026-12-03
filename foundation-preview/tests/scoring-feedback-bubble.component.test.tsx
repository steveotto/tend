import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { ScoringFeedbackBubble } from '../src/components/ScoringFeedbackBubble.tsx';
import type { ScoringFeedbackImpact } from '../src/domain/scoring-feedback.ts';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function impact(overrides: Partial<ScoringFeedbackImpact> = {}): ScoringFeedbackImpact {
  return {
    completionId: 'completion-1',
    rhythmId: 'rhythm-1',
    rhythmTitle: 'Breakfast Devo',
    rhythm: {
      id: 'rhythm-1',
      type: 'rhythm',
      before: 97.6,
      after: 100,
      change: 'increased',
      consistency: { before: 62, after: 63 },
      onTrack: { before: 80, after: 80 }
    },
    affected: [],
    hasScoreIncrease: true,
    ...overrides
  };
}

describe('scoring feedback bubble', () => {
  it('shows only the title, displayed change, and existing Rhythm score badges', () => {
    const opener = document.createElement('button');
    opener.textContent = 'Tend Breakfast Devo';
    document.body.append(opener);
    opener.focus();
    render(<ScoringFeedbackBubble impact={impact()} onDismiss={() => undefined} />);

    const bubble = screen.getByRole('button', {
      name: 'Dismiss scoring feedback for Breakfast Devo'
    });
    const scores = bubble.querySelectorAll('.scoring-feedback__scorebox');
    expect(bubble.textContent).toContain('Breakfast Devo');
    expect(bubble.textContent).toContain('+2');
    expect(bubble.textContent).not.toMatch(/tended|Undo|View impact/i);
    expect([...scores].map(score => score.textContent?.trim())).toEqual(['98', '100']);
    expect(bubble.querySelector('.scoring-feedback__arrow')?.textContent).toBe('→');
    expect(screen.getByRole('status').textContent)
      .toContain('Rhythm Health 98 to 100. Health change +2.');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it('omits a badge for unchanged displayed values, and preserves unavailable and negative states', () => {
    const unchanged = impact({
      rhythm: {
        id: 'rhythm-1',
        type: 'rhythm',
        before: 98.1,
        after: 98.3,
        change: 'increased',
        consistency: { before: null, after: null },
        onTrack: { before: null, after: null }
      }
    });
    const { rerender } = render(
      <ScoringFeedbackBubble impact={unchanged} onDismiss={() => undefined} />
    );
    let bubble = screen.getByRole('button', { name: 'Dismiss scoring feedback for Breakfast Devo' });
    expect([...bubble.querySelectorAll('.scoring-feedback__scorebox')]
      .map(score => score.textContent?.trim())).toEqual(['99', '99']);
    expect(bubble.querySelector('.scoring-feedback__badge')).toBeNull();
    expect(bubble.textContent).not.toContain('+0');

    rerender(
      <ScoringFeedbackBubble
        impact={impact({
          rhythm: {
            id: 'rhythm-1',
            type: 'rhythm',
            before: null,
            after: 100,
            change: 'became-scored',
            consistency: { before: null, after: null },
            onTrack: { before: null, after: null }
          }
        })}
        onDismiss={() => undefined}
      />
    );
    bubble = screen.getByRole('button', { name: 'Dismiss scoring feedback for Breakfast Devo' });
    expect(bubble.textContent).toContain('Now scored');
    expect(bubble.querySelector('.scoring-feedback__scorebox')?.textContent?.trim()).toBe('—');
    expect([...bubble.querySelectorAll('.scoring-feedback__scorebox')][1]?.textContent?.trim())
      .toBe('100');

    rerender(
      <ScoringFeedbackBubble
        impact={impact({
          rhythm: {
            id: 'rhythm-1',
            type: 'rhythm',
            before: 100,
            after: 99,
            change: 'decreased',
            consistency: { before: 90, after: 90 },
            onTrack: { before: 80, after: 80 }
          },
          hasScoreIncrease: false
        })}
        onDismiss={() => undefined}
      />
    );
    bubble = screen.getByRole('button', { name: 'Dismiss scoring feedback for Breakfast Devo' });
    expect(bubble.textContent).toContain('-1');
    expect(bubble.querySelector('.scoring-feedback__badge--negative')).toBeTruthy();
    expect([...bubble.querySelectorAll('.scoring-feedback__scorebox')]
      .map(score => score.textContent?.trim())).toEqual(['100', '99']);
  });

  it('holds its readable period while hovered or keyboard-focused, then dismisses', () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    render(<ScoringFeedbackBubble impact={impact()} onDismiss={onDismiss} />);
    const bubble = screen.getByRole('button', {
      name: 'Dismiss scoring feedback for Breakfast Devo'
    });

    act(() => { vi.advanceTimersByTime(180); });
    expect(bubble.getAttribute('data-phase')).toBe('visible');
    fireEvent.pointerEnter(bubble);
    act(() => { vi.advanceTimersByTime(5000); });
    expect(onDismiss).not.toHaveBeenCalled();

    fireEvent.pointerLeave(bubble);
    bubble.focus();
    act(() => { vi.advanceTimersByTime(5000); });
    expect(onDismiss).not.toHaveBeenCalled();
    bubble.blur();
    act(() => { vi.advanceTimersByTime(2000); });
    expect(bubble.getAttribute('data-phase')).toBe('exiting');
    act(() => { vi.advanceTimersByTime(160); });
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it('dismisses by keyboard activation and displays queued bubbles sequentially', async () => {
    const user = userEvent.setup();
    function QueueHarness() {
      const [queue, setQueue] = useState([
        impact(),
        impact({
          completionId: 'completion-2',
          rhythmId: 'rhythm-2',
          rhythmTitle: 'Evening reflection'
        })
      ]);
      const current = queue[0];
      return current ? (
        <ScoringFeedbackBubble
          key={current.completionId}
          impact={current}
          onDismiss={() => setQueue(items => items.slice(1))}
        />
      ) : null;
    }

    render(<QueueHarness />);
    let bubble = screen.getByRole('button', {
      name: 'Dismiss scoring feedback for Breakfast Devo'
    });
    bubble.focus();
    await user.keyboard('{Enter}');
    expect(bubble.getAttribute('data-phase')).toBe('exiting');
    bubble = await screen.findByRole('button', {
      name: 'Dismiss scoring feedback for Evening reflection'
    });
    expect(document.querySelectorAll('.scoring-feedback-bubble')).toHaveLength(1);
    expect(bubble.getAttribute('data-phase')).toBe('entering');
  });
});
