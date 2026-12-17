import { atomicWrite } from './persistence'
import { validateOrder } from './battingOrder'

const fields = {
  roster: 'sft_roster', games: 'sft_games', teams: 'sft_teams',
  division: 'sft_division', tournaments: 'sft_tournaments', schedule: 'sft_schedule',
  activeGame: 'sft_active_game', drafts: 'sft_setup_drafts',
}
const snapshot = 'sft_restore_snapshot'
const read = key => JSON.parse(localStorage.getItem(key))
const object = value => !!value && typeof value === 'object' && !Array.isArray(value)
const text = value => typeof value === 'string' && !!value.trim()
const list = (value, valid) => Array.isArray(value) && value.every(valid)
const player = p => object(p) && text(p.name) && ['BBH', 'SBH'].includes(p.type)
const records = (rows, valid) => list(rows, row => object(row) &&
  (text(row.id) || Number.isFinite(row.id)) && valid(row)) &&
  new Set(rows.map(row => String(row.id))).size === rows.length

export function exportAllData() {
  const team = read('sft_team')
  const data = {
    version: 2, exportedAt: new Date().toISOString(),
    teamConfig: team ? { name: team.name, teamId: team.teamId } : null,
  }
  for (const [field, key] of Object.entries(fields)) {
    const fallback = { division: '', drafts: {}, activeGame: null }
    data[field] = read(key) ?? (field in fallback ? fallback[field] : [])
  }
  return data
}

const credit = name => name === null || text(name)
const validPlay = play => object(play) && (play.scorers === undefined || list(play.scorers, credit))

function validateActive(active, roster) {
  const setup = active?.setup
  const order = active?.battingOrder ?? setup?.battingOrder
  if (!list(setup?.roster, player) || !Number.isInteger(setup.innings) ||
      !list(active.history ?? [], object) || !list(active.redoStack ?? [], object)) {
    throw new Error('Invalid active game')
  }
  for (const state of [active.gameState, ...(active.history ?? []), ...(active.redoStack ?? [])]) {
    const lineup = state === active.gameState ? order : state.orderSnapshot ?? order
    if (!list(lineup, text) || !list(state?.bases, v => typeof v === 'boolean') || state.bases.length !== 3 ||
        (state.runners !== undefined && (!list(state.runners, credit) || state.runners.length !== 3)) ||
        !list(state.atBats, validPlay) || !list(state.playLog, object) || !list(state.substitutes ?? [], player) ||
        !list(state.inningScores, object) || !Number.isInteger(state.batterIndex) ||
        !['top', 'bottom'].includes(state.half) || !Number.isInteger(state.inning)) {
      throw new Error('Invalid active game or scoring history')
    }
    const players = [...roster, ...setup.roster, ...(state.substitutes ?? [])]
    const types = Object.fromEntries(players.map(p => [p.name, p.type]))
    const error = validateOrder(lineup, types)
    if (error) throw new Error(error)
  }
}

function prepare(data, rollback = false) {
  if (![1, 2].includes(data?.version)) throw new Error('Unsupported backup version')
  if (!records(data.roster, player) || !records(data.games, game =>
    text(game.date) && list(game.atBats, validPlay) && list(game.playLog ?? [], object)) ||
    (data.teamConfig != null && !object(data.teamConfig))) {
    throw new Error('Invalid roster, games or team details. Check for duplicate IDs.')
  }
  const checks = {
    teams: rows => list(rows, text), tournaments: rows => list(rows, text),
    division: v => typeof v === 'string',
    schedule: rows => records(rows, row => text(row.date)),
    drafts: v => object(v) && Object.values(v).every(object),
    activeGame: v => v === null || object(v),
  }
  for (const [field, check] of Object.entries(checks)) {
    if (data.version === 1 && (!(field in data) || ['drafts', 'activeGame'].includes(field))) continue
    if (!check(data[field])) throw new Error('Invalid or missing ' + field)
  }
  const current = read('sft_team')
  const source = data.teamConfig
  if (current?.teamId && current.teamId !== 'local') {
    if (source?.teamId !== current.teamId) {
      const betaLocalImport = import.meta.env.VITE_WEB_BETA === 'true' &&
        import.meta.env.VITE_TEAM_AUTH === 'true' && current.role === 'owner' &&
        source?.teamId === 'local' && source.name === current.name &&
        ['roster', 'games', 'schedule'].every(key => !read(fields[key])?.length) &&
        !data.activeGame && data.games.every(game => !game.practice && game.id !== 'practice')
      if (!betaLocalImport) throw new Error('Backup must belong to this cloud team. A beta owner can also restore a backup with the same team name into an empty beta team.')
    }
  } else if (current?.name && source?.name && current.name !== source.name) {
    throw new Error('Backup belongs to a different team.')
  }
  if (read(fields.activeGame) && !rollback) throw new Error('Finish your active game before restoring.')
  if (data.version === 2 && data.activeGame) validateActive(data.activeGame, data.roster)
  const entries = {}
  for (const [field, key] of Object.entries(fields)) {
    if (data.version === 1 && ['activeGame', 'drafts'].includes(field)) continue
    if (Object.hasOwn(data, field)) entries[key] = data[field]
  }
  return entries
}

export function previewImport(data) {
  prepare(data)
  return {
    team: text(data.teamConfig?.name) ? data.teamConfig.name : 'Unidentified legacy team',
    players: data.roster.length, games: data.games.length,
    active: data.version === 2 && !!data.activeGame,
    drafts: data.version === 2 ? Object.keys(data.drafts).length : null,
  }
}

export function importAllData(data) {
  const entries = prepare(data)
  const before = exportAllData()
  prepare(before)
  atomicWrite({ ...entries, [snapshot]: { before, active: entries.sft_active_game ?? null } })
}

export function hasRollback() {
  return localStorage.getItem(snapshot) !== null
}

export function rollbackImport() {
  const { before, active } = read(snapshot)
  if (JSON.stringify(read(fields.activeGame)) !== JSON.stringify(active)) {
    throw new Error('Game progress has changed since restore. Export a backup first.')
  }
  const entries = prepare(before, true)
  atomicWrite({ ...entries, [snapshot]: null })
}
