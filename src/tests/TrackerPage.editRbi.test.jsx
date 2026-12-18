import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import TrackerPage from '../pages/TrackerPage'
import { getActiveGame } from '../storage'

beforeEach(() => localStorage.clear())

const roster = [
  { id: 1, name: 'Alice', type: 'BBH', active: true },
  { id: 2, name: 'Bob', type: 'SBH', active: true },
]

const setup = {
  home: 'Home Team',
  away: 'Away Team',
  innings: 7,
  weAreHome: true,
  roster,
  battingOrder: ['Alice', 'Bob'],
  fieldingLineup: {},
  playerPositions: {},
}

function seededGameState() {
  return {
    inning: 1,
    half: 'bottom', // we're home and batting
    outs: 0,
    balls: 0,
    strikes: 0,
    bases: [false, false, false],
    batterIndex: 0,
    homeScore: 0,
    awayScore: 0,
    atBats: [],
    playLog: [],
    fieldingLog: {},
    done: false,
    inningScores: [{ home: 0, away: 0 }],
  }
}

it('shows the batter’s pitch count and records it when the fourth ball walks the batter', () => {
  const gameState = { ...seededGameState(), balls: 2, strikes: 1 }
  render(<TrackerPage setup={setup} savedState={{ gameState }} />)

  expect(screen.getByRole('region', { name: 'Pitch count' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Add ball, 2 of 4 balls' }))
  expect(screen.getByText('+ Ball · Walk')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /Add ball, 3 of 4 balls/ }))
  expect(getActiveGame().gameState.atBats[0]).toMatchObject({ outcome: 'BB', finalBalls: 3, finalStrikes: 1 })
  expect(screen.getByRole('button', { name: 'Second base' })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByRole('button', { name: 'Add ball, 0 of 4 balls' })).toBeEnabled()
})

it('keeps manual runs in a collapsed correction section and credits scored plays automatically', () => {
  render(<TrackerPage setup={setup} savedState={{ gameState: seededGameState() }} />)
  const corrections = screen.getByText('Baserunning corrections')
  expect(corrections.closest('details')).not.toHaveAttribute('open')

  fireEvent.click(screen.getByRole('button', { name: 'HR Home Run' }))
  fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
  expect(getActiveGame().gameState).toMatchObject({ homeScore: 1, atBats: [{ rbi: 1 }] })

  fireEvent.click(corrections)
  expect(screen.getByText(/Scored plays add runs automatically/)).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Add run manually' }))
  fireEvent.click(screen.getByRole('button', { name: 'Unknown runner' }))
  expect(getActiveGame().gameState).toMatchObject({
    homeScore: 2, atBats: [{ rbi: 1 }], playLog: [{ type: 'run', player: null }],
  })
  fireEvent.click(screen.getByText('Run credits'))
  expect(screen.getByText('Automatic home run credit')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Unassigned only' }))
  expect(screen.queryByText('Automatic home run credit')).not.toBeInTheDocument()
  fireEvent.change(screen.getByRole('combobox', { name: /Scored by, inning 1, Manual run/ }), {
    target: { value: 'Bob' },
  })
  expect(screen.getByText('Run credited to Bob.')).toBeVisible()
  expect(getActiveGame().gameState).toMatchObject({
    homeScore: 2, bases: [false, false, false], atBats: [{ rbi: 1 }], playLog: [{ type: 'run', player: 'Bob' }],
  })
})

it.each(['bottom', 'top'])('requires a runner for Fielder’s Choice and Sac Fly in the %s half', half => {
  render(<TrackerPage setup={setup} savedState={{ gameState: { ...seededGameState(), half } }} />)
  if (half === 'top') fireEvent.click(screen.getByText('Track opponent at-bats in detail'))
  const choice = screen.getByRole('button', { name: "FC Fielder's Choice" })
  const sacrifice = screen.getByRole('button', { name: 'SAC Sac Fly' })
  expect(choice).toBeDisabled()
  expect(sacrifice).toBeDisabled()
  expect(screen.getByRole('button', { name: 'G Groundout' })).toBeEnabled()
  expect(screen.getByRole('button', { name: 'F Flyout' })).toBeEnabled()

  const walk = half === 'top' ? 'BBH Walk to 2nd' : 'BB Walk to 2nd'
  fireEvent.click(screen.getByRole('button', { name: walk }))
  expect(screen.getByRole('button', { name: 'Second base' })).toHaveAttribute('aria-pressed', 'true')
  expect(choice).toBeEnabled()
  expect(sacrifice).toBeEnabled()

  fireEvent.click(screen.getAllByRole('button', { name: 'Undo', exact: true })[0])
  expect(choice).toBeDisabled()
  expect(sacrifice).toBeDisabled()
})

it('shows the corrected walk destinations in the scorer and the guide', () => {
  render(<TrackerPage setup={setup} />)
  fireEvent.click(screen.getByText('Track opponent at-bats in detail'))
  expect(screen.getByRole('button', { name: 'BBH Walk to 2nd' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'SBH Walk to 1st' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Guide' }))
  expect(screen.getByText(/BBH advances directly to second base\. SBH advances to first base\./)).toBeInTheDocument()
})

it('clears an opponent’s selected base when the runner is put out', () => {
  const gameState = { ...seededGameState(), half: 'top', bases: [true, false, true] }
  render(<TrackerPage setup={setup} savedState={{ gameState }} />)

  fireEvent.click(screen.getByRole('button', { name: 'Runner Out' }))
  const confirmOut = screen.getByRole('button', { name: /Record Out/ })
  expect(confirmOut).toBeDisabled()
  fireEvent.change(screen.getByRole('combobox', { name: 'Runner out at' }), { target: { value: '2' } })
  fireEvent.click(confirmOut)
  expect(screen.getByRole('button', { name: 'Third base' })).toHaveAttribute('aria-pressed', 'false')
  expect(screen.getByRole('button', { name: 'First base' })).toHaveAttribute('aria-pressed', 'true')
})

describe('TrackerPage manual RBI edit', () => {
  it('increases the run counter when an explicit missed run with RBI is added', () => {
    render(
      <TrackerPage
        setup={setup}
        savedState={{ gameState: seededGameState(), battingOrder: setup.battingOrder }}
        onEnd={() => {}}
        onBack={() => {}}
      />
    )

    // Record a home run so the batter scores a run (rbi: 1, homeScore: 1).
    fireEvent.click(screen.getByRole('button', { name: /^HR Home Run$/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }))

    expect(screen.getByTitle('Increase RBI').closest('span').textContent).toBe('1 RBI−+')
    const scoreSpansBefore = document.querySelectorAll('.text-4xl.font-black')
    expect(scoreSpansBefore[1].textContent).toBe('1')

    expect(screen.getByTitle('Increase RBI')).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Add missed run + RBI' }))
    fireEvent.click(screen.getByRole('button', { name: 'Bob' }))

    expect(screen.getByTitle('Increase RBI').closest('span').textContent).toBe('2 RBI−+')
    // Home score should now reflect the extra run credited by the RBI bump.
    const scoreSpansAfter = document.querySelectorAll('.text-4xl.font-black')
    expect(scoreSpansAfter[1].textContent).toBe('2')
  })
})

it('credits and removes an RBI on an already-scored run without adding or deleting runs', () => {
  render(<TrackerPage setup={setup} savedState={{ gameState: seededGameState() }} />)
  fireEvent.click(screen.getByRole('button', { name: '3B Triple' }))
  fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
  fireEvent.click(screen.getByRole('button', { name: /E On Error/i }))
  fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
  const before = getActiveGame().gameState
  expect(before).toMatchObject({ homeScore: 1, runners: ['Bob', null, null] })
  expect(before.atBats.at(-1)).toMatchObject({ rbi: 0, scorers: ['Alice'] })
  fireEvent.click(screen.getByRole('button', { name: 'Credit RBI for existing run' }))
  expect(getActiveGame().gameState).toEqual({
    ...before,
    atBats: [before.atBats[0], { ...before.atBats[1], rbi: 1 }],
    lastAction: { ...before.lastAction, rbi: 1 },
  })
  expect(screen.getByTitle('Increase RBI')).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Remove RBI credit only' }))
  expect(getActiveGame().gameState).toEqual(before)
})

it('tracks only explicitly complete pitch counts, and records actual walk destination', () => {
  render(<TrackerPage setup={setup} savedState={{ gameState: seededGameState() }} />)
  fireEvent.click(screen.getByRole('checkbox', { name: 'Track every pitch from the start' }))
  for (let i = 0; i < 4; i++) fireEvent.click(screen.getByRole('button', { name: /Add ball/ }))
  expect(getActiveGame().gameState.atBats[0]).toMatchObject({
    finalBalls: 3, finalStrikes: 0, pitchCountComplete: true, outcome: 'BB', walkBase: 2,
  })
  expect(screen.getByRole('checkbox', { name: 'Track every pitch from the start' })).not.toBeChecked()
  fireEvent.click(screen.getByRole('button', { name: 'BB Walk to 1st' }))
  expect(getActiveGame().gameState.atBats[1]).toMatchObject({ pitchCountComplete: false, walkBase: 1 })
})

it('carries position changes to catcher and runner-out fielding controls', () => {
  const fieldSetup = { ...setup, fieldingLineup: { C: 'Alice', P: 'Bob' }, playerPositions: { Alice: 'C', Bob: 'P' } }
  render(<TrackerPage setup={fieldSetup} savedState={{ gameState: { ...seededGameState(), half: 'top' } }} />)
  fireEvent.click(screen.getByRole('button', { name: 'Positions' }))
  fireEvent.change(screen.getByRole('combobox', { name: 'C position' }), { target: { value: 'Bob' } })
  fireEvent.change(screen.getByRole('combobox', { name: 'P position' }), { target: { value: 'Alice' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save Positions' }))
  fireEvent.click(screen.getByText('Track opponent at-bats in detail'))
  fireEvent.click(screen.getByRole('button', { name: 'K Strikeout' }))
  expect(getActiveGame().gameState.playLog.at(-1)).toMatchObject({ fielder: 'Bob', type: 'putout' })
  fireEvent.click(screen.getByRole('button', { name: 'Runner Out' }))
  expect(screen.getByRole('button', { name: 'C Bob' })).toBeInTheDocument()
})

it('attributes opponent FC and all three putouts in a triple play to their exact appearance', () => {
  const fieldSetup = { ...setup, fieldingLineup: { C: 'Alice', P: 'Bob' } }
  const state = { ...seededGameState(), half: 'top', bases: [true, true, false] }
  render(<TrackerPage setup={fieldSetup} savedState={{ gameState: state }} />)
  fireEvent.click(screen.getByText('Track opponent at-bats in detail'))
  fireEvent.click(screen.getByRole('button', { name: "FC Fielder's Choice" }))
  fireEvent.click(screen.getByRole('button', { name: 'Putout: Alice (C)' }))
  fireEvent.click(screen.getByRole('checkbox', { name: /Double Play/ }))
  fireEvent.click(screen.getByRole('checkbox', { name: /Triple Play/ }))
  fireEvent.click(screen.getByRole('button', { name: '2nd out putout: Bob' }))
  fireEvent.click(screen.getByRole('button', { name: '3rd out putout: Alice' }))
  const log = screen.getByRole('button', { name: /Log Triple Play/ })
  expect(log).toBeEnabled()
  fireEvent.click(log)
  const game = getActiveGame().gameState
  expect(game).toMatchObject({ half: 'bottom', outs: 0, atBats: [{ outcome: 'FC', outsOnPlay: 3 }] })
  expect(game.playLog.map(credit => [credit.fielder, credit.playId])).toEqual(
    ['Alice', 'Bob', 'Alice'].map(name => [name, game.atBats[0].playId])
  )
})

it('shows opposing fielders only on the plate appearances they actually credited', () => {
  const first = { id: 1, batter: 'Away Team', inning: 1, half: 'top', outcome: 'K', rbi: 0,
    isOpponent: true }
  const second = { ...first, id: 2, playId: 'at-bat-2', outsOnPlay: 1 }
  const gameState = { ...seededGameState(), half: 'top', outs: 2, atBats: [first, second],
    lastAction: { code: 'K', batter: 'Away Team', autoFielder: 'Bob', playId: second.playId, rbi: 0 },
    playLog: [
      { type: 'putout', fielder: 'Alice', batter: 'Away Team', inning: 1, half: 'top' },
      { type: 'putout', fielder: 'Bob', batter: 'Away Team', inning: 1, half: 'top', playId: second.playId },
    ] }
  render(<TrackerPage setup={setup} savedState={{ gameState }} />)
  fireEvent.click(screen.getByRole('button', { name: 'Show all 2 plays' }))
  const rows = screen.getAllByRole('listitem')
  expect(rows[0]).toHaveTextContent('Bob')
  expect(rows[1]).not.toHaveTextContent('Bob')
  expect(rows[1]).not.toHaveTextContent('Alice')
})
