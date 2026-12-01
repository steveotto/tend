import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { AppNavigation } from '../src/components/AppNavigation.tsx';
import { createFriendshipData } from '../src/domain/friendships.ts';
import { selectGlobalSearchResults } from '../src/domain/global-search.ts';
import type { PreviewTextSize } from '../src/domain/preview-state.ts';

afterEach(cleanup);

const searchData = {
  people: [],
  rhythms: [],
  prayerRequests: [],
  personNotes: [],
  friendships: createFriendshipData()
};

function SettingsMenuHarness({
  needsAttention,
  onSettings,
  onSaveSync,
  onBackupRecovery,
  onHelp,
  onSignOut
}: {
  needsAttention: boolean;
  onSettings: () => void;
  onSaveSync: () => void;
  onBackupRecovery: () => void;
  onHelp: () => void;
  onSignOut: () => void;
}) {
  const [textSize, setTextSize] = useState<PreviewTextSize>('medium');
  return (
    <>
      <AppNavigation
        destination="today"
        search=""
        searchOpen={false}
        searchResults={selectGlobalSearchResults('', searchData)}
        textSize={textSize}
        syncNeedsAttention={needsAttention}
        accountLabel="sample.account@example.test"
        onNavigate={() => undefined}
        onSearchChange={() => undefined}
        onSearchClose={() => undefined}
        onSearchResult={() => undefined}
        onSearchToggle={() => undefined}
        onTextSizeChange={setTextSize}
        onOpenSettings={onSettings}
        onOpenSaveSync={onSaveSync}
        onOpenBackupRecovery={onBackupRecovery}
        onOpenHelp={onHelp}
        onSignOut={onSignOut}
      />
      <button type="button">Outside control</button>
    </>
  );
}

function renderMenu(needsAttention = false) {
  const actions = {
    settings: vi.fn(),
    saveSync: vi.fn(),
    backupRecovery: vi.fn(),
    help: vi.fn(),
    signOut: vi.fn()
  };
  render(
    <SettingsMenuHarness
      needsAttention={needsAttention}
      onSettings={actions.settings}
      onSaveSync={actions.saveSync}
      onBackupRecovery={actions.backupRecovery}
      onHelp={actions.help}
      onSignOut={actions.signOut}
    />
  );
  return actions;
}

describe('shared header settings menu', () => {
  it('cycles text size in one compact keyboard-accessible control and restores trigger focus', async () => {
    const user = userEvent.setup();
    const actions = renderMenu();
    const trigger = screen.getByRole('button', { name: 'Open settings menu' });

    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    await user.click(trigger);
    const panel = screen.getByRole('dialog', { name: 'Settings' });
    expect(screen.getByRole('heading', { name: 'Settings' })).toBe(document.activeElement);
    expect(screen.getByText('sample.account@example.test')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Close settings' })).toBeTruthy();
    const textSizeControl = within(panel).getByRole('button', {
      name: 'Text size: Medium. Activate to change to Large.'
    });
    expect(textSizeControl.getAttribute('data-text-size')).toBe('medium');
    expect(within(panel).getAllByRole('button', { name: /^Text size:/ })).toHaveLength(1);
    expect(within(panel).getByText('Medium')).toBeTruthy();

    await user.tab();
    expect(screen.getByRole('button', { name: 'Close settings' })).toBe(document.activeElement);
    await user.tab();
    await user.tab();
    expect(textSizeControl).toBe(document.activeElement);
    await user.keyboard('{Enter}');
    expect(within(panel).getByRole('button', {
      name: 'Text size: Large. Activate to change to Small.'
    }).getAttribute('data-text-size')).toBe('large');
    expect(trigger.getAttribute('data-text-size')).toBe('large');
    expect(screen.getByRole('dialog', { name: 'Settings' })).toBe(panel);
    await user.keyboard('{Enter}');
    expect(within(panel).getByRole('button', {
      name: 'Text size: Small. Activate to change to Medium.'
    }).getAttribute('data-text-size')).toBe('small');
    await user.click(within(panel).getByRole('button', {
      name: 'Text size: Small. Activate to change to Medium.'
    }));
    expect(within(panel).getByRole('button', {
      name: 'Text size: Medium. Activate to change to Large.'
    }).getAttribute('data-text-size')).toBe('medium');

    await user.click(screen.getByRole('button', { name: /^Settings$/ }));
    expect(actions.settings).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog', { name: 'Settings' })).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it('shows and labels sync attention without removing the sync destination', async () => {
    const user = userEvent.setup();
    renderMenu(true);
    const trigger = screen.getByRole('button', { name: 'Open settings menu' });
    expect(trigger.querySelector('.settings-icon-button__attention')).toBeTruthy();
    expect(trigger.getAttribute('aria-describedby')).toBe('app-settings-menu-attention');
    expect(screen.getByText('Save & sync needs attention.')).toBeTruthy();

    await user.click(trigger);
    const panel = screen.getByRole('dialog', { name: 'Settings' });
    const syncAction = screen.getByRole('button', { name: 'Save & sync, needs attention' });
    expect(syncAction.querySelector('.settings-panel__attention')?.textContent).toBe('Needs attention');
    expect(within(panel).getByRole('button', { name: 'Backup & recovery' })).toBeTruthy();
    expect(within(panel).getByRole('button', { name: 'Help' })).toBeTruthy();
  });

  it('supports Escape, Close, destinations, and the final Sign out action', async () => {
    const user = userEvent.setup();
    const actions = renderMenu();
    const trigger = screen.getByRole('button', { name: 'Open settings menu' });
    await user.click(trigger);

    await user.tab();
    expect(screen.getByRole('button', { name: 'Close settings' })).toBe(document.activeElement);
    await user.tab({ shift: true });
    expect(screen.getByRole('button', { name: 'Sign out' })).toBe(document.activeElement);

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Settings' })).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(trigger));

    await user.click(trigger);
    await user.click(screen.getByRole('button', { name: 'Close settings' }));
    expect(screen.queryByRole('dialog', { name: 'Settings' })).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(trigger));

    await user.click(trigger);
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(actions.signOut).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog', { name: 'Settings' })).toBeNull();
  });
});
