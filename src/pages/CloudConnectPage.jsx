import './setup.css'
import { Cloud, UserPlus, Users, Smartphone } from 'lucide-react'
import { useState, useEffect } from 'react'
import { getTeamConfig, setTeamConfig, setPin as setLocalPin } from '../storage'
import { createTeam, pushAllLocalData, loadTeamByShortId, lookupTeamByShortId } from '../sync'

// joinShortId — set when the user arrived via an invite link (?join=SHORT_ID).
// It puts the page straight into join mode with the ID locked in, so a new
// scorer never sees "Create a new team" and can't make a duplicate by mistake.
export default function CloudConnectPage({ onComplete, joinShortId = null }) {
  // May be null: the invite-link path skips onboarding, so there is no local
  // team config yet. Only create mode needs it.
  const config = getTeamConfig()
  // Lets a failed invite link be dismissed: once dismissed, fromLink goes
  // false, which also makes the Team ID field editable again (see below).
  const [linkDismissed, setLinkDismissed] = useState(false)
  const fromLink = !!joinShortId && !linkDismissed

  const [mode, setMode] = useState(fromLink ? 'join' : 'chooser')

  // ── create ──
  const [pin, setPin] = useState('')
  const [createError, setCreateError] = useState('')
  const [loadingCreate, setLoadingCreate] = useState(false)

  // ── join ──
  const [shortId, setShortId] = useState(joinShortId || '')
  const [joinPin, setJoinPin] = useState('')
  const [foundTeam, setFoundTeam] = useState(null)
  const [joinError, setJoinError] = useState('')
  const [loadingJoin, setLoadingJoin] = useState(false)

  // Resolve the Team ID to a team name so the scorer can confirm they're
  // joining the right team before typing a PIN, and a dead ID fails now
  // rather than after a pointless PIN attempt.
  async function runLookup(id) {
    const trimmed = (id || '').trim()
    if (!trimmed) return
    setJoinError('')
    setFoundTeam(null)
    try {
      setFoundTeam(await lookupTeamByShortId(trimmed))
    } catch (err) {
      setJoinError(err.message)
    }
  }

  useEffect(() => {
    if (!joinShortId || linkDismissed) return
    let cancelled = false
    lookupTeamByShortId(joinShortId.trim()).then(
      team => { if (!cancelled) setFoundTeam(team) },
      err => { if (!cancelled) setJoinError(err.message) }
    )
    return () => { cancelled = true }
  }, [joinShortId, linkDismissed])

  function handleSkip() {
    setTeamConfig({ ...(config || {}), teamId: 'local' })
    onComplete()
  }

  async function handleCreate(e) {
    e.preventDefault()
    setCreateError('')
    if (!pin || pin.length < 4 || !/^\d+$/.test(pin)) {
      setCreateError('PIN must be at least 4 digits')
      return
    }
    setLoadingCreate(true)
    try {
      const { teamId, shortId: newShortId } = await createTeam({
        name: config.name,
        division: config.division,
        pin,
      })
      await pushAllLocalData(teamId)
      setTeamConfig({ ...config, teamId, shortId: newShortId })
      onComplete()
    } catch (err) {
      setCreateError(err.message)
    } finally {
      setLoadingCreate(false)
    }
  }

  async function handleJoin(e) {
    e.preventDefault()
    setJoinError('')
    if (!shortId.trim()) { setJoinError('Enter your Team ID'); return }
    if (!joinPin) { setJoinError('Enter your PIN'); return }
    setLoadingJoin(true)
    try {
      const result = await loadTeamByShortId(shortId.trim().toUpperCase(), joinPin)
      // Name and division come from the cloud team. On the invite-link path
      // onboarding is skipped, so there is no locally-typed name to preserve —
      // and a scorer who typed one during onboarding shouldn't override the
      // real team's. setupComplete keeps App from bouncing them to onboarding.
      setTeamConfig({
        ...(config || {}),
        name: result.name,
        division: result.division,
        teamId: result.teamId,
        shortId: result.shortId,
        setupComplete: true,
      })
      // The PIN was just verified against teams.pin_hash, so it's safe to keep
      // locally — and necessary: getPin() otherwise falls back to '1234', which
      // would lock the scorer out of the real PIN and in on a guessable one.
      // sft_pin is deliberately excluded from SYNC_KEYS, so this stays local.
      setLocalPin(joinPin)
      onComplete()
    } catch (err) {
      setJoinError(err.message)
    } finally {
      setLoadingJoin(false)
    }
  }

  return (
    <div className="team-entry">
      <div className="entry-panel">
        <div className="entry-heading">
          <Cloud size={42} aria-hidden />
          <div>
            <span>{fromLink ? 'Team invitation' : 'Team setup · 2 of 2'}</span>
            <h1>{fromLink ? 'Join your team' : 'Set up cloud sync'}</h1>
          </div>
        </div>
        <div className="entry-body">
        <div className="mb-4">
          <p className="text-sm text-gray-500 mt-1">
            {fromLink
              ? 'Enter the PIN your team manager gave you.'
              : 'Access your data from any device using a Team ID and PIN.'}
          </p>
        </div>

        {mode === 'chooser' && (
          <>
            <button
              onClick={() => { setMode('join'); setJoinError('') }}
              className="w-full text-left border border-gray-200 rounded-xl p-4 mb-3 hover:bg-gray-50 active:bg-gray-100 transition-colors"
            >
              <Users className="entry-choice-icon" aria-hidden />
              <p className="font-bold">Join an existing team</p>
              <p className="text-xs text-gray-500 mt-0.5">Have an invite link or Team ID?</p>
            </button>

            <button
              onClick={() => { setMode('create'); setCreateError('') }}
              className="w-full text-left border border-gray-200 rounded-xl p-4 mb-4 hover:bg-gray-50 active:bg-gray-100 transition-colors"
            >
              <UserPlus className="entry-choice-icon" aria-hidden />
              <p className="font-bold">Create a new team</p>
              <p className="text-xs text-gray-500 mt-0.5">Only if you're setting up a brand-new team.</p>
            </button>

            <button
              onClick={handleSkip}
              className="btn btn-ghost w-full"
            >
              <Smartphone size={18} aria-hidden /> Continue without cloud sync
            </button>
          </>
        )}

        {mode === 'join' && (
          <form onSubmit={handleJoin} className="space-y-3">
            <div>
              <label htmlFor="cloud-short-id" className="label">Team ID</label>
              <input
                id="cloud-short-id"
                className={`input uppercase ${fromLink ? 'bg-gray-50 text-gray-500' : ''}`}
                placeholder="e.g. RNG-4821"
                value={shortId}
                readOnly={fromLink}
                onChange={e => { setShortId(e.target.value); setJoinError(''); setFoundTeam(null) }}
                onBlur={e => { if (!fromLink) runLookup(e.target.value) }}
                autoFocus={!fromLink}
              />
            </div>

            {/* The PIN field and submit appear only once a real team has been
                resolved. No point asking for a PIN for a team that doesn't
                exist, and it makes a dead invite link fail unmistakably. */}
            {foundTeam && (
              <>
                <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 text-sm text-blue-800">
                  Joining <strong>{foundTeam.name}</strong> · {foundTeam.division}
                </div>

                <div>
                  <label htmlFor="cloud-join-pin" className="label">PIN</label>
                  <input
                    id="cloud-join-pin"
                    type="password"
                    inputMode="numeric"
                    className="input"
                    placeholder="••••"
                    maxLength={8}
                    value={joinPin}
                    onChange={e => { setJoinPin(e.target.value); setJoinError('') }}
                    autoFocus
                  />
                </div>
              </>
            )}

            {joinError && <p role="alert" className="text-red-600 text-sm">{joinError}</p>}

            {/* A failed lookup on the invite-link path must never be a dead
                end: the Team ID is readOnly and there's no chooser to bail to
                from here, so give an explicit way out. Only when the lookup
                itself failed — once we have the team, a wrong PIN is the error
                on screen, and retrying the lookup or bailing to manual setup
                would both be the wrong advice. */}
            {fromLink && joinError && !foundTeam && (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => runLookup(shortId)}
                  className="btn btn-primary btn-md w-full"
                >
                  Try again
                </button>
                <button
                  type="button"
                  onClick={() => { setLinkDismissed(true); setMode('chooser') }}
                  className="btn btn-ghost btn-sm w-full"
                >
                  Set up manually
                </button>
              </div>
            )}

            {foundTeam && (
              <button
                type="submit"
                disabled={loadingJoin}
                className="btn btn-primary btn-md w-full"
              >
                {loadingJoin ? 'Joining…' : 'Join team'}
              </button>
            )}

            {!fromLink && (
              <button
                type="button"
                onClick={() => { setMode('chooser'); setJoinError(''); setFoundTeam(null) }}
                className="btn btn-ghost btn-sm w-full"
              >
                Cancel
              </button>
            )}
          </form>
        )}

        {mode === 'create' && (
          <form onSubmit={handleCreate} className="space-y-3">
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 text-sm text-blue-800">
              Team: <strong>{config?.name}</strong> · {config?.division}
            </div>
            <div>
              <label htmlFor="cloud-pin" className="label">Admin PIN (4+ digits)</label>
              <input
                id="cloud-pin"
                type="password"
                inputMode="numeric"
                className="input"
                placeholder="••••"
                maxLength={8}
                value={pin}
                onChange={e => { setPin(e.target.value); setCreateError('') }}
                autoFocus
              />
            </div>
            {createError && <p role="alert" className="text-red-600 text-sm">{createError}</p>}
            <button
              type="submit"
              disabled={loadingCreate}
              className="btn btn-primary btn-md w-full"
            >
              {loadingCreate ? 'Creating…' : 'Set up cloud sync'}
            </button>
            <button
              type="button"
              onClick={() => { setMode('chooser'); setCreateError('') }}
              className="btn btn-ghost btn-sm w-full"
            >
              Cancel
            </button>
          </form>
        )}
        </div>
      </div>
    </div>
  )
}
