import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
    expect(document.querySelector('.scoring-feedback-bubble-anchor')?.getAttribute('data-placement'))
      .toBe('bottom');
    expect(bubble.getAttribute('data-pointer-placement')).toBe('none');
    expect(bubble.querySelector('.scoring-feedback-bubble__pointer')).toBeNull();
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

  it('anchors to the matching Rhythm in its originating view and follows layout changes', async () => {
    const todayView = document.createElement('main');
    todayView.dataset.scoringFeedbackView = 'today';
    const todayItem = document.createElement('div');
    todayItem.dataset.tendedRhythmItem = 'rhythm-1';
    todayItem.textContent = 'Breakfast Devo';
    todayView.append(todayItem);
    const focusView = document.createElement('main');
    focusView.dataset.scoringFeedbackView = 'focus';
    const focusItem = document.createElement('div');
    focusItem.dataset.tendedRhythmItem = 'rhythm-1';
    focusItem.textContent = 'Breakfast Devo';
    const bibleReadingItem = document.createElement('div');
    bibleReadingItem.dataset.tendedRhythmItem = 'rhythm-bible-reading';
    bibleReadingItem.textContent = 'Bible Reading';
    focusView.append(focusItem, bibleReadingItem);
    document.body.append(todayView, focusView);

    let focusBounds = makeBounds(270, 240, 40, 40);
    const originalBounds = HTMLElement.prototype.getBoundingClientRect;
    const boundsSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        if (this.dataset.scoringFeedbackView) return makeBounds(0, 0, 320, 640);
        if (this.dataset.tendedRhythmItem === 'rhythm-1') {
          return this.closest('[data-scoring-feedback-view]') === focusView
            ? focusBounds
            : makeBounds(20, 100, 40, 40);
        }
        if (this.dataset.tendedRhythmItem === 'rhythm-bible-reading') {
          return makeBounds(20, 240, 40, 40);
        }
        if (this.classList.contains('scoring-feedback-bubble')) return makeBounds(0, 0, 180, 80);
        return originalBounds.call(this);
      });

    const widthSpy = vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(320);
    const heightSpy = vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(640);

    try {
      render(
        <ScoringFeedbackBubble
          impact={impact()}
          anchor={{ view: 'focus', rhythmId: 'rhythm-1' }}
          onDismiss={() => undefined}
        />
      );
      const wrapper = document.querySelector<HTMLElement>('.scoring-feedback-bubble-anchor');
      expect(wrapper?.dataset.anchorView).toBe('focus');
      expect(wrapper?.dataset.anchorRhythmId).toBe('rhythm-1');
      expect(wrapper?.dataset.placement).toBe('anchored');
      expect(wrapper?.style.left).toBe('124px');
      expect(wrapper?.style.top).toBe('152px');
      expect(document.querySelector('.scoring-feedback-bubble')?.getAttribute('data-pointer-placement'))
        .toBe('above');
      expect(document.querySelector('.scoring-feedback-bubble__pointer')?.getAttribute('data-side'))
        .toBe('above');
      const pointer = document.querySelector<HTMLElement>('.scoring-feedback-bubble__pointer');
      const pointerCenter = Number.parseFloat(wrapper?.style.left ?? '0')
        + Number.parseFloat(pointer?.style.left ?? '0') + 1;
      expect(pointerCenter).toBeGreaterThanOrEqual(focusBounds.left);
      expect(pointerCenter).toBeLessThanOrEqual(focusBounds.right);
      expect(pointerCenter).toBeGreaterThan(60);

      focusBounds = makeBounds(120, 350, 40, 45);
      fireEvent.scroll(window);
      await waitFor(() => {
        expect(wrapper?.style.left).toBe('50px');
        expect(wrapper?.style.top).toBe('262px');
      });

      focusBounds = makeBounds(120, 700, 40, 45);
      fireEvent.scroll(window);
      await waitFor(() => expect(wrapper?.dataset.placement).toBe('hidden'));
      expect(wrapper?.style.top).toBe('');

      focusBounds = makeBounds(120, 350, 40, 45);
      fireEvent.scroll(window);
      await waitFor(() => expect(wrapper?.dataset.placement).toBe('anchored'));

      focusBounds = makeBounds(330, 350, 40, 45);
      fireEvent.scroll(window);
      await waitFor(() => expect(wrapper?.dataset.placement).toBe('hidden'));
      expect(boundsSpy).toHaveBeenCalled();
    } finally {
      boundsSpy.mockRestore();
      widthSpy.mockRestore();
      heightSpy.mockRestore();
      todayView.remove();
      focusView.remove();
    }
  });

  it('keeps the pointer attached below a card and shifts it clear of viewport edges', async () => {
    const view = document.createElement('main');
    view.dataset.scoringFeedbackView = 'today';
    const item = document.createElement('div');
    item.dataset.tendedRhythmItem = 'rhythm-1';
    view.append(item);
    document.body.append(view);

    let targetBounds = makeBounds(2, 40, 40, 40);
    const originalBounds = HTMLElement.prototype.getBoundingClientRect;
    const boundsSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        if (this.dataset.scoringFeedbackView) return makeBounds(0, 0, 320, 640);
        if (this.dataset.tendedRhythmItem === 'rhythm-1') return targetBounds;
        if (this.classList.contains('scoring-feedback-bubble')) return makeBounds(0, 0, 180, 80);
        return originalBounds.call(this);
      });
    const widthSpy = vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(320);
    const heightSpy = vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(640);

    try {
      render(
        <ScoringFeedbackBubble
          impact={impact()}
          anchor={{ view: 'today', rhythmId: 'rhythm-1' }}
          onDismiss={() => undefined}
        />
      );
      const wrapper = document.querySelector<HTMLElement>('.scoring-feedback-bubble-anchor');
      const bubble = document.querySelector<HTMLButtonElement>('.scoring-feedback-bubble');
      await waitFor(() => expect(wrapper?.dataset.placement).toBe('anchored'));
      expect(wrapper?.style.left).toBe('16px');
      expect(wrapper?.style.top).toBe('88px');
      expect(bubble?.dataset.pointerPlacement).toBe('below');
      expect(bubble?.querySelector('.scoring-feedback-bubble__pointer')?.getAttribute('data-side'))
        .toBe('below');
      expect(bubble?.querySelector<HTMLElement>('.scoring-feedback-bubble__pointer')?.style.left)
        .toBe('24px');

      targetBounds = makeBounds(120, 240, 40, 40);
      fireEvent.scroll(window);
      await waitFor(() => {
        expect(wrapper?.style.left).toBe('50px');
        expect(wrapper?.style.top).toBe('152px');
      });
      expect(bubble?.dataset.pointerPlacement).toBe('above');
      expect(bubble?.querySelector<HTMLElement>('.scoring-feedback-bubble__pointer')?.style.left)
        .toBe('89px');
    } finally {
      boundsSpy.mockRestore();
      widthSpy.mockRestore();
      heightSpy.mockRestore();
      view.remove();
    }
  });

  it('avoids the sticky app header when choosing the pointer side', async () => {
    const navigation = document.createElement('div');
    navigation.className = 'sticky-nav';
    navigation.style.position = 'sticky';
    const view = document.createElement('main');
    view.dataset.scoringFeedbackView = 'today';
    const item = document.createElement('div');
    item.dataset.tendedRhythmItem = 'rhythm-1';
    view.append(item);
    document.body.append(navigation, view);

    const originalBounds = HTMLElement.prototype.getBoundingClientRect;
    const boundsSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        if (this === navigation) return makeBounds(0, 0, 320, 120);
        if (this.dataset.scoringFeedbackView) return makeBounds(0, 0, 320, 640);
        if (this.dataset.tendedRhythmItem === 'rhythm-1') return makeBounds(120, 160, 40, 40);
        if (this.classList.contains('scoring-feedback-bubble')) return makeBounds(0, 0, 180, 80);
        return originalBounds.call(this);
      });
    const widthSpy = vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(320);
    const heightSpy = vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(640);

    try {
      render(
        <ScoringFeedbackBubble
          impact={impact()}
          anchor={{ view: 'today', rhythmId: 'rhythm-1' }}
          onDismiss={() => undefined}
        />
      );
      await waitFor(() => {
        const wrapper = document.querySelector<HTMLElement>('.scoring-feedback-bubble-anchor');
        expect(wrapper?.dataset.placement).toBe('anchored');
        expect(wrapper?.style.top).toBe('208px');
      });
      expect(document.querySelector('.scoring-feedback-bubble')?.getAttribute('data-pointer-placement'))
        .toBe('below');
    } finally {
      boundsSpy.mockRestore();
      widthSpy.mockRestore();
      heightSpy.mockRestore();
      navigation.remove();
      view.remove();
    }
  });

  it('supports anchors in other shared Rhythm-list views', async () => {
    const profileView = document.createElement('main');
    profileView.dataset.scoringFeedbackView = 'person-profile';
    const profileItem = document.createElement('div');
    profileItem.dataset.tendedRhythmItem = 'rhythm-1';
    profileView.append(profileItem);
    document.body.append(profileView);

    const boundsSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        if (this.dataset.scoringFeedbackView) return makeBounds(0, 0, 390, 700);
        if (this.dataset.tendedRhythmItem === 'rhythm-1') return makeBounds(120, 220, 40, 40);
        if (this.classList.contains('scoring-feedback-bubble')) return makeBounds(0, 0, 180, 80);
        return makeBounds(0, 0, 0, 0);
      });
    const widthSpy = vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(390);
    const heightSpy = vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(700);

    try {
      render(
        <ScoringFeedbackBubble
          impact={impact()}
          anchor={{ view: 'person-profile', rhythmId: 'rhythm-1' }}
          onDismiss={() => undefined}
        />
      );
      await waitFor(() => {
        const wrapper = document.querySelector<HTMLElement>('.scoring-feedback-bubble-anchor');
        expect(wrapper?.dataset.placement).toBe('anchored');
        expect(wrapper?.dataset.anchorView).toBe('person-profile');
      });
    } finally {
      boundsSpy.mockRestore();
      widthSpy.mockRestore();
      heightSpy.mockRestore();
      profileView.remove();
    }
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
    act(() => { vi.advanceTimersByTime(1500); });
    fireEvent.scroll(window);
    act(() => { vi.advanceTimersByTime(1500); });
    expect(bubble.getAttribute('data-phase')).toBe('exiting');
    act(() => { vi.advanceTimersByTime(160); });
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it('does not restart the three-second display when its card repositions', () => {
    vi.useFakeTimers();
    const view = document.createElement('main');
    view.dataset.scoringFeedbackView = 'today';
    const item = document.createElement('div');
    item.dataset.tendedRhythmItem = 'rhythm-1';
    view.append(item);
    document.body.append(view);

    let targetBounds = makeBounds(120, 240, 40, 40);
    const originalBounds = HTMLElement.prototype.getBoundingClientRect;
    const boundsSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        if (this.dataset.scoringFeedbackView) return makeBounds(0, 0, 320, 640);
        if (this.dataset.tendedRhythmItem === 'rhythm-1') return targetBounds;
        if (this.classList.contains('scoring-feedback-bubble')) return makeBounds(0, 0, 180, 80);
        return originalBounds.call(this);
      });
    const widthSpy = vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(320);
    const heightSpy = vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(640);

    try {
      render(
        <ScoringFeedbackBubble
          impact={impact()}
          anchor={{ view: 'today', rhythmId: 'rhythm-1' }}
          onDismiss={() => undefined}
        />
      );
      const wrapper = document.querySelector<HTMLElement>('.scoring-feedback-bubble-anchor');
      const bubble = document.querySelector<HTMLButtonElement>('.scoring-feedback-bubble');
      act(() => { vi.advanceTimersByTime(180); });
      expect(bubble?.dataset.phase).toBe('visible');

      act(() => { vi.advanceTimersByTime(1500); });
      targetBounds = makeBounds(120, 350, 40, 40);
      fireEvent.scroll(window);
      act(() => { vi.advanceTimersByTime(16); });
      expect(wrapper?.style.top).toBe('262px');

      targetBounds = makeBounds(40, 380, 40, 40);
      fireEvent(window, new Event('resize'));
      act(() => { vi.advanceTimersByTime(16); });
      expect(wrapper?.style.left).toBe('16px');
      expect(wrapper?.style.top).toBe('292px');

      act(() => { vi.advanceTimersByTime(1500); });
      expect(bubble?.dataset.phase).toBe('exiting');
    } finally {
      boundsSpy.mockRestore();
      widthSpy.mockRestore();
      heightSpy.mockRestore();
      view.remove();
    }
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

function makeBounds(left: number, top: number, width: number, height: number): DOMRect {
  return {
    x: left,
    y: top,
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
    toJSON: () => ({ left, top, width, height })
  } as DOMRect;
}
