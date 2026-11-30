import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { calculateAnchoredPopoverPosition } from '../src/components/AnchoredPopover.tsx';
import { StyledSelect } from '../src/components/StyledSelect.tsx';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function bounds(left: number, top: number, width: number, height: number) {
  return {
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height
  };
}

describe('anchored popover viewport placement', () => {
  it('clamps a wide panel to both viewport gutters', () => {
    const position = calculateAnchoredPopoverPosition(
      bounds(2, 20, 72, 34),
      bounds(0, 0, 320, 420),
      { left: 0, top: 0, width: 390, height: 844 }
    );

    expect(position.left).toBe(12);
    expect(position.maxWidth).toBe(366);
    expect(position.top).toBe(60);
    expect(position.maxHeight).toBe(772);
  });

  it('flips above the trigger when a short visible viewport has more room there', () => {
    const position = calculateAnchoredPopoverPosition(
      bounds(250, 520, 80, 34),
      bounds(0, 0, 320, 280),
      { left: 0, top: 400, width: 390, height: 240 }
    );

    expect(position.left).toBe(58);
    expect(position.top).toBe(412);
    expect(position.maxHeight).toBe(102);
    expect(position.top).toBeGreaterThanOrEqual(412);
    expect(position.top + position.maxHeight).toBeLessThanOrEqual(628);
  });

  it('uses the visual viewport offset after zoom or keyboard-driven panning', () => {
    const position = calculateAnchoredPopoverPosition(
      bounds(45, 490, 80, 34),
      bounds(0, 0, 320, 300),
      { left: 50, top: 450, width: 280, height: 300 }
    );

    expect(position.left).toBe(62);
    expect(position.maxWidth).toBe(256);
    expect(position.top).toBeGreaterThanOrEqual(462);
    expect(position.top + position.maxHeight).toBeLessThanOrEqual(738);
  });

  it('pins mobile settings to the visible viewport bottom and constrains them above the keyboard', () => {
    const position = calculateAnchoredPopoverPosition(
      bounds(180, 640, 44, 44),
      bounds(0, 0, 360, 560),
      { left: 0, top: 0, width: 390, height: 844 },
      12,
      6,
      true
    );
    expect(position).toEqual({ top: 284, left: 0, maxHeight: 832, maxWidth: 390 });

    const keyboardOpen = calculateAnchoredPopoverPosition(
      bounds(180, 420, 44, 44),
      bounds(0, 0, 360, 560),
      { left: 0, top: 440, width: 390, height: 320 },
      12,
      6,
      true
    );
    expect(keyboardOpen).toEqual({ top: 452, left: 0, maxHeight: 308, maxWidth: 390 });
  });

  it('portals a focused select above its sticky footer and selects the final option by keyboard', async () => {
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(320);
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(844);
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { container } = render(
      <div className="tend-app-preview" data-text-size="large">
        <dialog open>
          <form>
            <div className="rhythm-editor__scroll">
              <StyledSelect
                label="Fitness activity (optional)"
                value="none"
                matchTriggerWidth
                options={[
                  { value: 'none', label: 'None — Tend normally' },
                  { value: 'workout', label: 'Workout' },
                  { value: 'cardio', label: 'Cardio' },
                  { value: 'weight', label: 'Weigh-in' },
                  { value: 'flexibility', label: 'Stretch routine' }
                ]}
                onChange={onChange}
              />
            </div>
            <div className="profile-editor-actions">Save Cancel</div>
          </form>
        </dialog>
      </div>
    );
    const dialog = container.querySelector('dialog')!;
    const trigger = screen.getByRole('combobox', {
      name: 'Fitness activity (optional): None — Tend normally'
    });
    const footer = container.querySelector<HTMLElement>('.profile-editor-actions')!;
    vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(new DOMRect(16, 620, 280, 44));
    vi.spyOn(footer, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 700, 320, 76));

    await user.click(trigger);
    await user.keyboard('{End}');
    const listbox = screen.getByRole('listbox', { name: 'Fitness activity (optional)' });
    const lastOption = screen.getByRole('option', { name: 'Stretch routine' });
    expect(dialog.contains(listbox)).toBe(true);
    expect(container.querySelector('form')!.contains(listbox)).toBe(false);
    expect(document.activeElement).toBe(lastOption);
    expect(Number.parseFloat(listbox.style.top) + Number.parseFloat(listbox.style.maxHeight))
      .toBeLessThanOrEqual(700);

    await user.keyboard('{Enter}');
    expect(onChange).toHaveBeenCalledWith('flexibility');
    expect(screen.getByRole('combobox', {
      name: 'Fitness activity (optional): None — Tend normally'
    })).toBeTruthy();
    expect(screen.queryByRole('listbox', { name: 'Fitness activity (optional)' })).toBeNull();
  });
});
