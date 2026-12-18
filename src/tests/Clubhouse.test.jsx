import { it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import Clubhouse from '../pages/Clubhouse'
import { saveGame, setActiveGame, saveSchedule, setTeamConfig, saveSetupDraft } from '../storage'

it('opens a saved fixture with its own draft', () => {
  const fixture = { id: 'one', date: '2090-02-02', opponent: 'Jets' }
  saveSchedule([fixture])
  saveSetupDraft('fixture-one', { opponentLabel: 'Jets' })
  const onFixture = vi.fn()
  render(<Clubhouse onFixture={onFixture} />)
  fireEvent.click(screen.getByRole('button', { name: /Jets.*Draft/ }))
  expect(onFixture).toHaveBeenCalledWith(fixture)
})

it('moves a completed fixture out of upcoming without hiding its result', () => {
  saveSchedule([{ id: 'one', date: '2090-02-02', opponent: 'Jets' }])
  const onGame = vi.fn()
  const onFixture = vi.fn()
  const game = { id: 'finished', fixtureId: 'one', date: '2090-02-02', home: 'Waves', away: 'Jets',
    homeScore: 7, awayScore: 2, result: 'W' }
  saveGame(game)
  render(<Clubhouse onGame={onGame} onFixture={onFixture} />)
  fireEvent.click(screen.getByRole('button', { name: /Jets.*7 – 2/ }))
  expect(onGame).toHaveBeenCalledWith(game)
  expect(onFixture).not.toHaveBeenCalled()
  expect(screen.queryByRole('button', { name: /Jets.*Draft/ })).not.toBeInTheDocument()
})

it('promotes the active game and displays previous results from our perspective', () => {
  const game = { id: 'test', home: 'Jets', away: 'Waves', weAreHome: false, awayScore: 14, homeScore: 5, result: 'W' }
  setTeamConfig({ name: 'Waves' })
  saveGame(game)
  setActiveGame({ setup: { home: 'Stars', away: 'Waves' } })
  const onStart = vi.fn()
  const onGame = vi.fn()
  render(<Clubhouse onStart={onStart} onGame={onGame} />)
  fireEvent.click(screen.getByText('Resume Game'))
  expect(onStart).toHaveBeenCalledOnce()
  expect(screen.queryByText('New Game')).toBeNull()
  fireEvent.click(screen.getByText('14 – 5'))
  expect(onGame).toHaveBeenCalledWith(game)
})
