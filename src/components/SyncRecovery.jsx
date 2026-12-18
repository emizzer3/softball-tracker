import { useState } from 'react'
import { exportSyncConflicts, getGameConflictDetails, resolveGameConflict, pullAllData, flushQueue } from '../sync'

function GameVersion({ game }) {
  if (!game) return <span className="text-sm">Deleted from this version</span>
  return (
    <span className="block text-sm">
      <strong>{game.away} {game.awayScore ?? 0} – {game.homeScore ?? 0} {game.home}</strong>
      <span className="block text-xs text-slate-600">
        {game.date || 'Undated'} · {game.atBats?.length ?? 0} recorded at-bats · {game.playLog?.length ?? 0} logged plays
      </span>
    </span>
  )
}

export default function SyncRecovery({ teamId, conflicts, onChange }) {
  const [details, setDetails] = useState(null)
  const [choices, setChoices] = useState({})
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  function download() {
    try {
      const data = exportSyncConflicts(teamId)
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = 'dugout-relay-sync-recovery.json'
      anchor.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      setMessage('Recovery data exported, including any available cloud copies.')
    } catch {
      setMessage('Recovery data could not be exported. Keep this device’s data intact.')
    }
  }

  async function review() {
    setBusy(true)
    setChoices({})
    setDetails(null)
    setMessage('')
    try {
      await pullAllData(teamId)
      const next = getGameConflictDetails(teamId)
      setDetails(next)
      if (!next) setMessage('No current game versions are available for comparison. Reconnect and try again.')
      onChange()
    } catch {
      setMessage('The cloud copy could not be refreshed. Your saved games are still on this device.')
    } finally { setBusy(false) }
  }

  async function apply() {
    if (!details || busy) return
    setBusy(true)
    setMessage('')
    try {
      await resolveGameConflict(teamId, details, choices)
      setDetails(null)
      setChoices({})
      setMessage('Both versions were archived. Your selected games are saved on this device.')
      try { await flushQueue() } catch { /* The chosen version remains in the durable queue. */ }
      onChange()
    } catch (error) {
      setMessage(error.message)
    } finally { setBusy(false) }
  }

  return (
    <section className="mx-auto my-2 max-w-lg rounded-xl border border-amber-200 bg-white p-3 text-sm">
      <h2 className="font-bold">{conflicts.length ? 'Recover cloud changes' : 'Archived game recovery'}</h2>
      <p className="my-1 text-xs text-slate-600">Export recovery data to keep the original versions for comparison.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-outline btn-sm" onClick={download}>Export recovery data</button>
        {conflicts.includes('sft_games') && <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={review}>Compare game versions</button>}
      </div>
      {details && <div className="mt-3 space-y-3">
        <p className="text-xs text-slate-600">Choose the complete result to keep for each game. Both original versions will be archived on this device.</p>
        {details.conflicts.map(({ id, local, remote }) => (
          <fieldset key={id} className="rounded-lg border border-slate-200 p-2">
            <legend className="font-semibold">Conflicting game</legend>
            {[['local', local, 'This device'], ['remote', remote, 'Cloud copy']].map(([choice, game, label]) => (
              <label key={choice} className="my-1 flex items-start gap-2 rounded bg-slate-50 p-2">
                <input type="radio" name={`version-${id}`} value={choice}
                  checked={choices[id] === choice} onChange={() => setChoices(previous => ({ ...previous, [id]: choice }))} />
                <span className="min-w-0"><strong>{label}</strong><GameVersion game={game} /></span>
              </label>
            ))}
          </fieldset>
        ))}
        <button type="button" className="btn btn-primary btn-md"
          disabled={busy || !details.conflicts.every(game => Object.hasOwn(choices, game.id))} onClick={apply}>
          Keep selected versions
        </button>
      </div>}
      {message && <p role="status" className="mt-2 text-xs text-slate-700">{message}</p>}
    </section>
  )
}
