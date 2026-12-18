import { render, screen, fireEvent } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import GameSetupPage from '../pages/GameSetupPage'
import { getSetupDraft, saveSetupDraft, setDivision, saveRoster } from '../storage'

beforeEach(() => localStorage.clear())

it('lets a team outside Bristol enter its own optional pitch label', () => {
  setDivision('Cardiff League')
  render(<GameSetupPage />)
  fireEvent.click(screen.getByRole('button', { name: 'League', exact: true }))
  const input = screen.getByLabelText('Pitch (optional)')
  expect(input).not.toBeRequired()
  expect(screen.queryByRole('group', { name: 'Bristol pitch shortcuts' })).not.toBeInTheDocument()
  fireEvent.change(input, { target: { value: 'North Diamond' } })
  expect(getSetupDraft('default').pitch).toBe('North Diamond')
})

it('preserves a Bristol draft and allows either a shortcut or a different pitch', () => {
  setDivision('Bristol Division 3')
  saveSetupDraft('default', { gameType: 'League', pitch: 2 })
  render(<GameSetupPage />)
  expect(screen.getByRole('button', { name: 'Pitch 2' })).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(screen.getByRole('button', { name: 'Pitch 4' }))
  expect(getSetupDraft('default').pitch).toBe(4)
  fireEvent.change(screen.getByLabelText('Pitch (optional)'), { target: { value: '5A' } })
  expect(getSetupDraft('default').pitch).toBe('5A')
})

it('adds a one-game ringer with the type selected in the dropdown', () => {
  render(<GameSetupPage />)
  fireEvent.change(screen.getByLabelText('Ringer name'), { target: { value: 'Casey Grant' } })
  fireEvent.change(screen.getByLabelText('Hitter type'), { target: { value: 'SBH' } })
  fireEvent.click(screen.getByRole('button', { name: 'Add ringer' }))
  expect(getSetupDraft('default').ringers).toEqual([
    expect.objectContaining({ name: 'Casey Grant', type: 'SBH' }),
  ])
})

it('requires a date even if a restored draft had already confirmed details', () => {
  const onStart = vi.fn()
  saveSetupDraft('default', { date: '', gameType: 'Friendly', oppFree: 'Opponents', detailsOk: true,
    selected: ['A', 'B'], order: ['A', 'B'], playersOk: true, orderOk: true, fieldingOk: true })
  render(<GameSetupPage onStart={onStart} />)
  fireEvent.click(screen.getByText('Start Game!'))
  expect(screen.getByText('Enter a game date')).toBeInTheDocument()
  expect(onStart).not.toHaveBeenCalled()
  expect(screen.getByText('Start Game!')).toBeDisabled()
})

it('removes a deselected player from fielding, and keeps the fixture identity when starting', () => {
  const onStart = vi.fn()
  saveRoster([
    { id: 'a', name: 'Amy', type: 'BBH', active: true },
    { id: 'b', name: 'Zoe', type: 'SBH', active: true },
    { id: 'c', name: 'Cal', type: 'BBH', active: true },
  ])
  saveSetupDraft('fixture-next', { fixtureId: 'next', date: '2026-12-16', gameType: 'Friendly',
    oppFree: 'Opponents', detailsOk: true, selected: ['Amy', 'Zoe'], order: ['Amy', 'Zoe'],
    playersOk: true, orderOk: true, fieldingOk: true, fieldingLineup: { P: 'Amy', C: 'Zoe' } })
  render(<GameSetupPage draftKey="fixture-next" onStart={onStart} />)
  fireEvent.click(screen.getByRole('button', { name: 'Amy', exact: true }))
  fireEvent.click(screen.getByRole('button', { name: 'Cal', exact: true }))
  fireEvent.click(screen.getByText('Lock Players'))
  fireEvent.click(screen.getByText('Confirm Order'))
  expect(screen.getByLabelText('P')).toHaveValue('')
  expect(screen.getByLabelText('C')).toHaveValue('Zoe')
  expect(screen.getByText('Start Game!')).toBeDisabled()
  fireEvent.click(screen.getByText('Confirm Fielding Lineup'))
  fireEvent.click(screen.getByText('Start Game!'))
  expect(onStart).toHaveBeenCalledWith(expect.objectContaining({
    fixtureId: 'next', fieldingLineup: { C: 'Zoe' }, playerPositions: { Zoe: 'C' },
  }))
})

it('allows scorer tournament setup without writing the shared tournament list', () => {
  render(<GameSetupPage canRememberTournament={false} />)
  fireEvent.click(screen.getByText('Tournament'))
  fireEvent.change(screen.getByLabelText('Tournament Name'), { target: { value: 'Summer Cup' } })
  fireEvent.change(screen.getByLabelText('Opponent'), { target: { value: 'Opponent' } })
  fireEvent.click(screen.getByText('Confirm Details'))
  expect(screen.getByText('Details Confirmed')).toBeInTheDocument()
  expect(localStorage.getItem('sft_tournaments')).toBeNull()
  expect(getSetupDraft('default').tournamentName).toBe('Summer Cup')
})
