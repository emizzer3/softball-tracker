# Scorer Invite Link Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a new scorer join an existing cloud team by tapping an invite link, instead of inventing a team during onboarding and then hand-typing a Team ID.

**Architecture:** A new `?join=SHORT_ID` URL param, handled in `App.jsx` alongside the existing `?view=` viewer mode, skips `OnboardingPage` and renders `CloudConnectPage` directly in a new "join" mode with the Team ID pre-filled. `CloudConnectPage` is restructured from two states (`null`/`create`) into three (`chooser`/`join`/`create`), with joining a peer of creating. A new PIN-less `lookupTeamByShortId` in `sync.js` lets the join screen confirm the team's name before asking for the PIN. Admin gains a "Copy invite link" button beside the existing viewer link.

**Tech Stack:** Vite + React (plain JSX, no TypeScript), Tailwind CSS v4, Supabase JS client, localStorage, Vitest + @testing-library/react + jsdom.

**Spec:** `docs/superpowers/specs/2026-07-30-scorer-invite-link-design.md`

## Global Constraints

- **Plain JSX only.** No TypeScript, no type annotations, no `.ts`/`.tsx` files.
- **The PIN never appears in a URL.** The invite link carries the Team ID only.
- **Run tests with `npm test`** (`vitest run`). A single file: `npm test -- src/tests/<file>`.
- **Verify the build with `npm run build`** before the final commit.
- **Do not add `sft_pin` to `SYNC_KEYS`.** The authoritative PIN copy is `teams.pin_hash`; local `sft_pin` writes stay local.
- **Preserve the exact string "Set up cloud sync"** as the `CloudConnectPage` heading in chooser mode — `src/tests/App.cloudgate.test.jsx` and `src/tests/CloudConnectPage.test.jsx` assert on it.
- **Existing Supabase table/column names:** table `teams`, columns `id`, `name`, `division`, `pin_hash`, `short_id`. No schema changes in this plan.
- **Error copy, verbatim:** `'Team not found — check the link.'` · `'You need to be online to join a team.'` · `'Wrong PIN.'` (the last already exists in `loadTeamByShortId`).
- **Commit message style:** conventional commits with a `(invite)` scope, e.g. `feat(invite): …`. End every commit message body with:
  ```
  Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
  ```
- **Branch:** `feat/scorer-invite-link` (already created off `main`; the spec commit is already on it).

## File Structure

| File | Change | Responsibility |
|---|---|---|
| `src/sync.js` | Modify — add one export | `lookupTeamByShortId(shortId)`: PIN-less team lookup |
| `src/tests/sync.lookup.test.js` | Create | Unit tests for the lookup |
| `src/pages/CloudConnectPage.jsx` | Rewrite render + handlers | Three-state cloud setup screen: chooser / join / create |
| `src/tests/CloudConnectPage.test.jsx` | Modify | Update for the chooser restructure; add join-mode tests |
| `src/App.jsx` | Modify | `?join=` routing, replace-data confirmation, active-game block |
| `src/tests/App.join.test.jsx` | Create | Routing and guard tests |
| `src/pages/AdminPage.jsx` | Modify `TeamIdSection` | Invite-link copy button + clarified link labels |
| `src/tests/AdminPage.invitelink.test.jsx` | Create | Asserts the invite link URL shape |

---

### Task 1: PIN-less team lookup in sync.js

**Files:**
- Modify: `src/sync.js` (add an export after `loadTeamByShortId`, around line 156)
- Test: `src/tests/sync.lookup.test.js` (create)

**Interfaces:**
- Consumes: `getSupabase()` (private, already in `sync.js`), `_setClientForTesting` (already exported)
- Produces: `lookupTeamByShortId(shortId)` → `Promise<{ teamId: string, shortId: string, name: string, division: string }>`. Throws `Error('Team not found — check the link.')` when no row matches, `Error('You need to be online to join a team.')` when Supabase is unavailable. Used by Task 2.

- [ ] **Step 1: Write the failing test**

Create `src/tests/sync.lookup.test.js`. The mock shape mirrors `src/tests/sync.test.js`, but hoists `mockEq` to its own variable so the query argument can be asserted:

```js
import { describe, it, expect, beforeEach, vi } from 'vitest'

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
    mockSingle.mockResolvedValue({ data: null, error: { message: 'no rows returned' } })

    await expect(lookupTeamByShortId('XXX-0000')).rejects.toThrow('Team not found — check the link.')
  })

  it('throws an online error when Supabase is not configured', async () => {
    _setClientForTesting(null)

    await expect(lookupTeamByShortId('REN-4821')).rejects.toThrow('You need to be online to join a team.')
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- src/tests/sync.lookup.test.js`

Expected: FAIL — `lookupTeamByShortId is not a function`.

- [ ] **Step 3: Write the implementation**

In `src/sync.js`, insert immediately after the `loadTeamByShortId` function (before the `createTeam` section comment):

```js
// ── Look up a team by Short ID, no PIN ────────────────────────
// Lets the join screen confirm the team's name before asking for a PIN, so a
// mistyped or dead invite link fails immediately instead of after a pointless
// PIN attempt. Never selects pin_hash and never writes to localStorage.
export async function lookupTeamByShortId(shortId) {
  const client = getSupabase()
  if (!client) throw new Error('You need to be online to join a team.')
  const { data: team, error } = await client
    .from('teams')
    .select('id, name, division, short_id')
    .eq('short_id', shortId.trim().toUpperCase())
    .single()
  if (error || !team) throw new Error('Team not found — check the link.')
  return { teamId: team.id, shortId: team.short_id, name: team.name, division: team.division }
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -- src/tests/sync.lookup.test.js`

Expected: PASS, 6 tests.

- [ ] **Step 5: Run the full suite to check nothing regressed**

Run: `npm test`

Expected: PASS. `sync.test.js`, `sync.queue.test.js`, and `sync.viewer.test.js` are unaffected — only an addition was made.

- [ ] **Step 6: Commit**

```bash
git add src/sync.js src/tests/sync.lookup.test.js
git commit -m "$(cat <<'EOF'
feat(invite): add PIN-less team lookup by short ID

The join screen needs the team's name before it can ask for a PIN, so a
mistyped or dead invite link fails immediately rather than after a
pointless PIN attempt. Relies on the same anonymous teams read that
loadViewerData already uses; never selects pin_hash.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 2: Restructure CloudConnectPage into chooser / join / create

This is the task that fixes the original failure: a scorer saw "Create a new team" as the primary button and made a duplicate team instead of joining. After this task, joining and creating are peers, and the page accepts a `joinShortId` prop so an invite link can drop the user straight into join mode.

Join still writes the config exactly as `handleLoad` does today — the cloud-name and local-PIN writes come in Task 3.

**Files:**
- Modify: `src/pages/CloudConnectPage.jsx` (full rewrite of the component body)
- Test: `src/tests/CloudConnectPage.test.jsx` (modify)

**Interfaces:**
- Consumes: `lookupTeamByShortId(shortId)` from Task 1; existing `createTeam`, `pushAllLocalData`, `loadTeamByShortId` from `sync.js`; `getTeamConfig`, `setTeamConfig` from `storage.js`
- Produces: `<CloudConnectPage onComplete={fn} joinShortId={string|null} />`. `joinShortId` defaults to `null`; when a non-empty string, the page mounts in join mode with the Team ID pre-filled and read-only. Used by Task 4.

- [ ] **Step 1: Write the failing tests**

Replace the whole of `src/tests/CloudConnectPage.test.jsx` with the following. Note the mock now includes `lookupTeamByShortId`, the old "load existing team" assertions become "join an existing team", and the load-submit test drives the new join mode.

```jsx
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

// Mock sync.js before importing the component
vi.mock('../sync', () => ({
  createTeam: vi.fn(),
  pushAllLocalData: vi.fn(),
  loadTeamByShortId: vi.fn(),
  lookupTeamByShortId: vi.fn(),
}))

import CloudConnectPage from '../pages/CloudConnectPage'
import { getTeamConfig, setTeamConfig } from '../storage'
import { createTeam, pushAllLocalData, loadTeamByShortId, lookupTeamByShortId } from '../sync'

beforeEach(() => {
  localStorage.clear()
  setTeamConfig({ name: 'Test FC', division: 'Bristol Div 2', setupComplete: true })
  vi.clearAllMocks()
})

describe('CloudConnectPage chooser', () => {
  it('offers joining and creating as peers, plus the skip escape', () => {
    render(<CloudConnectPage onComplete={vi.fn()} />)
    expect(screen.getByText(/set up cloud sync/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /join an existing team/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /create a new team/i })).toBeInTheDocument()
    expect(screen.getByText(/without cloud sync/i)).toBeInTheDocument()
  })

  it('does not show either form until an option is chosen', () => {
    render(<CloudConnectPage onComplete={vi.fn()} />)
    expect(screen.queryByLabelText(/team id/i)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/pin/i)).not.toBeInTheDocument()
  })

  it('skip calls onComplete and sets teamId to "local"', async () => {
    const onComplete = vi.fn()
    render(<CloudConnectPage onComplete={onComplete} />)
    await userEvent.click(screen.getByText(/without cloud sync/i))
    expect(getTeamConfig().teamId).toBe('local')
    expect(onComplete).toHaveBeenCalledTimes(1)
  })
})

describe('CloudConnectPage create mode', () => {
  it('shows create form when Create button clicked', async () => {
    render(<CloudConnectPage onComplete={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: /create a new team/i }))
    expect(screen.getByLabelText(/admin pin/i)).toBeInTheDocument()
  })

  it('shows error when create form submitted without PIN', async () => {
    render(<CloudConnectPage onComplete={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: /create a new team/i }))
    await userEvent.click(screen.getByRole('button', { name: /set up cloud sync/i }))
    expect(screen.getByText(/pin must be/i)).toBeInTheDocument()
    expect(createTeam).not.toHaveBeenCalled()
  })

  it('calls createTeam and onComplete on valid create submit', async () => {
    createTeam.mockResolvedValue({ teamId: 'uuid-1', shortId: 'TES-1234' })
    pushAllLocalData.mockResolvedValue(undefined)
    const onComplete = vi.fn()

    render(<CloudConnectPage onComplete={onComplete} />)
    await userEvent.click(screen.getByRole('button', { name: /create a new team/i }))
    await userEvent.type(screen.getByLabelText(/admin pin/i), '5678')
    await userEvent.click(screen.getByRole('button', { name: /set up cloud sync/i }))

    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1))
    expect(createTeam).toHaveBeenCalledWith({ name: 'Test FC', division: 'Bristol Div 2', pin: '5678' })
    expect(getTeamConfig().teamId).toBe('uuid-1')
    expect(getTeamConfig().shortId).toBe('TES-1234')
  })

  it('shows error message from createTeam on failure', async () => {
    createTeam.mockRejectedValue(new Error('A team with this name and division already exists.'))
    render(<CloudConnectPage onComplete={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: /create a new team/i }))
    await userEvent.type(screen.getByLabelText(/admin pin/i), '1234')
    await userEvent.click(screen.getByRole('button', { name: /set up cloud sync/i }))
    await waitFor(() => expect(screen.getByText(/already exists/i)).toBeInTheDocument())
  })
})

describe('CloudConnectPage join mode', () => {
  it('calls loadTeamByShortId and onComplete on valid join submit', async () => {
    loadTeamByShortId.mockResolvedValue({ teamId: 'uuid-2', shortId: 'RNG-9999', name: 'Test FC', division: 'Bristol Div 2' })
    lookupTeamByShortId.mockResolvedValue({ teamId: 'uuid-2', shortId: 'RNG-9999', name: 'Test FC', division: 'Bristol Div 2' })
    const onComplete = vi.fn()

    render(<CloudConnectPage onComplete={onComplete} />)
    await userEvent.click(screen.getByRole('button', { name: /join an existing team/i }))
    await userEvent.type(screen.getByLabelText(/team id/i), 'RNG-9999')
    await userEvent.tab() // blur triggers the lookup that reveals the PIN field
    await waitFor(() => expect(screen.getByLabelText(/^pin$/i)).toBeInTheDocument())
    await userEvent.type(screen.getByLabelText(/^pin$/i), '1234')
    await userEvent.click(screen.getByRole('button', { name: /join team/i }))

    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1))
    expect(loadTeamByShortId).toHaveBeenCalledWith('RNG-9999', '1234')
    expect(getTeamConfig().teamId).toBe('uuid-2')
  })

  it('does not ask for a PIN until a team has been resolved', async () => {
    lookupTeamByShortId.mockResolvedValue({ teamId: 'uuid-3', shortId: 'REN-4821', name: 'The Renegades', division: 'Bristol Division 2' })

    render(<CloudConnectPage onComplete={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: /join an existing team/i }))

    expect(screen.getByLabelText(/team id/i)).toBeInTheDocument()
    expect(screen.queryByLabelText(/^pin$/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /join team/i })).not.toBeInTheDocument()
  })

  it('looks the team up on blur and shows its name before the PIN is entered', async () => {
    lookupTeamByShortId.mockResolvedValue({ teamId: 'uuid-3', shortId: 'REN-4821', name: 'The Renegades', division: 'Bristol Division 2' })

    render(<CloudConnectPage onComplete={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: /join an existing team/i }))
    await userEvent.type(screen.getByLabelText(/team id/i), 'REN-4821')
    await userEvent.tab()

    await waitFor(() => expect(screen.getByText(/the renegades/i)).toBeInTheDocument())
    expect(screen.getByText(/bristol division 2/i)).toBeInTheDocument()
    expect(loadTeamByShortId).not.toHaveBeenCalled()
  })

  it('shows "Team not found" from the lookup without attempting a join', async () => {
    lookupTeamByShortId.mockRejectedValue(new Error('Team not found — check the link.'))

    render(<CloudConnectPage onComplete={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: /join an existing team/i }))
    await userEvent.type(screen.getByLabelText(/team id/i), 'XXX-0000')
    await userEvent.tab()

    await waitFor(() => expect(screen.getByText(/team not found/i)).toBeInTheDocument())
    expect(loadTeamByShortId).not.toHaveBeenCalled()
    // Never prompt for a PIN for a team that doesn't exist
    expect(screen.queryByLabelText(/^pin$/i)).not.toBeInTheDocument()
  })

  it('keeps the Team ID and stays on the join screen when the PIN is wrong', async () => {
    lookupTeamByShortId.mockResolvedValue({ teamId: 'uuid-3', shortId: 'REN-4821', name: 'The Renegades', division: 'Bristol Division 2' })
    loadTeamByShortId.mockRejectedValue(new Error('Wrong PIN.'))
    const onComplete = vi.fn()

    render(<CloudConnectPage onComplete={onComplete} />)
    await userEvent.click(screen.getByRole('button', { name: /join an existing team/i }))
    await userEvent.type(screen.getByLabelText(/team id/i), 'REN-4821')
    await userEvent.tab()
    await waitFor(() => expect(screen.getByLabelText(/^pin$/i)).toBeInTheDocument())
    await userEvent.type(screen.getByLabelText(/^pin$/i), '9999')
    await userEvent.click(screen.getByRole('button', { name: /join team/i }))

    await waitFor(() => expect(screen.getByText(/wrong pin/i)).toBeInTheDocument())
    expect(screen.getByLabelText(/team id/i)).toHaveValue('REN-4821')
    expect(onComplete).not.toHaveBeenCalled()
  })
})

describe('CloudConnectPage arriving via invite link', () => {
  it('starts in join mode with the Team ID pre-filled and read-only', async () => {
    lookupTeamByShortId.mockResolvedValue({ teamId: 'uuid-4', shortId: 'REN-4821', name: 'The Renegades', division: 'Bristol Division 2' })

    render(<CloudConnectPage onComplete={vi.fn()} joinShortId="REN-4821" />)

    const idField = screen.getByLabelText(/team id/i)
    expect(idField).toHaveValue('REN-4821')
    expect(idField).toHaveAttribute('readonly')
    expect(screen.queryByRole('button', { name: /create a new team/i })).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByText(/the renegades/i)).toBeInTheDocument())
  })

  it('looks the team up on mount without waiting for a blur', async () => {
    lookupTeamByShortId.mockResolvedValue({ teamId: 'uuid-4', shortId: 'REN-4821', name: 'The Renegades', division: 'Bristol Division 2' })

    render(<CloudConnectPage onComplete={vi.fn()} joinShortId="REN-4821" />)

    await waitFor(() => expect(lookupTeamByShortId).toHaveBeenCalledWith('REN-4821'))
  })

  it('works with no local team config at all (onboarding was skipped)', async () => {
    localStorage.clear()
    lookupTeamByShortId.mockResolvedValue({ teamId: 'uuid-4', shortId: 'REN-4821', name: 'The Renegades', division: 'Bristol Division 2' })

    render(<CloudConnectPage onComplete={vi.fn()} joinShortId="REN-4821" />)

    expect(screen.getByLabelText(/team id/i)).toHaveValue('REN-4821')
  })
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test -- src/tests/CloudConnectPage.test.jsx`

Expected: FAIL — the chooser tests fail on the missing "Join an existing team" button; the invite-link tests fail because `joinShortId` is ignored. The old create-mode tests should still pass.

The last chooser test ("works with no local team config") is the one that catches a real trap: the current component starts with `if (!config) return null`, so it renders nothing when onboarding was skipped.

- [ ] **Step 3: Write the implementation**

Replace the entire contents of `src/pages/CloudConnectPage.jsx` with:

```jsx
import { useState, useEffect } from 'react'
import { getTeamConfig, setTeamConfig } from '../storage'
import { createTeam, pushAllLocalData, loadTeamByShortId, lookupTeamByShortId } from '../sync'

// joinShortId — set when the user arrived via an invite link (?join=SHORT_ID).
// It puts the page straight into join mode with the ID locked in, so a new
// scorer never sees "Create a new team" and can't make a duplicate by mistake.
export default function CloudConnectPage({ onComplete, joinShortId = null }) {
  // May be null: the invite-link path skips onboarding, so there is no local
  // team config yet. Only create mode needs it.
  const config = getTeamConfig()
  const fromLink = !!joinShortId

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
    if (joinShortId) runLookup(joinShortId)
  }, [joinShortId])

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
      setTeamConfig({ ...(config || {}), teamId: result.teamId, shortId: result.shortId })
      onComplete()
    } catch (err) {
      setJoinError(err.message)
    } finally {
      setLoadingJoin(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-gray-50">
      <div className="card w-full max-w-sm">
        <div className="text-center mb-6">
          <div className="text-4xl mb-2">☁️</div>
          <h2 className="text-xl font-bold">
            {fromLink ? 'Join your team' : 'Set up cloud sync'}
          </h2>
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
              <p className="font-bold">Join an existing team</p>
              <p className="text-xs text-gray-500 mt-0.5">Have an invite link or Team ID?</p>
            </button>

            <button
              onClick={() => { setMode('create'); setCreateError('') }}
              className="w-full text-left border border-gray-200 rounded-xl p-4 mb-4 hover:bg-gray-50 active:bg-gray-100 transition-colors"
            >
              <p className="font-bold">Create a new team</p>
              <p className="text-xs text-gray-500 mt-0.5">Only if you're setting up a brand-new team.</p>
            </button>

            <button
              onClick={handleSkip}
              className="text-xs text-gray-400 hover:text-gray-600 w-full text-center py-2 transition-colors"
            >
              Continue without cloud sync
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

            {joinError && <p className="text-red-600 text-sm">{joinError}</p>}

            {foundTeam && (
              <button
                type="submit"
                disabled={loadingJoin}
                className="btn btn-primary btn-md w-full"
              >
                {loadingJoin ? 'Joining…' : 'Join team →'}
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
            {createError && <p className="text-red-600 text-sm">{createError}</p>}
            <button
              type="submit"
              disabled={loadingCreate}
              className="btn btn-primary btn-md w-full"
            >
              {loadingCreate ? 'Creating…' : 'Set up cloud sync →'}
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
  )
}
```

Two things to note while implementing:

1. The old `if (!config) return null` guard is gone deliberately — an invite-link arrival has no config. `config` is only dereferenced in create mode, which is unreachable without onboarding.
2. All `useState`/`useEffect` calls come before any conditional rendering, so hook order is stable across renders.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test -- src/tests/CloudConnectPage.test.jsx`

Expected: PASS, 15 tests.

- [ ] **Step 5: Run the full suite**

Run: `npm test`

Expected: PASS. `App.cloudgate.test.jsx` still passes because chooser mode keeps the "Set up cloud sync" heading.

- [ ] **Step 6: Commit**

```bash
git add src/pages/CloudConnectPage.jsx src/tests/CloudConnectPage.test.jsx
git commit -m "$(cat <<'EOF'
feat(invite): make joining a team a peer of creating one

A new scorer reached this page, saw "Create a new team" as the primary
button, typed the team name in lowercase, and created a duplicate team
instead of joining. Replace the create-first layout with an explicit
chooser, and accept a joinShortId prop so an invite link lands straight
in join mode with the ID locked in.

The team's name is now resolved and shown before the PIN is requested,
so the scorer can confirm they're in the right place. The old
"no config, render nothing" guard is dropped — the invite-link path
skips onboarding and legitimately has no local config.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 3: On join, take name/division from the cloud and store the verified PIN

Two writes that only matter once onboarding can be skipped. Without them, an invited scorer ends up with no team name and an Admin gate that accepts `1234` instead of the real PIN.

**Files:**
- Modify: `src/pages/CloudConnectPage.jsx` (imports, and `handleJoin`)
- Test: `src/tests/CloudConnectPage.test.jsx` (add one describe block)

**Interfaces:**
- Consumes: `setPin` from `storage.js` (existing export, `storage.js:57`), imported aliased as `setLocalPin` to avoid colliding with the `setPin` state setter already in this component
- Produces: no new exports. After a successful join, `sft_team` holds `{ name, division, teamId, shortId, setupComplete: true }` and `sft_pin` holds the verified PIN.

- [ ] **Step 1: Write the failing tests**

Append this describe block to the end of `src/tests/CloudConnectPage.test.jsx`, and add `getPin` to the storage import at the top of the file (`import { getTeamConfig, setTeamConfig, getPin } from '../storage'`).

Each test waits for the PIN field before typing, because Task 2 only reveals it once the lookup has resolved a team:

```jsx
// Renders in join-link mode and waits for the lookup to reveal the PIN field
async function renderJoinedByLink() {
  render(<CloudConnectPage onComplete={vi.fn()} joinShortId="REN-4821" />)
  await waitFor(() => expect(screen.getByLabelText(/^pin$/i)).toBeInTheDocument())
}

describe('CloudConnectPage join writes', () => {
  it('takes the team name and division from the cloud, not from local config', async () => {
    loadTeamByShortId.mockResolvedValue({ teamId: 'uuid-5', shortId: 'REN-4821', name: 'The Renegades', division: 'Bristol Division 2' })
    lookupTeamByShortId.mockResolvedValue({ teamId: 'uuid-5', shortId: 'REN-4821', name: 'The Renegades', division: 'Bristol Division 2' })

    await renderJoinedByLink()
    await userEvent.type(screen.getByLabelText(/^pin$/i), '1234')
    await userEvent.click(screen.getByRole('button', { name: /join team/i }))

    await waitFor(() => expect(getTeamConfig().teamId).toBe('uuid-5'))
    // 'Test FC' / 'Bristol Div 2' is what beforeEach put in local config
    expect(getTeamConfig().name).toBe('The Renegades')
    expect(getTeamConfig().division).toBe('Bristol Division 2')
  })

  it('marks setup complete so a link arrival never falls back to onboarding', async () => {
    localStorage.clear()
    loadTeamByShortId.mockResolvedValue({ teamId: 'uuid-5', shortId: 'REN-4821', name: 'The Renegades', division: 'Bristol Division 2' })
    lookupTeamByShortId.mockResolvedValue({ teamId: 'uuid-5', shortId: 'REN-4821', name: 'The Renegades', division: 'Bristol Division 2' })

    await renderJoinedByLink()
    await userEvent.type(screen.getByLabelText(/^pin$/i), '1234')
    await userEvent.click(screen.getByRole('button', { name: /join team/i }))

    await waitFor(() => expect(getTeamConfig().setupComplete).toBe(true))
  })

  it('stores the verified PIN locally instead of leaving the 1234 default', async () => {
    loadTeamByShortId.mockResolvedValue({ teamId: 'uuid-5', shortId: 'REN-4821', name: 'The Renegades', division: 'Bristol Division 2' })
    lookupTeamByShortId.mockResolvedValue({ teamId: 'uuid-5', shortId: 'REN-4821', name: 'The Renegades', division: 'Bristol Division 2' })

    expect(getPin()).toBe('1234') // storage.js default

    await renderJoinedByLink()
    await userEvent.type(screen.getByLabelText(/^pin$/i), '8675')
    await userEvent.click(screen.getByRole('button', { name: /join team/i }))

    await waitFor(() => expect(getPin()).toBe('8675'))
  })

  it('does not store the PIN when the join fails', async () => {
    lookupTeamByShortId.mockResolvedValue({ teamId: 'uuid-5', shortId: 'REN-4821', name: 'The Renegades', division: 'Bristol Division 2' })
    loadTeamByShortId.mockRejectedValue(new Error('Wrong PIN.'))

    await renderJoinedByLink()
    await userEvent.type(screen.getByLabelText(/^pin$/i), '9999')
    await userEvent.click(screen.getByRole('button', { name: /join team/i }))

    await waitFor(() => expect(screen.getByText(/wrong pin/i)).toBeInTheDocument())
    expect(getPin()).toBe('1234')
  })
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test -- src/tests/CloudConnectPage.test.jsx`

Expected: FAIL on three of the four new tests — name stays `'Test FC'`, `setupComplete` is undefined, and `getPin()` stays `'1234'`. ("does not store the PIN when the join fails" passes already; it's the guard that keeps the fix honest.)

- [ ] **Step 3: Write the implementation**

In `src/pages/CloudConnectPage.jsx`, change the storage import:

```jsx
import { getTeamConfig, setTeamConfig, setPin as setLocalPin } from '../storage'
```

Then replace the `try` block inside `handleJoin` with:

```jsx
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
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test -- src/tests/CloudConnectPage.test.jsx`

Expected: PASS, 19 tests.

- [ ] **Step 5: Run the full suite**

Run: `npm test`

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/pages/CloudConnectPage.jsx src/tests/CloudConnectPage.test.jsx
git commit -m "$(cat <<'EOF'
fix(invite): adopt the cloud team's name and PIN when joining

Joining previously kept whatever name the user typed during onboarding,
which the invite-link path doesn't have at all, and never wrote sft_pin —
so getPin() fell back to its '1234' default and the scorer's Admin gate
rejected the real team PIN while accepting a guessable one.

Take name and division from the cloud team, mark setup complete, and
store the PIN that was just verified against teams.pin_hash. sft_pin
stays out of SYNC_KEYS, so this is a local write only.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 4: Route ?join= in App.jsx, with a destructive-join guard

**Files:**
- Modify: `src/App.jsx` (add hooks near the existing viewer-mode hooks around line 186-190; add a routing block after the `if (viewerShortId)` block, before `if (!onboarded)`)
- Test: `src/tests/App.join.test.jsx` (create)

**Interfaces:**
- Consumes: `<CloudConnectPage onComplete joinShortId />` from Tasks 2-3; existing `getActiveGame`, `getTeamConfig` from `storage.js`
- Produces: no exports. Behaviour only.

**Why the guard:** `pullAllData` (`src/sync.js`) overwrites every synced localStorage key unconditionally. A tapped link must not silently wipe a device that already holds data, and must never wipe one mid-game.

- [ ] **Step 1: Write the failing tests**

Create `src/tests/App.join.test.jsx`:

```jsx
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('../sync', () => ({
  createTeam: vi.fn(),
  pushAllLocalData: vi.fn(),
  loadTeamByShortId: vi.fn(),
  lookupTeamByShortId: vi.fn().mockResolvedValue({
    teamId: 'uuid-9', shortId: 'REN-4821', name: 'The Renegades', division: 'Bristol Division 2',
  }),
  pushKey: vi.fn().mockResolvedValue(undefined),
  pullAllData: vi.fn().mockResolvedValue(undefined),
  flushQueue: vi.fn().mockResolvedValue(undefined),
  loadViewerData: vi.fn(),
}))

import App from '../App'
import { setTeamConfig } from '../storage'

function withJoinUrl(shortId) {
  vi.stubGlobal('location', { ...window.location, search: `?join=${shortId}` })
}

beforeEach(() => {
  localStorage.clear()
  vi.clearAllMocks()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('App join link', () => {
  it('skips onboarding and opens join mode with the Team ID pre-filled', async () => {
    withJoinUrl('REN-4821')

    render(<App />)

    expect(screen.getByLabelText(/team id/i)).toHaveValue('REN-4821')
    // OnboardingPage's tagline must not appear — that's the screen we're bypassing
    expect(screen.queryByText(/let's get your team set up/i)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/team name/i)).not.toBeInTheDocument()
  })

  it('asks for confirmation before replacing an existing team on this device', async () => {
    withJoinUrl('REN-4821')
    setTeamConfig({ name: 'Other FC', division: 'Div 3', setupComplete: true, teamId: 'existing-uuid', shortId: 'OTH-1111' })

    render(<App />)

    expect(screen.getByText(/replace/i)).toBeInTheDocument()
    expect(screen.queryByLabelText(/team id/i)).not.toBeInTheDocument()
  })

  it('proceeds to join mode once the replacement is confirmed', async () => {
    withJoinUrl('REN-4821')
    setTeamConfig({ name: 'Other FC', division: 'Div 3', setupComplete: true, teamId: 'existing-uuid', shortId: 'OTH-1111' })

    render(<App />)
    await userEvent.click(screen.getByRole('button', { name: /join REN-4821/i }))

    expect(screen.getByLabelText(/team id/i)).toHaveValue('REN-4821')
  })

  it('falls through to the normal app when the replacement is cancelled', async () => {
    withJoinUrl('REN-4821')
    setTeamConfig({ name: 'Other FC', division: 'Div 3', setupComplete: true, teamId: 'existing-uuid', shortId: 'OTH-1111' })

    render(<App />)
    await userEvent.click(screen.getByRole('button', { name: /cancel/i }))

    await waitFor(() => expect(screen.getByText(/season stats/i)).toBeInTheDocument())
    expect(screen.queryByLabelText(/team id/i)).not.toBeInTheDocument()
  })

  it('refuses outright when a game is in progress', async () => {
    withJoinUrl('REN-4821')
    setTeamConfig({ name: 'Other FC', division: 'Div 3', setupComplete: true, teamId: 'existing-uuid', shortId: 'OTH-1111' })
    localStorage.setItem('sft_active_game', JSON.stringify({ setup: { home: 'Us', away: 'Them' } }))

    render(<App />)

    expect(screen.getByText(/game in progress/i)).toBeInTheDocument()
    expect(screen.queryByLabelText(/team id/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /join REN-4821/i })).not.toBeInTheDocument()
  })

  it('lets a viewer link win when both params are present', async () => {
    vi.stubGlobal('location', { ...window.location, search: '?view=REN-4821&join=REN-4821' })
    const { loadViewerData } = await import('../sync')
    loadViewerData.mockReturnValue(new Promise(() => {})) // never resolves — stays on the loading screen

    render(<App />)

    expect(screen.getByText(/loading/i)).toBeInTheDocument()
    expect(screen.queryByLabelText(/team id/i)).not.toBeInTheDocument()
  })
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test -- src/tests/App.join.test.jsx`

Expected: FAIL — `?join=` is ignored, so a fresh install renders `OnboardingPage` and there is no Team ID field.

- [ ] **Step 3: Write the implementation**

**3a.** In `src/App.jsx`, add these two hooks immediately after the existing `viewerLoading` hook (around line 190), so they sit *before* the viewer-mode early return and hook order stays stable:

```jsx
  // ── Join via invite link (?join=SHORT_ID) ──────────────────
  // Sends a new scorer straight into CloudConnectPage's join mode, skipping
  // onboarding — they have no team of their own to name.
  const [joinShortId] = useState(() => new URLSearchParams(window.location.search).get('join'))
  const [joinConfirmed, setJoinConfirmed] = useState(false)
  const [joinDismissed, setJoinDismissed] = useState(false)
```

**3b.** Add this block *after* the closing brace of the `if (viewerShortId) { … }` block and *before* `if (!onboarded) {`. Placing it after the viewer block is what makes `?view=` win when both params are present:

```jsx
  // A join link is destructive: loadTeamByShortId → pullAllData overwrites every
  // synced localStorage key. Never wipe a device silently, never mid-game.
  if (joinShortId && !joinDismissed) {
    if (getActiveGame()) return (
      <div className="max-w-lg mx-auto p-8 text-center mt-16">
        <p className="text-4xl mb-4">🎮</p>
        <p className="font-semibold text-lg mb-1">Game in progress</p>
        <p className="text-sm text-gray-500 mb-6">
          Joining a team replaces the data on this device. Finish and save the
          current game first, then open the invite link again.
        </p>
        <button onClick={() => setJoinDismissed(true)} className="btn btn-primary btn-md">
          Back to the game
        </button>
      </div>
    )

    if (getTeamConfig()?.teamId && !joinConfirmed) return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-gray-50">
        <div className="card w-full max-w-sm text-center">
          <p className="text-4xl mb-3">⚠️</p>
          <h2 className="text-xl font-bold mb-1">Join a different team?</h2>
          <p className="text-sm text-gray-500 mb-5">
            This device already holds <strong>{getTeamConfig().name}</strong>. Joining{' '}
            <span className="font-mono font-bold">{joinShortId}</span> will replace all
            data on this device with that team's.
          </p>
          <button onClick={() => setJoinConfirmed(true)} className="btn btn-primary btn-md w-full mb-2">
            Join {joinShortId}
          </button>
          <button onClick={() => setJoinDismissed(true)} className="btn btn-ghost btn-sm w-full">
            Cancel
          </button>
        </div>
      </div>
    )

    return (
      <CloudConnectPage
        joinShortId={joinShortId}
        onComplete={() => {
          setJoinDismissed(true)
          setOnboarded(true)
          setCloudConnected(true)
        }}
      />
    )
  }
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test -- src/tests/App.join.test.jsx`

Expected: PASS, 6 tests.

- [ ] **Step 5: Run the full suite**

Run: `npm test`

Expected: PASS. `App.cloudgate.test.jsx`, `App.viewer.test.jsx`, and `App.offline.test.jsx` all render without a `?join=` param, so the new block is skipped entirely for them.

- [ ] **Step 6: Commit**

```bash
git add src/App.jsx src/tests/App.join.test.jsx
git commit -m "$(cat <<'EOF'
feat(invite): route ?join= links into CloudConnectPage's join mode

A new scorer tapping an invite link now skips onboarding entirely and
lands on the join form with the Team ID filled in — no team to invent,
no wrong button to press.

Guarded, because joining runs pullAllData and that overwrites every
synced localStorage key: a device that already holds a team asks for
confirmation first, and a device mid-game refuses outright. ?view= still
wins if both params somehow appear.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 5: Invite-link button in Admin

**Files:**
- Modify: `src/pages/AdminPage.jsx` (`TeamIdSection`, around lines 304-350)
- Test: `src/tests/AdminPage.invitelink.test.jsx` (create)

**Interfaces:**
- Consumes: `getTeamConfig()` (already imported in `AdminPage.jsx`)
- Produces: no exports. `TeamIdSection` renders two link buttons: "🔗 Copy viewer link" (`?view=`) and "🔗 Copy invite link" (`?join=`).

- [ ] **Step 1: Write the failing test**

Create `src/tests/AdminPage.invitelink.test.jsx`:

```jsx
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import AdminPage from '../pages/AdminPage'
import { setTeamConfig, setPin } from '../storage'

const writeText = vi.fn().mockResolvedValue(undefined)

beforeEach(() => {
  localStorage.clear()
  setPin('1234')
  setTeamConfig({
    name: 'Renegades', division: 'Division 1', setupComplete: true,
    teamId: 'team-uuid', shortId: 'REN-1234',
  })
  writeText.mockClear()
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  })
})

async function unlock() {
  render(<AdminPage onBack={() => {}} />)
  await userEvent.type(screen.getByPlaceholderText('••••'), '1234')
  await userEvent.click(screen.getByRole('button', { name: /unlock/i }))
}

describe('AdminPage invite link', () => {
  it('offers both a viewer link and an invite link', async () => {
    await unlock()
    await waitFor(() => expect(screen.getByRole('button', { name: /copy viewer link/i })).toBeInTheDocument())
    expect(screen.getByRole('button', { name: /copy invite link/i })).toBeInTheDocument()
  })

  it('copies a ?join= URL carrying the Team ID and no PIN', async () => {
    await unlock()
    await waitFor(() => expect(screen.getByRole('button', { name: /copy invite link/i })).toBeInTheDocument())

    await userEvent.click(screen.getByRole('button', { name: /copy invite link/i }))

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    const url = writeText.mock.calls[0][0]
    expect(url).toContain('?join=REN-1234')
    expect(url).not.toMatch(/pin/i)
    expect(url).not.toContain('1234&')
  })

  it('still copies a ?view= URL for the viewer link', async () => {
    await unlock()
    await waitFor(() => expect(screen.getByRole('button', { name: /copy viewer link/i })).toBeInTheDocument())

    await userEvent.click(screen.getByRole('button', { name: /copy viewer link/i }))

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    expect(writeText.mock.calls[0][0]).toContain('?view=REN-1234')
  })

  it('explains who each link is for', async () => {
    await unlock()
    await waitFor(() => expect(screen.getByText(/read-only/i)).toBeInTheDocument())
    expect(screen.getByText(/scorer/i)).toBeInTheDocument()
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- src/tests/AdminPage.invitelink.test.jsx`

Expected: FAIL — no "Copy invite link" button exists.

- [ ] **Step 3: Write the implementation**

In `src/pages/AdminPage.jsx`, replace the whole `TeamIdSection` function with:

```jsx
function TeamIdSection() {
  const config = getTeamConfig()
  const shortId = config?.shortId
  const [copied, setCopied] = useState(false)
  const [linkCopied, setLinkCopied] = useState(false)
  const [inviteCopied, setInviteCopied] = useState(false)

  if (!shortId || config?.teamId === 'local') return null

  function copyText(text, setFlag) {
    if (!navigator.clipboard) return
    navigator.clipboard.writeText(text).then(() => {
      setFlag(true)
      setTimeout(() => setFlag(false), 1500)
    }).catch(() => {})
  }

  // The invite link carries the Team ID only — never the PIN, so a forwarded
  // message can't hand someone write access on its own.
  function linkFor(param) {
    return `${window.location.origin}${window.location.pathname}?${param}=${shortId}`
  }

  return (
    <div className="card mb-4">
      <h3 className="font-semibold mb-2 text-sm text-gray-600">☁️ Your Team ID</h3>
      <div className="flex items-center gap-2 mb-4">
        <span className="font-mono text-xl font-bold tracking-widest text-blue-700">{shortId}</span>
        <button onClick={() => copyText(shortId, setCopied)} className="btn btn-ghost btn-sm">
          {copied ? '✓ Copied' : 'Copy'}
        </button>
      </div>

      <div className="border-t border-gray-100 pt-3 space-y-3">
        <div>
          <button
            onClick={() => copyText(linkFor('view'), setLinkCopied)}
            className="btn btn-ghost btn-sm text-xs"
          >
            {linkCopied ? '✅ Copied!' : '🔗 Copy viewer link'}
          </button>
          <p className="text-xs text-gray-500 mt-1">
            Read-only. For players and parents — no PIN needed.
          </p>
        </div>

        <div>
          <button
            onClick={() => copyText(linkFor('join'), setInviteCopied)}
            className="btn btn-ghost btn-sm text-xs"
          >
            {inviteCopied ? '✅ Copied!' : '🔗 Copy invite link'}
          </button>
          <p className="text-xs text-gray-500 mt-1">
            For a new scorer who'll enter game data. Send them the PIN separately —
            it's deliberately not in the link.
          </p>
        </div>
      </div>
    </div>
  )
}
```

Note the old "Share this ID with anyone who needs to load your team data" line is gone — the two per-link explanations replace it, and it was misleading anyway (sharing the ID alone doesn't grant access; the PIN does).

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -- src/tests/AdminPage.invitelink.test.jsx`

Expected: PASS, 4 tests.

- [ ] **Step 5: Run the full suite and the build**

Run: `npm test && npm run build`

Expected: Tests PASS (including the existing `AdminPage.viewerlink.test.jsx` and `AdminPage.teamid.test.jsx`, both of which still find their buttons). Build completes with no errors.

If `AdminPage.viewerlink.test.jsx` fails, read it before changing it — it asserts `getByText(/copy viewer link/i)`, which the new markup still satisfies.

- [ ] **Step 6: Commit**

```bash
git add src/pages/AdminPage.jsx src/tests/AdminPage.invitelink.test.jsx
git commit -m "$(cat <<'EOF'
feat(invite): add a Copy invite link button to Admin

Gives the manager something to send a new scorer that lands them
directly in the join flow. Labels both links by who they're for, since
they grant different things: the viewer link is read-only for players and
parents, the invite link is for someone who'll enter game data.

The invite link carries the Team ID only. The PIN goes separately, so a
forwarded message can't hand out write access by itself.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 6: Manual verification on a real device path

Automated tests can't confirm the actual Supabase round-trip or that the link works from a phone. This task is a checklist, not code.

**Files:** none.

- [ ] **Step 1: Start the dev server**

Run: `npm run dev` → `http://localhost:5173/softball-tracker/`

- [ ] **Step 2: Copy an invite link as the manager**

Admin → unlock with the PIN → "☁️ Your Team ID" → **Copy invite link**. Confirm the clipboard holds `http://localhost:5173/softball-tracker/?join=<YOUR-ID>` and that it contains no PIN.

- [ ] **Step 3: Simulate the new scorer**

Open the copied URL in a private/incognito window (empty localStorage — this is what a new scorer's phone looks like). Confirm:

- Onboarding never appears — no team-name or division fields.
- The heading reads "Join your team".
- The Team ID is filled in and not editable.
- The team's real name and division appear in the blue banner before any PIN is typed.

- [ ] **Step 4: Check the failure paths**

- Enter a wrong PIN → "Wrong PIN.", Team ID still filled in, still on the join screen.
- Edit the URL to `?join=XXX-0000` and reload → "Team not found — check the link." with no PIN prompt.

- [ ] **Step 5: Complete the join and check what landed**

Enter the correct PIN → the app opens on Home with the roster and games pulled down. Then confirm the two Task 3 writes took effect:

- Home/Admin shows the *real* team name, not a blank or a typo.
- Admin unlocks with the **team's** PIN, and **rejects `1234`** (assuming the team PIN isn't `1234`).

- [ ] **Step 6: Check the destructive-join guard**

Back in the original (non-incognito) window, paste the same `?join=` URL. Confirm the "Join a different team?" confirmation appears and that **Cancel** returns to the app with your data intact. Then start a game, leave it in progress, and open the link again — confirm it refuses with "Game in progress".

- [ ] **Step 7: Commit nothing, report findings**

No commit for this task. Report anything that behaved differently from the above.

---

## Out of scope

Deliberately excluded, per the spec:

- **Case-insensitive duplicate-team check in `createTeam`.** The bug that let "the renegades" create a second Renegades team is still live. Do not fix it in this plan.
- Single-use or expiring join codes.
- Removing the stray duplicate team already in Supabase.
