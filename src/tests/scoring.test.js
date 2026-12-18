import { expect, it } from 'vitest'
import { createActiveGame, currentFieldingLineup, restoreGame, score } from '../scoring'
import { runSummary } from '../runs'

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
  expect(game.gameState.bases).toEqual([false, true, false])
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
    { type: 'rbiRun' }, { type: 'base', index: 1 },
    { type: 'fielding', key: '1-top', assignments: { C: 'B' } },
    { type: 'runnerOut', index: 1, fielder: 'A' }, { type: 'error', fielder: 'B' },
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

it('walks SBH to first and BBH to second, forcing the runner from first to third', () => {
  const game = createActiveGame(setup)
  game.gameState.batterIndex = 1
  const sbh = play(game, 'BB')
  const bbh = play(sbh, 'BB')
  expect(sbh.gameState.bases).toEqual([true, false, false])
  expect(bbh.gameState.bases).toEqual([false, true, true])
  expect(bbh.gameState.awayScore).toBe(0)
  expect(undo(reload(bbh)).gameState).toEqual(sbh.gameState)
  expect(redo(undo(bbh))).toEqual(bbh)
})

it.each([
  [0, 2, [false, true, true]],
  [1, 1, [true, true, true]],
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
  expect(walk('BBH').bases).toEqual([false, true, false])
  expect(walk('SBH').bases).toEqual([true, false, false])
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

it('rejects a home run saved in foul territory without altering the play history', () => {
  const record = hitLocation => score(start, { type: 'outcome', code: 'HR', hitLocation })
  expect(record({ x: 0, y: 245 })).toBe(start)
  expect(record({ x: 140, y: 30 }).gameState.awayScore).toBe(1)
  expect(record(null).gameState.awayScore).toBe(1)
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

it.each(['FC', 'SAC'])('rejects %s with empty bases for either side without changing the game', code => {
  for (const weAreHome of [false, true]) {
    const game = createActiveGame({ ...setup, weAreHome })
    expect(play(game, code)).toBe(game)
    const occupied = play(game, '3B')
    const recorded = score(occupied, { type: 'outcome', code, sacRuns: 1 })
    expect(recorded.gameState.atBats.at(-1).outcome).toBe(code)
    expect(recorded.gameState.outs).toBe(1)
  }
})

it('rejects a sacrifice fly with two outs or without a run scored by our team', () => {
  const occupied = play(start, '3B')
  const sacrifice = sacRuns => ({ type: 'outcome', code: 'SAC', sacRuns })
  expect(score(occupied, sacrifice(0))).toBe(occupied)
  expect(score(occupied, sacrifice(2))).toBe(occupied)
  const twoOuts = play(play(occupied, 'K'), 'K')
  expect(score(twoOuts, sacrifice(1))).toBe(twoOuts)
  expect(play(twoOuts, 'F').gameState.half).toBe('bottom')
})

it('limits multiple outs by both the base occupancy and the outs remaining', () => {
  const groundBall = (doublePlay, triplePlay) => ({ type: 'outcome', code: 'G', doublePlay, triplePlay })
  const occupied = play(start, '1B')
  expect(score(start, groundBall(true, false))).toBe(start)
  expect(score(occupied, groundBall(true, true))).toBe(occupied)
  expect(score(occupied, groundBall(true, false)).gameState.outs).toBe(2)
  const oneOut = play(play(occupied, '1B'), 'K')
  expect(score(oneOut, groundBall(true, true))).toBe(oneOut)
  const zeroOuts = play(occupied, '1B')
  expect(score(zeroOuts, groundBall(true, true)).gameState.half).toBe('bottom')
})

it('clears the selected opponent base for a runner out or run and preserves it on undo', () => {
  const fielding = createActiveGame({ ...setup, weAreHome: true })
  expect(score(fielding, { type: 'runnerOut', index: 1 })).toBe(fielding)
  expect(score(fielding, { type: 'run', index: 1 })).toBe(fielding)
  const occupied = play(fielding, '2B')
  const out = score(occupied, { type: 'runnerOut', index: 1 })
  expect(out.gameState).toMatchObject({ bases: [false, false, false], outs: 1 })
  const run = score(occupied, { type: 'run', index: 1 })
  expect(run.gameState).toMatchObject({ bases: [false, false, false], awayScore: 1 })
  expect(undo(reload(run)).gameState).toEqual(occupied.gameState)
  expect(score(fielding, { type: 'runnerOut', offBase: true }).gameState.outs).toBe(1)
})

it('prevents impossible pitch counts and caps manual RBIs at four', () => {
  let counted = start
  for (let i = 0; i < 3; i++) counted = score(counted, { type: 'ball' })
  for (let i = 0; i < 2; i++) counted = score(counted, { type: 'strike' })
  expect(score(counted, { type: 'ball' })).toBe(counted)
  expect(score(counted, { type: 'strike' })).toBe(counted)
  const strikeout = play(start, 'K')
  expect(score(strikeout, { type: 'rbi', delta: 1 })).toBe(strikeout)
  expect(score(strikeout, { type: 'rbiRun' })).toBe(strikeout)
  const loaded = play(play(play(start, '1B'), '1B'), '1B')
  const grandSlam = play(loaded, 'HR')
  expect(grandSlam.gameState.atBats.at(-1).rbi).toBe(4)
  expect(score(grandSlam, { type: 'rbi', delta: 1 })).toBe(grandSlam)
  expect(score(grandSlam, { type: 'rbiRun' })).toBe(grandSlam)
})

it('credits the displaced runners on a loaded BBH walk', () => {
  const game = createActiveGame(setup)
  Object.assign(game.gameState, { bases: [true, true, true], runners: ['D','C','B'] })
  const next = play(game, 'BB').gameState
  expect(next.atBats[0].scorers).toEqual(['B','C'])
  expect(next.runners).toEqual([null,'A','D'])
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

it('changes RBI credit for an existing run without changing score, runners or recorded scorers', () => {
  const before = play(play(start, '3B'), 'E')
  const credited = score(reload(before), { type: 'rbi', delta: 1 })
  expect(credited.gameState).toEqual({
    ...before.gameState,
    atBats: [before.gameState.atBats[0], { ...before.gameState.atBats[1], rbi: 1 }],
    lastAction: { ...before.gameState.lastAction, rbi: 1 },
  })
  expect(score(credited, { type: 'rbi', delta: 1 })).toBe(credited)
  expect(score(credited, { type: 'rbi', delta: -1 }).gameState).toEqual(before.gameState)
  expect(undo(reload(credited)).gameState).toEqual(before.gameState)
  expect(redo(reload(undo(credited))).gameState).toEqual(credited.gameState)
})

it('preserves legacy run evidence when decreasing and re-crediting an RBI', () => {
  const current = play(play(start, '3B'), '1B')
  const legacy = reload(current)
  legacy.gameState.atBats.forEach(ab => delete ab.scorers)
  const decreased = score(legacy, { type: 'rbi', delta: -1 })
  expect(decreased.gameState.atBats[1]).toMatchObject({ runs: 1, rbi: 0 })
  expect(runSummary({ ...legacy.gameState, weAreHome: false }).counts.get('A')).toBe(1)
  expect(runSummary({ ...decreased.gameState, weAreHome: false })).toEqual(runSummary({ ...legacy.gameState, weAreHome: false }))
  const restored = score(reload(decreased), { type: 'rbi', delta: 1 })
  expect(restored.gameState.atBats[1]).toMatchObject({ runs: 1, rbi: 1 })
  expect(restored.gameState.awayScore).toBe(1)
})

it('carries fielding positions through halves, substitutions, reload and undo', () => {
  const homeSetup = { ...setup, innings: 3, weAreHome: true,
    fieldingLineup: { C: 'A', P: 'B' } }
  let active = createActiveGame(homeSetup)
  active = score(active, { type: 'fielding', key: '1-top', assignments: { C: 'B', P: 'A' } })
  active = play(active, 'K')
  expect(active.gameState.playLog.at(-1)).toMatchObject({
    type: 'putout', fielder: 'B', playId: active.gameState.atBats.at(-1).playId,
  })
  active = score(score(active, { type: 'out' }), { type: 'out' })
  expect(currentFieldingLineup(homeSetup, active.gameState)).toEqual({ C: 'B', P: 'A' })
  active = score(active, { type: 'sub', from: 'B', incoming: { name: 'C', type: 'SBH', active: true } })
  expect(currentFieldingLineup(homeSetup, active.gameState)).toEqual({ C: 'C', P: 'A' })
  expect(currentFieldingLineup(homeSetup, undo(active).gameState)).toEqual({ C: 'B', P: 'A' })
  for (let i = 0; i < 3; i++) active = play(active, 'K')
  active = restoreGame(homeSetup, JSON.parse(JSON.stringify(active)))
  active = play(active, 'K')
  expect(active.gameState.playLog.at(-1)).toMatchObject({ fielder: 'C', inning: 2, half: 'top' })
  expect(active.gameState.playLog.at(-1).playId).not.toBe(active.gameState.playLog[0].playId)
})

it('respects a deliberately cleared fielding lineup', () => {
  const homeSetup = { ...setup, weAreHome: true, fieldingLineup: { C: 'A' } }
  let active = createActiveGame(homeSetup)
  active = score(active, { type: 'fielding', key: '1-top', assignments: {} })
  expect(currentFieldingLineup(homeSetup, active.gameState)).toEqual({})
  expect(play(active, 'K').gameState.playLog).toEqual([])
})
