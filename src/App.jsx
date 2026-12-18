import BetaUsage from './components/BetaUsage'
import { betaCloudEnabled, flushBetaActivity, queueBetaActivity } from './betaActivity'
import { newBetaPractice, sampleSeason, webBetaEnabled } from './webBeta'
import { atomicWrite } from './persistence'
import { createActiveGame } from './scoring'
import { getQueue, getConflicts, getRecoveryCount } from './outbox'
import { useState, useEffect } from 'react'
import AdminPage from './pages/AdminPage'
import GameSetupPage from './pages/GameSetupPage'
import TrackerPage from './pages/TrackerPage'
import ScoresheetPage from './pages/ScoresheetPage'
import SummaryPage from './pages/SummaryPage'
import SeasonStatsPage from './pages/SeasonStatsPage'
import OnboardingPage from './pages/OnboardingPage'
import TeamAccessPage, { TeamMembershipForm } from './pages/TeamAccessPage'
import { teamAuthEnabled } from './teamAccess'
import CloudConnectPage from './pages/CloudConnectPage'
import ViewerPage from './pages/ViewerPage'
import SyncRecovery from './components/SyncRecovery'
import { ActiveGameChanged, assertActiveGame, beginGame, getActiveGame, finishGame, getGames, saveSetupDraft, getSetupDraft, getTeamConfig, setTeamConfig, getDivision } from './storage'
import { pullAllData, flushQueue, loadViewerData } from './sync'
import Clubhouse from './pages/Clubhouse'
import { House, CalendarDays, ChartNoAxesCombined, UsersRound, Diamond } from 'lucide-react'

const P = { HOME: 'home', GAMES: 'games', ADMIN: 'admin', SETUP: 'setup', TRACKER: 'tracker', SCORESHEET: 'scoresheet', SUMMARY: 'summary', SEASON: 'season' }

// Auto-migrate existing installs: if roster data exists but no team config,
// silently create the Renegades config so the onboarding wizard is skipped.
// Must be a pure module-level function (not inline) to satisfy React's rules
// for useState lazy initializers (no side effects inside the initializer).
function initAndMigrate() {
  const hasRoster = localStorage.getItem('sft_roster') !== null
  const hasTeam = localStorage.getItem('sft_team') !== null
  if (hasRoster && !hasTeam) {
    setTeamConfig({
      name: 'The Renegades',
      division: getDivision() || 'Bristol Division 2',
      setupComplete: true,
    })
  }
  return !!getTeamConfig()?.setupComplete
}

export default function App() {
  if (webBetaEnabled && new URLSearchParams(location.search).has('sample-stats')) {
    return <ViewerPage data={sampleSeason} sample />
  }
  if (!teamAuthEnabled) return <ScoringApp />
  return (
    <TeamAccessPage renderScoring={(access, connect, disconnect) => (
      <ScoringApp key={access?.teamId ?? 'local'} secureCloud={{ access, connect, disconnect }} />
    )} />
  )
}

function ScoringApp({ secureCloud }) {
  const [onboarded, setOnboarded] = useState(initAndMigrate)
  // Intentional: existing users who haven't set up cloud sync will see CloudConnectPage
  // on their first load after this update. They can choose to connect or skip (local-only).
  // Skipped entirely when a game is already in progress — reloading mid-game (e.g. iOS
  // backgrounding the tab) must resume straight into the game, not an onboarding screen.
  const [cloudConnected, setCloudConnected] = useState(() => {
    return !!getTeamConfig()?.teamId || !!getActiveGame()
  })

  const [isOnline, setIsOnline] = useState(() => navigator.onLine)
  const [syncNotice, setSyncNotice] = useState('')
  const [syncConflicts, setSyncConflicts] = useState([])
  const [hasRecoveries, setHasRecoveries] = useState(false)
  const [saveError, setSaveError] = useState('')
  const teamId = secureCloud ? secureCloud.access?.teamId : getTeamConfig()?.teamId
  const requiresAuth = Boolean(secureCloud)
  useEffect(() => {
    if (betaCloudEnabled && isOnline && teamId) flushBetaActivity(teamId).catch(() => {})
  }, [isOnline, teamId])

  const [practiceShare, setPracticeShare] = useState('')
  const isCloudAdmin = ['owner', 'manager'].includes(secureCloud?.access?.role)
  const canManage = !secureCloud?.access || isCloudAdmin
  useEffect(() => {
    let disposed = false
    let timer
    const cloud = teamId && teamId !== 'local'
    function status() {
      if (disposed) return
      const conflicts = cloud ? getConflicts(teamId) : []
      const count = cloud ? getQueue(teamId).length : 0
      setSyncConflicts(conflicts)
      setHasRecoveries(cloud ? Boolean(getRecoveryCount(teamId)) : false)
      setSyncNotice(conflicts.length
        ? 'Different versions found. Your device changes are kept. Review or export the conflict before switching teams.'
        : count ? 'Saved on this device. Cloud update pending.' : '')
    }
    async function retry(refresh) {
      try {
        if (refresh && cloud) await pullAllData(teamId)
        if (!disposed && (cloud || !requiresAuth)) await flushQueue()
        status()
      } catch {
        if (!disposed) setSyncNotice('Cloud unavailable. Check your connection and retry.')
      }
    }
    function pending() {
      status()
      clearTimeout(timer)
      if (navigator.onLine) timer = setTimeout(() => retry(false), 500)
    }
    function online() { setIsOnline(true); retry(true) }
    function offline() { setIsOnline(false) }
    function failed() { setSaveError('Save failed. Check available space before retrying.') }
    status()
    if (cloud && navigator.onLine) retry(true)
    const interval = cloud && setInterval(() => {
      if (navigator.onLine && getQueue(teamId).length) retry(true)
    }, 60000)
    window.addEventListener('softball-pending', pending)
    window.addEventListener('softball-save-failed', failed)
    window.addEventListener('online', online)
    window.addEventListener('offline', offline)
    return () => {
      disposed = true
      clearTimeout(timer)
      clearInterval(interval)
      window.removeEventListener('softball-pending', pending)
      window.removeEventListener('softball-save-failed', failed)
      window.removeEventListener('online', online)
      window.removeEventListener('offline', offline)
    }
  }, [teamId, requiresAuth])

  const [page, setPage] = useState(P.HOME)
  useEffect(() => {
    document.documentElement.scrollTop = 0
  }, [page])
  const [currentSetup, setCurrentSetup] = useState(null)
  const [savedState, setSavedState] = useState(null)
  const [finishedGame, setFinishedGame] = useState(null)
  const [draftKey, setDraftKey] = useState('default')

  // ── Viewer mode (?view=SHORT_ID) ───────────────────────────
  const [viewerShortId] = useState(() => secureCloud ? null : new URLSearchParams(window.location.search).get('view'))
  const [viewerData, setViewerData] = useState(null)
  const [viewerError, setViewerError] = useState(null)
  const [viewerLoading, setViewerLoading] = useState(!!viewerShortId)

  // ── Join via invite link (?join=SHORT_ID) ──────────────────
  // Sends a new scorer straight into CloudConnectPage's join mode, skipping
  // onboarding — they have no team of their own to name.
  const [joinShortId] = useState(() => secureCloud ? null : new URLSearchParams(window.location.search).get('join'))
  const [joinConfirmed, setJoinConfirmed] = useState(false)
  const [joinDismissed, setJoinDismissed] = useState(false)

  useEffect(() => {
    if (!viewerShortId) return
    loadViewerData(viewerShortId)
      .then(d => { setViewerData(d); setViewerLoading(false) })
      .catch(e => { setViewerError(e.message); setViewerLoading(false) })
  }, [viewerShortId])

  if (viewerShortId) {
    if (viewerLoading) return (
      <div className="max-w-lg mx-auto p-8 text-center text-gray-400 mt-16">
        <p className="text-4xl mb-4">⚾</p>
        <p className="font-semibold">Loading team…</p>
      </div>
    )
    if (viewerError) return (
      <div className="max-w-lg mx-auto p-8 text-center text-gray-400 mt-16">
        <p className="text-4xl mb-4">😕</p>
        <p className="font-semibold text-red-500">{viewerError}</p>
        <p className="text-sm mt-2">Check the link and try again.</p>
      </div>
    )
    if (viewerData) return (
      <ViewerPage
        data={viewerData}
        onRefresh={() => {
          setViewerLoading(true)
          loadViewerData(viewerShortId)
            .then(d => { setViewerData(d); setViewerLoading(false) })
            .catch(e => { setViewerError(e.message); setViewerLoading(false) })
        }}
      />
    )
  }

  // Once the join gate is resolved (successfully or not), drop ?join= from the
  // URL. joinDismissed/joinConfirmed are in-memory only, so leaving the param
  // in place would re-enter this whole gate on every reload — including mid-game,
  // which would show onboarding instead of resuming (see the invariant above
  // initAndMigrate's caller, `App`).
  function clearJoinParam() {
    window.history.replaceState({}, '', window.location.pathname)
  }

  // A join link is destructive: loadTeamByShortId → pullAllData overwrites every
  // synced localStorage key. Never wipe a device silently, never mid-game.
  if (joinShortId && !joinDismissed) {
    if (getActiveGame()) return (
      <div className="max-w-lg mx-auto p-8 text-center mt-16">
        <p className="text-4xl mb-4">🎮</p>
        <p className="font-semibold text-lg mb-1">Game in progress</p>
        <p className="text-sm text-gray-500 mb-6">
          Joining a team replaces the data on this device. Finish and save the
          current game first, then open the invite link again.
        </p>
        <button onClick={() => { clearJoinParam(); setJoinDismissed(true) }} className="btn btn-primary btn-md">
          Back to the game
        </button>
      </div>
    )

    // Guard on the data, not just the id: initAndMigrate creates sft_team with
    // no teamId for legacy installs that already have a roster, and pullAllData
    // would silently overwrite that data without this check.
    if ((getTeamConfig()?.teamId || localStorage.getItem('sft_roster') || localStorage.getItem('sft_games')) && !joinConfirmed) return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-gray-50">
        <div className="card w-full max-w-sm text-center">
          <p className="text-4xl mb-3">⚠️</p>
          <h2 className="text-xl font-bold mb-1">Join a different team?</h2>
          <p className="text-sm text-gray-500 mb-5">
            This device already holds <strong>{getTeamConfig()?.name}</strong>. Joining{' '}
            <span className="font-mono font-bold">{joinShortId}</span> will replace all
            data on this device with that team's.
          </p>
          <button onClick={() => setJoinConfirmed(true)} className="btn btn-primary btn-md w-full mb-2">
            Join {joinShortId}
          </button>
          <button onClick={() => { clearJoinParam(); setJoinDismissed(true) }} className="btn btn-ghost btn-sm w-full">
            Cancel
          </button>
        </div>
      </div>
    )

    return (
      <CloudConnectPage
        joinShortId={joinShortId}
        onComplete={() => {
          clearJoinParam()
          setJoinDismissed(true)
          setOnboarded(true)
          setCloudConnected(true)
        }}
      />
    )
  }

  if (!onboarded) {
    return <OnboardingPage onComplete={() => {
      if (import.meta.env.VITE_WEB_BETA === 'true') {
        setTeamConfig({ ...getTeamConfig(), teamId: 'local' })
        setCloudConnected(true)
      }
      setOnboarded(true)
    }} />
  }

  if (!secureCloud && !cloudConnected) {
    return <CloudConnectPage onComplete={() => setCloudConnected(true)} />
  }

  function handleFixtureSetup(fixture) {
    const completed = getGames().find(game => game.fixtureId != null && String(game.fixtureId) === String(fixture.id))
    if (completed) {
      setFinishedGame(completed)
      setPage(P.SCORESHEET)
      return
    }
    // Each fixture gets its own draft slot so multiple games can be staged
    const key = `fixture-${fixture.id}`
    setDraftKey(key)
    // If there's already a saved draft for this fixture, KEEP it — don't overwrite.
    // Otherwise seed a fresh draft from the fixture metadata.
    if (getSetupDraft(key)) {
      setPage(P.SETUP)
      return
    }
    const isLeague = fixture.gameType === 'League'
    saveSetupDraft(key, {
      fixtureId:  fixture.id,
      opponentLabel: fixture.opponent,
      date:       fixture.date,
      gameType:   fixture.gameType || 'League',
      weAreHome:  fixture.location === 'Home',
      oppTeam:    isLeague ? fixture.opponent : '',
      oppOther:   '',
      oppFree:    isLeague ? '' : fixture.opponent,
      tournamentName: '',
      pitch:      fixture.pitch || null,
      detailsOk:  false,
      selected: [], ringers: [], playersOk: false,
      order: [], orderOk: false,
      dhBBH: '', dhSBH: '',
      fieldingLineup: {}, fieldingOk: false,
    })
    setPage(P.SETUP)
  }

  function handleGameStart(setup) {
    if (getActiveGame()) {
      setSaveError('Resume the game already in progress before starting another.')
      return
    }
    if (setup.fixtureId != null && getGames().some(game => game.fixtureId != null && String(game.fixtureId) === String(setup.fixtureId))) {
      setSaveError('This fixture already has a saved result.')
      return
    }
    const snapshot = createActiveGame(setup)
    try { beginGame(snapshot, draftKey) } catch { return }
    setCurrentSetup(setup)
    setSavedState(snapshot)
    setPage(P.TRACKER)
  }

  function startCloudPractice() {
    const practice = newBetaPractice()
    try { beginGame(practice, 'beta-practice') } catch {
      setSaveError('Resume the game already in progress before starting practice.')
      return
    }
    setCurrentSetup(practice.setup)
    setSavedState(practice)
    setPage(P.TRACKER)
  }

  async function sharePractice(game) {
    try {
      if (!queueBetaActivity(teamId, 'practice_saved', game)) return
      setPracticeShare(navigator.onLine ? 'Sending practice result…' : 'Practice result queued for when you reconnect.')
      if (!navigator.onLine) return
      await flushBetaActivity(teamId)
      setPracticeShare('Practice result shared.')
    } catch {
      setPracticeShare('Practice result will retry when you next reopen the beta online.')
    }
  }

  function handleGameEnd(completedGame, expected) {
    // Determine W/L/D from our perspective
    const { homeScore, awayScore, weAreHome } = completedGame
    const ourScore  = weAreHome !== false ? homeScore : awayScore
    const theirScore = weAreHome !== false ? awayScore : homeScore
    const result = ourScore > theirScore ? 'W' : ourScore < theirScore ? 'L' : 'D'
    const gameWithResult = { ...completedGame, result }
    try {
      if (betaCloudEnabled && teamId && gameWithResult.practice && gameWithResult.betaSubmission) {
        assertActiveGame(expected)
        if (getActiveGame()?.setup?.id !== gameWithResult.id) throw new Error('A different game is active.')
        atomicWrite({ sft_active_game: null, sft_beta_last_practice: gameWithResult }, { sync: false })
        setPracticeShare('')
      } else {
        finishGame(gameWithResult, expected)
        if (betaCloudEnabled && teamId && !gameWithResult.practice) {
          try {
            queueBetaActivity(teamId, 'game_saved')
            flushBetaActivity(teamId).catch(() => {})
          } catch {
            // Optional usage reporting must never break scoring or team sync.
          }
        }
      }
    } catch (error) {
      setSaveError(error instanceof ActiveGameChanged
        ? error.message
        : 'Game could not be finalised. Keep this screen open and retry.')
      return
    }
    setFinishedGame(gameWithResult)
    setCurrentSetup(null)
    setPage(P.SCORESHEET)
  }

  const activeGame = getActiveGame()
  const hasActiveGame = !!(currentSetup || activeGame)

  // Nav is always visible except on scoresheet/summary (post-game review)
  const showNav = ![P.SCORESHEET, P.SUMMARY].includes(page)

  function handleTrackerTab() {
    // Always re-read the freshest active game from localStorage so the tracker
    // resumes from the latest play, even if the user navigated away mid-game.
    const fresh = getActiveGame()
    if (fresh) {
      setCurrentSetup(fresh.setup)
      setSavedState(fresh)
      setPage(P.TRACKER)
    } else {
      setCurrentSetup(null)
      setSavedState(null)
      setDraftKey('default')
      setPage(P.SETUP)
    }
  }

  return (
    <>
      {saveError && <div role="alert" className="bg-red-100 text-red-900 p-2">
        {saveError} <button className="underline" onClick={() => setSaveError('')}>Dismiss</button>
      </div>}
      {syncNotice && (isOnline || syncConflicts.length > 0) && <div role="status" className="bg-amber-100 text-amber-950 p-2 text-sm">
        {syncNotice}
      </div>}
      {(syncConflicts.length > 0 || (page === P.HOME && hasRecoveries)) && (
        <SyncRecovery key={teamId} teamId={teamId} conflicts={syncConflicts}
          onChange={() => {
            const conflicts = getConflicts(teamId)
            setSyncConflicts(conflicts)
            setHasRecoveries(Boolean(getRecoveryCount(teamId)))
            setSyncNotice(conflicts.length ? 'Different versions found. Your device changes are kept.'
              : getQueue(teamId).length ? 'Saved on this device. Cloud update pending.' : '')
          }} />
      )}
      {!isOnline && (
        <div className="bg-amber-100 text-amber-950 text-xs text-center py-1 font-semibold">
          Offline — cloud sync unavailable
        </div>
      )}
      {secureCloud && page === P.HOME && (
        <div className="max-w-lg mx-auto px-4 pt-2">
          <button className="btn btn-ghost btn-md" onClick={secureCloud.access ? secureCloud.disconnect : secureCloud.connect}>
            {secureCloud.access ? 'Sign out of team' : 'Sign in to a team'}
          </button>
          {betaCloudEnabled && secureCloud.access && (
            <>
              <BetaUsage access={secureCloud.access} />
              <button className="btn btn-outline btn-md mb-2" onClick={startCloudPractice}>Start a beta practice inning</button>
            </>
          )}
        </div>
      )}
      {webBetaEnabled && [P.HOME, P.TRACKER].includes(page) && (
        <div className="max-w-lg mx-auto px-4">
          <a className="btn btn-ghost btn-md" href="?sample-stats">Explore sample stats</a>
        </div>
      )}
      {(page === P.HOME || page === P.GAMES) && <Clubhouse
        gamesOnly={page === P.GAMES} onStart={handleTrackerTab}
        onFixture={handleFixtureSetup} onStats={() => setPage(P.SEASON)}
        onTeam={() => setPage(canManage ? P.ADMIN : P.SEASON)} onGames={() => setPage(P.GAMES)}
        onGame={game => { setFinishedGame(game); setPage(P.SCORESHEET) }}
      />}
      {page === P.ADMIN && canManage && <>
        {secureCloud?.access && <div className="max-w-lg mx-auto px-4 pt-4">
          <TeamMembershipForm access={secureCloud.access} onSignOut={secureCloud.disconnect} />
        </div>}
        <AdminPage onBack={() => setPage(P.HOME)} secureCloud={Boolean(secureCloud)} requirePin={!isCloudAdmin} />
      </>}
      {page === P.SETUP      && <GameSetupPage draftKey={draftKey} canRememberTournament={canManage}
        onStart={handleGameStart} onBack={() => setPage(P.HOME)} />}
      {page === P.TRACKER    && currentSetup && (
        <TrackerPage setup={currentSetup} savedState={savedState} onEnd={handleGameEnd} onBack={() => setPage(P.HOME)} />
      )}
      {page === P.TRACKER    && !currentSetup && (
        <div className="max-w-lg mx-auto p-8 text-center text-gray-400 mt-16">
          <p className="text-5xl mb-4">🎮</p>
          <p className="font-semibold text-lg mb-1">No game in progress</p>
          <p className="text-sm mb-6">Set up a new game first, then come back here to track it.</p>
          <button onClick={() => { setDraftKey('default'); setPage(P.SETUP) }} className="btn btn-primary btn-md">Go to Setup</button>
        </div>
      )}
      {betaCloudEnabled && teamId && page === P.SCORESHEET && finishedGame?.practice && finishedGame.betaSubmission && (
        <div className="card mx-auto max-w-lg my-2">
          <p className="text-sm mb-2">Practice only. Send its final score, innings and at-bat count to the beta project. No player details are included.</p>
          <button className="btn btn-outline btn-md" disabled={Boolean(practiceShare)}
            onClick={() => sharePractice(finishedGame)}>Share practice result</button>
          {practiceShare && <p role="status">{practiceShare}</p>}
        </div>
      )}
      {page === P.SCORESHEET && finishedGame && (
        <ScoresheetPage
          game={finishedGame}
          onHome={() => setPage(P.HOME)}
          onSummary={() => setPage(P.SUMMARY)}
        />
      )}
      {page === P.SUMMARY    && finishedGame && (
        <SummaryPage
          game={finishedGame}
          onHome={() => setPage(P.HOME)}
          onScoresheet={() => setPage(P.SCORESHEET)}
        />
      )}
      {page === P.SEASON     && (
        <SeasonStatsPage
          onHome={() => setPage(P.HOME)}
          onViewGame={g => { setFinishedGame(g); setPage(P.SCORESHEET) }}
        />
      )}

      {showNav && (
        <nav className="club-nav no-print" aria-label="Main">
          {[
            [P.HOME, House, 'Home'],
            [P.GAMES, CalendarDays, 'Games'],
            [P.TRACKER, Diamond, hasActiveGame ? 'Resume' : 'Score'],
            [P.SEASON, ChartNoAxesCombined, 'Stats'],
            ...(canManage ? [[P.ADMIN, UsersRound, 'Team']] : []),
          ].map(([key, Icon, label]) => (
            <button key={key} data-tab={key}
              aria-current={(page === P.SETUP ? P.TRACKER : page) === key ? 'page' : undefined}
              onClick={key === P.TRACKER ? handleTrackerTab : () => setPage(key)}>
              <Icon size={22} aria-hidden="true" />
              {key === P.TRACKER && page === P.TRACKER ? 'Scoring' : label}
            </button>
          ))}
        </nav>
      )}
    </>
  )
}
