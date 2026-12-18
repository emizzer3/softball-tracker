// Old scorebooks recorded occupancy AFTER each play, not runner identities.
// Reconstruct in lead-runner order, within one half-inning only. Never persist
// these estimates as recorded plays. An unnamed slot stays unknown.
function replay(plays, substitutions) {
  let queue = []
  const likely = [], edited = [], departures = []
  for (const ab of plays) {
    if (Array.isArray(ab.scorers)) break // modern plays carry their own evidence
    const code = ab.outcome
    const remaining = Array.isArray(ab.bases) ? ab.bases.filter(Boolean).length : null
    const homeRun = code === 'HR'
    const runs = Math.min(3, Math.max(0, (ab.runs ?? (ab.rbi || 0)) - Number(homeRun)))
    // A legacy FC removed the lead runner, sometimes overwriting first too.
    if (code === 'FC') queue.shift()
    const reaches = ['1B','2B','3B','E','BB','HBP','FC'].includes(code)
    const next = reaches && remaining ? 1 : 0
    if (remaining === null) { queue = []; continue }
    // Missing runners in the old snapshot may have been added manually.
    // Don't credit a trailing batter for an unidentified lead runner.
    const survivors = Math.max(0, remaining - next)
    const crossed = queue.splice(0, runs)
    // RBI edits changed the score but did not update the old base snapshot.
    // Remove those lead runners now, before the next play's snapshot catches up.
    const supported = Math.max(0, queue.length + crossed.length - survivors)
    likely.push(...crossed.slice(0, supported))
    edited.push(...crossed.slice(supported))
    if (queue.length > survivors) {
      const lost = queue.splice(0, queue.length - survivors)
      if (code !== 'FC' && !homeRun) departures.push(...lost)
      // A runner out or base correction could have removed a trailing runner.
      if (queue.length) queue.fill(null)
    }
    while (queue.length + runs < survivors) queue.unshift(null)
    if (next) queue.push(ab.batter)
    if (homeRun) queue = []
  }
  const valid = name => name && !substitutions.has(name)
  return { likely: likely.filter(valid), edited: edited.filter(valid), departures: departures.filter(valid) }
}

export function runSummary(game) {
  const home = (game.weAreHome ?? game.setup?.weAreHome) !== false
  const side = home ? 'home' : 'away'
  const innings = new Map()
  function group(i = 1) {
    if (!innings.has(i)) innings.set(i, { plays: [], recorded: [], subs: new Set(), unknown: 0 })
    return innings.get(i)
  }
  for (const ab of game.atBats || []) {
    if (ab.isOpponent) continue
    const row = group(ab.inning)
    row.plays.push(ab)
    if (Array.isArray(ab.scorers)) {
      for (const player of ab.scorers) {
        if (player) row.recorded.push(player)
        else row.unknown++
      }
    } else if (ab.outcome === 'HR' && ab.batter) row.recorded.push(ab.batter)
  }
  for (const play of game.playLog || []) {
    if (play.isOpponent || (play.half && play.half !== (home ? 'bottom' : 'top'))) continue
    const row = group(play.inning)
    if (play.type === 'sub') row.subs.add(play.out)
    if (play.type === 'run') {
      if (play.player) row.recorded.push(play.player)
      else row.unknown++
    }
  }
  const recorded = [], inferred = []
  let unknown = 0
  for (const [inning, row] of innings) {
    recorded.push(...row.recorded)
    unknown += row.unknown
    const total = game.inningScores?.[inning - 1]?.[side]
    const available = total - row.recorded.length - row.unknown
    if (!(available > 0)) continue
    const { likely, edited, departures } = replay(row.plays, row.subs)
    // Avoid assigning arbitrary players when conflicting edits exceed the score.
    if (likely.length > available) continue
    inferred.push(...likely)
    if (likely.length + edited.length > available) continue
    inferred.push(...edited)
    if (departures.length + likely.length + edited.length === available) inferred.push(...departures)
  }
  const total = game[side + 'Score'] ?? game.inningScores?.reduce((s,r) => s + (r[side] || 0), 0)
  if (recorded.length + unknown + inferred.length > total) inferred.length = 0
  const counts = new Map(), estimates = new Map()
  for (const name of [...recorded, ...inferred]) counts.set(name, (counts.get(name) || 0) + 1)
  for (const name of inferred) estimates.set(name, (estimates.get(name) || 0) + 1)
  return { counts, estimates, confirmed: recorded.length, inferred: inferred.length,
    missing: Math.max(0, (total ?? recorded.length + unknown) - recorded.length - inferred.length) }
}

export function runNote(games) {
  let inferred = 0, missing = 0
  for (const game of games) {
    const summary = runSummary(game)
    inferred += summary.inferred
    missing += summary.missing
  }
  return [inferred && inferred + ' estimated', missing && missing + ' unassigned'].filter(Boolean).join(' · ')
}
