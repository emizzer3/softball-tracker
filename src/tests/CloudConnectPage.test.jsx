import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

// Mock sync.js before importing the component
vi.mock('../sync', () => ({
  createTeam: vi.fn(),
  pushAllLocalData: vi.fn(),
  loadTeamByShortId: vi.fn(),
  lookupTeamByShortId: vi.fn(),
}))

import CloudConnectPage from '../pages/CloudConnectPage'
import { getTeamConfig, setTeamConfig, getPin } from '../storage'
import { createTeam, pushAllLocalData, loadTeamByShortId, lookupTeamByShortId } from '../sync'

beforeEach(() => {
  localStorage.clear()
  setTeamConfig({ name: 'Test FC', division: 'Bristol Div 2', setupComplete: true })
  vi.clearAllMocks()
})

describe('CloudConnectPage chooser', () => {
  it('offers joining and creating as peers, plus the skip escape', () => {
    render(<CloudConnectPage onComplete={vi.fn()} />)
    expect(screen.getByText(/set up cloud sync/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /join an existing team/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /create a new team/i })).toBeInTheDocument()
    expect(screen.getByText(/without cloud sync/i)).toBeInTheDocument()
  })

  it('does not show either form until an option is chosen', () => {
    render(<CloudConnectPage onComplete={vi.fn()} />)
    expect(screen.queryByLabelText(/team id/i)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/pin/i)).not.toBeInTheDocument()
  })

  it('skip calls onComplete and sets teamId to "local"', async () => {
    const onComplete = vi.fn()
    render(<CloudConnectPage onComplete={onComplete} />)
    await userEvent.click(screen.getByText(/without cloud sync/i))
    expect(getTeamConfig().teamId).toBe('local')
    expect(onComplete).toHaveBeenCalledTimes(1)
  })
})

describe('CloudConnectPage create mode', () => {
  it('shows create form when Create button clicked', async () => {
    render(<CloudConnectPage onComplete={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: /create a new team/i }))
    expect(screen.getByLabelText(/admin pin/i)).toBeInTheDocument()
  })

  it('shows error when create form submitted without PIN', async () => {
    render(<CloudConnectPage onComplete={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: /create a new team/i }))
    await userEvent.click(screen.getByRole('button', { name: /set up cloud sync/i }))
    expect(screen.getByText(/pin must be/i)).toBeInTheDocument()
    expect(createTeam).not.toHaveBeenCalled()
  })

  it('calls createTeam and onComplete on valid create submit', async () => {
    createTeam.mockResolvedValue({ teamId: 'uuid-1', shortId: 'TES-1234' })
    pushAllLocalData.mockResolvedValue(undefined)
    const onComplete = vi.fn()

    render(<CloudConnectPage onComplete={onComplete} />)
    await userEvent.click(screen.getByRole('button', { name: /create a new team/i }))
    await userEvent.type(screen.getByLabelText(/admin pin/i), '5678')
    await userEvent.click(screen.getByRole('button', { name: /set up cloud sync/i }))

    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1))
    expect(createTeam).toHaveBeenCalledWith({ name: 'Test FC', division: 'Bristol Div 2', pin: '5678' })
    expect(getTeamConfig().teamId).toBe('uuid-1')
    expect(getTeamConfig().shortId).toBe('TES-1234')
  })

  it('shows error message from createTeam on failure', async () => {
    createTeam.mockRejectedValue(new Error('A team with this name and division already exists.'))
    render(<CloudConnectPage onComplete={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: /create a new team/i }))
    await userEvent.type(screen.getByLabelText(/admin pin/i), '1234')
    await userEvent.click(screen.getByRole('button', { name: /set up cloud sync/i }))
    await waitFor(() => expect(screen.getByText(/already exists/i)).toBeInTheDocument())
  })
})

describe('CloudConnectPage join mode', () => {
  it('calls loadTeamByShortId and onComplete on valid join submit', async () => {
    loadTeamByShortId.mockResolvedValue({ teamId: 'uuid-2', shortId: 'RNG-9999', name: 'Test FC', division: 'Bristol Div 2' })
    lookupTeamByShortId.mockResolvedValue({ teamId: 'uuid-2', shortId: 'RNG-9999', name: 'Test FC', division: 'Bristol Div 2' })
    const onComplete = vi.fn()

    render(<CloudConnectPage onComplete={onComplete} />)
    await userEvent.click(screen.getByRole('button', { name: /join an existing team/i }))
    await userEvent.type(screen.getByLabelText(/team id/i), 'RNG-9999')
    await userEvent.tab() // blur triggers the lookup that reveals the PIN field
    await waitFor(() => expect(screen.getByLabelText(/^pin$/i)).toBeInTheDocument())
    await userEvent.type(screen.getByLabelText(/^pin$/i), '1234')
    await userEvent.click(screen.getByRole('button', { name: /join team/i }))

    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1))
    expect(loadTeamByShortId).toHaveBeenCalledWith('RNG-9999', '1234')
    expect(getTeamConfig().teamId).toBe('uuid-2')
  })

  it('does not ask for a PIN until a team has been resolved', async () => {
    lookupTeamByShortId.mockResolvedValue({ teamId: 'uuid-3', shortId: 'REN-4821', name: 'The Renegades', division: 'Bristol Division 2' })

    render(<CloudConnectPage onComplete={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: /join an existing team/i }))

    expect(screen.getByLabelText(/team id/i)).toBeInTheDocument()
    expect(screen.queryByLabelText(/^pin$/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /join team/i })).not.toBeInTheDocument()
  })

  it('looks the team up on blur and shows its name before the PIN is entered', async () => {
    lookupTeamByShortId.mockResolvedValue({ teamId: 'uuid-3', shortId: 'REN-4821', name: 'The Renegades', division: 'Bristol Division 2' })

    render(<CloudConnectPage onComplete={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: /join an existing team/i }))
    await userEvent.type(screen.getByLabelText(/team id/i), 'REN-4821')
    await userEvent.tab()

    await waitFor(() => expect(screen.getByText(/the renegades/i)).toBeInTheDocument())
    expect(screen.getByText(/bristol division 2/i)).toBeInTheDocument()
    expect(loadTeamByShortId).not.toHaveBeenCalled()
  })

  it('shows "Team not found" from the lookup without attempting a join', async () => {
    lookupTeamByShortId.mockRejectedValue(new Error('Team not found — check the link.'))

    render(<CloudConnectPage onComplete={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: /join an existing team/i }))
    await userEvent.type(screen.getByLabelText(/team id/i), 'XXX-0000')
    await userEvent.tab()

    await waitFor(() => expect(screen.getByText(/team not found/i)).toBeInTheDocument())
    expect(loadTeamByShortId).not.toHaveBeenCalled()
    // Never prompt for a PIN for a team that doesn't exist
    expect(screen.queryByLabelText(/^pin$/i)).not.toBeInTheDocument()
  })

  it('keeps the Team ID and stays on the join screen when the PIN is wrong', async () => {
    lookupTeamByShortId.mockResolvedValue({ teamId: 'uuid-3', shortId: 'REN-4821', name: 'The Renegades', division: 'Bristol Division 2' })
    loadTeamByShortId.mockRejectedValue(new Error('Wrong PIN.'))
    const onComplete = vi.fn()

    render(<CloudConnectPage onComplete={onComplete} />)
    await userEvent.click(screen.getByRole('button', { name: /join an existing team/i }))
    await userEvent.type(screen.getByLabelText(/team id/i), 'REN-4821')
    await userEvent.tab()
    await waitFor(() => expect(screen.getByLabelText(/^pin$/i)).toBeInTheDocument())
    await userEvent.type(screen.getByLabelText(/^pin$/i), '9999')
    await userEvent.click(screen.getByRole('button', { name: /join team/i }))

    await waitFor(() => expect(screen.getByText(/wrong pin/i)).toBeInTheDocument())
    expect(screen.getByLabelText(/team id/i)).toHaveValue('REN-4821')
    expect(onComplete).not.toHaveBeenCalled()
  })
})

describe('CloudConnectPage arriving via invite link', () => {
  it('starts in join mode with the Team ID pre-filled and read-only', async () => {
    lookupTeamByShortId.mockResolvedValue({ teamId: 'uuid-4', shortId: 'REN-4821', name: 'The Renegades', division: 'Bristol Division 2' })

    render(<CloudConnectPage onComplete={vi.fn()} joinShortId="REN-4821" />)

    const idField = screen.getByLabelText(/team id/i)
    expect(idField).toHaveValue('REN-4821')
    expect(idField).toHaveAttribute('readonly')
    expect(screen.queryByRole('button', { name: /create a new team/i })).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByText(/the renegades/i)).toBeInTheDocument())
  })

  it('looks the team up on mount without waiting for a blur', async () => {
    lookupTeamByShortId.mockResolvedValue({ teamId: 'uuid-4', shortId: 'REN-4821', name: 'The Renegades', division: 'Bristol Division 2' })

    render(<CloudConnectPage onComplete={vi.fn()} joinShortId="REN-4821" />)

    await waitFor(() => expect(lookupTeamByShortId).toHaveBeenCalledWith('REN-4821'))
  })

  it('works with no local team config at all (onboarding was skipped)', async () => {
    localStorage.clear()
    lookupTeamByShortId.mockResolvedValue({ teamId: 'uuid-4', shortId: 'REN-4821', name: 'The Renegades', division: 'Bristol Division 2' })

    render(<CloudConnectPage onComplete={vi.fn()} joinShortId="REN-4821" />)

    expect(screen.getByLabelText(/team id/i)).toHaveValue('REN-4821')
  })
})

describe('CloudConnectPage failed lookup on the invite-link path', () => {
  it('never strands the user with zero enabled controls when the lookup fails', async () => {
    lookupTeamByShortId.mockRejectedValue(new Error('Team not found — check the link.'))

    render(<CloudConnectPage onComplete={vi.fn()} joinShortId="REN-4821" />)

    await waitFor(() => expect(screen.getByText(/team not found/i)).toBeInTheDocument())
    const enabledButtons = screen.getAllByRole('button').filter(btn => !btn.disabled)
    expect(enabledButtons.length).toBeGreaterThan(0)
  })

  it('"Set up manually" returns to the chooser', async () => {
    lookupTeamByShortId.mockRejectedValue(new Error('Team not found — check the link.'))

    render(<CloudConnectPage onComplete={vi.fn()} joinShortId="REN-4821" />)

    await waitFor(() => expect(screen.getByText(/team not found/i)).toBeInTheDocument())
    await userEvent.click(screen.getByRole('button', { name: /set up manually/i }))

    expect(screen.getByText(/set up cloud sync/i)).toBeInTheDocument()
  })

  it('makes the Team ID field editable again after dismissing the link', async () => {
    lookupTeamByShortId.mockRejectedValue(new Error('Team not found — check the link.'))

    render(<CloudConnectPage onComplete={vi.fn()} joinShortId="REN-4821" />)

    await waitFor(() => expect(screen.getByText(/team not found/i)).toBeInTheDocument())
    await userEvent.click(screen.getByRole('button', { name: /set up manually/i }))
    await userEvent.click(screen.getByRole('button', { name: /join an existing team/i }))

    expect(screen.getByLabelText(/team id/i)).not.toHaveAttribute('readonly')
  })

  it('"Try again" re-runs the lookup and shows the team once it succeeds', async () => {
    lookupTeamByShortId.mockRejectedValueOnce(new Error('Team not found — check the link.'))

    render(<CloudConnectPage onComplete={vi.fn()} joinShortId="REN-4821" />)

    await waitFor(() => expect(screen.getByText(/team not found/i)).toBeInTheDocument())

    lookupTeamByShortId.mockResolvedValueOnce({ teamId: 'uuid-9', shortId: 'REN-4821', name: 'The Renegades', division: 'Bristol Division 2' })
    await userEvent.click(screen.getByRole('button', { name: /try again/i }))

    await waitFor(() => expect(screen.getByText(/the renegades/i)).toBeInTheDocument())
    expect(lookupTeamByShortId).toHaveBeenCalledTimes(2)
  })

  // The escape hatch is for a failed *lookup*. Once the team is resolved, a wrong
  // PIN is the error on screen, and offering to retry the lookup or bail to manual
  // setup would both be the wrong advice — "Set up manually" would throw away a
  // team we already found.
  it('does not offer the escape hatch when the team resolved and only the PIN was wrong', async () => {
    lookupTeamByShortId.mockResolvedValue({ teamId: 'uuid-9', shortId: 'REN-4821', name: 'The Renegades', division: 'Bristol Division 2' })
    loadTeamByShortId.mockRejectedValue(new Error('Wrong PIN.'))

    render(<CloudConnectPage onComplete={vi.fn()} joinShortId="REN-4821" />)
    await waitFor(() => expect(screen.getByLabelText(/^pin$/i)).toBeInTheDocument())

    await userEvent.type(screen.getByLabelText(/^pin$/i), '9999')
    await userEvent.click(screen.getByRole('button', { name: /join team/i }))

    await waitFor(() => expect(screen.getByText(/wrong pin/i)).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: /try again/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /set up manually/i })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /join team/i })).toBeInTheDocument()
  })
})

// Renders in join-link mode and waits for the lookup to reveal the PIN field
async function renderJoinedByLink() {
  render(<CloudConnectPage onComplete={vi.fn()} joinShortId="REN-4821" />)
  await waitFor(() => expect(screen.getByLabelText(/^pin$/i)).toBeInTheDocument())
}

describe('CloudConnectPage join writes', () => {
  it('takes the team name and division from the cloud, not from local config', async () => {
    loadTeamByShortId.mockResolvedValue({ teamId: 'uuid-5', shortId: 'REN-4821', name: 'The Renegades', division: 'Bristol Division 2' })
    lookupTeamByShortId.mockResolvedValue({ teamId: 'uuid-5', shortId: 'REN-4821', name: 'The Renegades', division: 'Bristol Division 2' })

    await renderJoinedByLink()
    await userEvent.type(screen.getByLabelText(/^pin$/i), '1234')
    await userEvent.click(screen.getByRole('button', { name: /join team/i }))

    await waitFor(() => expect(getTeamConfig().teamId).toBe('uuid-5'))
    // 'Test FC' / 'Bristol Div 2' is what beforeEach put in local config
    expect(getTeamConfig().name).toBe('The Renegades')
    expect(getTeamConfig().division).toBe('Bristol Division 2')
  })

  it('marks setup complete so a link arrival never falls back to onboarding', async () => {
    localStorage.clear()
    loadTeamByShortId.mockResolvedValue({ teamId: 'uuid-5', shortId: 'REN-4821', name: 'The Renegades', division: 'Bristol Division 2' })
    lookupTeamByShortId.mockResolvedValue({ teamId: 'uuid-5', shortId: 'REN-4821', name: 'The Renegades', division: 'Bristol Division 2' })

    await renderJoinedByLink()
    await userEvent.type(screen.getByLabelText(/^pin$/i), '1234')
    await userEvent.click(screen.getByRole('button', { name: /join team/i }))

    await waitFor(() => expect(getTeamConfig().setupComplete).toBe(true))
  })

  it('stores the verified PIN locally instead of leaving the 1234 default', async () => {
    loadTeamByShortId.mockResolvedValue({ teamId: 'uuid-5', shortId: 'REN-4821', name: 'The Renegades', division: 'Bristol Division 2' })
    lookupTeamByShortId.mockResolvedValue({ teamId: 'uuid-5', shortId: 'REN-4821', name: 'The Renegades', division: 'Bristol Division 2' })

    expect(getPin()).toBe('1234') // storage.js default

    await renderJoinedByLink()
    await userEvent.type(screen.getByLabelText(/^pin$/i), '8675')
    await userEvent.click(screen.getByRole('button', { name: /join team/i }))

    await waitFor(() => expect(getPin()).toBe('8675'))
  })

  it('does not store the PIN when the join fails', async () => {
    lookupTeamByShortId.mockResolvedValue({ teamId: 'uuid-5', shortId: 'REN-4821', name: 'The Renegades', division: 'Bristol Division 2' })
    loadTeamByShortId.mockRejectedValue(new Error('Wrong PIN.'))

    await renderJoinedByLink()
    await userEvent.type(screen.getByLabelText(/^pin$/i), '9999')
    await userEvent.click(screen.getByRole('button', { name: /join team/i }))

    await waitFor(() => expect(screen.getByText(/wrong pin/i)).toBeInTheDocument())
    expect(getPin()).toBe('1234')
  })
})
