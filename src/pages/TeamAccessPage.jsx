import { useEffect, useState } from 'react'
import { getTeamConfig } from '../storage'
import { loadViewerData } from '../sync'
import { bindTeam, listMemberships, register, setTeamMember, signIn, signOut, teamSession } from '../teamAccess'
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
    async function restore() {
      try {
        const saved = getTeamConfig()
        if (!navigator.onLine) {
          if (saved?.cloudUserId && localStorage.getItem('sft_cloud_device_access') === saved.cloudUserId) {
            if (!cancelled) setAccess(saved)
          }
          return
        }
        const account = await teamSession()
        if (cancelled || !account) return
        const teams = await listMemberships(account.id)
        if (cancelled) return
        setUser(account)
        setMemberships(teams)
        const current = teams.find(team => team.teamId === saved?.teamId)
        if (current && current.role !== 'viewer' && saved.cloudUserId === account.id) {
          localStorage.setItem('sft_cloud_device_access', account.id)
          setAccess(current)
        }
      } catch (problem) {
        if (!cancelled) setError(problem.message)
      } finally {
        if (!cancelled) setBusy(false)
      }
    }
    restore()
    return () => { cancelled = true }
  }, [])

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
      const teams = await listMemberships(account.id)
      setUser(account)
      setMemberships(teams)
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
      await signOut()
      localStorage.removeItem('sft_cloud_device_access')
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
        {user ? (
          <>
            <p>Account ID <code className="break-all">{user.id}</code></p>
            {!memberships.length && <p>Give your account ID to a verified team owner to get access.</p>}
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
