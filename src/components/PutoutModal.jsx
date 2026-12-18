import { useState } from 'react'
import { maxPutoutCount } from '../scoring'

function AdditionalOut({ label, players, putout, assister, setPutout, setAssister }) {
  return (
    <section aria-label={label} className="mt-3 mb-2">
      <div className="flex items-center gap-2 mb-1.5">
        <span className="text-xs font-bold uppercase tracking-wide text-gray-500">{label} — who got the runner?</span>
        <span className="text-xs bg-red-100 text-red-600 font-semibold px-1.5 py-0.5 rounded">PO</span>
        <span className="text-xs text-gray-400">(optional)</span>
      </div>
      <div className="grid grid-cols-4 gap-1">
        {players.map(({ name, pos }) => (
          <button key={name} onClick={() => {
            setPutout(putout === name ? '' : name)
            if (assister === name || putout === name) setAssister('')
          }} className={`btn btn-sm flex flex-col h-auto py-1.5 gap-0 ${putout === name ? 'btn-primary' : 'btn-ghost'}`}
            aria-label={`${label} putout: ${name}`}>
            <span className="text-xs font-black leading-tight">{pos}</span>
            <span className="text-xs leading-tight">{name.split(' ')[0]}</span>
          </button>
        ))}
      </div>
      {putout && (
        <>
          <div className="flex items-center gap-2 mb-1.5 mt-2">
            <span className="text-xs font-bold uppercase tracking-wide text-gray-500">Who threw it? (optional)</span>
            <span className="text-xs bg-amber-100 text-amber-600 font-semibold px-1.5 py-0.5 rounded">A</span>
          </div>
          <div className="grid grid-cols-4 gap-1">
            {players.filter(p => p.name !== putout).map(({ name, pos }) => (
              <button key={name} onClick={() => setAssister(assister === name ? '' : name)}
                className={`btn btn-sm flex flex-col h-auto py-1.5 gap-0 ${assister === name ? 'btn-warning' : 'btn-ghost'}`}
                aria-label={`${label} assist: ${name}`}>
                <span className="text-xs font-black leading-tight">{pos}</span>
                <span className="text-xs leading-tight">{name.split(' ')[0]}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  )
}

// Bottom sheet: record who made a groundout or flyout
export default function PutoutModal({ outCode, battingOrder, playerPositions, bases = [false,false,false], outs = 0, hideFielders = false, onConfirm, onSkip }) {
  const [putoutPlayer,  setPutoutPlayer]  = useState('')
  const [assistPlayer,  setAssistPlayer]  = useState('')
  const [doublePlay,    setDoublePlay]    = useState(false)
  const [triplePlay,    setTriplePlay]    = useState(false)
  const [putoutPlayer2, setPutoutPlayer2] = useState('')
  const [assistPlayer2, setAssistPlayer2] = useState('')
  const [putoutPlayer3, setPutoutPlayer3] = useState('')
  const [assistPlayer3, setAssistPlayer3] = useState('')

  const players = battingOrder.map(name => ({
    name,
    pos: playerPositions?.[name] || '?',
  }))

  const label = outCode === 'G' ? 'Groundout' : outCode === 'FC' ? "Fielder's Choice" : outCode === 'SAC' ? 'Sacrifice Fly Catch' : 'Flyout'
  const availableOuts = maxPutoutCount({ bases, outs }, outCode)
  const canDP = availableOuts >= 2
  const canTP = availableOuts >= 3
  // When we're batting, hide the fielder selection (those would be opponent fielders we don't track)
  const showFielders = !hideFielders

  return (
    <div className="fixed inset-0 bg-black/50 flex items-end z-50">
      <div className="bg-white rounded-t-2xl w-full p-4 max-h-[85vh] overflow-y-auto">
        <div className="flex items-center gap-2 mb-1">
          <span className="text-lg">🧤</span>
          <h3 className="font-bold">Record {label}</h3>
        </div>
        <p className="text-xs text-gray-500 mb-4">
          {showFielders
            ? 'Tap the fielder who got the out. Tap a second player if there was an assist (they threw it to get the out). Skip if unsure.'
            : 'Toggle Double Play if the opposing team got a second out on this play.'}
        </p>

        {showFielders && (
          <div className="mb-3">
            <div className="flex items-center gap-2 mb-2">
              <span className="text-xs font-bold uppercase tracking-wide text-gray-500">Who got the out?</span>
              <span className="text-xs bg-red-100 text-red-600 font-semibold px-1.5 py-0.5 rounded">PO</span>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {players.map(({ name, pos }) => (
                <button
                  key={name}
                  aria-label={`Putout: ${name} (${pos})`}
                  onClick={() => {
                    setPutoutPlayer(name)
                    if (assistPlayer === name) setAssistPlayer('')
                  }}
                  className={`btn btn-sm flex flex-col h-auto py-1.5 gap-0 ${putoutPlayer === name ? 'btn-primary' : 'btn-ghost'}`}
                >
                  <span className="text-xs font-black leading-tight">{pos}</span>
                  <span className="text-xs leading-tight">{name.split(' ')[0]}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {showFielders && putoutPlayer && (
          <div className="mb-4">
            <div className="flex items-center gap-2 mb-2">
              <span className="text-xs font-bold uppercase tracking-wide text-gray-500">Who threw/relayed? (optional)</span>
              <span className="text-xs bg-amber-100 text-amber-600 font-semibold px-1.5 py-0.5 rounded">A</span>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {players.filter(p => p.name !== putoutPlayer).map(({ name, pos }) => (
                <button
                  key={name}
                  aria-label={`Assist: ${name} (${pos})`}
                  onClick={() => setAssistPlayer(prev => prev === name ? '' : name)}
                  className={`btn btn-sm flex flex-col h-auto py-1.5 gap-0 ${assistPlayer === name ? 'btn-warning' : 'btn-ghost'}`}
                >
                  <span className="text-xs font-black leading-tight">{pos}</span>
                  <span className="text-xs leading-tight">{name.split(' ')[0]}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Double-play / Triple-play toggles — only for FC/G with runners on base */}
        {canDP && (
          <div className="mt-3 mb-3 p-2 border-2 border-dashed border-red-300 bg-red-50 rounded-lg space-y-2">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={doublePlay || triplePlay}
                onChange={e => {
                  setDoublePlay(e.target.checked)
                  if (!e.target.checked) setTriplePlay(false)
                }}
                className="w-4 h-4 accent-red-600"
              />
              <span className="text-sm font-bold text-red-700">⚡ Double Play</span>
              <span className="text-xs text-red-600/80">— records a second out</span>
            </label>
            {canTP && (doublePlay || triplePlay) && (
              <label className="flex items-center gap-2 cursor-pointer pl-6">
                <input
                  type="checkbox"
                  checked={triplePlay}
                  onChange={e => setTriplePlay(e.target.checked)}
                  className="w-4 h-4 accent-red-800"
                />
                <span className="text-sm font-bold text-red-900">⚡⚡ Triple Play</span>
                <span className="text-xs text-red-800/80">— records a third out</span>
              </label>
            )}
          </div>
        )}

        {showFielders && (doublePlay || triplePlay) && (
          <AdditionalOut label="2nd out" players={players} putout={putoutPlayer2} assister={assistPlayer2}
            setPutout={setPutoutPlayer2} setAssister={setAssistPlayer2} />
        )}
        {showFielders && triplePlay && (
          <AdditionalOut label="3rd out" players={players} putout={putoutPlayer3} assister={assistPlayer3}
            setPutout={setPutoutPlayer3} setAssister={setAssistPlayer3} />
        )}

        <div className="flex gap-2 mt-2">
          <button onClick={() => onSkip(doublePlay || triplePlay, triplePlay)} className="btn btn-ghost btn-md flex-1">
            {showFielders ? 'Skip fielders' : 'Skip'}
          </button>
          <button
            onClick={() => onConfirm(putoutPlayer, assistPlayer, doublePlay || triplePlay, triplePlay, putoutPlayer2 || null, assistPlayer2 || null, putoutPlayer3 || null, assistPlayer3 || null)}
            disabled={showFielders && !putoutPlayer}
            className="btn btn-success btn-md flex-1"
          >
            ✓ Log {triplePlay ? 'Triple ' : doublePlay ? 'Double ' : ''}Play
          </button>
        </div>
      </div>
    </div>
  )
}
