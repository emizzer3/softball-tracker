import { beforeEach, expect, it, vi } from 'vitest'
import { getQueue, getConflicts, pending, queueWrite } from '../outbox'
import { _setClientForTesting, flushQueue, pullAllData, pushKey } from '../sync'

const selectTeam = teamId => localStorage.setItem('sft_team', JSON.stringify({ teamId }))
const save = value => {
  queueWrite('sft_games', value, 'A')
  localStorage.setItem('sft_games', JSON.stringify(value))
}
const read = () => JSON.parse(localStorage.getItem('sft_games'))
const fixture = [{ id: 'g1' }]
const table = {
  select: vi.fn(),
  upsert: vi.fn(),
  update: vi.fn(),
}
function remote(value, updated_at = 'v1') {
  table.select.mockReturnValue({ eq: async () => ({ data: [
    { key: 'games', value, updated_at },
    { key: 'active_game', value: { id: 'foreign' } },
  ] }) })
}
beforeEach(() => {
  vi.resetAllMocks()
  selectTeam('A')
  _setClientForTesting({ from: () => table })
})

it('protects pending deletions and ignores cloud active games', async () => {
  remote(fixture)
  await pullAllData('A')
  save([])
  await pullAllData('A')
  expect(read()).toEqual([])
  expect(localStorage.getItem('sft_active_game')).toBeNull()
  const match = vi.fn(() => ({ select: async () => ({ data: [{ updated_at: 'v2' }] }) }))
  table.update.mockReturnValue({ match })
  await flushQueue()
  expect(match).toHaveBeenCalledWith({ team_id: 'A', key: 'games', updated_at: 'v1' })
  expect(table.update.mock.calls[0][0].value).toEqual([])
  expect(getQueue()).toEqual([])
})

it('merges disjoint additions using an empty common ancestor', async () => {
  remote([])
  await pullAllData('A')
  save(fixture)
  remote([{ id: 'other' }], 'v2')
  await pullAllData('A')
  expect(read()).toEqual([{ id: 'other' }, ...fixture])
  expect(pending('A', 'sft_games').value).toEqual(read())
  expect(getConflicts()).toEqual([])
  const match = vi.fn(() => ({ select: async () => ({ data: [{ updated_at: 'v3' }] }) }))
  table.update.mockReturnValue({ match })
  await flushQueue()
  expect(match).toHaveBeenCalledWith({ team_id: 'A', key: 'games', updated_at: 'v2' })
  expect(getQueue()).toEqual([])
})

it('does not acknowledge a newer snapshot while the previous request is pending', async () => {
  save(fixture)
  table.upsert.mockReturnValue({ select: async () => {
    save([])
    return { data: [{ updated_at: 'v1' }] }
  } })
  await flushQueue()
  expect(pending('A', 'sft_games').value).toEqual([])
})

it('does not send one team’s pending data while another team is selected', async () => {
  save(fixture)
  selectTeam('B')
  await flushQueue()
  expect(table.upsert).not.toHaveBeenCalled()
  expect(getQueue('A')).toEqual(['sft_games'])
  expect(getQueue()).toEqual([])
})

it('rolls back a synchronous queue write if the local commit fails', () => {
  save(fixture)
  const rollback = queueWrite('sft_games', [], 'A')
  rollback()
  expect(pending('A', 'sft_games').value).toEqual(fixture)
})

it('retains snapshots through a network exception and conditional insert collision', async () => {
  save(fixture)
  table.upsert.mockReturnValueOnce({ select: async () => { throw new Error('offline') } })
    .mockReturnValueOnce({ select: async () => ({ data: [] }) })
  await pushKey('sft_games')
  expect(getQueue()).toEqual(['sft_games'])
  await flushQueue()
  expect(getConflicts()).toEqual(['sft_games'])
})

it('does not apply stale pulls when the selected team changes mid-request', async () => {
  table.select.mockReturnValue({ eq: async () => {
    selectTeam('B')
    return { data: [{ key: 'games', value: fixture }] }
  } })
  await pullAllData('A')
  expect(read()).toBeNull()
})

it('ignores stale pulls after a newer revision is saved by another tab', async () => {
  table.select.mockReturnValue({ eq: async () => {
    localStorage.setItem('sft_sync_revisions', JSON.stringify({ A: { sft_games: 'v2' } }))
    localStorage.setItem('sft_games', JSON.stringify(fixture))
    return { data: [{ key: 'games', value: [], updated_at: 'v1' }] }
  } })
  await pullAllData('A')
  expect(read()).toEqual(fixture)
})

it('keeps old team data isolated including drafts on a confirmed switch', async () => {
  localStorage.setItem('sft_games', JSON.stringify(fixture))
  localStorage.setItem('sft_setup_drafts', JSON.stringify({ default: { date: '2025-06-20' } }))
  table.select.mockReturnValue({ eq: async () => ({ data: [] }) })
  await pullAllData('B', { config: { teamId: 'B' }, pin: '0000' })
  expect(JSON.parse(localStorage.getItem('sft_team')).teamId).toBe('B')
  expect(read()).toBeNull()
  expect(localStorage.getItem('sft_setup_drafts')).toBeNull()
  const keys = Object.keys(localStorage.data || localStorage)
  const saved = keys.find(key => key.startsWith('sft_previous_team_'))
  expect(JSON.parse(localStorage.getItem(saved)).sft_games).toEqual(fixture)
})

it('keeps a competing deletion and edit available to both devices', async () => {
  remote(fixture)
  await pullAllData('A')
  save([])
  const edited = [{ id: 'g1', homeScore: 7 }]
  remote(edited, 'v2')
  await pullAllData('A')
  await flushQueue()
  expect(read()).toEqual([])
  expect(getConflicts()).toEqual(['sft_games'])
  expect(pending('A', 'sft_games').remote.value).toEqual(edited)
  expect(table.update).not.toHaveBeenCalled()
})

it('does not guess a merge when an older device lacked a common game snapshot', async () => {
  save(fixture)
  remote([{ id: 'other' }], 'v2')
  await pullAllData('A')
  expect(read()).toEqual(fixture)
  expect(getConflicts()).toEqual(['sft_games'])
  expect(pending('A', 'sft_games').remote.value).toEqual([{ id: 'other' }])
})

it.each([
  { games: [null] },
  { games: [{ id: 'g1', roster: {} }] },
  { games: [{ id: 'g1', atBats: [null] }] },
  { games: [{ id: 1 }, { id: '1' }] },
])('rejects malformed remote games before changing local scores (%j)', async ({ games: malformed }) => {
  remote(fixture)
  await pullAllData('A')
  remote(malformed, 'v2')
  await expect(pullAllData('A')).rejects.toThrow('Invalid team data')
  expect(read()).toEqual(fixture)
})

it('reconciles older numeric game IDs without converting the stored game ID', async () => {
  const original = { id: 1, homeScore: 2 }
  remote([original])
  await pullAllData('A')
  save([original, { id: 2, homeScore: 3 }])
  remote([{ ...original, homeScore: 4 }], 'v2')
  await pullAllData('A')
  expect(read()).toEqual([{ ...original, homeScore: 4 }, { id: 2, homeScore: 3 }])
  expect(getConflicts()).toEqual([])
})
