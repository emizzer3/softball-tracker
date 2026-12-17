export default function RunReview({ state, players, dispatch }) {
  const rows = []
  state.atBats.forEach((play, index) => {
    if (play.isOpponent) return
    play.scorers?.forEach((player, slot) => {
      if (play.outcome === 'HR' && player === play.batter) return
      rows.push({ play, index, slot, player })
    })
  })
  state.playLog.forEach((play, index) => {
    if (play.type === 'run' && !play.isOpponent) rows.push({ play, index, player: play.player })
  })
  if (!rows.length) return null
  return (
    <details className="live-detail text-left mb-3">
      <summary>Review run credits</summary>
      <p className="text-sm mb-2">Change who scored without changing the score or bases. Home run batters are credited automatically.</p>
      {rows.sort((a,b) => b.play.inning - a.play.inning).map(({ play, index, slot, player }) => (
        <label className="flex items-center gap-2 mb-2 text-sm" key={index + '-' + slot}>
          <span className="flex-1">Inning {play.inning} · {play.batter || 'Manual run'}</span>
          <select className="input w-1/2" value={player || ''}
            onChange={e => dispatch({ type: 'credit', index, slot, player: e.target.value || null })}>
            <option value="">Unassigned</option>
            {players.map(name => <option key={name} disabled={name !== player && play.scorers?.includes(name)}>{name}</option>)}
          </select>
        </label>
      ))}
    </details>
  )
}
