import { describe, test, expect, vi, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'

vi.mock('./bulkEnrollmentService', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./bulkEnrollmentService')>()),
  bulkEnrollmentService: {
    validate: vi.fn(),
    commit: vi.fn(),
    downloadTemplate: vi.fn(),
    downloadErrorReport: vi.fn(),
    savePreviewReport: vi.fn(),
  },
}))

import { bulkEnrollmentService, flattenIssues, problemsToCsv } from './bulkEnrollmentService'
import { importFileProblem, useBulkEnrollment } from './useBulkEnrollment'

const svc = vi.mocked(bulkEnrollmentService)
const fileA = new File(['a'], 'book-a.xlsx')
const fileB = new File(['b'], 'book-b.xlsx')
const result = (mode: 'preview' | 'commit') => ({ mode, totals: { total: 2, successful: 2 } }) as never

/** Pick agent + file A and run validation, ending in the 'previewed' step. */
const previewed = async () => {
  const hook = renderHook(() => useBulkEnrollment())
  act(() => { hook.result.current.setAgentId('agent-1') })
  act(() => { hook.result.current.setFile(fileA) })
  await act(() => hook.result.current.validate())
  expect(hook.result.current.step).toBe('previewed')
  return hook
}

beforeEach(() => {
  svc.validate.mockResolvedValue(result('preview'))
  svc.commit.mockResolvedValue(result('commit'))
})

describe('bulk enrollment only ever imports what was previewed', () => {
  test('happy path: preview then import commits the previewed file for the previewed agent', async () => {
    const { result: r } = await previewed()
    await act(() => r.current.confirmImport())
    expect(svc.commit).toHaveBeenCalledWith(fileA, 'agent-1', expect.objectContaining({ onProgress: expect.any(Function) }))
    expect(r.current.step).toBe('completed')
  })

  test('choosing another FILE after preview drops the preview, and import does nothing', async () => {
    const { result: r } = await previewed()
    act(() => { r.current.setFile(fileB) })
    expect(r.current.step).toBe('idle')
    expect(r.current.previewResult).toBeNull()

    await act(() => r.current.confirmImport())
    // Before the fix: commit(fileB, 'agent-1') — a file nobody reviewed.
    expect(svc.commit).not.toHaveBeenCalled()
  })

  test('choosing another AGENT after preview drops the preview, and import does nothing', async () => {
    const { result: r } = await previewed()
    act(() => { r.current.setAgentId('agent-2') })
    expect(r.current.step).toBe('idle')
    await act(() => r.current.confirmImport())
    expect(svc.commit).not.toHaveBeenCalled()
  })

  test('after re-validating the new file, import commits the new file', async () => {
    const { result: r } = await previewed()
    act(() => { r.current.setFile(fileB) })
    await act(() => r.current.validate())
    await act(() => r.current.confirmImport())
    expect(svc.commit).toHaveBeenCalledWith(fileB, 'agent-1', expect.anything())
  })

  test('a gateway timeout during import is terminal ("unknown"), never back to Import', async () => {
    const { result: r } = await previewed()
    svc.commit.mockRejectedValue({ response: { status: 504, data: '<html/>' } })
    await act(() => r.current.confirmImport())
    expect(r.current.step).toBe('unknown')
  })

  test('a 4xx during import returns to the reviewed preview', async () => {
    const { result: r } = await previewed()
    svc.commit.mockRejectedValue({ response: { status: 400, data: { message: 'Rejected' } } })
    await act(() => r.current.confirmImport())
    expect(r.current.step).toBe('previewed')
    expect(r.current.error).toBe('Rejected')
  })

  test('a background job that failed after saving rows is terminal ("unknown"), never back to Import', async () => {
    const { result: r } = await previewed()
    svc.commit.mockRejectedValue(Object.assign(new Error('x'), { response: { status: 500, data: { message: 'The import stopped because of a server error.' } }, importStarted: true }))
    await act(() => r.current.confirmImport())
    expect(r.current.step).toBe('unknown')
  })

  test('progress from the job is exposed while importing', async () => {
    const { result: r } = await previewed()
    svc.commit.mockImplementation(async (_f, _a, opts) => {
      opts?.onProgress?.({ progress: { processed: 50, total: 60 } } as never)
      return result('commit')
    })
    await act(() => r.current.confirmImport())
    expect(r.current.progress).toEqual({ processed: 50, total: 60 })
    act(() => { r.current.reset() })
    expect(r.current.progress).toBeNull()
  })

  test('validation without an agent or file explains what is missing', async () => {
    const { result: r } = renderHook(() => useBulkEnrollment())
    await act(() => r.current.validate())
    expect(r.current.error).toMatch(/Select the agent/)
    act(() => { r.current.setAgentId('agent-1') })
    await act(() => r.current.validate())
    expect(r.current.error).toMatch(/Choose an/)
    expect(svc.validate).not.toHaveBeenCalled()
  })
})

describe('bulk import file checks happen before any upload', () => {
  const file = (name: string, bytes: number) => new File([new Uint8Array(bytes)], name)

  test.each([
    ['clients.xlsx', 100, null],
    ['clients.CSV', 100, null],
    ['clients.csv', 100, null],
    ['ok.xlsx', Math.round(9.9 * 1024 * 1024), null],
    ['clients.xls', 100, /INVALID_FILE_TYPE: only .xlsx or .csv/],
    ['clients.pdf', 100, /INVALID_FILE_TYPE: only .xlsx or .csv/],
    ['clients.xlsx.exe', 100, /INVALID_FILE_TYPE/],
    ['empty.csv', 0, /empty/],
    ['big.xlsx', Math.round(10.5 * 1024 * 1024), /FILE_TOO_LARGE: max 10 MB/],
    ['edge.xlsx', 10 * 1024 * 1024 + 1, /FILE_TOO_LARGE/],
  ])('%s (%i bytes)', (name, bytes, expected) => {
    const problem = importFileProblem(file(name, bytes))
    if (expected === null) expect(problem).toBeNull()
    else expect(problem).toMatch(expected)
  })

  test('picking a refused file shows why, keeps no file, and never calls the server', async () => {
    const { result: r } = renderHook(() => useBulkEnrollment())
    act(() => { r.current.setAgentId('agent-1') })
    act(() => { r.current.setFile(file('scan.pdf', 100)) })
    expect(r.current.error).toMatch(/only .xlsx/)
    expect(r.current.file).toBeNull()
    await act(() => r.current.validate())
    expect(svc.validate).not.toHaveBeenCalled()
  })
})

describe('problem list (R7): row, column, value, outcome and reason, on screen and as CSV', () => {
  const rows = [
    { rowNumber: 14, identifier: 'Ram Thapa', status: 'created' as const, outcome: 'imported_draft_needs_info' as const,
      issues: [{ field: 'phone', column: 'Phone', value: '98123456', outcome: 'needs_info' as const, reason: 'Phone must be exactly 10 digits (got 8)' }] },
    { rowNumber: 22, identifier: '=Sita', status: 'invalid' as const, outcome: 'rejected' as const,
      issues: [{ field: 'policy_number', column: 'Policy Number', value: 'POL-1', outcome: 'rejected' as const, reason: 'Policy number already exists (client: Hari KC)' }] },
    // An older server's shape still renders.
    { rowNumber: 30, identifier: 'Old', status: 'invalid' as const, errors: [{ field: 'phone', message: 'bad phone' }] },
  ]

  test('one line per problem cell, with the row result', () => {
    expect(flattenIssues(rows).map((l) => [l.rowNumber, l.column, l.outcome, l.rowResult])).toEqual([
      [14, 'Phone', 'needs_info', 'Imported as draft (needs info)'],
      [22, 'Policy Number', 'rejected', 'Rejected'],
      [30, 'phone', 'rejected', 'Rejected'],
    ])
  })

  test('the preview CSV has the server report columns and defuses formulas', () => {
    const lines = problemsToCsv(flattenIssues(rows)).split('\r\n')
    expect(lines[0]).toBe('Excel row,Client,Column,Value given,Outcome,Reason,Row result')
    expect(lines[1]).toBe('"14","Ram Thapa","Phone","98123456","Needs info","Phone must be exactly 10 digits (got 8)","Imported as draft (needs info)"')
    expect(lines[2]).toContain(`"'=Sita"`)
  })

  test('a preview downloads its own report (no import id yet)', async () => {
    svc.validate.mockResolvedValue({ mode: 'preview', file: { name: 'book.xlsx' }, totals: { total: 3 }, issues: rows } as never)
    const { result: r } = await previewed()
    await act(() => r.current.downloadErrorReport())
    expect(svc.savePreviewReport).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ rowNumber: 14 })]), 'bulk-enrollment-report-book.csv')
    expect(svc.downloadErrorReport).not.toHaveBeenCalled()
  })

  test('a past import downloads the server report by its id', async () => {
    const { result: r } = renderHook(() => useBulkEnrollment())
    await act(() => r.current.downloadErrorReport({ id: 'imp-1', file_name: 'old.xlsx' }))
    expect(svc.downloadErrorReport).toHaveBeenCalledWith('imp-1', 'bulk-enrollment-report-old.csv')
  })
})
