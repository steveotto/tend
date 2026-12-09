import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ScoringFeedbackImpact } from '../domain/scoring-feedback.ts';
import { formatScore } from '../domain/score-display.ts';
import { CategoryHealthBadge } from './Cards.tsx';
import { useScrollLock } from '../hooks/useScrollLock.ts';

export type ScoringFeedbackAnchor = { view: string; rhythmId: string };
export type FeedbackCategory = { label: string; before: number | null; after: number | null };

const confettiPieces = [
  { left: '9%', delay: '0s', color: '#1c5844', rotation: '150deg' },
  { left: '24%', delay: '.22s', color: '#e2efe6', rotation: '-210deg' },
  { left: '38%', delay: '.1s', color: '#e0a63c', rotation: '260deg' },
  { left: '53%', delay: '.35s', color: '#f6e8c8', rotation: '-170deg' },
  { left: '67%', delay: '.16s', color: '#1c5844', rotation: '200deg' },
  { left: '81%', delay: '.4s', color: '#e0a63c', rotation: '-250deg' },
  { left: '92%', delay: '.07s', color: '#e2efe6', rotation: '180deg' }
];

export function ScoringFeedbackBubble({ impact, category, anchor, onDismiss }: {
  impact: ScoringFeedbackImpact;
  category: FeedbackCategory;
  anchor?: ScoringFeedbackAnchor | null;
  onDismiss: () => void;
}) {
  const [closing, setClosing] = useState(false);
  const [keyboardFocus, setKeyboardFocus] = useState(false);
  const overlayRef = useRef<HTMLDivElement>(null);
  const dismissRef = useRef<HTMLButtonElement>(null);
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;
  useScrollLock(true);
  const before = impact.rhythm.before === null ? null : Number(formatScore(impact.rhythm.before));
  const after = impact.rhythm.after === null ? null : Number(formatScore(impact.rhythm.after));
  // Display the existing Rhythm score; never invent a zero for an unscored baseline.
  const rose = before !== null && after !== null && Number.isFinite(before)
    && Number.isFinite(after) && after > before;
  const newlyScored = before === null && after !== null;
  const showScores = rose || newlyScored;
  const healthLabel = category.label === 'Rhythm' ? 'Rhythm' : category.label + ' · Rhythm';
  const announcement = impact.rhythmTitle + ' tended, ' + healthLabel + (rose
    ? ' health rose from ' + before + ' to ' + after
    : newlyScored ? ' health now scored at ' + after : ' health updated');

  useEffect(() => {
    if (!closing) return;
    const timer = window.setTimeout(() => onDismissRef.current(), 200);
    return () => window.clearTimeout(timer);
  }, [closing]);

  useLayoutEffect(() => {
    const overlay = overlayRef.current;
    if (!overlay) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const inertElements = new Map<HTMLElement, boolean>();
    function makeBackgroundInert() {
      for (const element of document.body.children) {
        if (!(element instanceof HTMLElement) || element === overlay || inertElements.has(element)) continue;
        inertElements.set(element, element.hasAttribute('inert'));
        element.setAttribute('inert', '');
      }
    }
    makeBackgroundInert();
    const observer = new MutationObserver(makeBackgroundInert);
    observer.observe(document.body, { childList: true });
    dismissRef.current?.focus({ preventScroll: true });
    return () => {
      observer.disconnect();
      for (const [element, wasInert] of inertElements) {
        if (!wasInert) element.removeAttribute('inert');
      }
      const originView = [...document.querySelectorAll<HTMLElement>('[data-scoring-feedback-view]')]
        .find(element => element.dataset.scoringFeedbackView === anchor?.view);
      const originRow = [...(originView?.querySelectorAll<HTMLElement>('[data-tended-rhythm-item]') ?? [])]
        .find(element => element.dataset.tendedRhythmItem === impact.rhythmId);
      const returnTarget = originRow?.querySelector<HTMLElement>('[data-tended-rhythm-done-button]')
        ?? previousFocus;
      if (returnTarget?.isConnected && !returnTarget.closest('[inert], [hidden]')
        && !returnTarget.matches(':disabled')) returnTarget.focus({ preventScroll: true });
    };
  }, [anchor?.view, impact.rhythmId]);

  return createPortal(
    <div ref={overlayRef} className="scoring-feedback-bubble-anchor" data-placement="center"
      data-closing={closing} data-keyboard-focus={keyboardFocus} data-anchor-view={anchor?.view} data-anchor-rhythm-id={anchor?.rhythmId}
      onPointerDown={() => setKeyboardFocus(false)}
      onClick={() => setClosing(true)}
      onKeyDown={event => {
        setKeyboardFocus(true);
        if (event.key === 'Escape') setClosing(true);
        if (event.key === 'Tab') { event.preventDefault(); dismissRef.current?.focus(); }
      }}>
      <span className="scoring-feedback-bubble__dim" aria-hidden="true" />
      <span className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">{announcement}</span>
      <button ref={dismissRef} type="button" className="scoring-feedback-bubble"
        aria-label={'Dismiss scoring feedback for ' + impact.rhythmTitle}>
        {showScores && <span className="scoring-feedback__confetti" aria-hidden="true">
          {confettiPieces.map((piece, index) => <i key={index} style={{
            left: piece.left, animationDelay: piece.delay, background: piece.color,
            '--confetti-rotation': piece.rotation
          } as React.CSSProperties} />)}
        </span>}
        <span className="scoring-feedback__check" aria-hidden="true">
          <svg viewBox="0 0 30 30"><path d="m7 15 5.5 5.5L23 9" /></svg>
        </span>
        <span className="scoring-feedback-bubble__title">{impact.rhythmTitle}<span className="scoring-feedback-bubble__title-ending"> tended!</span></span>
        <span className="scoring-feedback__subtitle">{healthLabel} health {rose ? 'rose' : newlyScored ? 'now scored' : 'updated'}</span>
        {showScores && <>
          <span className="scoring-feedback-bubble__score-row">
            <CategoryHealthBadge score={impact.rhythm.before} accessibleLabel={'Before: ' + (before ?? 'Not scored')} appearance="rounded" className="scoring-feedback__scorebox" />
            <svg className="scoring-feedback__arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16m-6-6 6 6-6 6" /></svg>
            <CategoryHealthBadge score={impact.rhythm.after} accessibleLabel={'After: ' + after} appearance="rounded" className="scoring-feedback__scorebox scoring-feedback__scorebox--new" />
          </span>
          <span className="scoring-feedback__badge">{newlyScored ? 'Now scored' : '+' + (after! - before!)}</span>
        </>}
        <span className="scoring-feedback__hint">tap anywhere to dismiss</span>
      </button>
    </div>, document.body
  );
}
