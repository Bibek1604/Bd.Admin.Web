import { beforeEach, describe, test, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

const getDashboardStats = vi.fn()
vi.mock('./dashboardService', () => ({ getDashboardStats: () => getDashboardStats() }))
const getRequests = vi.fn()
vi.mock('../requests/requestsService', () => ({ requestsService: { getRequests: () => getRequests() } }))
const getMessages = vi.fn()
vi.mock('../website/websiteService', () => ({ websiteService: { getMessages: () => getMessages() } }))

import { MemoryRouter } from 'react-router-dom'
import OverviewPage from './OverviewPage'

const show = () => render(<MemoryRouter><OverviewPage /></MemoryRouter>)

const stats = {
  summary: { total_members: 40, active_members: 30, inactive_members: 10, lapsed_policies: 2, overdue_premiums: 5, unread_alerts: 0 },
  total_users: 40, total_agents: 7, total_companies: 3, total_policies: 55, total_admins: 2,
}

describe('OverviewPage', () => {
  beforeEach(() => {
    getRequests.mockResolvedValue({ total: 4 })
    getMessages.mockResolvedValue({ total: 0 })
  })

  test('a failed load says so and offers a retry — no fake zeros', async () => {
    getDashboardStats.mockRejectedValueOnce({ message: 'Network Error' })
    show()
    expect(await screen.findByText("Couldn't load the dashboard")).toBeInTheDocument()
    expect(screen.queryByText('Agents')).toBeNull() // no stat tiles showing 0

    getDashboardStats.mockResolvedValueOnce(stats)
    fireEvent.click(screen.getByRole('button', { name: /try again/i }))
    expect(await screen.findByText('Agents')).toBeInTheDocument()
    expect(screen.getAllByText('55').length).toBeGreaterThan(0)
  })

  test('shows a loading state until the totals arrive', () => {
    getDashboardStats.mockReturnValueOnce(new Promise(() => {}))
    show()
    expect(screen.getByText('Loading totals…')).toBeInTheDocument()
  })

  test('unpaid policies are not counted as active', async () => {
    getDashboardStats.mockResolvedValueOnce(stats)
    show()
    // 55 policies: 5 overdue, of which 2 lapsed. So 50 active, 3 inactive, 2 lapsed.
    const row = (label: string) => screen.getByText(label).closest('div')
    await screen.findByText('Premium status')
    expect(screen.getAllByText('Active')[0].closest('div')).toHaveTextContent('50 (91%)')
    expect(row('Unpaid for 1 to 6 months')).toHaveTextContent('3 (5%)')
    expect(row('Lapsed')).toHaveTextContent('2 (4%)')
  })

  test('a figure the server could not count is never shown as zero', async () => {
    getDashboardStats.mockResolvedValueOnce({ ...stats, summary: { ...stats.summary, lapsed_policies: null, overdue_premiums: null } })
    show()
    await screen.findByText('Premium status')
    expect(screen.getAllByText('Unavailable')).toHaveLength(3)
  })

  test('shows what is waiting, and still links to the page when a count fails', async () => {
    getDashboardStats.mockResolvedValueOnce(stats)
    getMessages.mockRejectedValue(new Error('down'))
    show()
    expect(await screen.findByRole('link', { name: /4 access requests waiting/ })).toHaveAttribute('href', '/requests')
    expect(screen.getByRole('link', { name: /^Messages/ })).toHaveAttribute('href', '/messages')
  })
})
