import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

export function HelpPopover({
  label,
  children,
  contentClassName,
  interactive = false,
  placement = 'bottom',
  inline = false,
  inlineContentTarget
}: {
  label: string;
  children: ReactNode;
  contentClassName?: string;
  interactive?: boolean;
  placement?: 'top' | 'bottom';
  inline?: boolean;
  inlineContentTarget?: HTMLElement | null;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const popoverId = `help-popover-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

  useEffect(() => {
    if (open && interactive) contentRef.current?.focus();
  }, [open, interactive]);

  useEffect(() => {
    if (!open) return;
    const content = contentRef.current;
    const keepPointerInPopover = (event: PointerEvent) => event.stopPropagation();
    const keepTouchInPopover = (event: TouchEvent) => event.stopPropagation();
    const keepClickInPopover = (event: MouseEvent) => event.stopPropagation();
    content?.addEventListener('pointerdown', keepPointerInPopover);
    content?.addEventListener('touchstart', keepTouchInPopover);
    content?.addEventListener('click', keepClickInPopover);
    const dismissOutside = (event: PointerEvent) => {
      const target = event.target as Node;
      const insideContent = contentRef.current?.contains(target)
        || event.composedPath().includes(contentRef.current as EventTarget);
      if (!rootRef.current?.contains(target) && !insideContent) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', dismissOutside);
    return () => {
      content?.removeEventListener('pointerdown', keepPointerInPopover);
      content?.removeEventListener('touchstart', keepTouchInPopover);
      content?.removeEventListener('click', keepClickInPopover);
      document.removeEventListener('pointerdown', dismissOutside);
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!open || inline) return;
    const positionContent = () => {
      const trigger = triggerRef.current;
      const content = contentRef.current;
      if (!trigger || !content) return;

      const triggerBounds = trigger.getBoundingClientRect();
      let scrollport: HTMLElement | null =
        trigger.closest<HTMLElement>('.person-details-editor__scroll');
      for (let ancestor = trigger.parentElement; ancestor; ancestor = ancestor.parentElement) {
        if (scrollport) break;
        const overflowY = getComputedStyle(ancestor).overflowY;
        if (overflowY !== 'visible'
          && ancestor.scrollHeight > ancestor.clientHeight) {
          scrollport = ancestor;
          break;
        }
      }

      const scrollportBounds = scrollport?.getBoundingClientRect();
      const clipLeft = Math.max(8, scrollportBounds?.left ?? 8);
      const clipRight = Math.min(window.innerWidth - 8, scrollportBounds?.right ?? window.innerWidth - 8);
      const clipTop = Math.max(8, scrollportBounds?.top ?? 8);
      const clipBottom = Math.min(window.innerHeight - 8, scrollportBounds?.bottom ?? window.innerHeight - 8);
      const clipWidth = Math.max(0, clipRight - clipLeft);
      const maxHeight = Math.max(80, Math.min(360, window.innerHeight * 0.65, clipBottom - clipTop));
      content.style.width = `${Math.max(0, Math.min(280, clipWidth - 16))}px`;
      content.style.maxHeight = `${maxHeight}px`;

      const width = content.getBoundingClientRect().width;
      const preferredLeft = triggerBounds.left + (triggerBounds.width - width) / 2;
      const left = Math.min(Math.max(preferredLeft, clipLeft), Math.max(clipLeft, clipRight - width));
      content.style.position = scrollport ? 'absolute' : 'fixed';
      if (scrollport) {
        content.style.position = 'fixed';
        content.style.left = `${scrollportBounds!.left + 8}px`;
        content.style.width = `${Math.max(0, Math.min(280, scrollportBounds!.width - 16))}px`;
      } else {
        content.style.left = `${left}px`;
      }

      const height = content.getBoundingClientRect().height;
      const gap = 6;
      const spaceAbove = triggerBounds.top - clipTop - gap;
      const spaceBelow = clipBottom - triggerBounds.bottom - gap;
      const fitsAbove = spaceAbove >= height;
      const fitsBelow = spaceBelow >= height;
      const placeAbove = placement === 'top'
        ? fitsAbove || !fitsBelow
        : !fitsBelow && (fitsAbove || spaceAbove > spaceBelow);
      const availableHeight = Math.max(80, placeAbove ? spaceAbove : spaceBelow);
      content.style.maxHeight = `${Math.min(maxHeight, availableHeight)}px`;
      const positionedHeight = content.getBoundingClientRect().height;
      const preferredTop = placeAbove
        ? triggerBounds.top - gap - positionedHeight
        : triggerBounds.bottom + gap;
      const top = Math.min(Math.max(clipTop, preferredTop), clipBottom - positionedHeight);
      if (scrollport) {
        content.style.position = 'fixed';
        content.style.top = `${scrollportBounds!.top + 8}px`;
        content.style.maxHeight = `${Math.max(80, scrollportBounds!.height - 16)}px`;
      } else {
        content.style.top = `${top}px`;
      }
    };

    positionContent();
    const frameId = window.requestAnimationFrame(positionContent);
    const resizeObserver = typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(positionContent);
    resizeObserver?.observe(document.documentElement);
    if (triggerRef.current) resizeObserver?.observe(triggerRef.current);
    if (contentRef.current) resizeObserver?.observe(contentRef.current);
    window.addEventListener('resize', positionContent);
    window.addEventListener('scroll', positionContent, true);
    window.visualViewport?.addEventListener('resize', positionContent);
    return () => {
      window.cancelAnimationFrame(frameId);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', positionContent);
      window.removeEventListener('scroll', positionContent, true);
      window.visualViewport?.removeEventListener('resize', positionContent);
    };
  }, [open, placement, inline]);

  const content = open && (
    <div
      ref={contentRef}
      id={popoverId}
      className={`help-popover__content${inline ? ' help-popover__content--inline' : ''}${contentClassName ? ` ${contentClassName}` : ''}`}
      role={interactive ? 'dialog' : 'tooltip'}
      aria-label={interactive ? label : undefined}
      tabIndex={interactive ? -1 : undefined}
      onPointerDown={event => event.stopPropagation()}
      onClick={event => event.stopPropagation()}
      onKeyDown={event => {
        if (event.key === 'Escape' && open) {
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
          triggerRef.current?.focus();
        }
      }}
    >
      {children}
    </div>
  );

  return (
    <div
      ref={rootRef}
      className={`help-popover${inline ? ' help-popover--inline' : ''}`}
      onKeyDown={event => {
        if (event.key === 'Escape' && open) {
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
          triggerRef.current?.focus();
        }
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className="help-popover__trigger"
        aria-label={label}
        aria-haspopup={interactive ? 'dialog' : 'true'}
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        aria-describedby={open && !interactive ? popoverId : undefined}
        onClick={() => setOpen(current => !current)}
      >
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <circle cx="10" cy="10" r="8" />
          <path d="M8 7.3a2.1 2.1 0 1 1 3.6 1.5c-.9.8-1.6 1.1-1.6 2.3m0 2v.1" />
        </svg>
      </button>
      {content && (inline
        ? inlineContentTarget
          ? createPortal(content, inlineContentTarget)
          : content
        : createPortal(content, triggerRef.current?.closest('dialog') ?? document.body))}
    </div>
  );
}
