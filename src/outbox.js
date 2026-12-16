// Only complete collections and scalar settings leave this device. A game
// deletion is a new games collection, including [] when the last game goes.
export const SYNC_KEYS = {
  sft_roster: 'roster',
  sft_games: 'games',
  sft_division: 'division',
  sft_teams: 'teams',
  sft_tournaments: 'tournaments',
  sft_schedule: 'schedule',
}
export const isSyncedKey = key => Object.hasOwn(SYNC_KEYS, key)

const QUEUE = 'sft_sync_queue'
const REVISIONS = 'sft_sync_revisions'
const currentTeam = () => JSON.parse(localStorage.getItem('sft_team') || 'null')?.teamId
const write = entries => localStorage.setItem(QUEUE, JSON.stringify(entries))
const cloud = id => !!id && id !== 'local'

// Upgrade the old string queue once, while the original team is still selected.
// Never infer the owner from a future upload target.
function read() {
  const entries = JSON.parse(localStorage.getItem(QUEUE) ?? '[]')
  if (!Array.isArray(entries)) throw new Error('Could not read pending team changes')
  if (!entries.some(item => typeof item === 'string')) return entries
  const teamId = currentTeam()
  const upgraded = entries.flatMap(item => {
    if (typeof item !== 'string') return [item]
    if (!isSyncedKey(item)) return []
    const raw = localStorage.getItem(item)
    if (!cloud(teamId) || raw === null) throw new Error('Recover the previous team before syncing')
    return [{ teamId, key: item, value: JSON.parse(raw), id: crypto.randomUUID() }]
  })
  write(upgraded)
  return upgraded
}

export function getQueue(teamId = currentTeam()) {
  return read().filter(item => item.teamId === teamId).map(item => item.key)
}

export function getConflicts(teamId = currentTeam()) {
  return read().filter(item => item.teamId === teamId && item.conflict).map(item => item.key)
}

export function pending(teamId, key) {
  return read().find(item => item.teamId === teamId && item.key === key)
}

export function queueWrite(key, value, teamId) {
  if (!cloud(teamId) || !isSyncedKey(key)) return () => {}
  const previous = read()
  const index = previous.findIndex(item => item.teamId === teamId && item.key === key)
  const next = previous.slice()
  next[index < 0 ? next.length : index] = {
    teamId, key, value, id: crypto.randomUUID(), conflict: previous[index]?.conflict || false,
  }
  write(next)
  // Called synchronously in reverse order if the surrounding local write fails.
  return () => write(previous)
}

export function markConflict(teamId, key) {
  const entries = read()
  const item = entries.find(entry => entry.teamId === teamId && entry.key === key)
  if (item) {
    item.conflict = true
    write(entries)
  }
}

// The database returns updated_at as a timestamp with microseconds. Retain the
// original representation for equality comparisons, without Date rounding.
export function revisions() {
  return JSON.parse(localStorage.getItem(REVISIONS) ?? '{}')
}

export function acknowledge(item, revision) {
  const versions = revisions()
  versions[item.teamId] = { ...versions[item.teamId], [item.key]: revision }
  localStorage.setItem(REVISIONS, JSON.stringify(versions))
  // An edit during the request supersedes this snapshot and must stay queued.
  write(read().filter(entry => entry.id !== item.id))
}
