import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import TrackerPage from '../pages/TrackerPage'
import { createActiveGame, score } from '../scoring'
import { beginGame, getActiveGame, setActiveGame } from '../storage'

const setup = {
  id: 'test-recovery-game', home: 'Our team', away: 'Opponents', innings: 7, weAreHome: false,
  roster: [{ id: '1', name: 'Alice', type: 'BBH', active: true }, { id: '2', name: 'Bob', type: 'SBH', active: true }],
  battingOrder: ['Alice', 'Bob'], fieldingLineup: {}, playerPositions: {},
}

it('stops a stale scorer from replacing a newer play and offers the saved game', () => {
  const initial = createActiveGame(setup)
  beginGame(initial)
  render(<TrackerPage setup={setup} savedState={initial} />)
  const fresh = score(initial, { type: 'outcome', code: 'HR' }, setup.roster)
  setActiveGame(fresh, initial)
  fireEvent.click(screen.getByRole('button', { name: /BB Walk to 2nd/ }))
  expect(screen.getByRole('alert')).toHaveTextContent('Another tab changed this game')
  expect(screen.getByRole('button', { name: 'Reload latest game' })).toBeVisible()
  expect(screen.getByRole('button', { name: /BB Walk to 2nd/ })).toBeDisabled()
  expect(getActiveGame()).toEqual(fresh)
})
