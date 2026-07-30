import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('../sync', () => ({
  createTeam: vi.fn(),
  pushAllLocalData: vi.fn(),
  loadTeamByShortId: vi.fn(),
  lookupTeamByShortId: vi.fn().mockResolvedValue({
    teamId: 'uuid-9', shortId: 'REN-4821', name: 'The Renegades', division: 'Bristol Division 2',
  }),
  pushKey: vi.fn().mockResolvedValue(undefined),
  pullAllData: vi.fn().mockResolvedValue(undefined),
  flushQueue: vi.fn().mockResolvedValue(undefined),
  loadViewerData: vi.fn(),
}))

import App from '../App'
import { setTeamConfig } from '../storage'

function withJoinUrl(shortId) {
  vi.stubGlobal('location', { ...window.location, search: `?join=${shortId}` })
}

beforeEach(() => {
  localStorage.clear()
  vi.clearAllMocks()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('App join link', () => {
  it('skips onboarding and opens join mode with the Team ID pre-filled', async () => {
    withJoinUrl('REN-4821')

    render(<App />)

    expect(screen.getByLabelText(/team id/i)).toHaveValue('REN-4821')
    // OnboardingPage's tagline must not appear — that's the screen we're bypassing
    expect(screen.queryByText(/let's get your team set up/i)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/team name/i)).not.toBeInTheDocument()
  })

  it('asks for confirmation before replacing an existing team on this device', async () => {
    withJoinUrl('REN-4821')
    setTeamConfig({ name: 'Other FC', division: 'Div 3', setupComplete: true, teamId: 'existing-uuid', shortId: 'OTH-1111' })

    render(<App />)

    expect(screen.getByText(/replace/i)).toBeInTheDocument()
    expect(screen.queryByLabelText(/team id/i)).not.toBeInTheDocument()
  })

  it('proceeds to join mode once the replacement is confirmed', async () => {
    withJoinUrl('REN-4821')
    setTeamConfig({ name: 'Other FC', division: 'Div 3', setupComplete: true, teamId: 'existing-uuid', shortId: 'OTH-1111' })

    render(<App />)
    await userEvent.click(screen.getByRole('button', { name: /join REN-4821/i }))

    expect(screen.getByLabelText(/team id/i)).toHaveValue('REN-4821')
  })

  it('falls through to the normal app when the replacement is cancelled', async () => {
    withJoinUrl('REN-4821')
    setTeamConfig({ name: 'Other FC', division: 'Div 3', setupComplete: true, teamId: 'existing-uuid', shortId: 'OTH-1111' })

    render(<App />)
    await userEvent.click(screen.getByRole('button', { name: /cancel/i }))

    await waitFor(() => expect(screen.getByText(/season stats/i)).toBeInTheDocument())
    expect(screen.queryByLabelText(/team id/i)).not.toBeInTheDocument()
  })

  it('refuses outright when a game is in progress', async () => {
    withJoinUrl('REN-4821')
    setTeamConfig({ name: 'Other FC', division: 'Div 3', setupComplete: true, teamId: 'existing-uuid', shortId: 'OTH-1111' })
    localStorage.setItem('sft_active_game', JSON.stringify({ setup: { home: 'Us', away: 'Them' } }))

    render(<App />)

    expect(screen.getByText(/game in progress/i)).toBeInTheDocument()
    expect(screen.queryByLabelText(/team id/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /join REN-4821/i })).not.toBeInTheDocument()
  })

  it('lets a viewer link win when both params are present', async () => {
    vi.stubGlobal('location', { ...window.location, search: '?view=REN-4821&join=REN-4821' })
    const { loadViewerData } = await import('../sync')
    loadViewerData.mockReturnValue(new Promise(() => {})) // never resolves — stays on the loading screen

    render(<App />)

    expect(screen.getByText(/loading/i)).toBeInTheDocument()
    expect(screen.queryByLabelText(/team id/i)).not.toBeInTheDocument()
  })
})
