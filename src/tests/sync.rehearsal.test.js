import { afterEach, beforeEach, expect, it, vi } from 'vitest'

// The mock is the only available transport, including after module resets.
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => { throw new Error('Unexpected live client') },
}))

const team = 'practice'
const oldGame = { id: 'old', homeScore: 3, awayScore: 2, atBats: [] }
const newGame = { id: 'new', homeScore: 9, awayScore: 4, atBats: [] }
let row, fault, client
let storage, sync, outbox

async function restart() {
  vi.resetModules()
  const { openStorage } = await import('../persistence')
  openStorage()
  storage = await import('../storage')
  sync = await import('../sync')
  outbox = await import('../outbox')
  sync._setClientForTesting(client)
}

beforeEach(async () => {
  localStorage.setItem('sft_team', JSON.stringify({ teamId: team }))
  fault = null
  row = { key: 'games', value: [oldGame], updated_at: '2025-01-01T00:00:00.123456Z' }
  client = {
    from(table) {
      if (table !== 'team_data') throw new Error('Unexpected table')
      return {
        select: () => ({ eq: async (field, id) => ({
          data: field === 'team_id' && id === team ? [structuredClone(row)] : [],
        }) }),
        update: payload => ({
          match: filter => ({
            async select() {
              if (fault === 'offline') throw new Error('Simulated offline')
              if (fault === 'busy') return { error: new Error('Simulated busy') }
              if (filter.key !== row.key || filter.team_id !== team ||
                  filter.updated_at !== row.updated_at) return { data: [] }
              row = { ...row, ...structuredClone(payload) }
              if (fault === 'lost response') throw new Error('Simulated response loss')
              return { data: [{ updated_at: row.updated_at }] }
            },
          }),
        }),
      }
    },
  }
  await restart()
  await sync.pullAllData(team)
  expect(storage.getGames()).toEqual([oldGame])
})

afterEach(() => {
  sync._setClientForTesting(null)
  vi.restoreAllMocks()
})

it('retains an offline final score across restart, stale pull and server retry', async () => {
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {})
  storage.beginGame({ setup: { id: newGame.id }, gameState: { homeScore: 9 } })
  storage.finishGame(newGame)
  fault = 'offline'
  await sync.flushQueue()
  await restart()
  await sync.pullAllData(team)
  expect(storage.getActiveGame()).toBeNull()
  expect(storage.getGames()).toEqual([oldGame, newGame])
  fault = 'busy'
  await sync.flushQueue()
  expect(warning).toHaveBeenCalledTimes(2)
  expect(row.value).toEqual([oldGame])
  expect(outbox.getQueue()).toEqual(['sft_games'])
  fault = null
  await sync.flushQueue()
  await sync.flushQueue()
  expect(row.value).toEqual([oldGame, newGame])
  expect(outbox.getQueue()).toEqual([])
})

it('keeps the final deletion after a lost acknowledgement and restart', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  storage.deleteGame(oldGame.id)
  fault = 'lost response'
  await sync.flushQueue()
  expect(row.value).toEqual([])
  expect(outbox.getQueue()).toEqual(['sft_games'])
  await restart()
  fault = null
  await sync.pullAllData(team)
  expect(storage.getGames()).toEqual([])
  expect(outbox.getQueue()).toEqual([])
  expect(outbox.getConflicts()).toEqual([])
})

it('merges changes to distinct games after another scorer saves after the last pull', async () => {
  storage.saveGame(newGame)
  const other = { ...oldGame, homeScore: 7 }
  row = { ...row, value: [other], updated_at: '2025-01-01T00:00:00.123457Z' }
  await sync.flushQueue()
  expect(outbox.getConflicts()).toEqual(['sft_games'])
  await restart()
  await sync.pullAllData(team)
  await sync.flushQueue()
  expect(row.value).toEqual([other, newGame])
  expect(storage.getGames()).toEqual([other, newGame])
  expect(outbox.getConflicts()).toEqual([])
})

it('preserves and exports same-game divergent versions across restart', async () => {
  storage.saveGame({ ...oldGame, homeScore: 10 })
  const local = storage.getGames()
  const other = { ...oldGame, homeScore: 7 }
  row = { ...row, value: [other], updated_at: '2025-01-01T00:00:00.123457Z' }
  await sync.flushQueue()
  await restart()
  await sync.pullAllData(team)
  await sync.flushQueue()
  expect(row.value).toEqual([other])
  expect(storage.getGames()).toEqual(local)
  expect(outbox.getConflicts()).toEqual(['sft_games'])
  expect(sync.exportSyncConflicts(team).conflicts).toEqual([{
    key: 'sft_games', local,
    remote: { revision: row.updated_at, value: [other] },
    base: { revision: '2025-01-01T00:00:00.123456Z', value: [oldGame] },
  }])
})


async function sameGameConflict() {
  const device = { ...oldGame, homeScore: 10 }
  const cloud = { ...oldGame, homeScore: 7 }
  storage.saveGame(device)
  row = { ...row, value: [cloud], updated_at: '2025-01-01T00:00:00.123457Z' }
  await sync.pullAllData(team)
  const details = sync.getGameConflictDetails(team)
  expect(details.conflicts).toEqual([{ id: oldGame.id, base: oldGame, local: device, remote: cloud }])
  return { device, cloud, details }
}

it.each(['local', 'remote'])('archives both original versions when explicitly keeping %s', async choice => {
  const { device, cloud } = await sameGameConflict()
  storage.saveGame(newGame)
  const details = sync.getGameConflictDetails(team)
  expect(details.conflicts).toHaveLength(1)
  await sync.resolveGameConflict(team, details, { [oldGame.id]: choice })
  expect(outbox.getConflicts()).toEqual([])
  await restart()
  const expected = [choice === 'local' ? device : cloud, newGame]
  expect(storage.getGames()).toEqual(expected)
  expect(sync.exportSyncConflicts(team).recoveries[0]).toMatchObject({
    local: [device, newGame], remote: { value: [cloud] }, base: { value: [oldGame] },
    choices: { [oldGame.id]: choice },
  })
  await sync.flushQueue()
  expect(row.value).toEqual(expected)
  expect(outbox.getQueue()).toEqual([])
})

it('requires a choice for each conflict and refuses a changed server revision', async () => {
  const { details, device } = await sameGameConflict()
  await expect(sync.resolveGameConflict(team, details, {})).rejects.toThrow('every conflicting game')
  row = { ...row, value: [{ ...oldGame, homeScore: 12 }], updated_at: '2025-01-01T00:00:00.123458Z' }
  await expect(sync.resolveGameConflict(team, details, { [oldGame.id]: 'remote' })).rejects.toThrow('conflict changed')
  expect(storage.getGames()).toEqual([device])
  expect(outbox.getConflicts()).toEqual(['sft_games'])
  expect(sync.exportSyncConflicts(team).recoveries).toEqual([])
})

it('refuses a local edit made while the chosen resolution is validating', async () => {
  const { details, device } = await sameGameConflict()
  const originalFrom = client.from
  client.from = table => {
    const original = originalFrom(table)
    return {
      ...original,
      select: () => ({ eq: async () => {
        storage.saveGame(newGame)
        return { data: [structuredClone(row)] }
      } }),
    }
  }
  await expect(sync.resolveGameConflict(team, details, { [oldGame.id]: 'remote' })).rejects.toThrow('conflict changed')
  expect(storage.getGames()).toEqual([device, newGame])
  expect(sync.exportSyncConflicts(team).recoveries).toEqual([])
  expect(outbox.getConflicts()).toEqual(['sft_games'])
})

it('will not resolve or expose another team’s conflict after a device team switch', async () => {
  const { details, device } = await sameGameConflict()
  const originalFrom = client.from
  client.from = table => {
    const original = originalFrom(table)
    return {
      ...original,
      select: () => ({ eq: async () => {
        localStorage.setItem('sft_team', JSON.stringify({ teamId: 'other-team' }))
        localStorage.setItem('sft_games', JSON.stringify([newGame]))
        return { data: [structuredClone(row)] }
      } }),
    }
  }
  await expect(sync.resolveGameConflict(team, details, { [oldGame.id]: 'remote' })).rejects.toThrow('conflict changed')
  expect(storage.getGames()).toEqual([newGame])
  expect(sync.getGameConflictDetails(team)).toBeNull()
  expect(outbox.getRecoveryCount(team)).toEqual(0)
  expect(() => sync.exportSyncConflicts(team)).toThrow('selected team changed')
  expect(outbox.pending(team, 'sft_games').value).toEqual([device])
  expect(sync.exportSyncConflicts('other-team').recoveries).toEqual([])
})
