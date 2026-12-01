import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PreviewTextSize } from '../domain/preview-state.ts';
import { SettingsGearButton } from './SettingsGearButton.tsx';
import { TextSizeSettings } from './TextSizeSettings.tsx';

type MenuPosition = {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
};

export function SettingsMenu({
  textSize,
  syncNeedsAttention,
  accountLabel,
  searchOpen,
  onTextSizeChange,
  onOpenSettings,
  onOpenSaveSync,
  onOpenBackupRecovery,
  onOpenHelp,
  onSignOut
}: {
  textSize: PreviewTextSize;
  syncNeedsAttention: boolean;
  accountLabel: string;
  searchOpen: boolean;
  onTextSizeChange: (value: PreviewTextSize) => void;
  onOpenSettings: () => void;
  onOpenSaveSync: () => void;
  onOpenBackupRecovery: () => void;
  onOpenHelp: () => void;
  onSignOut?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<MenuPosition | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(false);
  const restoreFocusOnClose = useRef(true);
  const menuId = 'app-settings-menu';
  const attentionDescriptionId = 'app-settings-menu-attention';

  const dismiss = useCallback((restoreFocus: boolean) => {
    restoreFocusOnClose.current = restoreFocus;
    setOpen(false);
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }

    const trigger = triggerRef.current;
    const menu = menuRef.current;
    if (!trigger || !menu) return;

    function updatePosition() {
      const currentTrigger = triggerRef.current;
      const currentMenu = menuRef.current;
      if (!currentTrigger || !currentMenu) return;

      const visualViewport = window.visualViewport;
      const viewportLeft = visualViewport?.offsetLeft ?? 0;
      const viewportTop = visualViewport?.offsetTop ?? 0;
      const viewportWidth = visualViewport?.width ?? window.innerWidth;
      const viewportHeight = visualViewport?.height ?? window.innerHeight;
      const edge = 12;
      const gap = 8;
      const width = Math.max(1, Math.min(360, viewportWidth - edge * 2));
      const bottom = viewportTop + viewportHeight - edge;
      const right = viewportLeft + viewportWidth - edge;
      const triggerRect = currentTrigger.getBoundingClientRect();

      currentMenu.style.width = `${width}px`;
      const naturalHeight = currentMenu.scrollHeight;
      const spaceBelow = Math.max(0, bottom - triggerRect.bottom - gap);
      const spaceAbove = Math.max(0, triggerRect.top - viewportTop - edge - gap);
      const placeAbove = spaceBelow < naturalHeight && spaceAbove > spaceBelow;
      const maxHeight = Math.max(1, Math.min(
        naturalHeight,
        placeAbove ? spaceAbove : spaceBelow
      ));
      const top = placeAbove
        ? Math.max(viewportTop + edge, triggerRect.top - gap - maxHeight)
        : Math.min(triggerRect.bottom + gap, bottom - maxHeight);
      const left = Math.max(
        viewportLeft + edge,
        Math.min(triggerRect.right - width, right - width)
      );

      setPosition({ top, left, width, maxHeight });
    }

    updatePosition();
    window.addEventListener('resize', updatePosition);
    document.addEventListener('scroll', updatePosition, true);
    window.visualViewport?.addEventListener('resize', updatePosition);
    window.visualViewport?.addEventListener('scroll', updatePosition);
    return () => {
      window.removeEventListener('resize', updatePosition);
      document.removeEventListener('scroll', updatePosition, true);
      window.visualViewport?.removeEventListener('resize', updatePosition);
      window.visualViewport?.removeEventListener('scroll', updatePosition);
    };
  }, [open, syncNeedsAttention, accountLabel, onSignOut]);

  useEffect(() => {
    if (!open) {
      if (wasOpen.current) {
        wasOpen.current = false;
        if (restoreFocusOnClose.current) {
          triggerRef.current?.focus({ preventScroll: true });
        }
      }
      return;
    }

    wasOpen.current = true;
    menuRef.current?.querySelector<HTMLInputElement>('input[type="radio"]:checked')
      ?.focus({ preventScroll: true });

    function dismissOutside(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Node)
        || menuRef.current?.contains(target)
        || triggerRef.current?.contains(target)) return;
      dismiss(false);
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        dismiss(true);
        return;
      }
      if (event.key !== 'Tab') return;

      const focusable = [...(menuRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input[type="radio"]:checked:not([disabled])'
      ) ?? [])];
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) {
        event.preventDefault();
        return;
      }
      if (event.shiftKey && (document.activeElement === first || !menuRef.current?.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !menuRef.current?.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    }

    function dismissOnFocusOut(event: FocusEvent) {
      const target = event.target;
      if (!(target instanceof Node)
        || menuRef.current?.contains(target)
        || triggerRef.current?.contains(target)) return;
      dismiss(false);
    }

    document.addEventListener('pointerdown', dismissOutside);
    document.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('focusin', dismissOnFocusOut);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside);
      document.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('focusin', dismissOnFocusOut);
    };
  }, [dismiss, open]);

  useEffect(() => {
    if (open && searchOpen) dismiss(false);
  }, [dismiss, open, searchOpen]);

  function navigateTo(onNavigate: () => void) {
    dismiss(true);
    onNavigate();
  }

  return (
    <div className="settings-menu-anchor">
      <SettingsGearButton
        label="Open settings menu"
        onClick={() => {
          if (open) dismiss(true);
          else {
            restoreFocusOnClose.current = true;
            setOpen(true);
          }
        }}
        buttonRef={triggerRef}
        expanded={open}
        {...(open ? { controls: menuId } : {})}
        {...(syncNeedsAttention ? { describedBy: attentionDescriptionId } : {})}
        attention={syncNeedsAttention}
        className="app-head-settings-trigger"
        dataTextSize={textSize}
      />
      {syncNeedsAttention && (
        <span id={attentionDescriptionId} className="sr-only">
          Save &amp; sync needs attention.
        </span>
      )}
      {open && (
        <div
          ref={menuRef}
          id={menuId}
          className="settings-menu"
          role="dialog"
          aria-label="Settings menu"
          style={{
            ...(position ? {
              top: `${position.top}px`,
              left: `${position.left}px`,
              width: `${position.width}px`,
              maxHeight: `${position.maxHeight}px`,
              visibility: 'visible' as const
            } : { visibility: 'hidden' as const })
          }}
        >
          <TextSizeSettings compact value={textSize} onChange={onTextSizeChange} />
          <nav className="settings-menu__destinations" aria-label="Settings destinations">
            <button type="button" className="settings-menu__action" onClick={() => navigateTo(onOpenSettings)}>
              Settings
            </button>
            <button
              type="button"
              className="settings-menu__action"
              aria-label={syncNeedsAttention ? 'Save & sync, needs attention' : 'Save & sync'}
              onClick={() => navigateTo(onOpenSaveSync)}
            >
              <span>Save &amp; sync</span>
              {syncNeedsAttention && <span className="settings-menu__attention">Needs attention</span>}
            </button>
            <button type="button" className="settings-menu__action" onClick={() => navigateTo(onOpenBackupRecovery)}>
              Backup &amp; recovery
            </button>
            <button type="button" className="settings-menu__action" onClick={() => navigateTo(onOpenHelp)}>
              Help
            </button>
          </nav>
          <div className="settings-menu__account">
            <span className="settings-menu__account-label">Account</span>
            <span className="settings-menu__account-value">{accountLabel}</span>
          </div>
          {onSignOut && (
            <button type="button" className="settings-menu__action" onClick={() => navigateTo(onSignOut)}>
              Sign out
            </button>
          )}
        </div>
      )}
    </div>
  );
}
