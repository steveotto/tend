import { useEffect, useMemo, useRef, useState } from 'react';
import type { DiagnosticIncident, DiagnosticStage } from '../domain/diagnostics.ts';
import { PREVIEW_SCHEMA_VERSION } from '../domain/preview-state.ts';
import { CANONICAL_PREVIEW_ENVELOPE_KEY, convertClassicStateToPreviewEnvelope } from '../storage/canonical-account.ts';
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
  sourceSchemaVersion: number;
  sourcePayloadHash: string;
  people: number;
  prayerRequests: number;
  prayerLogs: number;
  savedRhythms: number;
  completions: number;
  workouts: number;
};

type BackupDetailState =
  | { label: AutomaticAccountBackupLabel; state: 'loading' }
  | { label: AutomaticAccountBackupLabel; state: 'ready'; summary: BackupPreviewSummary }
  | { label: AutomaticAccountBackupLabel; state: 'error'; message: string; incident?: DiagnosticIncident };

type RestoreReview = {
  label: AutomaticAccountBackupLabel;
  expectedRevision: number;
  requestId: string;
  localRaw: string | null;
  summary: BackupPreviewSummary;
  upgradedState: Record<string, unknown> | null;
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
  const [timeZoneMessage, setTimeZoneMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [historyError, setHistoryError] = useState('');
  const [historyIncident, setHistoryIncident] = useState<DiagnosticIncident | null>(null);
  const [actionError, setActionError] = useState('');
  const [actionIncident, setActionIncident] = useState<DiagnosticIncident | null>(null);
  const [backupDetail, setBackupDetail] = useState<BackupDetailState | null>(null);
  const [timeZonePickerOpen, setTimeZonePickerOpen] = useState(false);
  const [restoreReview, setRestoreReview] = useState<RestoreReview | null>(null);
  const [restoreInProgress, setRestoreInProgress] = useState(false);
  const restoreLockHeld = useRef(false);
  const restoreLockChangeRef = useRef(onRestoreLockChange);
  const restoreFocusTargetRef = useRef<HTMLButtonElement | null>(null);
  const backupRowTriggers = useRef(new Map<string, HTMLButtonElement>());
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
    setTimeZoneMessage('');
    setTimeZonePickerOpen(false);
    setBackupDetail(null);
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
    if (!isValidTimeZone(timeZoneDraft.trim())) {
      setActionError('Choose a valid time zone from the searchable list.');
      return;
    }
    setBusy(true);
    setMessage('');
    setActionError('');
    setActionIncident(null);
    try {
      await api.setTimeZone(timeZoneDraft.trim());
      const result = await api.list();
      if (!identityCurrentRef.current()) return;
      setBackupList(result);
      setTimeZoneDraft(result.settings?.timeZone ?? '');
      setTimeZoneMessage('Backup time zone saved. Existing saved versions keep their original time zone.');
      setTimeZonePickerOpen(false);
    } catch (error) {
      if (identityCurrentRef.current()) {
        setActionError(backupFailureMessage(error, 'backup-history'));
        setActionIncident(createBackupDiagnosticIncident(error, 'backup-history', 'backup-history'));
      }
    } finally {
      setBusy(false);
    }
  }

  async function openBackupDetail(label: AutomaticAccountBackupLabel) {
    setBackupDetail({ label, state: 'loading' });
    if (label.status !== 'ready') {
      const message = backupUnavailableMessage(label);
      setBackupDetail({
        label,
        state: 'error',
        message,
        incident: createBackupDiagnosticIncident(
          new PreviewAccountBackupError('stale', message),
          'backup-history',
          'backup-history'
        )
      });
      return;
    }
    if (!api || busy || !identityCurrentRef.current()) {
      setBackupDetail({
        label,
        state: 'error',
        message: 'Backup history is not available in this session. No account data was changed.'
      });
      return;
    }
    setBusy(true);
    setMessage('');
    setActionError('');
    setActionIncident(null);
    let stage: DiagnosticStage = 'backup-history';
    try {
      const result = await api.preview(label.id);
      if (!identityCurrentRef.current()) return;
      if (result.id !== label.id
        || result.status !== 'ready'
        || result.sourceRevision !== label.sourceRevision
        || result.sourceSchemaVersion !== label.sourceSchemaVersion
        || result.kind !== label.kind
        || result.localDate !== label.localDate
        || result.timeZone !== label.timeZone) {
        throw new PreviewAccountBackupError(
          'stale',
          'This saved version changed while it was being opened. Refresh the list and try again.'
        );
      }
      stage = 'data-validation';
      const document = convertClassicStateToPreviewEnvelope(result.sourceState, currentDate);
      if (result.sourceRevision === null
        || !Number.isSafeInteger(result.sourceRevision)
        || result.sourceRevision < 1
        || result.sourceSchemaVersion === null
        || result.sourceSchemaVersion > PREVIEW_SCHEMA_VERSION
        || !/^[0-9a-f]{64}$/.test(result.sourcePayloadHash)) {
        throw new PreviewAccountBackupError(
          'invalid',
          'The saved version could not be fully verified. No account data was changed.'
        );
      }
      const summary = {
        labelId: result.id,
        sourceRevision: result.sourceRevision,
        sourceSchemaVersion: result.sourceSchemaVersion,
        sourcePayloadHash: result.sourcePayloadHash,
        people: document.data.people.length,
        prayerRequests: document.data.prayerRequests.length,
        prayerLogs: document.data.prayerRequests.reduce(
          (total, prayer) => total + prayer.prayerLogs.length,
          0
        ),
        savedRhythms: document.data.savedRhythms.length,
        completions: document.data.datedRhythmCompletions.length,
        workouts: document.data.strength.workouts.length
      };
      setBackupDetail({ label, state: 'ready', summary });
    } catch (error) {
      if (identityCurrentRef.current()) {
        const message = error instanceof PreviewAccountBackupError
          ? error.message
          : backupFailureMessage(error, stage);
        setBackupDetail({
          label,
          state: 'error',
          message,
          incident: createBackupDiagnosticIncident(error, stage, 'backup-history')
        });
      }
    } finally {
      setBusy(false);
    }
  }

  async function beginRestoreReview(label: AutomaticAccountBackupLabel) {
    if (!api || busy || !identityCurrentRef.current() || label.status !== 'ready') return;
    if (!restoreReady || !restoreGuard(localRaw)) {
      setActionError('Save this device and resolve any sync conflict before restoring an account checkpoint. No account data was changed.');
      focusRestoreSourceRow();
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
        || result.sourceSchemaVersion !== currentLabel.sourceSchemaVersion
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
        || sourceRevision < 1
        || result.sourceSchemaVersion === null
        || result.sourceSchemaVersion > PREVIEW_SCHEMA_VERSION
        || !isRecord(result.sourceState)) {
        throw new PreviewAccountBackupError(
          'invalid',
          'The checkpoint source revision or format could not be verified. No account data was changed.'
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
        sourceSchemaVersion: result.sourceSchemaVersion,
        sourcePayloadHash: result.sourcePayloadHash,
        people: document.data.people.length,
        prayerRequests: document.data.prayerRequests.length,
        prayerLogs: document.data.prayerRequests.reduce(
          (total, prayer) => total + prayer.prayerLogs.length,
          0
        ),
        savedRhythms: document.data.savedRhythms.length,
        completions: document.data.datedRhythmCompletions.length,
        workouts: document.data.strength.workouts.length
      };
      const upgradedState = result.sourceSchemaVersion < PREVIEW_SCHEMA_VERSION
        ? {
            ...result.sourceState,
            [CANONICAL_PREVIEW_ENVELOPE_KEY]: document
          }
        : null;
      setRestoreReview({
        label: currentLabel,
        expectedRevision,
        requestId,
        localRaw: expectedLocalRaw,
        summary,
        upgradedState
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
      if (!keepLockedForConfirmation) {
        setRestoreLock(false);
        focusRestoreSourceRow();
      }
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
    const performRestore = () => {
      if (review.upgradedState) {
        if (!api.restoreUpgraded) {
          throw new PreviewAccountBackupError(
            'unsupported',
            'This older backup needs an account-format upgrade. The safe restore service is not available yet. No account data was changed.'
          );
        }
        return api.restoreUpgraded(
          review.label.id,
          review.expectedRevision,
          review.summary.sourceRevision,
          review.summary.sourcePayloadHash,
          review.requestId,
          review.upgradedState
        );
      }
      return api.restore(
        review.label.id,
        review.expectedRevision,
        review.summary.sourceRevision,
        review.summary.sourcePayloadHash,
        review.requestId
      );
    };
    try {
      return await performRestore();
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
        return await performRestore();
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
      await restoreWithReconciliation(restoreReview);
      if (!identityCurrentRef.current()) {
        throw new PreviewAccountBackupError(
          'request',
          'The signed-in account changed during Restore. Its outcome is unknown; do not retry until you verify backup history for the original account.'
        );
      }
      setRestoreReview(null);
      setMessage('Backup restored. Your previous account data is available as a protected recovery copy in saved versions.');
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
      focusRestoreSourceRow();
    }
  }

  function cancelRestoreReview() {
    if (busy || restoreInProgress) return;
    setRestoreReview(null);
    setMessage('Restore cancelled. No account data was changed.');
    setRestoreLock(false);
    focusRestoreSourceRow();
  }

  function focusRestoreSourceRow() {
    window.setTimeout(() => restoreFocusTargetRef.current?.focus(), 0);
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
  const readyLabels = (backupList?.labels.filter(label => label.status === 'ready') ?? [])
    .sort(compareBackupLabelsNewestFirst);
  const unavailableLabels = (backupList?.labels.filter(label => label.status !== 'ready') ?? [])
    .sort(compareBackupLabelsNewestFirst);
  const latestRetained = readyLabels[0] ?? null;
  const latestProtectedLabelId = readyLabels.find(
    label => label.kind === 'pre-restore' && label.protected
  )?.id ?? null;
  const latestRetainedRevision = readyLabels.reduce(
    (latest, label) => Math.max(latest, label.sourceRevision ?? 0),
    0
  );
  const newerSourceWaiting = Boolean(
    status?.latestSourceRevision !== null
    && status?.latestSourceRevision !== undefined
    && status.latestSourceRevision > latestRetainedRevision
  );
  const timeZoneOptions = supportedTimeZones(backupList?.settings?.timeZone ?? timeZoneDraft);
  return (
    <section className="automatic-account-backups" aria-labelledby="automatic-account-backups-title">
      <h3 id="automatic-account-backups-title">Automatic backups</h3>
      <p role="status">{statusMessage}</p>
      {status && (
        <div className="automatic-account-backups__coverage" aria-label="Automatic backup coverage">
          <p role="status">{backupCoverageMessage(status, latestRetained, newerSourceWaiting)}</p>
          <p>
            Latest source capture:{' '}
            {status.lastSuccessAt
              ? formatBackupTimestamp(status.lastSuccessAt, backupList?.settings?.timeZone)
              : 'No successful capture is recorded.'}
          </p>
          <p>
            Latest retained backup:{' '}
            {latestRetained
              ? `${formatBackupRowLabel(latestRetained, currentDate, latestProtectedLabelId)} · ${formatBackupDateTime(latestRetained)}`
              : 'None available yet.'}
          </p>
        </div>
      )}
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
        <div className="automatic-account-backups__timezone" aria-labelledby="automatic-backup-time-zone-heading">
          <h4 id="automatic-backup-time-zone-heading">Backup time zone</h4>
          <div className="automatic-account-backups__timezone-current">
            <p>
              <strong>{formatTimeZoneDisplay(backupList.settings.timeZone)}</strong>
              {' · '}{formatTimeZoneOffset(new Date(), backupList.settings.timeZone)}
            </p>
            <button
              type="button"
              className="btn mini ghost"
              disabled={busy}
              onClick={() => {
                setTimeZoneDraft(backupList.settings?.timeZone ?? '');
                setTimeZoneMessage('');
                setTimeZonePickerOpen(true);
              }}
            >
              Change
            </button>
          </div>
          <p>This setting only labels backup history. It does not change Rhythms or schedules.</p>
          {timeZoneMessage && <p role="status">{timeZoneMessage}</p>}
        </div>
      )}
      <div className="automatic-account-backups__history" aria-labelledby="automatic-account-backups-history-title">
        <div className="automatic-account-backups__history-heading">
          <h4 id="automatic-account-backups-history-title">Saved versions</h4>
          <button type="button" className="btn mini ghost" disabled={busy || !api} onClick={() => void refreshList()}>
            {busy ? 'Working…' : historyError ? 'Retry' : 'Refresh'}
          </button>
        </div>
        {backupList && backupList.labels.length === 0 && (
          <p>No completed backup history is available yet.</p>
        )}
        {readyLabels.length > 0 && (
          <ul>
            {readyLabels.map(label => (
              <li key={label.id}>
                <div>
                  <strong>{formatBackupRowLabel(label, currentDate, latestProtectedLabelId)}</strong>
                  <span>{formatBackupDateTime(label)}</span>
                  <span>{label.protected ? 'Protected recovery copy' : 'Automatic backup'}</span>
                </div>
                <div className="automatic-account-backups__history-actions">
                  <button
                    type="button"
                    className="btn mini ghost"
                    disabled={busy}
                    ref={node => {
                      if (node) backupRowTriggers.current.set(label.id, node);
                      else backupRowTriggers.current.delete(label.id);
                    }}
                    onClick={() => void openBackupDetail(label)}
                  >
                    View backup
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {unavailableLabels.length > 0 && (
          <details className="automatic-account-backups__unavailable">
            <summary>Unavailable backups ({unavailableLabels.length})</summary>
            <ul>
              {unavailableLabels.map(label => (
                <li key={label.id}>
                  <div>
                    <strong>{formatBackupRowLabel(label, currentDate, latestProtectedLabelId)}</strong>
                    <span>{formatBackupDateTime(label)}</span>
                    <span>{backupUnavailableMessage(label)}</span>
                  </div>
                  <div className="automatic-account-backups__history-actions">
                    <button
                      type="button"
                      className="btn mini ghost"
                      disabled={busy}
                      ref={node => {
                        if (node) backupRowTriggers.current.set(label.id, node);
                        else backupRowTriggers.current.delete(label.id);
                      }}
                      onClick={() => void openBackupDetail(label)}
                    >
                      View backup
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
      <details className="automatic-account-backups__technical">
        <summary>Technical details</summary>
        <p>Backup time zone identifier: {backupList?.settings?.timeZone ?? 'unavailable'}.</p>
        <p>Latest account revision: {status?.latestAccountRevision ?? 'not verified'}.</p>
        <p>Latest source revision: {status?.latestSourceRevision ?? 'not available'}.</p>
        {backupList?.labels.map(label => (
          <p key={label.id}>
            {formatBackupRowLabel(label, currentDate, latestProtectedLabelId)}
            {' · source revision '}{label.sourceRevision ?? 'unknown'}
            {' · archive format '}{label.archiveFormatVersion ?? 'unknown'}
            {' · schema '}{label.sourceSchemaVersion ?? 'unknown'}
            {label.unavailableReason ? ` · unavailable reason ${label.unavailableReason}` : ''}
            {label.restoreSourceRevision !== null && label.restoreSourceRevision !== undefined
              ? ` · prior restore source revision ${label.restoreSourceRevision}`
              : ''}
            {label.restoredRevision !== null && label.restoredRevision !== undefined
              ? ` · following account revision ${label.restoredRevision}`
              : ''}
          </p>
        ))}
      </details>
      {backupDetail && (
        <MoneyGoalDialog
          title="Backup details"
          intro={formatBackupRowLabel(backupDetail.label, currentDate, latestProtectedLabelId)}
          closeLabel="Close backup details"
          trapFocus
          phoneFullScreen
          scrollableBody
          dialogClassName="automatic-account-backups__detail-dialog"
          bodyClassName="automatic-account-backups__detail-body"
          footer={(
            <div className="automatic-account-backups__restore-actions">
              <button
                type="button"
                className="btn mini ghost"
                disabled={busy}
                onClick={() => setBackupDetail(null)}
              >
                Close
              </button>
              {backupDetail.state === 'ready' && api?.restore && restoreReady && (
                <button
                  type="button"
                  className="btn mini"
                  disabled={busy}
                  onClick={() => {
                    const label = backupDetail.label;
                    restoreFocusTargetRef.current = backupRowTriggers.current.get(label.id) ?? null;
                    setBackupDetail(null);
                    void beginRestoreReview(label);
                  }}
                >
                  Restore this backup
                </button>
              )}
            </div>
          )}
          onClose={() => {
            if (!busy) setBackupDetail(null);
          }}
        >
          <dl className="automatic-account-backups__restore-details">
            <div><dt>Date and time</dt><dd>
              {formatBackupDateTime(backupDetail.label)} ({formatTimeZoneDisplay(backupDetail.label.timeZone)})
            </dd></div>
            <div><dt>Type</dt><dd>{backupLabelTitle(backupDetail.label)}</dd></div>
            <div><dt>Protection</dt><dd>
              {backupDetail.label.protected ? 'Protected recovery copy' : 'Saved historical backup'}
            </dd></div>
            {backupDetail.state === 'ready' && (
              <>
                <div><dt>Included</dt><dd>
                  {backupDetail.summary.people} People, {backupDetail.summary.prayerRequests} Prayer requests,
                  {' '}{backupDetail.summary.prayerLogs} Prayer history logs, {backupDetail.summary.savedRhythms} Rhythms,
                  {' '}{backupDetail.summary.completions} completion records, and {backupDetail.summary.workouts} workouts
                </dd></div>
                <div><dt>Saved schema</dt><dd>v{backupDetail.summary.sourceSchemaVersion}</dd></div>
                <div><dt>Validation</dt><dd>Validated read-only. Viewing this backup did not change account data.</dd></div>
              </>
            )}
          </dl>
          {backupDetail.state === 'loading' && (
            <p role="status" aria-live="polite">Loading and validating this backup read-only…</p>
          )}
          {backupDetail.state === 'error' && (
            <>
              <p className="automatic-account-backups__error" role="alert">{backupDetail.message}</p>
              {backupDetail.label.unavailableReason && (
                <details className="automatic-account-backups__technical">
                  <summary>Technical details</summary>
                  <p>Availability reason: {backupDetail.label.unavailableReason}.</p>
                </details>
              )}
              {backupDetail.incident && <DiagnosticReportDisclosure incident={backupDetail.incident} />}
            </>
          )}
          {backupDetail.state === 'ready' && (
            <>
              {backupUpgradeNotice(backupDetail.summary.sourceSchemaVersion) && (
                <p className="automatic-account-backups__restore-warning">
                  {backupUpgradeNotice(backupDetail.summary.sourceSchemaVersion)}
                </p>
              )}
              {(!api?.restore) && <p>Historical Restore is not available in this session.</p>}
              {api?.restore && !restoreReady && (
                <p id="automatic-backup-restore-readiness">
                  Restore is unavailable until this browser is saved and there is no sync conflict.
                </p>
              )}
              {backupDetail.summary && (
                <details className="automatic-account-backups__technical">
                  <summary>Technical details</summary>
                  <p>Source revision: {backupDetail.summary.sourceRevision}.</p>
                  <p>Payload SHA-256: {backupDetail.summary.sourcePayloadHash}.</p>
                  <p>Time zone identifier: {backupDetail.label.timeZone}.</p>
                  {backupDetail.label.restoreSourceRevision !== null
                    && backupDetail.label.restoreSourceRevision !== undefined
                    && backupDetail.label.restoredRevision !== null
                    && backupDetail.label.restoredRevision !== undefined && (
                      <p>
                        This copy was created before restoring source revision {backupDetail.label.restoreSourceRevision};
                        {' '}the account then advanced to revision {backupDetail.label.restoredRevision}.
                      </p>
                    )}
                </details>
              )}
            </>
          )}
        </MoneyGoalDialog>
      )}
      {timeZonePickerOpen && backupList?.settings && (
        <MoneyGoalDialog
          title="Change backup time zone"
          intro="Choose the time zone used for automatic backup labels."
          closeLabel="Cancel time zone change"
          trapFocus
          phoneFullScreen
          scrollableBody
          dialogClassName="automatic-account-backups__timezone-dialog"
          onClose={() => {
            if (!busy) setTimeZonePickerOpen(false);
          }}
          footer={(
            <div className="automatic-account-backups__restore-actions">
              <button
                type="button"
                className="btn mini ghost"
                disabled={busy}
                onClick={() => setTimeZonePickerOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn mini"
                disabled={busy || !isValidTimeZone(timeZoneDraft.trim())
                  || timeZoneDraft.trim() === backupList.settings.timeZone}
                onClick={() => void saveTimeZone()}
              >
                {busy ? 'Saving…' : 'Save time zone'}
              </button>
            </div>
          )}
        >
          <label htmlFor="automatic-backup-time-zone">Search time zones</label>
          <input
            id="automatic-backup-time-zone"
            type="search"
            list="automatic-backup-time-zones"
            value={timeZoneDraft}
            onChange={event => setTimeZoneDraft(event.currentTarget.value)}
            autoComplete="off"
            spellCheck={false}
            aria-describedby="automatic-backup-time-zone-help"
          />
          <datalist id="automatic-backup-time-zones">
            {timeZoneOptions.map(timeZone => (
              <option key={timeZone} value={timeZone}>{formatTimeZoneDisplay(timeZone)}</option>
            ))}
          </datalist>
          <p id="automatic-backup-time-zone-help">
            {isValidTimeZone(timeZoneDraft.trim())
              ? `${formatTimeZoneDisplay(timeZoneDraft.trim())} · ${formatTimeZoneOffset(new Date(), timeZoneDraft.trim())}`
              : 'Choose a valid IANA time zone. This does not change Rhythms or schedules.'}
          </p>
          <p>This setting only labels backup history. It does not change Rhythms or schedules.</p>
        </MoneyGoalDialog>
      )}
      {message && <p role="status">{message}</p>}
      {restoreReview && (
        <MoneyGoalDialog
          title="Restore this backup?"
          intro={`Selected backup · ${formatBackupDateTime(restoreReview.label)}`}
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
                {restoreInProgress ? 'Restoring…' : 'Restore this backup'}
              </button>
            </div>
          )}
          onClose={cancelRestoreReview}
        >
          <dl className="automatic-account-backups__restore-details">
            <div><dt>Type</dt><dd>{backupLabelTitle(restoreReview.label)}</dd></div>
            <div>
              <dt>Included</dt>
              <dd>
                {restoreReview.summary.savedRhythms} Rhythms, {restoreReview.summary.completions} completion records,{' '}
                {restoreReview.summary.workouts} workouts
              </dd>
            </div>
            <div>
              <dt>Saved schema</dt>
              <dd>v{restoreReview.summary.sourceSchemaVersion} to v{PREVIEW_SCHEMA_VERSION}</dd>
            </div>
          </dl>
          <div className="automatic-account-backups__restore-warning">
            <p>This replaces your account data across devices. Changes after this backup will be replaced. We’ll save a recovery copy first.</p>
            {restoreReview.upgradedState && (
              <>
                <p>{backupUpgradeNotice(restoreReview.summary.sourceSchemaVersion)}</p>
                <p>This is an explicit upgrade, not a merge: the validated backup is brought to the current format before replacement. The selected saved version stays unchanged.</p>
              </>
            )}
            <p>Up to two recent recovery copies are kept. After a successful restore, the oldest may be replaced. If there isn’t enough space to safely save a new recovery copy, nothing changes.</p>
          </div>
          <details className="automatic-account-backups__technical">
            <summary>Technical details</summary>
            <p>Source revision: {restoreReview.summary.sourceRevision}.</p>
            <p>Payload SHA-256: {restoreReview.summary.sourcePayloadHash}.</p>
            {restoreReview.label.restoreSourceRevision !== null
              && restoreReview.label.restoreSourceRevision !== undefined
              && restoreReview.label.restoredRevision !== null
              && restoreReview.label.restoredRevision !== undefined && (
                <p>
                  This copy was created before restoring source revision {restoreReview.label.restoreSourceRevision};
                  {' '}the account then advanced to revision {restoreReview.label.restoredRevision}.
                </p>
              )}
          </details>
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
  if (label.kind === 'daily') return 'Daily backup';
  if (label.kind === 'pre-restore') return 'Protected recovery copy';
  const blockName = label.blockId
    ? label.blockId.replaceAll('_', ' ').replace(/\b\w/g, character => character.toUpperCase())
    : 'Time-block';
  return `${blockName} backup`;
}

function formatBackupRowLabel(
  label: AutomaticAccountBackupLabel,
  currentDate: string,
  latestProtectedLabelId: string | null = null
): string {
  if (label.kind === 'pre-restore') {
    return label.id === latestProtectedLabelId
      ? 'Before your last restore'
      : 'Protected recovery copy';
  }
  const date = new Date(`${currentDate}T00:00:00Z`);
  const previousDate = new Date(date.getTime() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const day = label.localDate === currentDate
    ? 'Today'
    : label.localDate === previousDate
      ? 'Yesterday'
      : new Date(`${label.localDate}T12:00:00Z`).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric'
      });
  const type = label.kind === 'daily'
    ? 'Daily'
    : label.blockId
        ? label.blockId.replaceAll('_', ' ').replace(/\b\w/g, character => character.toUpperCase())
        : 'Time block';
  return `${day} · ${type}`;
}

function compareBackupLabelsNewestFirst(
  left: AutomaticAccountBackupLabel,
  right: AutomaticAccountBackupLabel
): number {
  const leftTimestamp = Date.parse(left.boundaryAt);
  const rightTimestamp = Date.parse(right.boundaryAt);
  const leftHasTimestamp = Number.isFinite(leftTimestamp);
  const rightHasTimestamp = Number.isFinite(rightTimestamp);
  if (leftHasTimestamp !== rightHasTimestamp) return leftHasTimestamp ? -1 : 1;
  if (leftHasTimestamp && rightHasTimestamp && leftTimestamp !== rightTimestamp) {
    return rightTimestamp - leftTimestamp;
  }
  return left.id.localeCompare(right.id);
}

function backupUnavailableMessage(label: AutomaticAccountBackupLabel): string {
  if (label.unavailableReason === 'retention-rotation') {
    return 'This recovery copy was replaced after a successful restore and is no longer available.';
  }
  return 'This backup is unavailable and cannot be validated or restored.';
}

function backupUpgradeNotice(sourceSchemaVersion: number): string | null {
  if (sourceSchemaVersion >= PREVIEW_SCHEMA_VERSION) return null;
  const missingFields = [
    ...(sourceSchemaVersion < 67 ? ['Snooze history and frozen scores'] : []),
    ...(sourceSchemaVersion < 68 ? ['planning settings and occurrence-specific plans'] : [])
  ];
  return `This v${sourceSchemaVersion} backup does not contain ${missingFields.join(' or ')}. Those fields will receive safe empty defaults; data not present in the saved version cannot be recovered from it.`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function formatBackupDateTime(label: AutomaticAccountBackupLabel): string {
  const timestamp = Date.parse(label.boundaryAt);
  if (!Number.isFinite(timestamp)) return label.localDate;
  try {
    return new Intl.DateTimeFormat(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZoneName: 'short',
      timeZone: label.timeZone
    }).format(timestamp);
  } catch {
    return label.localDate;
  }
}

function formatBackupTimestamp(value: string, timeZone?: string | null): string {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return 'Time unavailable.';
  try {
    return new Intl.DateTimeFormat(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      ...(timeZone && isValidTimeZone(timeZone) ? { timeZone } : {})
    }).format(timestamp);
  } catch {
    return 'Time unavailable.';
  }
}

function backupCoverageMessage(
  status: NonNullable<AutomaticAccountBackupList['status']>,
  latestRetained: AutomaticAccountBackupLabel | null,
  newerSourceWaiting: boolean
): string {
  if (status.latestAccountRevision === null) {
    return 'The current account copy could not be verified, so backup coverage is unknown.';
  }
  if (status.hasUnresolvedCaptureGap) {
    return 'Some past backup gaps remain unresolved; not every change is confirmed in history.';
  }
  if (!latestRetained) {
    return 'No retained historical backup is available yet.';
  }
  if (newerSourceWaiting) {
    return 'Newer account changes are waiting for the next backup.';
  }
  if (status.latestSourceRevision === null) {
    return 'A historical backup is available, but the latest account changes could not be confirmed.';
  }
  return 'A historical backup is available; this does not confirm every past change was captured.';
}

function supportedTimeZones(currentTimeZone: string): string[] {
  let zones: string[] = [];
  try {
    zones = Intl.supportedValuesOf('timeZone');
  } catch {
    zones = [];
  }
  return [...new Set([currentTimeZone, 'UTC', ...zones].filter(Boolean))].sort();
}

function isValidTimeZone(timeZone: string): boolean {
  if (!timeZone) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

function formatTimeZoneDisplay(timeZone: string): string {
  if (!isValidTimeZone(timeZone)) return 'Unknown time zone';
  const city = timeZone.split('/').pop()?.replaceAll('_', ' ');
  let zoneName = timeZone;
  try {
    zoneName = new Intl.DateTimeFormat('en-US', {
      year: 'numeric',
      timeZone,
      timeZoneName: 'longGeneric'
    }).formatToParts(new Date()).find(part => part.type === 'timeZoneName')?.value ?? timeZone;
  } catch {
    zoneName = timeZone;
  }
  return city && city !== 'UTC' && !timeZone.startsWith('Etc/')
    ? `${zoneName} · ${city}`
    : zoneName;
}

function formatTimeZoneOffset(date: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      timeZone,
      timeZoneName: 'shortOffset'
    }).formatToParts(date).find(part => part.type === 'timeZoneName')?.value ?? '';
  } catch {
    return '';
  }
}
