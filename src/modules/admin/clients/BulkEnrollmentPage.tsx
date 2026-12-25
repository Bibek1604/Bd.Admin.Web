import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import agentsService from '../agents/agentsService';
import { MAX_IMPORT_FILE_MB, useBulkEnrollment } from './useBulkEnrollment';
import {
  bulkEnrollmentService, flattenIssues, outcomeLabel, rowOutcomeLabel,
  type ImportHistoryEntry, type ImportStatus, type ProblemLine, type RowResult,
} from './bulkEnrollmentService';
import { EmptyState, LoadingState, Page, PageHeader, Panel, StatCard } from '../../../components/ui/Page';
import { Button } from '../../../components/ui/Button';
import Badge from '../../../components/ui/Badge';
import { DataTable, type Column } from '../../../components/ui/DataTable';
import { ModalField, ModalInput, ModalSelect } from '../../../components/ui/AppModal';
import { AlertCircle, AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Info, RotateCcw, UploadCloud, UserCheck, X } from 'lucide-react';
import { cn } from '../../../utils/cn';
import { formatDateTime, formatNumber } from '../../../utils/format';

type Tone = 'success' | 'error' | 'warning' | 'default' | 'info';

const OUTCOME_TONE: Record<string, Tone> = { needs_info: 'warning', warning: 'info', rejected: 'error' };
const ROW_TONE: Record<string, Tone> = { imported_draft: 'success', imported_draft_needs_info: 'warning', rejected: 'error' };

/** COMPLETED is what imports before Nov 2026 were called; it meant SUCCESS. */
const statusKey = (status?: ImportStatus) => (status === 'COMPLETED' ? 'SUCCESS' : status || '-');
const STATUS_TEXT: Record<string, string> = { SUCCESS: 'Imported', PARTIAL: 'Partly imported', FAILED: 'Failed', RUNNING: 'Running' };
const statusLabel = (status?: ImportStatus) => STATUS_TEXT[statusKey(status)] || statusKey(status);
const STATUS_TONE: Record<string, Tone> = { SUCCESS: 'success', PARTIAL: 'warning', FAILED: 'error', RUNNING: 'default' };

/** Totals from older servers lack the split; derive it so the cards still add up. */
const splitTotals = (t: { total: number; created: number; failed: number; imported?: number; needs_info?: number; rejected?: number; skipped?: number }) => ({
  total: t.total,
  imported: t.imported ?? t.created,
  needsInfo: t.needs_info ?? 0,
  rejected: t.rejected ?? t.failed,
  skipped: t.skipped ?? 0,
});

const agentName = (a: any) => `${a.first_name ?? ''} ${a.last_name ?? ''}`.trim() || a.username;
const fileSize = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);
const rows = (n: number) => `${formatNumber(n)} ${n === 1 ? 'row' : 'rows'}`;
const clients = (n: number) => `${formatNumber(n)} ${n === 1 ? 'client' : 'clients'}`;

/** One numbered step. The number turns into a tick once the step is done. */
const Step: React.FC<{ n: number; title: string; done: boolean; children: React.ReactNode }> = ({ n, title, done, children }) => (
  <section className="flex gap-4">
    <span aria-hidden="true" className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold', done ? 'bg-brand-700 text-white' : 'bg-surface-200 text-slate-700')}>
      {done ? <CheckCircle2 size={16} /> : n}
    </span>
    <div className="min-w-0 flex-1 space-y-3">
      <h2 className="text-base leading-7 font-semibold text-slate-900">{title}</h2>
      {children}
    </div>
  </section>
);

/** Choose a file with a click, or drop one on it. */
const FileDrop: React.FC<{ file: File | null; disabled: boolean; onPick: (file: File | null) => void }> = ({ file, disabled, onPick }) => {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  // Cleared every time, so choosing the same file again (after fixing it) still counts as a change.
  const pick = (next: File | null) => { onPick(next); if (input.current) input.current.value = ''; };
  return (
    <div
      onDragOver={(e) => { e.preventDefault(); if (!disabled) setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); if (!disabled && e.dataTransfer.files[0]) pick(e.dataTransfer.files[0]); }}
      className={cn(
        'flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed px-5 py-7 text-center transition-colors focus-within:border-brand-700',
        over ? 'border-brand-700 bg-brand-50' : 'border-surface-300 bg-surface-50',
        disabled && 'opacity-60',
      )}
    >
      <input
        ref={input}
        id="bulk-file"
        type="file"
        accept=".xlsx,.csv"
        disabled={disabled}
        aria-label="Upload file"
        onChange={(e) => { if (e.target.files?.[0]) pick(e.target.files[0]); }}
        className="sr-only"
      />
      {file ? (
        <>
          <p className="flex max-w-full items-center gap-2 text-sm font-medium text-slate-900">
            <FileSpreadsheet size={18} aria-hidden="true" className="shrink-0 text-brand-700" />
            <span className="wrap-anywhere">{file.name}</span>
            <span className="shrink-0 font-normal text-slate-600">{fileSize(file.size)}</span>
          </p>
          {!disabled && (
            <div className="flex gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => input.current?.click()}>Choose another file</Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => pick(null)}><X size={15} aria-hidden="true" /> Remove</Button>
            </div>
          )}
        </>
      ) : (
        <>
          <UploadCloud size={26} aria-hidden="true" className="text-slate-500" />
          <p className="text-sm text-slate-700">Drag your file here, or</p>
          <Button type="button" variant="outline" disabled={disabled} onClick={() => input.current?.click()}>Choose file</Button>
          <p className="text-xs text-slate-600">Excel (.xlsx) or CSV, up to {MAX_IMPORT_FILE_MB} MB</p>
        </>
      )}
    </div>
  );
};

const BulkEnrollmentPage: React.FC = () => {
  const [agents, setAgents] = useState<any[]>([]);
  const [agentsLoading, setAgentsLoading] = useState(true);
  const [agentsFailed, setAgentsFailed] = useState(false);
  const [agentSearch, setAgentSearch] = useState('');
  const [historyFailed, setHistoryFailed] = useState(false);
  const [history, setHistory] = useState<ImportHistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);

  const [searchParams] = useSearchParams();

  const {
    step, agentId, setAgentId, file, setFile,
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
      .then((page) => { setHistory(page.results); setHistoryFailed(false); })
      .catch(() => setHistoryFailed(true))
      .finally(() => setHistoryLoading(false));
  }, []);

  // A failed load used to leave an empty list with no explanation.
  const loadAgents = useCallback(() => {
    setAgentsLoading(true);
    agentsService.getAgents()
      .then((list) => { setAgents(list); setAgentsFailed(false); })
      .catch(() => setAgentsFailed(true))
      .finally(() => setAgentsLoading(false));
  }, []);

  useEffect(() => { loadAgents(); loadHistory(); }, [loadAgents, loadHistory]);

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

  const agent = agents.find((a) => String(a.id) === agentId);
  const agentOptions = useMemo(() => {
    const q = agentSearch.trim().toLowerCase();
    // The chosen agent always stays in the list, whatever is typed.
    return q ? agents.filter((a) => String(a.id) === agentId || `${agentName(a)} ${a.username} ${a.email} ${a.company_name ?? ''}`.toLowerCase().includes(q)) : agents;
  }, [agents, agentSearch, agentId]);

  const previewColumns: Column<RowResult>[] = [
    { header: 'Excel row', cell: (r) => r.rowNumber },
    { header: 'Client', cell: (r) => r.identifier },
    { header: 'Result', cell: (r) => <Badge variant={ROW_TONE[r.outcome || ''] || 'default'}>{rowOutcomeLabel(r)}</Badge> },
  ];

  const problemColumns: Column<ProblemLine>[] = [
    { header: 'Excel row', cell: (p) => p.rowNumber },
    { header: 'Client', cell: (p) => p.identifier },
    { header: 'Column', cell: (p) => p.column },
    { header: 'Value given', cell: (p) => <span className="wrap-anywhere">{p.value || <span className="text-slate-600">Empty</span>}</span> },
    { header: 'Outcome', cell: (p) => <Badge variant={OUTCOME_TONE[p.outcome] || 'default'}>{outcomeLabel(p.outcome)}</Badge> },
    { header: 'Reason', cell: (p) => p.reason, className: 'min-w-[14rem]' },
  ];

  const historyColumns: Column<ImportHistoryEntry>[] = [
    { header: 'Date', cell: (r) => <span className="whitespace-nowrap">{formatDateTime(r.created_at)}</span> },
    { header: 'Agent', cell: (r) => r.agent_name },
    { header: 'File', cell: (r) => <span className="block max-w-[12rem] min-w-28 truncate" title={r.file_name}>{r.file_name}</span> },
    { header: 'Rows', cell: (r) => <span className="tabular-nums">{formatNumber(r.totals?.total ?? 0)}</span> },
    { header: 'Imported', cell: (r) => <span className="tabular-nums">{formatNumber((r.totals ? splitTotals(r.totals).imported : 0))}</span> },
    { header: 'Needs info', cell: (r) => <span className="tabular-nums">{formatNumber((r.totals ? splitTotals(r.totals).needsInfo : 0))}</span> },
    { header: 'Rejected', cell: (r) => <span className="tabular-nums">{formatNumber((r.totals ? splitTotals(r.totals).rejected : 0))}</span> },
    {
      header: 'Status',
      // Carry the whole-import warnings on the badge, so a PARTIAL row says why.
      cell: (r) => (
        <span title={(r.warnings || []).join(' ') || undefined}>
          <Badge variant={STATUS_TONE[statusKey(r.status)] || 'default'}>{statusLabel(r.status)}</Badge>
        </span>
      ),
    },
    {
      header: 'Report',
      cell: (r) => (
        <Button size="sm" variant="ghost" aria-label={`Download the report for ${r.file_name}`} onClick={() => downloadErrorReport({ id: r.id, file_name: r.file_name })}>
          <Download size={15} aria-hidden="true" /> Download
        </Button>
      ),
    },
  ];

  const finished = step === 'completed' || step === 'unknown';

  // The results appear under the form, often below the screen, so bring them up.
  const results = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (step === 'previewed' || step === 'importing' || step === 'completed') {
      results.current?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
  }, [step]);

  return (
    <Page>
      <PageHeader
        title="Bulk Client Enrollment"
        description="Add many clients at once from an Excel or CSV file. They all go to one agent as draft profiles."
        actions={<Button variant="outline" onClick={downloadTemplate}><Download size={16} aria-hidden="true" /> Download template</Button>}
      />

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="panel space-y-7 p-5 sm:p-6">
          <Step n={1} title="Choose the agent" done={!!agentId}>
            <div className="grid gap-4 sm:grid-cols-2">
              <ModalField label="Find by name, email or company">
                <ModalInput type="search" value={agentSearch} disabled={locked} onChange={(e) => setAgentSearch(e.target.value)} placeholder="Type to shorten the list" />
              </ModalField>
              <ModalField label="Select agent" required>
                <ModalSelect value={agentId} onChange={(e) => setAgentId(e.target.value)} disabled={locked} aria-label="Select agent">
                  <option value="">{agentsLoading ? 'Loading agents…' : agentSearch && agentOptions.length === 0 ? 'No agent matches' : `Choose an agent (${formatNumber(agentOptions.length)})`}</option>
                  {agentOptions.map((a) => (
                    <option key={a.id} value={a.id}>
                      {agentName(a)} ({a.username})
                    </option>
                  ))}
                </ModalSelect>
              </ModalField>
            </div>
            {agentsFailed && (
              <p role="alert" className="flex flex-wrap items-center gap-2 text-sm text-rose-800">
                The agent list could not be loaded.
                <button type="button" onClick={loadAgents} className="font-medium underline underline-offset-2">Try again</button>
              </p>
            )}
            {agent && (
              <div className="flex items-start gap-3 rounded-xl border border-brand-100 bg-brand-50 px-4 py-3 text-sm">
                <UserCheck size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-brand-700" />
                <div className="min-w-0">
                  <p className="text-slate-700">All clients in the file will go to</p>
                  <p className="font-semibold text-slate-900">{agentName(agent)}</p>
                  <p className="wrap-anywhere text-slate-700">{[agent.email, agent.company_name, `${clients(agent.num_clients ?? 0)} now`].filter(Boolean).join(', ')}</p>
                  {agent.is_active === false && <p className="mt-1 font-medium text-amber-900">This agent is inactive and cannot sign in.</p>}
                </div>
              </div>
            )}
          </Step>

          <Step n={2} title="Choose the file" done={!!file}>
            <FileDrop file={file} disabled={locked} onPick={setFile} />
          </Step>

          <Step n={3} title="Check the file" done={!!activeResult}>
            {!finished && step !== 'importing' && <p className="text-sm text-slate-700">Nothing is saved at this step. You will see which rows can be imported and what is wrong with the others.</p>}
            {step === 'unknown' ? (
              <div role="alert" className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                <AlertTriangle size={18} aria-hidden="true" className="mt-0.5 shrink-0" />
                <div>
                  <p className="font-semibold">The import may still be running.</p>
                  <p className="mt-1">
                    The server did not answer in time, but it keeps working after the browser stops waiting, so some or all of
                    these clients may already have been created. <strong>Do not upload this file again yet.</strong> Check Recent
                    imports below and the agent&rsquo;s Draft Profiles first.
                  </p>
                </div>
              </div>
            ) : error ? (
              <p role="alert" className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
                {/* The server's code at the front (FILE_TOO_LARGE:) means nothing to the reader. */}
                <AlertCircle size={18} aria-hidden="true" className="mt-0.5 shrink-0" /> {error.replace(/^[A-Z_]{4,}: ?(.)/, (_, first: string) => first.toUpperCase())}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              {!finished && (
                <Button onClick={validate} variant={step === 'previewed' ? 'outline' : 'primary'} isLoading={step === 'validating'} disabled={locked}>
                  {step === 'validating' ? 'Checking…' : step === 'previewed' ? 'Check again' : 'Check file'}
                </Button>
              )}
              {finished && (
                <Button variant="outline" onClick={reset}>
                  <RotateCcw size={16} aria-hidden="true" /> Start a new import
                </Button>
              )}
            </div>
          </Step>
        </div>

        <Panel title="How rows are handled" icon={<Info size={18} />}>
          <dl className="space-y-4 text-sm leading-6 text-slate-700">
            <div>
              <dt><Badge variant="success">Imported</Badge></dt>
              <dd className="mt-1.5">The row becomes a draft profile. The agent checks and verifies it.</dd>
            </div>
            <div>
              <dt><Badge variant="warning">Needs info</Badge></dt>
              <dd className="mt-1.5">A required (*) field is empty, or a value is wrong. The row is still imported, with that field left empty. The agent must fill it in before verifying.</dd>
            </div>
            <div>
              <dt><Badge variant="error">Rejected</Badge></dt>
              <dd className="mt-1.5">Not imported, because the row has no name and no phone, or its policy number is already used.</dd>
            </div>
          </dl>
          <p className="mt-4 border-t border-surface-200 pt-4 text-sm leading-6 text-slate-700">
            <strong className="font-semibold text-slate-900">Uploading a file twice:</strong> rows with a policy number are rejected the second time. Rows without one are created again. Families may share a phone or email.
          </p>
        </Panel>
      </div>

      <div ref={results} className="space-y-6 empty:hidden">
      {step === 'importing' && (
        <div className="panel space-y-3 p-5 text-sm text-slate-700" role="status" aria-live="polite">
          <p className="font-semibold text-slate-900">
            {progress?.total ? `Importing: ${formatNumber(progress.processed)} of ${clients(progress.total)} saved` : 'Waiting for the server to start the import…'}
          </p>
          <div role="progressbar" aria-label="Import progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress?.total ? Math.min(100, Math.round((progress.processed / progress.total) * 100)) : undefined} className="h-2 w-full overflow-hidden rounded-full bg-surface-200">
            <div className="h-full rounded-full bg-brand-700 transition-all" style={{ width: `${progress?.total ? Math.min(100, Math.round((progress.processed / progress.total) * 100)) : 0}%` }} />
          </div>
          <p>The import runs on the server. Closing this page does not stop it.</p>
        </div>
      )}

      {activeResult && totals && (
        <div className="space-y-6">
          {step === 'completed' && (
            <div className={cn('flex items-start gap-3 rounded-xl border px-4 py-3 text-sm', willSave > 0 ? 'border-brand-100 bg-brand-50 text-brand-900' : 'border-rose-200 bg-rose-50 text-rose-800')} role="status">
              {willSave > 0 ? <CheckCircle2 size={18} aria-hidden="true" className="mt-0.5 shrink-0" /> : <AlertCircle size={18} aria-hidden="true" className="mt-0.5 shrink-0" />}
              <div>
                <p className="font-semibold">{willSave > 0 ? `${clients(willSave)} saved to ${activeResult.agent.name}'s Draft Profiles` : 'No clients were imported'}</p>
                <p className="mt-0.5 wrap-anywhere">File: {activeResult.file.name}{activeResult.status ? `. Result: ${statusLabel(activeResult.status).toLowerCase()}.` : ''}</p>
              </div>
            </div>
          )}

          {/* Total = Imported + Needs info + Rejected, always. Empty rows are Skipped, outside the total. */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <StatCard label="Rows in the file" value={formatNumber(totals.total)} />
            <StatCard label={step === 'completed' ? 'Imported' : 'Ready to import'} value={formatNumber(totals.imported)} hint="Complete drafts" icon={<CheckCircle2 size={18} />} tone="brand" />
            <StatCard label="Needs info" value={formatNumber(totals.needsInfo)} hint={step === 'completed' ? 'Imported, agent must fill in' : 'Imported too, agent must fill in'} icon={<AlertTriangle size={18} />} tone="warning" />
            <StatCard label="Rejected" value={formatNumber(totals.rejected)} hint="Not imported" icon={<AlertCircle size={18} />} tone="danger" />
            <StatCard label="Empty rows" value={formatNumber(totals.skipped)} hint="Ignored, not counted above" />
          </div>

          {activeResult.warnings && activeResult.warnings.length > 0 && (
            <div className="space-y-1 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              {activeResult.warnings.map((warning) => (
                <p key={warning}>{warning}</p>
              ))}
            </div>
          )}

          {(activeResult.unmapped_columns.length > 0 || activeResult.agent_column_ignored) && (
            <div className="space-y-1 text-sm text-slate-700">
              {activeResult.agent_column_ignored && (
                <p>The file has an &ldquo;Agent&rdquo; column, which is ignored. Every row goes to <strong>{activeResult.agent.name}</strong>.</p>
              )}
              {activeResult.unmapped_columns.length > 0 && (
                <p>Columns that are not in the template, ignored: {activeResult.unmapped_columns.join(', ')}</p>
              )}
            </div>
          )}

          {step === 'previewed' && (
            <div className="panel flex flex-wrap items-center justify-between gap-4 p-5">
              <p className="text-sm text-slate-700">
                {willSave === 0
                  ? 'No row can be imported. Fix the problems listed below, then choose the file again.'
                  : <>This will create <strong className="font-semibold text-slate-900">{clients(willSave)}</strong> as drafts for <strong className="font-semibold text-slate-900">{activeResult.agent.name}</strong>.{totals.rejected > 0 ? ` ${rows(totals.rejected)} will be left out.` : ''}</>}
              </p>
              <Button onClick={confirmImport} isLoading={loading} disabled={willSave === 0}>
                {willSave > 0 ? `Import ${clients(willSave)}` : 'Import clients'}
              </Button>
            </div>
          )}

          {problems.length > 0 && (
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">Problems found ({formatNumber(problems.length)})</h2>
                  {activeResult.issues_truncated && <p className="text-sm text-slate-600">Only the first 500 rows are shown. The report has all of them.</p>}
                </div>
                <Button variant="outline" onClick={() => downloadErrorReport()}>
                  <Download size={16} aria-hidden="true" /> Download report
                </Button>
              </div>
              <DataTable columns={problemColumns} rows={problems} rowKey={(p) => `${p.rowNumber}-${p.column}-${p.reason}`} />
            </section>
          )}

          {step === 'previewed' && previewResult?.preview_rows && previewResult.preview_rows.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-base font-semibold text-slate-900">First {rows(previewResult.preview_rows.length)} of the file</h2>
              <DataTable columns={previewColumns} rows={previewResult.preview_rows} rowKey={(r) => String(r.rowNumber)} />
            </section>
          )}
        </div>
      )}

      </div>

      <section className="space-y-3">
        <h2 className="text-base font-semibold text-slate-900">Recent imports</h2>
        {historyLoading && history.length === 0 ? (
          <LoadingState label="Loading recent imports…" />
        ) : historyFailed ? (
          <p role="alert" className="panel flex flex-wrap items-center gap-2 p-5 text-sm text-slate-700">
            Recent imports could not be loaded.
            <button type="button" onClick={loadHistory} className="font-medium text-brand-800 underline underline-offset-2">Try again</button>
          </p>
        ) : history.length === 0 ? (
          <EmptyState icon={<FileSpreadsheet size={20} />} title="No imports yet" description="Files you import will be listed here with their results." />
        ) : (
          <DataTable columns={historyColumns} rows={history} rowKey={(r) => r.id} />
        )}
      </section>
    </Page>
  );
};

export default BulkEnrollmentPage;
