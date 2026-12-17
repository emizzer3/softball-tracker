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

it('keeps both copies when another scorer saves after the last pull', async () => {
  storage.saveGame(newGame)
  const other = { ...oldGame, homeScore: 7 }
  row = { ...row, value: [other], updated_at: '2025-01-01T00:00:00.123457Z' }
  await sync.flushQueue()
  expect(outbox.getConflicts()).toEqual(['sft_games'])
  await restart()
  await sync.pullAllData(team)
  await sync.flushQueue()
  expect(row.value).toEqual([other])
  expect(storage.getGames()).toEqual([oldGame, newGame])
  expect(outbox.getConflicts()).toEqual(['sft_games'])
})
