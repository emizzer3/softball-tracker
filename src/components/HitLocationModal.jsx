import { useState } from 'react'
import { SoftballField } from './SoftballField'
import { depthLabel, HIT_COLORS, isBaseHit, isFairTerritory } from './softballFieldConstants'

// ── Hit location modal ────────────────────────────────────────────────────────
export default function HitLocationModal({ batter, outcomeCode, onConfirm, onSkip }) {
  const [location, setLocation] = useState(null)
  const isHit = isBaseHit(outcomeCode)
  const foulHit = location && isHit && !isFairTerritory(location)
  const canSave = Boolean(location && !foulHit)
  const label = isHit ? 'Where did the ball land?' : 'Where was the ball hit?'

  return (
    <div className="fixed inset-0 bg-black/50 flex items-end justify-center z-50">
      <div className="bg-white rounded-t-2xl w-full max-w-lg max-h-[96dvh] pb-safe flex flex-col">
        <div className="p-4 pb-0 overflow-y-auto">
          <div className="flex items-center justify-between mb-1">
            <h3 className="font-bold">{label}</h3>
            <span className={`font-black text-sm px-2 py-0.5 rounded text-white`}
              style={{ background: HIT_COLORS[outcomeCode] || '#6b7280' }}>
              {outcomeCode}
            </span>
          </div>
          <p className="text-sm text-gray-600 mb-1 font-medium">{batter}</p>
          <p role="status" className="text-sm text-gray-600 mb-3">
            {foulHit ? 'That spot is foul. Tap on or inside the foul lines to save a hit location.'
              : location ? depthLabel(location) : 'Tap to estimate depth. Tap again to move the marker.'}
          </p>

          <div className="rounded-xl overflow-hidden border border-gray-200 bg-green-900/10 mb-4 mx-auto" style={{ maxWidth: "min(100%, 68dvh)" }}>
            <SoftballField onLocationSelect={setLocation} />
          </div>
        </div>

        <div className="flex gap-2 p-4 pt-3 border-t border-gray-100 shrink-0">
          <button type="button" onClick={onSkip} className="btn btn-ghost btn-md flex-1">Skip</button>
          <button
            type="button"
            onClick={() => onConfirm({ ...location, fieldVersion: 2 })}
            disabled={!canSave}
            className={`btn btn-md flex-1 ${canSave ? 'btn-success' : 'btn-ghost opacity-50'}`}
          >
            {location ? '✓ Save Location' : 'Tap field first'}
          </button>
        </div>
      </div>
    </div>
  )
}
