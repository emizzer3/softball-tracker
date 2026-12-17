import { useEffect, useState } from 'react'
import { flushBetaActivity, queueBetaActivity, setBetaUsageConsent, sharesBetaUsage } from '../betaActivity'

export default function BetaUsage({ access }) {
  const [allowed, setAllowed] = useState(sharesBetaUsage)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!allowed) return
    const day = new Date().toISOString().slice(0, 10)
    const key = 'sft_beta_opened_day'
    try {
      if (localStorage.getItem(key) === day) return
      if (!queueBetaActivity(access.teamId, 'scorer_opened')) return
      localStorage.setItem(key, day)
      flushBetaActivity(access.teamId).catch(() => {})
    } catch {
      queueMicrotask(() => setError('Beta usage could not be queued on this device.'))
    }
  }, [access.teamId, allowed])

  function change(value) {
    try {
      setBetaUsageConsent(value)
      setAllowed(value)
      setError('')
    } catch {
      setError('This setting could not be saved.')
    }
  }

  return (
    <section className="card mb-3 text-sm">
      <h2 className="font-semibold mb-1">Beta data</h2>
      <p className="mb-2">Signed-in team data syncs to the beta server. Only verified team members can access it in the app.</p>
      <label className="flex gap-2 items-start">
        <input type="checkbox" checked={allowed} onChange={event => change(event.target.checked)} />
        <span>Share anonymous counts of app opens and games saved. These counts contain no names, email addresses or game scores.</span>
      </label>
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
