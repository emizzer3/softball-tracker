import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import AdminPage from '../pages/AdminPage'
import { setTeamConfig, setPin } from '../storage'

const writeText = vi.fn().mockResolvedValue(undefined)

beforeEach(() => {
  localStorage.clear()
  setPin('1234')
  setTeamConfig({
    name: 'Renegades', division: 'Division 1', setupComplete: true,
    teamId: 'team-uuid', shortId: 'REN-1234',
  })
  writeText.mockClear()
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  })
})

async function unlock() {
  render(<AdminPage onBack={() => {}} />)
  await userEvent.type(screen.getByPlaceholderText('••••'), '1234')
  await userEvent.click(screen.getByRole('button', { name: /unlock/i }))
}

describe('AdminPage invite link', () => {
  it('offers both a viewer link and an invite link', async () => {
    await unlock()
    await waitFor(() => expect(screen.getByRole('button', { name: /copy viewer link/i })).toBeInTheDocument())
    expect(screen.getByRole('button', { name: /copy invite link/i })).toBeInTheDocument()
  })

  it('copies a ?join= URL carrying the Team ID and no PIN', async () => {
    await unlock()
    await waitFor(() => expect(screen.getByRole('button', { name: /copy invite link/i })).toBeInTheDocument())

    await userEvent.click(screen.getByRole('button', { name: /copy invite link/i }))

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    const url = writeText.mock.calls[0][0]
    expect(url).toContain('?join=REN-1234')
    expect(url).not.toMatch(/pin/i)
    expect(url.split('?')[1]).toBe('join=REN-1234')
  })

  it('still copies a ?view= URL for the viewer link', async () => {
    await unlock()
    await waitFor(() => expect(screen.getByRole('button', { name: /copy viewer link/i })).toBeInTheDocument())

    await userEvent.click(screen.getByRole('button', { name: /copy viewer link/i }))

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    expect(writeText.mock.calls[0][0]).toContain('?view=REN-1234')
  })

  it('explains who each link is for', async () => {
    await unlock()
    await waitFor(() => expect(screen.getByText(/read-only/i)).toBeInTheDocument())
    expect(screen.getByText(/scorer/i)).toBeInTheDocument()
  })
})
