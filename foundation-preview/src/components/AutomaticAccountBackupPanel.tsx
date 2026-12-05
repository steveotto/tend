import { useEffect, useRef, useState } from 'react';
import { convertClassicStateToPreviewEnvelope } from '../storage/canonical-account.ts';
import type {
  AutomaticAccountBackupApi,
  AutomaticAccountBackupList,
  AutomaticAccountBackupLabel
} from '../storage/preview-account-backup.ts';

type AutomaticAccountBackupPanelProps = {
  api: AutomaticAccountBackupApi | null;
  accountId: string;
  authRefreshSequence: number;
  refreshSequence: number;
  currentDate: string;
  isIdentityCurrent: () => boolean;
  setupError: string;
  setupBusy: boolean;
  onRetrySetup: () => void;
};

type BackupPreviewSummary = {
  labelId: string;
  sourceRevision: number;
  savedRhythms: number;
  completions: number;
  workouts: number;
};

const stateMessages = {
  waiting: 'The first complete account backup is not available yet.',
  ready: 'Automatic account backups are active.',
  unavailable: 'A backup could not be completed. Check the latest status below.',
  error: 'Automatic backup processing reported an error. Check the latest status below.'
} as const;

export function AutomaticAccountBackupPanel({
  api,
  accountId,
  authRefreshSequence,
  refreshSequence,
  currentDate,
  isIdentityCurrent,
  setupError,
  setupBusy,
  onRetrySetup
}: AutomaticAccountBackupPanelProps) {
  const identityCurrentRef = useRef(isIdentityCurrent);
  identityCurrentRef.current = isIdentityCurrent;
  const [backupList, setBackupList] = useState<AutomaticAccountBackupList | null>(null);
  const [timeZoneDraft, setTimeZoneDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [historyError, setHistoryError] = useState('');
  const [preview, setPreview] = useState<BackupPreviewSummary | null>(null);

  useEffect(() => {
    let active = true;
    setBackupList(null);
    setTimeZoneDraft('');
    setPreview(null);
    setMessage('');
    setHistoryError('');
    setBusy(false);
    if (!api || !identityCurrentRef.current()) return () => { active = false; };

    setBusy(true);
    void api.list().then(
      result => {
        if (!active || !identityCurrentRef.current()) return;
        setBackupList(result);
        setTimeZoneDraft(result.settings?.timeZone ?? '');
      },
      error => {
        if (!active || !identityCurrentRef.current()) return;
        setHistoryError(error instanceof Error
          ? error.message
          : 'Automatic backup history could not be loaded.');
      }
    ).finally(() => {
      if (active) setBusy(false);
    });

    return () => { active = false; };
  }, [api, accountId, authRefreshSequence, refreshSequence]);

  async function refreshList() {
    if (!api || busy || !identityCurrentRef.current()) return;
    setBusy(true);
    setMessage('');
    setHistoryError('');
    try {
      const result = await api.list();
      if (!identityCurrentRef.current()) return;
      setBackupList(result);
      setTimeZoneDraft(result.settings?.timeZone ?? '');
      setPreview(null);
    } catch (error) {
      if (identityCurrentRef.current()) {
        setHistoryError(error instanceof Error
          ? error.message
          : 'Automatic backup history could not be refreshed.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function saveTimeZone() {
    if (!api || busy || !identityCurrentRef.current() || !backupList?.settings) return;
    setBusy(true);
    setMessage('');
    setPreview(null);
    try {
      await api.setTimeZone(timeZoneDraft.trim());
      const result = await api.list();
      if (!identityCurrentRef.current()) return;
      setBackupList(result);
      setTimeZoneDraft(result.settings?.timeZone ?? '');
      setMessage('Backup time zone updated. Existing backup labels keep their original time zone.');
    } catch (error) {
      if (identityCurrentRef.current()) {
        setMessage(error instanceof Error
          ? error.message
          : 'The backup time zone could not be updated.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function previewBackup(label: AutomaticAccountBackupLabel) {
    if (!api || busy || !identityCurrentRef.current() || label.status !== 'ready') return;
    setBusy(true);
    setMessage('');
    setPreview(null);
    try {
      const result = await api.preview(label.id);
      if (!identityCurrentRef.current()) return;
      const document = convertClassicStateToPreviewEnvelope(result.sourceState, currentDate);
      setPreview({
        labelId: result.id,
        sourceRevision: result.sourceRevision ?? 0,
        savedRhythms: document.data.savedRhythms.length,
        completions: document.data.datedRhythmCompletions.length,
        workouts: document.data.strength.workouts.length
      });
    } catch (error) {
      if (identityCurrentRef.current()) {
        setMessage(error instanceof Error
          ? `This backup could not be validated for preview. ${error.message}`
          : 'This backup could not be validated for preview.');
      }
    } finally {
      setBusy(false);
    }
  }

  const status = backupList?.status;
  const statusMessage = status
    ? stateMessages[status.state]
    : historyError
      ? 'Automatic backup status could not be loaded.'
      : busy
        ? 'Checking automatic backup status…'
        : 'Automatic backup status is unavailable.';
  return (
    <section className="automatic-account-backups" aria-labelledby="automatic-account-backups-title">
      <h3 id="automatic-account-backups-title">Automatic account backups</h3>
      <p role="status">{statusMessage}</p>
      {setupError && <p className="automatic-account-backups__error" role="alert">{setupError}</p>}
      {setupError && (
        <button
          type="button"
          className="btn mini ghost"
          disabled={setupBusy}
          onClick={onRetrySetup}
        >
          {setupBusy ? 'Retrying initialization…' : 'Retry initialization'}
        </button>
      )}
      {historyError && <p className="automatic-account-backups__error" role="alert">{historyError}</p>}
      {status?.lastErrorCode && (
        <p className="automatic-account-backups__error" role="alert">
          Latest backup status: {status.lastErrorCode}.
        </p>
      )}
      {!api && <p>Automatic account backup history is unavailable in this session.</p>}
      {backupList?.settings && (
        <div className="automatic-account-backups__timezone">
          <label htmlFor="automatic-backup-time-zone">Backup time zone</label>
          <div>
            <input
              id="automatic-backup-time-zone"
              type="text"
              value={timeZoneDraft}
              onChange={event => setTimeZoneDraft(event.currentTarget.value)}
              autoComplete="off"
              spellCheck={false}
              aria-describedby="automatic-backup-time-zone-help"
            />
            <button
              type="button"
              className="btn mini ghost"
              disabled={busy || timeZoneDraft.trim() === backupList.settings.timeZone}
              onClick={() => void saveTimeZone()}
            >
              Save time zone
            </button>
          </div>
          <p id="automatic-backup-time-zone-help">
            This setting only labels backup history. It does not change Rhythm schedules or scoring.
          </p>
        </div>
      )}
      <div className="automatic-account-backups__history">
        <div className="automatic-account-backups__history-heading">
          <h4>Backup history</h4>
          <button type="button" className="btn mini ghost" disabled={busy || !api} onClick={() => void refreshList()}>
            {busy ? 'Working…' : historyError ? 'Retry' : 'Refresh'}
          </button>
        </div>
        {backupList && backupList.labels.length === 0 && (
          <p>No completed backup history is available yet.</p>
        )}
        {backupList && backupList.labels.length > 0 && (
          <ul>
            {backupList.labels.map(label => (
              <li key={label.id}>
                <div>
                  <strong>{backupLabelTitle(label)}</strong>
                  <span>{label.localDate} · {label.timeZone}</span>
                  <span>{label.status === 'ready'
                    ? `Revision ${label.sourceRevision}`
                    : `Unavailable: ${label.unavailableReason ?? 'not recorded'}`}</span>
                  {label.protected && <span>Protected recovery copy</span>}
                </div>
                <button
                  type="button"
                  className="btn mini ghost"
                  disabled={busy || label.status !== 'ready'}
                  onClick={() => void previewBackup(label)}
                >
                  Preview
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {preview && (
        <p role="status">
          Validated read-only preview for revision {preview.sourceRevision}: {preview.savedRhythms} Rhythms,{' '}
          {preview.completions} completion records, and {preview.workouts} workouts.
        </p>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}

function backupLabelTitle(label: AutomaticAccountBackupLabel): string {
  if (label.kind === 'daily') return 'Daily history';
  if (label.kind === 'pre-restore') return 'Pre-restore safety copy';
  return label.blockId ? `Time-block checkpoint · ${label.blockId}` : 'Time-block checkpoint';
}
