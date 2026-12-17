const bases = ['1st', '2nd', '3rd']

export default function RunnerSheet({ action, state, order, onPick, onClose }) {
  const editing = action.type === 'base'
  const removing = action.delta === -1
  const out = action.type === 'runnerOut'
  const title = editing ? bases[action.index] + ' base' : removing ? 'Remove which run?' :
    out ? 'Which runner is out?' : 'Who scored?'
  const current = state.runners || []
  const last = state.atBats.at(-1)
  const button = 'btn btn-ghost border border-gray-200 min-h-12'
  return (
    <div className="fixed inset-0 bg-black/50 flex items-end justify-center z-50">
      <section role="dialog" aria-label={title} aria-modal="true"
        className="w-full max-w-lg rounded-t-2xl bg-white p-4 pb-safe max-h-[88dvh] overflow-auto">
        <h3 className="font-black text-lg">{title}</h3>
        <p className="text-sm text-gray-600 mb-3">
          {editing ? 'Select a player to place or move them here.' :
            out ? 'Recording an out clears that base.' :
            removing ? 'Adjust the bases afterwards if needed.' :
            action.type === 'rbi' ? 'Adds a run and an RBI to the last play.' : 'Adds a run without an RBI.'}
        </p>
        <div className="grid grid-cols-2 gap-2">
          {removing ? last.scorers.map((name,i) =>
            last.outcome === 'HR' && name === last.batter ? null :
              <button key={i} className={button} onClick={() => onPick({ creditIndex: i })}>{name || 'Unknown runner'}</button>
          ) : <>
            {!editing && state.bases.map((on,i) => on && (
              <button key={i} className="btn btn-primary min-h-12" onClick={() => onPick({ index: i })}>
                {bases[i]} · {current[i] || 'Unknown'}
              </button>
            ))}
            {!out && order.map(player => {
              const i = current.indexOf(player)
              if (!editing && i >= 0) return null
              if (action.type === 'rbi' && last.scorers?.includes(player)) return null
              return <button key={player} className={button}
                onClick={() => onPick({ player, occupied: true })}>
                {player}{i >= 0 ? ' · ' + bases[i] : ''}
              </button>
            })}
            {editing && state.bases[action.index] &&
              <button className={button} onClick={() => onPick({ occupied: false })}>Clear base</button>}
            <button className={button} onClick={() => onPick(out ? { offBase: true } : { occupied: true })}>
              {out ? 'Runner already cleared' : 'Unknown runner'}
            </button>
          </>}
        </div>
        <button className="btn btn-ghost w-full mt-3 mb-4" onClick={onClose}>Cancel</button>
      </section>
    </div>
  )
}
