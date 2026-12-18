import { act, render, screen, fireEvent, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import SeasonStatsPage from '../pages/SeasonStatsPage'
import ViewerPage from '../pages/ViewerPage'
import { saveGame } from '../storage'

const games = [
  { id: 'old', date: '2025-05-01', home: 'Renegades', away: 'Older opponent',
    gameType: 'League', result: 'L', atBats: [{ batter: 'Older scorer', outcome: '1B' }] },
  { id: 'new', date: '2026-05-01', home: 'Renegades', away: 'New opponent',
    gameType: 'League', result: 'W', atBats: [{ batter: 'New scorer', outcome: 'HR' }] },
  { id: 'cup', date: '2026-05-02', home: 'Renegades', away: 'Cup opponent',
    gameType: 'Tournament', result: 'D', atBats: [{ batter: 'Cup scorer', outcome: '2B' }] },
  { id: 'undated', home: 'Renegades', away: 'Unknown opponent',
    result: 'D', atBats: [{ batter: 'Undated scorer', outcome: '1B' }] },
]

function filter(year, type) {
  fireEvent.change(screen.getByLabelText('Season'), { target: { value: year } })
  fireEvent.change(screen.getByLabelText('Game type'), { target: { value: type } })
}

it('refreshes an open season report when a game arrives from sync', () => {
  render(<SeasonStatsPage />)
  expect(screen.getByText('No games saved yet')).toBeInTheDocument()
  act(() => saveGame(games[1]))
  expect(screen.getByText('New scorer')).toBeInTheDocument()
})

it.each(['manager', 'viewer'])('scopes %s stats and record comparison to the selected games', role => {
  if (role === 'manager') {
    for (const game of games) saveGame(game)
    render(<SeasonStatsPage />)
  } else {
    render(<ViewerPage data={{ teamName: 'Renegades', sft_games: games }} />)
  }

  expect(screen.getByText('Undated scorer')).toBeInTheDocument()
  filter('2026', 'League')
  expect(screen.getByText('New scorer')).toBeInTheDocument()
  expect(screen.queryByText('Older scorer')).not.toBeInTheDocument()
  expect(screen.queryByText('Cup scorer')).not.toBeInTheDocument()
  expect(screen.queryByText('Undated scorer')).not.toBeInTheDocument()

  const comparison = within(screen.getByLabelText('Season record comparison'))
  expect(comparison.getByText('1 W · 0 L · 0 D')).toBeInTheDocument()
  expect(comparison.getByText('0 W · 1 L · 0 D')).toBeInTheDocument()

  filter('', '')
  expect(screen.getByText('Undated scorer')).toBeInTheDocument()
  expect(screen.getByText('Older scorer')).toBeInTheDocument()
})

it('shows the same season profile and analytics to both roles without viewer edit controls', async () => {
  const roster = [{ name: 'New scorer', type: 'SBH', active: true }]
  const game = {
    ...games[1], roster, playLog: [{ type: 'putout', fielder: 'New scorer' }],
    atBats: [
      { batter: 'New scorer', outcome: 'HR', rbi: 2 },
      { batter: 'New scorer', outcome: 'K', isOpponent: true },
    ],
  }
  for (const saved of [games[0], game]) saveGame(saved)
  const manager = render(<SeasonStatsPage />)
  filter('2026', 'League')
  expect(screen.getByRole('button', { name: 'Delete game' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Players' }))
  fireEvent.click(within(screen.getByRole('region', { name: 'Player profiles' })).getByRole('button', { name: 'New scorer' }))
  const managerProfile = screen.getByRole('dialog')
  const profileText = managerProfile.textContent
  const managerRateLabels = within(managerProfile).getByText('Batting average')
  expect(managerRateLabels.parentElement.textContent).toContain('1.000')
  expect(within(managerProfile).getByText('Putouts').parentElement.textContent).toBe('Putouts1')
  expect(within(managerProfile).getByText('2026 · League · SBH')).toBeInTheDocument()
  manager.unmount()

  render(<ViewerPage data={{ teamName: 'Renegades', sft_games: [games[0], game], sft_roster: roster }} />)
  filter('2026', 'League')
  for (const name of ['Batting', 'Team', 'Players', 'Cards', 'Trends']) {
    expect(screen.getByRole('button', { name })).toBeInTheDocument()
  }
  expect(screen.queryByRole('button', { name: 'Delete game' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Players' }))
  fireEvent.click(within(screen.getByRole('region', { name: 'Player profiles' })).getByRole('button', { name: 'New scorer' }))
  expect(screen.getByRole('dialog').textContent).toBe(profileText)
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Player card' }))
  expect(screen.getByText("New scorer's Card")).toBeInTheDocument()
})
