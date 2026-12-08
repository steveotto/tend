import { useEffect, useMemo, useRef, useState } from 'react';
import type { DiagnosticIncident, DiagnosticStage } from '../domain/diagnostics.ts';
import { convertClassicStateToPreviewEnvelope } from '../storage/canonical-account.ts';
import { backupFailureMessage, createBackupDiagnosticIncident } from '../storage/preview-backup-diagnostics.ts';
import type {
  AutomaticAccountBackupApi,
  AutomaticAccountBackupList,
  AutomaticAccountBackupLabel,
  AutomaticAccountBackupRestoreResult
} from '../storage/preview-account-backup.ts';
import { PreviewAccountBackupError } from '../storage/preview-account-backup.ts';
import { DiagnosticReportDisclosure } from './DiagnosticReportDisclosure.tsx';
import { MoneyGoalDialog } from './MoneyGoalDialog.tsx';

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
  restoreReady?: boolean;
  localRaw?: string | null;
  restoreGuard?: (expectedLocalRaw: string | null) => boolean;
  onRestoreLockChange?: (locked: boolean) => void;
};

type BackupPreviewSummary = {
  labelId: string;
  sourceRevision: number;
  sourcePayloadHash: string;
  savedRhythms: number;
  completions: number;
  workouts: number;
};

type RestoreReview = {
  label: AutomaticAccountBackupLabel;
  expectedRevision: number;
  requestId: string;
  localRaw: string | null;
  summary: BackupPreviewSummary;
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
  onRetrySetup,
  restoreReady = false,
  localRaw = null,
  restoreGuard = () => false,
  onRestoreLockChange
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
  const [restoreReview, setRestoreReview] = useState<RestoreReview | null>(null);
  const [restoreInProgress, setRestoreInProgress] = useState(false);
  const restoreLockHeld = useRef(false);
  const restoreLockChangeRef = useRef(onRestoreLockChange);
  restoreLockChangeRef.current = onRestoreLockChange;

  function setRestoreLock(locked: boolean) {
    if (restoreLockHeld.current === locked) return;
    restoreLockHeld.current = locked;
    restoreLockChangeRef.current?.(locked);
  }

  useEffect(() => () => {
    if (!restoreLockHeld.current) return;
    restoreLockHeld.current = false;
    restoreLockChangeRef.current?.(false);
  }, []);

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
        sourcePayloadHash: result.sourcePayloadHash,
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

  async function beginRestoreReview(label: AutomaticAccountBackupLabel) {
    if (!api || busy || !identityCurrentRef.current() || label.status !== 'ready') return;
    if (!restoreReady || !restoreGuard(localRaw)) {
      setActionError('Save this device and resolve any sync conflict before restoring an account checkpoint. No account data was changed.');
      return;
    }
    let requestId: string;
    try {
      requestId = crypto.randomUUID();
    } catch {
      setActionError('A secure restore request could not be created. No account data was changed.');
      return;
    }
    setBusy(true);
    setMessage('');
    setActionError('');
    setActionIncident(null);
    setPreview(null);
    setRestoreReview(null);
    const expectedLocalRaw = localRaw;
    setRestoreLock(true);
    let stage: DiagnosticStage = 'backup-history';
    let keepLockedForConfirmation = false;
    try {
      const [latest, result] = await Promise.all([
        api.list(),
        api.preview(label.id)
      ]);
      if (!identityCurrentRef.current()) return;
      const currentLabel = latest.labels.find(item => item.id === label.id);
      if (!currentLabel || currentLabel.status !== 'ready'
        || result.id !== currentLabel.id
        || result.sourceRevision !== currentLabel.sourceRevision
        || result.kind !== currentLabel.kind
        || result.localDate !== currentLabel.localDate
        || result.timeZone !== currentLabel.timeZone) {
        throw new PreviewAccountBackupError(
          'stale',
          'The selected checkpoint changed or is no longer available. Refresh history and preview it again.'
        );
      }
      stage = 'data-validation';
      const document = convertClassicStateToPreviewEnvelope(result.sourceState, currentDate);
      const sourceRevision = result.sourceRevision;
      if (sourceRevision === null
        || !Number.isSafeInteger(sourceRevision)
        || sourceRevision < 1) {
        throw new PreviewAccountBackupError(
          'invalid',
          'The checkpoint source revision could not be verified. No account data was changed.'
        );
      }
      if (!restoreGuard(expectedLocalRaw)) {
        throw new PreviewAccountBackupError(
          'stale',
          'This device changed while the checkpoint was being validated. Save or resolve the local changes before restoring.'
        );
      }
      const expectedRevision = latest.status.latestAccountRevision;
      if (expectedRevision === null || expectedRevision < 1) {
        throw new PreviewAccountBackupError(
          'invalid',
          'The current account revision could not be verified. No account data was changed.'
        );
      }
      const summary = {
        labelId: result.id,
        sourceRevision,
        sourcePayloadHash: result.sourcePayloadHash,
        savedRhythms: document.data.savedRhythms.length,
        completions: document.data.datedRhythmCompletions.length,
        workouts: document.data.strength.workouts.length
      };
      setPreview(summary);
      setRestoreReview({
        label: currentLabel,
        expectedRevision,
        requestId,
        localRaw: expectedLocalRaw,
        summary
      });
      keepLockedForConfirmation = true;
    } catch (error) {
      if (identityCurrentRef.current()) {
        setActionError(error instanceof PreviewAccountBackupError
          ? error.message
          : backupFailureMessage(error, stage));
        setActionIncident(createBackupDiagnosticIncident(error, stage, 'backup-restore'));
      }
    } finally {
      setBusy(false);
      if (!keepLockedForConfirmation) setRestoreLock(false);
    }
  }

  function resultFromHistory(
    list: AutomaticAccountBackupList,
    review: RestoreReview
  ): AutomaticAccountBackupRestoreResult | null {
    const safety = list.labels.find(label =>
      label.kind === 'pre-restore'
      && label.restoreRequestId === review.requestId
      && label.restoreSourceLabelId === review.label.id
    );
    if (!safety || safety.restoreSourceRevision !== review.summary.sourceRevision
      || safety.restoredRevision === null || safety.restoredRevision === undefined) {
      return null;
    }
    return {
      requestId: review.requestId,
      sourceRevision: safety.restoreSourceRevision,
      sourcePayloadHash: review.summary.sourcePayloadHash,
      restoredRevision: safety.restoredRevision,
      safetyLabelId: safety.id
    };
  }

  async function restoreWithReconciliation(
    review: RestoreReview
  ): Promise<AutomaticAccountBackupRestoreResult> {
    if (!api) throw new Error('The backup service is unavailable.');
    try {
      return await api.restore(
        review.label.id,
        review.expectedRevision,
        review.summary.sourceRevision,
        review.summary.sourcePayloadHash,
        review.requestId
      );
    } catch (initialError) {
      let latest: AutomaticAccountBackupList;
      try {
        latest = await api.list();
      } catch {
        throw new PreviewAccountBackupError(
          'request',
          'Restore may have completed, but its result could not be verified. Refresh backup history before trying again.'
        );
      }
      const completed = resultFromHistory(latest, review);
      if (completed) return completed;
      if (latest.status.latestAccountRevision !== review.expectedRevision) {
        throw new PreviewAccountBackupError(
          'stale',
          'The account changed during Restore and no matching restore result was found. Refresh history and resolve the account conflict before trying again.'
        );
      }
      const safeError = initialError instanceof PreviewAccountBackupError
        ? initialError.safeError
        : undefined;
      if (safeError?.category !== 'network'
        && safeError?.category !== 'server'
        && safeError?.category !== 'unknown') {
        throw initialError;
      }
      try {
        return await api.restore(
          review.label.id,
          review.expectedRevision,
          review.summary.sourceRevision,
          review.summary.sourcePayloadHash,
          review.requestId
        );
      } catch (retryError) {
        let afterRetry: AutomaticAccountBackupList;
        try {
          afterRetry = await api.list();
        } catch {
          throw new PreviewAccountBackupError(
            'request',
            'Restore may have completed, but its result could not be verified. Refresh backup history before trying again.'
          );
        }
        const retryCompleted = resultFromHistory(afterRetry, review);
        if (retryCompleted) return retryCompleted;
        if (afterRetry.status.latestAccountRevision !== review.expectedRevision) {
          throw new PreviewAccountBackupError(
            'stale',
            'The account changed during Restore and no matching restore result was found. Refresh history and resolve the account conflict before trying again.'
          );
        }
        throw retryError;
      }
    }
  }

  async function confirmRestore() {
    if (!api || !restoreReview || busy || restoreInProgress) return;
    if (!identityCurrentRef.current()) {
      setActionError('The signed-in account could not be verified. No restore was started.');
      return;
    }
    if (!restoreGuard(restoreReview.localRaw)) {
      setActionError('This device changed after review. Save or resolve its sync state before restoring. No account data was changed.');
      setActionIncident(createBackupDiagnosticIncident(
        new PreviewAccountBackupError('stale', 'Local data changed after confirmation.'),
        'backup-history',
        'backup-restore'
      ));
      setRestoreReview(null);
      setRestoreLock(false);
      return;
    }
    setBusy(true);
    setRestoreInProgress(true);
    setMessage('Restoring the selected account checkpoint…');
    setActionError('');
    setActionIncident(null);
    try {
      const result = await restoreWithReconciliation(restoreReview);
      if (!identityCurrentRef.current()) {
        throw new PreviewAccountBackupError(
          'request',
          'The signed-in account changed during Restore. Its outcome is unknown; do not retry until you verify backup history for the original account.'
        );
      }
      setRestoreReview(null);
      setMessage(
        `Account data was restored from revision ${result.sourceRevision} as revision ${result.restoredRevision}. `
        + 'A protected pre-restore safety copy is available in backup history.'
      );
      try {
        const latest = await api.list();
        if (identityCurrentRef.current()) setBackupList(latest);
      } catch (error) {
        if (identityCurrentRef.current()) {
          setHistoryError('Restore succeeded, but backup history could not be refreshed. Use Refresh to verify the protected safety copy.');
          setHistoryIncident(createBackupDiagnosticIncident(error, 'backup-history', 'backup-history'));
        }
      }
    } catch (error) {
      if (identityCurrentRef.current()) {
        setMessage('');
        setActionError(error instanceof PreviewAccountBackupError
          ? error.message
          : backupFailureMessage(error, 'backup-history'));
        setActionIncident(createBackupDiagnosticIncident(error, 'backup-history', 'backup-restore'));
      } else {
        setMessage('');
        setActionError('Restore outcome is unknown because the signed-in account changed. Verify history for the original account before retrying.');
      }
    } finally {
      setBusy(false);
      setRestoreInProgress(false);
      setRestoreReview(null);
      setRestoreLock(false);
    }
  }

  function cancelRestoreReview() {
    if (busy || restoreInProgress) return;
    setRestoreReview(null);
    setMessage('Restore cancelled. No account data was changed.');
    setRestoreLock(false);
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
                  <span>{formatBackupDateTime(label)}</span>
                  <span>{label.status === 'ready'
                    ? `Revision ${label.sourceRevision}`
                    : 'Unavailable backup'}</span>
                  {label.protected && <span>Protected recovery copy</span>}
                  {label.kind === 'pre-restore'
                    && label.restoreSourceRevision !== null
                    && label.restoreSourceRevision !== undefined
                    && label.restoredRevision !== null
                    && label.restoredRevision !== undefined && (
                      <span>
                        Created before restoring checkpoint revision {label.restoreSourceRevision}; account revision {label.restoredRevision} followed.
                      </span>
                    )}
                </div>
                <div className="automatic-account-backups__history-actions">
                  <button
                    type="button"
                    className="btn mini ghost"
                    disabled={busy || label.status !== 'ready'}
                    onClick={() => void previewBackup(label)}
                  >
                    Preview
                  </button>
                  <button
                    type="button"
                    className="btn mini ghost"
                    disabled={busy || label.status !== 'ready' || !restoreReady}
                    aria-describedby={!restoreReady ? 'automatic-backup-restore-readiness' : undefined}
                    onClick={() => void beginRestoreReview(label)}
                  >
                    Restore
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {backupList?.labels.some(label => label.kind === 'pre-restore' && label.protected) && (
          <p id="automatic-backup-restore-capacity">
            Up to two protected recovery copies are retained. Any ready checkpoint, including a protected copy, can be previewed and restored. Restore may be refused if staging the current account snapshot would exceed the existing 32 MiB per-account or 128 MiB aggregate backup caps, or the database storage ceiling; then the account and existing copies remain unchanged.
          </p>
        )}
        {backupList?.labels.some(label => label.status === 'ready') && !restoreReady && (
          <p id="automatic-backup-restore-readiness">
            Restore is available when this device has saved data and no unsaved changes or sync conflict.
          </p>
        )}
      </div>
      {preview && (
        <p role="status">
          Validated read-only preview for revision {preview.sourceRevision}: {preview.savedRhythms} Rhythms,{' '}
          {preview.completions} completion records, and {preview.workouts} workouts.
        </p>
      )}
      {message && <p role="status">{message}</p>}
      {restoreReview && (
        <MoneyGoalDialog
          title="Restore this historical checkpoint?"
          intro="Review the selected backup before making any account changes."
          closeLabel="Cancel restore"
          closeOnEscape={!restoreInProgress}
          trapFocus
          phoneFullScreen
          scrollableBody
          dialogClassName="automatic-account-backups__restore-dialog"
          bodyClassName="automatic-account-backups__restore-body"
          footer={(
            <div className="automatic-account-backups__restore-actions">
              <button
                type="button"
                className="btn mini ghost"
                disabled={restoreInProgress}
                onClick={cancelRestoreReview}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn mini"
                disabled={restoreInProgress}
                onClick={() => void confirmRestore()}
              >
                {restoreInProgress ? 'Restoring…' : 'Confirm restore'}
              </button>
            </div>
          )}
          onClose={cancelRestoreReview}
        >
          <dl className="automatic-account-backups__restore-details">
            <div><dt>Checkpoint date and time</dt><dd>{formatBackupDateTime(restoreReview.label)}</dd></div>
            <div><dt>Checkpoint type</dt><dd>{backupLabelTitle(restoreReview.label)}</dd></div>
            <div><dt>Source revision</dt><dd>{restoreReview.summary.sourceRevision}</dd></div>
            {restoreReview.label.kind === 'pre-restore'
              && restoreReview.label.restoreSourceRevision !== null
              && restoreReview.label.restoreSourceRevision !== undefined
              && restoreReview.label.restoredRevision !== null
              && restoreReview.label.restoredRevision !== undefined && (
                <div>
                  <dt>Prior restore lineage</dt>
                  <dd>
                    This safety copy was saved before restoring checkpoint revision {restoreReview.label.restoreSourceRevision}; that restore advanced the account to revision {restoreReview.label.restoredRevision}.
                  </dd>
                </div>
              )}
            <div>
              <dt>Included</dt>
              <dd>
                {restoreReview.summary.savedRhythms} Rhythms, {restoreReview.summary.completions} completion records,{' '}
                {restoreReview.summary.workouts} workouts
              </dd>
            </div>
          </dl>
          <div className="automatic-account-backups__restore-warning">
            <p>This replaces your account data with this backup. Other devices will receive the restored data when they sync.</p>
            <p>Changes made after the checkpoint will be replaced. A validated protected copy of the current account state is staged first. After replacement succeeds, only the oldest eligible protected copy is rotated; the selected checkpoint is not rotated until its contents have been validated and consumed.</p>
            <p>If the current archive, documents, and photos cannot fit within the existing account, aggregate, or database capacity limits while staging, Restore is refused without changing the account or existing copies.</p>
          </div>
          {restoreInProgress && (
            <p role="status" aria-live="polite">
              Restore is in progress. Keep this page open while the account and safety copy are updated together.
            </p>
          )}
        </MoneyGoalDialog>
      )}
    </section>
  );
}

function backupLabelTitle(label: AutomaticAccountBackupLabel): string {
  if (label.kind === 'daily') return 'Daily history';
  if (label.kind === 'pre-restore') return 'Pre-restore safety copy';
  return label.blockId ? `Time-block checkpoint · ${label.blockId}` : 'Time-block checkpoint';
}

function formatBackupDateTime(label: AutomaticAccountBackupLabel): string {
  const timestamp = Date.parse(label.boundaryAt);
  if (!Number.isFinite(timestamp)) return `${label.localDate} · ${label.timeZone}`;
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: label.timeZone
    }).format(timestamp) + ` · ${label.timeZone}`;
  } catch {
    return `${label.localDate} · ${label.timeZone}`;
  }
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
