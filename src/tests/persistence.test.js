import { expect, it, vi } from 'vitest'
import { openStorage } from '../persistence'
import { beginGame, finishGame, getActiveGame, getGames, getAllSetupDrafts, saveSetupDraft, setTeamConfig, setActiveGame } from '../storage'
import { createActiveGame } from '../scoring'
import { getQueue } from '../outbox'

const setup = { id: 'new', innings: 7, battingOrder: ['First', 'Second'] }
const initial = createActiveGame(setup)
const completed = { ...setup, result: 'D', homeScore: 0, awayScore: 0 }

it('adopts unversioned data without rewriting any historical game fields', () => {
  const original = '[{"id":"old", "legacy":{"season":"2025"}}]'
  localStorage.setItem('sft_games', original)
  openStorage()
  openStorage()
  expect(localStorage.getItem('sft_games')).toBe(original)
  expect(localStorage.getItem('sft_storage_version')).toBe('2')
  localStorage.setItem('sft_storage_version', '3')
  expect(openStorage).toThrow(/newer/)
})

it('persists before the first pitch and only removes the chosen draft', () => {
  saveSetupDraft('a', setup)
  saveSetupDraft('b', setup)
  beginGame(initial, 'a')
  openStorage()
  expect(getActiveGame()).toEqual(initial)
  expect(getAllSetupDrafts()).toEqual({ b: setup })
  expect(() => beginGame(initial, 'b')).toThrow(/Resume/)
  finishGame(completed)
  finishGame(completed)
  expect(getGames()).toEqual([completed])
  expect(getActiveGame()).toBeNull()
})

it('rejects stale edits and stale finalisation without overwriting current plays', () => {
  beginGame(initial)
  const fromOtherTab = { ...initial, gameState: { ...initial.gameState, awayScore: 1 } }
  setActiveGame(fromOtherTab, initial)
  expect(() => setActiveGame({ ...initial, gameState: { ...initial.gameState, homeScore: 1 } }, initial)).toThrow(/changed/)
  expect(() => finishGame(completed, initial)).toThrow(/changed/)
  expect(getActiveGame()).toEqual(fromOtherTab)
  finishGame({ ...completed, awayScore: 1 }, fromOtherTab)
  expect(() => setActiveGame(initial, null)).toThrow(/changed/)
  expect(() => finishGame(completed)).toThrow(/changed/)
  expect(getGames()).toEqual([{ ...completed, awayScore: 1 }])
})

it('recovers both collections and pending writes after interruption during finalisation', () => {
  const before = { sft_active_game: JSON.stringify(initial), sft_games: '[]', sft_sync_queue: null }
  localStorage.setItem('sft_pending_transaction', JSON.stringify(before))
  localStorage.setItem('sft_games', JSON.stringify([completed]))
  localStorage.setItem('sft_sync_queue', '[{"key":"sft_games","teamId":"a"}]')
  openStorage()
  expect(getActiveGame()).toEqual(initial)
  expect(getGames()).toEqual([])
  expect(getQueue('a')).toEqual([])
  expect(localStorage.getItem('sft_pending_transaction')).toBeNull()
})

it('retains active game and previous outbox when the completed save exceeds quota', () => {
  setTeamConfig({ teamId: 'a' })
  beginGame(initial)
  const store = localStorage.setItem.bind(localStorage)
  const spy = vi.spyOn(Object.hasOwn(localStorage, 'setItem') ? localStorage : Storage.prototype, 'setItem')
    .mockImplementation((key, value) => {
      if (key === 'sft_games') throw new DOMException('Full', 'QuotaExceededError')
      store(key, value)
    })
  try {
    expect(() => finishGame(completed)).toThrow('Full')
  } finally { spy.mockRestore() }
  expect(getActiveGame()).toEqual(initial)
  expect(getGames()).toEqual([])
  expect(getQueue('a')).toEqual([])
  finishGame(completed)
  expect(getQueue('a')).toEqual(['sft_games'])
})
