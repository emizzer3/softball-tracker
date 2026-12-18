import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import SyncRecovery from '../components/SyncRecovery'
import { exportSyncConflicts, getGameConflictDetails, resolveGameConflict, pullAllData, flushQueue } from '../sync'

vi.mock('../sync', () => ({
  exportSyncConflicts: vi.fn(),
  getGameConflictDetails: vi.fn(),
  resolveGameConflict: vi.fn(),
  pullAllData: vi.fn(),
  flushQueue: vi.fn(),
}))

const teamId = 'team-1'
const firstLocal = { id: 'g1', home: 'A', away: 'B', homeScore: 4, awayScore: 3 }
const firstRemote = { ...firstLocal, homeScore: 7 }
const secondLocal = { ...firstLocal, id: 'g2' }
const details = {
  teamId, snapshotId: 'snapshot-1', remoteRevision: 'rev-1',
  conflicts: [
    { id: 'g1', local: firstLocal, remote: firstRemote },
    { id: 'g2', local: secondLocal, remote: null },
  ],
}

beforeEach(() => {
  vi.resetAllMocks()
  pullAllData.mockResolvedValue(undefined)
  getGameConflictDetails.mockReturnValue(details)
  resolveGameConflict.mockResolvedValue({})
  flushQueue.mockResolvedValue(undefined)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('requires a choice for every conflicting game before keeping selected versions', async () => {
  const onChange = vi.fn()
  render(<SyncRecovery teamId={teamId} conflicts={['sft_games']} onChange={onChange} />)
  fireEvent.click(screen.getByRole('button', { name: 'Compare game versions' }))
  const games = await screen.findAllByRole('group', { name: 'Conflicting game' })
  expect(games).toHaveLength(2)
  expect(screen.getByText('Deleted from this version')).toBeInTheDocument()
  const apply = screen.getByRole('button', { name: 'Keep selected versions' })
  expect(apply).toBeDisabled()
  fireEvent.click(within(games[0]).getByRole('radio', { name: /This device/ }))
  expect(apply).toBeDisabled()
  fireEvent.click(within(games[1]).getByRole('radio', { name: /Cloud copy/ }))
  expect(apply).toBeEnabled()
  fireEvent.click(apply)
  await screen.findByText('Both versions were archived. Your selected games are saved on this device.')
  expect(pullAllData).toHaveBeenCalledWith(teamId)
  expect(resolveGameConflict).toHaveBeenCalledWith(teamId, details, { g1: 'local', g2: 'remote' })
  expect(flushQueue).toHaveBeenCalledOnce()
  expect(onChange).toHaveBeenCalledTimes(2)
  expect(screen.queryByRole('button', { name: 'Keep selected versions' })).not.toBeInTheDocument()
})

it('exports archived versions after the conflict has been resolved', async () => {
  const recovery = {
    teamId, conflicts: [], recoveries: [{ local: [firstLocal], remote: { value: [firstRemote] } }],
  }
  exportSyncConflicts.mockReturnValue(recovery)
  const createObjectURL = vi.fn(() => 'blob:recovery')
  vi.stubGlobal('URL', { createObjectURL, revokeObjectURL: vi.fn() })
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  render(<SyncRecovery teamId={teamId} conflicts={[]} onChange={vi.fn()} />)
  expect(screen.getByRole('heading', { name: 'Archived game recovery' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Export recovery data' }))
  expect(exportSyncConflicts).toHaveBeenCalledWith(teamId)
  expect(click).toHaveBeenCalledOnce()
  const blob = createObjectURL.mock.calls[0][0]
  const reader = new FileReader()
  reader.readAsText(blob)
  await waitFor(() => expect(reader.readyState).toBe(FileReader.DONE))
  expect(JSON.parse(reader.result)).toEqual(recovery)
})
