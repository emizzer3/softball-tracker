import { getSupabase, pullAllData } from './sync'
import { getTeamConfig, setTeamConfig } from './storage'

export const teamAuthEnabled = import.meta.env.VITE_TEAM_AUTH === 'true'

function client() {
  const supabase = getSupabase()
  if (!supabase) throw new Error('Team sign-in is unavailable in this build.')
  return supabase
}

export async function signIn(email, password) {
  const { data, error } = await client().auth.signInWithPassword({ email, password })
  if (error) throw error
  return data.user
}

export async function register(email, password) {
  const { error } = await client().auth.signUp({ email, password })
  if (error) throw error
}

export async function createBetaTeam(name, division) {
  const { data, error } = await client().rpc('create_beta_team', { team_name: name, league_name: division })
  if (error) throw error
  return data
}

export async function teamSession() {
  const { data, error } = await client().auth.getSession()
  if (error) throw error
  return data.session?.user ?? null
}

export async function signOut() {
  const { error } = await client().auth.signOut({ scope: 'local' })
  if (error) throw error
}

export async function listMemberships(userId) {
  const { data, error } = await client().from('team_memberships')
    .select('role, teams(id, name, division, short_id)').eq('user_id', userId)
  if (error) throw error
  return data.filter(row => row.teams).map(({ role, teams }) => ({
    role, teamId: teams.id, name: teams.name, division: teams.division, shortId: teams.short_id,
    cloudUserId: userId,
  }))
}

export async function bindTeam(team) {
  const current = getTeamConfig()
  if (current?.cloudUserId && current.cloudUserId !== team.cloudUserId) {
    throw new Error('This device has another account’s saved games. Use a separate browser profile for this account.')
  }
  const memberships = await listMemberships(team.cloudUserId)
  const confirmed = memberships.find(row => row.teamId === team.teamId)
  if (current?.teamId === team.teamId && current.cloudUserId === team.cloudUserId) {
    localStorage.removeItem('sft_cloud_device_access')
    setTeamConfig({ ...current, role: confirmed?.role ?? null })
  }
  if (!confirmed || !['owner', 'manager', 'scorer'].includes(confirmed.role)) {
    throw new Error('This account cannot score for this team.')
  }
  await pullAllData(confirmed.teamId, { config: confirmed })
  return confirmed
}

export async function setTeamMember(teamId, userId, role) {
  const { error } = await client().rpc('set_team_member', {
    target_team: teamId, target_user: userId, new_role: role,
  })
  if (error) throw error
}
