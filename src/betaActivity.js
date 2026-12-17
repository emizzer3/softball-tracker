import { getSupabase } from './sync'

const queueKey = 'sft_beta_activity'
const consentKey = 'sft_beta_usage_consent'
export const betaCloudEnabled = import.meta.env.VITE_WEB_BETA === 'true' &&
  import.meta.env.VITE_TEAM_AUTH === 'true'

const pending = () => JSON.parse(localStorage.getItem(queueKey) || '[]')

export function sharesBetaUsage() {
  return localStorage.getItem(consentKey) === 'yes'
}

export function setBetaUsageConsent(allowed) {
  localStorage.setItem(consentKey, allowed ? 'yes' : 'no')
  if (!allowed) {
    localStorage.setItem(queueKey, JSON.stringify(pending().filter(item => item.event_kind === 'practice_saved')))
  }
}

export function betaReportFields(game) {
  return {
    home_runs: game.homeScore,
    away_runs: game.awayScore,
    innings: Math.min(99, Math.max(1, game.lastInning ?? 1)),
    plate_appearances: game.atBats?.length ?? 0,
  }
}

export function queueBetaActivity(teamId, kind, practiceGame) {
  const practice = kind === 'practice_saved'
  if (!betaCloudEnabled || !teamId || (!practice && !sharesBetaUsage())) return false
  const items = pending()
  if (items.length >= 100) throw new Error('Beta submissions are waiting to sync.')
  const submission = practice ? practiceGame.betaSubmission : crypto.randomUUID()
  if (!submission) return false
  if (items.some(item => item.submission === submission)) return true
  items.push({
    target_team: teamId,
    submission,
    event_kind: kind,
    ...(practice ? betaReportFields(practiceGame) : {}),
  })
  localStorage.setItem(queueKey, JSON.stringify(items))
  return true
}

let running = Promise.resolve()
export function flushBetaActivity(teamId) {
  if (!betaCloudEnabled || !teamId) return Promise.resolve()
  const send = async () => {
    const client = getSupabase()
    if (!client || !navigator.onLine) return
    for (const item of pending().filter(item => item.target_team === teamId)) {
      if (!pending().some(next => next.submission === item.submission)) continue
      if (item.event_kind !== 'practice_saved' && !sharesBetaUsage()) continue
      const { error } = await client.rpc('record_beta_activity', item)
      if (error) throw error
      localStorage.setItem(queueKey, JSON.stringify(pending().filter(next => next.submission !== item.submission)))
    }
  }
  const result = running.then(send)
  running = result.catch(() => {})
  return result
}
