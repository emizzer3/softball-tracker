import { atomicWrite } from './persistence'
import {
  acknowledge, acknowledgedQueue, gameBases, GAME_BASES, gameRecoveries, GAME_RECOVERIES, getQueue, isSyncedKey, markConflict, pending, queueWrite, reconciledQueue, revisions, SYNC_KEYS,
} from './outbox'
// src/sync.js
import { createClient } from '@supabase/supabase-js'
import { getTeamConfig } from './storage'

// Lazily-initialised Supabase client.
// _setClientForTesting(mockClient) — inject a mock; _setClientForTesting(null) — simulate "not configured".
// undefined = not yet initialised; null = explicitly disabled (no Supabase).
let _client = undefined
export function _setClientForTesting(client) { _client = client }

export function getSupabase() {
  if (_client !== undefined) return _client   // covers injected mock AND explicit null (disabled)
  const url = import.meta.env.VITE_SUPABASE_URL
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY
  if (!url || !key) { _client = null; return null }
  _client = createClient(url, key)
  return _client
}

// ── Crypto ────────────────────────────────────────────────────
export async function hashPin(pin) {
  const encoder = new TextEncoder()
  const data = encoder.encode(pin)
  const hashBuffer = await crypto.subtle.digest('SHA-256', data)
  const hashArray = Array.from(new Uint8Array(hashBuffer))
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('')
}

// ── Short ID ─────────────────────────────────────────────────
export function generateShortId(teamName) {
  const letters = teamName.toUpperCase().replace(/[^A-Z]/g, '')
  const prefix = letters.slice(0, 3).padEnd(3, 'X')
  const suffix = Math.floor(1000 + Math.random() * 9000)
  return `${prefix}-${suffix}`
}

export { SYNC_KEYS, getQueue, exportSyncConflicts } from './outbox'

const reverseKeys = new Map(Object.entries(SYNC_KEYS).map(([local, remote]) => [remote, local]))
const selected = () => getTeamConfig()?.teamId

// A single request pipeline avoids an older pull landing after a newer push.
// Edits remain synchronous and can supersede an in-flight snapshot.
let tail = Promise.resolve()
function serialize(task) {
  const result = tail.then(task)
  tail = result.catch(() => {})
  return result
}

// Require a matching server revision for replacements. With no baseline, only
// insert absent rows. Never replace an existing collection on a blind retry.
async function send(teamId, key) {
  const item = pending(teamId, key)
  if (!item || item.conflict) return
  const client = getSupabase()
  if (!client) return
  const expected = revisions()[teamId]?.[key]
  const match = { team_id: teamId, key: SYNC_KEYS[key] }
  const table = client.from('team_data')
  // Advance even for two local writes in one clock tick.
  const stamp = Math.max(Date.now(), (Date.parse(expected) || 0) + 1)
  const payload = { value: item.value, updated_at: new Date(stamp).toISOString() }
  const query = expected
    ? table.update(payload).match({ ...match, updated_at: expected })
    : table.upsert({ ...match, ...payload }, { onConflict: 'team_id,key', ignoreDuplicates: true })
  const { data, error } = await query.select('updated_at')
  if (error) throw error
  if (!data?.[0]?.updated_at) {
    markConflict(teamId, key)
    // Fetch the conflicting version for immediate recovery export. A later
    // pull will recheck and reconcile against its then-current revision.
    try {
      const { data: remote, error: fetchError } = await table.select('key, value, updated_at').eq('team_id', teamId)
      if (!fetchError) {
        const row = remote?.find(row => row.key === SYNC_KEYS[key])
        if (row && (key !== 'sft_games' || validGameCollection(row.value))) {
          markConflict(teamId, key, { revision: row.updated_at, value: row.value })
        }
      }
    } catch {
      // A failed recovery read must never discard the outstanding snapshot.
    }
    return
  }
  if (key === 'sft_games') {
    const revision = data[0].updated_at
    const versions = revisions()
    atomicWrite({
      sft_sync_queue: acknowledgedQueue(item),
      sft_sync_revisions: { ...versions, [teamId]: { ...versions[teamId], [key]: revision } },
      [GAME_BASES]: { ...gameBases(), [teamId]: { revision, value: item.value } },
    }, { sync: false })
  } else {
    acknowledge(item, data[0].updated_at)
  }
}

async function drain(teamId, keys) {
  for (const key of keys) {
    try {
      await send(teamId, key)
    } catch {
      // Network, server and local acknowledgement failures all retain the item.
      console.warn('Team change still pending:', key)
    }
  }
}

export async function flushQueue() {
  const teamId = selected()
  if (!teamId || teamId === 'local') return
  return serialize(() => drain(teamId, getQueue(teamId)))
}

export async function pushKey(key) {
  const teamId = selected()
  if (!teamId || teamId === 'local' || !isSyncedKey(key)) return
  const raw = localStorage.getItem(key)
  if (raw === null) return
  if (!pending(teamId, key)) queueWrite(key, JSON.parse(raw), teamId)
  return serialize(() => drain(teamId, [key]))
}

export async function pushAllLocalData(teamId) {
  if (!teamId || teamId === 'local') return
  for (const key of Object.keys(SYNC_KEYS)) {
    const raw = localStorage.getItem(key)
    if (raw !== null) queueWrite(key, JSON.parse(raw), teamId)
  }
  return serialize(() => drain(teamId, getQueue(teamId)))
}

// jsonb object property ordering is independent of client insertion order.
function canonical(value) {
  return JSON.stringify(value, (_, v) => v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]]))
    : v)
}

function validGameCollection(games) {
  const object = value => value && typeof value === 'object' && !Array.isArray(value)
  const validId = id => (typeof id === 'string' && Boolean(id.trim())) || Number.isFinite(id)
  const optional = (value, valid) => value == null || valid(value)
  const arrayOf = (value, valid) => Array.isArray(value) && value.every(valid)
  return arrayOf(games, game => object(game) && validId(game.id) &&
    ['home', 'away', 'date'].every(key => optional(game[key], value => typeof value === 'string')) &&
    ['homeScore', 'awayScore', 'innings'].every(key => optional(game[key], Number.isFinite)) &&
    ['atBats', 'playLog', 'roster', 'inningScores'].every(key => optional(game[key], rows => arrayOf(rows, object))) &&
    optional(game.battingOrder, order => arrayOf(order, name => typeof name === 'string')) &&
    ['fieldingLineup', 'fieldingLog', 'playerPositions'].every(key => optional(game[key], object))) &&
    new Set(games.map(game => String(game.id))).size === games.length
}

// Only auto-reconcile when the common ancestor is known. A missing record in
// a version is a deletion, and a deletion competing with an edit is a conflict.
function compareGames(base, local, remote) {
  const knownBase = Array.isArray(base)
  if (![base ?? [], local, remote].every(validGameCollection)) return null
  const maps = [base ?? [], local, remote].map(games => new Map(games.map(game => [String(game.id), game])))
  const ids = new Set([...maps[2].keys(), ...maps[1].keys(), ...maps[0].keys()])
  const equal = (a, b) => canonical(a) === canonical(b)
  return [...ids].map(id => {
    const [original, device, cloud] = maps.map(map => map.get(id))
    const versions = { id, local: device ?? null, remote: cloud ?? null, base: original ?? null }
    if (equal(device, cloud) || (knownBase && equal(cloud, original))) return { ...versions, result: device ?? null }
    if (knownBase && equal(device, original)) return { ...versions, result: cloud ?? null }
    return versions
  })
}

function mergeGames(base, local, remote) {
  const compared = compareGames(base, local, remote)
  if (!compared || compared.some(game => !Object.hasOwn(game, 'result'))) return null
  return compared.map(game => game.result).filter(game => game !== null)
}

export function getGameConflictDetails(teamId = selected()) {
  if (teamId !== selected()) return null
  const item = pending(teamId, 'sft_games')
  if (!item?.conflict || !item.remote?.revision) return null
  const base = gameBases()[teamId]
  const baseRevision = revisions()[teamId]?.sft_games ?? null
  const confirmedBase = base?.revision === baseRevision ? base : null
  const compared = compareGames(confirmedBase?.value, item.value, item.remote.value)
  if (!compared) return null
  const conflicts = compared.filter(game => !Object.hasOwn(game, 'result'))
  if (!conflicts.length) return null
  return { teamId, snapshotId: item.id, remoteRevision: item.remote.revision, baseRevision, conflicts }
}

export async function resolveGameConflict(teamId, details, choices) {
  return serialize(async () => {
    const obsolete = () => new Error('The conflict changed. Refresh the versions and review your choices again.')
    const client = getSupabase()
    const initial = getGameConflictDetails(teamId)
    if (!client || !initial || canonical(initial) !== canonical(details)) throw obsolete()
    if (initial.conflicts.some(game => !Object.hasOwn(choices, game.id) ||
        !['local', 'remote'].includes(choices[game.id]))) {
      throw new Error('Choose which version to keep for every conflicting game.')
    }
    const { data, error } = await client.from('team_data')
      .select('key, value, updated_at').eq('team_id', teamId)
    if (error) throw error
    const current = getGameConflictDetails(teamId)
    const item = pending(teamId, 'sft_games')
    const row = data?.find(row => row.key === 'games')
    if (canonical(current) !== canonical(initial) || row?.updated_at !== initial.remoteRevision || !validGameCollection(row.value) ||
        canonical(row.value) !== canonical(item.remote.value) ||
        canonical(JSON.parse(localStorage.getItem('sft_games') ?? 'null')) !== canonical(item.value)) {
      throw obsolete()
    }
    const bases = gameBases()
    const base = bases[teamId]?.revision === current.baseRevision ? bases[teamId] : null
    const compared = compareGames(base?.value, item.value, item.remote.value)
    const merged = compared.map(game => Object.hasOwn(game, 'result')
      ? game.result : game[choices[game.id]]).filter(game => game !== null)
    const archive = {
      id: crypto.randomUUID(),
      resolvedAt: new Date().toISOString(),
      local: item.value,
      remote: item.remote,
      base: base ?? null,
      choices: Object.fromEntries(current.conflicts.map(game => [game.id, choices[game.id]])),
    }
    const recoveries = gameRecoveries()
    const versions = revisions()
    atomicWrite({
      sft_games: merged,
      sft_sync_queue: canonical(merged) === canonical(row.value)
        ? acknowledgedQueue(item) : reconciledQueue(item, merged),
      [GAME_RECOVERIES]: { ...recoveries, [teamId]: [...(recoveries[teamId] ?? []), archive] },
      [GAME_BASES]: { ...bases, [teamId]: { revision: row.updated_at, value: row.value } },
      sft_sync_revisions: { ...versions, [teamId]: { ...versions[teamId], sft_games: row.updated_at } },
    }, { sync: false })
    return archive
  })
}

export async function pullAllData(teamId, joining = null) {
  if (!teamId || teamId === 'local') return
  const owner = selected()
  if (!joining && owner && owner !== teamId) return
  return serialize(async () => {
    const client = getSupabase()
    if (!client || selected() !== owner) {
      if (joining) throw new Error('Team changed. Please try again.')
      return
    }
    const before = localStorage.getItem('sft_sync_revisions')
    const { data, error } = await client.from('team_data')
      .select('key, value, updated_at').eq('team_id', teamId)
    if (error) throw error
    if (selected() !== owner || before !== localStorage.getItem('sft_sync_revisions')) {
      if (joining) throw new Error('Team changed. Please try again.')
      return
    }
    // A switch must update team identity and records within the same journal.
    const changes = joining ? {
      sft_team: { ...joining.config, setupComplete: true }, ...(joining.pin ? { sft_pin: joining.pin } : {}),
    } : {}
    const switching = joining && owner !== teamId
    if (switching) {
      if (localStorage.getItem('sft_active_game') || getQueue(owner).length || getQueue(teamId).length) {
        throw new Error('Finish the active game and sync pending changes before switching teams.')
      }
      const snapshot = {}
      for (const key of [...Object.keys(SYNC_KEYS), 'sft_setup_drafts', 'sft_team']) {
        const raw = localStorage.getItem(key)
        if (raw !== null) snapshot[key] = JSON.parse(raw)
        if (key !== 'sft_team') changes[key] = null
      }
      if (Object.keys(snapshot).length) changes['sft_previous_team_' + crypto.randomUUID()] = snapshot
    }
    const versions = revisions()
    const bases = gameBases()
    const next = switching ? {} : { ...versions[teamId] }
    let gameQueueChange
    for (const row of data || []) {
      const key = reverseKeys.get(row.key)
      if (!key) continue
      if (key === 'sft_games' ? !validGameCollection(row.value) :
        key === 'sft_division' ? typeof row.value !== 'string' : !Array.isArray(row.value)) {
        throw new Error('Invalid team data. Local records retained.')
      }
      const item = pending(teamId, key)
      if (item) {
        if (canonical(item.value) === canonical(row.value) && row.updated_at) {
          if (key === 'sft_games') {
            gameQueueChange = () => acknowledgedQueue(item)
            bases[teamId] = { revision: row.updated_at, value: row.value }
          } else acknowledge(item, row.updated_at)
          next[key] = row.updated_at
        } else if (!next[key] || next[key] !== row.updated_at || item.conflict) {
          const base = bases[teamId]
          const merged = key === 'sft_games' && row.updated_at && base &&
            base.revision === next[key] && mergeGames(base.value, item.value, row.value)
          if (merged) {
            changes.sft_games = merged
            gameQueueChange = () => canonical(merged) === canonical(row.value)
              ? acknowledgedQueue(item) : reconciledQueue(item, merged)
            bases[teamId] = { revision: row.updated_at, value: row.value }
            next[key] = row.updated_at
          } else {
            markConflict(teamId, key, { revision: row.updated_at, value: row.value })
          }
        }
        continue
      }
      const raw = localStorage.getItem(key)
      // Older installs have no saved revision. Preserve divergent local data
      // until a scorer reconciles the two versions, even for legacy missed pushes.
      if (!switching && owner && raw !== null && !next[key] &&
          canonical(JSON.parse(raw)) !== canonical(row.value)) {
        queueWrite(key, JSON.parse(raw), teamId)
        markConflict(teamId, key, { revision: row.updated_at, value: row.value })
        continue
      }
      changes[key] = row.value
      if (key === 'sft_games' && row.updated_at) bases[teamId] = { revision: row.updated_at, value: row.value }
      next[key] = row.updated_at
    }
    if (gameQueueChange) changes.sft_sync_queue = gameQueueChange()
    changes[GAME_BASES] = bases
    changes.sft_sync_revisions = { ...versions, [teamId]: next }
    atomicWrite(changes, { sync: false })
  })
}

// ── Load an existing team by Short ID + PIN ────────────────────
export async function loadTeamByShortId(shortId, pin) {
  const owner = selected()
  const client = getSupabase()
  if (!client) throw new Error('Cloud sync not configured')
  const { data: team, error } = await client
    .from('teams')
    .select('id, name, division, pin_hash, short_id')
    .eq('short_id', shortId.trim().toUpperCase())
    .single()
  if (error || !team) throw new Error('Team not found — check your Team ID.')
  const inputHash = await hashPin(pin)
  if (inputHash !== team.pin_hash) throw new Error('Wrong PIN.')
  if (selected() !== owner) throw new Error('Team changed. Please try again.')
  const config = { teamId: team.id, shortId: team.short_id, name: team.name, division: team.division }
  await pullAllData(team.id, { config, pin })
  return config
}

// ── Look up a team by Short ID, no PIN ────────────────────────
// Lets the join screen confirm the team's name before asking for a PIN, so a
// mistyped or dead invite link fails immediately instead of after a pointless
// PIN attempt. Never selects pin_hash and never writes to localStorage.
export async function lookupTeamByShortId(shortId) {
  if (!navigator.onLine) throw new Error('You need to be online to join a team.')
  const client = getSupabase()
  if (!client) throw new Error('You need to be online to join a team.')
  const { data: team, error } = await client
    .from('teams')
    .select('id, name, division, short_id')
    .eq('short_id', shortId.trim().toUpperCase())
    .single()
  // A real "no such row" response carries an error code; a network/transport
  // failure surfaces as an error with none, and must not be reported as a dead link.
  if (error && !error.code) throw new Error('You need to be online to join a team.')
  if (error || !team) throw new Error('Team not found — check the link.')
  return { teamId: team.id, shortId: team.short_id, name: team.name, division: team.division }
}

// ── Create a new team in Supabase ─────────────────────────────
export async function createTeam({ name, division, pin }) {
  const client = getSupabase()
  if (!client) throw new Error('Cloud sync not configured')
  const pin_hash = await hashPin(pin)
  let retries = 0
  while (retries < 5) {
    const shortId = generateShortId(name)
    const { data, error } = await client
      .from('teams')
      .insert({ name, division, pin_hash, short_id: shortId })
      .select('id, short_id')
      .single()
    if (!error) return { teamId: data.id, shortId: data.short_id }
    if (error.code === '23505') {
      if (error.message.includes('name') && error.message.includes('division')) {
        throw new Error('A team with this name and division already exists.')
      }
      retries++ // short_id collision — retry with new random number
    } else {
      throw new Error(error.message)
    }
  }
  throw new Error('Could not generate a unique Team ID — please try again.')
}

// ── Load team data for viewer mode (no PIN required) ──────────
// Returns { teamName, sft_games, sft_roster, sft_schedule, ... }
// Does NOT write to localStorage — ViewerPage uses this data directly.
export async function loadViewerData(shortId, { teamId } = {}) {
  const client = getSupabase()
  if (!client) throw new Error('Cloud sync not configured')

  const { data: team, error: teamError } = await client
    .from('teams')
    .select('id, name, short_id')
    .eq(teamId ? 'id' : 'short_id', teamId || shortId.trim().toUpperCase())
    .single()
  if (teamError || !team) throw new Error('Team not found — check the link.')

  const { data: rows, error: dataError } = await client
    .from('team_data')
    .select('key, value')
    .eq('team_id', team.id)
  if (dataError) throw new Error('Failed to load team data.')

  const reverseKeys = Object.fromEntries(
    Object.entries(SYNC_KEYS).map(([localKey, remoteKey]) => [remoteKey, localKey])
  )

  const result = { teamName: team.name }
  for (const row of (rows || [])) {
    const localKey = reverseKeys[row.key]
    if (localKey) result[localKey] = row.value
  }
  return result
}
