import { useEffect, useMemo, useRef, useState } from 'react';
import type { DiagnosticIncident, DiagnosticStage } from '../domain/diagnostics.ts';
import { convertClassicStateToPreviewEnvelope } from '../storage/canonical-account.ts';
import { backupFailureMessage, createBackupDiagnosticIncident } from '../storage/preview-backup-diagnostics.ts';
import type {
  AutomaticAccountBackupApi,
  AutomaticAccountBackupList,
  AutomaticAccountBackupLabel
} from '../storage/preview-account-backup.ts';
import { DiagnosticReportDisclosure } from './DiagnosticReportDisclosure.tsx';

type AutomaticAccountBackupPanelProps = {
  api: AutomaticAccountBackupApi | null;
  accountId: string;
  authRefreshSequence: number;
  refreshSequence: number;
  currentDate: string;
  isIdentityCurrent: () => boolean;
  setupError: string;
  setupIncident?: DiagnosticIncident | null;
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
  setupIncident = null,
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
  const [historyIncident, setHistoryIncident] = useState<DiagnosticIncident | null>(null);
  const [actionError, setActionError] = useState('');
  const [actionIncident, setActionIncident] = useState<DiagnosticIncident | null>(null);
  const [preview, setPreview] = useState<BackupPreviewSummary | null>(null);

  useEffect(() => {
    let active = true;
    setBackupList(null);
    setTimeZoneDraft('');
    setPreview(null);
    setMessage('');
    setHistoryError('');
    setHistoryIncident(null);
    setActionError('');
    setActionIncident(null);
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
        setHistoryError(backupFailureMessage(error, 'backup-history'));
        setHistoryIncident(createBackupDiagnosticIncident(error, 'backup-history', 'backup-history'));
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
    setHistoryIncident(null);
    try {
      const result = await api.list();
      if (!identityCurrentRef.current()) return;
      setBackupList(result);
      setTimeZoneDraft(result.settings?.timeZone ?? '');
      setPreview(null);
    } catch (error) {
      if (identityCurrentRef.current()) {
        setHistoryError(backupFailureMessage(error, 'backup-history'));
        setHistoryIncident(createBackupDiagnosticIncident(error, 'backup-history', 'backup-history'));
      }
    } finally {
      setBusy(false);
    }
  }

  async function saveTimeZone() {
    if (!api || busy || !identityCurrentRef.current() || !backupList?.settings) return;
    setBusy(true);
    setMessage('');
    setActionError('');
    setActionIncident(null);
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
        setActionError(backupFailureMessage(error, 'backup-history'));
        setActionIncident(createBackupDiagnosticIncident(error, 'backup-history', 'backup-history'));
      }
    } finally {
      setBusy(false);
    }
  }

  async function previewBackup(label: AutomaticAccountBackupLabel) {
    if (!api || busy || !identityCurrentRef.current() || label.status !== 'ready') return;
    setBusy(true);
    setMessage('');
    setActionError('');
    setActionIncident(null);
    setPreview(null);
    let stage: DiagnosticStage = 'backup-history';
    try {
      const result = await api.preview(label.id);
      if (!identityCurrentRef.current()) return;
      stage = 'data-validation';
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
        setActionError(backupFailureMessage(error, stage));
        setActionIncident(createBackupDiagnosticIncident(error, stage, 'backup-history'));
      }
    } finally {
      setBusy(false);
    }
  }

  const status = backupList?.status;
  const captureIncident = useMemo(
    () => status?.lastErrorCode
      ? createBackupDiagnosticIncident(null, 'backup-capture', 'backup-capture', status.lastErrorCode)
      : null,
    [status?.lastErrorCode]
  );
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
      {status && <p role="status">{backupCoverageMessage(status)}</p>}
      {setupError && <p className="automatic-account-backups__error" role="alert">{setupError}</p>}
      {setupIncident && <DiagnosticReportDisclosure incident={setupIncident} />}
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
      {historyIncident && <DiagnosticReportDisclosure incident={historyIncident} />}
      {status?.lastErrorCode && (
        <p className="automatic-account-backups__error" role="alert">
          Automatic backup capture reported an error. The exact cause is shown in its diagnostic report.
        </p>
      )}
      {captureIncident && <DiagnosticReportDisclosure incident={captureIncident} />}
      {actionError && <p className="automatic-account-backups__error" role="alert">{actionError}</p>}
      {actionIncident && <DiagnosticReportDisclosure incident={actionIncident} />}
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
                    : 'Unavailable backup'}</span>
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

function backupCoverageMessage(status: NonNullable<AutomaticAccountBackupList['status']>): string {
  const accountRevision = status.latestAccountRevision;
  if (accountRevision === null) {
    return 'The current account revision could not be verified; recent changes may not be protected.';
  }
  if (!status.hasUnresolvedCaptureGap
    && status.latestSourceRevision !== null
    && status.latestSourceRevision >= accountRevision) {
    return `Current account revision ${accountRevision} has automatic backup protection.`;
  }
  return `Recent account changes (revision ${accountRevision}) are not protected by an automatic backup.`;
}
