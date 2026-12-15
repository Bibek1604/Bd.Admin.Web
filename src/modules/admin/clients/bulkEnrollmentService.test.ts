import { describe, test, expect, vi, beforeEach } from 'vitest'

vi.mock('../../../api/axiosInstance', () => ({ default: { post: vi.fn(), get: vi.fn() } }))

import api from '../../../api/axiosInstance'
import { bulkEnrollmentService, type ImportJob } from './bulkEnrollmentService'
import { extractMessage, isOutcomeUnknown } from '../../../utils/formErrors'

const http = vi.mocked(api)
const file = new File(['a'], 'book.csv')
const job = (patch: Partial<ImportJob>): ImportJob => ({
  id: 'job-1', status: 'QUEUED', file_name: 'book.csv', attempts: 0, max_attempts: 3,
  progress: { processed: 0, total: null }, importId: null, result: null, error: null, ...patch,
})
const noSleep = async () => {}

beforeEach(() => { http.post.mockReset(); http.get.mockReset() })

describe('commit runs as a background job (AUDIT L6-01)', () => {
  test('queues the file, follows the job, reports progress and returns its summary', async () => {
    http.post.mockResolvedValue({ data: job({}) } as never)
    http.get
      .mockResolvedValueOnce({ data: job({ status: 'RUNNING', progress: { processed: 50, total: 60 } }) } as never)
      .mockResolvedValueOnce({ data: job({ status: 'SUCCEEDED', importId: 'imp-1', result: { mode: 'commit', totals: { total: 60 } } as never }) } as never)
    const seen: string[] = []
    const result = await bulkEnrollmentService.commit(file, 'agent-1', { sleep: noSleep, onProgress: (j) => seen.push(`${j.status}:${j.progress.processed}`) })
    expect(http.post.mock.calls[0][0]).toBe('/api/admin/clients/bulk-upload/jobs')
    expect(http.get).toHaveBeenCalledWith('/api/admin/clients/bulk-upload/jobs/job-1')
    expect(seen).toEqual(['QUEUED:0', 'RUNNING:50', 'SUCCEEDED:0'])
    expect(result).toMatchObject({ mode: 'commit', importId: 'imp-1' })
  })

  test('a job that failed with a user error explains it, and is safe to retry', async () => {
    http.post.mockResolvedValue({ data: job({}) } as never)
    http.get.mockResolvedValue({ data: job({ status: 'FAILED', error: { statusCode: 422, message: 'This file has no client rows to import' } }) } as never)
    const err = await bulkEnrollmentService.commit(file, 'agent-1', { sleep: noSleep }).catch((e) => e)
    expect(extractMessage(err)).toBe('This file has no client rows to import')
    expect(isOutcomeUnknown(err)).toBe(false)
    expect(err.importStarted).toBe(false)
  })

  test('a job that stopped on a server error after saving rows is flagged importStarted', async () => {
    http.post.mockResolvedValue({ data: job({}) } as never)
    http.get.mockResolvedValue({ data: job({ status: 'FAILED', importId: 'imp-1', error: { statusCode: 500, message: 'The import stopped because of a server error.' } }) } as never)
    const err = await bulkEnrollmentService.commit(file, 'agent-1', { sleep: noSleep }).catch((e) => e)
    expect(err.importStarted).toBe(true)
  })

  test('losing contact while polling is an unknown outcome, never a clean failure', async () => {
    http.post.mockResolvedValue({ data: job({ status: 'RUNNING' }) } as never)
    http.get.mockRejectedValue(new Error('Network Error'))
    const err = await bulkEnrollmentService.commit(file, 'agent-1', { sleep: noSleep }).catch((e) => e)
    expect(isOutcomeUnknown(err)).toBe(true)
    expect(http.get).toHaveBeenCalledTimes(5)
  })

  test('one failed poll is retried, not fatal', async () => {
    http.post.mockResolvedValue({ data: job({ status: 'RUNNING' }) } as never)
    http.get
      .mockRejectedValueOnce(new Error('Network Error'))
      .mockResolvedValueOnce({ data: job({ status: 'SUCCEEDED', result: { mode: 'commit' } as never, importId: 'imp-2' }) } as never)
    await expect(bulkEnrollmentService.commit(file, 'agent-1', { sleep: noSleep })).resolves.toMatchObject({ importId: 'imp-2' })
  })
})
