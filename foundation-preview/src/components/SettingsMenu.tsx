import { useEffect, useState } from 'react';
import type { PreviewTextSize } from '../domain/preview-state.ts';
import { MoneyGoalDialog } from './MoneyGoalDialog.tsx';
import { SettingsGearButton } from './SettingsGearButton.tsx';
import { TextSizeSettings } from './TextSizeSettings.tsx';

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
  const panelId = 'app-settings-panel';
  const titleId = 'app-settings-panel-title';
  const attentionDescriptionId = 'app-settings-menu-attention';

  useEffect(() => {
    if (open && searchOpen) setOpen(false);
  }, [open, searchOpen]);

  function navigateTo(onNavigate: () => void) {
    setOpen(false);
    onNavigate();
  }

  return (
    <div className="settings-panel-anchor">
      <SettingsGearButton
        label="Open settings menu"
        onClick={() => setOpen(true)}
        expanded={open}
        {...(open ? { controls: panelId } : {})}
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
        <MoneyGoalDialog
          title="Settings"
          titleId={titleId}
          labelledBy={titleId}
          closeLabel="Close settings"
          dialogId={panelId}
          dialogClassName="settings-fullscreen-dialog"
          phoneFullScreen
          scrollableBody
          portalToBody
          closeOnEscape
          trapFocus
          onClose={() => setOpen(false)}
        >
          <TextSizeSettings
            compact
            displayButtons
            value={textSize}
            onChange={onTextSizeChange}
          />
          <nav className="settings-panel__destinations" aria-label="Settings destinations">
            <button type="button" className="settings-panel__action" onClick={() => navigateTo(onOpenSettings)}>
              Settings
            </button>
            <button
              type="button"
              className="settings-panel__action"
              aria-label={syncNeedsAttention ? 'Save & sync, needs attention' : 'Save & sync'}
              onClick={() => navigateTo(onOpenSaveSync)}
            >
              <span>Save &amp; sync</span>
              {syncNeedsAttention && <span className="settings-panel__attention">Needs attention</span>}
            </button>
            <button type="button" className="settings-panel__action" onClick={() => navigateTo(onOpenBackupRecovery)}>
              Backup &amp; recovery
            </button>
            <button type="button" className="settings-panel__action" onClick={() => navigateTo(onOpenHelp)}>
              Help
            </button>
          </nav>
          <div className="settings-panel__account">
            <span className="settings-panel__account-label">Account</span>
            <span className="settings-panel__account-value">{accountLabel}</span>
          </div>
          {onSignOut && (
            <button type="button" className="settings-panel__action" onClick={() => navigateTo(onSignOut)}>
              Sign out
            </button>
          )}
        </MoneyGoalDialog>
      )}
    </div>
  );
}
