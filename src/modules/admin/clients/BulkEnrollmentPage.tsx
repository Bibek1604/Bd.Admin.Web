import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import agentsService from '../agents/agentsService';
import { importFileProblem, MAX_IMPORT_FILE_MB, useBulkEnrollment } from './useBulkEnrollment';
import {
  bulkEnrollmentService, flattenIssues, outcomeLabel, rowOutcomeLabel,
  type ImportHistoryEntry, type ImportStatus, type ProblemLine, type RowResult,
} from './bulkEnrollmentService';
import { Page, PageHeader } from '../../../components/ui/Page';
import { Button } from '../../../components/ui/Button';
import Badge from '../../../components/ui/Badge';
import { DataTable, type Column } from '../../../components/ui/DataTable';
import { ModalField, ModalSelect } from '../../../components/ui/AppModal';
import { UploadCloud, Download, RotateCcw, Users } from 'lucide-react';

type Tone = 'success' | 'error' | 'warning' | 'default' | 'info';

const OUTCOME_TONE: Record<string, Tone> = { needs_info: 'warning', warning: 'info', rejected: 'error' };
const ROW_TONE: Record<string, Tone> = { imported_draft: 'success', imported_draft_needs_info: 'warning', rejected: 'error' };

/** COMPLETED is what imports before Nov 2026 were called; it meant SUCCESS. */
const statusLabel = (status?: ImportStatus) => (status === 'COMPLETED' ? 'SUCCESS' : status || '-');
const STATUS_TONE: Record<string, Tone> = { SUCCESS: 'success', PARTIAL: 'warning', FAILED: 'error', RUNNING: 'default' };

/** Totals from older servers lack the split; derive it so the cards still add up. */
const splitTotals = (t: { total: number; created: number; failed: number; imported?: number; needs_info?: number; rejected?: number; skipped?: number }) => ({
  total: t.total,
  imported: t.imported ?? t.created,
  needsInfo: t.needs_info ?? 0,
  rejected: t.rejected ?? t.failed,
  skipped: t.skipped ?? 0,
});

const StatCard: React.FC<{ label: string; value: number; hint?: string; tone?: Tone }> = ({ label, value, hint, tone = 'default' }) => {
  const toneClass: Record<string, string> = {
    default: 'text-slate-900', success: 'text-brand-700', error: 'text-rose-700', warning: 'text-amber-700', info: 'text-sky-700',
  };
  return (
    <div className="panel p-4">
      <div className="text-xs text-slate-500">{label}</div>
      <div className={`mt-1 text-2xl font-semibold ${toneClass[tone]}`}>{value}</div>
      {hint && <div className="mt-1 text-[11px] text-slate-500">{hint}</div>}
    </div>
  );
};

const BulkEnrollmentPage: React.FC = () => {
  const [agents, setAgents] = useState<any[]>([]);
  const [agentsLoading, setAgentsLoading] = useState(true);
  const [history, setHistory] = useState<ImportHistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);

  const [searchParams] = useSearchParams();

  const {
    step, agentId, setAgentId, setFile,
    previewResult, importResult, loading, error, progress,
    validate, confirmImport, downloadTemplate, downloadErrorReport, reset,
  } = useBulkEnrollment();

  // Arriving from the Agents page ("Bulk upload clients" on a row) preselects that agent.
  useEffect(() => {
    const preselected = searchParams.get('agentId');
    if (preselected) setAgentId(preselected);
  }, [searchParams, setAgentId]);

  const loadHistory = useCallback(() => {
    setHistoryLoading(true);
    bulkEnrollmentService.getHistory({ limit: 5 })
      .then((page) => setHistory(page.results))
      .catch(() => {})
      .finally(() => setHistoryLoading(false));
  }, []);

  useEffect(() => {
    agentsService.getAgents().then(setAgents).catch(() => {}).finally(() => setAgentsLoading(false));
    loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    // Refresh the audit trail right after a commit, and after a timed-out one,
    // because that is when the admin needs to see whether an import record exists.
    if (step === 'completed' || step === 'unknown') loadHistory();
  }, [step, loadHistory]);

  const locked = step === 'validating' || step === 'importing' || step === 'completed' || step === 'unknown';
  const activeResult = step === 'completed' ? importResult : previewResult;
  const totals = activeResult ? splitTotals(activeResult.totals) : null;
  const problems = useMemo(() => (activeResult ? flattenIssues(activeResult.issues) : []), [activeResult]);
  const willSave = totals ? totals.imported + totals.needsInfo : 0;

  const previewColumns: Column<RowResult>[] = [
    { header: 'Row', cell: (r) => r.rowNumber },
    { header: 'Client', cell: (r) => r.identifier },
    { header: 'Result', cell: (r) => <Badge variant={ROW_TONE[r.outcome || ''] || 'default'}>{rowOutcomeLabel(r)}</Badge> },
  ];

  const problemColumns: Column<ProblemLine>[] = [
    { header: 'Excel row', cell: (p) => p.rowNumber },
    { header: 'Client', cell: (p) => p.identifier },
    { header: 'Column', cell: (p) => p.column },
    { header: 'Value given', cell: (p) => <span className="break-all">{p.value || <span className="text-slate-400">(blank)</span>}</span> },
    { header: 'Outcome', cell: (p) => <Badge variant={OUTCOME_TONE[p.outcome] || 'default'}>{outcomeLabel(p.outcome)}</Badge> },
    { header: 'Reason', cell: (p) => p.reason },
  ];

  const historyColumns: Column<ImportHistoryEntry>[] = [
    { header: 'Date', cell: (r) => new Date(r.created_at).toLocaleString() },
    { header: 'Agent', cell: (r) => r.agent_name },
    { header: 'File', cell: (r) => r.file_name },
    { header: 'Total', cell: (r) => r.totals?.total ?? 0 },
    { header: 'Imported', cell: (r) => (r.totals ? splitTotals(r.totals).imported : 0) },
    { header: 'Needs info', cell: (r) => (r.totals ? splitTotals(r.totals).needsInfo : 0) },
    { header: 'Rejected', cell: (r) => (r.totals ? splitTotals(r.totals).rejected : 0) },
    {
      header: 'Status',
      // Carry the whole-import warnings on the badge, so a PARTIAL row says why.
      cell: (r) => (
        <span title={(r.warnings || []).join(' ') || undefined}>
          <Badge variant={STATUS_TONE[statusLabel(r.status)] || 'default'}>{statusLabel(r.status)}</Badge>
        </span>
      ),
    },
    {
      header: 'Report',
      cell: (r) => (
        <button type="button" className="text-xs font-medium text-brand-700 hover:underline" onClick={() => downloadErrorReport({ id: r.id, file_name: r.file_name })}>
          CSV
        </button>
      ),
    },
  ];

  return (
    <Page>
      <PageHeader
        title="Bulk Client Enrollment"
        description="Upload an XLSX or CSV file to enroll many clients at once, all assigned to one agent as Draft profiles."
      />

      <div className="panel space-y-4 p-5">
        <ModalField label="Select Agent" required>
          <ModalSelect value={agentId} onChange={(e) => setAgentId(e.target.value)} disabled={locked} aria-label="Select agent">
            <option value="">{agentsLoading ? 'Loading agents…' : 'Choose an agent'}</option>
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.first_name} {a.last_name} (@{a.username})
              </option>
            ))}
          </ModalSelect>
        </ModalField>

        <ModalField label={`Upload File (.xlsx or .csv, max ${MAX_IMPORT_FILE_MB} MB)`} required>
          <input
            type="file"
            accept=".xlsx,.csv"
            disabled={locked}
            onChange={(e) => {
              const picked = e.target.files ? e.target.files[0] : null;
              setFile(picked);
              // A refused file must not stay displayed as if it were selected.
              if (picked && importFileProblem(picked)) e.target.value = '';
            }}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 pointer-coarse:min-h-11 text-sm text-slate-600 file:mr-4 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-1 file:text-[11px] file:font-bold file:text-slate-700 transition-all hover:file:bg-slate-200"
          />
        </ModalField>

        <div className="max-w-full space-y-1 break-words text-xs text-slate-500">
          <p>
            Every row becomes a <strong>Draft</strong> in the selected agent&rsquo;s Draft Profiles; the agent checks
            and verifies each one. A row missing a <strong>*</strong> field is still imported, with that field left
            empty and marked <strong>Needs info</strong> (the agent cannot verify it until it is filled). A wrong value
            is never saved: the field is left empty and flagged.
          </p>
          <p>
            A row is <strong>rejected</strong> only if it has no name and no phone, or its <strong>policy number already
            exists or repeats</strong> an earlier row in the file. Re-uploading the same file therefore does not create
            those clients again; rows without a policy number would be created again. Email and phone may repeat
            (families share them).
          </p>
        </div>

        {step === 'unknown' ? (
          <div className="rounded-[var(--radius-control)] border border-amber-200 bg-amber-50 px-3 py-2.5 text-[13px] text-amber-800">
            <strong>The import may still be running.</strong> The server did not answer in time, but it does not stop
            working when the browser stops waiting, so some or all of these clients may already have been created.
            <br />
            <strong>Do not upload this file again yet.</strong> Check Recent Imports below and the agent&rsquo;s Draft
            Profiles first.
          </div>
        ) : error ? (
          <div className="rounded-[var(--radius-control)] border border-rose-200 bg-rose-50 px-3 py-2.5 text-[13px] text-rose-700">
            {error}
          </div>
        ) : null}

        <div className="flex flex-wrap gap-2">
          <Button onClick={validate} isLoading={step === 'validating'} disabled={locked && step !== 'validating'}>
            <UploadCloud size={16} /> Validate File
          </Button>
          <Button variant="outline" onClick={downloadTemplate}>
            <Download size={16} /> Download Template
          </Button>
          {(step === 'completed' || step === 'unknown') && (
            <Button variant="outline" onClick={reset}>
              <RotateCcw size={16} /> Start New Import
            </Button>
          )}
        </div>
      </div>

      {activeResult && totals && (
        <div className="space-y-4">
          {/* Total = Imported + Needs info + Rejected, always. Empty rows are Skipped, outside the total. */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <StatCard label="Total rows" value={totals.total} hint="Imported + Needs info + Rejected" />
            <StatCard label={step === 'completed' ? 'Imported (draft)' : 'Will import (draft)'} value={totals.imported} tone="success" />
            <StatCard label="Needs info (draft)" value={totals.needsInfo} tone="warning" hint="Imported; agent must fill in" />
            <StatCard label="Rejected" value={totals.rejected} tone="error" hint="Not imported" />
            <StatCard label="Skipped" value={totals.skipped} hint="Empty rows" />
          </div>

          {step === 'completed' && activeResult.status && (
            <div className="flex items-center gap-2 text-sm text-slate-700">
              Import status: <Badge variant={STATUS_TONE[statusLabel(activeResult.status)] || 'default'}>{statusLabel(activeResult.status)}</Badge>
            </div>
          )}

          {activeResult.warnings && activeResult.warnings.length > 0 && (
            <div className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              {activeResult.warnings.map((warning) => (
                <p key={warning}>{warning}</p>
              ))}
            </div>
          )}

          {(activeResult.unmapped_columns.length > 0 || activeResult.agent_column_ignored) && (
            <div className="space-y-1 text-xs text-slate-500">
              {activeResult.agent_column_ignored && (
                <p>An &ldquo;Agent&rdquo; column was found in the file and ignored. Every row is assigned to <strong>{activeResult.agent.name}</strong>, the agent selected above.</p>
              )}
              {activeResult.unmapped_columns.length > 0 && (
                <p>Columns not in the template, ignored: {activeResult.unmapped_columns.join(', ')}</p>
              )}
            </div>
          )}

          {step === 'previewed' && previewResult?.preview_rows && previewResult.preview_rows.length > 0 && (
            <div>
              <h3 className="mb-2 text-sm font-medium text-slate-900">Preview (first {previewResult.preview_rows.length} rows)</h3>
              <DataTable columns={previewColumns} rows={previewResult.preview_rows} rowKey={(r) => String(r.rowNumber)} />
            </div>
          )}

          {problems.length > 0 && (
            <div>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-medium text-slate-900">
                  Problems found ({problems.length}{activeResult.issues_truncated ? ', first 500 rows shown; the CSV has all' : ''})
                </h3>
                <Button variant="outline" onClick={() => downloadErrorReport()}>
                  <Download size={16} /> Download error report
                </Button>
              </div>
              <DataTable columns={problemColumns} rows={problems} rowKey={(p) => `${p.rowNumber}-${p.column}-${p.reason}`} />
            </div>
          )}

          {step === 'previewed' && (
            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={confirmImport} isLoading={loading} disabled={willSave === 0}>
                Import Clients
              </Button>
              <span className="text-xs text-slate-500">
                This will create {willSave} draft client(s) under {activeResult.agent.name}
                {totals.needsInfo > 0 ? `, ${totals.needsInfo} of them marked Needs info` : ''}.
                {totals.rejected > 0 ? ` ${totals.rejected} row(s) will be rejected.` : ''}
              </span>
            </div>
          )}

          {step === 'importing' && (
            <div className="panel space-y-2 p-4 text-sm text-slate-700" role="status" aria-live="polite">
              <strong>Importing…</strong>{' '}
              {progress?.total
                ? `${progress.processed} of ${progress.total} client(s) saved.`
                : 'Waiting for the server to start the import.'}
              {progress?.total ? (
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-brand-600 transition-all"
                    style={{ width: `${Math.min(100, Math.round((progress.processed / progress.total) * 100))}%` }}
                  />
                </div>
              ) : null}
              <p className="text-xs text-slate-500">
                The import runs on the server. You can keep this page open to watch it; closing it does not stop the import.
              </p>
            </div>
          )}

          {step === 'completed' && (
            <div className="panel p-4 text-sm text-slate-700">
              <strong>Bulk Enrollment Finished</strong> · Agent: {activeResult.agent.name} · File: {activeResult.file.name}
            </div>
          )}
        </div>
      )}

      <div>
        <h2 className="mb-2 flex items-center gap-2 text-sm font-medium text-slate-900">
          <Users size={15} /> Recent Imports
        </h2>
        {historyLoading ? (
          <div className="panel p-6 text-sm text-slate-500">Loading…</div>
        ) : history.length === 0 ? (
          <div className="panel p-6 text-sm text-slate-500">No bulk enrollments yet.</div>
        ) : (
          <DataTable columns={historyColumns} rows={history} rowKey={(r) => r.id} />
        )}
      </div>
    </Page>
  );
};

export default BulkEnrollmentPage;
