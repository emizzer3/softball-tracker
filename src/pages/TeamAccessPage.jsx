import { betaCloudEnabled } from '../betaActivity'
import { exportAllData } from '../backup'
import { useEffect, useState } from 'react'
import { getTeamConfig, setTeamConfig } from '../storage'
import { loadViewerData } from '../sync'
import { bindTeam, createBetaTeam, listMemberships, register, setTeamMember, signIn, signOut, teamSession } from '../teamAccess'
import ViewerPage from './ViewerPage'

export default function TeamAccessPage({ renderScoring }) {
  const [registration, setRegistration] = useState(false)
  const [notice, setNotice] = useState('')
  const [user, setUser] = useState(null)
  const [memberships, setMemberships] = useState([])
  const [access, setAccess] = useState(null)
  const [view, setView] = useState(null)
  const [connecting, setConnecting] = useState(false)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const config = getTeamConfig()
  const hasCloudData = Boolean(config?.teamId && config.teamId !== 'local')

  useEffect(() => {
    let cancelled = false
    let restoring = false
    const grantKey = 'sft_cloud_device_access'
    function cachedAccess() {
      const saved = getTeamConfig()
      if (saved?.cloudUserId && ['owner', 'manager', 'scorer'].includes(saved.role) &&
          localStorage.getItem(grantKey) === saved.cloudUserId) setAccess(saved)
    }
    async function restore() {
      if (restoring) return
      restoring = true
      try {
        const saved = getTeamConfig()
        if (!navigator.onLine) {
          if (!cancelled) cachedAccess()
          return
        }
        const account = await teamSession()
        if (cancelled) return
        if (!account || (saved?.cloudUserId && saved.cloudUserId !== account.id)) {
          localStorage.removeItem(grantKey)
          setAccess(null)
        }
        if (!account) return
        const teams = await listMemberships(account.id)
        if (cancelled) return
        setUser(account)
        setMemberships(teams)
        const current = teams.find(team => team.teamId === saved?.teamId)
        if (saved?.cloudUserId === account.id) {
          localStorage.removeItem(grantKey)
          setAccess(null)
          if (current && ['owner', 'manager', 'scorer'].includes(current.role)) {
            const confirmed = { ...saved, ...current }
            setTeamConfig(confirmed)
            localStorage.setItem(grantKey, account.id)
            setAccess(confirmed)
          } else {
            setTeamConfig({ ...saved, role: current?.role ?? null })
          }
        }
      } catch (problem) {
        if (!cancelled) {
          const transportFailure = ['AuthRetryableFetchError', 'AbortError', 'TimeoutError'].includes(problem.name) ||
            (!problem.code && !problem.status && /fetch|network|timeout|timed out|offline|connection/i.test(problem.message))
          if (transportFailure) cachedAccess()
          else {
            localStorage.removeItem(grantKey)
            setAccess(null)
          }
          setError(problem.message)
        }
      } finally {
        restoring = false
        if (!cancelled) setBusy(false)
      }
    }
    restore()
    window.addEventListener('online', restore)
    return () => {
      cancelled = true
      window.removeEventListener('online', restore)
    }
  }, [])

  function downloadLocalBackup() {
    try {
      const url = URL.createObjectURL(new Blob([JSON.stringify(exportAllData(), null, 2)], { type: 'application/json' }))
      const a = document.createElement('a')
      a.href = url
      a.download = 'dugout-relay-local-beta-backup.json'
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch {
      setError('Could not export this device’s backup.')
    }
  }

  async function openTeam(team) {
    setBusy(true)
    setError('')
    try {
      if (team.role === 'viewer') {
        setView({ team, data: await loadViewerData(null, { teamId: team.teamId }) })
      } else {
        if (hasCloudData && config.teamId !== team.teamId) {
          throw new Error('Use a separate browser profile to open another team while this device holds cloud games.')
        }
        const confirmed = await bindTeam(team)
        localStorage.setItem('sft_cloud_device_access', confirmed.cloudUserId)
        setAccess(confirmed)
      }
    } catch (problem) {
      setError(problem.message)
    } finally {
      setBusy(false)
    }
  }

  async function submit(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      const email = String(form.get('email')).trim()
      const password = String(form.get('password'))
      if (registration) {
        await register(email, password)
        setRegistration(false)
        setNotice('Check your email to finish registration, then sign in.')
        return
      }
      const account = await signIn(email, password)
      localStorage.removeItem('sft_cloud_device_access')
      const teams = await listMemberships(account.id)
      const saved = getTeamConfig()
      if (saved?.cloudUserId === account.id) {
        const confirmed = teams.find(team => team.teamId === saved.teamId)
        setTeamConfig({ ...saved, role: confirmed?.role ?? null })
      }
      setUser(account)
      setMemberships(teams)
    } catch (problem) {
      setError(problem.message)
    } finally {
      setBusy(false)
    }
  }

  async function startBetaTeam(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      await createBetaTeam(String(form.get('team')).trim(), String(form.get('division')).trim())
      setMemberships(await listMemberships(user.id))
      setNotice('Your beta team is ready. Select it below to open scoring.')
    } catch (problem) {
      setError(problem.message)
    } finally {
      setBusy(false)
    }
  }

  async function endSession() {
    setBusy(true)
    setError('')
    try {
      localStorage.removeItem('sft_cloud_device_access')
      await signOut()
      setAccess(null)
      setView(null)
      setUser(null)
      setMemberships([])
      setConnecting(true)
    } catch (problem) {
      setError(problem.message)
    } finally {
      setBusy(false)
    }
  }

  if (busy) return <main className="max-w-lg mx-auto p-4" role="status">Checking team access…</main>

  if (view) return (
    <>
      <div className="max-w-lg mx-auto px-4 pt-3">
        <button className="btn btn-ghost btn-md" onClick={() => setView(null)}>Back to teams</button>
        {error && <p role="alert">{error}</p>}
      </div>
      <ViewerPage data={view.data} onRefresh={() => openTeam(view.team)} />
    </>
  )

  if (access || (!hasCloudData && !connecting && !user)) {
    return renderScoring(access, () => setConnecting(true), endSession)
  }

  return (
    <main className="max-w-lg mx-auto p-4">
      <section className="card space-y-3">
        <h1 className="text-xl font-bold">Team sign-in</h1>
        {error && <p role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        {betaCloudEnabled && config?.teamId === 'local' && (
          <div className="text-sm space-y-2">
            <p>Export this device’s games before opening a cloud team. A verified beta team owner can restore a local backup for the same team into an empty team from Team settings.</p>
            <button className="btn btn-outline btn-md" onClick={downloadLocalBackup}>Export local backup</button>
          </div>
        )}
        {user ? (
          <>
            <p>Account ID <code className="break-all">{user.id}</code></p>
            {!memberships.length && <p>Give your account ID to a verified team owner to get access.</p>}
            {betaCloudEnabled && !memberships.some(team => team.role === 'owner') && (
              <form className="space-y-2 border-t pt-2" onSubmit={startBetaTeam}>
                <label className="block">Team name
                  <input className="input" name="team" required maxLength={80} defaultValue={config?.name} />
                </label>
                <label className="block">Division or league
                  <input className="input" name="division" required maxLength={80} defaultValue={config?.division} />
                </label>
                <button className="btn btn-primary btn-md">Create a beta team</button>
              </form>
            )}
            {memberships.map(team => (
              <button key={team.teamId} type="button" className="btn btn-outline btn-md w-full" onClick={() => openTeam(team)}>
                {team.name} · {team.role}
              </button>
            ))}
            <button type="button" className="btn btn-ghost btn-md" onClick={endSession}>Sign out</button>
          </>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            <label className="block">Email<input name="email" type="email" autoComplete="email" className="input" required /></label>
            <label className="block">Password<input name="password" type="password" autoComplete="current-password" className="input" required /></label>
            <button className="btn btn-primary btn-md">{registration ? 'Create account' : 'Sign in'}</button>
            <button type="button" className="btn btn-ghost btn-md" onClick={() => setRegistration(!registration)}>
              {registration ? 'Back to sign-in' : 'Create an account'}
            </button>
          </form>
        )}
        {!hasCloudData && !user && (
          <button className="btn btn-ghost btn-md" onClick={() => setConnecting(false)}>Use this device only</button>
        )}
      </section>
    </main>
  )
}

export function TeamMembershipForm({ access, onSignOut }) {
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)

  async function save(event) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setBusy(true)
    try {
      await setTeamMember(access.teamId, String(data.get('userId')).trim(), data.get('role') || null)
      setStatus('Team access updated.')
    } catch (error) {
      setStatus(error.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card mb-4 space-y-3">
      <h2 className="font-bold">Cloud team access</h2>
      <button className="btn btn-ghost btn-md" onClick={onSignOut}>Sign out</button>
      {access.role === 'owner' && (
        <form className="space-y-2" onSubmit={save}>
          <label className="block">Member account ID<input name="userId" className="input" required /></label>
          <label className="block">Role
            <select name="role" className="input">
              <option value="viewer">Viewer</option>
              <option value="scorer">Scorer</option>
              <option value="manager">Manager</option>
              <option value="">Remove access</option>
            </select>
          </label>
          <button className="btn btn-primary btn-md" disabled={busy}>Save access</button>
          <p role="status">{status}</p>
        </form>
      )}
    </section>
  )
}
