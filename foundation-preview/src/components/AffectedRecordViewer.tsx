import type { DiagnosticAffectedRecord, DiagnosticIncident } from '../domain/diagnostics.ts';

function problemLabel(code: string): string {
  if (code === 'preview.strength.completion-link.missing') return 'Missing workout completion link';
  return 'Record needs review';
}

function recordTypeLabel(record: DiagnosticAffectedRecord): string {
  if (record.recordType === 'strength-workout') return 'Strength workout';
  if (record.recordType === 'dated-rhythm-completion') return 'Rhythm completion';
  return 'Record';
}

function effectiveDateLabel(record: DiagnosticAffectedRecord): string {
  const value = record.effectiveAt;
  if (!value) return 'Date/time unknown';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return `Known date: ${value}`;
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return `Recorded value: ${value}`;
  if (!record.timeZone) return `Recorded value: ${value} (time zone unknown)`;
  try {
    const formatted = new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: record.timeZone
    }).format(parsed);
    return `${formatted} (${record.timeZone})`;
  } catch {
    return `Recorded value: ${value}; time zone unavailable`;
  }
}

function problemExplanation(code: string): string {
  if (code === 'preview.strength.completion-link.missing') {
    return 'This workout references a completion that is missing from the source. The workout date shown is known; the missing completion’s date and details are unknown.';
  }
  return 'Viewing this report does not write or normalize the source.';
}

export function AffectedRecordViewer({ incident }: { incident: DiagnosticIncident }) {
  if (incident.affectedRecords.length === 0) return null;
  const groups = new Map<string, DiagnosticAffectedRecord[]>();
  for (const record of incident.affectedRecords) {
    const group = groups.get(record.explanationCode) ?? [];
    group.push(record);
    groups.set(record.explanationCode, group);
  }
  const listedCount = incident.affectedRecords.length;

  return (
    <details className="preview-affected-records">
      <summary>
        View affected records ({incident.affectedRecordUniqueCount} unique; {incident.affectedRecordErrorCount} issues)
      </summary>
      {incident.affectedRecordsTruncated && (
        <p role="status">
          Showing {listedCount} records. The result is incomplete; {incident.affectedRecordErrorCount} issues affect
          {' '}{incident.affectedRecordUniqueCount} unique records.
        </p>
      )}
      {!incident.affectedRecordsTruncated && (
        <p>
          {incident.affectedRecordErrorCount} issues affect {incident.affectedRecordUniqueCount} unique records.
        </p>
      )}
      {[...groups.entries()].map(([code, records]) => (
        <section className="preview-affected-records__group" key={code}>
          <h4>{problemLabel(code)}</h4>
          <ol>
            {records.map(record => (
              <li key={record.alias}>
                <details>
                  <summary>
                    {record.title || `Untitled ${recordTypeLabel(record)}`} — {effectiveDateLabel(record)}
                  </summary>
                  <p>{problemExplanation(code)}</p>
                  <dl>
                    <dt>Record</dt><dd>{recordTypeLabel(record)} ({record.alias})</dd>
                    <dt>Field paths</dt><dd>{record.fieldPaths.join(', ') || 'Unknown'}</dd>
                    {record.relatedRecordAliases && record.relatedRecordAliases.length > 0 && (
                      <><dt>Related records</dt><dd>{record.relatedRecordAliases.join(', ')}</dd></>
                    )}
                  </dl>
                </details>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </details>
  );
}
