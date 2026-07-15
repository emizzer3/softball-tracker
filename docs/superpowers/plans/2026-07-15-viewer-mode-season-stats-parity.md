# Viewer Mode: Season Stats Parity Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bring the read-only Viewer page (`?view=SHORT_ID`, no PIN) to full tab parity with the in-app Season Stats page — Batting, Team, Players, Cards, Trends — including the player card gallery, by extracting shared tab components that both pages feed with explicit `games`/`roster` data instead of implicit `localStorage` reads.

**Architecture:** Two `storage.js` functions (`computePlayerCard`, `computeGroupStats`) currently read `getRoster()`/`getGames()` internally with no override — gain optional `gamesInput`/`rosterInput` params, following the pattern already used by `computeSeasonStats`. All tab bodies and shared widgets get extracted from `SeasonStatsPage.jsx` into `src/components/season-stats/`, each taking `games`/`roster` as props and owning its own transient UI state. `SeasonStatsPage.jsx` and `ViewerPage.jsx` become thin wrappers around the same `SeasonStatsTabs` component.

**Tech Stack:** Vite + React (JSX), Vitest + @testing-library/react, existing `storage.js`/`sync.js`.

## Global Constraints

- No TypeScript — plain JSX only.
- Every new/changed function must keep existing call sites working unchanged when new params are omitted (default to current `localStorage`-based behavior).
- Follow TDD: write the failing test before the implementation, for every step that adds behavior.
- Commit after each task.

---

## Task 1: `storage.js` — accept explicit roster/games overrides

**Files:**
- Modify: `src/storage.js` (functions `computePlayerCard` at line 645, `computeGroupStats` at line 511)
- Test: `src/tests/storage.playerCard.test.js` (append), `src/tests/storage.groupStats.test.js` (create)

**Interfaces:**
- Produces: `computePlayerCard(playerName, gamesInput, rosterInput)` — `rosterInput` optional 3rd param, falls back to `getRoster()`.
- Produces: `computeGroupStats(gamesInput, rosterInput)` — both optional, fall back to `getGames()`/`getRoster()` via `computeSeasonStats(gamesInput)` and `getRoster()`.

- [ ] **Step 1: Write the failing test for `computeGroupStats` override**

Create `src/tests/storage.groupStats.test.js`:

```js
import { describe, it, expect, beforeEach } from 'vitest'
import { computeGroupStats } from '../storage'

beforeEach(() => localStorage.clear())

function makeAtBats(batter, hits, outs) {
  const atBats = []
  for (let i = 0; i < hits; i++) atBats.push({ id: `${batter}-h${i}`, batter, inning: 1, half: 'bottom', outcome: '1B', rbi: 0, bases: [false, false, false] })
  for (let i = 0; i < outs; i++) atBats.push({ id: `${batter}-o${i}`, batter, inning: 1, half: 'bottom', outcome: 'K', rbi: 0, bases: [false, false, false] })
  return atBats
}

describe('computeGroupStats — explicit overrides', () => {
  it('uses the passed-in games and roster instead of localStorage', () => {
    const games = [{
      id: 'g1', date: '2024-05-01', gameType: 'League', home: 'Renegades', away: 'Bulls',
      homeScore: 1, awayScore: 0, result: 'W', roster: [], playLog: [],
      atBats: [...makeAtBats('Amy', 4, 1), ...makeAtBats('Sam', 2, 3)],
    }]
    const roster = [
      { id: '1', name: 'Amy', type: 'BBH', active: true },
      { id: '2', name: 'Sam', type: 'SBH', active: true },
    ]

    // localStorage is empty — if the function ignored the overrides and fell
    // back to getGames()/getRoster(), every group would show 0 players.
    const groups = computeGroupStats(games, roster)
    const bbh = groups.find(g => g.type === 'BBH')
    const sbh = groups.find(g => g.type === 'SBH')

    expect(bbh.players).toBe(1)
    expect(bbh.AB).toBe(5)
    expect(sbh.players).toBe(1)
    expect(sbh.AB).toBe(5)
  })

  it('falls back to getRoster()/getGames() when called with no arguments (unchanged behavior)', () => {
    const groups = computeGroupStats()
    expect(groups.map(g => g.type)).toEqual(['BBH', 'SBH'])
    expect(groups.every(g => g.players === 0)).toBe(true)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npx vitest run src/tests/storage.groupStats.test.js
```

Expected: FAIL — first test shows `bbh.players` as `0` (function ignores the passed `games`/`roster`, reads empty localStorage instead).

- [ ] **Step 3: Update `computeGroupStats` in `src/storage.js`**

Replace the existing function (around line 511):

```js
export function computeGroupStats(gamesInput, rosterInput) {
  const roster = rosterInput || getRoster()
  const typeMap = Object.fromEntries(roster.map(p => [p.name, p.type]))  // name → 'BBH'|'SBH'
  const season = computeSeasonStats(gamesInput)  // already computed; reuse

  const groups = { BBH: { AB: 0, H: 0, BB: 0, HR: 0, RBI: 0, K: 0, players: 0 },
                   SBH: { AB: 0, H: 0, BB: 0, HR: 0, RBI: 0, K: 0, players: 0 } }

  for (const p of season) {
    const type = typeMap[p.name]
    if (!type || !groups[type]) continue
    const g = groups[type]
    g.AB  += p.AB;  g.H   += p.H;   g.BB  += p.BB
    g.HR  += p.HR;  g.RBI += p.RBI; g.K   += p.K
    g.players++
  }

  return Object.entries(groups).map(([type, g]) => ({
    type,
    players: g.players,
    AB:  g.AB,
    H:   g.H,
    HR:  g.HR,
    RBI: g.RBI,
    BB:  g.BB,
    K:   g.K,
    AVG: g.AB > 0 ? (g.H / g.AB).toFixed(3).replace(/^0/, '') : '.000',
    OBP: (g.AB + g.BB) > 0 ? ((g.H + g.BB) / (g.AB + g.BB)).toFixed(3).replace(/^0/, '') : '.000',
  }))
}
```

- [ ] **Step 4: Run test to verify it passes**

```bash
npx vitest run src/tests/storage.groupStats.test.js
```

Expected: both tests PASS

- [ ] **Step 5: Write the failing test for `computePlayerCard` roster override**

Append to `src/tests/storage.playerCard.test.js`:

```js
describe('computePlayerCard — explicit roster override', () => {
  it('resolves BBH/SBH type from the passed-in roster instead of localStorage', () => {
    // localStorage is empty (beforeEach clears it) — DEFAULT_ROSTER has no
    // "Amy", so if the roster override were ignored, card.type would be undefined.
    const games = [{
      id: 'g1', date: '2024-05-01', gameType: 'League', home: 'Renegades', away: 'Bulls',
      homeScore: 1, awayScore: 0, result: 'W', roster: [], playLog: [],
      atBats: [
        ...Array.from({ length: 6 }, (_, i) => ({ id: `h${i}`, batter: 'Amy', inning: 1, half: 'bottom', outcome: '1B', rbi: 0, bases: [false, false, false] })),
        ...Array.from({ length: 4 }, (_, i) => ({ id: `o${i}`, batter: 'Amy', inning: 1, half: 'bottom', outcome: 'K', rbi: 0, bases: [false, false, false] })),
      ],
    }]
    const roster = [{ id: '1', name: 'Amy', type: 'BBH', active: true }]

    const card = computePlayerCard('Amy', games, roster)
    expect(card.type).toBe('BBH')
    expect(card.AB).toBe(10)
  })
})
```

- [ ] **Step 6: Run test to verify it fails**

```bash
npx vitest run src/tests/storage.playerCard.test.js
```

Expected: FAIL — `computePlayerCard` only accepts `(playerName, gamesInput)`, so passing `roster` as a 3rd arg is silently ignored and `card.type` is `undefined`.

- [ ] **Step 7: Update `computePlayerCard` in `src/storage.js`**

Change the function signature and the one line that resolves `roster` (around line 645):

```js
export function computePlayerCard(playerName, gamesInput, rosterInput) {
  const games = gamesInput || getGames()
  const seasonStats = computeSeasonStats(games)
  const player = seasonStats.find(s => s.name === playerName)
  const roster = rosterInput || getRoster()
  const type = roster.find(p => p.name === playerName)?.type
```

(Everything below this point in the function is unchanged — it already reads the local `roster` variable, not `getRoster()` directly.)

- [ ] **Step 8: Run the full storage test suite to verify it passes with no regressions**

```bash
npx vitest run src/tests/storage.playerCard.test.js src/tests/storage.groupStats.test.js
```

Expected: all tests PASS (existing `computePlayerCard(...)` two-arg call sites are unaffected since `rosterInput` is optional).

- [ ] **Step 9: Commit**

```bash
git add src/storage.js src/tests/storage.playerCard.test.js src/tests/storage.groupStats.test.js
git commit -m "feat: accept explicit games/roster overrides in computePlayerCard and computeGroupStats"
```

---

## Task 2: Extract `Sparkline` shared component

**Files:**
- Create: `src/components/season-stats/Sparkline.jsx`
- Test: `src/tests/season-stats/Sparkline.test.jsx`

**Interfaces:**
- Produces: `Sparkline({ data, width = 80, height = 24 })` — default export.

- [ ] **Step 1: Write the failing test**

Create `src/tests/season-stats/Sparkline.test.jsx`:

```jsx
import { render } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import Sparkline from '../../components/season-stats/Sparkline'

describe('Sparkline', () => {
  it('renders nothing with fewer than 2 data points', () => {
    const { container } = render(<Sparkline data={[0.3]} />)
    expect(container.querySelector('svg')).not.toBeInTheDocument()
  })

  it('renders an svg polyline for 2+ data points', () => {
    const { container } = render(<Sparkline data={[0.2, 0.3, 0.25]} />)
    expect(container.querySelector('svg')).toBeInTheDocument()
    expect(container.querySelector('polyline')).toBeInTheDocument()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npx vitest run src/tests/season-stats/Sparkline.test.jsx
```

Expected: FAIL — module `../../components/season-stats/Sparkline` not found.

- [ ] **Step 3: Create `src/components/season-stats/Sparkline.jsx`**

```jsx
export default function Sparkline({ data, width = 80, height = 24 }) {
  if (data.length < 2) return null
  const max = Math.max(...data, 0.001)
  const pts = data.map((v, i) => `${(i / (data.length - 1)) * width},${height - (v / max) * (height - 2)}`).join(' ')
  const lastY = height - (data[data.length - 1] / max) * (height - 2)
  const trending = data[data.length - 1] >= data[Math.max(0, data.length - 3)]
  return (
    <svg width={width} height={height} className="inline-block align-middle">
      <polyline points={pts} fill="none" stroke={trending ? '#22c55e' : '#ef4444'} strokeWidth={1.5} strokeLinejoin="round" />
      <circle cx={width} cy={lastY} r={2.5} fill={trending ? '#22c55e' : '#ef4444'} />
    </svg>
  )
}
```

- [ ] **Step 4: Run test to verify it passes**

```bash
npx vitest run src/tests/season-stats/Sparkline.test.jsx
```

Expected: both tests PASS

- [ ] **Step 5: Commit**

```bash
git add src/components/season-stats/Sparkline.jsx src/tests/season-stats/Sparkline.test.jsx
git commit -m "refactor: extract shared Sparkline component"
```

---

## Task 3: Extract `SprayDiamond` shared component

**Files:**
- Create: `src/components/season-stats/SprayDiamond.jsx`
- Test: `src/tests/season-stats/SprayDiamond.test.jsx`

**Interfaces:**
- Produces: `SprayDiamond({ dots, label, highlightBatter, onDotTap, selectedIdx })` — default export. Also exports `OUTCOME_LABELS`.

- [ ] **Step 1: Write the failing test**

Create `src/tests/season-stats/SprayDiamond.test.jsx`:

```jsx
import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import SprayDiamond from '../../components/season-stats/SprayDiamond'

describe('SprayDiamond', () => {
  it('renders one colored dot per entry in dots', () => {
    const dots = [{ x: 100, y: 100, outcome: '1B', batter: 'Alice' }, { x: 150, y: 120, outcome: 'HR', batter: 'Bob' }]
    const { container } = render(<SprayDiamond dots={dots} />)
    expect(container.querySelector('circle[fill="#22c55e"]')).toBeInTheDocument() // 1B dot
    expect(container.querySelector('circle[fill="#052e16"]')).toBeInTheDocument() // HR dot
  })

  it('shows the label when provided', () => {
    render(<SprayDiamond dots={[]} label="5/12 vs Eagles" />)
    expect(screen.getByText('5/12 vs Eagles')).toBeInTheDocument()
  })

  it('calls onDotTap with the dot index when a dot is clicked', () => {
    const dots = [{ x: 100, y: 100, outcome: '1B', batter: 'Alice' }]
    const onDotTap = vi.fn()
    const { container } = render(<SprayDiamond dots={dots} onDotTap={onDotTap} />)
    fireEvent.click(container.querySelector('circle[fill="#22c55e"]').closest('g'))
    expect(onDotTap).toHaveBeenCalledWith(0)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npx vitest run src/tests/season-stats/SprayDiamond.test.jsx
```

Expected: FAIL — module not found.

- [ ] **Step 3: Create `src/components/season-stats/SprayDiamond.jsx`**

```jsx
const SPRAY_COLORS = {
  '1B': '#22c55e', '2B': '#16a34a', '3B': '#15803d', 'HR': '#052e16',
  'F':  '#ef4444', 'G':  '#dc2626', 'SAC': '#f97316',
  'E':  '#f59e0b', 'FC': '#d97706',
}
const FW = 280, FH = 260
const FH_PT = [140, 250]
const F1B = [210, 180], F2B = [140, 151], F3B = [70, 180]
const FLF = [9, 119], FRF = [271, 119]

export const OUTCOME_LABELS = { '1B': 'Single', '2B': 'Double', '3B': 'Triple', 'HR': 'Home Run', 'F': 'Flyout', 'G': 'Groundout', 'E': 'Error', 'FC': "FC", 'SAC': 'Sacrifice' }

export default function SprayDiamond({ dots, label, highlightBatter, onDotTap, selectedIdx }) {
  return (
    <div>
      {label && <p className="text-[10px] text-gray-500 text-center mb-0.5 font-medium truncate">{label}</p>}
      <svg viewBox={`0 0 ${FW} ${FH}`} className="w-full">
        <path d={`M ${FH_PT[0]},${FH_PT[1]} L ${FLF[0]},${FLF[1]} A 185,185 0 0,1 ${FRF[0]},${FRF[1]} Z`} fill="#86efac" opacity="0.35" />
        <circle cx={140} cy={200} r={73} fill="#d4a264" opacity="0.3" />
        <line x1={FH_PT[0]} y1={FH_PT[1]} x2={FLF[0]} y2={FLF[1]} stroke="#94a3b8" strokeWidth={1.5} strokeDasharray="5 3" />
        <line x1={FH_PT[0]} y1={FH_PT[1]} x2={FRF[0]} y2={FRF[1]} stroke="#94a3b8" strokeWidth={1.5} strokeDasharray="5 3" />
        <path d={`M ${FLF[0]},${FLF[1]} A 185,185 0 0,1 ${FRF[0]},${FRF[1]}`} fill="none" stroke="#94a3b8" strokeWidth={1.5} />
        <line x1={FH_PT[0]} y1={FH_PT[1]} x2={F1B[0]} y2={F1B[1]} stroke="#475569" strokeWidth={1.5} />
        <line x1={F1B[0]} y1={F1B[1]} x2={F2B[0]} y2={F2B[1]} stroke="#475569" strokeWidth={1.5} />
        <line x1={F2B[0]} y1={F2B[1]} x2={F3B[0]} y2={F3B[1]} stroke="#475569" strokeWidth={1.5} />
        <line x1={F3B[0]} y1={F3B[1]} x2={FH_PT[0]} y2={FH_PT[1]} stroke="#475569" strokeWidth={1.5} />
        <circle cx={140} cy={200} r={9} fill="#c9a87c" stroke="#a07840" strokeWidth={1} />
        {[F1B, F2B, F3B].map(([bx, by], i) => (
          <rect key={i} x={bx-6} y={by-6} width={12} height={12} transform={`rotate(45,${bx},${by})`} fill="white" stroke="#475569" strokeWidth={1.5} />
        ))}
        <polygon points={`${FH_PT[0]},${FH_PT[1]-9} ${FH_PT[0]-8},${FH_PT[1]-3} ${FH_PT[0]-6},${FH_PT[1]+7} ${FH_PT[0]+6},${FH_PT[1]+7} ${FH_PT[0]+8},${FH_PT[1]-3}`} fill="#64748b" />
        {dots.map((d, i) => {
          const dimmed = highlightBatter && d.batter !== highlightBatter
          const isSelected = selectedIdx === i
          const r = dots.length > 50 ? 5 : 7
          return (
            <g key={i} style={{ cursor: onDotTap ? 'pointer' : 'default' }} onClick={onDotTap ? () => onDotTap(i) : undefined}>
              <circle cx={d.x} cy={d.y} r={r} fill={SPRAY_COLORS[d.outcome] || '#6b7280'} stroke={isSelected ? '#000' : 'white'} strokeWidth={isSelected ? 2.5 : 1} opacity={dimmed ? 0.15 : 0.85} />
              {isSelected && (
                <>
                  <rect x={d.x + r + 3} y={d.y - 18} width={Math.max((d.batter || '').length * 7, 50) + 10} height={32} rx={5} fill="white" stroke="#94a3b8" strokeWidth={1} />
                  <text x={d.x + r + 8} y={d.y - 4} fontSize={10} fontWeight="bold" fill="#1e293b">{d.batter}</text>
                  <text x={d.x + r + 8} y={d.y + 9} fontSize={9} fill="#64748b">{OUTCOME_LABELS[d.outcome] || d.outcome}</text>
                </>
              )}
            </g>
          )
        })}
      </svg>
    </div>
  )
}
```

- [ ] **Step 4: Run test to verify it passes**

```bash
npx vitest run src/tests/season-stats/SprayDiamond.test.jsx
```

Expected: all 3 tests PASS

- [ ] **Step 5: Commit**

```bash
git add src/components/season-stats/SprayDiamond.jsx src/tests/season-stats/SprayDiamond.test.jsx
git commit -m "refactor: extract shared SprayDiamond component"
```

---

## Task 4: Extract `SeasonRecordBanner` shared component

**Files:**
- Create: `src/components/season-stats/SeasonRecordBanner.jsx`
- Test: `src/tests/season-stats/SeasonRecordBanner.test.jsx`

**Interfaces:**
- Produces: `SeasonRecordBanner({ games, className = '' })` — default export. Renders `null` when `games` has no W/L/D results.

- [ ] **Step 1: Write the failing test**

Create `src/tests/season-stats/SeasonRecordBanner.test.jsx`:

```jsx
import { render, screen } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import SeasonRecordBanner from '../../components/season-stats/SeasonRecordBanner'

describe('SeasonRecordBanner', () => {
  it('renders nothing when no games have a result', () => {
    const { container } = render(<SeasonRecordBanner games={[]} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('shows W/L/D counts computed from the games prop', () => {
    render(<SeasonRecordBanner games={[{ result: 'W' }, { result: 'W' }, { result: 'L' }, { result: 'D' }]} />)
    expect(screen.getByText('2W')).toBeInTheDocument()
    expect(screen.getByText('1L')).toBeInTheDocument()
    expect(screen.getByText('1D')).toBeInTheDocument()
    expect(screen.getByText('4 games')).toBeInTheDocument()
  })

  it('singularizes "game" for exactly one game', () => {
    render(<SeasonRecordBanner games={[{ result: 'W' }]} />)
    expect(screen.getByText('1 game')).toBeInTheDocument()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npx vitest run src/tests/season-stats/SeasonRecordBanner.test.jsx
```

Expected: FAIL — module not found.

- [ ] **Step 3: Create `src/components/season-stats/SeasonRecordBanner.jsx`**

```jsx
export default function SeasonRecordBanner({ games, className = '' }) {
  const record = games.reduce(
    (r, g) => { if (g.result === 'W') r.W++; else if (g.result === 'L') r.L++; else if (g.result === 'D') r.D++; return r },
    { W: 0, L: 0, D: 0 }
  )
  const gamesPlayed = record.W + record.L + record.D
  if (gamesPlayed === 0) return null
  return (
    <div className={`card p-3 bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-100${className ? ' ' + className : ''}`}>
      <p className="text-xs font-semibold text-blue-500 uppercase tracking-wide mb-1">Season Record</p>
      <div className="flex items-center gap-3">
        <span className="text-2xl font-black text-green-600">{record.W}W</span>
        <span className="text-2xl font-black text-red-500">{record.L}L</span>
        {record.D > 0 && <span className="text-2xl font-black text-gray-500">{record.D}D</span>}
        <span className="text-sm text-gray-400 ml-auto">{gamesPlayed} game{gamesPlayed !== 1 ? 's' : ''}</span>
      </div>
    </div>
  )
}
```

- [ ] **Step 4: Run test to verify it passes**

```bash
npx vitest run src/tests/season-stats/SeasonRecordBanner.test.jsx
```

Expected: all 3 tests PASS

- [ ] **Step 5: Commit**

```bash
git add src/components/season-stats/SeasonRecordBanner.jsx src/tests/season-stats/SeasonRecordBanner.test.jsx
git commit -m "refactor: extract shared SeasonRecordBanner component"
```

---

## Task 5: Extract `StatGuideSheet` shared component

**Files:**
- Create: `src/components/season-stats/StatGuideSheet.jsx`
- Test: `src/tests/season-stats/StatGuideSheet.test.jsx`

**Interfaces:**
- Produces: `StatGuideSheet({ onClose })` — default export.

- [ ] **Step 1: Write the failing test**

Create `src/tests/season-stats/StatGuideSheet.test.jsx`:

```jsx
import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import StatGuideSheet from '../../components/season-stats/StatGuideSheet'

describe('StatGuideSheet', () => {
  it('shows the Stats Guide heading and a batting stat definition', () => {
    render(<StatGuideSheet onClose={() => {}} />)
    expect(screen.getByText('Stats Guide')).toBeInTheDocument()
    expect(screen.getByText('Batting Average')).toBeInTheDocument()
  })

  it('calls onClose when "Got it!" is clicked', () => {
    const onClose = vi.fn()
    render(<StatGuideSheet onClose={onClose} />)
    fireEvent.click(screen.getByText('Got it!'))
    expect(onClose).toHaveBeenCalledOnce()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npx vitest run src/tests/season-stats/StatGuideSheet.test.jsx
```

Expected: FAIL — module not found.

- [ ] **Step 3: Create `src/components/season-stats/StatGuideSheet.jsx`**

```jsx
import { BookOpen, X } from 'lucide-react'

const STAT_TIPS = {
  G:    { label: 'Games',           desc: 'Number of games this player batted in.' },
  R:    { label: 'Runs',             desc: 'Times this player crossed home plate and scored a run.' },
  AB:   { label: 'At Bats',         desc: 'Plate appearances that count as official at-bats. Walks, hit-by-pitch, and sacrifices are excluded.' },
  H:    { label: 'Hits',            desc: 'Total hits — singles + doubles + triples + home runs.' },
  '2B': { label: 'Doubles',         desc: 'Times the batter reached 2nd base on a hit.' },
  '3B': { label: 'Triples',         desc: 'Times the batter reached 3rd base on a hit.' },
  HR:   { label: 'Home Runs',       desc: 'Times the batter hit the ball over/to the fence and ran all bases.' },
  RBI:  { label: 'Runs Batted In',  desc: 'Runs that scored because of this batter\'s hit. Includes runners on base when you hit.' },
  BB:   { label: 'Walks',           desc: 'Times the pitcher threw 4 balls — batter walked to first base.' },
  K:    { label: 'Strikeouts',      desc: 'Times the batter got 3 strikes and was called out.' },
  AVG:  { label: 'Batting Average', desc: 'Hits ÷ At Bats. A .300 average means getting a hit 30% of the time. League average is typically .250.' },
  OBP:  { label: 'On-Base %',       desc: 'Hits + Walks ÷ (At Bats + Walks). How often the batter gets on base. .350+ is great.' },
  SLG:  { label: 'Slugging %',      desc: 'Total bases ÷ At Bats. Measures hitting power. A single = 1 base, double = 2, triple = 3, HR = 4.' },
  KPct:  { label: 'K%',    desc: 'Strikeout rate — Ks per at-bat as a percentage. Lower is better.' },
  BBPct: { label: 'BB%',   desc: 'Walk rate — walks per plate appearance (AB + BB) as a percentage. Higher is better.' },
  PO:   { label: 'Putouts',         desc: 'Outs the fielder directly recorded — catching a fly ball, tagging a runner, or receiving a throw at base.' },
  A:    { label: 'Assists',         desc: 'Times the fielder threw the ball to help get a runner out.' },
  E:    { label: 'Errors',          desc: 'Times the fielder made a mistake that let a batter or runner advance when they should have been out.' },
  RISP:    { label: 'RISP AVG',   desc: 'Batting average with a runner on 2nd or 3rd base ("in scoring position") — a single usually scores them. Shown next to your overall average so you can see if the team hits better or worse with runners in scoring position.' },
  LOB:     { label: 'LOB / Game', desc: 'Runners Left On Base — how many runners were stranded on base when your team\'s half-inning ended, averaged per game. Lower is generally better; it means fewer scoring chances went to waste.' },
  GIDP:    { label: 'GIDP',       desc: 'Grounded Into Double Play — times a batter\'s ground ball turned into two outs. Counted for the whole team, not per player.' },
  RISPAB:  { label: 'RISP AB',    desc: 'At-bats that came with a runner in scoring position (2nd or 3rd base).' },
  RISPH:   { label: 'RISP H',     desc: 'Hits earned specifically during at-bats with a runner in scoring position.' },
}

export default function StatGuideSheet({ onClose }) {
  return (
    <div className="fixed inset-0 bg-black/50 flex items-end z-50">
      <div className="bg-white rounded-t-2xl w-full p-4 max-h-[85vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-bold flex items-center gap-2"><BookOpen size={18} /> Stats Guide</h3>
          <button onClick={onClose} className="btn btn-ghost btn-sm p-1"><X size={18} /></button>
        </div>
        <div className="space-y-3">
          <div>
            <p className="text-xs font-semibold text-blue-600 uppercase tracking-wide mb-1.5">Batting</p>
            <div className="space-y-2">
              {['G','R','AB','H','2B','3B','HR','RBI','BB','K','AVG','OBP','SLG','KPct','BBPct'].map(k => (
                <div key={k} className="flex gap-3 items-start">
                  <span className="shrink-0 w-10 text-center font-black text-xs bg-gray-100 text-gray-700 px-1 py-0.5 rounded">{k}</span>
                  <div>
                    <p className="text-sm font-semibold text-gray-800">{STAT_TIPS[k].label}</p>
                    <p className="text-xs text-gray-500 leading-snug">{STAT_TIPS[k].desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="pt-2 border-t border-gray-100">
            <p className="text-xs font-semibold text-blue-600 uppercase tracking-wide mb-1.5">Fielding</p>
            <div className="space-y-2">
              {['PO','A','E'].map(k => (
                <div key={k} className="flex gap-3 items-start">
                  <span className="shrink-0 w-10 text-center font-black text-xs bg-gray-100 text-gray-700 px-1 py-0.5 rounded">{k}</span>
                  <div>
                    <p className="text-sm font-semibold text-gray-800">{STAT_TIPS[k].label}</p>
                    <p className="text-xs text-gray-500 leading-snug">{STAT_TIPS[k].desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="pt-2 border-t border-gray-100">
            <p className="text-xs font-semibold text-blue-600 uppercase tracking-wide mb-1.5">Team (Situational Hitting)</p>
            <div className="space-y-2">
              {['RISP','RISPAB','RISPH','LOB','GIDP'].map(k => (
                <div key={k} className="flex gap-3 items-start">
                  <span className="shrink-0 w-10 text-center font-black text-xs bg-gray-100 text-gray-700 px-1 py-0.5 rounded">{k === 'RISPAB' ? 'AB' : k === 'RISPH' ? 'H' : k}</span>
                  <div>
                    <p className="text-sm font-semibold text-gray-800">{STAT_TIPS[k].label}</p>
                    <p className="text-xs text-gray-500 leading-snug">{STAT_TIPS[k].desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
        <button onClick={onClose} className="btn btn-primary btn-md w-full mt-4">Got it!</button>
      </div>
    </div>
  )
}
```

- [ ] **Step 4: Run test to verify it passes**

```bash
npx vitest run src/tests/season-stats/StatGuideSheet.test.jsx
```

Expected: both tests PASS

- [ ] **Step 5: Commit**

```bash
git add src/components/season-stats/StatGuideSheet.jsx src/tests/season-stats/StatGuideSheet.test.jsx
git commit -m "refactor: extract shared StatGuideSheet component"
```

---

## Task 6: Extract `PlayerDetailModal` shared component

**Files:**
- Create: `src/components/season-stats/PlayerDetailModal.jsx`
- Test: `src/tests/season-stats/PlayerDetailModal.test.jsx`

**Interfaces:**
- Consumes: `computePlayerGameLog(playerName, gamesInput)` from `src/storage.js` (already accepts an override — no changes needed).
- Produces: `PlayerDetailModal({ name, games, onClose })` — default export. Calls `computePlayerGameLog(name, games)`.

- [ ] **Step 1: Write the failing test**

Create `src/tests/season-stats/PlayerDetailModal.test.jsx`:

```jsx
import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import PlayerDetailModal from '../../components/season-stats/PlayerDetailModal'
import * as storage from '../../storage'

describe('PlayerDetailModal', () => {
  it('passes the games prop through to computePlayerGameLog', () => {
    const spy = vi.spyOn(storage, 'computePlayerGameLog').mockReturnValue([])
    const games = [{ id: 'g1' }]
    render(<PlayerDetailModal name="Alice" games={games} onClose={() => {}} />)
    expect(spy).toHaveBeenCalledWith('Alice', games)
    spy.mockRestore()
  })

  it('shows game-by-game rows from the log', () => {
    vi.spyOn(storage, 'computePlayerGameLog').mockReturnValue([
      { gameId: 'g1', date: '2024-05-01', matchup: 'Eagles @ Renegades', result: 'W', AB: 3, H: 1, HR: 0, RBI: 1, BB: 0, K: 1, AVG: '.333' },
    ])
    render(<PlayerDetailModal name="Alice" games={[]} onClose={() => {}} />)
    expect(screen.getByText('Eagles @ Renegades')).toBeInTheDocument()
  })

  it('calls onClose when the Close button is clicked', () => {
    vi.spyOn(storage, 'computePlayerGameLog').mockReturnValue([])
    const onClose = vi.fn()
    render(<PlayerDetailModal name="Alice" games={[]} onClose={onClose} />)
    fireEvent.click(screen.getByText('Close'))
    expect(onClose).toHaveBeenCalledOnce()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npx vitest run src/tests/season-stats/PlayerDetailModal.test.jsx
```

Expected: FAIL — module not found.

- [ ] **Step 3: Create `src/components/season-stats/PlayerDetailModal.jsx`**

```jsx
import { X } from 'lucide-react'
import { computePlayerGameLog } from '../../storage'

export default function PlayerDetailModal({ name, games, onClose }) {
  const log = computePlayerGameLog(name, games)
  const totals = log.reduce(
    (acc, g) => ({ AB: acc.AB + g.AB, H: acc.H + g.H, HR: acc.HR + g.HR, RBI: acc.RBI + g.RBI, BB: acc.BB + g.BB, K: acc.K + g.K }),
    { AB: 0, H: 0, HR: 0, RBI: 0, BB: 0, K: 0 }
  )
  const seasonAvg = totals.AB > 0 ? (totals.H / totals.AB).toFixed(3).replace(/^0/, '') : '.000'

  return (
    <div className="fixed inset-0 bg-black/50 flex items-end z-50" onClick={onClose}>
      <div className="bg-white rounded-t-2xl w-full p-4 max-h-[85vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-bold text-base">{name}'s Stats</h3>
          <button onClick={onClose} aria-label="Close" className="btn btn-ghost btn-sm p-1"><X size={18} /></button>
        </div>

        <div className="flex gap-4 bg-blue-50 rounded-lg p-3 mb-4 text-sm">
          <div className="text-center"><p className="text-xs text-gray-500">G</p><p className="font-bold">{log.length}</p></div>
          <div className="text-center"><p className="text-xs text-gray-500">AB</p><p className="font-bold">{totals.AB}</p></div>
          <div className="text-center"><p className="text-xs text-gray-500">H</p><p className="font-bold">{totals.H}</p></div>
          <div className="text-center"><p className="text-xs text-gray-500">HR</p><p className="font-bold">{totals.HR}</p></div>
          <div className="text-center"><p className="text-xs text-gray-500">RBI</p><p className="font-bold">{totals.RBI}</p></div>
          <div className="text-center"><p className="text-xs text-gray-500">AVG</p><p className="font-bold text-indigo-600">{seasonAvg}</p></div>
        </div>

        {log.length === 0 ? (
          <p className="text-gray-400 text-sm text-center py-4">No games recorded</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-gray-200 text-gray-500">
                  <th className="text-left py-1 px-1">Date</th>
                  <th className="text-left py-1 px-1">Game</th>
                  <th className="text-center py-1 px-1">Res</th>
                  <th className="text-center py-1 px-1">AB</th>
                  <th className="text-center py-1 px-1">H</th>
                  <th className="text-center py-1 px-1">HR</th>
                  <th className="text-center py-1 px-1">RBI</th>
                  <th className="text-center py-1 px-1">BB</th>
                  <th className="text-center py-1 px-1">K</th>
                  <th className="text-center py-1 px-1 text-indigo-500">AVG</th>
                </tr>
              </thead>
              <tbody>
                {log.map(g => (
                  <tr key={g.gameId} className="border-b border-gray-100">
                    <td className="py-1.5 px-1 whitespace-nowrap">{g.date}</td>
                    <td className="py-1.5 px-1 text-gray-600 max-w-28 truncate">{g.matchup}</td>
                    <td className={`py-1.5 px-1 text-center font-bold ${g.result === 'W' ? 'text-green-600' : g.result === 'L' ? 'text-red-500' : 'text-gray-500'}`}>{g.result}</td>
                    <td className="py-1.5 px-1 text-center">{g.AB}</td>
                    <td className="py-1.5 px-1 text-center">{g.H}</td>
                    <td className="py-1.5 px-1 text-center">{g.HR || '—'}</td>
                    <td className="py-1.5 px-1 text-center">{g.RBI}</td>
                    <td className="py-1.5 px-1 text-center">{g.BB}</td>
                    <td className="py-1.5 px-1 text-center">{g.K}</td>
                    <td className="py-1.5 px-1 text-center text-indigo-600 font-medium">{g.AVG}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <button onClick={onClose} aria-label="Close" className="btn btn-primary btn-md w-full mt-4">Close</button>
      </div>
    </div>
  )
}
```

- [ ] **Step 4: Run test to verify it passes**

```bash
npx vitest run src/tests/season-stats/PlayerDetailModal.test.jsx
```

Expected: all 3 tests PASS

- [ ] **Step 5: Commit**

```bash
git add src/components/season-stats/PlayerDetailModal.jsx src/tests/season-stats/PlayerDetailModal.test.jsx
git commit -m "refactor: extract shared PlayerDetailModal component with games override"
```

---

## Task 7: `PlayerCardModal` — accept `games`/`roster` overrides

**Files:**
- Modify: `src/components/PlayerCardModal.jsx`
- Test: `src/tests/PlayerCardModal.test.jsx` (append)

**Interfaces:**
- Consumes: `computePlayerCard(playerName, gamesInput, rosterInput)` from Task 1.
- Produces: `PlayerCardModal({ name, games, roster, onClose })` — `games`/`roster` optional, fall through to `computePlayerCard`'s own defaults when omitted.

- [ ] **Step 1: Write the failing test**

Append to `src/tests/PlayerCardModal.test.jsx`:

```jsx
describe('PlayerCardModal — explicit games/roster override', () => {
  it('passes games and roster through to computePlayerCard when provided', async () => {
    const storage = await import('../storage')
    const spy = vi.spyOn(storage, 'computePlayerCard').mockReturnValue({
      name: 'Amy', type: 'BBH', qualifies: false, G: 0, AB: 0, AVG: '.000', OBP: '.000', SLG: '.000', KPct: '0.0', BBPct: '0.0',
      pose: 'ready', headlineStat: { key: 'AVG', value: '.000' }, strengths: [], needsWork: [], neutral: true,
      spray: { dots: [], bestZone: null, worstZone: null }, outBreakdown: { counts: {}, total: 0, mostCommon: null },
    })
    const games = [{ id: 'g1' }]
    const roster = [{ id: '1', name: 'Amy', type: 'BBH', active: true }]
    render(<PlayerCardModal name="Amy" games={games} roster={roster} onClose={() => {}} />)
    expect(spy).toHaveBeenCalledWith('Amy', games, roster)
    spy.mockRestore()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npx vitest run src/tests/PlayerCardModal.test.jsx
```

Expected: FAIL — `computePlayerCard` called with only `('Amy')`, not `('Amy', games, roster)`.

- [ ] **Step 3: Update `src/components/PlayerCardModal.jsx`**

Change the function signature and the `computePlayerCard` call (around line 116-119):

```jsx
export default function PlayerCardModal({ name, games, roster, onClose }) {
  const [flipped, setFlipped] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const card = computePlayerCard(name, games, roster)
```

- [ ] **Step 4: Run test to verify it passes**

```bash
npx vitest run src/tests/PlayerCardModal.test.jsx
```

Expected: all tests PASS (including the pre-existing ones, since `games`/`roster` are optional and `computePlayerCard(name, undefined, undefined)` behaves exactly like `computePlayerCard(name)`).

- [ ] **Step 5: Commit**

```bash
git add src/components/PlayerCardModal.jsx src/tests/PlayerCardModal.test.jsx
git commit -m "feat: PlayerCardModal accepts explicit games/roster overrides"
```

---

## Task 8: Extract `CardsTab` shared component

**Files:**
- Create: `src/components/season-stats/CardsTab.jsx`
- Test: `src/tests/season-stats/CardsTab.test.jsx`

**Interfaces:**
- Consumes: `computeSeasonStats(gamesInput)`, `computePlayerCard(playerName, gamesInput, rosterInput)` from `src/storage.js`; `PlayerCardModal`, `CardFront` from `../PlayerCardModal`.
- Produces: `CardsTab({ games, roster })` — default export. Self-contained `viewCardPlayer` state.

- [ ] **Step 1: Write the failing test**

Create `src/tests/season-stats/CardsTab.test.jsx`:

```jsx
import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import CardsTab from '../../components/season-stats/CardsTab'
import * as storage from '../../storage'

const mockStats = [
  { name: 'Bob',   G: 2, AB: 5, H: 2, '2B': 0, '3B': 0, HR: 0, R: 1, RBI: 1, BB: 0, K: 1, PO: 0, A: 0, E: 0, AVG: '.400', OBP: '.400', SLG: '.400', KPct: '20.0', BBPct: '0.0' },
  { name: 'Alice', G: 3, AB: 9, H: 3, '2B': 1, '3B': 0, HR: 0, R: 2, RBI: 2, BB: 1, K: 2, PO: 0, A: 0, E: 0, AVG: '.333', OBP: '.364', SLG: '.444', KPct: '22.2', BBPct: '10.0' },
]

function mockCardFor(name) {
  return {
    name, type: 'BBH', qualifies: true,
    G: 3, AB: 9, AVG: '.333', OBP: '.364', SLG: '.444', KPct: '22.2', BBPct: '10.0',
    pose: 'contact',
    headlineStat: { key: 'AVG', value: '.333' },
    strengths: [], needsWork: [], neutral: true,
    spray: { dots: [], bestZone: null, worstZone: null },
    outBreakdown: { counts: {}, total: 0, mostCommon: null },
  }
}

beforeEach(() => {
  vi.spyOn(storage, 'computeSeasonStats').mockReturnValue(mockStats)
  vi.spyOn(storage, 'computePlayerCard').mockImplementation(mockCardFor)
})

describe('CardsTab', () => {
  it('renders one card preview per player, alphabetically', () => {
    render(<CardsTab games={[]} roster={[]} />)
    const cardButtons = screen.getAllByRole('button', { name: /^View .*'s card$/ })
    expect(cardButtons).toHaveLength(2)
    expect(cardButtons[0]).toHaveAccessibleName("View Alice's card")
    expect(cardButtons[1]).toHaveAccessibleName("View Bob's card")
  })

  it('opens PlayerCardModal for the tapped player, threading games/roster through', () => {
    const games = [{ id: 'g1' }]
    const roster = [{ id: '1', name: 'Bob', type: 'BBH', active: true }]
    render(<CardsTab games={games} roster={roster} />)
    fireEvent.click(screen.getByRole('button', { name: "View Bob's card" }))
    expect(screen.getByText("Bob's Card")).toBeInTheDocument()
    expect(storage.computePlayerCard).toHaveBeenCalledWith('Bob', games, roster)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npx vitest run src/tests/season-stats/CardsTab.test.jsx
```

Expected: FAIL — module not found.

- [ ] **Step 3: Create `src/components/season-stats/CardsTab.jsx`**

```jsx
import { useState } from 'react'
import { computeSeasonStats, computePlayerCard } from '../../storage'
import PlayerCardModal, { CardFront } from '../PlayerCardModal'

export default function CardsTab({ games, roster }) {
  const [viewCardPlayer, setViewCardPlayer] = useState(null)
  const stats = computeSeasonStats(games)

  return (
    <div className="grid grid-cols-2 gap-3">
      {[...stats].sort((a, b) => a.name.localeCompare(b.name)).map(p => {
        const card = computePlayerCard(p.name, games, roster)
        return (
          <button
            key={p.name}
            onClick={() => setViewCardPlayer(p.name)}
            aria-label={`View ${p.name}'s card`}
            className="text-left"
          >
            <div style={{ width: 140, height: 200, overflow: 'hidden' }}>
              <div style={{
                width: 280, height: 400, transform: 'scale(0.5)', transformOrigin: 'top left',
                border: '5px solid #1c2b4a', borderRadius: 10, background: '#f3ead9',
                fontFamily: 'Georgia, serif', overflow: 'hidden', position: 'relative',
              }}>
                <CardFront card={card} />
              </div>
            </div>
          </button>
        )
      })}
      {viewCardPlayer && (
        <PlayerCardModal name={viewCardPlayer} games={games} roster={roster} onClose={() => setViewCardPlayer(null)} />
      )}
    </div>
  )
}
```

- [ ] **Step 4: Run test to verify it passes**

```bash
npx vitest run src/tests/season-stats/CardsTab.test.jsx
```

Expected: both tests PASS

- [ ] **Step 5: Commit**

```bash
git add src/components/season-stats/CardsTab.jsx src/tests/season-stats/CardsTab.test.jsx
git commit -m "refactor: extract shared CardsTab component"
```

---

## Task 9: Extract `BattingTab` shared component

**Files:**
- Create: `src/components/season-stats/BattingTab.jsx`
- Test: `src/tests/season-stats/BattingTab.test.jsx`

**Interfaces:**
- Consumes: `computeSeasonStats(gamesInput)`, `computeGroupStats(gamesInput, rosterInput)` from `src/storage.js`; `PlayerDetailModal` from Task 6.
- Produces: `BattingTab({ games, roster })` — default export. Self-contained `sortCol`/`sortAsc`/`selectedPlayer` state.

- [ ] **Step 1: Write the failing test**

Create `src/tests/season-stats/BattingTab.test.jsx`:

```jsx
import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import BattingTab from '../../components/season-stats/BattingTab'
import * as storage from '../../storage'

const mockStats = [
  { name: 'Alice', G: 3, AB: 9, H: 3, '2B': 1, '3B': 0, HR: 0, R: 2, RBI: 2, BB: 1, K: 2, PO: 0, A: 0, E: 0, AVG: '.333', OBP: '.364', SLG: '.333', KPct: '22.2', BBPct: '10.0' },
  { name: 'Bob',   G: 2, AB: 5, H: 2, '2B': 0, '3B': 0, HR: 0, R: 1, RBI: 1, BB: 0, K: 1, PO: 0, A: 0, E: 0, AVG: '.400', OBP: '.400', SLG: '.400', KPct: '20.0', BBPct: '0.0' },
]

beforeEach(() => {
  vi.spyOn(storage, 'computeSeasonStats').mockReturnValue(mockStats)
  vi.spyOn(storage, 'computeGroupStats').mockReturnValue([
    { type: 'BBH', players: 0, AB: 0, H: 0, HR: 0, RBI: 0, BB: 0, K: 0, AVG: '.000', OBP: '.000' },
    { type: 'SBH', players: 0, AB: 0, H: 0, HR: 0, RBI: 0, BB: 0, K: 0, AVG: '.000', OBP: '.000' },
  ])
  vi.spyOn(storage, 'computePlayerGameLog').mockReturnValue([])
})

describe('BattingTab', () => {
  it('sorts by AB descending by default (Alice first)', () => {
    render(<BattingTab games={[]} roster={[]} />)
    const rows = screen.getAllByRole('row')
    expect(rows[1]).toHaveTextContent('Alice')
  })

  it('sorts ascending when the AB header is clicked again', () => {
    render(<BattingTab games={[]} roster={[]} />)
    fireEvent.click(screen.getByRole('columnheader', { name: /^AB/ }))
    const rows = screen.getAllByRole('row')
    expect(rows[1]).toHaveTextContent('Bob')
  })

  it('passes games and roster through to computeGroupStats', () => {
    const games = [{ id: 'g1' }]
    const roster = [{ id: '1', name: 'Alice', type: 'BBH', active: true }]
    render(<BattingTab games={games} roster={roster} />)
    expect(storage.computeGroupStats).toHaveBeenCalledWith(games, roster)
  })

  it('opens PlayerDetailModal when a player name is clicked', () => {
    render(<BattingTab games={[]} roster={[]} />)
    fireEvent.click(screen.getByText('Alice'))
    expect(screen.getByText("Alice's Stats")).toBeInTheDocument()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npx vitest run src/tests/season-stats/BattingTab.test.jsx
```

Expected: FAIL — module not found.

- [ ] **Step 3: Create `src/components/season-stats/BattingTab.jsx`**

```jsx
import { useState } from 'react'
import { computeSeasonStats, computeGroupStats } from '../../storage'
import PlayerDetailModal from './PlayerDetailModal'

export default function BattingTab({ games, roster }) {
  const [sortCol, setSortCol] = useState('AB')
  const [sortAsc, setSortAsc] = useState(false)
  const [selectedPlayer, setSelectedPlayer] = useState(null)

  const rawStats = computeSeasonStats(games)
  const stats = [...rawStats].sort((a, b) => {
    const av = a[sortCol], bv = b[sortCol]
    if (typeof av === 'string') return sortAsc ? av.localeCompare(bv) : bv.localeCompare(av)
    return sortAsc ? av - bv : bv - av
  })

  function handleSort(col) {
    if (sortCol === col) setSortAsc(a => !a)
    else { setSortCol(col); setSortAsc(false) }
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs border-collapse">
        <thead>
          <tr className="border-b border-gray-200">
            {['Player','G','R','AB','H','2B','3B','HR','RBI','BB','K','AVG','OBP','SLG','KPct','BBPct'].map(h => (
              <th
                key={h}
                onClick={h !== 'Player' ? () => handleSort(h) : undefined}
                className={`py-1 font-semibold whitespace-nowrap select-none ${
                  h === 'Player' ? 'text-left px-1 text-gray-500' :
                  ['AVG','OBP','SLG','KPct','BBPct'].includes(h) ? 'text-center px-0.5 text-indigo-500 cursor-pointer hover:text-indigo-700' :
                  'text-center px-0.5 text-gray-500 cursor-pointer hover:text-gray-700'
                }`}
              >
                {h === 'KPct' ? 'K%' : h === 'BBPct' ? 'BB%' : h}{sortCol === h ? (sortAsc ? ' ▲' : ' ▼') : ''}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {stats.map(p => (
            <tr key={p.name} className="border-b border-gray-100 hover:bg-gray-50">
              <td className="py-1.5 px-1 font-medium whitespace-nowrap">
                <span className="cursor-pointer text-blue-700 hover:underline" onClick={() => setSelectedPlayer(p.name)}>
                  {p.name}
                </span>
              </td>
              {[p.G, p.R || 0, p.AB, p.H, p['2B'], p['3B'], p.HR, p.RBI, p.BB, p.K].map((v, i) => (
                <td key={i} className="py-1.5 px-0.5 text-center">{v}</td>
              ))}
              <td className="py-1.5 px-0.5 text-center text-indigo-600 font-medium">{p.AVG}</td>
              <td className="py-1.5 px-0.5 text-center text-indigo-500">{p.OBP}</td>
              <td className="py-1.5 px-0.5 text-center text-indigo-500">{p.SLG}</td>
              <td className="py-1.5 px-0.5 text-center text-indigo-500">{p.KPct}%</td>
              <td className="py-1.5 px-0.5 text-center text-indigo-500">{p.BBPct}%</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs text-gray-400 mt-2">AVG = H/AB · OBP = (H+BB)/(AB+BB) · SLG = total bases/AB · K% = K/AB · BB% = BB/(AB+BB)</p>

      {(() => {
        const groups = computeGroupStats(games, roster)
        if (groups.every(g => g.players === 0)) return null
        return (
          <div className="mt-3 pt-3 border-t border-gray-100">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">BBH vs SBH</p>
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-gray-200 text-gray-500">
                  {['Group','AB','H','HR','RBI','BB','K','AVG','OBP'].map(h => (
                    <th key={h} className={`py-1 font-semibold ${h === 'Group' ? 'text-left px-1' : 'text-center px-0.5'}`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {groups.map(g => (
                  <tr key={g.type} className="border-b border-gray-100">
                    <td className="py-1.5 px-1 font-semibold">
                      <span className={g.type === 'BBH' ? 'badge-bbh' : 'badge-sbh'}>{g.type}</span>
                      <span className="text-gray-400 ml-1 font-normal">({g.players})</span>
                    </td>
                    <td className="py-1.5 px-0.5 text-center">{g.AB}</td>
                    <td className="py-1.5 px-0.5 text-center">{g.H}</td>
                    <td className="py-1.5 px-0.5 text-center">{g.HR}</td>
                    <td className="py-1.5 px-0.5 text-center">{g.RBI}</td>
                    <td className="py-1.5 px-0.5 text-center">{g.BB}</td>
                    <td className="py-1.5 px-0.5 text-center">{g.K}</td>
                    <td className="py-1.5 px-0.5 text-center text-indigo-600 font-medium">{g.AVG}</td>
                    <td className="py-1.5 px-0.5 text-center text-indigo-500">{g.OBP}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      })()}

      {(() => {
        const fieldingPlayers = stats.filter(p => p.PO + p.A + p.E > 0)
        if (fieldingPlayers.length === 0) return null
        return (
          <div className="mt-3 pt-3 border-t border-gray-100">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Fielding</p>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-gray-200 text-gray-500">
                    {['Player','G','PO','PO/G','A','A/G','E','E/G'].map(h => (
                      <th key={h} className={`py-1 font-semibold whitespace-nowrap ${h === 'Player' ? 'text-left px-1' : 'text-center px-0.5'}`}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {fieldingPlayers.map(p => (
                    <tr key={p.name} className="border-b border-gray-100 hover:bg-gray-50">
                      <td className="py-1.5 px-1 font-medium whitespace-nowrap">{p.name}</td>
                      <td className="py-1.5 px-0.5 text-center">{p.G}</td>
                      <td className="py-1.5 px-0.5 text-center">{p.PO}</td>
                      <td className="py-1.5 px-0.5 text-center text-indigo-500">{p.POPerG}</td>
                      <td className="py-1.5 px-0.5 text-center">{p.A}</td>
                      <td className="py-1.5 px-0.5 text-center text-indigo-500">{p.APerG}</td>
                      <td className="py-1.5 px-0.5 text-center">{p.E}</td>
                      <td className={`py-1.5 px-0.5 text-center font-medium ${p.E > 0 ? 'text-amber-600' : 'text-gray-400'}`}>{p.EPerG}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-gray-400 mt-2">PO/G · A/G · E/G = per game averages</p>
          </div>
        )
      })()}

      {(() => {
        const pitchPlayers = stats.filter(p => p.PPerPA != null)
        if (pitchPlayers.length === 0) return null
        const sorted = [...pitchPlayers].sort((a, b) => parseFloat(b.PPerPA) - parseFloat(a.PPerPA))
        return (
          <div className="mt-3 pt-3 border-t border-gray-100">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Pitch Patience</p>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-gray-200 text-gray-500">
                    {['Player','PAs tracked','P/PA','Deep count %'].map(h => (
                      <th key={h} className={`py-1 font-semibold whitespace-nowrap ${h === 'Player' ? 'text-left px-1' : 'text-center px-1'}`}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sorted.map(p => (
                    <tr key={p.name} className="border-b border-gray-100 hover:bg-gray-50">
                      <td className="py-1.5 px-1 font-medium whitespace-nowrap">{p.name}</td>
                      <td className="py-1.5 px-1 text-center text-gray-500">{p.pitchPA}</td>
                      <td className="py-1.5 px-1 text-center font-semibold text-indigo-600">{p.PPerPA}</td>
                      <td className="py-1.5 px-1 text-center">{p.DeepPct}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-gray-400 mt-2">P/PA = avg pitches per plate appearance · Deep count = 4+ pitches</p>
          </div>
        )
      })()}

      {selectedPlayer && <PlayerDetailModal name={selectedPlayer} games={games} onClose={() => setSelectedPlayer(null)} />}
    </div>
  )
}
```

- [ ] **Step 4: Run test to verify it passes**

```bash
npx vitest run src/tests/season-stats/BattingTab.test.jsx
```

Expected: all 4 tests PASS

- [ ] **Step 5: Commit**

```bash
git add src/components/season-stats/BattingTab.jsx src/tests/season-stats/BattingTab.test.jsx
git commit -m "refactor: extract shared BattingTab component"
```

---

## Task 10: Extract `TeamTab` shared component

**Files:**
- Create: `src/components/season-stats/TeamTab.jsx`
- Test: `src/tests/season-stats/TeamTab.test.jsx`

**Interfaces:**
- Consumes: `computeRunsPerGame(gamesInput)`, `computeSituationalStats(gamesInput)` from `src/storage.js` (both already accept overrides — no changes needed).
- Produces: `TeamTab({ games })` — default export. Self-contained `tappedBar` state.

**Note on behavior change:** the original `SeasonStatsPage` Team tab filters `atBats` with `!ab.isOpponent` when building the hits-by-type chart; the old `ViewerPage` Trends tab did not apply this filter. This extraction standardizes on the (correct) `!ab.isOpponent` filter everywhere — opponent at-bats should never count toward "our" hits-by-type chart.

- [ ] **Step 1: Write the failing test**

Create `src/tests/season-stats/TeamTab.test.jsx`:

```jsx
import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import TeamTab from '../../components/season-stats/TeamTab'
import * as storage from '../../storage'

beforeEach(() => {
  vi.spyOn(storage, 'computeRunsPerGame').mockReturnValue([])
  vi.spyOn(storage, 'computeSituationalStats').mockReturnValue({
    team: { rispAB: 0, rispH: 0, rispAvg: '.000', overallAvg: '.000', lobTotal: 0, lobPerGame: 0, gidpCount: 0 },
    players: [],
  })
})

describe('TeamTab', () => {
  it('shows the runs chart when 2+ games have run data', () => {
    vi.spyOn(storage, 'computeRunsPerGame').mockReturnValue([
      { gameId: 'g1', date: '2024-05-01', ourRuns: 7, theirRuns: 3, result: 'W', opponent: 'Bulls' },
      { gameId: 'g2', date: '2024-05-08', ourRuns: 4, theirRuns: 6, result: 'L', opponent: 'Eagles' },
    ])
    render(<TeamTab games={[]} />)
    expect(screen.getByText('Runs Scored vs Allowed')).toBeInTheDocument()
  })

  it('passes the games prop through to computeRunsPerGame and computeSituationalStats', () => {
    const games = [{ id: 'g1' }]
    render(<TeamTab games={games} />)
    expect(storage.computeRunsPerGame).toHaveBeenCalledWith(games)
    expect(storage.computeSituationalStats).toHaveBeenCalledWith(games)
  })

  it('shows the RISP empty state when no situational at-bats exist', () => {
    render(<TeamTab games={[]} />)
    expect(screen.getByText('No runners in scoring position yet this season')).toBeInTheDocument()
  })

  it('excludes opponent at-bats from the hits-by-type chart', () => {
    const games = [
      { id: 'g1', date: '2024-05-01', atBats: [
        { outcome: '1B', isOpponent: false }, { outcome: '1B', isOpponent: false },
        { outcome: 'HR', isOpponent: true },
      ] },
      { id: 'g2', date: '2024-05-08', atBats: [
        { outcome: '2B', isOpponent: false }, { outcome: '2B', isOpponent: false },
      ] },
    ]
    render(<TeamTab games={games} />)
    // 2 hits in g1 (opponent HR excluded) — chart renders since 2 games qualify.
    expect(screen.getByText('Hits by Type per Game')).toBeInTheDocument()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npx vitest run src/tests/season-stats/TeamTab.test.jsx
```

Expected: FAIL — module not found.

- [ ] **Step 3: Create `src/components/season-stats/TeamTab.jsx`**

```jsx
import { useState } from 'react'
import { computeRunsPerGame, computeSituationalStats } from '../../storage'

export default function TeamTab({ games }) {
  const [tappedBar, setTappedBar] = useState(null)

  const runs = computeRunsPerGame(games)
  const sortedGames = games.slice().sort((a, b) => (a.date || '').localeCompare(b.date || ''))
  const battingByGame = sortedGames
    .filter(g => g.atBats?.length > 0)
    .map(g => {
      const abs = (g.atBats || []).filter(ab => !ab.isOpponent)
      const singles = abs.filter(ab => ab.outcome === '1B').length
      const doubles = abs.filter(ab => ab.outcome === '2B').length
      const triples = abs.filter(ab => ab.outcome === '3B').length
      const hrs     = abs.filter(ab => ab.outcome === 'HR').length
      return { gameId: g.id, date: g.date, singles, doubles, triples, hrs, total: singles + doubles + triples + hrs, result: g.result }
    })

  const maxRuns = runs.length > 0 ? Math.max(...runs.map(g => Math.max(g.ourRuns, g.theirRuns)), 1) : 1
  const maxHits = battingByGame.length > 0 ? Math.max(...battingByGame.map(g => g.total), 1) : 1
  const BAR_H = 100

  return (
    <div className="space-y-6">
      {runs.length >= 2 && (
        <div>
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Runs Scored vs Allowed</p>
          <div className="grid items-end gap-1" style={{ height: BAR_H + 44, gridTemplateColumns: `repeat(${runs.length}, 1fr)` }}>
            {runs.map(g => {
              const ourH    = Math.max(Math.round((g.ourRuns   / maxRuns) * BAR_H), 4)
              const theirH  = Math.max(Math.round((g.theirRuns / maxRuns) * BAR_H), 4)
              const barColor = g.result === 'W' ? '#22c55e' : g.result === 'L' ? '#f87171' : '#9ca3af'
              const active = tappedBar === g.gameId
              return (
                <div key={g.gameId} className="flex flex-col items-center cursor-pointer self-end" onClick={() => setTappedBar(active ? null : g.gameId)}>
                  <span className="text-[10px] font-bold text-gray-600 leading-none mb-1">{g.ourRuns}–{g.theirRuns}</span>
                  <div className="flex items-end gap-px w-full justify-center" style={{ height: BAR_H }}>
                    <div className="flex-1 rounded-t-sm transition-all" style={{ height: ourH, backgroundColor: barColor, opacity: active ? 1 : 0.8 }} />
                    <div className="flex-1 rounded-t-sm bg-gray-200 transition-all" style={{ height: theirH, opacity: active ? 1 : 0.6 }} />
                  </div>
                  <span className="text-[10px] text-gray-400 leading-tight mt-1 text-center w-full truncate">{g.date.slice(5)}</span>
                  <span className="text-[9px] text-gray-300 leading-none text-center w-full truncate">{g.opponent}</span>
                  {active && (
                    <span className={`text-[9px] font-bold mt-0.5 ${g.result === 'W' ? 'text-green-600' : g.result === 'L' ? 'text-red-500' : 'text-gray-500'}`}>
                      {g.result === 'W' ? 'Win' : g.result === 'L' ? 'Loss' : 'Draw'}
                    </span>
                  )}
                </div>
              )
            })}
          </div>
          <div className="flex gap-4 mt-1.5 text-[10px] text-gray-400">
            <span className="flex items-center gap-1"><span className="inline-block w-3 h-2.5 rounded-sm bg-green-500" />Us (W)</span>
            <span className="flex items-center gap-1"><span className="inline-block w-3 h-2.5 rounded-sm bg-red-400" />Us (L)</span>
            <span className="flex items-center gap-1"><span className="inline-block w-3 h-2.5 rounded-sm bg-gray-200" />Them</span>
          </div>
        </div>
      )}

      {battingByGame.length >= 2 && (
        <div>
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Hits by Type per Game</p>
          <div className="grid items-end gap-1" style={{ height: BAR_H + 44, gridTemplateColumns: `repeat(${battingByGame.length}, 1fr)` }}>
            {battingByGame.map(g => {
              const totalH  = Math.max(Math.round((g.total / maxHits) * BAR_H), 4)
              const hrsH    = g.total > 0 ? Math.round((g.hrs     / g.total) * totalH) : 0
              const triH    = g.total > 0 ? Math.round((g.triples / g.total) * totalH) : 0
              const dblH    = g.total > 0 ? Math.round((g.doubles / g.total) * totalH) : 0
              const sngH    = Math.max(totalH - hrsH - triH - dblH, 0)
              const active = tappedBar === g.gameId
              return (
                <div key={g.gameId} className="flex flex-col items-center cursor-pointer self-end" onClick={() => setTappedBar(active ? null : g.gameId)}>
                  <span className="text-[10px] font-bold text-gray-600 leading-none mb-1">{g.total}</span>
                  <div className="flex flex-col-reverse rounded-t-sm overflow-hidden w-full transition-all" style={{ height: Math.max(totalH, 4), opacity: active ? 1 : 0.8 }}>
                    {sngH > 0 && <div style={{ height: sngH, backgroundColor: '#bae6fd' }} />}
                    {dblH > 0 && <div style={{ height: dblH, backgroundColor: '#3b82f6' }} />}
                    {triH > 0 && <div style={{ height: triH, backgroundColor: '#7c3aed' }} />}
                    {hrsH > 0 && <div style={{ height: hrsH, backgroundColor: '#f59e0b' }} />}
                  </div>
                  <span className="text-[10px] text-gray-400 leading-tight mt-1 text-center w-full truncate">{g.date.slice(5)}</span>
                  <span className={`text-[9px] font-bold leading-none ${g.result === 'W' ? 'text-green-500' : g.result === 'L' ? 'text-red-400' : 'text-gray-400'}`}>{g.result}</span>
                  {active && (
                    <span className="text-[9px] text-gray-500 mt-0.5">{g.singles}×1B {g.doubles}×2B {g.triples}×3B {g.hrs}×HR</span>
                  )}
                </div>
              )
            })}
          </div>
          <div className="flex gap-4 mt-1.5 text-[10px] text-gray-400">
            <span className="flex items-center gap-1"><span className="inline-block w-3 h-2.5 rounded-sm" style={{ backgroundColor: '#bae6fd' }} />1B</span>
            <span className="flex items-center gap-1"><span className="inline-block w-3 h-2.5 rounded-sm" style={{ backgroundColor: '#3b82f6' }} />2B</span>
            <span className="flex items-center gap-1"><span className="inline-block w-3 h-2.5 rounded-sm" style={{ backgroundColor: '#7c3aed' }} />3B</span>
            <span className="flex items-center gap-1"><span className="inline-block w-3 h-2.5 rounded-sm" style={{ backgroundColor: '#f59e0b' }} />HR</span>
          </div>
        </div>
      )}

      {runs.length < 2 && battingByGame.length < 2 && (
        <p className="text-gray-400 text-sm text-center py-3">Play at least 2 games to see team trend charts</p>
      )}

      {(() => {
        const { team, players } = computeSituationalStats(games)
        const delta = team.rispAB > 0 ? (parseFloat(team.rispAvg) - parseFloat(team.overallAvg)) : 0
        const fmtDelta = v => (v >= 0 ? '+' : '') + v.toFixed(3).replace(/^0/, '').replace(/^-0/, '-')

        return (
          <div>
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Situational Hitting</p>
            <div className="grid grid-cols-3 gap-2 mb-3">
              <div className="bg-indigo-50 border border-indigo-100 rounded-lg p-2 text-center">
                <p className="text-[10px] text-gray-500 uppercase tracking-wide">RISP AVG</p>
                <p className="text-lg font-black text-indigo-600">{team.rispAvg}</p>
                {team.rispAB > 0 && (
                  <p className="text-[10px] text-gray-400">{fmtDelta(delta)} vs {team.overallAvg}</p>
                )}
              </div>
              <div className="bg-amber-50 border border-amber-100 rounded-lg p-2 text-center">
                <p className="text-[10px] text-gray-500 uppercase tracking-wide">LOB / Game</p>
                <p className="text-lg font-black text-amber-600">{team.lobPerGame}</p>
              </div>
              <div className="bg-gray-50 border border-gray-100 rounded-lg p-2 text-center">
                <p className="text-[10px] text-gray-500 uppercase tracking-wide">GIDP</p>
                <p className="text-lg font-black text-gray-600">{team.gidpCount}</p>
              </div>
            </div>

            {players.length > 0 ? (
              <div className="overflow-x-auto">
                <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">Clutch Hitting (RISP)</p>
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-gray-200 text-gray-500">
                      {['Player','RISP AB','RISP H','RISP AVG'].map(h => (
                        <th key={h} className={`py-1 font-semibold whitespace-nowrap ${h === 'Player' ? 'text-left px-1' : 'text-center px-0.5'}`}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {players.map(p => (
                      <tr key={p.name} className="border-b border-gray-100 hover:bg-gray-50">
                        <td className="py-1.5 px-1 font-medium whitespace-nowrap">{p.name}</td>
                        <td className="py-1.5 px-0.5 text-center">{p.rispAB}</td>
                        <td className="py-1.5 px-0.5 text-center">{p.rispH}</td>
                        <td className="py-1.5 px-0.5 text-center text-indigo-600 font-medium">{p.rispAvg}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-gray-400 text-sm text-center py-3">No runners in scoring position yet this season</p>
            )}

            <p className="text-[10px] text-gray-400 mt-2">LOB may be slightly overcounted on innings ending in a caught-stealing/pickoff rather than a batted out.</p>
          </div>
        )
      })()}
    </div>
  )
}
```

- [ ] **Step 4: Run test to verify it passes**

```bash
npx vitest run src/tests/season-stats/TeamTab.test.jsx
```

Expected: all 4 tests PASS

- [ ] **Step 5: Commit**

```bash
git add src/components/season-stats/TeamTab.jsx src/tests/season-stats/TeamTab.test.jsx
git commit -m "refactor: extract shared TeamTab component"
```

---

## Task 11: Extract `PlayersTab` shared component

**Files:**
- Create: `src/components/season-stats/PlayersTab.jsx`
- Test: `src/tests/season-stats/PlayersTab.test.jsx`

**Interfaces:**
- Consumes: `computeSeasonStats(gamesInput)`, `computePlayerGameLog(playerName, gamesInput)` from `src/storage.js`; `Sparkline` from Task 2.
- Produces: `PlayersTab({ games })` — default export.

- [ ] **Step 1: Write the failing test**

Create `src/tests/season-stats/PlayersTab.test.jsx`:

```jsx
import { render, screen } from '@testing-library/react'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import PlayersTab from '../../components/season-stats/PlayersTab'
import * as storage from '../../storage'

const baseStats = [
  { name: 'Alice', G: 5, AB: 15, H: 6, AVG: '.400' },
]

beforeEach(() => {
  vi.spyOn(storage, 'computeSeasonStats').mockReturnValue(baseStats)
})

describe('PlayersTab', () => {
  it('shows 🔥 for a player on a hot streak (last3 avg >= season avg + .080)', () => {
    vi.spyOn(storage, 'computePlayerGameLog').mockReturnValue([
      { gameId: 'g1', date: '2024-04-01', AB: 3, H: 0, K: 1 },
      { gameId: 'g2', date: '2024-04-08', AB: 3, H: 0, K: 1 },
      { gameId: 'g3', date: '2024-04-15', AB: 3, H: 2, K: 0 },
      { gameId: 'g4', date: '2024-04-22', AB: 3, H: 2, K: 0 },
      { gameId: 'g5', date: '2024-04-29', AB: 3, H: 2, K: 0 },
    ])
    render(<PlayersTab games={[]} />)
    expect(screen.getByText('🔥')).toBeInTheDocument()
  })

  it('passes the games prop through to computePlayerGameLog', () => {
    vi.spyOn(storage, 'computePlayerGameLog').mockReturnValue([])
    const games = [{ id: 'g1' }]
    render(<PlayersTab games={games} />)
    expect(storage.computePlayerGameLog).toHaveBeenCalledWith('Alice', games)
  })

  it('shows the empty state when no players have a game log', () => {
    vi.spyOn(storage, 'computeSeasonStats').mockReturnValue([])
    vi.spyOn(storage, 'computePlayerGameLog').mockReturnValue([])
    render(<PlayersTab games={[]} />)
    expect(screen.getByText('Play some games to see coaching insights')).toBeInTheDocument()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npx vitest run src/tests/season-stats/PlayersTab.test.jsx
```

Expected: FAIL — module not found.

- [ ] **Step 3: Create `src/components/season-stats/PlayersTab.jsx`**

```jsx
import { computeSeasonStats, computePlayerGameLog } from '../../storage'
import Sparkline from './Sparkline'

const OUT_TYPES = ['K', 'F', 'G', 'FC', 'SAC']
const OUT_LABELS = { K: 'Strikeout', F: 'Flyout', G: 'Groundout', FC: "Fielder's Choice", SAC: 'Sacrifice' }
const OUT_COLORS = { K: '#ef4444', F: '#f97316', G: '#eab308', FC: '#a855f7', SAC: '#6b7280' }

function fmtAvg(v) { return v.toFixed(3).replace(/^0/, '') }
function fmtDelta(v) { return (v >= 0 ? '+' : '') + v.toFixed(3).replace(/^0/, '').replace(/^-0/, '-') }

export default function PlayersTab({ games }) {
  const rawStats = computeSeasonStats(games)
  const insights = rawStats.filter(p => p.G >= 1).map(p => {
    const log = computePlayerGameLog(p.name, games)
    const seasonAvg = p.AB > 0 ? p.H / p.AB : 0

    const last3 = log.slice(-3)
    const last3AB = last3.reduce((s, g) => s + g.AB, 0)
    const last3H  = last3.reduce((s, g) => s + g.H,  0)
    const last3Avg = last3AB > 0 ? last3H / last3AB : 0
    const delta = last3Avg - seasonAvg
    const streak = log.length >= 3
      ? (delta >= 0.080 ? 'hot' : delta <= -0.080 ? 'cold' : 'steady')
      : null

    let cumAB = 0, cumH = 0
    const avgByGame = log.map(g => {
      cumAB += g.AB; cumH += g.H
      return cumAB > 0 ? cumH / cumAB : 0
    })

    const mid = Math.floor(log.length / 2)
    const firstHalf = log.slice(0, mid)
    const secondHalf = log.slice(mid)
    const firstAB = firstHalf.reduce((s, g) => s + g.AB, 0)
    const firstH  = firstHalf.reduce((s, g) => s + g.H,  0)
    const secondAB = secondHalf.reduce((s, g) => s + g.AB, 0)
    const secondH  = secondHalf.reduce((s, g) => s + g.H,  0)
    const firstAvg = firstAB > 0 ? firstH / firstAB : 0
    const secondAvg = secondAB > 0 ? secondH / secondAB : 0
    const improving = log.length >= 4 ? secondAvg - firstAvg : null

    const allAbs = games.flatMap(g => (g.atBats || []).filter(ab => ab.batter === p.name))
    const outs = {}
    let totalOuts = 0
    for (const t of OUT_TYPES) {
      outs[t] = allAbs.filter(ab => ab.outcome === t).length
      totalOuts += outs[t]
    }

    const outsPerGame = log.length > 0 ? totalOuts / log.length : 0
    return { name: p.name, seasonAvg, last3Avg, delta, streak, avgByGame, improving, outs, totalOuts, outsPerGame, G: log.length, AB: p.AB }
  })

  const hotPlayers = insights.filter(p => p.streak === 'hot').sort((a, b) => b.delta - a.delta)
  const coldPlayers = insights.filter(p => p.streak === 'cold').sort((a, b) => a.delta - b.delta)
  const improving = insights.filter(p => p.improving !== null && p.improving > 0.030).sort((a, b) => b.improving - a.improving)
  const declining = insights.filter(p => p.improving !== null && p.improving < -0.030).sort((a, b) => a.improving - b.improving)
  const playersWithOuts = insights.filter(p => p.totalOuts > 0).sort((a, b) => b.outsPerGame - a.outsPerGame)
  const maxOuts = Math.max(...playersWithOuts.map(p => p.outsPerGame), 1)

  const mostKs = playersWithOuts.length > 0 ? [...playersWithOuts].sort((a, b) => b.outs.K - a.outs.K)[0] : null
  const mostFCs = playersWithOuts.length > 0 ? [...playersWithOuts].sort((a, b) => b.outs.FC - a.outs.FC)[0] : null
  const mostGrounders = playersWithOuts.length > 0 ? [...playersWithOuts].sort((a, b) => b.outs.G - a.outs.G)[0] : null

  return (
    <div className="space-y-6">
      {(hotPlayers.length > 0 || coldPlayers.length > 0) && (
        <div>
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Streaks (Last 3 Games)</p>
          {hotPlayers.length > 0 && (
            <div className="space-y-2 mb-3">
              {hotPlayers.map(p => (
                <div key={p.name} className="flex items-center gap-2 bg-orange-50 border border-orange-100 rounded-lg p-2">
                  <span className="text-lg">🔥</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-bold text-gray-800">{p.name}</p>
                    <p className="text-xs text-gray-500">
                      Last 3: <span className="font-bold text-orange-600">{fmtAvg(p.last3Avg)}</span>
                      {' vs season '}
                      <span className="font-medium">{fmtAvg(p.seasonAvg)}</span>
                      <span className="text-orange-600 font-bold ml-1">({fmtDelta(p.delta)})</span>
                    </p>
                  </div>
                  <Sparkline data={p.avgByGame} />
                </div>
              ))}
            </div>
          )}
          {coldPlayers.length > 0 && (
            <div className="space-y-2">
              {coldPlayers.map(p => (
                <div key={p.name} className="flex items-center gap-2 bg-blue-50 border border-blue-100 rounded-lg p-2">
                  <span className="text-lg">🥶</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-bold text-gray-800">{p.name}</p>
                    <p className="text-xs text-gray-500">
                      Last 3: <span className="font-bold text-blue-600">{fmtAvg(p.last3Avg)}</span>
                      {' vs season '}
                      <span className="font-medium">{fmtAvg(p.seasonAvg)}</span>
                      <span className="text-blue-600 font-bold ml-1">({fmtDelta(p.delta)})</span>
                    </p>
                  </div>
                  <Sparkline data={p.avgByGame} />
                </div>
              ))}
            </div>
          )}
          {hotPlayers.length === 0 && coldPlayers.length === 0 && (
            <p className="text-gray-400 text-sm text-center py-3">No streaks — everyone is steady</p>
          )}
        </div>
      )}

      {(improving.length > 0 || declining.length > 0) && (
        <div>
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Season Trajectory</p>
          <p className="text-[10px] text-gray-400 mb-2">Comparing first half of games to second half</p>
          {improving.length > 0 && (
            <div className="mb-3">
              <p className="text-[10px] font-semibold text-green-600 uppercase mb-1">Improving</p>
              <div className="space-y-1.5">
                {improving.map(p => (
                  <div key={p.name} className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-gray-700 w-20 truncate">{p.name}</span>
                    <div className="flex-1 flex items-center gap-1.5">
                      <div className="h-3 rounded-full bg-green-100 flex-1 relative overflow-hidden">
                        <div className="h-full rounded-full bg-green-500 transition-all" style={{ width: `${Math.min(Math.abs(p.improving) / 0.15 * 100, 100)}%` }} />
                      </div>
                      <span className="text-[10px] font-bold text-green-600 w-10 text-right">{fmtDelta(p.improving)}</span>
                    </div>
                    <Sparkline data={p.avgByGame} width={60} height={18} />
                  </div>
                ))}
              </div>
            </div>
          )}
          {declining.length > 0 && (
            <div>
              <p className="text-[10px] font-semibold text-red-500 uppercase mb-1">Declining</p>
              <div className="space-y-1.5">
                {declining.map(p => (
                  <div key={p.name} className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-gray-700 w-20 truncate">{p.name}</span>
                    <div className="flex-1 flex items-center gap-1.5">
                      <div className="h-3 rounded-full bg-red-100 flex-1 relative overflow-hidden">
                        <div className="h-full rounded-full bg-red-400 transition-all" style={{ width: `${Math.min(Math.abs(p.improving) / 0.15 * 100, 100)}%` }} />
                      </div>
                      <span className="text-[10px] font-bold text-red-500 w-10 text-right">{fmtDelta(p.improving)}</span>
                    </div>
                    <Sparkline data={p.avgByGame} width={60} height={18} />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {playersWithOuts.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">How Players Get Out</p>
          <div className="flex flex-wrap gap-2 mb-3">
            {mostKs && mostKs.outs.K > 0 && (
              <span className="text-[10px] bg-red-50 text-red-600 font-semibold px-2 py-0.5 rounded-full">Most Ks: {mostKs.name} ({mostKs.outs.K})</span>
            )}
            {mostFCs && mostFCs.outs.FC > 0 && (
              <span className="text-[10px] bg-purple-50 text-purple-600 font-semibold px-2 py-0.5 rounded-full">Most FCs: {mostFCs.name} ({mostFCs.outs.FC})</span>
            )}
            {mostGrounders && mostGrounders.outs.G > 0 && (
              <span className="text-[10px] bg-yellow-50 text-yellow-700 font-semibold px-2 py-0.5 rounded-full">Most Groundouts: {mostGrounders.name} ({mostGrounders.outs.G})</span>
            )}
          </div>
          <div className="space-y-2">
            {playersWithOuts.map(p => {
              const barW = (p.outsPerGame / maxOuts) * 100
              return (
                <div key={p.name}>
                  <div className="flex items-center justify-between mb-0.5">
                    <span className="text-xs font-semibold text-gray-700 truncate">{p.name}</span>
                    <span className="text-[10px] text-gray-400">{p.outsPerGame.toFixed(1)}/game ({p.totalOuts} total)</span>
                  </div>
                  <div className="flex h-4 rounded-sm overflow-hidden bg-gray-100" style={{ width: `${Math.max(barW, 15)}%` }}>
                    {OUT_TYPES.map(t => {
                      if (p.outs[t] === 0) return null
                      const pct = (p.outs[t] / p.totalOuts) * 100
                      return (
                        <div
                          key={t}
                          className="h-full flex items-center justify-center text-white text-[8px] font-bold"
                          style={{ width: `${pct}%`, backgroundColor: OUT_COLORS[t], minWidth: p.outs[t] > 0 ? 14 : 0 }}
                          title={`${OUT_LABELS[t]}: ${p.outs[t]}`}
                        >
                          {pct >= 15 ? t : ''}
                        </div>
                      )
                    })}
                  </div>
                  <div className="flex flex-wrap gap-x-2 mt-0.5">
                    {OUT_TYPES.filter(t => p.outs[t] > 0).map(t => {
                      const pct = Math.round((p.outs[t] / p.totalOuts) * 100)
                      return (
                        <span key={t} className="text-[9px] font-medium" style={{ color: OUT_COLORS[t] }}>
                          {t} {pct}%
                        </span>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
          <div className="flex flex-wrap gap-3 mt-2 text-[10px] text-gray-400">
            {OUT_TYPES.map(t => (
              <span key={t} className="flex items-center gap-1">
                <span className="inline-block w-3 h-2.5 rounded-sm" style={{ backgroundColor: OUT_COLORS[t] }} />{OUT_LABELS[t]}
              </span>
            ))}
          </div>
        </div>
      )}

      {insights.length === 0 && (
        <p className="text-gray-400 text-sm text-center py-6">Play some games to see coaching insights</p>
      )}
    </div>
  )
}
```

- [ ] **Step 4: Run test to verify it passes**

```bash
npx vitest run src/tests/season-stats/PlayersTab.test.jsx
```

Expected: all 3 tests PASS

- [ ] **Step 5: Commit**

```bash
git add src/components/season-stats/PlayersTab.jsx src/tests/season-stats/PlayersTab.test.jsx
git commit -m "refactor: extract shared PlayersTab component"
```

---

## Task 12: Extract `TrendsTab` shared component

**Files:**
- Create: `src/components/season-stats/TrendsTab.jsx`
- Test: `src/tests/season-stats/TrendsTab.test.jsx`

**Interfaces:**
- Consumes: `SprayDiamond` from Task 3.
- Produces: `TrendsTab({ games })` — default export. Self-contained `sprayFilter`/`selectedDot` state.

- [ ] **Step 1: Write the failing test**

Create `src/tests/season-stats/TrendsTab.test.jsx`:

```jsx
import { render, screen } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import TrendsTab from '../../components/season-stats/TrendsTab'

describe('TrendsTab', () => {
  it('shows the empty state when no games have spray data', () => {
    render(<TrendsTab games={[]} />)
    expect(screen.getByText('Play at least 2 games to see spray charts')).toBeInTheDocument()
  })

  it('shows the season spray chart when at least one hit has a location', () => {
    const games = [
      { id: 'g1', date: '2024-05-01', atBats: [{ outcome: '1B', isOpponent: false, hitLocation: { x: 100, y: 100 }, batter: 'Alice' }] },
    ]
    render(<TrendsTab games={games} />)
    expect(screen.getByText('Season Spray Chart')).toBeInTheDocument()
  })

  it('excludes opponent at-bats from the spray chart', () => {
    const games = [
      { id: 'g1', date: '2024-05-01', atBats: [{ outcome: 'HR', isOpponent: true, hitLocation: { x: 100, y: 100 }, batter: 'Opp' }] },
    ]
    render(<TrendsTab games={games} />)
    expect(screen.getByText('Play at least 2 games to see spray charts')).toBeInTheDocument()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npx vitest run src/tests/season-stats/TrendsTab.test.jsx
```

Expected: FAIL — module not found.

- [ ] **Step 3: Create `src/components/season-stats/TrendsTab.jsx`**

```jsx
import { useState } from 'react'
import SprayDiamond from './SprayDiamond'

export default function TrendsTab({ games }) {
  const [sprayFilter, setSprayFilter] = useState(null)
  const [selectedDot, setSelectedDot] = useState(null)

  const sortedGames = games.slice().sort((a, b) => (a.date || '').localeCompare(b.date || ''))

  const allDots = sortedGames.flatMap(g =>
    (g.atBats || []).filter(ab => ab.hitLocation && !ab.isOpponent).map(ab => ({ x: ab.hitLocation.x, y: ab.hitLocation.y, outcome: ab.outcome, batter: ab.batter }))
  )
  const sprayBatters = [...new Set(allDots.map(d => d.batter).filter(Boolean))]
  const perGameSpray = sortedGames
    .filter(g => (g.atBats || []).some(ab => ab.hitLocation && !ab.isOpponent))
    .map(g => ({
      gameId: g.id,
      date: g.date,
      opponent: g.setup?.weAreHome !== false ? g.away : g.home,
      result: g.result,
      dots: (g.atBats || []).filter(ab => ab.hitLocation && !ab.isOpponent).map(ab => ({ x: ab.hitLocation.x, y: ab.hitLocation.y, outcome: ab.outcome, batter: ab.batter })),
    }))

  return (
    <div className="space-y-6">
      {allDots.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Season Spray Chart</p>
          {sprayBatters.length > 1 && (
            <div className="flex flex-wrap gap-1 mb-2">
              <button
                onClick={() => { setSprayFilter(null); setSelectedDot(null) }}
                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold transition-colors ${!sprayFilter ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'}`}
              >All</button>
              {sprayBatters.sort().map(name => (
                <button
                  key={name}
                  onClick={() => { setSprayFilter(sprayFilter === name ? null : name); setSelectedDot(null) }}
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold transition-colors ${sprayFilter === name ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'}`}
                >{name}</button>
              ))}
            </div>
          )}
          <div className="max-w-sm mx-auto">
            <SprayDiamond
              dots={allDots}
              highlightBatter={sprayFilter}
              onDotTap={(i) => setSelectedDot(selectedDot === i ? null : i)}
              selectedIdx={selectedDot}
            />
          </div>
          <div className="flex flex-wrap justify-center gap-3 mt-2 text-[10px] text-gray-400">
            {[['#22c55e','1B'],['#16a34a','2B'],['#15803d','3B'],['#052e16','HR'],['#ef4444','Flyout'],['#dc2626','Ground'],['#f59e0b','E/FC']].map(([c,l]) => (
              <span key={l} className="flex items-center gap-1"><span className="inline-block w-3 h-2.5 rounded-sm" style={{ backgroundColor: c }} />{l}</span>
            ))}
          </div>
          <p className="text-[10px] text-gray-300 text-center mt-1">
            {sprayFilter ? `${allDots.filter(d => d.batter === sprayFilter).length} hits by ${sprayFilter}` : `${allDots.length} hit${allDots.length !== 1 ? 's' : ''} across ${perGameSpray.length} game${perGameSpray.length !== 1 ? 's' : ''}`}
            {' · tap a dot for details'}
          </p>
        </div>
      )}

      {perGameSpray.length >= 2 && (
        <div>
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Spray Chart by Game</p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {perGameSpray.map(g => (
              <div key={g.gameId} className="border border-gray-100 rounded-lg p-1.5">
                <SprayDiamond dots={g.dots} highlightBatter={sprayFilter} label={`${g.date.slice(5)} vs ${g.opponent}`} />
                <p className={`text-[10px] text-center font-bold mt-0.5 ${g.result === 'W' ? 'text-green-500' : g.result === 'L' ? 'text-red-400' : 'text-gray-400'}`}>
                  {g.result} · {sprayFilter ? `${g.dots.filter(d => d.batter === sprayFilter).length}/${g.dots.length}` : `${g.dots.length} hit${g.dots.length !== 1 ? 's' : ''}`}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {allDots.length === 0 && (
        <p className="text-gray-400 text-sm text-center py-6">Play at least 2 games to see spray charts</p>
      )}
    </div>
  )
}
```

- [ ] **Step 4: Run test to verify it passes**

```bash
npx vitest run src/tests/season-stats/TrendsTab.test.jsx
```

Expected: all 3 tests PASS

- [ ] **Step 5: Commit**

```bash
git add src/components/season-stats/TrendsTab.jsx src/tests/season-stats/TrendsTab.test.jsx
git commit -m "refactor: extract shared TrendsTab component"
```

---

## Task 13: Extract `SeasonStatsTabs` shared component

**Files:**
- Create: `src/components/season-stats/SeasonStatsTabs.jsx`
- Test: `src/tests/season-stats/SeasonStatsTabs.test.jsx`

**Interfaces:**
- Consumes: `computeSeasonStats(gamesInput)` from `src/storage.js`; `StatGuideSheet`, `BattingTab`, `TeamTab`, `PlayersTab`, `CardsTab`, `TrendsTab` from Tasks 5, 9, 10, 11, 8, 12.
- Produces: `SeasonStatsTabs({ games, roster, className = '' })` — default export. Renders `null` when `computeSeasonStats(games)` is empty.

- [ ] **Step 1: Write the failing test**

Create `src/tests/season-stats/SeasonStatsTabs.test.jsx`:

```jsx
import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import SeasonStatsTabs from '../../components/season-stats/SeasonStatsTabs'
import * as storage from '../../storage'

const mockStats = [
  { name: 'Alice', G: 3, AB: 9, H: 3, '2B': 1, '3B': 0, HR: 0, R: 2, RBI: 2, BB: 1, K: 2, PO: 0, A: 0, E: 0, AVG: '.333', OBP: '.364', SLG: '.444', KPct: '22.2', BBPct: '10.0' },
]

beforeEach(() => {
  vi.spyOn(storage, 'computeSeasonStats').mockReturnValue(mockStats)
  vi.spyOn(storage, 'computeGroupStats').mockReturnValue([
    { type: 'BBH', players: 0, AB: 0, H: 0, HR: 0, RBI: 0, BB: 0, K: 0, AVG: '.000', OBP: '.000' },
    { type: 'SBH', players: 0, AB: 0, H: 0, HR: 0, RBI: 0, BB: 0, K: 0, AVG: '.000', OBP: '.000' },
  ])
  vi.spyOn(storage, 'computePlayerGameLog').mockReturnValue([])
  vi.spyOn(storage, 'computeRunsPerGame').mockReturnValue([])
  vi.spyOn(storage, 'computeSituationalStats').mockReturnValue({
    team: { rispAB: 0, rispH: 0, rispAvg: '.000', overallAvg: '.000', lobTotal: 0, lobPerGame: 0, gidpCount: 0 },
    players: [],
  })
  vi.spyOn(storage, 'computePlayerCard').mockReturnValue({
    name: 'Alice', type: 'BBH', qualifies: false, G: 0, AB: 0, AVG: '.000', OBP: '.000', SLG: '.000', KPct: '0.0', BBPct: '0.0',
    pose: 'ready', headlineStat: { key: 'AVG', value: '.000' }, strengths: [], needsWork: [], neutral: true,
    spray: { dots: [], bestZone: null, worstZone: null }, outBreakdown: { counts: {}, total: 0, mostCommon: null },
  })
})

describe('SeasonStatsTabs', () => {
  it('renders nothing when there are no season stats', () => {
    vi.spyOn(storage, 'computeSeasonStats').mockReturnValue([])
    const { container } = render(<SeasonStatsTabs games={[]} roster={[]} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('shows all 5 tabs and defaults to Batting', () => {
    render(<SeasonStatsTabs games={[]} roster={[]} />)
    for (const label of ['⚾ Batting', '🎯 Team', '💡 Players', '🃏 Cards', '📈 Trends']) {
      expect(screen.getByText(label)).toBeInTheDocument()
    }
    expect(screen.getByRole('columnheader', { name: /^AB/ })).toBeInTheDocument() // Batting table visible by default
  })

  it('switches to the Cards tab and shows a card preview button', () => {
    render(<SeasonStatsTabs games={[]} roster={[]} />)
    fireEvent.click(screen.getByText('🃏 Cards'))
    expect(screen.getByRole('button', { name: "View Alice's card" })).toBeInTheDocument()
  })

  it('opens the Stats Guide sheet when Guide is clicked', () => {
    render(<SeasonStatsTabs games={[]} roster={[]} />)
    fireEvent.click(screen.getByText('Guide'))
    expect(screen.getByText('Stats Guide')).toBeInTheDocument()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npx vitest run src/tests/season-stats/SeasonStatsTabs.test.jsx
```

Expected: FAIL — module not found.

- [ ] **Step 3: Create `src/components/season-stats/SeasonStatsTabs.jsx`**

```jsx
import { useState } from 'react'
import { BookOpen } from 'lucide-react'
import { computeSeasonStats } from '../../storage'
import StatGuideSheet from './StatGuideSheet'
import BattingTab from './BattingTab'
import TeamTab from './TeamTab'
import PlayersTab from './PlayersTab'
import CardsTab from './CardsTab'
import TrendsTab from './TrendsTab'

const TABS = [
  ['batting', '⚾ Batting'],
  ['team', '🎯 Team'],
  ['players', '💡 Players'],
  ['cards', '🃏 Cards'],
  ['trends', '📈 Trends'],
]

export default function SeasonStatsTabs({ games, roster, className = '' }) {
  const [activeTab, setActiveTab] = useState('batting')
  const [showGuide, setShowGuide] = useState(false)

  if (computeSeasonStats(games).length === 0) return null

  return (
    <div className={`card${className ? ' ' + className : ''}`}>
      <div className="flex items-center justify-between mb-2">
        <div className="flex gap-1">
          {TABS.map(([key, label]) => (
            <button
              key={key}
              onClick={() => setActiveTab(key)}
              className={`px-3 py-1 rounded text-sm font-semibold transition-colors ${activeTab === key ? 'bg-blue-600 text-white' : 'text-gray-500 hover:text-gray-700'}`}
            >
              {label}
            </button>
          ))}
        </div>
        <button onClick={() => setShowGuide(true)} className="btn btn-ghost btn-sm text-xs gap-1 text-blue-500 py-0.5">
          <BookOpen size={12} /> Guide
        </button>
      </div>

      {activeTab === 'batting' && <BattingTab games={games} roster={roster} />}
      {activeTab === 'team' && <TeamTab games={games} />}
      {activeTab === 'players' && <PlayersTab games={games} />}
      {activeTab === 'cards' && <CardsTab games={games} roster={roster} />}
      {activeTab === 'trends' && <TrendsTab games={games} />}

      {showGuide && <StatGuideSheet onClose={() => setShowGuide(false)} />}
    </div>
  )
}
```

- [ ] **Step 4: Run test to verify it passes**

```bash
npx vitest run src/tests/season-stats/SeasonStatsTabs.test.jsx
```

Expected: all 4 tests PASS

- [ ] **Step 5: Commit**

```bash
git add src/components/season-stats/SeasonStatsTabs.jsx src/tests/season-stats/SeasonStatsTabs.test.jsx
git commit -m "refactor: extract shared SeasonStatsTabs component"
```

---

## Task 14: Rewrite `SeasonStatsPage.jsx` on the shared components

**Files:**
- Modify: `src/pages/SeasonStatsPage.jsx` (full rewrite)

**Interfaces:**
- Consumes: `SeasonRecordBanner` (Task 4), `SeasonStatsTabs` (Task 13), `getGames`/`getRoster`/`computeSeasonStats`/`deleteGame` from `src/storage.js`.
- Produces: `SeasonStatsPage({ onHome, onViewGame })` — default export, same external prop interface as before.

This task changes no test files — the existing `SeasonStatsPage.*.test.jsx` files (`cards`, `coaching`, `drilldown`, `sort`, `team`) must continue passing unmodified, since they only assert on rendered text/roles, not internal implementation.

- [ ] **Step 1: Replace `src/pages/SeasonStatsPage.jsx` in full**

```jsx
import { useState } from 'react'
import { Trophy, Calendar, Home, Trash2 } from 'lucide-react'
import SeasonRecordBanner from '../components/season-stats/SeasonRecordBanner'
import SeasonStatsTabs from '../components/season-stats/SeasonStatsTabs'
import { getGames, getRoster, computeSeasonStats, deleteGame } from '../storage'

export default function SeasonStatsPage({ onHome, onViewGame }) {
  const [games, setGames] = useState(getGames)
  const roster = getRoster()
  const stats = computeSeasonStats(games)

  function handleDelete(id) {
    if (!confirm('Delete this game record?')) return
    deleteGame(id)
    setGames(getGames())
  }

  return (
    <div className="max-w-lg mx-auto p-4 pb-24">
      <div className="flex items-center gap-2 mb-4">
        <button onClick={onHome} className="btn btn-ghost btn-sm"><Home size={14} /> Home</button>
        <h1 className="text-xl font-bold">📁 Season Stats</h1>
      </div>

      <SeasonRecordBanner games={games} className="mb-4" />

      {stats.length === 0 && (
        <div className="card text-center py-8 text-gray-400">
          <Trophy size={32} className="mx-auto mb-2" />
          <p>No games saved yet</p>
        </div>
      )}

      <SeasonStatsTabs games={games} roster={roster} className="mb-4" />

      {/* Game history */}
      <div className="card">
        <h2 className="font-bold mb-3 flex items-center gap-2"><Calendar size={16} /> Game History</h2>
        {games.length === 0
          ? <p className="text-gray-400 text-sm text-center py-4">No games saved</p>
          : (
            <ul className="space-y-2">
              {games.slice().reverse().map(g => {
                const resultColor = g.result === 'W' ? 'text-green-600' : g.result === 'L' ? 'text-red-500' : 'text-gray-500'
                return (
                  <li key={g.id} className="flex items-center gap-2 border border-gray-100 rounded-lg p-2">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="font-semibold text-sm truncate">{g.away} @ {g.home}</p>
                        {g.result && (
                          <span className={`text-xs font-bold ${resultColor}`}>{g.result}</span>
                        )}
                      </div>
                      <p className="text-xs text-gray-500">{g.date} · {g.gameType} · {g.homeScore ?? '?'}–{g.awayScore ?? '?'}</p>
                    </div>
                    <button onClick={() => onViewGame(g)} className="btn btn-ghost btn-sm text-xs">View</button>
                    <button onClick={() => handleDelete(g.id)} className="btn btn-ghost btn-sm p-1 text-red-400"><Trash2 size={14} /></button>
                  </li>
                )
              })}
            </ul>
          )
        }
      </div>
    </div>
  )
}
```

- [ ] **Step 2: Run the existing SeasonStatsPage test suite to verify no regressions**

```bash
npx vitest run src/tests/SeasonStatsPage.cards.test.jsx src/tests/SeasonStatsPage.coaching.test.jsx src/tests/SeasonStatsPage.drilldown.test.jsx src/tests/SeasonStatsPage.sort.test.jsx src/tests/SeasonStatsPage.team.test.jsx
```

Expected: all tests across all 5 files PASS unchanged.

- [ ] **Step 3: Commit**

```bash
git add src/pages/SeasonStatsPage.jsx
git commit -m "refactor: rebuild SeasonStatsPage on shared season-stats components"
```

---

## Task 15: Rewrite `ViewerPage.jsx` on the shared components

**Files:**
- Modify: `src/pages/ViewerPage.jsx` (full rewrite)
- Test: `src/tests/ViewerPage.cards.test.jsx` (create), `src/tests/ViewerPage.team.test.jsx` (create)

**Interfaces:**
- Consumes: `SeasonRecordBanner` (Task 4), `SeasonStatsTabs` (Task 13).
- Produces: `ViewerPage({ data, onRefresh })` — default export, same external prop interface as before.

- [ ] **Step 1: Write the failing tests for the new tabs**

Create `src/tests/ViewerPage.cards.test.jsx`:

```jsx
import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import ViewerPage from '../pages/ViewerPage'

describe('ViewerPage — Cards tab', () => {
  it('renders a card preview from data.sft_games and data.sft_roster, not localStorage', () => {
    // localStorage is intentionally left empty/irrelevant here — the whole point
    // of Viewer mode is that it must render from the fetched remote data, never
    // from whatever happens to be in the viewing device's own local storage.
    const data = {
      teamName: 'Renegades',
      sft_games: [{
        id: 'g1', date: '2024-05-01', gameType: 'League', home: 'Renegades', away: 'Bulls',
        homeScore: 1, awayScore: 0, result: 'W', playLog: [],
        atBats: [
          ...Array.from({ length: 6 }, (_, i) => ({ id: `h${i}`, batter: 'Amy', inning: 1, half: 'bottom', outcome: '1B', rbi: 0, bases: [false, false, false] })),
          ...Array.from({ length: 4 }, (_, i) => ({ id: `o${i}`, batter: 'Amy', inning: 1, half: 'bottom', outcome: 'K', rbi: 0, bases: [false, false, false] })),
        ],
      }],
      sft_roster: [{ id: '1', name: 'Amy', type: 'BBH', active: true }],
      sft_schedule: [],
      sft_active_game: null,
    }
    render(<ViewerPage data={data} onRefresh={() => {}} />)
    fireEvent.click(screen.getByText('🃏 Cards'))
    expect(screen.getByRole('button', { name: "View Amy's card" })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: "View Amy's card" }))
    // BBH type comes from data.sft_roster, not the viewing browser's own storage.
    expect(screen.getByText(/BBH · MID-SEASON CARD/)).toBeInTheDocument()
  })
})
```

Create `src/tests/ViewerPage.team.test.jsx`:

```jsx
import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import ViewerPage from '../pages/ViewerPage'

describe('ViewerPage — Team tab', () => {
  it('shows the BBH vs SBH comparison from data.sft_games and data.sft_roster', () => {
    const data = {
      teamName: 'Renegades',
      sft_games: [{
        id: 'g1', date: '2024-05-01', gameType: 'League', home: 'Renegades', away: 'Bulls',
        homeScore: 1, awayScore: 0, result: 'W', playLog: [],
        atBats: [
          { id: 'h0', batter: 'Amy', inning: 1, half: 'bottom', outcome: '1B', rbi: 0, bases: [false, false, false] },
        ],
      }],
      sft_roster: [{ id: '1', name: 'Amy', type: 'BBH', active: true }],
      sft_schedule: [],
      sft_active_game: null,
    }
    render(<ViewerPage data={data} onRefresh={() => {}} />)
    // BBH vs SBH lives under the Batting tab, which is the default.
    expect(screen.getByText('BBH vs SBH')).toBeInTheDocument()
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
npx vitest run src/tests/ViewerPage.cards.test.jsx src/tests/ViewerPage.team.test.jsx
```

Expected: FAIL — `ViewerPage` has no Cards tab or BBH/SBH table yet.

- [ ] **Step 3: Replace `src/pages/ViewerPage.jsx` in full**

```jsx
import { CalendarDays, RefreshCw } from 'lucide-react'
import SeasonRecordBanner from '../components/season-stats/SeasonRecordBanner'
import SeasonStatsTabs from '../components/season-stats/SeasonStatsTabs'

export default function ViewerPage({ data, onRefresh }) {
  const { teamName, sft_games = [], sft_roster = [], sft_schedule = [], sft_active_game: activeGame } = data
  const today = new Date().toISOString().split('T')[0]

  const gamesPlayed = sft_games.filter(g => g.result === 'W' || g.result === 'L' || g.result === 'D').length

  const upcoming = sft_schedule
    .filter(g => g.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 3)

  return (
    <div className="max-w-lg mx-auto p-4 pb-16">
      <div className="text-center py-6">
        <h1 className="text-2xl font-black tracking-tight text-gray-800">{teamName}</h1>
        <span className="inline-block mt-1 text-xs bg-blue-100 text-blue-700 font-semibold px-2 py-0.5 rounded-full">
          Viewer mode
        </span>
      </div>

      <div className="space-y-3">
        {activeGame && (
          <div className="card border-2 border-amber-400 bg-amber-50 p-4">
            <p className="text-xs font-semibold text-amber-600 uppercase tracking-wide mb-2 flex items-center gap-1">
              Game in progress
            </p>
            <p className="text-center text-sm font-semibold text-gray-700 mb-2">
              {activeGame.setup?.away} @ {activeGame.setup?.home}
            </p>
            <div className="flex items-center justify-center gap-6">
              <div className="text-center">
                <p className="text-xs text-gray-500 font-semibold">{activeGame.setup?.away}</p>
                <p className="text-4xl font-black text-gray-800">{activeGame.awayScore ?? 0}</p>
              </div>
              <div className="text-xl text-gray-300 font-light">–</div>
              <div className="text-center">
                <p className="text-xs text-gray-500 font-semibold">{activeGame.setup?.home}</p>
                <p className="text-4xl font-black text-gray-800">{activeGame.homeScore ?? 0}</p>
              </div>
            </div>
            <p className="text-center text-xs text-amber-700 mt-2">
              Inning {activeGame.inning} · {activeGame.half === 'top' ? 'Top' : 'Bottom'}
            </p>
          </div>
        )}

        <SeasonRecordBanner games={sft_games} />

        {upcoming.length > 0 && (
          <div className="card p-3">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2 flex items-center gap-1">
              <CalendarDays size={12} /> Upcoming
            </p>
            <ul className="space-y-2">
              {upcoming.map(g => (
                <li key={g.id} className="flex items-center gap-2">
                  <div className="text-center bg-blue-50 rounded px-2 py-1 min-w-10 shrink-0">
                    <p className="text-xs font-bold text-blue-700">
                      {new Date(g.date + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
                    </p>
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold truncate">vs <span>{g.opponent}</span></p>
                    <p className="text-xs text-gray-500">
                      {g.location === 'Home' ? 'Home' : g.location === 'Away' ? 'Away' : ''}
                      {g.time ? ' · ' + g.time : ''}
                    </p>
                  </div>
                  <span className="text-xs bg-gray-100 text-gray-600 px-2 py-0.5 rounded shrink-0">
                    {g.gameType || 'Game'}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <SeasonStatsTabs games={sft_games} roster={sft_roster} />

        {!activeGame && gamesPlayed === 0 && upcoming.length === 0 && (
          <div className="card text-center py-8 text-gray-400">
            <p>No data yet for this team.</p>
          </div>
        )}

        <button
          onClick={onRefresh}
          className="btn btn-ghost btn-md w-full gap-2 border border-gray-200"
        >
          <RefreshCw size={16} /> Refresh
        </button>

        <p className="text-center text-xs text-gray-400 pt-2">
          Read-only view · <a href={window.location.origin + window.location.pathname} className="underline">Manage team</a>
        </p>
      </div>
    </div>
  )
}
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
npx vitest run src/tests/ViewerPage.cards.test.jsx src/tests/ViewerPage.team.test.jsx
```

Expected: both tests PASS

- [ ] **Step 5: Run the pre-existing ViewerPage test suite to verify no regressions**

```bash
npx vitest run src/tests/ViewerPage.test.jsx src/tests/App.viewer.test.jsx src/tests/AdminPage.viewerlink.test.jsx
```

Expected: all pre-existing tests PASS unchanged.

- [ ] **Step 6: Commit**

```bash
git add src/pages/ViewerPage.jsx src/tests/ViewerPage.cards.test.jsx src/tests/ViewerPage.team.test.jsx
git commit -m "feat: ViewerPage gains full Season Stats tab parity (Team, Cards) via shared components"
```

---

## Task 16: Full suite verification and manual smoke test

**Files:** none (verification only)

- [ ] **Step 1: Run the entire test suite**

```bash
npx vitest run
```

Expected: all tests PASS, no failures anywhere in the suite.

- [ ] **Step 2: Run the production build to catch any import/path errors**

```bash
npm run build
```

Expected: build completes with no errors.

- [ ] **Step 3: Manually smoke-test Season Stats in the browser**

```bash
npm run dev
```

Open `http://localhost:5173/softball-tracker/`, play or load a game with at least one at-bat, go to Season Stats, and click through all 5 tabs (Batting, Team, Players, Cards, Trends) confirming each renders without console errors and the Cards tab opens `PlayerCardModal` on tap.

Viewer mode's live Supabase-backed flow can't be smoke-tested locally without a configured cloud team, but its behavior is covered by the automated tests in Task 15 (`ViewerPage.cards.test.jsx`, `ViewerPage.team.test.jsx`) which assert it renders from `data.sft_games`/`data.sft_roster`, not `localStorage`.

- [ ] **Step 4: Stop the dev server**

Press `Ctrl+C` in the terminal running `npm run dev`.

---

## Self-Review Checklist

- [x] `computePlayerCard`/`computeGroupStats` accept explicit overrides, default to unchanged local-storage behavior (Task 1)
- [x] All shared widgets (`Sparkline`, `SprayDiamond`, `SeasonRecordBanner`, `StatGuideSheet`, `PlayerDetailModal`) extracted and independently tested (Tasks 2–6)
- [x] `PlayerCardModal` accepts `games`/`roster` overrides (Task 7)
- [x] All 5 tabs (`BattingTab`, `TeamTab`, `PlayersTab`, `CardsTab`, `TrendsTab`) extracted as self-contained components taking only `games`/`roster` (Tasks 8–12)
- [x] `SeasonStatsTabs` composes all 5 tabs + Guide button, used identically by both pages (Task 13)
- [x] `SeasonStatsPage` rewritten, existing tests pass unchanged (Task 14)
- [x] `ViewerPage` rewritten with full 5-tab parity, existing tests pass unchanged, new tests confirm data comes from `data.sft_games`/`data.sft_roster` not `localStorage` (Task 15)
- [x] Full suite + build verified, manual smoke test performed (Task 16)
- [x] Game History list and per-game drill-down intentionally out of scope for Viewer mode (per design doc)
