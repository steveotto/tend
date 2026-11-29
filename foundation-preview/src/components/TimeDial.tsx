import { useLayoutEffect, useRef } from 'react';
import type { KeyboardEvent } from 'react';

const rowHeight = 40;

function getRowHeight(viewport: HTMLElement): number {
  const value = viewport.querySelector<HTMLElement>('.time-dial__value');
  return value?.getBoundingClientRect().height || rowHeight;
}

export function TimeDial<Value extends string | number>({
  label,
  values,
  value,
  formatValue,
  onChange,
  shortcuts,
  shortcutAriaLabel,
  compactToggle = false,
  disabled = false,
  className = ''
}: {
  label: string;
  values: readonly Value[];
  value: Value;
  formatValue: (value: Value) => string;
  onChange: (value: Value) => void;
  shortcuts?: readonly Value[];
  shortcutAriaLabel?: (value: Value) => string;
  compactToggle?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const initializedRef = useRef(false);
  const scrollSettleTimerRef = useRef<number | null>(null);
  const selectedIndex = Math.max(0, values.indexOf(value));
  const selectedIndexRef = useRef(selectedIndex);
  selectedIndexRef.current = selectedIndex;
  const minimum = typeof values[0] === 'number' ? values[0] : 1;
  const maximum = typeof values.at(-1) === 'number' ? Number(values.at(-1)) : values.length;
  const current = typeof value === 'number' ? value : selectedIndex + 1;

  useLayoutEffect(() => {
    const viewport = scrollRef.current;
    if (!viewport) return;
    const resolvedRowHeight = getRowHeight(viewport);
    viewport.scrollTop = selectedIndex * resolvedRowHeight;
    if (initializedRef.current) return;

    const initialize = () => {
      if (scrollRef.current) {
        scrollRef.current.scrollTop = selectedIndexRef.current * getRowHeight(scrollRef.current);
      }
      initializedRef.current = true;
    };
    const usesAnimationFrame = typeof window.requestAnimationFrame === 'function';
    const frame = usesAnimationFrame
      ? window.requestAnimationFrame(initialize)
      : window.setTimeout(initialize, 0);

    return () => {
      if (usesAnimationFrame) window.cancelAnimationFrame(frame);
      else window.clearTimeout(frame);
      if (scrollSettleTimerRef.current !== null) {
        window.clearTimeout(scrollSettleTimerRef.current);
        scrollSettleTimerRef.current = null;
      }
    };
  }, [selectedIndex, compactToggle]);

  function moveTo(index: number) {
    if (disabled) return;
    const boundedIndex = Math.max(0, Math.min(values.length - 1, index));
    const next = values[boundedIndex];
    if (next !== undefined) onChange(next);
    if (scrollRef.current) {
      scrollRef.current.scrollTop = boundedIndex * getRowHeight(scrollRef.current);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (disabled) return;
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      moveTo(selectedIndex + (event.key === 'ArrowDown' ? 1 : -1));
    } else if (event.key === 'Home') {
      event.preventDefault();
      moveTo(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      moveTo(values.length - 1);
    } else if (event.key === 'PageUp' || event.key === 'PageDown') {
      event.preventDefault();
      moveTo(selectedIndex + (event.key === 'PageDown' ? 5 : -5));
    }
  }

  return (
    <div className={['time-dial', className, compactToggle ? 'time-dial--compact-toggle' : '', disabled ? 'time-dial--disabled' : ''].filter(Boolean).join(' ')}>
      <span
        className="time-dial__label"
        id={`time-dial-${label.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-')}`}
        aria-hidden={compactToggle || undefined}
      >
        {label}
      </span>
      {compactToggle ? (
        <div
          className="time-dial__period-toggle"
          role="group"
          aria-label={label}
        >
          {values.map(option => (
            <button
              key={String(option)}
              type="button"
              className="time-dial__period-option"
              aria-pressed={option === value}
              disabled={disabled}
              onClick={() => onChange(option)}
            >
              {formatValue(option)}
            </button>
          ))}
        </div>
      ) : (
        <div
          ref={scrollRef}
          className="time-dial__viewport"
          role="spinbutton"
          aria-labelledby={`time-dial-${label.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-')}`}
          aria-valuemin={minimum}
          aria-valuemax={maximum}
          aria-valuenow={current}
          aria-valuetext={formatValue(value)}
          aria-disabled={disabled || undefined}
          tabIndex={disabled ? -1 : 0}
          onKeyDown={handleKeyDown}
          onScroll={event => {
            if (disabled) {
              event.currentTarget.scrollTop = selectedIndex * getRowHeight(event.currentTarget);
              return;
            }
            if (!initializedRef.current) return;
            if (scrollSettleTimerRef.current !== null) {
              window.clearTimeout(scrollSettleTimerRef.current);
            }
            const viewport = event.currentTarget;
            scrollSettleTimerRef.current = window.setTimeout(() => {
              scrollSettleTimerRef.current = null;
              const resolvedRowHeight = getRowHeight(viewport);
              const nextIndex = Math.max(0, Math.min(values.length - 1,
                Math.round(viewport.scrollTop / resolvedRowHeight)));
              if (values[nextIndex] !== undefined && nextIndex !== selectedIndex) {
                onChange(values[nextIndex]!);
              }
            }, 80);
          }}
        >
          <div className="time-dial__spacer" aria-hidden="true" />
          {values.map((option, index) => (
            <span
              key={String(option)}
              className={`time-dial__value${index === selectedIndex ? ' is-selected' : ''}`}
              aria-hidden="true"
              onClick={() => moveTo(index)}
            >
              {formatValue(option)}
            </span>
          ))}
          <div className="time-dial__spacer" aria-hidden="true" />
        </div>
      )}
      {shortcuts && shortcuts.length > 0 && (
        <div className="time-dial__shortcuts" role="group" aria-label={`${label} shortcuts`}>
          {shortcuts.map(shortcut => (
            <button
              key={String(shortcut)}
              type="button"
              className="time-dial__shortcut"
              aria-label={shortcutAriaLabel?.(shortcut) ?? formatValue(shortcut)}
              aria-pressed={shortcut === value}
              disabled={disabled}
              onClick={() => {
                const index = values.indexOf(shortcut);
                if (index >= 0) moveTo(index);
              }}
            >
              {formatValue(shortcut)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
