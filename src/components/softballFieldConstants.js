// ── Softball field SVG constants ──────────────────────────────────────────────
// viewBox 280×260  home plate at (140, 250)
export const FIELD_W = 280, FIELD_H = 260
export const FIELD_HOME = [140, 250]
export const FIELD_FIRST  = [175, 215]
// Opposite corner of the square formed by home, first and third.
export const FIELD_SECOND = [FIELD_HOME[0], 2 * FIELD_FIRST[1] - FIELD_HOME[1]]
export const FIELD_THIRD  = [105, 215]
export const FIELD_LF = [9,   119]   // left foul line end  (r≈185 at 45° from home)
export const FIELD_RF = [271, 119]   // right foul line end

export const HIT_COLORS = {
  '1B': '#22c55e', '2B': '#16a34a', '3B': '#15803d', 'HR': '#14532d',
  'F': '#ef4444', 'G': '#dc2626', 'SAC': '#f97316',
  'E': '#f59e0b', 'FC': '#f59e0b',
}

export const INFIELD_RADIUS = 43
export const FENCE_RADIUS = Math.hypot(FIELD_LF[0] - FIELD_HOME[0], FIELD_LF[1] - FIELD_HOME[1])

export function infieldHit({ x, y, fieldVersion }) {
  // Earlier charts used a larger infield. Preserve historical statistical zones.
  if (fieldVersion !== 2) return Math.hypot(x - 140, y - 200) <= 73
  return Math.hypot(x - FIELD_HOME[0], y - FIELD_FIRST[1]) <= INFIELD_RADIUS
}

export function isFairTerritory({ x, y }) {
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > FIELD_W || y < 0 || y > FIELD_H) return false
  const dx = x - FIELD_HOME[0], dy = y - FIELD_HOME[1]
  const sideOfLine = ([lineX, lineY]) => (lineX - FIELD_HOME[0]) * dy - (lineY - FIELD_HOME[1]) * dx
  return sideOfLine(FIELD_LF) >= 0 && sideOfLine(FIELD_RF) <= 0
}

export function isBaseHit(code) {
  return ['1B', '2B', '3B', 'HR'].includes(code)
}

export function depthLabel({ x, y }) {
  const dx = x - FIELD_HOME[0], dy = FIELD_HOME[1] - y
  if (!isFairTerritory({ x, y })) return 'Outside the foul lines'
  if (infieldHit({ x, y, fieldVersion: 2 })) return 'Estimated depth · Infield'
  // Divide the illustrated outfield into thirds along the direction of the hit.
  const distance = Math.hypot(dx, dy)
  const centre = FIELD_HOME[1] - FIELD_FIRST[1]
  const offset = centre * dy / distance
  const edge = offset + Math.sqrt(INFIELD_RADIUS ** 2 - centre ** 2 + offset ** 2)
  const fraction = (distance - edge) / (FENCE_RADIUS - edge)
  const depth = fraction < 1/3 ? 'Shallow' : fraction < 2/3 ? 'Mid' : 'Deep'
  return `Estimated depth · ${depth} outfield`
}
