import { expect, it } from 'vitest'
import { createActiveGame, restoreGame, score } from '../scoring'

const setup = {
  innings: 1, weAreHome: false, home: 'Home', away: 'Away',
  battingOrder: ['A', 'B'],
  roster: [{ name: 'A', type: 'BBH' }, { name: 'B', type: 'SBH' }],
}
const start = createActiveGame(setup)
const play = (game, code) => score(game, { type: 'outcome', id: game.gameState.atBats.length + 1, code })
const undo = game => score(game, { type: 'undo' })
const redo = game => score(game, { type: 'redo' })
const reload = game => restoreGame(setup, JSON.parse(JSON.stringify(game)))

it('scores a full game, reverses the final out after reload and redoes it', () => {
  let game = play(start, 'BB')
  expect(game.gameState.bases).toEqual([true, false, false])
  game = play(game, 'HR')
  expect(game.gameState.awayScore).toBe(2)
  for (let i = 0; i < 3; i++) game = play(game, 'K')
  expect(game.gameState.half).toBe('bottom')
  for (let i = 0; i < 3; i++) game = score(game, { type: 'out' })
  expect(game.gameState.done).toBe(true)
  const before = undo(reload(game))
  expect(before.gameState).toMatchObject({ done: false, outs: 2 })
  expect(redo(reload(before))).toEqual(game)
  expect(start).toEqual(createActiveGame(setup))
})

it('undoes all edits without changing the previous inning scores or fielding log', () => {
  let game = play(start, 'HR')
  const original = reload(game)
  const edits = [
    { type: 'rbi', delta: 1 }, { type: 'base', index: 1 },
    { type: 'fielding', key: '1-top', assignments: { C: 'B' } },
    { type: 'runnerOut', fielder: 'A' }, { type: 'error', fielder: 'B' },
    { type: 'end' },
  ]
  const edited = edits.reduce((active, action) => score(active, action), game)
  expect(game).toEqual(original)
  game = reload(edited)
  for (let i = 0; i < edits.length; i++) game = undo(game)
  expect(game.gameState).toEqual(original.gameState)
  expect(score(game, { type: 'ball' }).redoStack).toEqual([])
})

it('accepts v1 snapshots without lineup metadata and limits history to 30', () => {
  let game = restoreGame(setup, { gameState: start.gameState, history: [start.gameState] })
  expect(undo(game).battingOrder).toEqual(setup.battingOrder)
  for (let i = 0; i < 40; i++) game = score(game, { type: 'base', index: 0 })
  expect(game.history).toHaveLength(30)
})

it('walks BBH to first and SBH to second, forcing the first runner to third', () => {
  const bbh = play(start, 'BB')
  const sbh = play(bbh, 'BB')
  expect(bbh.gameState.bases).toEqual([true, false, false])
  expect(sbh.gameState.bases).toEqual([false, true, true])
  expect(sbh.gameState.awayScore).toBe(0)
  expect(undo(reload(sbh)).gameState).toEqual(bbh.gameState)
  expect(redo(undo(sbh))).toEqual(sbh)
})

it.each([
  [0, 1, [true, true, true]],
  [1, 2, [false, true, true]],
])('forces the correct runs on a loaded walk at lineup index %i', (batterIndex, runs, bases) => {
  const game = createActiveGame(setup)
  Object.assign(game.gameState, { batterIndex, bases: [true, true, true] })
  const next = play(game, 'BB').gameState
  expect(next.awayScore).toBe(runs)
  expect(next.atBats[0].rbi).toBe(runs)
  expect(next.bases).toEqual(bases)
})

it('uses the opposing hitter type rather than our next batter for opponent walks', () => {
  const game = createActiveGame({ ...setup, weAreHome: true })
  const walk = opponentType => score(game, { type: 'outcome', code: 'BB', opponentType, id: 1 }).gameState
  expect(walk('BBH').bases).toEqual([true, false, false])
  expect(walk('SBH').bases).toEqual([false, true, false])
  expect(walk('SBH').batterIndex).toBe(0)
})

it('credits both named runners on a two-run homer and preserves them through offline undo and redo', () => {
  const before = play(start, '1B')
  const after = play(before, 'HR')
  expect(reload(after).gameState.atBats.at(-1).scorers).toEqual(['A', 'B'])
  expect(reload(after).gameState.runners).toEqual([null, null, null])
  expect(undo(reload(after)).gameState.runners).toEqual(['A', null, null])
  expect(redo(reload(undo(after)))).toEqual(reload(after))
})

it('credits a substitute who scores on a sacrifice and keeps the original runner in history', () => {
  let game = play(start, '3B')
  const incoming = { name: 'C', type: 'BBH', active: true }
  game = score(game, { type: 'sub', from: 'A', incoming })
  expect(game.gameState.runners[2]).toBe('C')
  expect(undo(game).gameState.runners[2]).toBe('A')
  game = score(game, { type: 'outcome', code: 'SAC', sacRuns: 1 })
  expect(game.gameState.atBats.at(-1).scorers).toEqual(['C'])
})

it('credits the displaced runners on a loaded SBH walk', () => {
  const game = createActiveGame(setup)
  Object.assign(game.gameState, { batterIndex: 1, bases: [true, true, true], runners: ['D','C','A'] })
  const next = play(game, 'BB').gameState
  expect(next.atBats[0].scorers).toEqual(['A','C'])
  expect(next.runners).toEqual([null,'B','D'])
})

it('can clear a scored runner, then correct their identity without changing the scoreboard', () => {
  let game = play(start, '1B')
  game = score(game, { type: 'run', index: 0 })
  expect(game.gameState.runners[0]).toBeNull()
  expect(game.gameState.playLog.at(-1).player).toBe('A')
  game = score(game, { type: 'credit', index: 0, player: 'B' })
  expect(game.gameState.playLog[0].player).toBe('B')
  expect(game.gameState.awayScore).toBe(1)
  expect(undo(game).gameState.playLog[0].player).toBe('A')
})

it('scores a runner from third on an error without crediting the batter an RBI', () => {
  const before = play(start, '3B')
  const after = play(before, 'E')
  expect(after.gameState.awayScore).toBe(1)
  expect(after.gameState.inningScores[0].away).toBe(1)
  expect(after.gameState.runners).toEqual(['B', null, null])
  expect(after.gameState.atBats.at(-1)).toMatchObject({
    outcome: 'E', batter: 'B', scorers: ['A'], rbi: 0,
  })
  expect(after.gameState.lastAction).toMatchObject({ code: 'E', batter: 'B', rbi: 0 })
  expect(undo(reload(after)).gameState).toEqual(reload(before).gameState)
  expect(redo(reload(undo(after)))).toEqual(reload(after))
})
