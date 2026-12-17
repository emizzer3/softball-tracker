import { useState } from 'react'
import FieldSurface from './FieldSurface'
import { FIELD_W, FIELD_H, HIT_COLORS } from './softballFieldConstants'

export function SoftballField({ atBats = [], onLocationSelect, size = 280 }) {
  const [loc, setLoc] = useState(null)

  function handleClick(e) {
    if (!onLocationSelect) return
    const svg = e.currentTarget
    const rect = svg.getBoundingClientRect()
    // Convert screen coords → SVG viewBox coords
    const svgX = ((e.clientX - rect.left)  / rect.width)  * FIELD_W
    const svgY = ((e.clientY - rect.top)   / rect.height) * FIELD_H
    const pt = { x: Math.round(svgX), y: Math.round(svgY) }
    setLoc(pt)
    onLocationSelect(pt)
  }

  const displayLoc = loc   // local preview dot while placing

  return (
    <svg
      viewBox={`0 0 ${FIELD_W} ${FIELD_H}`}
      width={size}
      className="w-full"
      style={{ cursor: onLocationSelect ? 'crosshair' : 'default', touchAction: 'none' }}
      onClick={handleClick}
    >
      <FieldSurface />
      {/* Saved hit location dots from previous at-bats */}
      {atBats.filter(ab => ab.hitLocation).map(ab => (
        <g key={ab.id}>
          <circle cx={ab.hitLocation.x} cy={ab.hitLocation.y} r={7}
            fill={HIT_COLORS[ab.outcome] || '#6b7280'} opacity={0.7} stroke="white" strokeWidth={1.5} />
        </g>
      ))}
      {/* Current placement preview */}
      {displayLoc && (
        <g>
          <circle cx={displayLoc.x} cy={displayLoc.y} r={10} fill="rgba(239,68,68,0.25)" />
          <circle cx={displayLoc.x} cy={displayLoc.y} r={5}  fill="#ef4444" stroke="white" strokeWidth={2} />
        </g>
      )}
    </svg>
  )
}
