import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ScoringFeedbackBubble } from '../src/components/ScoringFeedbackBubble.tsx';
import type { FeedbackCategory } from '../src/components/ScoringFeedbackBubble.tsx';
import type { ScoringFeedbackImpact } from '../src/domain/scoring-feedback.ts';
afterEach(() => { cleanup(); vi.useRealTimers(); });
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



const increased = { label: 'Marriage', before: 0, after: 28 };
function Example({ category = increased, dismiss = () => {} }: {
  category?: FeedbackCategory; dismiss?: () => void;
}) {
  const [open, setOpen] = useState(true);
  return <><button>Page control</button>{open && <ScoringFeedbackBubble impact={impact({ rhythm: { ...impact().rhythm, before: category.before, after: category.after } })}
    category={category} onDismiss={() => { dismiss(); setOpen(false); }} />}</>;
}
function finishFade() { act(() => vi.advanceTimersByTime(200)); }

describe('quiet completion celebration', () => {
  it('shows the actual category scores, title, delta and polite announcement', () => {
    render(<Example />);
    const panel = screen.getByRole('button', { name: 'Dismiss scoring feedback for Breakfast Devo' });
    expect(panel.textContent).toContain('Breakfast Devo tended!');
    expect(panel.textContent).toContain('Marriage · Rhythm health rose');
    expect(panel.querySelector('[aria-label="Before: 0"]')?.textContent).toBe('0');
    expect(panel.querySelector('[aria-label="After: 28"]')?.textContent).toBe('28');
    expect(panel.querySelector('.scoring-feedback__badge')?.textContent).toBe('+28');
    expect(panel.querySelectorAll('.scoring-feedback__confetti i')).toHaveLength(7);
    expect(screen.getByRole('status').textContent).toBe('Breakfast Devo tended, Marriage · Rhythm health rose from 0 to 28');
    expect(document.querySelector('.scoring-feedback-bubble__pointer')).toBeNull();
  });
  it.each(['panel', 'backdrop'])('dismisses on %s click after a 200ms fade and releases the page', target => {
    vi.useFakeTimers(); const dismiss = vi.fn();
    render(<Example dismiss={dismiss} />);
    const element = document.querySelector(target === 'panel' ? '.scoring-feedback-bubble' : '.scoring-feedback-bubble__dim')!;
    fireEvent.click(element);
    expect(document.querySelector('.scoring-feedback-bubble-anchor')?.getAttribute('data-closing')).toBe('true');
    expect(dismiss).not.toHaveBeenCalled(); finishFade();
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(document.querySelector('.scoring-feedback-bubble-anchor')).toBeNull();
    expect(screen.getByRole('button', { name: 'Page control' }).closest('[inert]')).toBeNull();
  });
  it('stays visible beyond three seconds until explicitly dismissed', () => {
    vi.useFakeTimers(); render(<Example />);
    act(() => vi.advanceTimersByTime(30000));
    expect(document.querySelector('.scoring-feedback-bubble-anchor')?.getAttribute('data-closing')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss scoring feedback for Breakfast Devo' }));
    finishFade(); expect(document.querySelector('.scoring-feedback-bubble-anchor')).toBeNull();
  });
  it.each([
    { label: 'Parenting', before: 50, after: 50 },
    { label: 'Parenting', before: 60, after: 50 },
    { label: 'Parenting', before: 50, after: null },
    { label: 'Parenting', before: 50.1, after: 50.2 }
  ])('uses the reduced variant for non-increasing or unavailable scores: %j', category => {
    render(<Example category={category} />);
    expect(screen.getByText('Parenting · Rhythm health updated')).toBeTruthy();
    expect(document.querySelector('.scoring-feedback__check')).toBeTruthy();
    expect(document.querySelector('.scoring-feedback__confetti')).toBeNull();
    expect(document.querySelector('.scoring-feedback-bubble__score-row')).toBeNull();
    expect(document.querySelector('.scoring-feedback__badge')).toBeNull();
  });
  it('keeps Rhythm details even when category metrics are missing', () => {
    render(<ScoringFeedbackBubble impact={impact()} category={{label: 'Rhythm', before: null, after: null}} onDismiss={() => {}} />);
    expect(screen.getByRole('img', {name: 'Before: 98'})).toBeTruthy();
    expect(screen.getByRole('img', {name: 'After: 100'}).classList.contains('green')).toBe(true);
    expect(document.querySelector('.scoring-feedback__badge')?.textContent).toBe('+2');
  });
  it('shows an honest unscored baseline and Now scored, without inventing zero', () => {
    render(<Example category={{label: 'Marriage', before: null, after: 28}} />);
    expect(screen.getByRole('img', {name: 'Before: Not scored'}).textContent).toBe('—');
    expect(screen.getByRole('img', {name: 'After: 28'}).classList.contains('red')).toBe(true);
    expect(document.querySelector('.scoring-feedback__badge')?.textContent).toBe('Now scored');
  });
  it('uses the shared red, yellow and green score bands', () => {
    const {rerender} = render(<ScoringFeedbackBubble impact={impact({rhythm: {...impact().rhythm, before: 28, after: 60}})} category={increased} onDismiss={() => {}} />);
    expect(screen.getByRole('img', {name: 'Before: 28'}).classList.contains('red')).toBe(true);
    expect(screen.getByRole('img', {name: 'After: 60'}).classList.contains('yellow')).toBe(true);
    rerender(<ScoringFeedbackBubble impact={impact({rhythm: {...impact().rhythm, before: 60, after: 85}})} category={increased} onDismiss={() => {}} />);
    expect(screen.getByRole('img', {name: 'After: 85'}).classList.contains('green')).toBe(true);
  });
  it('makes the background inert and restores focus and existing inert state', () => {
    vi.useFakeTimers(); const previous = document.createElement('button'); previous.textContent = 'Original focus';
    const alreadyInert = document.createElement('div'); alreadyInert.setAttribute('inert', '');
    document.body.append(previous, alreadyInert); previous.focus();
    const {unmount} = render(<Example />);
    expect(previous.hasAttribute('inert')).toBe(true);
    expect(document.activeElement?.className).toBe('scoring-feedback-bubble');
    fireEvent.keyDown(document.activeElement!, {key: 'Escape'}); finishFade();
    expect(document.activeElement).toBe(previous);
    expect(previous.hasAttribute('inert')).toBe(false);
    expect(alreadyInert.hasAttribute('inert')).toBe(true);
    unmount(); previous.remove(); alreadyInert.remove();
  });
  it('clears timers when the overlay unmounts early', () => {
    vi.useFakeTimers(); const dismiss = vi.fn();
    const {unmount} = render(<Example dismiss={dismiss} />); unmount();
    act(() => vi.advanceTimersByTime(5000)); expect(dismiss).not.toHaveBeenCalled();
  });
});
