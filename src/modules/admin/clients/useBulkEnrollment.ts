import { useCallback, useState } from 'react';
import { bulkEnrollmentService, flattenIssues, type BulkImportResult, type ImportProgress } from './bulkEnrollmentService';
import { extractMessage, isOutcomeUnknown } from '../../../utils/formErrors';

/**
 * `unknown` is a real terminal state, not an error state.
 *
 * When a commit times out the browser has stopped waiting but the SERVER has
 * not stopped working — it keeps writing rows. Returning to 'previewed' put the
 * Import button back within reach, and pressing it re-imported every client the
 * server had already created. Duplicates are not blocked by design, so that is
 * a silent doubling of a whole spreadsheet.
 */
/** Mirrors the backend (bulkImportFileParser.js: MAX_FILE_SIZE_MB, ALLOWED_EXTENSIONS) and Nginx. */
export const MAX_IMPORT_FILE_MB = 10;
const IMPORT_EXTENSIONS = ['.xlsx', '.csv'];

/**
 * Why a picked file cannot be imported, or null when it can. Checked before
 * any upload: the `accept` attribute is only a hint ("All files" bypasses it),
 * and a 40MB PDF used to travel all the way to the server to be refused there.
 * The server checks again (413 FILE_TOO_LARGE / 415 INVALID_FILE_TYPE), and
 * also checks the file's CONTENT, which a browser cannot.
 */
export const importFileProblem = (file: File): string | null => {
  const name = file.name.toLowerCase();
  if (!IMPORT_EXTENSIONS.some((ext) => name.endsWith(ext))) {
    return 'INVALID_FILE_TYPE: only .xlsx or .csv files can be imported.';
  }
  if (file.size === 0) return 'This file is empty.';
  if (file.size > MAX_IMPORT_FILE_MB * 1024 * 1024) {
    return `FILE_TOO_LARGE: max ${MAX_IMPORT_FILE_MB} MB. Split it into smaller files.`;
  }
  return null;
};

export type BulkEnrollmentStep = 'idle' | 'validating' | 'previewed' | 'importing' | 'completed' | 'unknown';

/** Drives the Admin Panel flow: pick agent -> upload file -> validate/preview -> confirm import -> result.
 * Every imported row becomes a Draft for the selected agent. The server rejects
 * duplicate policy numbers (in the file or already saved); nothing else about
 * duplicates is decided here. */
export const useBulkEnrollment = () => {
  const [step, setStep] = useState<BulkEnrollmentStep>('idle');
  const [agentId, setAgentId] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [previewResult, setPreviewResult] = useState<BulkImportResult | null>(null);
  const [importResult, setImportResult] = useState<BulkImportResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Rows saved so far while the background import runs. */
  const [progress, setProgress] = useState<ImportProgress | null>(null);

  // The preview describes ONE file for ONE agent. The inputs stay editable in
  // the 'previewed' step, and changing either used to leave the old preview on
  // screen while Import committed the NEW selection — a file nobody reviewed,
  // or the right file into the wrong agent's book. Any change drops the preview.
  const selectAgent = useCallback((id: string) => {
    setAgentId(id);
    setPreviewResult(null);
    setStep((s) => (s === 'previewed' ? 'idle' : s));
  }, []);

  const selectFile = useCallback((next: File | null) => {
    const problem = next ? importFileProblem(next) : null;
    setError(problem);
    setFile(problem ? null : next);
    setPreviewResult(null);
    setStep((s) => (s === 'previewed' ? 'idle' : s));
  }, []);

  const reset = useCallback(() => {
    setStep('idle');
    setFile(null);
    setPreviewResult(null);
    setImportResult(null);
    setError(null);
    setProgress(null);
  }, []);

  const validate = useCallback(async () => {
    if (!agentId) { setError('Select the agent these clients will be assigned to.'); return; }
    if (!file) { setError('Choose an .xlsx or .csv file.'); return; }
    const problem = importFileProblem(file);
    if (problem) { setError(problem); return; }
    setError(null);
    setStep('validating');
    setLoading(true);
    try {
      const result = await bulkEnrollmentService.validate(file, agentId);
      setPreviewResult(result);
      setStep('previewed');
    } catch (err) {
      setError(extractMessage(err, 'Could not validate this file.'));
      setStep('idle');
    } finally {
      setLoading(false);
    }
  }, [agentId, file]);

  const confirmImport = useCallback(async () => {
    // Only ever commit what was previewed (selectAgent/selectFile clear it).
    if (!agentId || !file || !previewResult) return;
    setError(null);
    setStep('importing');
    setLoading(true);
    setProgress(null);
    try {
      const result = await bulkEnrollmentService.commit(file, agentId, { onProgress: (job) => setProgress(job.progress) });
      setImportResult(result);
      setStep('completed');
    } catch (err) {
      setError(extractMessage(err, 'Import failed.'));
      // An unknown OUTCOME is not a failure we can offer to retry — the server
      // is still importing. Anything else (a 4xx, a rejected file) genuinely
      // did not write, so returning to the reviewed preview is safe there.
      //
      // This tested isTimeoutError, which only catches the BROWSER giving up.
      // nginx gives up first: proxy_read_timeout is 90s and a 5,000-row import
      // can outlast it, and a 504 IS a response — so `!err.response` was false,
      // this took the 'previewed' branch, and the admin was shown the Import
      // button again while the server was still writing the same file.
      //
      // With background imports, a job that FAILED after it had started saving
      // rows (importStarted) is also not safe to offer again: those rows are kept.
      const started = !!(err as { importStarted?: boolean } | null)?.importStarted;
      setStep(isOutcomeUnknown(err) || started ? 'unknown' : 'previewed');
    } finally {
      setLoading(false);
    }
  }, [agentId, file, previewResult]);

  const downloadTemplate = useCallback(async () => {
    try {
      await bulkEnrollmentService.downloadTemplate();
    } catch (err) {
      setError(extractMessage(err, 'Could not download the template.'));
    }
  }, []);

  /**
   * The problem list as CSV. After an import: the server's stored report.
   * For a preview (no import id yet): the same columns, built from the preview.
   * Any past import (Recent Imports) can be downloaded by passing its id.
   */
  const downloadErrorReport = useCallback(async (pastImport?: { id: string; file_name: string }) => {
    const baseName = (name: string) => `bulk-enrollment-report-${name.replace(/\.[^.]+$/, '')}.csv`;
    try {
      if (pastImport) {
        await bulkEnrollmentService.downloadErrorReport(pastImport.id, baseName(pastImport.file_name));
      } else if (importResult?.importId) {
        await bulkEnrollmentService.downloadErrorReport(importResult.importId, baseName(importResult.file.name));
      } else if (previewResult) {
        bulkEnrollmentService.savePreviewReport(flattenIssues(previewResult.issues), baseName(previewResult.file.name));
      }
    } catch (err) {
      setError(extractMessage(err, 'Could not download the error report.'));
    }
  }, [importResult, previewResult]);

  return {
    step, agentId, setAgentId: selectAgent, file, setFile: selectFile,
    previewResult, importResult, loading, error, setError, progress,
    validate, confirmImport, downloadTemplate, downloadErrorReport, reset,
  };
};

export default useBulkEnrollment;
