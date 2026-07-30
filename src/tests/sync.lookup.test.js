import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

// Provide stub env vars before importing sync.js
vi.stubEnv('VITE_SUPABASE_URL', 'https://test.supabase.co')
vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'test-anon-key')

// Mock the Supabase client so no real HTTP calls are made.
// mockEq is hoisted (not inline like sync.test.js) so we can assert what was queried.
const mockSingle = vi.fn()
const mockEq = vi.fn(() => ({ single: mockSingle }))
const mockSelect = vi.fn(() => ({ eq: mockEq }))
const mockFrom = vi.fn(() => ({ select: mockSelect }))
const mockClient = { from: mockFrom }

vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => mockClient),
}))

// Import AFTER mocks are set up
const { lookupTeamByShortId, _setClientForTesting } = await import('../sync.js')

const TEAM_ROW = {
  id: 'uuid-1',
  name: 'The Renegades',
  division: 'Bristol Division 2',
  short_id: 'REN-4821',
}

beforeEach(() => {
  _setClientForTesting(mockClient)
  vi.clearAllMocks()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('lookupTeamByShortId', () => {
  it('returns the team name and division without needing a PIN', async () => {
    mockSingle.mockResolvedValue({ data: TEAM_ROW, error: null })

    const team = await lookupTeamByShortId('REN-4821')

    expect(team).toEqual({
      teamId: 'uuid-1',
      shortId: 'REN-4821',
      name: 'The Renegades',
      division: 'Bristol Division 2',
    })
  })

  it('queries the teams table by short_id', async () => {
    mockSingle.mockResolvedValue({ data: TEAM_ROW, error: null })

    await lookupTeamByShortId('REN-4821')

    expect(mockFrom).toHaveBeenCalledWith('teams')
    expect(mockEq).toHaveBeenCalledWith('short_id', 'REN-4821')
  })

  it('trims and uppercases the short ID before querying', async () => {
    mockSingle.mockResolvedValue({ data: TEAM_ROW, error: null })

    await lookupTeamByShortId('  ren-4821 ')

    expect(mockEq).toHaveBeenCalledWith('short_id', 'REN-4821')
  })

  it('never requests pin_hash', async () => {
    mockSingle.mockResolvedValue({ data: TEAM_ROW, error: null })

    await lookupTeamByShortId('REN-4821')

    expect(mockSelect).toHaveBeenCalledWith(expect.not.stringContaining('pin_hash'))
  })

  it('throws "Team not found" when no row matches', async () => {
    // A real "no such row" response from postgrest carries an error code
    // (e.g. PGRST116) — that's what distinguishes it from a network failure.
    mockSingle.mockResolvedValue({ data: null, error: { code: 'PGRST116', message: 'no rows returned' } })

    await expect(lookupTeamByShortId('XXX-0000')).rejects.toThrow('Team not found — check the link.')
  })

  it('throws an online error when Supabase is not configured', async () => {
    _setClientForTesting(null)

    await expect(lookupTeamByShortId('REN-4821')).rejects.toThrow('You need to be online to join a team.')
  })

  it('throws an online error when navigator.onLine is false, without querying', async () => {
    vi.stubGlobal('navigator', { onLine: false })
    mockSingle.mockResolvedValue({ data: TEAM_ROW, error: null })

    await expect(lookupTeamByShortId('REN-4821')).rejects.toThrow('You need to be online to join a team.')
    expect(mockFrom).not.toHaveBeenCalled()
  })

  it('throws an online error when the query fails with no error code (transport failure)', async () => {
    mockSingle.mockResolvedValue({ data: null, error: { message: 'TypeError: Failed to fetch' } })

    await expect(lookupTeamByShortId('REN-4821')).rejects.toThrow('You need to be online to join a team.')
  })

  it('still reports "Team not found" when the error carries a code', async () => {
    mockSingle.mockResolvedValue({ data: null, error: { code: 'PGRST116', message: 'no rows returned' } })

    await expect(lookupTeamByShortId('REN-4821')).rejects.toThrow('Team not found — check the link.')
  })
})
