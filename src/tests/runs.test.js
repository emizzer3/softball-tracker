import { expect, it } from 'vitest'
import { runSummary } from '../runs'
import { computeGameStats, computePlayerGameLog, computeSeasonStats } from '../storage'

it('preserves the historical game and distinguishes inferred and unassigned runs in shared statistics', () => {
  const game = {
    id: '1', weAreHome: false, battingOrder: ['A','B'],
    inningScores: [{ away: 3, home: 0 }], awayScore: 3,
    atBats: [
      { inning: 1, batter: 'A', outcome: '1B', rbi: 0, bases: [true,false,false] },
      { inning: 1, batter: 'B', outcome: 'HR', rbi: 2, bases: [false,false,false] },
    ],
  }
  const original = JSON.stringify(game)
  expect(runSummary(game)).toMatchObject({ confirmed: 1, inferred: 1, missing: 1 })
  const row = { name: 'A', R: 1, estimatedRuns: 1 }
  expect(computeGameStats(game).playerStats).toContainEqual(expect.objectContaining(row))
  expect(computeSeasonStats([game])).toContainEqual(expect.objectContaining(row))
  expect(computePlayerGameLog('A',[game])[0]).toMatchObject({ R: 1, estimatedRuns: 1 })
  expect(JSON.stringify(game)).toBe(original)
})

it('does not double count a recorded home run or include the opposition', () => {
  const game = {
    inningScores: [{ home: 3, away: 1 }], homeScore: 3,
    atBats: [
      { inning: 1, batter: 'B', outcome: 'HR', scorers: ['A','B',null] },
      { inning: 1, batter: 'Visitor', isOpponent: true, outcome: 'HR' },
    ],
  }
  expect(runSummary(game)).toMatchObject({ confirmed: 2, inferred: 0, missing: 1 })
})
