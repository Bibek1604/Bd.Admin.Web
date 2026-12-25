import { describe, test, expect, vi } from 'vitest'
import axios from 'axios'
import { requestNewAccessToken } from './sessionRefresh'

describe('requestNewAccessToken', () => {
  test('concurrent callers share ONE refresh request (rotation treats a second use as replay)', async () => {
    let resolve!: (v: unknown) => void
    const post = vi.spyOn(axios, 'post').mockImplementation(() => new Promise((r) => { resolve = r }) as never)
    const calls = Promise.all([requestNewAccessToken(), requestNewAccessToken(), requestNewAccessToken()])
    resolve({ data: { accessToken: 'fresh' } })
    expect(await calls).toEqual(['fresh', 'fresh', 'fresh'])
    expect(post).toHaveBeenCalledTimes(1)
    expect(post.mock.calls[0][0]).toBe('http://api.test/api/auth/refresh')
    expect(post.mock.calls[0][2]).toMatchObject({ withCredentials: true })
  })

  test('the next refresh after one completes is a new request', async () => {
    const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: { token: 't' } })
    await requestNewAccessToken()
    await requestNewAccessToken()
    expect(post).toHaveBeenCalledTimes(2)
  })

  test('REGRESSION: a refresh cut off by a page reload is given time to finish before the cookie is sent again', async () => {
    vi.useFakeTimers()
    try {
      const post = vi.spyOn(axios, 'post').mockClear().mockResolvedValue({ data: { token: 't' } })
      localStorage.setItem('bd_admin_refresh_started', String(Date.now())) // left by the page that was reloaded
      const call = requestNewAccessToken()
      await vi.advanceTimersByTimeAsync(4500)
      expect(post).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(600)
      await expect(call).resolves.toBe('t')
      expect(post.mock.calls[0][2]).toMatchObject({ fetchOptions: { keepalive: true }, headers: { 'User-Agent': false } })
      expect(localStorage.getItem('bd_admin_refresh_started')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  test('an empty token is a failure, and the slot is released', async () => {
    const post = vi.spyOn(axios, 'post').mockResolvedValueOnce({ data: {} })
    await expect(requestNewAccessToken()).rejects.toThrow(/Empty access token/)
    post.mockResolvedValueOnce({ data: { accessToken: 'ok' } })
    await expect(requestNewAccessToken()).resolves.toBe('ok')
  })
})
