import { useId, useMemo, useRef, useState } from 'react';
import type { DiagnosticIncident } from '../domain/diagnostics.ts';
import { buildDiagnosticReport } from '../domain/diagnostics.ts';
import { AffectedRecordViewer } from './AffectedRecordViewer.tsx';

type CopyStatus = 'idle' | 'copied' | 'fallback';

export function DiagnosticReportDisclosure({ incident }: { incident: DiagnosticIncident }) {
  const reportId = useId();
  const [includePersonalLabels, setIncludePersonalLabels] = useState(false);
  const [copyStatus, setCopyStatus] = useState<CopyStatus>('idle');
  const previewRef = useRef<HTMLTextAreaElement>(null);
  const report = useMemo(
    () => buildDiagnosticReport(incident, { includePersonalLabels }),
    [incident, includePersonalLabels]
  );

  async function copyReport(): Promise<void> {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable.');
      await navigator.clipboard.writeText(report.text);
      setCopyStatus('copied');
    } catch {
      setCopyStatus('fallback');
      previewRef.current?.focus();
      previewRef.current?.select();
    }
  }

  return (
    <div className="preview-diagnostic">
      <AffectedRecordViewer incident={incident} />
      <details className="preview-diagnostic-report">
        <summary>Copy diagnostic report</summary>
        <label className="preview-diagnostic-report__personal">
          <input
            type="checkbox"
            checked={includePersonalLabels}
            onChange={event => {
              setIncludePersonalLabels(event.currentTarget.checked);
              setCopyStatus('idle');
            }}
          />
          Include affected-record titles and dates
        </label>
        <p className="preview-diagnostic-report__privacy">
          Titles and dates may be personal. The exact report preview below updates before you copy it.
          Account identifiers, names, notes, descriptions, credentials, and full account data are never included.
        </p>
        {report.truncated && (
          <p className="preview-diagnostic-report__truncated" role="status">
            The report is size-limited; affected-record details may be incomplete.
          </p>
        )}
        <label className="preview-diagnostic-report__preview-label" htmlFor={reportId}>
          Diagnostic report preview
        </label>
        <textarea
          ref={previewRef}
          id={reportId}
          className="preview-diagnostic-report__preview"
          aria-label="Diagnostic report preview"
          rows={10}
          readOnly
          value={report.text}
          onFocus={event => event.currentTarget.select()}
        />
        <button type="button" className="btn mini ghost" onClick={() => void copyReport()}>
          Copy diagnostic report
        </button>
        {copyStatus === 'copied' && <p role="status">Diagnostic report copied.</p>}
        {copyStatus === 'fallback' && (
          <p role="alert">
            Clipboard access failed. The report is selected above; copy it manually from the preview.
          </p>
        )}
      </details>
    </div>
  );
}
