import { getQueue, isSyncedKey, queueWrite } from './outbox'

const JOURNAL = 'sft_pending_transaction'
const VERSION = 'sft_storage_version'
const QUEUE = 'sft_sync_queue'

// Version 1 used unversioned JSON under the same keys. Upgrade in place,
// retaining unknown fields and all game IDs. Only the queue needs conversion.
export function openStorage() {
  const version = localStorage.getItem(VERSION)
  if (version !== null && !['1', '2'].includes(version)) {
    throw new Error('This data needs a newer version of Dugout Relay.')
  }
  recover()
  // Malformed JSON must never silently become an empty writable season.
  for (const key of ['sft_games', 'sft_roster', 'sft_schedule', 'sft_teams', 'sft_tournaments']) {
    const raw = localStorage.getItem(key)
    if (raw !== null && !Array.isArray(JSON.parse(raw))) throw new Error('Invalid saved collection')
  }
  for (const key of ['sft_team', 'sft_setup_drafts', 'sft_active_game']) {
    const raw = localStorage.getItem(key)
    if (raw !== null) JSON.parse(raw)
  }
  getQueue()
  if (version !== '2') localStorage.setItem(VERSION, '2')
}

function write(key, raw) {
  if (raw === null) localStorage.removeItem(key)
  else localStorage.setItem(key, raw)
}

// Only a complete transaction may remove its journal. A second interruption
// during rollback leaves the same journal available at next launch.
function recover() {
  const raw = localStorage.getItem(JOURNAL)
  if (!raw) return
  const before = JSON.parse(raw)
  for (const [key, value] of Object.entries(before)) {
    if (!key.startsWith('sft_') || (value !== null && typeof value !== 'string')) {
      throw new Error('Cannot read the pending save.')
    }
  }
  // Free space from expanded records before restoring shortened ones.
  const delta = ([key, value]) => (value?.length || 0) - (localStorage.getItem(key)?.length || 0)
  for (const [key, value] of Object.entries(before).sort((a, b) => delta(a) - delta(b))) {
    if (localStorage.getItem(key) !== value) write(key, value)
  }
  localStorage.removeItem(JOURNAL)
}

export function atomicWrite(entries, { sync = true } = {}) {
  try {
    recover()
    const keys = Object.keys(entries)
    const teamId = JSON.parse(localStorage.getItem('sft_team') || 'null')?.teamId
    if (keys.includes('sft_team')) getQueue(teamId)
    const queued = sync && teamId && teamId !== 'local' ? keys.filter(isSyncedKey) : []
    const changed = keys.map(key => {
      if (!key.startsWith('sft_') || key === JOURNAL || entries[key] === undefined) throw new Error('Invalid save')
      return [key, entries[key] === null ? null : JSON.stringify(entries[key])]
    }).filter(([key, value]) => localStorage.getItem(key) !== value)
    if (!changed.length) return
    const before = Object.fromEntries(changed.map(([key]) => [key, localStorage.getItem(key)]))
    const dirty = queued.filter(key => Object.hasOwn(before, key))
    if (dirty.length) before[QUEUE] = localStorage.getItem(QUEUE)
    // Individual play snapshots are already atomic in localStorage.
    const journal = Object.keys(before).length > 1
    if (journal) localStorage.setItem(JOURNAL, JSON.stringify(before))
    try {
      for (const key of dirty) queueWrite(key, entries[key], teamId)
      for (const [key, raw] of changed) write(key, raw)
      if (journal) localStorage.removeItem(JOURNAL)
    } catch (error) {
      if (journal) recover()
      throw error
    }
    if (dirty.length) window.dispatchEvent(new Event('softball-pending'))
    if (changed.some(([key]) => key === 'sft_games' || key === 'sft_roster')) {
      window.dispatchEvent(new Event('softball-data-changed'))
    }
  } catch (error) {
    window.dispatchEvent(new Event('softball-save-failed'))
    throw error
  }
}
