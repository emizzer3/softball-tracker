import { createActiveGame, score } from '../scoring'
import { expect, it } from 'vitest'
import { exportAllData, importAllData, previewImport, rollbackImport, hasRollback } from '../backup'

const roster = [
  { id: 1, name: 'A', type: 'BBH', active: true },
  { id: 2, name: 'B', type: 'SBH', active: true },
]
const legacy = { version: 1, roster, games: [] }
const save = (key, value) => localStorage.setItem(key, JSON.stringify(value))

it('previews a legacy backup without writing or clearing omitted collections', () => {
  save('sft_setup_drafts', { test: { innings: 6 } })
  expect(previewImport(legacy)).toMatchObject({ players: 2, games: 0, drafts: null })
  expect(localStorage.getItem('sft_roster')).toBeNull()
  importAllData(legacy)
  expect(exportAllData()).toMatchObject({ version: 2, roster, drafts: { test: { innings: 6 } } })
})

it('round trips active play and drafts, preserves identity and keeps a rollback copy', () => {
  const team = { name: 'Team', teamId: 'local', setupComplete: true }
  save('sft_team', team)
  save('sft_pin', 'kept')
  save('sft_sync_queue', ['sft_games'])
  const before = exportAllData()
  expect(JSON.stringify(before)).not.toContain('kept')
  expect(before).not.toHaveProperty('syncQueue')
  const start = createActiveGame({ innings: 7, roster, battingOrder: ['A', 'B'] })
  const activeGame = score(start, {
    type: 'sub', from: 'A', incoming: { name: 'Late arrival', type: 'BBH', active: true },
  })
  expect(activeGame.battingOrder).toEqual(['Late arrival', 'B'])
  const drafts = { next: { innings: 5 } }
  importAllData({ ...before, roster, activeGame, drafts, pin: 'ignored', syncQueue: [] })
  expect(exportAllData()).toMatchObject({ roster, activeGame, drafts })
  expect(JSON.parse(localStorage.getItem('sft_pin'))).toBe('kept')
  expect(JSON.parse(localStorage.getItem('sft_team'))).toEqual(team)
  expect(JSON.parse(localStorage.getItem('sft_sync_queue'))).toEqual(['sft_games'])
  expect(hasRollback()).toBe(true)
  expect(() => importAllData(legacy)).toThrow(/active game/)
  rollbackImport()
  expect(exportAllData()).toMatchObject({ roster: [], activeGame: null, drafts: {} })
  expect(hasRollback()).toBe(false)
})

it.each([
  { ...legacy, version: 17 },
  { ...legacy, roster: [roster[0], roster[0]] },
  { ...legacy, games: undefined },
  { ...legacy, games: [{ id: 1, date: '2025-01-01', atBats: 'broken' }] },
  { ...legacy, version: 2 },
])('rejects incomplete, duplicate or unsupported records before writing', data => {
  expect(() => importAllData(data)).toThrow()
  expect(hasRollback()).toBe(false)
  expect(localStorage.getItem('sft_roster')).toBeNull()
})

it('rejects cross-team and unidentified restores on connected devices', () => {
  save('sft_team', { name: 'Current', teamId: 'cloud' })
  expect(() => importAllData(legacy)).toThrow(/cloud team/)
  expect(() => importAllData({ ...legacy, teamConfig: { teamId: 'other' } })).toThrow(/cloud team/)
})

it('keeps games with historical unknown dates through preview, export and restore', () => {
  const games = [
    { id: 1, date: '', atBats: [] },
    { id: 2, atBats: [] },
    { id: 3, date: null, atBats: [] },
    { id: 4, date: '2025-04-03', atBats: [] },
  ]
  const data = { ...legacy, games }
  expect(previewImport(data).undatedGames).toBe(3)
  expect(localStorage.getItem('sft_games')).toBeNull()
  importAllData(data)
  const restored = exportAllData()
  expect(restored.games.map(game => game.date)).toEqual(['', '', '', '2025-04-03'])
  expect(previewImport(restored).undatedGames).toBe(3)
  importAllData(restored)
  expect(exportAllData().games).toEqual(restored.games)
})

it.each([
  ['roster', {}], ['roster', [null]], ['battingOrder', {}],
  ['battingOrder', [null]], ['inningScores', {}], ['date', '2025-02-30'],
  ['fieldingLog', []], ['atBats', [{ batter: {}, outcome: '1B' }]],
])('rejects an invalid nested game field %s with record and field information', (field, value) => {
  const games = [{ id: 'bad-game', date: '2025-01-01', atBats: [], [field]: value }]
  const data = { ...legacy, games }
  expect(() => previewImport(data)).toThrow('Invalid game bad-game: ' + field)
  expect(() => importAllData(data)).toThrow('Invalid game bad-game: ' + field)
  expect(localStorage.getItem('sft_games')).toBeNull()
})

it('preserves historical players who share a name as separate records', () => {
  const duplicates = [roster[0], { ...roster[1], name: roster[0].name }]
  const games = [{ id: 'historical', date: '2025-02-01', roster: duplicates, atBats: [] }]
  importAllData({ ...legacy, roster: duplicates, games })
  expect(exportAllData()).toMatchObject({ roster: duplicates, games })
})
