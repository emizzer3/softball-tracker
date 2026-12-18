import { validateOrder } from './battingOrder'
import { isBaseHit, isFairTerritory } from './components/softballFieldConstants'

const BASES_ON_OUTCOME = {
  '1B': 1, '2B': 2, '3B': 3, 'HR': 4, 'E': 1, 'FC': 1,
  // SAC handled separately — user picks how many runners tagged up and scored
  // BB handled separately to force runners to advance when the batter walks.
}

function initState(setup) {
  return {
    inning: 1,
    half: 'top',      // top = away batting, bottom = home batting
    outs: 0,
    balls: 0,
    strikes: 0,
    trackPitches: false,
    halfEndBases: {},
    bases: [false, false, false], // [1st, 2nd, 3rd]
    runners: [null, null, null],
    batterIndex: 0,
    homeScore: 0,
    awayScore: 0,
    atBats: [],
    playLog: [],
    fieldingLog: {}, // { "1-top": { position: playerName } }
    done: false,
    inningScores: Array.from({ length: setup.innings }, () => ({ home: 0, away: 0 })),
  }
}

// Keep the boolean base snapshots compatible with older saves. Occupied
// bases without a known player (including pre-upgrade games) use null.
function runnerNames(gs) {
  return gs.bases.map((occupied, i) => occupied ? gs.runners?.[i] ?? null : null)
}

function clearBase(g, index) {
  g.bases = g.bases.map((v,i) => i === index ? false : v)
  g.runners = runnerNames(g)
}

export function createActiveGame(setup) {
  return { setup, gameState: initState(setup), battingOrder: [...setup.battingOrder], history: [], redoStack: [] }
}

export function restoreGame(setup, saved) {
  if (!saved?.gameState) return createActiveGame(setup)
  return {
    ...saved, setup,
    battingOrder: saved.battingOrder || setup.battingOrder,
    history: saved.history || [],
    redoStack: saved.redoStack || [],
  }
}

export function currentFieldingLineup(setup, state) {
  const halfIndex = (inning, half) => Number(inning) * 2 + (half === 'bottom' ? 1 : 0)
  const now = halfIndex(state.inning, state.half)
  const latest = Object.keys(state.fieldingLog || {})
    .map(key => { const [inning, half] = key.split('-'); return { key, index: halfIndex(inning, half) } })
    .filter(entry => entry.index <= now)
    .sort((a, b) => b.index - a.index)[0]
  if (latest) return state.fieldingLog[latest.key]
  return setup.fieldingLineup ?? Object.fromEntries(
    Object.entries(setup.playerPositions || {}).map(([name, position]) => [position, name])
  )
}

export function canScoreOutcome(state, code) {
  if (code === 'SAC') return state.outs < 2 && state.bases.some(Boolean)
  return code !== 'FC' || state.bases.some(Boolean)
}

export function walkBaseFor(batterType) {
  return batterType === 'BBH' ? 2 : 1
}

export function maxPutoutCount(state, code) {
  if (code !== 'G' && code !== 'FC') return 1
  return Math.min(3 - state.outs, 1 + state.bases.filter(Boolean).length)
}

function runsOnPlay(play) {
  return play.scorers?.length ?? play.runs ?? (play.rbi || 0)
}

export function canIncreaseRbi(play) {
  return !!play && play.outcome !== 'K' && (play.rbi || 0) < Math.min(4, runsOnPlay(play))
}

export function canAddRunWithRbi(play) {
  return !!play && play.outcome !== 'K' && runsOnPlay(play) < 4 && (play.rbi || 0) < 4
}

// Only mutate the new draft. All nested arrays/records are replaced on write.
function captureHalfEnd(g, setup) {
  const ours = (setup.weAreHome !== false) === (g.half === 'bottom')
  if (ours) g.halfEndBases = { ...g.halfEndBases, [g.inning + '-' + g.half]: [...g.bases] }
}

function checkWalkOff(g, setup) {
  if (!g.done && g.half === 'bottom' && g.inning >= setup.innings && g.homeScore > g.awayScore) {
    captureHalfEnd(g, setup)
    g.done = true
  }
}

function recordOut(g, setup, count = 1) {
  g.outs += count
  if (g.outs < 3) return
  captureHalfEnd(g, setup)
  g.trackPitches = false
  g.bases = [false, false, false]
  g.runners = [null, null, null]
  g.balls = g.strikes = g.outs = 0
  if (g.inning >= setup.innings && (g.half === 'bottom' || g.homeScore > g.awayScore)) {
    g.done = true
  } else if (g.half === 'top') {
    g.half = 'bottom'
  } else {
    g.inning++
    g.half = 'top'
  }
}

function scoreOutcome({ setup, battingOrder, gameState: gs }, action, types) {
  const { code, hitLocation, sacRuns = 0, doublePlay, triplePlay, id } = action
  let extraPlayLog = action.extraPlayLog ?? []
  const isOurBatting = (setup.weAreHome !== false) === (gs.half === 'bottom')
  const batter = battingOrder[gs.batterIndex % battingOrder.length]
  const displayBatter = isOurBatting ? batter : gs.half === 'top' ? setup.away : setup.home
  const playId = `at-bat-${gs.atBats.length + 1}`
  if (!isOurBatting && code === 'K' && !extraPlayLog.length) {
    const catcher = currentFieldingLineup(setup, gs).C
    if (catcher) extraPlayLog = [{
      type: 'putout', fielder: catcher, assister: null, inning: gs.inning,
      half: gs.half, outCode: code, batter: displayBatter,
    }]
  }
  const batterType = isOurBatting ? types[batter] : action.opponentType
  const by = BASES_ON_OUTCOME[code] || 0
  const isOut = ['K','F','G','SAC','FC'].includes(code)
  const scoringTeam = gs.half === 'top' ? 'away' : 'home'
  const finalBalls = gs.balls
  const finalStrikes = gs.strikes
  const g = { ...gs, balls: 0, strikes: 0, trackPitches: false }
  const outsOnPlay = isOut ? triplePlay ? 3 : doublePlay ? 2 : 1 : 0
  const pitchCountComplete = !!gs.trackPitches &&
    (code === 'BB' ? finalBalls === 3 && action.terminalPitch === 'ball' :
      code === 'K' ? finalStrikes === 2 && action.terminalPitch === 'strike' : true)

  // A slot is empty (null) or occupied, even when its name is unknown.
  const names = runnerNames(gs)
  const slots = gs.bases.map((on,i) => on ? { name: names[i] } : null)
  const hitter = { name: isOurBatting ? batter : null }
  const scorers = []
  function removeLead(scored = false) {
    const i = slots.findLastIndex(Boolean)
    if (i < 0) return
    if (scored) scorers.push(slots[i].name)
    slots[i] = null
  }
  function force(index, runner) {
    for (let i = index; runner && i < 3; i++) {
      const displaced = slots[i]
      slots[i] = runner
      runner = displaced
    }
    if (runner) scorers.push(runner.name)
  }
  if (code === 'FC') {
    removeLead()
    if (!doublePlay && !triplePlay) force(0, hitter)
    if (triplePlay) removeLead()
  } else if (isOut && (doublePlay || triplePlay)) {
    removeLead()
    if (triplePlay) removeLead()
  } else if (code === 'BB') {
    force(0, hitter)
    if (walkBaseFor(batterType) === 2) {
      slots[0] = null
      force(1, hitter)
    }
  } else if (code === 'SAC') {
    if (g.outs < 2) for (let i = 0; i < Math.min(3, sacRuns); i++) removeLead(true)
  } else if (by > 0) {
    for (let i = 2; i >= 0; i--) {
      if (!slots[i]) continue
      if (i + by >= 3) scorers.push(slots[i].name)
      else slots[i + by] = slots[i]
      slots[i] = null
    }
    if (by === 4) scorers.push(batter)
    else slots[by - 1] = hitter
  }
  const newBases = slots.map(Boolean)
  g.runners = slots.map(slot => slot?.name ?? null)
  const runs = scorers.length
  // Reaching on an error assumes the error enabled the run. The runner and
  // team still get credit, while the batter gets no automatic RBI.
  const rbi = code === 'E' ? 0 : runs

  const atBat = {
    id, playId,
    batter: displayBatter,
    inning: g.inning,
    half: g.half,
    outcome: code,
    rbi,
    bases: [...newBases],
    basesBefore: [...gs.bases],
    outsOnPlay,
    ...(code === 'BB' ? { walkBase: walkBaseFor(batterType) } : {}),
    hitLocation: hitLocation || null,
    ...(isOurBatting ? { finalBalls, finalStrikes, pitchCountComplete, scorers } : { isOpponent: true }),
  }
  g.atBats = [...g.atBats, atBat]

  if (extraPlayLog.length > 0) {
    g.playLog = [...g.playLog, ...extraPlayLog.map(credit => ({ ...credit, playId }))]
  }

  // Score runs regardless of whether the batter was out (covers SAC fly, etc.)
  if (runs > 0) {
    if (scoringTeam === 'home') g.homeScore += runs
    else g.awayScore += runs
    const scores = [...g.inningScores]
    scores[g.inning - 1] = {
      ...scores[g.inning - 1],
      [scoringTeam]: (scores[g.inning - 1][scoringTeam] || 0) + runs,
    }
    g.inningScores = scores
  }

  g.bases = newBases
  if (isOut) recordOut(g, setup, triplePlay ? 3 : doublePlay ? 2 : 1)
  checkWalkOff(g, setup)

  // Only advance our batting order when WE are batting — opponent at-bats must not skip our lineup
  if (isOurBatting) {
    g.batterIndex = g.done ? g.batterIndex : (g.batterIndex + 1) % battingOrder.length
  }

  const credit = extraPlayLog[0]
  g.lastAction = {
    code, playId, batter: displayBatter, rbi, doublePlay, triplePlay,
    autoFielder: code === 'K' ? credit?.fielder : null,
    fielder: code !== 'K' ? credit?.fielder : null,
    assister: credit?.assister,
  }
  return g
}

// Keep the v1 history shape. Older snapshots omit the lineup.
function push(stack, active) {
  return [...stack, { ...active.gameState, orderSnapshot: active.battingOrder }].slice(-30)
}

function rewind(active, from, to) {
  const stack = active[from]
  if (!stack.length) return active
  const { orderSnapshot = active.battingOrder, ...gameState } = stack.at(-1)
  return {
    ...active, gameState, battingOrder: orderSnapshot,
    [from]: stack.slice(0, -1), [to]: push(active[to], active),
  }
}

export function score(active, action, roster = []) {
  if (action.type === 'undo') return rewind(active, 'history', 'redoStack')
  if (action.type === 'redo') return rewind(active, 'redoStack', 'history')
  const { setup, gameState: gs } = active
  if (gs.done && action.type !== 'credit') return active
  let battingOrder = active.battingOrder
  const players = [...setup.roster, ...(gs.substitutes || [])]
  const types = Object.fromEntries([...roster, ...players].map(p => [p.name, p.type]))
  if (action.type !== 'sub' && validateOrder(battingOrder, types)) return active
  const { inning, half } = gs
  let g = { ...gs }
  const ours = (setup.weAreHome !== false) === (half === 'bottom')
  const runnerIndex = action.index ?? (action.player ? runnerNames(gs).indexOf(action.player) : -1)
  if (action.type === 'credit') {
    const { index, slot, player } = action
    if (player !== null && !players.some(p => p.name === player)) return active
    if (slot === undefined) {
      const play = gs.playLog[index]
      if (play?.type !== 'run' || play.isOpponent) return active
      g.playLog = gs.playLog.map((p,i) => i === index ? { ...p, player } : p)
    } else {
      const play = gs.atBats[index]
      if (!play?.scorers || play.isOpponent || !Number.isInteger(slot) || slot < 0 || slot >= play.scorers.length ||
          (play.outcome === 'HR' && play.scorers[slot] === play.batter) ||
          (player && play.scorers.includes(player))) return active
      const scorers = play.scorers.map((name,i) => i === slot ? player : name)
      g.atBats = gs.atBats.map((p,i) => i === index ? { ...p, scorers } : p)
    }
    return { ...active, gameState: g, history: push(active.history, active), redoStack: [] }
  }
  if (action.player && !battingOrder.includes(action.player)) return active
  function takeRunner() {
    if (runnerIndex < 0 || !gs.bases[runnerIndex]) return action.player ?? null
    const player = runnerNames(gs)[runnerIndex] ?? action.player ?? null
    clearBase(g, runnerIndex)
    return player
  }
  switch (action.type) {
    case 'outcome': {
      const { code, doublePlay, triplePlay, sacRuns = 0 } = action
      const outsOnPlay = triplePlay ? 3 : doublePlay ? 2 : 1
      if (!canScoreOutcome(gs, code) || outsOnPlay > maxPutoutCount(gs, code)) return active
      if (action.hitLocation && isBaseHit(code) && !isFairTerritory(action.hitLocation)) return active
      if (code === 'SAC' && (!Number.isInteger(sacRuns) || sacRuns < 0 || (ours && sacRuns === 0) ||
          sacRuns > gs.bases.filter(Boolean).length)) return active
      g = scoreOutcome(active, action, types)
      break
    }
    case 'sub': {
      const { from, incoming } = action
      if (!incoming?.active || !battingOrder.includes(from) || battingOrder.includes(incoming.name)) return active
      battingOrder = battingOrder.map(name => name === from ? incoming.name : name)
      if (validateOrder(battingOrder, { [incoming.name]: incoming.type, ...types })) return active
      if (!players.some(p => p.name === incoming.name)) {
        g.substitutes = [...(gs.substitutes || []), { ...incoming }]
      }
      const fielding = currentFieldingLineup(setup, gs)
      if (Object.values(fielding).includes(from)) {
        const assignments = Object.fromEntries(Object.entries(fielding).map(([pos, name]) => [pos, name === from ? incoming.name : name]))
        g.fieldingLog = { ...gs.fieldingLog, [`${inning}-${half}`]: assignments }
      }
      g.runners = runnerNames(gs).map(name => name === from ? incoming.name : name)
      g.playLog = [...gs.playLog, { type: 'sub', out: from, in: incoming.name, inning, half }]
      break
    }
    case 'error':
      g.playLog = [...gs.playLog, { type: 'error', fielder: action.fielder, inning, half }]
      break
    case 'fielding':
      g.fieldingLog = { ...gs.fieldingLog, [action.key]: { ...action.assignments } }
      break
    case 'trackPitches':
      if (!ours || (action.enabled && (gs.balls !== 0 || gs.strikes !== 0)) ||
          !!gs.trackPitches === !!action.enabled) return active
      g.trackPitches = !!action.enabled
      break
    case 'ball':
      if (gs.balls >= 3) return active
      g.balls++
      break
    case 'strike':
      if (gs.strikes >= 2) return active
      g.strikes++
      break
    case 'base': {
      const { index, player } = action
      if (![0,1,2].includes(index)) return active
      const occupied = action.occupied ?? !gs.bases[index]
      const previous = player ? runnerNames(gs).indexOf(player) : -1
      if (previous >= 0) clearBase(g, previous)
      g.bases = g.bases.map((on,i) => i === index ? occupied : on)
      g.runners = runnerNames(g).map((name,i) => i === index ? (occupied && ours && player) || null : name)
      break
    }
    case 'runnerOut':
      if (gs.bases[runnerIndex]) clearBase(g, runnerIndex)
      else if (!action.offBase || action.index != null || action.player) return active
      g.playLog = [...gs.playLog, { ...action, inning, half }]
      recordOut(g, setup)
      break
    case 'out':
      g.balls = g.strikes = 0
      g.trackPitches = false
      recordOut(g, setup)
      break
    case 'rbi': {
      const play = gs.atBats.at(-1)
      if (!play || play.isOpponent || !ours || play.inning !== inning || play.half !== half) return active
      if (action.delta === 1 ? !canIncreaseRbi(play) :
          action.delta !== -1 || (play.rbi || 0) <= (play.outcome === 'HR' ? 1 : 0)) return active
      const rbi = (play.rbi || 0) + action.delta
      const edited = { ...play, rbi }
      // Legacy plays inferred run counts from RBI. Keep that evidence for run summaries.
      if (!play.scorers) edited.runs = runsOnPlay(play)
      g.atBats = [...gs.atBats.slice(0, -1), edited]
      if (gs.lastAction) g.lastAction = { ...gs.lastAction, rbi }
      break
    }
    case 'run':
    case 'rbiRun': {
      let play = gs
      if (action.index != null && !gs.bases[runnerIndex]) return active
      if (action.type === 'run') {
        const player = takeRunner()
        if (ours) g.playLog = [...gs.playLog, { type: 'run', player, inning, half }]
      } else {
        play = gs.atBats.at(-1)
        if (!play || play.isOpponent || !ours || play.inning !== inning || play.half !== half ||
            !canAddRunWithRbi(play)) return active
        const rbi = (play.rbi || 0) + 1
        const scorers = [...(play.scorers ?? Array(runsOnPlay(play)).fill(null))]
        if (play.outcome === 'HR' && !play.scorers && scorers.length) scorers[0] = play.batter
        const player = takeRunner()
        if (player && scorers.includes(player)) return active
        scorers.push(player)
        const edited = { ...play, rbi, scorers, bases: [...g.bases] }
        g.atBats = [...gs.atBats.slice(0, -1), edited]
        if (gs.lastAction) g.lastAction = { ...gs.lastAction, rbi }
      }
      const side = play.half === 'top' ? 'away' : 'home'
      const key = side + 'Score'
      g[key] = gs[key] + 1
      g.inningScores = gs.inningScores.map((row, i) => i === play.inning - 1
        ? { ...row, [side]: (row[side] || 0) + 1 } : row)
      checkWalkOff(g, setup)
      break
    }
    case 'end':
      captureHalfEnd(g, setup)
      g.done = true
      break
    default: return active
  }
  return { ...active, gameState: g, battingOrder, history: push(active.history, active), redoStack: [] }
}
