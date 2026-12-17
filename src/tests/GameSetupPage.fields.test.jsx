import { render, screen, fireEvent } from '@testing-library/react'
import { beforeEach, expect, it } from 'vitest'
import GameSetupPage from '../pages/GameSetupPage'
import { getSetupDraft, saveSetupDraft, setDivision } from '../storage'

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
