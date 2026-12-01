export type SettingsRowIconName =
  | 'settings'
  | 'sync'
  | 'backup-recovery'
  | 'help';

export function SettingsRowIcon({ name }: { name: SettingsRowIconName }) {
  return (
    <span className={`settings-panel__row-icon settings-panel__row-icon--${name}`} aria-hidden="true">
      <svg viewBox="0 0 24 24" focusable="false">
        {name === 'settings' && <>
          <path d="M4 6h16M4 12h16M4 18h16" />
          <circle cx="9" cy="6" r="1.5" />
          <circle cx="15" cy="12" r="1.5" />
          <circle cx="8" cy="18" r="1.5" />
        </>}
        {name === 'sync' && <>
          <path d="M20 7v5h-5M4 17v-5h5" />
          <path d="M6.1 9.1A7 7 0 0 1 17.8 6L20 8M4 16l2.2 2A7 7 0 0 0 17.9 14.9" />
        </>}
        {name === 'backup-recovery' && <>
          <path d="M3.5 7.5h7l2 2h8v9h-17z" />
          <path d="M8 14.5a4 4 0 1 1 1.2 2.8M8 11.5v3h3" />
        </>}
        {name === 'help' && <>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M9.7 9.4a2.4 2.4 0 1 1 3.1 2.3c-.8.3-1.3.9-1.3 1.8" />
          <circle cx="12" cy="16.5" r=".5" />
        </>}
      </svg>
    </span>
  );
}
