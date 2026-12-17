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
