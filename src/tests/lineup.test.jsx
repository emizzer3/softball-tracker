import { validateOrder } from '../battingOrder'
import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import TrackerPage from '../pages/TrackerPage'
import { getActiveGame, saveRoster, importAllData, exportAllData, computeSeasonStats } from '../storage'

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

function click(name) {
  fireEvent.click(screen.getByRole('button', { name }))
}

describe('substitution history', () => {
  beforeEach(() => {
    saveRoster([...roster, { id: 3, name: 'Casey', type: 'BBH', active: true }])
  })

  function selectSub(out) {
    click('Substitution')
    const [from, to] = screen.getAllByRole('combobox')
    fireEvent.change(from, { target: { value: out } })
    fireEvent.change(to, { target: { value: 'Casey' } })
  }

  it('blocks replacing an SBH with a BBH', () => {
    render(<TrackerPage setup={setup} />)
    selectSub('Bob')
    expect(screen.getByRole('button', { name: 'Confirm Sub' })).toBeDisabled()
  })

  it('awards second base to a BBH substitute walking after a reload', () => {
    const first = render(<TrackerPage setup={{ ...setup, weAreHome: false }} />)
    selectSub('Alice')
    click('Confirm Sub')
    first.unmount()
    const saved = getActiveGame()
    render(<TrackerPage setup={saved.setup} savedState={saved} />)
    click(/Walk/)
    const { atBats, bases } = getActiveGame().gameState
    expect(atBats).toMatchObject([{ batter: 'Casey', outcome: 'BB' }])
    expect(bases).toEqual([false, true, false])
  })

  it('restores the lineup and play log on undo and redo across reloads', () => {
    const first = render(<TrackerPage setup={setup} />)
    selectSub('Alice')
    click('Confirm Sub')
    const changed = getActiveGame()
    expect(changed.battingOrder).toEqual(['Casey', 'Bob'])
    expect(changed.gameState.playLog).toMatchObject([{ type: 'sub', out: 'Alice', in: 'Casey' }])
    first.unmount()
    const resumed = render(<TrackerPage setup={setup} savedState={changed} />)
    click(/^Undo/)
    expect(getActiveGame().battingOrder).toEqual(setup.battingOrder)
    expect(getActiveGame().gameState.playLog).toEqual([])
    resumed.unmount()
    render(<TrackerPage setup={setup} savedState={getActiveGame()} />)
    click(/^Redo/)
    expect(getActiveGame().battingOrder).toEqual(changed.battingOrder)
    expect(getActiveGame().gameState).toEqual(changed.gameState)
  })
})

it('preserves a version 1 backup and derives season totals from historical names', () => {
  const backup = {
    version: 1, roster, teams: ['Away Team'], division: 'Mixed', tournaments: ['Cup'],
    games: [{
      ...setup, id: 'legacy', date: '2025-04-10', result: 'W', homeScore: 1, awayScore: 0,
      atBats: [{ batter: 'Alice', outcome: 'HR', inning: 1, half: 'bottom', rbi: 1 }],
    }],
  }
  importAllData(backup)
  expect(exportAllData()).toMatchObject({ ...backup, version: 2 })
  expect(computeSeasonStats()).toMatchObject([{ name: 'Alice', G: 1, HR: 1, RBI: 1, W: 1 }])
})

describe('circular lineup validation', () => {
  const types = { A: 'BBH', B: 'SBH', C: 'BBH' }

  it('checks the last batter against the first', () => {
    expect(validateOrder(['A', 'B', 'C'], types)).toMatch(/C and A/)
    expect(validateOrder(['B', 'A'], types)).toBeNull()
  })

  it('rejects duplicate and unknown players', () => {
    expect(validateOrder(['A', 'B', 'A', 'B'], types)).toBeTruthy()
    expect(validateOrder(['A', 'D'], types)).toBeTruthy()
  })

  it('pauses scoring on an invalid restored order without rewriting it', () => {
    const invalid = { ...setup, battingOrder: ['Alice', 'Casey'], roster: [
      ...roster, { name: 'Casey', type: 'BBH' },
    ] }
    render(<TrackerPage setup={invalid} />)
    expect(screen.getByRole('alert')).toHaveTextContent('Scoring paused')
    expect(screen.getByRole('button', { name: 'Substitution' })).toBeEnabled()
    expect(getActiveGame()).toBeNull()
  })
})
