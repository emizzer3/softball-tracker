import { INFIELD_RADIUS, FENCE_RADIUS, FIELD_HOME, FIELD_FIRST, FIELD_SECOND, FIELD_THIRD, FIELD_LF, FIELD_RF } from './softballFieldConstants'

export default function FieldSurface() {
  return (
    <g pointerEvents="none" aria-hidden="true">
      {/* Outfield grass wedge */}
      <path
        d={`M ${FIELD_HOME[0]},${FIELD_HOME[1]} L ${FIELD_LF[0]},${FIELD_LF[1]} A ${FENCE_RADIUS},${FENCE_RADIUS} 0 0,1 ${FIELD_RF[0]},${FIELD_RF[1]} Z`}
        fill="#86efac" opacity="0.35"
      />
      {/* Infield dirt */}
      <circle cx={FIELD_HOME[0]} cy={FIELD_FIRST[1]} r={INFIELD_RADIUS} fill="#d4a264" opacity="0.3" />
      {/* Foul lines */}
      <line x1={FIELD_HOME[0]} y1={FIELD_HOME[1]} x2={FIELD_LF[0]} y2={FIELD_LF[1]} stroke="#94a3b8" strokeWidth={1.5} strokeDasharray="5 3" />
      <line x1={FIELD_HOME[0]} y1={FIELD_HOME[1]} x2={FIELD_RF[0]} y2={FIELD_RF[1]} stroke="#94a3b8" strokeWidth={1.5} strokeDasharray="5 3" />
      {/* Outfield fence arc */}
      <path d={`M ${FIELD_LF[0]},${FIELD_LF[1]} A ${FENCE_RADIUS},${FENCE_RADIUS} 0 0,1 ${FIELD_RF[0]},${FIELD_RF[1]}`}
        fill="none" stroke="#94a3b8" strokeWidth={1.5} />
      {/* Base paths */}
      <line x1={FIELD_HOME[0]} y1={FIELD_HOME[1]} x2={FIELD_FIRST[0]}  y2={FIELD_FIRST[1]}  stroke="#475569" strokeWidth={1.5} />
      <line x1={FIELD_FIRST[0]}  y1={FIELD_FIRST[1]}  x2={FIELD_SECOND[0]} y2={FIELD_SECOND[1]} stroke="#475569" strokeWidth={1.5} />
      <line x1={FIELD_SECOND[0]} y1={FIELD_SECOND[1]} x2={FIELD_THIRD[0]}  y2={FIELD_THIRD[1]}  stroke="#475569" strokeWidth={1.5} />
      <line x1={FIELD_THIRD[0]}  y1={FIELD_THIRD[1]}  x2={FIELD_HOME[0]}   y2={FIELD_HOME[1]}   stroke="#475569" strokeWidth={1.5} />
      {/* Pitcher's mound */}
      <circle cx={FIELD_HOME[0]} cy={FIELD_FIRST[1]} r={5} fill="#c9a87c" stroke="#a07840" strokeWidth={1} />
      {/* Bases */}
      {[FIELD_FIRST, FIELD_SECOND, FIELD_THIRD].map(([bx, by], i) => (
        <rect key={i} x={bx-4} y={by-4} width={8} height={8}
          transform={`rotate(45,${bx},${by})`}
          fill="white" stroke="#475569" strokeWidth={1.5} />
      ))}
      {/* Home plate */}
      <polygon
        points={`${FIELD_HOME[0]},${FIELD_HOME[1]-5} ${FIELD_HOME[0]-5},${FIELD_HOME[1]-3} ${FIELD_HOME[0]-4},${FIELD_HOME[1]+4} ${FIELD_HOME[0]+4},${FIELD_HOME[1]+4} ${FIELD_HOME[0]+5},${FIELD_HOME[1]-3}`}
        fill="#64748b"
      />
    </g>
  )
}
