import RunReview from '../components/RunReview'
import RunnerSheet from '../components/RunnerSheet'
import { useEffect, useState } from 'react'
import { RotateCcw, RotateCw, Users, MapPin, AlertTriangle, BookOpen, StopCircle, ChevronLeft, Trophy, Shield, Crosshair, ArrowUp, ArrowDown } from 'lucide-react'
import './tracker.css'
import BaseDiamond from '../components/BaseDiamond'
import SacRunsModal from '../components/SacRunsModal'
import RunnerOutModal from '../components/RunnerOutModal'
import PutoutModal from '../components/PutoutModal'
import LastPlayCard from '../components/LastPlayCard'
import OutcomeGuideSheet from '../components/OutcomeGuideSheet'
import FieldingModal from '../components/FieldingModal'
import HitLocationModal from '../components/HitLocationModal'
import { canScoreOutcome, currentFieldingLineup, restoreGame, score, walkBaseFor } from '../scoring'
import { validateOrder } from '../battingOrder'
import { ActiveGameChanged, assertActiveGame, getActiveGame, setActiveGame, getRoster } from '../storage'

const POSITIONS = ['P','C','1B','2B','3B','SS','LF','LC','RC','RF','EF']
const walkLabel = type => walkBaseFor(type) === 2 ? 'Walk to 2nd' : 'Walk to 1st'

const OUTCOMES = [
  { code: '1B', label: 'Single',            color: 'btn-success', hit: true },
  { code: '2B', label: 'Double',            color: 'btn-success', hit: true },
  { code: '3B', label: 'Triple',            color: 'btn-success', hit: true },
  { code: 'HR', label: 'Home Run',          color: 'btn-success', hit: true },
  { code: 'BB', label: 'Walk',              color: 'btn-primary', hit: false },
  { code: 'K',  label: 'Strikeout',         color: 'btn-danger',  hit: false },
  { code: 'F',  label: 'Flyout',            color: 'btn-danger',  hit: false },
  { code: 'G',  label: 'Groundout',         color: 'btn-danger',  hit: false },
  { code: 'E',  label: 'On Error',          color: 'btn-warning', hit: false },
  { code: 'FC', label: "Fielder's Choice",  color: 'btn-warning', hit: false },
  { code: 'SAC',label: 'Sac Fly',           color: 'btn-ghost',   hit: false },
]

export default function TrackerPage({ setup, savedState, onEnd, onBack }) {
  const [active, setActive] = useState(() => restoreGame(setup, savedState))
  const [initialStored] = useState(() => getActiveGame() ? savedState ?? null : null)
  const [savedSnapshot, setSavedSnapshot] = useState(initialStored)
  const [lockReady, setLockReady] = useState(() => !navigator.locks?.request)
  const [stale, setStale] = useState(false)
  const { gameState: gs, battingOrder, history, redoStack } = active
  const lastAction = gs.lastAction
  const [showFielding, setShowFielding] = useState(false)
  const [showSub, setShowSub] = useState(false)
  const [subFrom, setSubFrom] = useState('')
  const [subTo, setSubTo] = useState('')
  const [showPutout, setShowPutout] = useState(false)
  const [pendingOutCode, setPendingOutCode] = useState(null)
  const [showGuide, setShowGuide] = useState(false)
  const [showHitLoc, setShowHitLoc] = useState(false)
  const [pendingHitCode, setPendingHitCode] = useState(null)
  const [pendingHitLoc, setPendingHitLoc] = useState(null)
  const [showSacRuns, setShowSacRuns] = useState(false)
  const [pendingSacLoc, setPendingSacLoc] = useState(null)
  const [runnerEdit, setRunnerEdit] = useState(null)
  const [showRunnerOut, setShowRunnerOut] = useState(false)

  // weAreHome defaults true for any games saved before this field existed
  const weAreHome = setup.weAreHome !== false
  const isOurBatting = weAreHome ? gs.half === 'bottom' : gs.half === 'top'
  const hasRunner = gs.bases.some(Boolean)

  const batter = battingOrder[gs.batterIndex % battingOrder.length]
  const fieldingAssignments = currentFieldingLineup(setup, gs)
  const currentPositions = Object.fromEntries(Object.entries(fieldingAssignments).map(([pos, name]) => [name, pos]))
  const batterPosition = currentPositions[batter]
  // Preserve the type used during this game even if the team roster changes.
  const teamRoster = getRoster()
  const gameRoster = [...setup.roster, ...(gs.substitutes || [])]
  const playerTypes = Object.fromEntries([...teamRoster, ...gameRoster].map(p => [p.name, p.type]))
  const orderError = validateOrder(battingOrder, playerTypes)
  const batterType = playerTypes[batter]
  // When the opponent is batting, `batter` above is just our own upcoming hitter
  // (batting order doesn't advance for opponent at-bats) — use the opponent's
  // team name instead for anything display/log related.
  const opponentName = weAreHome ? setup.away : setup.home
  const displayBatter = isOurBatting ? batter : opponentName

  useEffect(() => {
    if (!navigator.locks?.request) return
    const controller = new AbortController()
    let release
    let closed = false
    navigator.locks.request('dugout-relay-active-game', { signal: controller.signal }, async () => {
      if (closed) return
      try { assertActiveGame(initialStored) } catch { setStale(true) }
      setLockReady(true)
      await new Promise(resolve => { release = resolve })
    }).catch(() => {
      // The compare-before-write check still protects older WebViews.
      if (!closed) setLockReady(true)
    })
    return () => {
      closed = true
      controller.abort()
      release?.()
    }
  }, [initialStored])

  const blocked = !lockReady || stale
  const editWarning = stale ? (
    <p role="alert" className="card my-3 text-sm text-red-800">
      Another tab changed this game. Your previous saved plays are safe.
      <button type="button" className="btn btn-outline btn-sm mt-2" onClick={() => window.location.reload()}>
        Reload latest game
      </button>
    </p>
  ) : !lockReady ? (
    <p role="status" className="card my-3 text-sm">Waiting for the scoring session. Close any other open scoring tab to continue.</p>
  ) : null

  function dispatch(action) {
    if (blocked) return false
    const next = score(active, action, teamRoster)
    if (next === active) return false
    try {
      setActiveGame(next, savedSnapshot)
      setSavedSnapshot(next)
    } catch (error) {
      if (error instanceof ActiveGameChanged) {
        setStale(true)
        return false
      }
      window.alert('Could not save this play. Your previous score is unchanged. Free up device storage and try again.')
      return false
    }
    setActive(next)
    return true
  }

  const undo = () => dispatch({ type: 'undo' })
  const redo = () => dispatch({ type: 'redo' })
  const BALL_IN_PLAY = ['1B','2B','3B','HR','F','G','E','FC','SAC']

  function finishOutcome(code, extraPlayLog = [], hitLocation = null, sacRuns = 0, doublePlay = false, triplePlay = false, terminalPitch = null) {
    dispatch({ type: 'outcome', code, extraPlayLog, hitLocation, sacRuns, doublePlay, triplePlay, terminalPitch, id: (gs.atBats.at(-1)?.id || 0) + 1 })
  }

  function applyOutcome(code, terminalPitch = null) {
    if (!canScoreOutcome(gs, code)) return
    if (isOurBatting && BALL_IN_PLAY.includes(code)) {
      // Show hit location first, then proceed to putout modal (G/F) or finish
      setPendingHitCode(code)
      setPendingHitLoc(null)
      setShowHitLoc(true)
    } else if (code === 'K') {
      finishOutcome(code, [], null, 0, false, false, terminalPitch)
    } else if ((code === 'G' || code === 'F' || code === 'FC') && !isOurBatting) {
      // Putout modal only when WE are fielding — credit our fielder.
      setPendingOutCode(code)
      setShowPutout(true)
    } else if (code === 'SAC' && !isOurBatting) {
      // Need to capture who caught the fly ball for PO credit.
      // Opponent runs are recorded separately via recordOpponentRun.
      setPendingOutCode('SAC')
      setShowPutout(true)
    } else {
      finishOutcome(code, [], null, 0, false, false, terminalPitch)
    }
  }

  // Called when user confirms (or skips) the hit location modal
  function confirmHitLocation(location) {
    setShowHitLoc(false)
    const code = pendingHitCode
    setPendingHitCode(null)
    setPendingHitLoc(location)

    if ((code === 'G' || code === 'F' || code === 'FC') && !isOurBatting) {
      // Still need fielder attribution after location — only when we're fielding
      setPendingOutCode(code)
      setShowPutout(true)
    } else if ((code === 'G' || code === 'FC') && isOurBatting && hasRunner) {
      // We're batting and there's at least one runner — could be a double play.
      // Show the putout modal but it'll hide the fielder grid (we don't track them).
      setPendingOutCode(code)
      setShowPutout(true)
    } else if (code === 'SAC') {
      // Always ask how many runners tagged up and scored
      setPendingSacLoc(location)
      setShowSacRuns(true)
    } else {
      finishOutcome(code, [], location)
      setPendingHitLoc(null)
    }
  }

  function confirmSacRuns(n) {
    setShowSacRuns(false)
    finishOutcome(n === 0 ? 'F' : 'SAC', [], pendingSacLoc, n)
    setPendingSacLoc(null)
  }

  function completePutout(fielder, assister, doublePlay = false, triplePlay = false, fielder2 = null, assister2 = null, fielder3 = null, assister3 = null) {
    // Record the catch here. The scorer enters opponent runs separately.
    if (pendingOutCode === 'SAC') {
      const extraLog = fielder
        ? [{ type: 'putout', fielder, assister: assister || null, inning: gs.inning, half: gs.half, outCode: 'SAC', batter: displayBatter }]
        : []
      finishOutcome('SAC', extraLog)
      setPendingOutCode(null)
      setPendingSacLoc(null)
      setShowPutout(false)
      return
    }

    const extraLog = fielder
      ? [{ type: 'putout', fielder, assister: assister || null, inning: gs.inning, half: gs.half, outCode: pendingOutCode, batter: displayBatter, doublePlay, triplePlay }]
      : []

    // Second out (DP/TP) — a runner was thrown out; batter is null since this is a separate out
    if ((doublePlay || triplePlay) && fielder2) {
      extraLog.push({ type: 'putout', fielder: fielder2, assister: assister2 || null, inning: gs.inning, half: gs.half, outCode: pendingOutCode, batter: null })
    }

    if (triplePlay && fielder3) {
      extraLog.push({ type: 'putout', fielder: fielder3, assister: assister3 || null, inning: gs.inning, half: gs.half, outCode: pendingOutCode, batter: null })
    }
    finishOutcome(pendingOutCode, extraLog, pendingHitLoc, 0, doublePlay, triplePlay)
    setPendingOutCode(null)
    setPendingHitLoc(null)
    setShowPutout(false)
  }

  function addCount(type) {
    if (type === 'ball' && gs.balls === 3) return applyOutcome('BB', 'ball')
    if (type === 'strike' && gs.strikes === 2) return applyOutcome('K', 'strike')
    dispatch({ type })
  }

  const addError = fielder => dispatch({ type: 'error', fielder })
  const recordOpponentOut = () => dispatch({ type: 'out' })
  const recordOpponentRun = () => hasRunner ? setRunnerEdit({ type: 'run' }) : dispatch({ type: 'run' })
  const recordOurRun = () => setRunnerEdit({ type: 'run' })
  const recordBattingRunnerOut = () => setRunnerEdit({ type: 'runnerOut' })
  const recordFieldingRunnerOut = (fielder, assister, runner) => dispatch({ type: 'runnerOut', fielder, assister, ...runner })
  const latest = gs.atBats.at(-1)
  function updateLastAtBatRbi(delta) {
    dispatch({ type: 'rbi', delta })
  }
  const toggleBase = index => isOurBatting ? setRunnerEdit({ type: 'base', index }) : dispatch({ type: 'base', index })

  function doSub() {
    const incoming = benchPlayers.find(p => p.name === subTo)
    if (!dispatch({ type: 'sub', from: subFrom, incoming })) return
    setShowSub(false)
    setSubFrom('')
    setSubTo('')
  }

  function callGameEarly() {
    if (confirm('Call game early? The current score will be saved as the final result.')) dispatch({ type: 'end' })
  }

  function saveFielding(key, assignments) {
    if (dispatch({ type: 'fielding', key, assignments })) setShowFielding(false)
  }

  const inningKey = `${gs.inning}-${gs.half}`

  // Full active roster for sub "player in" dropdown (supports late arrivals)
  const allActivePlayers = teamRoster.filter(p => p.active)
  const benchPlayers = allActivePlayers.filter(p => !battingOrder.includes(p.name))

  // BBH/SBH type mismatch check for sub
  const typeMismatch = subFrom && subTo && validateOrder(
    battingOrder.map(name => name === subFrom ? subTo : name), playerTypes
  )

  const review = <RunReview state={gs} players={[...new Set(gameRoster.map(p => p.name))]}
    runs={weAreHome ? gs.homeScore : gs.awayScore} battingHalf={weAreHome ? 'bottom' : 'top'}
    finished={gs.done} dispatch={dispatch} disabled={blocked} />
  if (gs.done) {
    return (
      <div className="max-w-lg mx-auto p-4 text-center">
        <div className="card mb-4">
          <Trophy className="mx-auto mb-2" color="#006754" size={40} />
          <h2 className="text-2xl font-bold mb-1">Game Over!</h2>
          <p className="text-3xl font-bold my-3">{setup.home} {gs.homeScore} – {gs.awayScore} {setup.away}</p>
        </div>
        {editWarning}
        {review}
        {history.length > 0 && <button onClick={undo} disabled={blocked} className="btn btn-ghost btn-md mb-2">Undo last action</button>}
        <button
          disabled={blocked}
          onClick={() => onEnd({
            ...setup, battingOrder, roster: gameRoster,
            atBats: gs.atBats,
            playLog: gs.playLog,
            fieldingLog: gs.fieldingLog,
            inningScores: gs.inningScores,
            halfEndBases: gs.halfEndBases,
            lastInning: gs.inning,
            homeScore: gs.homeScore,
            awayScore: gs.awayScore,
          }, savedSnapshot)}
          className="btn btn-success btn-lg w-full"
        >
          View Scoresheet & Save
        </button>
      </div>
    )
  }

  const onDeck = battingOrder[(gs.batterIndex + 1) % battingOrder.length]
  const inHole = battingOrder[(gs.batterIndex + 2) % battingOrder.length]
  const TopOrBottom = gs.half === 'top' ? ArrowUp : ArrowDown
  const outcomes = (
    <div className="live-outcomes">
      {OUTCOMES.map(({code, label, color}) => !isOurBatting && code === 'BB'
        ? ['BBH', 'SBH'].map(opponentType => (
          <button key={opponentType} data-tone={color}
            aria-label={opponentType + ' ' + walkLabel(opponentType)}
            onClick={() => dispatch({ type: 'outcome', code, opponentType, id: (gs.atBats.at(-1)?.id || 0) + 1 })}>
            <strong>{opponentType}</strong>
            <span>{walkLabel(opponentType)}</span>
          </button>
        )) : (
        <button key={code} onClick={() => applyOutcome(code)} data-tone={color}
          disabled={!canScoreOutcome(gs, code)} aria-label={code + ' ' + (code === 'BB' ? walkLabel(batterType) : label)}>
          <strong>{code}</strong>
          <span>{code === 'BB' ? walkLabel(batterType) : label}</span>
        </button>
      ))}
      <button onClick={() => setShowGuide(true)}><BookOpen size={20} />Guide</button>
      {!hasRunner && <p>Fielder’s Choice and Sac Fly require a runner on base.</p>}
      {hasRunner && gs.outs === 2 && <p>Sac Fly requires fewer than two outs.</p>}
    </div>
  )

  return (
    <div className="live-game">
      <header className="live-tools">
        {onBack && <button onClick={onBack}><ChevronLeft size={18} />Home</button>}
        <button onClick={undo} disabled={blocked || !history.length}><RotateCcw size={16} />Undo</button>
        <button onClick={redo} disabled={blocked || !redoStack.length}><RotateCw size={16} />Redo</button>
      </header>
      <section className="live-board" aria-label="Scoreboard" aria-live="polite">
        <div className="live-strip">
          {isOurBatting ? <Crosshair size={16} /> : <Shield size={16} />}
          {isOurBatting ? 'Batting' : 'Fielding'}
          <span><TopOrBottom size={15} />{gs.half} {gs.inning}{setup.timed ? ' · Timed' : ' of ' + setup.innings}</span>
        </div>
        <div className="live-scores">
          <div><small>Away</small><b>{setup.away}</b><span className="text-4xl font-black">{gs.awayScore}</span></div>
          <div className="live-outs">
            <small>{gs.outs} {gs.outs === 1 ? 'out' : 'outs'}</small>
            <div aria-hidden="true">{[0,1,2].map(i => <i key={i} data-filled={gs.outs > i} />)}</div>
          </div>
          <div><small>Home</small><b>{setup.home}</b><span className="text-4xl font-black">{gs.homeScore}</span></div>
        </div>
      </section>
      {editWarning}
      {orderError && <p role="alert" className="p-3 text-red-800">
        Scoring paused. {orderError}. Use Substitution to correct the lineup.
      </p>}
      <fieldset disabled={!!orderError || blocked} className="min-w-0">
        <div className="live-plate">
          <div>
            <small>{isOurBatting ? 'Now batting' : 'Opponent batting'}</small>
            <h2>{displayBatter} {isOurBatting && <em>{batterType} {batterPosition}</em>}</h2>
          </div>
          {isOurBatting && <div>
            <small>On deck</small><b>{onDeck}</b>
            <p>Then {inHole}</p>
          </div>}
        </div>
        <div className="live-runners">
          <div>
            <BaseDiamond bases={gs.bases} onToggle={toggleBase} />
            <p>{isOurBatting && hasRunner
              ? gs.bases.map((on,i) => on && ((i+1) + ' ' + (gs.runners?.[i]?.split(' ')[0] || '?'))).filter(Boolean).join(' · ')
              : 'Tap bases to adjust'}</p>
          </div>
          {isOurBatting ? (
            <section className="live-pitch" aria-labelledby="live-pitch-title">
              <h3 id="live-pitch-title">Pitch count</h3>
              <label className="flex items-center gap-2 text-xs text-gray-600">
                <input type="checkbox" checked={!!gs.trackPitches}
                  disabled={!gs.trackPitches && !!(gs.balls || gs.strikes)}
                  onChange={event => dispatch({ type: 'trackPitches', enabled: event.target.checked })} />
                Track every pitch from the start
              </label>
              <p>{gs.trackPitches ? 'Record every ball and strike, then the outcome.' : 'Optional. Untracked counts are excluded from pitch stats.'}</p>
              <div className="live-count">
                <button type="button" onClick={() => addCount('ball')}
                  aria-label={`Add ball, ${gs.balls} of 4 balls${gs.balls === 3 ? ', next ball walks the batter' : ''}`}>
                  <span><b>{gs.balls}</b> {gs.balls === 1 ? 'ball' : 'balls'}</span>
                  <small>{gs.balls === 3 ? '+ Ball · Walk' : '+ Ball'}</small>
                </button>
                <button type="button" onClick={() => addCount('strike')}
                  aria-label={`Add strike, ${gs.strikes} of 3 strikes${gs.strikes === 2 ? ', next strike is an out' : ''}`}>
                  <span><b>{gs.strikes}</b> {gs.strikes === 1 ? 'strike' : 'strikes'}</span>
                  <small>{gs.strikes === 2 ? '+ Strike · Out' : '+ Strike'}</small>
                </button>
              </div>
            </section>
          ) : (
            <div className="live-field">
              <button onClick={recordOpponentOut}><b>OUT</b><span>K · G · F{canScoreOutcome(gs, 'SAC') && ' · SAC'}</span></button>
              <button onClick={recordOpponentRun}><b>RUN</b><span>+1 opponent</span></button>
            </div>
          )}
        </div>
        {isOurBatting ? (
          <>
            {outcomes}
            <details className="live-detail live-corrections">
              <summary>Baserunning corrections</summary>
              <p>Scored plays add runs automatically. Add a run here only if a run was missed, such as an extra run on an overthrow.</p>
              <div>
                <button type="button" onClick={recordOurRun}>Add run manually</button>
                <button type="button" onClick={recordBattingRunnerOut}>Runner out</button>
              </div>
            </details>
          </>
        ) : (
          <>
            <button className="live-runner-out" onClick={() => setShowRunnerOut(true)}>
              Runner Out
            </button>
            <details className="live-detail">
              <summary>Track opponent at-bats in detail</summary>
              {outcomes}
            </details>
            <details className="live-detail">
              <summary>Record a fielding error</summary>
              <div className="live-errors">
                {battingOrder.map(name => (
                  <button key={name} onClick={() => addError(name)}>{currentPositions[name]} {name}</button>
                ))}
              </div>
            </details>
          </>
        )}
      </fieldset>
      <div className="live-manage">
        <button onClick={() => setShowFielding(true)}><MapPin size={16} />Positions</button>
        <button onClick={() => setShowSub(true)}><Users size={16} />Substitution</button>
      </div>
      {lastAction && (
        <LastPlayCard
          action={lastAction}
          atBats={gs.atBats}
          playLog={gs.playLog}
          onUndo={undo}
          onAddRbiRun={() => setRunnerEdit({ type: 'rbiRun' })}
          onEditRbi={isOurBatting && latest?.inning === gs.inning && latest.half === gs.half && !latest.isOpponent ? updateLastAtBatRbi : null}
        />
      )}

      <details className="live-detail">
        <summary>Score by inning</summary>
        <div className="overflow-x-auto pb-3">
          <table className="w-full text-[11px] text-center border-collapse">
            <thead>
              <tr className="text-gray-400">
                <th className="text-left font-semibold pr-1 whitespace-nowrap">Inning</th>
                {Array.from({ length: gs.inning }, (_, i) => (
                  <th key={i} className={`px-1 font-semibold ${i + 1 === gs.inning ? 'text-gray-600' : ''}`}>{i + 1}</th>
                ))}
                <th className="px-1 font-bold border-l border-gray-200 text-gray-600">R</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="text-left font-semibold text-gray-500 pr-1 whitespace-nowrap">{setup.away}</td>
                {Array.from({ length: gs.inning }, (_, i) => (
                  <td key={i} className="px-1 text-gray-600">{gs.inningScores[i]?.away || 0}</td>
                ))}
                <td className="px-1 font-bold border-l border-gray-200">{gs.awayScore}</td>
              </tr>
              <tr>
                <td className="text-left font-semibold text-gray-500 pr-1 whitespace-nowrap">{setup.home}</td>
                {Array.from({ length: gs.inning }, (_, i) => (
                  <td key={i} className="px-1 text-gray-600">{gs.inningScores[i]?.home || 0}</td>
                ))}
                <td className="px-1 font-bold border-l border-gray-200">{gs.homeScore}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </details>
      {review}
      <button onClick={callGameEarly} className="live-end"><StopCircle size={16} />Call Game Early</button>

      {/* Putout modal — shown after G or F */}
      {showPutout && (
        <PutoutModal
          outCode={pendingOutCode}
          battingOrder={battingOrder}
          playerPositions={currentPositions}
          bases={gs.bases}
          outs={gs.outs}
          hideFielders={isOurBatting}
          onConfirm={completePutout}
          onSkip={(doublePlay, triplePlay) => completePutout(null, null, doublePlay, triplePlay)}
        />
      )}

      {/* Hit location modal */}
      {showHitLoc && (
        <HitLocationModal
          batter={batter}
          outcomeCode={pendingHitCode}
          onConfirm={confirmHitLocation}
          onSkip={() => confirmHitLocation(null)}
        />
      )}

      {/* SAC fly runners-scored modal */}
      {showSacRuns && (
        <SacRunsModal
          batter={batter}
          bases={gs.bases}
          onConfirm={confirmSacRuns}
        />
      )}

      {runnerEdit && <RunnerSheet action={runnerEdit} state={gs} order={isOurBatting ? battingOrder : []}
        onClose={() => setRunnerEdit(null)}
        onPick={choice => {
          if (dispatch({ ...runnerEdit, ...choice })) setRunnerEdit(null)
        }} />}
      {/* Runner-out modal */}
      {showRunnerOut && (
        <RunnerOutModal
          mode="fielding"
          battingOrder={battingOrder}
          playerPositions={currentPositions}
          bases={gs.bases}
          onConfirm={(fielder, assister, runner) => {
            if (recordFieldingRunnerOut(fielder, assister, runner)) setShowRunnerOut(false)
          }}
          onCancel={() => setShowRunnerOut(false)}
        />
      )}

      {/* Outcome guide sheet */}
      {showGuide && (
        <OutcomeGuideSheet onClose={() => setShowGuide(false)} />
      )}

      {/* Fielding positions modal */}
      {showFielding && (
        <FieldingModal
          battingOrder={battingOrder}
          existing={fieldingAssignments}
          inningKey={inningKey}
          positions={POSITIONS}
          onSave={saveFielding}
          onClose={() => setShowFielding(false)}
        />
      )}

      {/* Substitution modal */}
      {showSub && (
        <div className="fixed inset-0 bg-black/50 flex items-end z-50">
          <div className="bg-white rounded-t-2xl w-full p-4 max-h-[80vh] overflow-y-auto">
            <h3 className="font-bold mb-1">Substitution</h3>
            <p className="text-xs text-gray-500 mb-3">
              Replace a player in the batting order. Late arrivals from the full roster are available.
            </p>
            <div className="space-y-3">
              <div>
                <label className="label">Player OUT (currently in lineup)</label>
                <select className="input" value={subFrom} onChange={e => setSubFrom(e.target.value)}>
                  <option value="">Select…</option>
                  {battingOrder.map(n => {
                    const t = playerTypes[n]
                    return <option key={n} value={n}>{n}{t ? ` (${t})` : ''}</option>
                  })}
                </select>
              </div>
              <div>
                <label className="label">Player IN (from bench / late arrivals)</label>
                <select className="input" value={subTo} onChange={e => setSubTo(e.target.value)}>
                  <option value="">Select…</option>
                  {benchPlayers.map(p => (
                    <option key={p.id} value={p.name}>{p.name} ({p.type})</option>
                  ))}
                </select>
              </div>
              {typeMismatch && (
                <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-lg p-2 text-xs text-amber-800">
                  <AlertTriangle size={14} className="text-amber-500 shrink-0 mt-0.5" />
                  <span>
                    <strong>Invalid lineup.</strong> {typeMismatch}.
                    Choose a replacement that preserves strict BBH/SBH alternation.
                  </span>
                </div>
              )}
            </div>
            <div className="flex gap-2 mt-4">
              <button onClick={() => { setShowSub(false); setSubFrom(''); setSubTo('') }} className="btn btn-ghost btn-md flex-1">Cancel</button>
              <button onClick={doSub} className="btn btn-warning btn-md flex-1" disabled={!subFrom || !subTo || subFrom === subTo || typeMismatch}>Confirm Sub</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
