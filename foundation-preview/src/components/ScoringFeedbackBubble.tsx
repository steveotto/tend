import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { AnimationEvent } from 'react';
import { createPortal } from 'react-dom';
import type { FeedbackMetricPair, ScoringFeedbackImpact } from '../domain/scoring-feedback.ts';
import { formatScore } from '../domain/score-display.ts';
import { CategoryHealthBadge } from './Cards.tsx';

const ENTRANCE_DURATION_MS = 180;
const DISPLAY_DURATION_MS = 2000;
const EXIT_DURATION_MS = 160;
const VIEWPORT_GUTTER = 16;
const ANCHOR_GAP = 8;

type BubblePhase = 'entering' | 'visible' | 'exiting';
type BubblePlacement =
  | { kind: 'pending' }
  | { kind: 'bottom' }
  | { kind: 'anchored'; left: number; top: number };
type ViewportBounds = { left: number; top: number; width: number; height: number };
type Bounds = Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom' | 'width' | 'height'>;

export type ScoringFeedbackAnchor = {
  view: string;
  rhythmId: string;
};

function scoreLabel(value: number | null): string {
  return value === null ? 'Not scored' : formatScore(value);
}

function findRhythmAnchor(anchor: ScoringFeedbackAnchor): HTMLElement | null {
  const views = [...document.querySelectorAll<HTMLElement>('[data-scoring-feedback-view]')]
    .filter(element => element.dataset.scoringFeedbackView === anchor.view);
  for (const view of views.reverse()) {
    const item = [...view.querySelectorAll<HTMLElement>('[data-tended-rhythm-item]')]
      .find(element => element.dataset.tendedRhythmItem === anchor.rhythmId);
    if (item) return item;
  }
  return null;
}

function isBottomNavigationVisible(viewport: ViewportBounds): boolean {
  const navigation = document.querySelector<HTMLElement>('.sticky-nav');
  if (!navigation || getComputedStyle(navigation).position !== 'fixed'
    || navigation.getClientRects().length === 0) return false;
  const bounds = navigation.getBoundingClientRect();
  return bounds.bottom > viewport.top
    && bounds.top < viewport.top + viewport.height
    && bounds.bottom >= viewport.top + viewport.height - 1;
}

function calculateAnchorPosition(
  anchor: Bounds,
  bubble: Bounds,
  viewport: ViewportBounds,
  bottomBoundary: number
): { left: number; top: number } | null {
  const viewportRight = viewport.left + viewport.width;
  const viewportBottom = viewport.top + viewport.height;
  if (anchor.width <= 0 || anchor.height <= 0
    || anchor.bottom <= viewport.top || anchor.top >= viewportBottom
    || bubble.width <= 0 || bubble.height <= 0
    || viewport.width <= VIEWPORT_GUTTER * 2) return null;

  const maxLeft = viewportRight - VIEWPORT_GUTTER - bubble.width;
  if (maxLeft < viewport.left + VIEWPORT_GUTTER) return null;
  const centeredLeft = anchor.left + anchor.width / 2 - bubble.width / 2;
  const left = Math.max(viewport.left + VIEWPORT_GUTTER, Math.min(centeredLeft, maxLeft));
  const minTop = viewport.top + VIEWPORT_GUTTER;
  const maxTop = bottomBoundary - bubble.height;
  const aboveTop = anchor.top - ANCHOR_GAP - bubble.height;
  const aboveFits = aboveTop >= minTop && aboveTop + bubble.height <= bottomBoundary;
  if (aboveFits) return { left, top: aboveTop };

  const belowTop = anchor.bottom + ANCHOR_GAP;
  const belowFits = belowTop + bubble.height <= bottomBoundary;
  if (belowFits) return { left, top: belowTop };

  const aboveSpace = Math.max(0, anchor.top - ANCHOR_GAP - minTop);
  const belowSpace = Math.max(0, bottomBoundary - anchor.bottom - ANCHOR_GAP);
  if (Math.max(aboveSpace, belowSpace) < 1 || maxTop < minTop) return null;
  const top = belowSpace > aboveSpace
    ? Math.min(belowTop, maxTop)
    : Math.max(minTop, Math.min(aboveTop, maxTop));
  return { left, top };
}

function displayedDelta({ before, after }: FeedbackMetricPair): number | null {
  const formattedBefore = formatScore(before);
  const formattedAfter = formatScore(after);
  if (formattedBefore === '—' || formattedAfter === '—') return null;
  const displayedBefore = Number(formattedBefore);
  const displayedAfter = Number(formattedAfter);
  return Number.isFinite(displayedBefore) && Number.isFinite(displayedAfter)
    ? displayedAfter - displayedBefore
    : null;
}

function ScoreChangeBadge({ before, after }: FeedbackMetricPair) {
  if (before === null && after !== null) {
    return <span className="scoring-feedback__badge scoring-feedback__badge--status">Now scored</span>;
  }
  if (before !== null && after === null) {
    return <span className="scoring-feedback__badge scoring-feedback__badge--status">Unavailable</span>;
  }
  const delta = displayedDelta({ before, after });
  if (delta === null || delta === 0) return null;
  return (
    <span className={`scoring-feedback__badge${delta < 0 ? ' scoring-feedback__badge--negative' : ''}`}>
      {delta > 0 ? '+' : ''}{delta}
    </span>
  );
}

export function ScoringFeedbackBubble({
  impact,
  anchor = null,
  onDismiss
}: {
  impact: ScoringFeedbackImpact;
  anchor?: ScoringFeedbackAnchor | null;
  onDismiss: () => void;
}) {
  const [phase, setPhase] = useState<BubblePhase>('entering');
  const [reducedMotion, setReducedMotion] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [placement, setPlacement] = useState<BubblePlacement>(
    () => anchor ? { kind: 'pending' } : { kind: 'bottom' }
  );
  const [navigationPresent, setNavigationPresent] = useState(false);
  const bubbleRef = useRef<HTMLButtonElement>(null);
  const remainingDisplayMs = useRef(DISPLAY_DURATION_MS);
  const onDismissRef = useRef(onDismiss);
  const delta = displayedDelta(impact.rhythm);
  const accessibleChange = delta === null || delta === 0
    ? ''
    : ` Health change ${delta > 0 ? '+' : ''}${delta}.`;
  const announcement = `Scoring feedback for ${impact.rhythmTitle}. Rhythm Health ${scoreLabel(impact.rhythm.before)} to ${scoreLabel(impact.rhythm.after)}.${accessibleChange}`;

  useEffect(() => {
    onDismissRef.current = onDismiss;
  }, [onDismiss]);

  useEffect(() => {
    const mediaQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mediaQuery) return;
    const updatePreference = () => setReducedMotion(mediaQuery.matches);
    updatePreference();
    mediaQuery.addEventListener?.('change', updatePreference);
    return () => mediaQuery.removeEventListener?.('change', updatePreference);
  }, []);

  useLayoutEffect(() => {
    let frame: number | null = null;
    let disposed = false;
    let resizeObserver: ResizeObserver | null = null;
    let observedTarget: HTMLElement | null = null;
    const requestFrame = window.requestAnimationFrame
      ? window.requestAnimationFrame.bind(window)
      : (callback: FrameRequestCallback) => window.setTimeout(() => callback(Date.now()), 16);
    const cancelFrame = window.cancelAnimationFrame
      ? window.cancelAnimationFrame.bind(window)
      : window.clearTimeout.bind(window);

    function updatePosition() {
      if (disposed) return;
      const visualViewport = window.visualViewport;
      const viewport: ViewportBounds = {
        left: visualViewport?.offsetLeft ?? 0,
        top: visualViewport?.offsetTop ?? 0,
        width: visualViewport?.width ?? document.documentElement.clientWidth,
        height: visualViewport?.height ?? document.documentElement.clientHeight
      };
      const hasNavigation = isBottomNavigationVisible(viewport);
      setNavigationPresent(current => current === hasNavigation ? current : hasNavigation);

      const target = anchor ? findRhythmAnchor(anchor) : null;
      const bubble = bubbleRef.current;
      if (resizeObserver && observedTarget !== target) {
        if (observedTarget) resizeObserver.unobserve(observedTarget);
        observedTarget = target;
        if (observedTarget) resizeObserver.observe(observedTarget);
      }
      if (!target || !bubble) {
        bubble?.style.removeProperty('max-width');
        setPlacement(current => current.kind === 'bottom' ? current : { kind: 'bottom' });
        return;
      }

      const targetBounds = target.getBoundingClientRect();
      const targetCenter = targetBounds.left + targetBounds.width / 2;
      const viewportRight = viewport.left + viewport.width;
      const centeredMaxWidth = Math.min(
        viewport.width - VIEWPORT_GUTTER * 2,
        2 * (targetCenter - viewport.left - VIEWPORT_GUTTER),
        2 * (viewportRight - VIEWPORT_GUTTER - targetCenter)
      );
      if (centeredMaxWidth <= 0) {
        bubble.style.removeProperty('max-width');
        setPlacement(current => current.kind === 'bottom' ? current : { kind: 'bottom' });
        return;
      }
      bubble.style.maxWidth = `${centeredMaxWidth}px`;
      const bubbleBounds = bubble.getBoundingClientRect();
      const navigation = hasNavigation
        ? document.querySelector<HTMLElement>('.sticky-nav')?.getBoundingClientRect()
        : null;
      const bottomBoundary = Math.min(
        viewport.top + viewport.height - VIEWPORT_GUTTER,
        navigation ? navigation.top - ANCHOR_GAP : Number.POSITIVE_INFINITY
      );
      const next = calculateAnchorPosition(
        targetBounds,
        bubbleBounds,
        viewport,
        bottomBoundary
      );
      if (!next) {
        bubble.style.removeProperty('max-width');
        setPlacement(current => current.kind === 'bottom' ? current : { kind: 'bottom' });
        return;
      }
      setPlacement(current => current.kind === 'anchored'
        && Math.abs(current.left - next.left) < 0.5
        && Math.abs(current.top - next.top) < 0.5
        ? current
        : { kind: 'anchored', ...next });
    }

    function schedulePosition() {
      if (frame !== null) return;
      frame = requestFrame(() => {
        frame = null;
        updatePosition();
      });
    }

    const viewRoot = anchor
      ? [...document.querySelectorAll<HTMLElement>('[data-scoring-feedback-view]')]
          .find(element => element.dataset.scoringFeedbackView === anchor.view) ?? null
      : null;
    resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedulePosition);
    if (viewRoot) resizeObserver?.observe(viewRoot);
    if (bubbleRef.current) resizeObserver?.observe(bubbleRef.current);
    const viewMutations = typeof MutationObserver === 'undefined'
      ? null
      : new MutationObserver(schedulePosition);
    if (viewRoot) {
      viewMutations?.observe(viewRoot, {
        attributes: true,
        characterData: true,
        childList: true,
        subtree: true
      });
    }
    const documentMutations = typeof MutationObserver === 'undefined'
      ? null
      : new MutationObserver(schedulePosition);
    documentMutations?.observe(document.body, { childList: true, subtree: true });

    updatePosition();
    schedulePosition();
    window.addEventListener('resize', schedulePosition);
    window.addEventListener('scroll', schedulePosition, true);
    window.visualViewport?.addEventListener('resize', schedulePosition);
    window.visualViewport?.addEventListener('scroll', schedulePosition);
    document.addEventListener('transitionend', schedulePosition, true);
    document.addEventListener('animationend', schedulePosition, true);

    return () => {
      disposed = true;
      if (frame !== null) cancelFrame(frame);
      resizeObserver?.disconnect();
      viewMutations?.disconnect();
      documentMutations?.disconnect();
      window.removeEventListener('resize', schedulePosition);
      window.removeEventListener('scroll', schedulePosition, true);
      window.visualViewport?.removeEventListener('resize', schedulePosition);
      window.visualViewport?.removeEventListener('scroll', schedulePosition);
      document.removeEventListener('transitionend', schedulePosition, true);
      document.removeEventListener('animationend', schedulePosition, true);
    };
  }, [anchor?.rhythmId, anchor?.view]);

  useEffect(() => {
    if (phase !== 'entering') return;
    const timer = window.setTimeout(
      () => setPhase('visible'),
      reducedMotion ? 0 : ENTRANCE_DURATION_MS
    );
    return () => window.clearTimeout(timer);
  }, [phase, reducedMotion]);

  useEffect(() => {
    if (phase !== 'visible' || hovered || focused) return;
    const startedAt = Date.now();
    const timer = window.setTimeout(
      () => setPhase('exiting'),
      remainingDisplayMs.current
    );
    return () => {
      window.clearTimeout(timer);
      remainingDisplayMs.current = Math.max(
        0,
        remainingDisplayMs.current - (Date.now() - startedAt)
      );
    };
  }, [phase, hovered, focused]);

  useEffect(() => {
    if (phase !== 'exiting') return;
    const timer = window.setTimeout(
      () => onDismissRef.current(),
      reducedMotion ? 0 : EXIT_DURATION_MS
    );
    return () => window.clearTimeout(timer);
  }, [phase, reducedMotion]);

  function finishEntrance(event: AnimationEvent<HTMLButtonElement>) {
    if (event.currentTarget !== event.target
      || event.animationName !== 'scoring-feedback-bubble-enter') return;
    setPhase('visible');
  }

  if (typeof document === 'undefined') return null;
  const anchored = placement.kind === 'anchored';
  return createPortal(
    <div
      className="scoring-feedback-bubble-anchor"
      data-placement={placement.kind}
      data-navigation-present={navigationPresent}
      data-anchor-view={anchor?.view}
      data-anchor-rhythm-id={anchor?.rhythmId}
      style={anchored ? { left: placement.left, top: placement.top } : undefined}
    >
      <span className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
        {announcement}
      </span>
      <button
        ref={bubbleRef}
        type="button"
        className="scoring-feedback-bubble"
        data-phase={phase}
        data-reduced-motion={reducedMotion}
        aria-label={`Dismiss scoring feedback for ${impact.rhythmTitle}`}
        onClick={() => setPhase(current => current === 'exiting' ? current : 'exiting')}
        onAnimationEnd={finishEntrance}
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={() => setHovered(false)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      >
        <span className="scoring-feedback-bubble__title-row">
          <span className="scoring-feedback-bubble__title">{impact.rhythmTitle}</span>
          <ScoreChangeBadge before={impact.rhythm.before} after={impact.rhythm.after} />
        </span>
        <span className="scoring-feedback-bubble__score-row">
          <CategoryHealthBadge
            score={impact.rhythm.before}
            accessibleLabel={`Rhythm Health before: ${scoreLabel(impact.rhythm.before)}`}
            appearance="rounded"
            className="scoring-feedback__scorebox"
          />
          <span className="scoring-feedback__arrow" aria-hidden="true">→</span>
          <CategoryHealthBadge
            score={impact.rhythm.after}
            accessibleLabel={`Rhythm Health after: ${scoreLabel(impact.rhythm.after)}`}
            appearance="rounded"
            className="scoring-feedback__scorebox"
          />
        </span>
      </button>
    </div>,
    document.body
  );
}
