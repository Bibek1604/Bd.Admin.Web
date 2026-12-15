import api from '../../../api/axiosInstance';

/** Legacy per-row status, still sent for older builds. Prefer `outcome`. */
export type RowStatus = 'created' | 'invalid' | 'failed';

/**
 * What happened to a row (server: utils/clientImportRules.js ROW_OUTCOME).
 * Every imported row is a DRAFT in the agent's Draft Profiles.
 */
export type RowOutcome = 'imported_draft' | 'imported_draft_needs_info' | 'rejected';

/** One problem with one cell: the unit shown on screen and in the CSV report. */
export interface CellIssue {
  field: string | null;
  column: string;
  value: string;
  /** needs_info: field left empty, Verify blocked. warning: left empty, Verify allowed. rejected: row not imported. */
  outcome: 'needs_info' | 'warning' | 'rejected';
  reason: string;
}

export interface RowResult {
  rowNumber: number;
  identifier: string;
  outcome?: RowOutcome;
  status: RowStatus;
  missing_fields?: string[];
  issues?: CellIssue[];
  clientId?: string;
  /** Older shape: one message per problem. */
  errors?: Array<{ field: string | null; message: string }>;
}
export type RowIssue = RowResult;

/** total = imported + needs_info + rejected. Skipped (empty) rows are not part of total. */
export interface BulkImportTotals {
  total: number;
  imported?: number;
  needs_info?: number;
  rejected?: number;
  skipped?: number;
  with_warnings?: number;
  /** imported + needs_info */
  created: number;
  /** = rejected */
  failed: number;
  successful: number;
}

export type ImportStatus = 'SUCCESS' | 'PARTIAL' | 'FAILED' | 'RUNNING' | 'COMPLETED';

export interface BulkImportResult {
  mode: 'preview' | 'commit';
  /** For a preview: what the status would be. */
  status?: ImportStatus;
  agent: { id: string; name: string };
  file: { name: string };
  totals: BulkImportTotals;
  preview_rows?: RowResult[];
  /** Every row with a problem: rejected, needs info, or warnings only. */
  issues: RowIssue[];
  issues_truncated: boolean;
  skipped_rows?: number[];
  unmapped_columns: string[];
  agent_column_ignored: boolean;
  /** Notes about the import as a whole (re-upload of the same file, schedules not built, ownership check). */
  warnings?: string[];
  importId?: string;
}

export interface ImportHistoryEntry {
  id: string;
  admin_id: string;
  agent_id: string;
  agent_name: string;
  file_name: string;
  totals: BulkImportTotals;
  /** COMPLETED is the pre-Nov-2026 name for SUCCESS. */
  status: ImportStatus;
  /** Same whole-import warnings as BulkImportResult, as stored on the log. */
  warnings?: string[];
  created_at: string;
}

export interface ImportHistoryPage {
  results: ImportHistoryEntry[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

/** A background import (server: services/bulkImportJob.service.js). */
export type ImportJobStatus = 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED';

export interface ImportProgress {
  /** Rows saved so far (of the rows that will be saved; rejected rows are not counted). */
  processed: number;
  total: number | null;
  done?: boolean;
}

export interface ImportJob {
  id: string;
  status: ImportJobStatus;
  file_name: string;
  attempts: number;
  max_attempts: number;
  progress: ImportProgress;
  importId: string | null;
  /** On SUCCEEDED: the same summary the synchronous import returned. */
  result: BulkImportResult | null;
  /** On FAILED: why. A 4xx code means nothing was imported. */
  error: { statusCode: number; message: string; errors?: unknown[]; errorCode?: string } | null;
}

const BASE = '/api/admin/clients/bulk-upload';

const OUTCOME_LABEL: Record<string, string> = { needs_info: 'Needs info', warning: 'Warning', rejected: 'Rejected' };
const ROW_OUTCOME_LABEL: Record<string, string> = {
  imported_draft: 'Imported as draft',
  imported_draft_needs_info: 'Imported as draft (needs info)',
  rejected: 'Rejected',
};
export const outcomeLabel = (outcome: string): string => OUTCOME_LABEL[outcome] || outcome;
export const rowOutcomeLabel = (row: RowResult): string =>
  ROW_OUTCOME_LABEL[row.outcome || ''] || (row.status === 'created' ? 'Imported as draft' : 'Rejected');

/** One entry per problem cell — the same list the server's error-report CSV holds. */
export interface ProblemLine extends CellIssue {
  rowNumber: number;
  identifier: string;
  rowResult: string;
}
export const flattenIssues = (rows: RowIssue[]): ProblemLine[] =>
  rows.flatMap((row) => {
    const issues: CellIssue[] = row.issues
      ?? (row.errors || []).map((e) => ({ field: e.field, column: e.field || '', value: '', outcome: 'rejected' as const, reason: e.message }));
    return issues.map((issue) => ({ ...issue, rowNumber: row.rowNumber, identifier: row.identifier, rowResult: rowOutcomeLabel(row) }));
  });

/** Same columns and formula-defusing as the server's report, for a PREVIEW (which has no import id yet). */
export const problemsToCsv = (lines: ProblemLine[]): string => {
  const cell = (value: unknown) => {
    const text = String(value ?? '');
    const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  return [
    'Excel row,Client,Column,Value given,Outcome,Reason,Row result',
    ...lines.map((l) => [l.rowNumber, l.identifier, l.column, l.value, outcomeLabel(l.outcome), l.reason, l.rowResult].map(cell).join(',')),
  ].join('\r\n');
};

/**
 * Bulk import gets its own, much longer timeout than the 30s default.
 *
 * A commit writes a client, a policy and roughly one premium installment per
 * policy year FOR EVERY ROW, so a few hundred rows comfortably outlast the
 * default — and the browser giving up does not stop the server, it just hides
 * the outcome. Ten minutes is chosen to exceed the 5,000-row ceiling the parser
 * enforces rather than to be generous.
 *
 * This does not make a timeout impossible, so the "we don't know what happened"
 * handling in useBulkEnrollment stays as the backstop.
 */
const BULK_TIMEOUT_MS = 10 * 60 * 1000;

/** How often the import job is polled, and how many polls in a row may fail before we stop and say "unknown". */
const POLL_MS = 1500;
const MAX_POLL_FAILURES = 5;
/** Longer than any 5,000-row import takes; after this the outcome is reported as unknown. */
const MAX_WAIT_MS = 30 * 60 * 1000;

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * A FAILED job as an error the existing helpers understand (extractMessage,
 * isOutcomeUnknown). `importStarted` is set when rows may already have been
 * saved before it stopped, so the caller must not offer the same file again.
 */
const jobFailure = (job: ImportJob) => {
  const error = job.error || { statusCode: 500, message: 'Import failed.' };
  return Object.assign(new Error(error.message), {
    response: { status: error.statusCode, data: { message: error.message, errors: error.errors || [], code: error.statusCode } },
    importStarted: !!job.importId && error.statusCode >= 500,
    job,
  });
};

/** The browser lost track of a job that is still running on the server. */
const lostTrack = (job: ImportJob) =>
  Object.assign(new Error('timeout while following the import'), { code: 'ETIMEDOUT', importStarted: true, job });

export interface CommitOptions {
  onProgress?: (job: ImportJob) => void;
  pollMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

/** Shared by the template and error-report downloads — the browser saves the blob. */
const saveBlob = (data: Blob, fileName: string): void => {
  const blobUrl = URL.createObjectURL(data);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(blobUrl);
};

const buildFormData = (file: File, agentId: string): FormData => {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('agentId', agentId);
  return formData;
};

export const bulkEnrollmentService = {
  /** Parses + validates the file — nothing is written yet. */
  validate: async (file: File, agentId: string): Promise<BulkImportResult> => {
    const response = await api.post<BulkImportResult>(
      `${BASE}/validate`,
      buildFormData(file, agentId),
      { headers: { 'Content-Type': 'multipart/form-data' }, timeout: BULK_TIMEOUT_MS }
    );
    return response.data;
  },

  /** Queues the import on the server (202). The agent and database are checked before it is accepted. */
  startImport: async (file: File, agentId: string): Promise<ImportJob> => {
    const response = await api.post<ImportJob>(
      `${BASE}/jobs`,
      buildFormData(file, agentId),
      { headers: { 'Content-Type': 'multipart/form-data' }, timeout: BULK_TIMEOUT_MS }
    );
    return response.data;
  },

  getJob: async (jobId: string): Promise<ImportJob> => {
    const response = await api.get<ImportJob>(`${BASE}/jobs/${jobId}`);
    return response.data;
  },

  /**
   * Imports every eligible row: queues a background job, then follows it to
   * the end. The import no longer depends on this request staying open (AUDIT
   * L6-01), so nginx's 90 s proxy timeout cannot cut it off any more.
   */
  commit: async (file: File, agentId: string, options: CommitOptions = {}): Promise<BulkImportResult> => {
    const { onProgress, pollMs = POLL_MS, sleep = defaultSleep } = options;
    let job = await bulkEnrollmentService.startImport(file, agentId);
    onProgress?.(job);
    let failures = 0;
    const started = Date.now();
    while (job.status === 'QUEUED' || job.status === 'RUNNING') {
      if (Date.now() - started > MAX_WAIT_MS) throw lostTrack(job);
      await sleep(pollMs);
      try {
        job = await bulkEnrollmentService.getJob(job.id);
        failures = 0;
        onProgress?.(job);
      } catch {
        failures += 1;
        if (failures >= MAX_POLL_FAILURES) throw lostTrack(job);
      }
    }
    if (job.status === 'SUCCEEDED' && job.result) return { ...job.result, importId: job.result.importId || job.importId || undefined };
    throw jobFailure(job);
  },

  getHistory: async (params?: { page?: number; limit?: number; agentId?: string }): Promise<ImportHistoryPage> => {
    const response = await api.get<ImportHistoryPage>(`${BASE}/history`, { params });
    return response.data;
  },

  /** Downloads the CSV error report for one import and saves it via the browser. */
  downloadErrorReport: async (importId: string, suggestedName = 'bulk-enrollment-errors.csv'): Promise<void> => {
    const response = await api.get(`${BASE}/${importId}/error-report`, { responseType: 'blob' });
    saveBlob(response.data as Blob, suggestedName);
  },

  /** Saves the preview's problem list as CSV (a preview has no import id for the server report). */
  savePreviewReport: (lines: ProblemLine[], fileName: string): void => {
    saveBlob(new Blob([problemsToCsv(lines)], { type: 'text/csv;charset=utf-8' }), fileName);
  },

  /** Downloads the .xlsx template — generated server-side from the importer's
   *  own field definitions, so it always matches what the validator accepts. */
  downloadTemplate: async (): Promise<void> => {
    const response = await api.get(`${BASE}/template`, { responseType: 'blob' });
    saveBlob(response.data as Blob, 'Client_Enrollment_Template.xlsx');
  },
};

export default bulkEnrollmentService;
