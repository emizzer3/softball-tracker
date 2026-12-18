import { useState } from 'react'

const PLAY_LABELS = {
  '1B': 'Single', '2B': 'Double', '3B': 'Triple', HR: 'Home run',
  BB: 'Walk', E: 'On error', FC: 'Fielder’s choice', SAC: 'Sac fly',
  G: 'Groundout', F: 'Flyout',
}

export default function RunReview({ state, players, dispatch, runs, battingHalf, finished, disabled = false }) {
  const [onlyUnassigned, setOnlyUnassigned] = useState(false)
  const [savedCredit, setSavedCredit] = useState('')
  const rows = []
  state.atBats.forEach((play, index) => {
    if (play.isOpponent || (play.half && play.half !== battingHalf)) return
    play.scorers?.forEach((player, slot) => {
      rows.push({ play, index, slot, player, automatic: play.outcome === 'HR' && player === play.batter })
    })
  })
  state.playLog.forEach((play, index) => {
    if (play.type === 'run' && !play.isOpponent && (!play.half || play.half === battingHalf)) {
      rows.push({ play, index, player: play.player })
    }
  })

  const unassigned = rows.filter(row => !row.player).length
  const missing = Math.max(0, runs - rows.length)
  const inningGroups = new Map()
  for (const row of rows) {
    if (onlyUnassigned && row.player) continue
    const inning = row.play.inning ?? 1
    if (!inningGroups.has(inning)) inningGroups.set(inning, [])
    inningGroups.get(inning).push(row)
  }

  if (runs === 0 && rows.length === 0) return null

  return (
    <details className={`rounded-xl border border-slate-200 bg-white text-left ${finished ? 'mb-4' : 'my-3'}`}>
      <summary className="min-h-12 cursor-pointer px-3 py-3 text-sm font-bold text-slate-900">
        <span>Run credits</span>
        <span className="ml-2 font-medium text-slate-600">
          {runs} scored · {rows.length - unassigned} assigned
          {unassigned > 0 && ` · ${unassigned} to assign`}
        </span>
      </summary>
      <div className="border-t border-slate-200 px-3 pb-3 pt-2">
        <p className="mb-2 text-xs text-slate-600">Choose who crossed home. The score, bases and RBI stay the same.</p>
        {missing > 0 && <p className="mb-2 rounded-md bg-slate-100 px-2 py-1.5 text-xs text-slate-700">
          {missing === 1 ? '1 run has' : `${missing} runs have`} no saved play to assign here.
        </p>}
        {rows.length > runs && <p className="mb-2 rounded-md bg-amber-100 px-2 py-1.5 text-xs text-slate-800">
          The number of run credits exceeds the team score. Check the scoring plays before saving.
        </p>}
        {(unassigned > 0 || onlyUnassigned) && (
          <button type="button" className="btn btn-outline btn-sm mb-2" aria-pressed={onlyUnassigned}
            onClick={() => setOnlyUnassigned(value => !value)}>
            Unassigned only
          </button>
        )}
        {[...inningGroups].sort(([a], [b]) => b - a).map(([inning, credits]) => (
          <section key={inning} aria-label={`Inning ${inning} run credits`} className="border-t border-slate-100 py-2">
            <h3 className="text-xs font-bold text-slate-600">Inning {inning}</h3>
            {credits.map(({ play, index, slot, player, automatic }) => {
              const description = play.batter ? `${play.batter} · ${PLAY_LABELS[play.outcome] ?? play.outcome}` : 'Manual run'
              const identity = slot == null ? 'Manual run' : `Runner ${slot + 1}`
              return (
                <div key={`${index}-${slot}`} className="mt-2 rounded-lg bg-slate-50 px-2 py-2">
                  <div className="text-xs text-slate-600">{description}</div>
                  {automatic ? (
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 text-sm">
                      <strong>{player}</strong><span className="text-xs text-slate-600">Automatic home run credit</span>
                    </div>
                  ) : (
                    <label className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                      <span>Scored by</span>
                      <select className="input min-h-11 min-w-0 flex-1" value={player || ''} disabled={disabled}
                        aria-label={`Scored by, inning ${inning}, ${description}, ${identity}`}
                        onChange={event => {
                          const name = event.target.value || null
                          if (dispatch({ type: 'credit', index, slot, player: name })) {
                            setSavedCredit(name ? `Run credited to ${name}.` : 'Run marked unassigned.')
                          }
                        }}>
                        <option value="">Unassigned</option>
                        {player && !players.includes(player) && <option value={player}>{player}</option>}
                        {players.map(name => <option key={name} value={name}
                          disabled={name !== player && play.scorers?.includes(name)}>{name}</option>)}
                      </select>
                    </label>
                  )}
                </div>
              )
            })}
          </section>
        ))}
        {onlyUnassigned && !unassigned && <p className="text-xs text-slate-600">All editable run credits have a name.</p>}
        <p role="status" className="text-xs text-slate-600">{savedCredit}</p>
      </div>
    </details>
  )
}
