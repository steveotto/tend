import { useEffect, useRef, useState } from 'react';
import type { PreviewTextSize } from '../domain/preview-state.ts';
import { MoneyGoalDialog } from './MoneyGoalDialog.tsx';
import { SettingsGearButton } from './SettingsGearButton.tsx';
import { SettingsRowIcon } from './SettingsRowIcon.tsx';
import { TextSizeSettings } from './TextSizeSettings.tsx';

export type SettingsPanelDestination = 'app-settings' | 'save-sync' | 'backup-recovery' | 'help';
export type SettingsPanelReturnRequest = {
  sequence: number;
  destination: SettingsPanelDestination;
  scrollTop: number;
};

export function SettingsMenu({
  textSize,
  syncNeedsAttention,
  accountLabel,
  accountName,
  accountEmail,
  searchOpen,
  returnRequest,
  onTextSizeChange,
  onOpenSettings,
  onOpenSaveSync,
  onOpenBackupRecovery,
  onOpenHelp,
  onClosePanel,
  onSignOut
}: {
  textSize: PreviewTextSize;
  syncNeedsAttention: boolean;
  accountLabel: string;
  accountName?: string;
  accountEmail?: string;
  searchOpen: boolean;
  returnRequest?: SettingsPanelReturnRequest | null;
  onTextSizeChange: (value: PreviewTextSize) => void;
  onOpenSettings: (destination: SettingsPanelDestination, scrollTop: number) => void;
  onOpenSaveSync: (destination: SettingsPanelDestination, scrollTop: number) => void;
  onOpenBackupRecovery: (destination: SettingsPanelDestination, scrollTop: number) => void;
  onOpenHelp: (destination: SettingsPanelDestination, scrollTop: number) => void;
  onClosePanel: () => void;
  onSignOut?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const returnRequestSequence = useRef(0);
  const panelId = 'app-settings-panel';
  const titleId = 'app-settings-panel-title';
  const attentionDescriptionId = 'app-settings-menu-attention';

  useEffect(() => {
    if (open && searchOpen) setOpen(false);
  }, [open, searchOpen]);

  useEffect(() => {
    if (!returnRequest || returnRequest.sequence === returnRequestSequence.current) return;
    returnRequestSequence.current = returnRequest.sequence;
    document.querySelector<HTMLButtonElement>('.app-head-settings-trigger')
      ?.focus({ preventScroll: true });
    setOpen(true);
    window.requestAnimationFrame(() => {
      const dialog = document.getElementById(panelId);
      const region = dialog?.querySelector<HTMLElement>('.money-goal-dialog__scroll-region');
      const opener = dialog?.querySelector<HTMLButtonElement>(
        `[data-settings-destination="${returnRequest.destination}"]`
      );
      if (!region || !opener) return;
      region.scrollTop = returnRequest.scrollTop;
      opener.focus({ preventScroll: true });
    });
  }, [panelId, returnRequest]);

  function navigateTo(
    destination: SettingsPanelDestination,
    onNavigate: (destination: SettingsPanelDestination, scrollTop: number) => void
  ) {
    const region = document.getElementById(panelId)
      ?.querySelector<HTMLElement>('.money-goal-dialog__scroll-region');
    setOpen(false);
    onNavigate(destination, region?.scrollTop ?? 0);
  }

  function closePanel() {
    setOpen(false);
    onClosePanel();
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
          onClose={closePanel}
        >
          <div className="settings-panel__sections">
            <section className="settings-panel__section" aria-labelledby="settings-panel-display-title">
              <h3 id="settings-panel-display-title" className="settings-panel__section-title">Display</h3>
              <div className="settings-panel__display-card">
                <div className="settings-panel__display-copy">
                  <strong>Text size</strong>
                  <span>Tap Aa to change</span>
                </div>
                <TextSizeSettings
                  compact
                  cycleButton
                  legendHidden
                  value={textSize}
                  onChange={onTextSizeChange}
                />
              </div>
            </section>

            <section className="settings-panel__section" aria-labelledby="settings-panel-preferences-title">
              <h3 id="settings-panel-preferences-title" className="settings-panel__section-title">Preferences</h3>
              <nav className="settings-panel__preferences-card" aria-label="Settings destinations">
                <button
                  type="button"
                  className="settings-panel__row"
                  data-settings-destination="app-settings"
                  onClick={() => navigateTo('app-settings', onOpenSettings)}
                >
                  <SettingsRowIcon name="settings" />
                  <span className="settings-panel__row-label">App settings</span>
                  <span className="settings-panel__chevron" aria-hidden="true">›</span>
                </button>
                <button
                  type="button"
                  className="settings-panel__row"
                  data-settings-destination="save-sync"
                  aria-label={syncNeedsAttention ? 'Save & sync, needs attention' : 'Save & sync'}
                  onClick={() => navigateTo('save-sync', onOpenSaveSync)}
                >
                  <SettingsRowIcon name="sync" />
                  <span className="settings-panel__row-copy">
                    <span className="settings-panel__row-label">Save &amp; sync</span>
                    {syncNeedsAttention && <span className="settings-panel__attention">Needs attention</span>}
                  </span>
                  <span className="settings-panel__chevron" aria-hidden="true">›</span>
                </button>
                <button
                  type="button"
                  className="settings-panel__row"
                  data-settings-destination="backup-recovery"
                  onClick={() => navigateTo('backup-recovery', onOpenBackupRecovery)}
                >
                  <SettingsRowIcon name="backup-recovery" />
                  <span className="settings-panel__row-label">Backup &amp; recovery</span>
                  <span className="settings-panel__chevron" aria-hidden="true">›</span>
                </button>
                <button
                  type="button"
                  className="settings-panel__row"
                  data-settings-destination="help"
                  onClick={() => navigateTo('help', onOpenHelp)}
                >
                  <SettingsRowIcon name="help" />
                  <span className="settings-panel__row-label">Help</span>
                  <span className="settings-panel__chevron" aria-hidden="true">›</span>
                </button>
              </nav>
            </section>

            {(accountName || accountEmail || onSignOut) && (
              <section className="settings-panel__section" aria-labelledby="settings-panel-account-title">
                <h3 id="settings-panel-account-title" className="settings-panel__section-title">Account</h3>
                <div className="settings-panel__account-card">
                  {(accountName || accountEmail || onSignOut) && (
                    <div className="settings-panel__identity">
                      <span className="settings-panel__avatar" aria-hidden="true">
                        {((accountName || accountEmail || accountLabel).trim().charAt(0) || 'A').toUpperCase()}
                      </span>
                      <span className="settings-panel__identity-copy">
                        {accountName && <strong>{accountName}</strong>}
                        {accountEmail && <span>{accountEmail}</span>}
                        {!accountName && !accountEmail && <span>{accountLabel}</span>}
                      </span>
                    </div>
                  )}
                  {onSignOut && (
                    <button type="button" className="settings-panel__sign-out" onClick={() => {
                      closePanel();
                      onSignOut?.();
                    }}>
                      <span className="settings-panel__sign-out-icon" aria-hidden="true">
                        <svg viewBox="0 0 24 24" focusable="false">
                          <path d="M10 5H5v14h5M14 8l4 4-4 4M8 12h10" />
                        </svg>
                      </span>
                      <span>Sign out</span>
                    </button>
                  )}
                </div>
              </section>
            )}
          </div>
        </MoneyGoalDialog>
      )}
    </div>
  );
}
