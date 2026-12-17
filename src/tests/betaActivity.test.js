import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { _setClientForTesting } from '../sync'

beforeEach(() => {
  localStorage.clear()
  vi.resetModules()
  vi.stubEnv('VITE_WEB_BETA','true')
  vi.stubEnv('VITE_TEAM_AUTH','true')
})
afterEach(() => {
  vi.unstubAllEnvs()
  _setClientForTesting(undefined)
})

it('never queues counts before opt-in and removes unsent metrics when disabled', async () => {
  const beta = await import('../betaActivity')
  expect(beta.queueBetaActivity('team-1','game_saved')).toBe(false)
  beta.setBetaUsageConsent(true)
  expect(beta.queueBetaActivity('team-1','game_saved')).toBe(true)
  beta.setBetaUsageConsent(false)
  expect(JSON.parse(localStorage.getItem('sft_beta_activity'))).toEqual([])
})

it('queues only the selected practice fields and retries with the same receipt', async () => {
  const beta = await import('../betaActivity')
  const sync = await import('../sync')
  const rpc = vi.fn().mockResolvedValueOnce({ error: new Error('offline') }).mockResolvedValue({ error: null })
  sync._setClientForTesting({ rpc })
  const game = {
    betaSubmission: '00000000-0000-4000-8000-000000000001', home: 'private name',
    homeScore: 5, awayScore: 3, lastInning: 7, atBats: [{ batter: 'private player' }],
  }
  beta.queueBetaActivity('team-1','practice_saved',game)
  beta.queueBetaActivity('team-1','practice_saved',game)
  await beta.flushBetaActivity('another-team')
  expect(rpc).not.toHaveBeenCalled()
  await expect(beta.flushBetaActivity('team-1')).rejects.toThrow('offline')
  await beta.flushBetaActivity('team-1')
  const args = {
    target_team:'team-1', submission:game.betaSubmission, event_kind:'practice_saved',
    home_runs:5, away_runs:3, innings:7, plate_appearances:1,
  }
  expect(rpc.mock.calls).toEqual([['record_beta_activity',args],['record_beta_activity',args]])
  expect(JSON.parse(localStorage.getItem('sft_beta_activity'))).toEqual([])
})
