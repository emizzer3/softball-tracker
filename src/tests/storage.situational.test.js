import { describe, it, expect, beforeEach } from 'vitest'
import { saveGame, computeSituationalStats, computeSeasonStats } from '../storage'
import { createActiveGame, score } from '../scoring'

beforeEach(() => localStorage.clear())

describe('computeSituationalStats — RISP', () => {
  it('keeps batting totals for older games that omit base snapshots', () => {
    const { team } = computeSituationalStats([{
      atBats: [
        { batter: 'Alice', inning: 1, half: 'top', outcome: '2B' },
        { batter: 'Bob', inning: 1, half: 'top', outcome: 'G' },
      ],
    }])
    expect(team).toMatchObject({ overallAvg: '.500', rispAB: 0, lobTotal: 0 })
  })

  it('counts an at-bat as RISP when 2nd or 3rd was occupied before the play', () => {
    saveGame({
      id: 'g1', date: '2024-05-01', gameType: 'League',
      home: 'Renegades', away: 'Bulls', homeScore: 2, awayScore: 0, result: 'W',
      atBats: [
        // bases empty before Alice — not RISP
        { id: 'ab1', batter: 'Alice', inning: 1, half: 'bottom', outcome: '1B', rbi: 0, bases: [true, false, false] },
        // 1st occupied only before Bob — not RISP. Bob's own after-play bases (2nd+3rd
        // occupied) is what makes Carol's at-bat RISP-eligible next, since `bases` always
        // records post-play state.
        { id: 'ab2', batter: 'Bob', inning: 1, half: 'bottom', outcome: 'G', rbi: 0, bases: [false, true, true] },
        // 2nd+3rd occupied before Carol — RISP, out (no hit)
        { id: 'ab3', batter: 'Carol', inning: 1, half: 'bottom', outcome: 'K', rbi: 0, bases: [false, true, true] },
        // 2nd+3rd still occupied before Dave — RISP, hit
        { id: 'ab4', batter: 'Dave', inning: 1, half: 'bottom', outcome: '1B', rbi: 1, bases: [true, true, false] },
      ],
      playLog: [],
    })
    const { team, players } = computeSituationalStats()
    expect(team.rispAB).toBe(2)
    expect(team.rispH).toBe(1)
    expect(team.rispAvg).toBe('.500')
    expect(players).toEqual([
      { name: 'Dave', rispAB: 1, rispH: 1, rispAvg: '1.000' },
      { name: 'Carol', rispAB: 1, rispH: 0, rispAvg: '.000' },
    ])
  })

  it('excludes opponent at-bats from RISP', () => {
    saveGame({
      id: 'g2', date: '2024-05-08', gameType: 'League',
      home: 'Renegades', away: 'Eagles', homeScore: 1, awayScore: 0, result: 'W',
      atBats: [
        { id: 'ab1', batter: 'Eagles', inning: 1, half: 'top', outcome: '1B', rbi: 0, bases: [true, false, false], isOpponent: true },
        { id: 'ab2', batter: 'Eagles', inning: 1, half: 'top', outcome: '1B', rbi: 0, bases: [false, true, true], isOpponent: true },
      ],
      playLog: [],
    })
    const { team } = computeSituationalStats()
    expect(team.rispAB).toBe(0)
  })

  it('resets bases to empty across a half-inning boundary', () => {
    saveGame({
      id: 'g3', date: '2024-05-15', gameType: 'League',
      home: 'Renegades', away: 'Bulls', homeScore: 1, awayScore: 0, result: 'W',
      atBats: [
        // bottom of inning 1 ends with runners on — would look like RISP-before for the next at-bat if not reset
        { id: 'ab1', batter: 'Alice', inning: 1, half: 'bottom', outcome: '2B', rbi: 0, bases: [false, true, true] },
        // bottom of inning 2 — new half-inning, bases must be treated as empty even though ab1.bases had runners
        { id: 'ab2', batter: 'Bob', inning: 2, half: 'bottom', outcome: '1B', rbi: 0, bases: [true, false, false] },
      ],
      playLog: [],
    })
    const { team } = computeSituationalStats()
    expect(team.rispAB).toBe(0) // Bob's at-bat is not RISP — bases reset between innings
  })

  it('excludes BB/HBP/SAC from RISP AB count', () => {
    saveGame({
      id: 'g4', date: '2024-05-22', gameType: 'League',
      home: 'Renegades', away: 'Bulls', homeScore: 1, awayScore: 0, result: 'W',
      atBats: [
        { id: 'ab1', batter: 'Alice', inning: 1, half: 'bottom', outcome: '1B', rbi: 0, bases: [false, true, false] },
        { id: 'ab2', batter: 'Bob', inning: 1, half: 'bottom', outcome: 'BB', rbi: 0, bases: [true, true, false] },
      ],
      playLog: [],
    })
    const { team } = computeSituationalStats()
    expect(team.rispAB).toBe(0) // Alice: bases empty before her. Bob: BB excluded from AB.
  })
})

describe('computeSituationalStats — LOB', () => {
  it('counts runners on base at the last at-bat of each of our half-innings', () => {
    saveGame({
      id: 'g5', date: '2024-06-01', gameType: 'League',
      home: 'Renegades', away: 'Bulls', homeScore: 3, awayScore: 0, result: 'W',
      atBats: [
        { id: 'ab1', batter: 'Alice', inning: 1, half: 'bottom', outcome: '1B', rbi: 0, bases: [true, false, false] },
        { id: 'ab2', batter: 'Bob', inning: 1, half: 'bottom', outcome: '1B', rbi: 0, bases: [true, true, false] },
        { id: 'ab3', batter: 'Carol', inning: 1, half: 'bottom', outcome: 'K', rbi: 0, bases: [true, true, false] },
        // inning 2: nobody left on
        { id: 'ab4', batter: 'Dave', inning: 2, half: 'bottom', outcome: 'K', rbi: 0, bases: [false, false, false] },
      ],
      playLog: [],
    })
    const { team } = computeSituationalStats()
    expect(team.lobTotal).toBe(2) // 1st + 2nd left on base at end of inning 1
    expect(team.lobPerGame).toBe(2)
  })
})

describe('computeSituationalStats — GIDP', () => {
  it('counts a double play once from the tagged playLog entry', () => {
    saveGame({
      id: 'g6', date: '2024-06-08', gameType: 'League',
      home: 'Renegades', away: 'Bulls', homeScore: 1, awayScore: 0, result: 'W',
      atBats: [
        { id: 'ab1', batter: 'Alice', inning: 1, half: 'bottom', outcome: 'G', rbi: 0, bases: [false, false, false] },
      ],
      playLog: [
        { type: 'putout', fielder: 'SS', assister: '2B', inning: 1, half: 'bottom', outCode: 'G', batter: 'Alice', doublePlay: true },
        { type: 'putout', fielder: '1B', assister: null, inning: 1, half: 'bottom', outCode: 'G', batter: null },
      ],
    })
    const { team } = computeSituationalStats()
    expect(team.gidpCount).toBe(1)
  })

  it('counts a triple play the same way', () => {
    saveGame({
      id: 'g7', date: '2024-06-15', gameType: 'League',
      home: 'Renegades', away: 'Bulls', homeScore: 1, awayScore: 0, result: 'W',
      atBats: [
        { id: 'ab1', batter: 'Bob', inning: 1, half: 'bottom', outcome: 'G', rbi: 0, bases: [false, false, false] },
      ],
      playLog: [
        { type: 'putout', fielder: 'SS', assister: '2B', inning: 1, half: 'bottom', outCode: 'G', batter: 'Bob', triplePlay: true },
        { type: 'putout', fielder: '1B', assister: null, inning: 1, half: 'bottom', outCode: 'G', batter: null },
        { type: 'putout', fielder: '3B', assister: null, inning: 1, half: 'bottom', outCode: 'G', batter: null },
      ],
    })
    const { team } = computeSituationalStats()
    expect(team.gidpCount).toBe(1)
  })
})

describe('computeSituationalStats — empty state', () => {
  it('returns zeroed team stats and empty players array with no games', () => {
    const { team, players } = computeSituationalStats()
    expect(team).toEqual({
      rispAB: 0, rispH: 0, rispAvg: '.000', overallAvg: '.000',
      lobTotal: 0, lobPerGame: 0, gidpCount: 0, gidpUnknownAB: 0, rispEstimatedAB: 0, rispUnknownAB: 0, lobEstimatedHalves: 0,
    })
    expect(players).toEqual([])
  })
})

const setup = { innings: 7, weAreHome: false, battingOrder: ['Alice', 'Bob'],
  roster: [{ name: 'Alice', type: 'BBH' }, { name: 'Bob', type: 'SBH' }], home: 'Home', away: 'Away' }
function completed(active) {
  return { ...active.setup, ...active.gameState }
}
it('uses actual bases before the play, and actual bases after a final runner out', () => {
  let active = createActiveGame(setup)
  active = score(active, { type: 'outcome', code: '1B' })
  active = score(active, { type: 'base', index: 1, player: 'Alice', occupied: true })
  active = score(active, { type: 'outcome', code: 'K' })
  active = score(active, { type: 'outcome', code: 'K' })
  active = score(active, { type: 'runnerOut', index: 1 })
  expect(active.gameState.halfEndBases).toEqual({ '1-top': [false, false, false] })
  const { team } = computeSituationalStats([completed(active)])
  expect(team).toMatchObject({ rispAB: 2, rispH: 0, rispEstimatedAB: 0, lobTotal: 0, lobEstimatedHalves: 0 })
})

it('captures the scoring change between the final at-bat and ending a timed game', () => {
  let active = createActiveGame(setup)
  active = score(active, { type: 'outcome', code: '3B' })
  active = score(active, { type: 'run', index: 2 })
  active = score(active, { type: 'end' })
  expect(computeSituationalStats([completed(active)]).team).toMatchObject({ lobTotal: 0, lobEstimatedHalves: 0 })
})

it('counts our ground-ball double play and excludes opponent putouts', () => {
  let active = createActiveGame(setup)
  active = score(active, { type: 'outcome', code: '1B' })
  active = score(active, { type: 'outcome', code: 'G', doublePlay: true })
  active = score(active, { type: 'outcome', code: 'K' })
  active = score(active, { type: 'outcome', code: '1B' })
  active = score(active, { type: 'outcome', code: 'G', doublePlay: true,
    extraPlayLog: [{ type: 'putout', batter: 'Home', inning: 1, half: 'bottom', outCode: 'G', doublePlay: true }] })
  expect(computeSituationalStats([completed(active)]).team).toMatchObject({ gidpCount: 1, gidpUnknownAB: 0 })
})

it('excludes partial and legacy counts, and counts explicit full and simulated pitches', () => {
  let active = createActiveGame(setup)
  active = score(active, { type: 'outcome', code: '1B' }) // direct, unknown count
  active = score(active, { type: 'ball' })
  active = score(active, { type: 'outcome', code: 'K' }) // partial
  active = score(active, { type: 'trackPitches', enabled: true })
  for (let i = 0; i < 3; i++) active = score(active, { type: 'ball' })
  active = score(active, { type: 'outcome', code: 'BB', terminalPitch: 'ball' })
  const game = completed(active)
  game.atBats = [...game.atBats,
    { batter: 'Alice', outcome: '1B', finalBalls: 1, finalStrikes: 1 }, // legacy
    { batter: 'Alice', outcome: '1B', finalBalls: 1, finalStrikes: 1, simulatedPitchCount: true },
  ]
  expect(computeSeasonStats([game]).find(p => p.name === 'Alice')).toMatchObject({
    pitchPA: 2, pitchSimulatedPA: 1, pitchUnknownPA: 2, PPerPA: '3.5', DeepPct: '50',
  })
  expect(computeSeasonStats([game]).find(p => p.name === 'Bob')).toMatchObject({
    pitchPA: 0, pitchUnknownPA: 1, PPerPA: null,
  })
})
