export function validateOrder(order, rosterMap) {
  if (order.length < 2) return 'Select at least two batters'
  if (new Set(order).size !== order.length) return 'Each batter must appear only once'
  if (order.some(name => !['BBH', 'SBH'].includes(rosterMap[name]))) {
    return 'Every batter needs a BBH or SBH type'
  }
  // Check every consecutive pair including the wrap-around (last → first)
  for (let i = 0; i < order.length; i++) {
    const curr = rosterMap[order[i]]
    const next = rosterMap[order[(i + 1) % order.length]]
    if (curr && next && curr === next) {
      return `${order[i]} and ${order[(i + 1) % order.length]} are both ${curr} — must alternate BBH/SBH`
    }
  }
  return null
}
