import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from '../App'
import { setPin, setTeamConfig } from '../storage'
import { listMemberships, teamSession } from '../teamAccess'

vi.mock('../teamAccess', () => ({
  teamAuthEnabled: true,
  teamSession: vi.fn(),
  listMemberships: vi.fn(),
}))

vi.mock('../sync', () => ({
  loadViewerData: vi.fn().mockResolvedValue({ teamName: 'Sandbox' }),
  getGameConflictDetails: vi.fn(),
  resolveGameConflict: vi.fn(),
  exportSyncConflicts: vi.fn(),
  pullAllData: vi.fn().mockResolvedValue(undefined),
  pushKey: vi.fn().mockResolvedValue(undefined),
  flushQueue: vi.fn().mockResolvedValue(undefined),
}))

const account = { id: 'test-account' }
const cloudTeam = { name: 'Sandbox', teamId: 'test-team', setupComplete: true, cloudUserId: account.id }
let online

beforeEach(() => {
  teamSession.mockReset()
  listMemberships.mockReset()
  online = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(true)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

async function mainNavigation() {
  return within(await screen.findByRole('navigation', { name: 'Main' }))
}

function restoreCloudTeam(role) {
  const team = { ...cloudTeam, role }
  setTeamConfig(team)
  teamSession.mockResolvedValue(account)
  listMemberships.mockResolvedValue([team])
}

it.each(['owner', 'manager'])('opens Admin without a PIN for a cloud %s', async role => {
  restoreCloudTeam(role)
  render(<App />)

  fireEvent.click((await mainNavigation()).getByRole('button', { name: 'Team' }))

  expect(screen.getByRole('heading', { name: 'Admin', exact: true })).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Admin Access' })).not.toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Change PIN' })).not.toBeInTheDocument()
  if (role === 'owner') {
    expect(screen.getByRole('button', { name: 'Save access' })).toBeInTheDocument()
  } else {
    expect(screen.queryByRole('button', { name: 'Save access' })).not.toBeInTheDocument()
  }
})

it('keeps Admin available offline for a previously authorised owner', async () => {
  restoreCloudTeam('owner')
  online.mockReturnValue(false)
  localStorage.setItem('sft_cloud_device_access', account.id)
  render(<App />)

  fireEvent.click((await mainNavigation()).getByRole('button', { name: 'Team' }))

  expect(screen.getByRole('heading', { name: 'Admin', exact: true })).toBeInTheDocument()
  expect(teamSession).not.toHaveBeenCalled()
})

it('keeps scoring available to scorers without opening Admin', async () => {
  restoreCloudTeam('scorer')
  render(<App />)

  const nav = await mainNavigation()
  expect(nav.getByRole('button', { name: 'Score' })).toBeInTheDocument()
  expect(nav.queryByRole('button', { name: 'Team' })).not.toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Admin', exact: true })).not.toBeInTheDocument()
})

it('keeps viewers in the read-only view', async () => {
  restoreCloudTeam('viewer')
  render(<App />)

  fireEvent.click(await screen.findByRole('button', { name: /Sandbox · viewer/ }))

  expect(await screen.findByText('Read-only view')).toBeInTheDocument()
  expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Admin', exact: true })).not.toBeInTheDocument()
})

it('does not restore cloud Admin for a signed-out owner', async () => {
  setTeamConfig({ ...cloudTeam, role: 'owner' })
  teamSession.mockResolvedValue(null)
  render(<App />)

  expect(await screen.findByRole('heading', { name: 'Team sign-in' })).toBeInTheDocument()
  expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument()
})

it('still checks the PIN for a device-only team', async () => {
  setTeamConfig({ ...cloudTeam, teamId: 'local' })
  teamSession.mockResolvedValue(null)
  setPin('6208')
  render(<App />)

  fireEvent.click((await mainNavigation()).getByRole('button', { name: 'Team' }))
  expect(screen.getByRole('heading', { name: 'Admin Access' })).toBeInTheDocument()
  const pinInput = screen.getByPlaceholderText('••••')
  fireEvent.change(pinInput, { target: { value: '0000' } })
  fireEvent.click(screen.getByRole('button', { name: 'Unlock' }))
  expect(screen.getByText('Wrong PIN')).toBeInTheDocument()

  fireEvent.change(pinInput, { target: { value: '6208' } })
  fireEvent.click(screen.getByRole('button', { name: 'Unlock' }))
  expect(screen.getByRole('heading', { name: 'Admin', exact: true })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Change PIN' })).toBeInTheDocument()
})

it('resumes cached scoring when a membership fetch fails despite an online browser', async () => {
  restoreCloudTeam('scorer')
  localStorage.setItem('sft_cloud_device_access', account.id)
  listMemberships.mockRejectedValue(new TypeError('Failed to fetch'))
  render(<App />)

  expect((await mainNavigation()).getByRole('button', { name: 'Score' })).toBeInTheDocument()
  expect(localStorage.getItem('sft_cloud_device_access')).toBe(account.id)
})

it.each(['viewer', null])('clears cached scoring on a confirmed %s membership', async role => {
  restoreCloudTeam('owner')
  localStorage.setItem('sft_cloud_device_access', account.id)
  listMemberships.mockResolvedValue(role ? [{ ...cloudTeam, role }] : [])
  const first = render(<App />)
  await screen.findByRole('heading', { name: 'Team sign-in' })
  expect(localStorage.getItem('sft_cloud_device_access')).toBeNull()
  expect(JSON.parse(localStorage.getItem('sft_team')).role).toBe(role)
  first.unmount()
  online.mockReturnValue(false)
  render(<App />)
  await screen.findByRole('heading', { name: 'Team sign-in' })
  expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument()
})

it('persists an owner-to-scorer role change for subsequent offline startup', async () => {
  restoreCloudTeam('owner')
  localStorage.setItem('sft_cloud_device_access', account.id)
  listMemberships.mockResolvedValue([{ ...cloudTeam, role: 'scorer' }])
  const first = render(<App />)
  expect((await mainNavigation()).queryByRole('button', { name: 'Team' })).not.toBeInTheDocument()
  expect(JSON.parse(localStorage.getItem('sft_team')).role).toBe('scorer')
  first.unmount()
  online.mockReturnValue(false)
  render(<App />)
  expect((await mainNavigation()).queryByRole('button', { name: 'Team' })).not.toBeInTheDocument()
})

it('invalidates the cached grant on a confirmed permission denial', async () => {
  restoreCloudTeam('owner')
  localStorage.setItem('sft_cloud_device_access', account.id)
  listMemberships.mockRejectedValue({ code: '42501', message: 'permission denied' })
  render(<App />)
  await screen.findByRole('heading', { name: 'Team sign-in' })
  expect(localStorage.getItem('sft_cloud_device_access')).toBeNull()
  expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument()
})
