import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { runSummary } from '../runs'
import { score } from '../scoring'

it('opens sample season stats without changing saved team or game data', async () => {
  vi.stubEnv('VITE_WEB_BETA', 'true')
  const oldUrl = window.location.href
  const savedGames = JSON.stringify([{ id: 'existing-game' }])
  window.history.replaceState({}, '', '/?sample-stats')
  localStorage.setItem('sft_games', savedGames)
  try {
    const { default: App } = await import('../App.jsx')
    const { newBetaPractice, sampleSeason } = await import('../webBeta.js')
    expect(sampleSeason.sft_roster).toHaveLength(14)
    const practice = newBetaPractice()
    expect(practice.battingOrder).toHaveLength(10)
    const sbhWalk = score(practice, { type: 'outcome', code: 'BB' })
    expect(sbhWalk.gameState.runners[0]).toBe('Beth Davies')
    const bbhWalk = score(sbhWalk, { type: 'outcome', code: 'BB' })
    expect(bbhWalk.gameState.runners[1]).toBe('George Wilson')
    for (const game of sampleSeason.sft_games) {
      const teamAtBats = game.atBats.filter(atBat => !atBat.isOpponent)
      expect(new Set(teamAtBats.map(atBat => atBat.batter)).size).toBe(10)
      const types = game.battingOrder.map(name => game.roster.find(player => player.name === name)?.type)
      expect(types).toEqual(Array.from({ length: 10 }, (_, index) =>
        index % 2 ? (types[0] === 'BBH' ? 'SBH' : 'BBH') : types[0],
      ))
      const runs = runSummary(game)
      expect(runs.confirmed + runs.inferred + runs.missing).toBe(game.weAreHome ? game.homeScore : game.awayScore)
      expect(teamAtBats.every(atBat => Number.isInteger(atBat.finalBalls) && Number.isInteger(atBat.finalStrikes))).toBe(true)
      const putouts = game.playLog.filter(play => play.fielder && ['putout', 'runnerOut'].includes(play.type))
      expect(putouts.length).toBeGreaterThanOrEqual(18)
      expect(putouts.length).toBeLessThanOrEqual(21)
    }
    render(<App />)
    expect(screen.getByRole('heading', { name: 'Wildcats sample stats' })).toBeInTheDocument()
    expect(screen.getByText('Anonymised match records')).toBeInTheDocument()
    expect(screen.getByText(/simulated for this demo/)).toBeInTheDocument()
    expect(screen.queryByText(/^\d+\*$/)).not.toBeInTheDocument()
    expect(screen.getByText(/Runs · \d+ estimated/)).toBeInTheDocument()
    expect(screen.getAllByText('Alfie Turner').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Oliver Shaw').length).toBeGreaterThan(0)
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
