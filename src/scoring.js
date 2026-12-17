import { validateOrder } from './battingOrder'

const BASES_ON_OUTCOME = {
  '1B': 1, '2B': 2, '3B': 3, 'HR': 4, 'E': 1, 'FC': 1,
  // SAC handled separately — user picks how many runners tagged up and scored
  // BB handled separately — co-ed rule: BBH walks to 1B, SBH walks to 2B
}

function initState(setup) {
  return {
    inning: 1,
    half: 'top',      // top = away batting, bottom = home batting
    outs: 0,
    balls: 0,
    strikes: 0,
    bases: [false, false, false], // [1st, 2nd, 3rd]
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

function basesAdvanced(bases, by) {
  let runners = bases.flatMap((occ, i) => occ ? [i + 1] : [])
  let runs = 0
  runners = runners.map(b => b + by)
  const newBases = [false, false, false]
  for (const b of runners) {
    if (b >= 4) runs++
    else newBases[b - 1] = true
  }
  return [newBases, runs]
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

// Only mutate the new draft. All nested arrays/records are replaced on write.
function checkWalkOff(g, setup) {
  if (g.half === 'bottom' && g.inning >= setup.innings && g.homeScore > g.awayScore) g.done = true
}

function recordOut(g, setup, count = 1) {
  g.outs += count
  if (g.outs < 3) return
  g.bases = [false, false, false]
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
  const { code, extraPlayLog = [], hitLocation, sacRuns = 0, doublePlay, triplePlay, id } = action
  const isOurBatting = (setup.weAreHome !== false) === (gs.half === 'bottom')
  const batter = battingOrder[gs.batterIndex % battingOrder.length]
  const displayBatter = isOurBatting ? batter : gs.half === 'top' ? setup.away : setup.home
  const batterType = isOurBatting ? types[batter] : action.opponentType
  const by = BASES_ON_OUTCOME[code] || 0
  const isOut = ['K','F','G','SAC','FC'].includes(code)
  const scoringTeam = gs.half === 'top' ? 'away' : 'home'
  const finalBalls = gs.balls
  const finalStrikes = gs.strikes
  const g = { ...gs, balls: 0, strikes: 0 }

  let newBases = [...g.bases]
  let runs = 0

  if (code === 'FC') {
    // Fielder's Choice: lead runner is forced out.
    // Normally batter is safe at 1B. On a double play, batter is also out.
    for (let i = 2; i >= 0; i--) {
      if (newBases[i]) { newBases[i] = false; break }
    }
    if (!doublePlay) newBases[0] = true
  } else if (code === 'G' && doublePlay) {
    // Ground-ball double play: batter is out (no base) + lead runner forced out
    for (let i = 2; i >= 0; i--) {
      if (newBases[i]) { newBases[i] = false; break }
    }
  } else if (code === 'BB') {
    // Walk: only forced runners advance (chain from 1B). Co-ed rule:
    // BBH walks to 1B, SBH walks to 2B.
    const walkBases = batterType === 'SBH' ? 2 : 1

    // Step 1: standard walk to 1B with chain force
    let chainEnd = 0
    while (chainEnd < 3 && newBases[chainEnd]) chainEnd++
    if (chainEnd === 3) {
      runs++ // bases-loaded walk → 1 run forced home
    } else {
      newBases[chainEnd] = true
    }

    // Step 2: SBH walk — batter advances from 1B to 2B with chain force
    if (walkBases >= 2) {
      let chainEnd2 = 1
      while (chainEnd2 < 3 && newBases[chainEnd2]) chainEnd2++
      if (chainEnd2 === 3) {
        runs++ // chain force from 1B→2B→3B→home scores another run
        newBases[0] = false
      } else {
        newBases[chainEnd2] = true
        newBases[0] = false
      }
    }
  } else if (code === 'SAC') {
    // Sacrifice fly: user has told us how many runners tagged up and scored.
    // Remove the N lead runners from the bases — they're the ones who scored.
    runs = sacRuns
    let removed = 0
    for (let i = 2; i >= 0 && removed < sacRuns; i--) {
      if (newBases[i]) { newBases[i] = false; removed++ }
    }
    // Batter is out — doesn't go on base.
  } else if (by > 0) {
    const [advanced, r] = basesAdvanced(newBases, by)
    runs = r
    newBases = advanced
    if (by === 4) runs++                        // HR: batter scores too
    else if (!isOut) newBases[by - 1] = true    // batter stops on base (not for outs)
  }

  const atBat = {
    id,
    batter: displayBatter,
    inning: g.inning,
    half: g.half,
    outcome: code,
    rbi: runs,
    bases: [...newBases],
    hitLocation: hitLocation || null,
    ...(isOurBatting ? { finalBalls, finalStrikes } : { isOpponent: true }),
  }
  g.atBats = [...g.atBats, atBat]

  if (extraPlayLog.length > 0) {
    g.playLog = [...g.playLog, ...extraPlayLog]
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
    code, batter: displayBatter, rbi: runs, doublePlay, triplePlay,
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
  if (gs.done) return active
  let battingOrder = active.battingOrder
  const players = [...setup.roster, ...(gs.substitutes || [])]
  const types = Object.fromEntries([...roster, ...players].map(p => [p.name, p.type]))
  if (action.type !== 'sub' && validateOrder(battingOrder, types)) return active
  const { inning, half } = gs
  let g = { ...gs }
  switch (action.type) {
    case 'outcome':
      g = scoreOutcome(active, action, types)
      break
    case 'sub': {
      const { from, incoming } = action
      if (!incoming?.active || !battingOrder.includes(from) || battingOrder.includes(incoming.name)) return active
      battingOrder = battingOrder.map(name => name === from ? incoming.name : name)
      if (validateOrder(battingOrder, { [incoming.name]: incoming.type, ...types })) return active
      if (!players.some(p => p.name === incoming.name)) {
        g.substitutes = [...(gs.substitutes || []), { ...incoming }]
      }
      g.playLog = [...gs.playLog, { type: 'sub', out: from, in: incoming.name, inning, half }]
      break
    }
    case 'error':
      g.playLog = [...gs.playLog, { type: 'error', fielder: action.fielder, inning, half }]
      break
    case 'fielding':
      g.fieldingLog = { ...gs.fieldingLog, [action.key]: { ...action.assignments } }
      break
    case 'ball': g.balls++; break
    case 'strike': g.strikes++; break
    case 'base':
      g.bases = gs.bases.map((occupied, i) => i === action.index ? !occupied : occupied)
      break
    case 'runnerOut':
      g.playLog = [...gs.playLog, { ...action, inning, half }]
      recordOut(g, setup)
      break
    case 'out':
      g.balls = g.strikes = 0
      recordOut(g, setup)
      break
    case 'run':
    case 'rbi': {
      let delta = 1
      let play = gs
      if (action.type === 'rbi') {
        play = gs.atBats.at(-1)
        if (!play) return active
        const rbi = Math.max(0, (play.rbi || 0) + action.delta)
        delta = rbi - (play.rbi || 0)
        if (!delta) return active
        g.atBats = [...gs.atBats.slice(0, -1), { ...play, rbi }]
        if (gs.lastAction) g.lastAction = { ...gs.lastAction, rbi }
      }
      const side = play.half === 'top' ? 'away' : 'home'
      const key = side + 'Score'
      g[key] = Math.max(0, gs[key] + delta)
      g.inningScores = gs.inningScores.map((row, i) => i === play.inning - 1
        ? { ...row, [side]: Math.max(0, (row[side] || 0) + delta) } : row)
      checkWalkOff(g, setup)
      break
    }
    case 'end': g.done = true; break
    default: return active
  }
  return { ...active, gameState: g, battingOrder, history: push(active.history, active), redoStack: [] }
}
