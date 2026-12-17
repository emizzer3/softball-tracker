import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

it('opens sample season stats without changing saved team or game data', async () => {
  vi.stubEnv('VITE_WEB_BETA', 'true')
  const oldUrl = window.location.href
  const savedGames = JSON.stringify([{ id: 'existing-game' }])
  window.history.replaceState({}, '', '/?sample-stats')
  localStorage.setItem('sft_games', savedGames)
  try {
    const { default: App } = await import('../App.jsx')
    const { newBetaPractice, sampleSeason } = await import('../webBeta.js')
    expect(sampleSeason.sft_roster.map(player => player.type)).toEqual(
      Array.from({ length: 10 }, (_, index) => index % 2 ? 'SBH' : 'BBH'),
    )
    expect(newBetaPractice().battingOrder).toHaveLength(10)
    for (const game of sampleSeason.sft_games) {
      const teamAtBats = game.atBats.filter(atBat => !atBat.isOpponent)
      expect(new Set(teamAtBats.map(atBat => atBat.batter)).size).toBe(10)
      expect(teamAtBats.reduce((runs, atBat) => runs + atBat.scorers.length, 0)).toBe(game.awayScore)
    }
    render(<App />)
    expect(screen.getByRole('heading', { name: 'Wildcats sample stats' })).toBeInTheDocument()
    expect(screen.getByText('Fictional sample games')).toBeInTheDocument()
    expect(screen.getAllByText('Millie Harris').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Sophie Taylor').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: 'Team', exact: true }))
    expect(screen.getByText('Runs Scored vs Allowed')).toBeInTheDocument()
    expect(screen.getByText('Situational Hitting')).toBeInTheDocument()
    expect(screen.getByText('Wildcats @ Kestrels')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'View', exact: true })).toHaveLength(3)
    fireEvent.click(screen.getAllByRole('button', { name: 'View', exact: true })[0])
    expect(screen.getByRole('button', { name: /summary/i })).toBeInTheDocument()
    expect(localStorage.getItem('sft_games')).toBe(savedGames)
    expect(localStorage.getItem('sft_team')).toBeNull()
  } finally {
    vi.unstubAllEnvs()
    window.history.replaceState({}, '', oldUrl)
  }
})
