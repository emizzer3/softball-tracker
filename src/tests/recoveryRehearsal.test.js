import { expect, it, vi } from 'vitest'
import { exportAllData, importAllData } from '../backup'
import { pending } from '../outbox'
import { openStorage } from '../persistence'
import { createActiveGame, restoreGame, score } from '../scoring'
import {
  beginGame, computeSeasonStats, finishGame, getActiveGame, getGames,
  getRoster, getSeasonRecord, getTeamConfig, setActiveGame,
} from '../storage'

const team = { name: 'Synthetic Away', teamId: 'fixture-team', setupComplete: true }
const roster = [
  { id: 14, name: 'Player A', type: 'BBH', active: true },
  { id: 'p-02', name: 'Player B', type: 'SBH', active: true },
]
const setup = {
  away: team.name, home: 'Synthetic Home', weAreHome: false, innings: 7,
  battingOrder: roster.map(p => p.name), roster, playerPositions: {}, fieldingLineup: {},
}
const games = [
  {
    ...setup, id: 101, date: '2024-08-14', result: 'W', awayScore: 1, homeScore: 0,
    playLog: [], legacyNotes: 'retain additional fields',
    atBats: [{ id: 17, batter: 'Player A', outcome: 'HR', rbi: 1, inning: 1, half: 'top' }],
  },
  {
    ...setup, id: 'g-2025', date: '2025-06-21', result: 'L', awayScore: 0, homeScore: 1,
    playLog: [{ type: 'putout', fielder: 'Player B', inning: 1, half: 'bottom' }],
    atBats: [{ id: 31, batter: 'Player B', outcome: 'K', inning: 1, half: 'top' }],
  },
]
const legacy = {
  version: 1, teamConfig: team, roster, games, division: 'Mixed',
  teams: [setup.home], tournaments: ['Test Cup'],
  schedule: [{ id: 22, date: '2026-07-01', opponent: setup.home }],
}
const serialise = value => JSON.parse(JSON.stringify(value))
const seed = (key, value) => localStorage.setItem(key, JSON.stringify(value))

function checkHistory() {
  expect(getGames().slice(0, 2)).toStrictEqual(games)
  expect(getRoster()).toStrictEqual(roster)
  expect(getTeamConfig()).toStrictEqual(team)
  const season = year => computeSeasonStats(getGames().filter(game => game.date.startsWith(year)))
  expect(season('2024')).toMatchObject([{ name: 'Player A', G: 1, HR: 1, RBI: 1, W: 1 }])
  expect(season('2025')).toMatchObject([{ name: 'Player B', G: 1, K: 1, PO: 1, L: 1 }])
}

it('upgrades unversioned storage and reopens its two-season pending save without changing IDs', () => {
  seed('sft_team', team)
  seed('sft_games', games)
  seed('sft_roster', roster)
  seed('sft_sync_queue', ['sft_games'])
  openStorage()
  expect(localStorage.getItem('sft_storage_version')).toBe('2')
  const item = pending(team.teamId, 'sft_games')
  expect(item.value).toStrictEqual(games)
  openStorage()
  expect(pending(team.teamId, 'sft_games')).toStrictEqual(item)
  checkHistory()
})

it('imports v1, recovers a seven-inning offline game from v2 and finishes exactly once', () => {
  const network = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  try {
    seed('sft_team', team)
    openStorage()
    importAllData(serialise(legacy))
    checkHistory()
    const historicalStats = computeSeasonStats()
    let active = createActiveGame({ ...setup, id: 'g-2026', date: '2026-07-01' })
    beginGame(active)
    function play(action) {
      active = score(active, action)
      setActiveGame(active)
    }
    const hit = code => play({ type: 'outcome', id: active.gameState.atBats.length + 1, code })
    for (let inning = 1; inning <= 7; inning++) {
      expect(active.gameState).toMatchObject({ inning, half: 'top', done: false })
      if (inning === 4) {
        hit('1B')
        play({ type: 'ball' })
        const archive = serialise(exportAllData())
        expect(archive).toMatchObject({
          ...legacy, version: 2, activeGame: serialise(active),
          teamConfig: { name: team.name, teamId: team.teamId },
        })
        // Simulate a second, empty test installation already linked to the same team.
        localStorage.clear()
        seed('sft_team', team)
        openStorage()
        importAllData(archive)
        openStorage()
        const saved = getActiveGame()
        expect(saved).toStrictEqual(serialise(active))
        active = restoreGame(saved.setup, saved)
        expect(active.gameState).toMatchObject({ bases: [true, false, false], balls: 1 })
        expect(computeSeasonStats()).toStrictEqual(historicalStats)
        hit('HR')
      }
      for (let i = 0; i < 3; i++) hit('K')
      for (let i = 0; i < 3; i++) play({ type: 'out' })
    }
    expect(active.gameState).toMatchObject({ done: true, awayScore: 2, homeScore: 0 })
    expect(active.gameState.inningScores[3]).toEqual({ away: 2, home: 0 })
    const { atBats, playLog, fieldingLog, inningScores, awayScore, homeScore } = active.gameState
    const completed = { ...active.setup, atBats, playLog, fieldingLog, inningScores, awayScore, homeScore, result: 'W' }
    finishGame(completed)
    openStorage()
    expect(getActiveGame()).toBeNull()
    expect(getGames()).toStrictEqual([...games, completed])
    expect(getSeasonRecord()).toEqual({ W: 2, L: 1, D: 0 })
    expect(pending(team.teamId, 'sft_games').value).toStrictEqual(getGames())
    expect(computeSeasonStats([getGames()[2]])).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'Player A', HR: 1, RBI: 2, K: 11 }),
      expect.objectContaining({ name: 'Player B', H: 1, K: 10 }),
    ]))
    checkHistory()
  } finally {
    network.mockRestore()
  }
})
