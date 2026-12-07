# Voice Play Dictation — Phases 1 & 2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build an offline, deterministic grammar that turns spoken-style play descriptions into structured softball play objects, plus an isolated sandbox page for testing it — without touching live scoring.

**Architecture:** A pure function `parsePlay(transcript, context)` maps a single clause to a play object. `splitClauses` segments compound utterances, and `parseUtterance` composes the two into an ordered event list. All of it runs offline with no network and no storage access. A sandbox page (`VoiceLabPage`) drives the parser from a text box against mock game state and writes nothing to localStorage.

**Tech Stack:** Plain JSX (no TypeScript), Vite, React 19, Tailwind v4, vitest + @testing-library/react + jsdom.

**Spec:** `docs/superpowers/specs/2026-07-28-voice-play-dictation-design.md`

## Global Constraints

- **No TypeScript.** Plain `.js` / `.jsx` only.
- **`parsePlay` and `splitClauses` must be pure** — no React, no `localStorage`, no `fetch`, no `Date.now()`, no `Math.random()`.
- **Nothing in Phases 1–2 may modify `src/pages/TrackerPage.jsx`.**
- **`VoiceLabPage` must never write to localStorage** and must never touch `sft_active_game`.
- **Never bake roster names into the grammar.** The parser emits roles (`"shortstop"`); name resolution happens through `context.playerPositions`.
- **Corpus entries store the raw utterance verbatim**, not only the parsed result.
- Position numerals: **`1`–`6` only** (`1`=P, `2`=C, `3`=1B, `4`=2B, `5`=3B, `6`=SS). Numerals `7`+ are quantities, never fielders.
- Outcome codes must exactly match the 11 in `TrackerPage.jsx:15`: `1B 2B 3B HR BB K F G E FC SAC`.
- Test files live in `src/tests/`, import with `import { describe, it, expect } from 'vitest'`.
- Run tests with `npm test` (`vitest run`).

---

## File Structure

| File | Responsibility |
|---|---|
| `src/voice/vocabulary.js` | Data only: synonym tables, zone centroids, position numbers. No parsing logic. |
| `src/voice/splitClauses.js` | Pure: `transcript → string[]` clause fragments. |
| `src/voice/parsePlay.js` | Pure: single clause → `ParseResult`; plus `parseUtterance` composing multi-clause. |
| `src/voice/generate.js` | Reversible grammar — emits synthetic `(utterance, play)` pairs. Test oracle + future training data. |
| `src/components/PlayPreviewCard.jsx` | Renders a parsed event list for confirmation. |
| `src/pages/VoiceLabPage.jsx` | Sandbox. Mock state controls, text input, parse output, corpus save. |
| `src/tests/voice.*.test.js(x)` | Unit + component tests. |
| `src/tests/fixtures/voice-corpus.json` | Saved `(utterance, expected)` pairs; drives the corpus test. |

`splitClauses.js` and `generate.js` are separate files rather than folded into `parsePlay.js` as the spec's file list implied — each has one clear responsibility and its own test file.

---

### Task 1: Vocabulary tables

**Files:**
- Create: `src/voice/vocabulary.js`
- Test: `src/tests/voice.vocabulary.test.js`

**Interfaces:**
- Consumes: `FIELD_*` constants from `src/components/softballFieldConstants.js`
- Produces:
  - `OUTCOME_SYNONYMS: { [code]: string[] }`
  - `COUNT_SYNONYMS: { ball: string[], strike: string[], foul: string[] }`
  - `ZONE_SYNONYMS: { [zone]: string[] }`
  - `MODIFIER_SYNONYMS: { doublePlay: string[], triplePlay: string[] }`
  - `POSITION_NUMBERS: { [numeral]: position }`
  - `ZONE_CENTROIDS: { [zone]: { x: number, y: number } }`
  - `normalize(text) → string`

- [ ] **Step 1: Write the failing test**

```js
// src/tests/voice.vocabulary.test.js
import { describe, it, expect } from 'vitest'
import {
  OUTCOME_SYNONYMS, COUNT_SYNONYMS, ZONE_SYNONYMS,
  POSITION_NUMBERS, ZONE_CENTROIDS, normalize,
} from '../voice/vocabulary'

describe('normalize', () => {
  it('lowercases and strips punctuation', () => {
    expect(normalize("Fielder's Choice!")).toBe('fielders choice')
  })
  it('collapses repeated whitespace', () => {
    expect(normalize('  single   to    right ')).toBe('single to right')
  })
})

describe('OUTCOME_SYNONYMS', () => {
  it('covers exactly the 11 tracker outcome codes', () => {
    expect(Object.keys(OUTCOME_SYNONYMS).sort()).toEqual(
      ['1B','2B','3B','BB','E','F','FC','G','HR','K','SAC'].sort()
    )
  })
  it('stores every synonym already normalized', () => {
    for (const phrases of Object.values(OUTCOME_SYNONYMS)) {
      for (const p of phrases) expect(p).toBe(normalize(p))
    }
  })
  it('has no synonym claimed by two different codes', () => {
    const seen = new Map()
    for (const [code, phrases] of Object.entries(OUTCOME_SYNONYMS)) {
      for (const p of phrases) {
        expect(seen.has(p), `"${p}" claimed by ${seen.get(p)} and ${code}`).toBe(false)
        seen.set(p, code)
      }
    }
  })
})

describe('POSITION_NUMBERS', () => {
  it('maps 1-6 to infield positions only', () => {
    expect(POSITION_NUMBERS).toEqual({
      '1': 'P', '2': 'C', '3': '1B', '4': '2B', '5': '3B', '6': 'SS',
    })
  })
  it('does not map 7 or above', () => {
    expect(POSITION_NUMBERS['7']).toBeUndefined()
    expect(POSITION_NUMBERS['11']).toBeUndefined()
  })
})

describe('ZONE_CENTROIDS', () => {
  it('has a centroid for all 11 positions', () => {
    expect(Object.keys(ZONE_CENTROIDS).sort()).toEqual(
      ['1B','2B','3B','C','EF','LC','LF','P','RC','RF','SS'].sort()
    )
  })
  it('keeps every centroid inside the 280x260 viewBox', () => {
    for (const { x, y } of Object.values(ZONE_CENTROIDS)) {
      expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(280)
      expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(260)
    }
  })
  it('places outfield zones left-to-right in field order', () => {
    const { LF, LC, RC, RF } = ZONE_CENTROIDS
    expect(LF.x).toBeLessThan(LC.x)
    expect(LC.x).toBeLessThan(RC.x)
    expect(RC.x).toBeLessThan(RF.x)
  })
})

describe('ZONE_SYNONYMS and COUNT_SYNONYMS', () => {
  it('maps spoken outfield names to zones', () => {
    expect(ZONE_SYNONYMS.RF).toContain('right field')
    expect(ZONE_SYNONYMS.LC).toContain('left center')
  })
  it('covers the three count events', () => {
    expect(Object.keys(COUNT_SYNONYMS).sort()).toEqual(['ball','foul','strike'])
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- voice.vocabulary`
Expected: FAIL — `Failed to resolve import "../voice/vocabulary"`

- [ ] **Step 3: Write the implementation**

```js
// src/voice/vocabulary.js
// Spoken-language vocabulary for play dictation. Data only — no parsing logic.
// Every synonym below is stored pre-normalized (see normalize()).

// Lowercase, strip punctuation, collapse whitespace. Apostrophes are removed
// rather than replaced so "fielder's" → "fielders".
export function normalize(text) {
  return String(text)
    .toLowerCase()
    .replace(/['']/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// Longer phrases must be matched before shorter ones by consumers —
// "ground out" before "out", "home run" before "run".
export const OUTCOME_SYNONYMS = {
  '1B':  ['single', 'singled', 'base hit', 'got a hit'],
  '2B':  ['double', 'doubled', 'two bagger'],
  '3B':  ['triple', 'tripled'],
  'HR':  ['home run', 'homer', 'homered', 'dinger', 'bomb', 'out of the park', 'grand slam'],
  'BB':  ['walk', 'walked', 'ball four', 'free pass'],
  'K':   ['strikeout', 'struck out', 'strike three', 'punched out'],
  'F':   ['flyout', 'fly out', 'flied out', 'popped up', 'pop out', 'caught', 'fly ball'],
  'G':   ['groundout', 'ground out', 'grounded out', 'grounder', 'thrown out at first'],
  'E':   ['error', 'on error', 'booted', 'dropped it', 'safe on error'],
  'FC':  ['fielders choice', 'force out', 'forced out', 'forced at second'],
  'SAC': ['sac fly', 'sacrifice fly', 'tagged up and scored'],
}

export const COUNT_SYNONYMS = {
  ball:   ['ball'],
  strike: ['strike'],
  foul:   ['foul', 'foul ball'],
}

export const MODIFIER_SYNONYMS = {
  doublePlay: ['double play', 'turned two', 'two for one'],
  triplePlay: ['triple play'],
}

// Infield only. Numerals 7+ are quantities, never fielders — the four-outfielder
// alignment plus EF has no agreed numbering.
export const POSITION_NUMBERS = {
  '1': 'P', '2': 'C', '3': '1B', '4': '2B', '5': '3B', '6': 'SS',
}

export const ZONE_SYNONYMS = {
  P:    ['pitcher', 'the mound', 'back to the pitcher'],
  C:    ['catcher'],
  '1B': ['first', 'first base', 'first baseman'],
  '2B': ['second', 'second base', 'second baseman'],
  '3B': ['third', 'third base', 'third baseman'],
  SS:   ['short', 'shortstop'],
  LF:   ['left', 'left field', 'left fielder'],
  LC:   ['left center', 'left centre', 'left center field'],
  RC:   ['right center', 'right centre', 'right center field'],
  RF:   ['right', 'right field', 'right fielder'],
  EF:   ['extra', 'extra fielder', 'rover', 'short fielder'],
}

// Representative {x,y} points in the SoftballField viewBox (280x260, home at 140,250).
// Outfield points sit at radius ~140 from home, one per quarter of the 90-degree wedge.
export const ZONE_CENTROIDS = {
  P:    { x: 140, y: 198 },
  C:    { x: 140, y: 254 },
  '1B': { x: 205, y: 178 },
  '2B': { x: 178, y: 158 },
  '3B': { x:  75, y: 178 },
  SS:   { x: 102, y: 158 },
  LF:   { x:  62, y: 134 },
  LC:   { x: 113, y: 113 },
  RC:   { x: 167, y: 113 },
  RF:   { x: 218, y: 134 },
  EF:   { x: 140, y: 140 },
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- voice.vocabulary`
Expected: PASS, 10 tests

- [ ] **Step 5: Commit**

```bash
git add src/voice/vocabulary.js src/tests/voice.vocabulary.test.js
git commit -m "feat(voice): add play dictation vocabulary tables and zone centroids"
```

---

### Task 2: Clause splitting

**Files:**
- Create: `src/voice/splitClauses.js`
- Test: `src/tests/voice.splitClauses.test.js`

**Interfaces:**
- Consumes: nothing
- Produces: `splitClauses(transcript) → string[]` — trimmed, non-empty fragments in spoken order. Does **not** normalize; it needs the original punctuation.

- [ ] **Step 1: Write the failing test**

```js
// src/tests/voice.splitClauses.test.js
import { describe, it, expect } from 'vitest'
import { splitClauses } from '../voice/splitClauses'

describe('splitClauses', () => {
  it('returns a single clause when there are no delimiters', () => {
    expect(splitClauses('single into right field')).toEqual(['single into right field'])
  })

  it('splits on commas', () => {
    expect(splitClauses('strike, ball, single')).toEqual(['strike', 'ball', 'single'])
  })

  it('splits on the word then', () => {
    expect(splitClauses('single then runner scored')).toEqual(['single', 'runner scored'])
  })

  it('splits on and', () => {
    expect(splitClauses('walk and stolen base')).toEqual(['walk', 'stolen base'])
  })

  it('splits on after that', () => {
    expect(splitClauses('double after that they threw it away'))
      .toEqual(['double', 'they threw it away'])
  })

  it('handles the full compound example from the spec', () => {
    const input = 'strike, ball, hit into right field, caught by their shortstop, ' +
                  'then runner had error leading to their out'
    expect(splitClauses(input)).toEqual([
      'strike',
      'ball',
      'hit into right field',
      'caught by their shortstop',
      'runner had error leading to their out',
    ])
  })

  it('drops empty fragments from doubled delimiters', () => {
    expect(splitClauses('single,, then, double')).toEqual(['single', 'double'])
  })

  it('does not split inside a word containing and', () => {
    expect(splitClauses('grand slam')).toEqual(['grand slam'])
  })

  it('returns an empty array for blank input', () => {
    expect(splitClauses('   ')).toEqual([])
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- voice.splitClauses`
Expected: FAIL — `Failed to resolve import "../voice/splitClauses"`

- [ ] **Step 3: Write the implementation**

```js
// src/voice/splitClauses.js
// Segments a compound utterance into single-play fragments.
// Pure. Does not normalize — downstream parsing needs to do that itself.

// Word delimiters are matched with word boundaries so "grand slam" and
// "sandy" survive intact. Longest phrases first.
const WORD_DELIMITERS = ['after that', 'and then', 'then', 'and']

const WORD_PATTERN = new RegExp(`\\b(?:${WORD_DELIMITERS.join('|')})\\b`, 'gi')

export function splitClauses(transcript) {
  if (!transcript) return []
  return String(transcript)
    .split(/[,;]/)
    .flatMap(part => part.split(WORD_PATTERN))
    .map(s => s.trim())
    .filter(Boolean)
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- voice.splitClauses`
Expected: PASS, 9 tests

- [ ] **Step 5: Commit**

```bash
git add src/voice/splitClauses.js src/tests/voice.splitClauses.test.js
git commit -m "feat(voice): add clause splitting for compound utterances"
```

---

### Task 3: parsePlay — count events and outcome codes

**Files:**
- Create: `src/voice/parsePlay.js`
- Test: `src/tests/voice.parsePlay.test.js`

**Interfaces:**
- Consumes: `normalize`, `OUTCOME_SYNONYMS`, `COUNT_SYNONYMS` from `vocabulary.js`
- Produces: `parsePlay(transcript, context) → ParseResult`

`ParseResult` success shape (fields added by later tasks default as shown):

```js
{
  ok: true,
  kind: 'count' | 'outcome',
  confidence: 'high' | 'low',
  count: 'ball' | 'strike' | 'foul' | null,
  play: {
    code: null, hitLocation: null, hitZone: null,
    putout: null, assist: null, putout2: null, assist2: null,
    doublePlay: false, triplePlay: false,
    sacRuns: 0, runnersScored: null,
  },
  unmatched: [],
  transcript: '<original>',
}
```

Failure shape: `{ ok: false, reason, detail, transcript }`.

`context` shape: `{ battingOrder, playerPositions, bases, outs, isOurBatting, batterType }`.

- [ ] **Step 1: Write the failing test**

```js
// src/tests/voice.parsePlay.test.js
import { describe, it, expect } from 'vitest'
import { parsePlay } from '../voice/parsePlay'

const ctx = {
  battingOrder: ['Emily', 'Beth', 'Sarah', 'Kim'],
  playerPositions: { Sarah: 'SS', Beth: '2B', Kim: '1B', Emily: 'LF' },
  bases: [false, false, false],
  outs: 0,
  isOurBatting: true,
  batterType: 'BBH',
}

describe('parsePlay — count events', () => {
  it('parses a bare strike', () => {
    const r = parsePlay('strike', ctx)
    expect(r.ok).toBe(true)
    expect(r.kind).toBe('count')
    expect(r.count).toBe('strike')
    expect(r.play.code).toBeNull()
  })

  it('parses a bare ball', () => {
    expect(parsePlay('ball', ctx).count).toBe('ball')
  })

  it('parses a foul', () => {
    expect(parsePlay('foul ball', ctx).count).toBe('foul')
  })

  it('prefers the outcome when a count word is part of a longer outcome phrase', () => {
    const r = parsePlay('ball four', ctx)
    expect(r.kind).toBe('outcome')
    expect(r.play.code).toBe('BB')
  })
})

describe('parsePlay — outcome codes', () => {
  const cases = [
    ['single', '1B'], ['singled', '1B'], ['base hit', '1B'],
    ['double', '2B'], ['triple', '3B'],
    ['home run', 'HR'], ['grand slam', 'HR'], ['dinger', 'HR'],
    ['walk', 'BB'],
    ['strikeout', 'K'], ['struck out', 'K'], ['strike three', 'K'],
    ['fly out', 'F'], ['popped up', 'F'],
    ['ground out', 'G'], ['grounder', 'G'],
    ['error', 'E'], ['booted', 'E'],
    ['fielders choice', 'FC'], ["fielder's choice", 'FC'],
    ['sac fly', 'SAC'],
  ]
  for (const [phrase, code] of cases) {
    it(`maps "${phrase}" to ${code}`, () => {
      const r = parsePlay(phrase, ctx)
      expect(r.ok).toBe(true)
      expect(r.play.code).toBe(code)
    })
  }

  it('is case and punctuation insensitive', () => {
    expect(parsePlay('  HOME RUN!! ', ctx).play.code).toBe('HR')
  })

  it('preserves the original transcript verbatim', () => {
    expect(parsePlay('  HOME RUN!! ', ctx).transcript).toBe('  HOME RUN!! ')
  })

  it('fails with no_outcome when nothing matches', () => {
    const r = parsePlay('the weather is nice', ctx)
    expect(r.ok).toBe(false)
    expect(r.reason).toBe('no_outcome')
  })

  it('flags leftover words as unmatched and drops confidence', () => {
    const r = parsePlay('single blorp', ctx)
    expect(r.ok).toBe(true)
    expect(r.unmatched).toContain('blorp')
    expect(r.confidence).toBe('low')
  })

  it('reports high confidence for a clean match', () => {
    expect(parsePlay('single', ctx).confidence).toBe('high')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- voice.parsePlay`
Expected: FAIL — `Failed to resolve import "../voice/parsePlay"`

- [ ] **Step 3: Write the implementation**

```js
// src/voice/parsePlay.js
// Pure grammar parser: one spoken clause -> one structured play.
// No React, no storage, no network, no clock, no randomness.

import {
  normalize, OUTCOME_SYNONYMS, COUNT_SYNONYMS,
} from './vocabulary'

function emptyPlay() {
  return {
    code: null, hitLocation: null, hitZone: null,
    putout: null, assist: null, putout2: null, assist2: null,
    doublePlay: false, triplePlay: false,
    sacRuns: 0, runnersScored: null,
  }
}

// Flatten a synonym table into [phrase, key] pairs sorted longest-first, so
// "ball four" wins over "ball" and "ground out" wins over "out".
function phraseIndex(table) {
  return Object.entries(table)
    .flatMap(([key, phrases]) => phrases.map(p => [p, key]))
    .sort((a, b) => b[0].length - a[0].length)
}

const OUTCOME_INDEX = phraseIndex(OUTCOME_SYNONYMS)
const COUNT_INDEX = phraseIndex(COUNT_SYNONYMS)

// Consume the first matching phrase from `text`, returning the key and the
// remaining text with that phrase removed. Returns null when nothing matches.
function consume(text, index) {
  for (const [phrase, key] of index) {
    const re = new RegExp(`\\b${phrase}\\b`)
    if (re.test(text)) {
      return { key, rest: text.replace(re, ' ').replace(/\s+/g, ' ').trim() }
    }
  }
  return null
}

// Words that carry no meaning for the grammar and should not count as unmatched.
const FILLER = new Set([
  'a', 'an', 'the', 'to', 'at', 'by', 'into', 'in', 'on', 'it', 'was', 'is',
  'he', 'she', 'they', 'we', 'us', 'got', 'for', 'of', 'with', 'up', 'out',
])

export function parsePlay(transcript, context) {
  const text = normalize(transcript)
  if (!text) {
    return { ok: false, reason: 'no_outcome', detail: 'empty utterance', transcript }
  }

  const play = emptyPlay()
  let rest = text
  let kind = null
  let count = null

  // Outcomes are tried before counts so "ball four" resolves to BB, not a ball.
  const outcomeHit = consume(rest, OUTCOME_INDEX)
  if (outcomeHit) {
    play.code = outcomeHit.key
    rest = outcomeHit.rest
    kind = 'outcome'
  } else {
    const countHit = consume(rest, COUNT_INDEX)
    if (countHit) {
      count = countHit.key
      rest = countHit.rest
      kind = 'count'
    }
  }

  if (!kind) {
    return { ok: false, reason: 'no_outcome', detail: `no outcome or count in "${text}"`, transcript }
  }

  const unmatched = rest.split(' ').filter(w => w && !FILLER.has(w))

  return {
    ok: true,
    kind,
    confidence: unmatched.length === 0 ? 'high' : 'low',
    count,
    play,
    unmatched,
    transcript,
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- voice.parsePlay`
Expected: PASS, 29 tests

- [ ] **Step 5: Commit**

```bash
git add src/voice/parsePlay.js src/tests/voice.parsePlay.test.js
git commit -m "feat(voice): parse count events and outcome codes"
```

---

### Task 4: parsePlay — hit zones and centroids

**Files:**
- Modify: `src/voice/parsePlay.js`
- Test: `src/tests/voice.parsePlay.test.js` (append)

**Interfaces:**
- Consumes: `ZONE_SYNONYMS`, `ZONE_CENTROIDS` from Task 1; `parsePlay` from Task 3
- Produces: `play.hitZone` (position string) and `play.hitLocation` (`{x,y}` centroid) populated on outcome results

- [ ] **Step 1: Write the failing test**

Append to `src/tests/voice.parsePlay.test.js`:

```js
import { ZONE_CENTROIDS } from '../voice/vocabulary'

describe('parsePlay — hit zones', () => {
  it('maps right field to the RF zone and its centroid', () => {
    const r = parsePlay('single into right field', ctx)
    expect(r.play.hitZone).toBe('RF')
    expect(r.play.hitLocation).toEqual(ZONE_CENTROIDS.RF)
  })

  it('prefers left center over left', () => {
    expect(parsePlay('double to left center', ctx).play.hitZone).toBe('LC')
  })

  it('maps bare right to RF', () => {
    expect(parsePlay('single to right', ctx).play.hitZone).toBe('RF')
  })

  it('maps shortstop to SS', () => {
    expect(parsePlay('ground out to shortstop', ctx).play.hitZone).toBe('SS')
  })

  it('leaves location null when no zone is spoken', () => {
    const r = parsePlay('single', ctx)
    expect(r.play.hitZone).toBeNull()
    expect(r.play.hitLocation).toBeNull()
  })

  it('does not treat the zone word as unmatched', () => {
    const r = parsePlay('single into right field', ctx)
    expect(r.unmatched).toEqual([])
    expect(r.confidence).toBe('high')
  })

  it('does not assign a zone to a count event', () => {
    expect(parsePlay('strike', ctx).play.hitZone).toBeNull()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- voice.parsePlay`
Expected: FAIL — `expected null to be 'RF'`

- [ ] **Step 3: Write the implementation**

In `src/voice/parsePlay.js`, extend the vocabulary import and add the zone index:

```js
import {
  normalize, OUTCOME_SYNONYMS, COUNT_SYNONYMS,
  ZONE_SYNONYMS, ZONE_CENTROIDS,
} from './vocabulary'
```

Add below `const COUNT_INDEX = phraseIndex(COUNT_SYNONYMS)`:

```js
const ZONE_INDEX = phraseIndex(ZONE_SYNONYMS)
```

Then, in `parsePlay`, insert immediately after the `if (!kind) { ... }` guard:

```js
  // Zones only make sense for ball-in-play outcomes, never for counts.
  if (kind === 'outcome') {
    const zoneHit = consume(rest, ZONE_INDEX)
    if (zoneHit) {
      play.hitZone = zoneHit.key
      play.hitLocation = ZONE_CENTROIDS[zoneHit.key] ?? null
      rest = zoneHit.rest
    }
  }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- voice.parsePlay`
Expected: PASS, 36 tests

- [ ] **Step 5: Commit**

```bash
git add src/voice/parsePlay.js src/tests/voice.parsePlay.test.js
git commit -m "feat(voice): resolve spoken hit zones to field centroids"
```

---

### Task 5: parsePlay — fielder resolution and the "their" rule

**Files:**
- Modify: `src/voice/parsePlay.js`
- Test: `src/tests/voice.parsePlay.test.js` (append)

**Interfaces:**
- Consumes: `POSITION_NUMBERS` from Task 1; `context.playerPositions`, `context.battingOrder`
- Produces: `play.putout` / `play.assist` as resolved roster names; `resolveFielder(token, context) → string | null` exported for reuse

- [ ] **Step 1: Write the failing test**

Append to `src/tests/voice.parsePlay.test.js`:

```js
describe('parsePlay — fielder resolution', () => {
  it('resolves a position word to the rostered player', () => {
    expect(parsePlay('fly out caught by shortstop', ctx).play.putout).toBe('Sarah')
  })

  it('resolves an infield numeral to the rostered player', () => {
    expect(parsePlay('ground out to 6', ctx).play.putout).toBe('Sarah')
  })

  it('resolves a first name directly', () => {
    expect(parsePlay('fly out caught by Beth', ctx).play.putout).toBe('Beth')
  })

  it('prefers the position when a name collides with a position word', () => {
    const collide = { ...ctx, battingOrder: [...ctx.battingOrder, 'Short'],
                      playerPositions: { ...ctx.playerPositions, Short: 'RF' } }
    expect(parsePlay('ground out to short', collide).play.putout).toBe('Sarah')
  })

  it('records the outcome but no fielder credit when the play was theirs', () => {
    const r = parsePlay('caught by their shortstop', ctx)
    expect(r.ok).toBe(true)
    expect(r.play.code).toBe('F')
    expect(r.play.putout).toBeNull()
    expect(r.play.assist).toBeNull()
  })

  it('treats our as ours', () => {
    expect(parsePlay('fly out caught by our shortstop', ctx).play.putout).toBe('Sarah')
  })

  it('does not credit a fielder when nobody plays that position', () => {
    const thin = { ...ctx, playerPositions: { Emily: 'LF' } }
    const r = parsePlay('ground out to shortstop', thin)
    expect(r.ok).toBe(false)
    expect(r.reason).toBe('unknown_player')
  })

  it('does not treat numerals above 6 as fielders', () => {
    const r = parsePlay('ground out to 9', ctx)
    expect(r.play.putout).toBeNull()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- voice.parsePlay`
Expected: FAIL — `expected null to be 'Sarah'`

- [ ] **Step 3: Write the implementation**

Extend the import in `src/voice/parsePlay.js`:

```js
import {
  normalize, OUTCOME_SYNONYMS, COUNT_SYNONYMS,
  ZONE_SYNONYMS, ZONE_CENTROIDS, POSITION_NUMBERS,
} from './vocabulary'
```

Add these helpers above `parsePlay`:

```js
// Reverse of context.playerPositions: position -> player name.
function playerAtPosition(position, context) {
  const entries = Object.entries(context?.playerPositions || {})
  const hit = entries.find(([, pos]) => pos === position)
  return hit ? hit[0] : null
}

// Resolve one spoken token to a roster name.
// Order matters: position words and infield numerals win over first-name
// matches, so a player literally named "Short" never shadows the shortstop.
export function resolveFielder(token, context) {
  const t = normalize(token)
  if (!t) return null

  for (const [phrase, position] of ZONE_INDEX) {
    if (phrase === t) {
      const name = playerAtPosition(position, context)
      if (name) return name
    }
  }

  if (POSITION_NUMBERS[t]) {
    const name = playerAtPosition(POSITION_NUMBERS[t], context)
    if (name) return name
  }

  const order = context?.battingOrder || []
  const byFirstName = order.find(n => normalize(n.split(' ')[0]) === t)
  return byFirstName || null
}
```

> **AMENDED 2026-07-28 after Task 5 review — this supersedes the original
> snippet below.** As first written, this block applied fielder resolution and
> the `unknown_player` rejection to *every* outcome code, so
> `parsePlay('single into right field', ctx)` assigned a putout, and was
> rejected outright when RF was unfilled. A single is not an out. The human
> partner ruled:
>
> - Fielder credit is gated on `play.code` being one of **`F`, `G`, `FC`,
>   `SAC`, `E`** (`FIELDER_CREDIT_CODES`).
> - **`putout` means "fielder involved in the play"**, not strictly "recorded
>   the out" — that is why `E` is included. Every later task reading `putout`
>   must use this meaning.
> - All other codes (`1B`, `2B`, `3B`, `HR`, `BB`, `K`) still set `hitZone` and
>   `hitLocation` and still consume the zone phrase so it does not leak into
>   `unmatched`, but leave `putout` null and skip the `unknown_player` check.
> - The gate applies to the bare-first-name `else` branch too.
> - `isTheirs` suppression layers on top of the gate, unchanged.

In `parsePlay`, replace the zone block from Task 4 with this version, which also
handles possessives and fielder credit:

```js
  // Only these codes involve a fielder. `putout` means "fielder involved in
  // the play" — E is included because an error names the fielder who made it.
  const FIELDER_CREDIT_CODES = new Set(['F', 'G', 'FC', 'SAC', 'E'])

  // "their" suppresses fielder credit: opponents are not on our roster and
  // must never receive PO/A. "our" is explicit-ours and is simply consumed.
  const isTheirs = /\btheir\b/.test(rest)
  rest = rest.replace(/\b(their|our|its)\b/g, ' ').replace(/\s+/g, ' ').trim()

  if (kind === 'outcome') {
    const wantsFielder = FIELDER_CREDIT_CODES.has(play.code)
    const zoneHit = consume(rest, ZONE_INDEX)
    if (zoneHit) {
      play.hitZone = zoneHit.key
      play.hitLocation = ZONE_CENTROIDS[zoneHit.key] ?? null
      rest = zoneHit.rest

      if (wantsFielder && !isTheirs) {
        const name = playerAtPosition(zoneHit.key, context)
        if (!name) {
          return {
            ok: false, reason: 'unknown_player',
            detail: `nobody is playing ${zoneHit.key}`, transcript,
          }
        }
        play.putout = name
      }
    } else if (wantsFielder) {
      // No position word — try a bare first name, e.g. "fly out caught by Beth".
      for (const token of rest.split(' ')) {
        const name = resolveFielder(token, context)
        if (name) {
          if (!isTheirs) play.putout = name
          rest = rest.replace(new RegExp(`\\b${token}\\b`), ' ').replace(/\s+/g, ' ').trim()
          break
        }
      }
    }
  }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- voice.parsePlay`
Expected: PASS, 44 tests

- [ ] **Step 5: Commit**

```bash
git add src/voice/parsePlay.js src/tests/voice.parsePlay.test.js
git commit -m "feat(voice): resolve fielders and suppress credit for opponent plays"
```

---

### Task 6: parsePlay — modifiers, fielder chains, and runner counts

**Files:**
- Modify: `src/voice/parsePlay.js`
- Test: `src/tests/voice.parsePlay.test.js` (append)

**Interfaces:**
- Consumes: `MODIFIER_SYNONYMS` from Task 1; `resolveFielder` from Task 5
- Produces: `play.doublePlay`, `play.triplePlay`, `play.putout2`, `play.assist2`, `play.sacRuns`, `play.runnersScored`

Chain semantics: in an N-link chain each link is `assist → putout`, last fielder records the out. `6 4 3` becomes pair 1 `{assist: SS, putout: 2B}` and pair 2 `{assist: 2B, putout: 1B}`.

- [ ] **Step 1: Write the failing test**

Append to `src/tests/voice.parsePlay.test.js`:

```js
describe('parsePlay — modifiers and chains', () => {
  it('flags a double play', () => {
    expect(parsePlay('fielders choice turned two', ctx).play.doublePlay).toBe(true)
  })

  it('flags a triple play', () => {
    const r = parsePlay('triple play', ctx)
    expect(r.play.triplePlay).toBe(true)
    expect(r.play.code).not.toBe('3B')
  })

  it('assigns a two-link chain as assist then putout', () => {
    const r = parsePlay('ground out short to first', ctx)
    expect(r.play.assist).toBe('Sarah')
    expect(r.play.putout).toBe('Kim')
  })

  it('assigns a three-link numeric chain across both putout pairs', () => {
    const r = parsePlay('fielders choice turned two 6 4 3', ctx)
    expect(r.play.assist).toBe('Sarah')
    expect(r.play.putout).toBe('Beth')
    expect(r.play.assist2).toBe('Beth')
    expect(r.play.putout2).toBe('Kim')
    expect(r.play.doublePlay).toBe(true)
  })

  it('reads sac fly runner counts', () => {
    const onThird = { ...ctx, bases: [false, false, true] }
    expect(parsePlay('sac fly two tagged up', onThird).play.sacRuns).toBe(2)
  })

  it('reads an explicit run count', () => {
    const loaded = { ...ctx, bases: [true, true, true] }
    expect(parsePlay('single two runs scored', loaded).play.runnersScored).toBe(2)
  })

  it('leaves runnersScored null when advancement is not stated', () => {
    expect(parsePlay('single', ctx).play.runnersScored).toBeNull()
  })

  it('treats cleared the bases as three runs', () => {
    const loaded = { ...ctx, bases: [true, true, true] }
    expect(parsePlay('double cleared the bases', loaded).play.runnersScored).toBe(3)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- voice.parsePlay`
Expected: FAIL — `expected false to be true`

- [ ] **Step 3: Write the implementation**

Extend the import to include `MODIFIER_SYNONYMS`, then add above `parsePlay`:

```js
const MODIFIER_INDEX = phraseIndex(MODIFIER_SYNONYMS)

const NUMBER_WORDS = {
  one: 1, two: 2, three: 3, four: 4, five: 5,
  1: 1, 2: 2, 3: 3, 4: 4, 5: 5,
}

// Pull an explicit run count out of the clause. Returns null when unstated.
function readRunCount(text) {
  if (/\bcleared the bases\b/.test(text)) return 3
  const m = text.match(/\b(one|two|three|four|five|\d)\b(?=[^.]*\b(runs?|scored|tagged up)\b)/)
  if (!m) return null
  return NUMBER_WORDS[m[1]] ?? Number(m[1]) ?? null
}

// Collect an ordered fielder chain: "short to first", "6 4 3".
function readChain(text, context) {
  const chain = []
  for (const token of text.split(' ')) {
    const name = resolveFielder(token, context)
    if (name && !chain.includes(name)) chain.push(name)
  }
  return chain
}
```

In `parsePlay`, insert this block after the fielder/zone block and before the
`unmatched` calculation:

```js
  if (kind === 'outcome') {
    const modHit = consume(rest, MODIFIER_INDEX)
    if (modHit) {
      play[modHit.key] = true
      rest = modHit.rest
    }

    const runs = readRunCount(rest)
    if (runs !== null) {
      if (play.code === 'SAC') play.sacRuns = runs
      else play.runnersScored = runs
      rest = rest.replace(/\b(one|two|three|four|five|\d)\b/, ' ')
                 .replace(/\b(runs?|scored|tagged up|cleared the bases)\b/g, ' ')
                 .replace(/\s+/g, ' ').trim()
    }

    // A chain overrides the single-fielder assignment from the zone block.
    const chain = readChain(rest, context)
    if (!isTheirs && chain.length >= 2) {
      play.assist = chain[0]
      play.putout = chain[1]
      if (chain.length >= 3) {
        play.assist2 = chain[1]
        play.putout2 = chain[2]
      }
      for (const name of chain) {
        const first = normalize(name.split(' ')[0])
        rest = rest.replace(new RegExp(`\\b${first}\\b`), ' ')
      }
      rest = rest.replace(/\b[1-6]\b/g, ' ').replace(/\s+/g, ' ').trim()
    }
  }
```

Because `triple play` must not be read as a `3B`, move the modifier check ahead
of the outcome check by consuming `triple play` first. Add immediately after
`let rest = text`:

```js
  // "triple play" must not be swallowed by the "triple" outcome synonym.
  if (/\btriple play\b/.test(rest)) {
    play.triplePlay = true
    rest = rest.replace(/\btriple play\b/, ' ').replace(/\s+/g, ' ').trim()
    if (!rest) {
      return {
        ok: true, kind: 'outcome', confidence: 'high', count: null,
        play: { ...play, code: 'FC' }, unmatched: [], transcript,
      }
    }
  }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- voice.parsePlay`
Expected: PASS, 52 tests

- [ ] **Step 5: Commit**

```bash
git add src/voice/parsePlay.js src/tests/voice.parsePlay.test.js
git commit -m "feat(voice): parse play modifiers, fielder chains, and run counts"
```

---

### Task 7: parsePlay — state validation

**Files:**
- Modify: `src/voice/parsePlay.js`
- Test: `src/tests/voice.parsePlay.test.js` (append)

**Interfaces:**
- Consumes: `context.bases`, `context.batterType`
- Produces: `ok: false` results with `reason: 'impossible_state'`

- [ ] **Step 1: Write the failing test**

Append to `src/tests/voice.parsePlay.test.js`:

```js
describe('parsePlay — state validation', () => {
  it('rejects runners scoring with empty bases', () => {
    const r = parsePlay('single two runs scored', ctx)
    expect(r.ok).toBe(false)
    expect(r.reason).toBe('impossible_state')
    expect(r.detail).toMatch(/bases/i)
  })

  it('allows a home run to score with empty bases', () => {
    const r = parsePlay('home run one run scored', ctx)
    expect(r.ok).toBe(true)
  })

  it('rejects more runners scoring than are on base', () => {
    const oneOn = { ...ctx, bases: [true, false, false] }
    const r = parsePlay('single three runs scored', oneOn)
    expect(r.ok).toBe(false)
    expect(r.reason).toBe('impossible_state')
  })

  it('rejects a sac fly with nobody on base', () => {
    const r = parsePlay('sac fly one tagged up', ctx)
    expect(r.ok).toBe(false)
    expect(r.reason).toBe('impossible_state')
  })

  it('accepts a sac fly with a runner on third', () => {
    const onThird = { ...ctx, bases: [false, false, true] }
    expect(parsePlay('sac fly one tagged up', onThird).ok).toBe(true)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- voice.parsePlay`
Expected: FAIL — `expected true to be false`

- [ ] **Step 3: Write the implementation**

In `src/voice/parsePlay.js`, add above the final `return`:

```js
  // A home run scores the batter, so it can produce a run with empty bases.
  // Every other code needs actual runners to bring home.
  const runnersOn = (context?.bases || []).filter(Boolean).length
  const claimedRuns = play.code === 'SAC' ? play.sacRuns : (play.runnersScored ?? 0)
  if (claimedRuns > 0 && play.code !== 'HR') {
    if (runnersOn === 0) {
      return {
        ok: false, reason: 'impossible_state',
        detail: `${claimedRuns} runner(s) scored but the bases are empty`, transcript,
      }
    }
    if (claimedRuns > runnersOn) {
      return {
        ok: false, reason: 'impossible_state',
        detail: `${claimedRuns} runner(s) scored but only ${runnersOn} on base`, transcript,
      }
    }
  }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- voice.parsePlay`
Expected: PASS, 57 tests

- [ ] **Step 5: Commit**

```bash
git add src/voice/parsePlay.js src/tests/voice.parsePlay.test.js
git commit -m "feat(voice): reject plays that contradict current base state"
```

---

### Task 8: parsePlay — Tier 3 baserunning and corrections

**Files:**
- Modify: `src/voice/vocabulary.js`
- Modify: `src/voice/parsePlay.js`
- Test: `src/tests/voice.parsePlay.test.js` (append)

**Interfaces:**
- Consumes: `parsePlay` from Tasks 3–7
- Produces: `ACTION_SYNONYMS` in `vocabulary.js`; `kind: 'action'` results carrying `action` and, for `runnerOut`, `play.putout` / `play.assist`

These map to `TrackerPage` functions but **do not call them** — Phase 1 only parses. Wiring happens in Phase 4.

| `action` | Spoken | Future target |
|---|---|---|
| `runnerOut` | caught stealing, picked off, thrown out stealing | `recordBattingRunnerOut` / `recordFieldingRunnerOut` |
| `stolenBase` | stolen base, stole second, swiped a bag | stolen-base tracking |
| `undo` | scratch that, undo, take that back | `undo` |
| `rbiFix` | make that two rbi | `updateLastAtBatRbi` |

- [ ] **Step 1: Write the failing test**

Append to `src/tests/voice.parsePlay.test.js`:

```js
describe('parsePlay — Tier 3 actions', () => {
  it('parses caught stealing as a runner out', () => {
    const r = parsePlay('caught stealing', ctx)
    expect(r.ok).toBe(true)
    expect(r.kind).toBe('action')
    expect(r.action).toBe('runnerOut')
  })

  it('parses picked off as a runner out', () => {
    expect(parsePlay('picked off', ctx).action).toBe('runnerOut')
  })

  it('credits the fielder on a runner out', () => {
    const r = parsePlay('caught stealing short to second', ctx)
    expect(r.play.assist).toBe('Sarah')
    expect(r.play.putout).toBe('Beth')
  })

  it('credits no fielder when the runner out was theirs', () => {
    const r = parsePlay('their runner caught stealing', ctx)
    expect(r.action).toBe('runnerOut')
    expect(r.play.putout).toBeNull()
  })

  it('parses a stolen base', () => {
    expect(parsePlay('stolen base', ctx).action).toBe('stolenBase')
  })

  it('parses undo phrases', () => {
    expect(parsePlay('scratch that', ctx).action).toBe('undo')
    expect(parsePlay('undo', ctx).action).toBe('undo')
  })

  it('parses an rbi correction with its count', () => {
    const r = parsePlay('make that two rbi', ctx)
    expect(r.action).toBe('rbiFix')
    expect(r.play.runnersScored).toBe(2)
  })

  it('leaves action null on ordinary outcomes', () => {
    expect(parsePlay('single', ctx).action).toBeNull()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- voice.parsePlay`
Expected: FAIL — `expected undefined to be 'runnerOut'`

- [ ] **Step 3: Write the implementation**

Add to `src/voice/vocabulary.js`:

```js
// Tier 3: actions that are not at-bat outcomes. Phase 1 parses these only;
// wiring them to TrackerPage happens in Phase 4.
export const ACTION_SYNONYMS = {
  runnerOut:  ['caught stealing', 'picked off', 'thrown out stealing', 'runner out'],
  stolenBase: ['stolen base', 'stole second', 'stole third', 'swiped a bag'],
  undo:       ['scratch that', 'undo', 'take that back', 'ignore that'],
  rbiFix:     ['make that', 'correct that to'],
}
```

In `src/voice/parsePlay.js`, add `ACTION_SYNONYMS` to the vocabulary import and
add the index beside the others:

```js
const ACTION_INDEX = phraseIndex(ACTION_SYNONYMS)
```

Set `action` to `null` in the default return and in every early return. Then, in
`parsePlay`, insert an action check **before** the outcome check — `caught
stealing` must not be swallowed by the `caught` synonym for `F`:

```js
  // Tier 3 actions are tried first: "caught stealing" must not be read as a
  // flyout via the "caught" synonym.
  const actionHit = consume(rest, ACTION_INDEX)
  if (actionHit) {
    action = actionHit.key
    rest = actionHit.rest
    kind = 'action'

    const runs = readRunCount(`${rest} runs`)
    if (action === 'rbiFix' && runs !== null) play.runnersScored = runs

    if (action === 'runnerOut' && !isTheirsIn(text)) {
      const chain = readChain(rest, context)
      if (chain.length >= 2) { play.assist = chain[0]; play.putout = chain[1] }
      else if (chain.length === 1) { play.putout = chain[0] }
    }
  }
```

Guard the existing outcome branch so it only runs when no action matched, by
changing `const outcomeHit = consume(rest, OUTCOME_INDEX)` to:

```js
  const outcomeHit = kind ? null : consume(rest, OUTCOME_INDEX)
```

Add this helper above `parsePlay`, since the possessive check now needs to run
before the existing `isTheirs` line:

```js
function isTheirsIn(text) {
  return /\btheir\b/.test(text)
}
```

Include `action` in the success return:

```js
    ok: true,
    kind,
    action,
    confidence: unmatched.length === 0 ? 'high' : 'low',
```

Add `'rbi', 'that', 'make', 'runner', 'stealing', 'base'` to the `FILLER` set so
these do not register as unmatched noise.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- voice.parsePlay`
Expected: PASS, 65 tests

- [ ] **Step 5: Commit**

```bash
git add src/voice/vocabulary.js src/voice/parsePlay.js src/tests/voice.parsePlay.test.js
git commit -m "feat(voice): parse baserunning actions and corrections"
```

---

### Task 9: parseUtterance — compose clauses into an event list

**Files:**
- Modify: `src/voice/parsePlay.js`
- Test: `src/tests/voice.parseUtterance.test.js`

**Interfaces:**
- Consumes: `splitClauses` from Task 2; `parsePlay` from Tasks 3–8
- Produces: `parseUtterance(transcript, context, resolver = parsePlay) → { ok, events, transcript }` where `events` is an ordered array of `ParseResult` objects

The `resolver` parameter is the swappable-parser seam required by the spec's "keeping the fine-tuned-model path open" section. It defaults to `parsePlay` and needs no other implementation now; it also makes `parseUtterance` testable in isolation from the grammar.

Merge rule: when an outcome event directly follows another outcome event, the later `code` wins and the earlier event's `hitLocation` / `hitZone` carry forward. Refinement reaches back exactly one event, never further. A failed clause does not discard the rest.

- [ ] **Step 1: Write the failing test**

```js
// src/tests/voice.parseUtterance.test.js
import { describe, it, expect } from 'vitest'
import { parseUtterance } from '../voice/parsePlay'

const ctx = {
  battingOrder: ['Emily', 'Beth', 'Sarah', 'Kim'],
  playerPositions: { Sarah: 'SS', Beth: '2B', Kim: '1B', Emily: 'LF' },
  bases: [false, false, false],
  outs: 0,
  isOurBatting: true,
  batterType: 'BBH',
}

describe('parseUtterance', () => {
  it('returns one event for a single clause', () => {
    const r = parseUtterance('single', ctx)
    expect(r.ok).toBe(true)
    expect(r.events).toHaveLength(1)
    expect(r.events[0].play.code).toBe('1B')
  })

  it('returns ordered events for a compound utterance', () => {
    const r = parseUtterance('strike, ball, single', ctx)
    expect(r.events.map(e => e.count ?? e.play.code)).toEqual(['strike', 'ball', '1B'])
  })

  it('lets a later outcome refine the one immediately before it', () => {
    const r = parseUtterance('hit into right field, caught by their shortstop', ctx)
    const outcomes = r.events.filter(e => e.kind === 'outcome')
    expect(outcomes).toHaveLength(1)
    expect(outcomes[0].play.code).toBe('F')
    expect(outcomes[0].play.hitZone).toBe('RF')
    expect(outcomes[0].play.putout).toBeNull()
  })

  it('does not reach back more than one event when refining', () => {
    const r = parseUtterance('single, strike, double', ctx)
    const codes = r.events.filter(e => e.kind === 'outcome').map(e => e.play.code)
    expect(codes).toEqual(['1B', '2B'])
  })

  it('keeps good clauses when one clause fails to parse', () => {
    const r = parseUtterance('single, blah blah nonsense, strike', ctx)
    expect(r.ok).toBe(true)
    expect(r.events.filter(e => e.ok)).toHaveLength(2)
    expect(r.events.filter(e => !e.ok)).toHaveLength(1)
    expect(r.events.find(e => !e.ok).reason).toBe('no_outcome')
  })

  it('reports ok false only when every clause fails', () => {
    const r = parseUtterance('nonsense here, more nonsense', ctx)
    expect(r.ok).toBe(false)
  })

  it('preserves the raw transcript for the corpus', () => {
    const raw = 'Single, then STRIKE!'
    expect(parseUtterance(raw, ctx).transcript).toBe(raw)
  })

  it('returns no events for blank input', () => {
    const r = parseUtterance('   ', ctx)
    expect(r.ok).toBe(false)
    expect(r.events).toEqual([])
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- voice.parseUtterance`
Expected: FAIL — `parseUtterance is not a function`

- [ ] **Step 3: Write the implementation**

Add to the top of `src/voice/parsePlay.js`:

```js
import { splitClauses } from './splitClauses'
```

Add at the end of the file:

```js
// Parse a possibly-compound utterance into an ordered event list.
// A clause that fails to parse is retained as a failed event rather than
// discarding the whole utterance.
export function parseUtterance(transcript, context, resolver = parsePlay) {
  const clauses = splitClauses(transcript)
  const events = []

  for (const clause of clauses) {
    const result = resolver(clause, context)

    // Refinement: an outcome directly following another outcome replaces it,
    // inheriting the earlier location. Reaches back exactly one event.
    const prev = events[events.length - 1]
    if (result.ok && result.kind === 'outcome' && prev?.ok && prev.kind === 'outcome') {
      events[events.length - 1] = {
        ...result,
        play: {
          ...result.play,
          hitZone: result.play.hitZone ?? prev.play.hitZone,
          hitLocation: result.play.hitLocation ?? prev.play.hitLocation,
        },
      }
      continue
    }

    events.push(result)
  }

  return { ok: events.some(e => e.ok), events, transcript }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- voice.parseUtterance`
Expected: PASS, 8 tests

- [ ] **Step 5: Commit**

```bash
git add src/voice/parsePlay.js src/tests/voice.parseUtterance.test.js
git commit -m "feat(voice): compose clauses into ordered event lists"
```

---

### Task 10: Reversible grammar — synthetic pair generation

**Files:**
- Create: `src/voice/generate.js`
- Test: `src/tests/voice.generate.test.js`

**Interfaces:**
- Consumes: `OUTCOME_SYNONYMS`, `ZONE_SYNONYMS` from Task 1; `parsePlay` from Tasks 3–8
- Produces: `generatePairs() → Array<{ utterance, expected }>` where `expected` is `{ code, hitZone }`. Takes no arguments — it walks the vocabulary, not a roster.

This is a test oracle now and the bulk training-data pipeline if a model is ever trained (spec Phase 5). It must stay deterministic — no randomness — so the test suite is reproducible.

- [ ] **Step 1: Write the failing test**

```js
// src/tests/voice.generate.test.js
import { describe, it, expect } from 'vitest'
import { generatePairs } from '../voice/generate'
import { parsePlay } from '../voice/parsePlay'

const ctx = {
  battingOrder: ['Emily', 'Beth', 'Sarah', 'Kim'],
  playerPositions: {
    Sarah: 'SS', Beth: '2B', Kim: '1B', Emily: 'LF',
    Ada: 'P', Bo: 'C', Cy: '3B', Di: 'LC', Eve: 'RC', Fay: 'RF', Gus: 'EF',
  },
  bases: [false, false, false],
  outs: 0,
  isOurBatting: true,
  batterType: 'BBH',
}

describe('generatePairs', () => {
  it('is deterministic across calls', () => {
    expect(generatePairs()).toEqual(generatePairs())
  })

  it('produces a substantial number of pairs', () => {
    expect(generatePairs().length).toBeGreaterThan(100)
  })

  it('round-trips every generated pair through parsePlay', () => {
    const failures = []
    for (const { utterance, expected } of generatePairs()) {
      const r = parsePlay(utterance, ctx)
      if (!r.ok || r.play.code !== expected.code || r.play.hitZone !== expected.hitZone) {
        failures.push({ utterance, expected, got: r.ok ? r.play : r.reason })
      }
    }
    expect(failures).toEqual([])
  })

  it('stores the utterance as a plain string', () => {
    for (const { utterance } of generatePairs()) {
      expect(typeof utterance).toBe('string')
      expect(utterance.length).toBeGreaterThan(0)
    }
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- voice.generate`
Expected: FAIL — `Failed to resolve import "../voice/generate"`

- [ ] **Step 3: Write the implementation**

```js
// src/voice/generate.js
// Walks the vocabulary space and emits deterministic (utterance, play) pairs.
// Used now as a property-based test oracle for parsePlay; the same output is
// the bulk training-data pipeline if a local model is ever fine-tuned.

import { OUTCOME_SYNONYMS, ZONE_SYNONYMS } from './vocabulary'

// Outcomes that can sensibly carry a hit location.
const BALL_IN_PLAY = ['1B', '2B', '3B', 'HR', 'F', 'G', 'E', 'FC', 'SAC']

export function generatePairs() {
  const pairs = []

  for (const [code, phrases] of Object.entries(OUTCOME_SYNONYMS)) {
    for (const phrase of phrases) {
      pairs.push({ utterance: phrase, expected: { code, hitZone: null } })

      if (!BALL_IN_PLAY.includes(code)) continue

      for (const [zone, zonePhrases] of Object.entries(ZONE_SYNONYMS)) {
        // One representative zone phrase per zone keeps the set to a size that
        // runs fast while still covering every code x zone combination.
        pairs.push({
          utterance: `${phrase} to ${zonePhrases[0]}`,
          expected: { code, hitZone: zone },
        })
      }
    }
  }

  return pairs
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- voice.generate`
Expected: PASS, 4 tests

If the round-trip test reports failures, they are genuine grammar bugs — fix
`parsePlay` or the offending synonym in `vocabulary.js`, do not weaken the test.

- [ ] **Step 5: Commit**

```bash
git add src/voice/generate.js src/tests/voice.generate.test.js
git commit -m "feat(voice): add reversible grammar generator as parser test oracle"
```

---

### Task 11: Corpus fixture and corpus-driven test

**Files:**
- Create: `src/tests/fixtures/voice-corpus.json`
- Create: `src/tests/voice.corpus.test.js`

**Interfaces:**
- Consumes: `parseUtterance` from Task 9
- Produces: the corpus file format that `VoiceLabPage` (Task 13) appends to

Corpus entry format — `utterance` is stored **verbatim**, per the Global Constraints:

```json
{
  "utterance": "single into right field, second scored",
  "context": { "bases": [false, true, false], "outs": 1 },
  "expected": { "codes": ["1B"], "counts": [], "hitZones": ["RF"] }
}
```

- [ ] **Step 1: Write the failing test**

```js
// src/tests/voice.corpus.test.js
import { describe, it, expect } from 'vitest'
import corpus from './fixtures/voice-corpus.json'
import { parseUtterance } from '../voice/parsePlay'

const BASE_CONTEXT = {
  battingOrder: ['Emily', 'Beth', 'Sarah', 'Kim'],
  playerPositions: { Sarah: 'SS', Beth: '2B', Kim: '1B', Emily: 'LF' },
  bases: [false, false, false],
  outs: 0,
  isOurBatting: true,
  batterType: 'BBH',
}

describe('voice corpus', () => {
  it('is a non-empty array', () => {
    expect(Array.isArray(corpus)).toBe(true)
    expect(corpus.length).toBeGreaterThan(0)
  })

  it('stores the raw utterance verbatim on every entry', () => {
    for (const entry of corpus) {
      expect(typeof entry.utterance).toBe('string')
      expect(entry.utterance.trim().length).toBeGreaterThan(0)
    }
  })

  for (const entry of corpus) {
    it(`parses: ${entry.utterance}`, () => {
      const context = { ...BASE_CONTEXT, ...(entry.context || {}) }
      const result = parseUtterance(entry.utterance, context)
      const ok = result.events.filter(e => e.ok)

      expect(ok.filter(e => e.kind === 'outcome').map(e => e.play.code))
        .toEqual(entry.expected.codes)
      expect(ok.filter(e => e.kind === 'count').map(e => e.count))
        .toEqual(entry.expected.counts)
      expect(ok.filter(e => e.kind === 'outcome').map(e => e.play.hitZone))
        .toEqual(entry.expected.hitZones)
    })
  }
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- voice.corpus`
Expected: FAIL — cannot resolve `./fixtures/voice-corpus.json`

- [ ] **Step 3: Write the fixture**

```json
[
  {
    "utterance": "single",
    "context": {},
    "expected": { "codes": ["1B"], "counts": [], "hitZones": [null] }
  },
  {
    "utterance": "strike, ball, single into right field",
    "context": {},
    "expected": { "codes": ["1B"], "counts": ["strike", "ball"], "hitZones": ["RF"] }
  },
  {
    "utterance": "ground out to shortstop",
    "context": {},
    "expected": { "codes": ["G"], "counts": [], "hitZones": ["SS"] }
  },
  {
    "utterance": "fielders choice turned two 6 4 3",
    "context": { "bases": [true, false, false] },
    "expected": { "codes": ["FC"], "counts": [], "hitZones": [null] }
  },
  {
    "utterance": "home run",
    "context": {},
    "expected": { "codes": ["HR"], "counts": [], "hitZones": [null] }
  },
  {
    "utterance": "hit into right field, caught by their shortstop",
    "context": {},
    "expected": { "codes": ["F"], "counts": [], "hitZones": ["RF"] }
  },
  {
    "utterance": "sac fly two tagged up",
    "context": { "bases": [false, true, true] },
    "expected": { "codes": ["SAC"], "counts": [], "hitZones": [null] }
  },
  {
    "utterance": "walk",
    "context": {},
    "expected": { "codes": ["BB"], "counts": [], "hitZones": [null] }
  }
]
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- voice.corpus`
Expected: PASS, 10 tests

- [ ] **Step 5: Commit**

```bash
git add src/tests/fixtures/voice-corpus.json src/tests/voice.corpus.test.js
git commit -m "test(voice): add corpus fixture and corpus-driven parser suite"
```

---

### Task 12: PlayPreviewCard component

**Files:**
- Create: `src/components/PlayPreviewCard.jsx`
- Test: `src/tests/PlayPreviewCard.test.jsx`

**Interfaces:**
- Consumes: `parseUtterance` result shape from Task 9; `SoftballField` from `src/components/SoftballField.jsx`; `ZONE_CENTROIDS` from Task 1
- Produces: `<PlayPreviewCard result={...} onConfirm={fn} onReject={fn} />`

Props: `result` is a `parseUtterance` return value. `onConfirm` receives the array of successful events. `onReject` takes no arguments.

- [ ] **Step 1: Write the failing test**

```jsx
// src/tests/PlayPreviewCard.test.jsx
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PlayPreviewCard from '../components/PlayPreviewCard'
import { parseUtterance } from '../voice/parsePlay'

const ctx = {
  battingOrder: ['Emily', 'Beth', 'Sarah', 'Kim'],
  playerPositions: { Sarah: 'SS', Beth: '2B', Kim: '1B', Emily: 'LF' },
  bases: [false, false, false],
  outs: 0,
  isOurBatting: true,
  batterType: 'BBH',
}

describe('PlayPreviewCard', () => {
  it('shows the heard transcript', () => {
    render(<PlayPreviewCard result={parseUtterance('single', ctx)} onConfirm={() => {}} onReject={() => {}} />)
    expect(screen.getByText(/single/)).toBeInTheDocument()
  })

  it('lists one row per parsed event', () => {
    const result = parseUtterance('strike, ball, single into right field', ctx)
    render(<PlayPreviewCard result={result} onConfirm={() => {}} onReject={() => {}} />)
    expect(screen.getAllByTestId('preview-event')).toHaveLength(3)
  })

  it('shows the hit zone when present', () => {
    render(<PlayPreviewCard result={parseUtterance('single to right field', ctx)} onConfirm={() => {}} onReject={() => {}} />)
    expect(screen.getByText('RF')).toBeInTheDocument()
  })

  it('marks low confidence results', () => {
    render(<PlayPreviewCard result={parseUtterance('single blorp', ctx)} onConfirm={() => {}} onReject={() => {}} />)
    expect(screen.getByTestId('confidence-flag')).toHaveTextContent(/low/i)
  })

  it('shows failed clauses without hiding successful ones', () => {
    const result = parseUtterance('single, total nonsense', ctx)
    render(<PlayPreviewCard result={result} onConfirm={() => {}} onReject={() => {}} />)
    expect(screen.getByTestId('preview-error')).toBeInTheDocument()
    expect(screen.getAllByTestId('preview-event')).toHaveLength(1)
  })

  it('passes only successful events to onConfirm', async () => {
    const onConfirm = vi.fn()
    const result = parseUtterance('single, total nonsense', ctx)
    render(<PlayPreviewCard result={result} onConfirm={onConfirm} onReject={() => {}} />)
    await userEvent.click(screen.getByRole('button', { name: /confirm/i }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(onConfirm.mock.calls[0][0]).toHaveLength(1)
  })

  it('calls onReject when redo is pressed', async () => {
    const onReject = vi.fn()
    render(<PlayPreviewCard result={parseUtterance('single', ctx)} onConfirm={() => {}} onReject={onReject} />)
    await userEvent.click(screen.getByRole('button', { name: /redo/i }))
    expect(onReject).toHaveBeenCalledTimes(1)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- PlayPreviewCard`
Expected: FAIL — `Failed to resolve import "../components/PlayPreviewCard"`

- [ ] **Step 3: Write the implementation**

```jsx
// src/components/PlayPreviewCard.jsx
import { SoftballField } from './SoftballField'

// Renders a parseUtterance result for one-tap confirmation.
// Presentational only — it never applies anything to game state itself.
export default function PlayPreviewCard({ result, onConfirm, onReject }) {
  const events = result?.events || []
  const good = events.filter(e => e.ok)
  const bad = events.filter(e => !e.ok)
  const lowConfidence = good.some(e => e.confidence === 'low')

  // Reuse the spray-chart renderer to show where the ball went.
  const dots = good
    .filter(e => e.kind === 'outcome' && e.play.hitLocation)
    .map((e, i) => ({ id: i, outcome: e.play.code, hitLocation: e.play.hitLocation }))

  return (
    <div className="card p-4 space-y-3">
      <p className="text-xs text-gray-500">
        heard: <span className="italic">&ldquo;{result?.transcript}&rdquo;</span>
      </p>

      <div className="space-y-1">
        {good.map((e, i) => (
          <div key={i} data-testid="preview-event"
               className="flex items-center gap-2 text-sm bg-gray-50 rounded px-2 py-1">
            {e.kind === 'count' ? (
              <span className="font-bold uppercase">{e.count}</span>
            ) : (
              <>
                <span className="font-black">{e.play.code}</span>
                {e.play.hitZone && (
                  <span className="text-xs bg-blue-100 text-blue-700 font-semibold px-1.5 py-0.5 rounded">
                    {e.play.hitZone}
                  </span>
                )}
                {e.play.putout && <span className="text-xs text-gray-600">PO {e.play.putout}</span>}
                {e.play.assist && <span className="text-xs text-gray-600">A {e.play.assist}</span>}
                {e.play.doublePlay && <span className="text-xs font-bold text-red-600">DP</span>}
                {e.play.triplePlay && <span className="text-xs font-bold text-red-600">TP</span>}
              </>
            )}
          </div>
        ))}

        {bad.map((e, i) => (
          <div key={i} data-testid="preview-error"
               className="text-xs text-red-600 bg-red-50 rounded px-2 py-1">
            couldn&rsquo;t parse &ldquo;{e.transcript}&rdquo; — {e.reason}
          </div>
        ))}
      </div>

      {dots.length > 0 && <SoftballField atBats={dots} size={200} />}

      <div className="flex items-center justify-between">
        <span data-testid="confidence-flag"
              className={`text-xs font-semibold ${lowConfidence ? 'text-amber-600' : 'text-green-600'}`}>
          {lowConfidence ? 'low confidence' : 'high confidence'}
        </span>
      </div>

      <div className="flex gap-2">
        <button onClick={onReject} className="btn btn-ghost btn-md flex-1">✗ Redo</button>
        <button onClick={() => onConfirm(good)} className="btn btn-primary btn-md flex-1">✓ Confirm</button>
      </div>
    </div>
  )
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- PlayPreviewCard`
Expected: PASS, 7 tests

- [ ] **Step 5: Commit**

```bash
git add src/components/PlayPreviewCard.jsx src/tests/PlayPreviewCard.test.jsx
git commit -m "feat(voice): add PlayPreviewCard for one-tap play confirmation"
```

---

### Task 13: VoiceLabPage sandbox and navigation

**Files:**
- Create: `src/pages/VoiceLabPage.jsx`
- Modify: `src/App.jsx:15` (the `P` page enum) and its page-switch block
- Test: `src/tests/VoiceLabPage.test.jsx`

**Interfaces:**
- Consumes: `parseUtterance` (Task 9), `PlayPreviewCard` (Task 12), corpus fixture shape (Task 11)
- Produces: `<VoiceLabPage onBack={fn} />`

The page holds mock game state in React state only. Per the Global Constraints it must not read or write localStorage.

- [ ] **Step 1: Write the failing test**

```jsx
// src/tests/VoiceLabPage.test.jsx
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import VoiceLabPage from '../pages/VoiceLabPage'

beforeEach(() => localStorage.clear())

describe('VoiceLabPage', () => {
  it('parses typed input and shows a preview', async () => {
    render(<VoiceLabPage onBack={() => {}} />)
    await userEvent.type(screen.getByLabelText(/utterance/i), 'single to right field')
    await userEvent.click(screen.getByRole('button', { name: /^parse$/i }))
    expect(screen.getByText('1B')).toBeInTheDocument()
    expect(screen.getByText('RF')).toBeInTheDocument()
  })

  it('shows a parse failure without crashing', async () => {
    render(<VoiceLabPage onBack={() => {}} />)
    await userEvent.type(screen.getByLabelText(/utterance/i), 'total nonsense')
    await userEvent.click(screen.getByRole('button', { name: /^parse$/i }))
    expect(screen.getByTestId('preview-error')).toBeInTheDocument()
  })

  it('lets base state be toggled and affects validation', async () => {
    render(<VoiceLabPage onBack={() => {}} />)
    await userEvent.type(screen.getByLabelText(/utterance/i), 'single two runs scored')
    await userEvent.click(screen.getByRole('button', { name: /^parse$/i }))
    expect(screen.getByTestId('preview-error')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /toggle 2nd/i }))
    await userEvent.click(screen.getByRole('button', { name: /toggle 3rd/i }))
    await userEvent.click(screen.getByRole('button', { name: /^parse$/i }))
    expect(screen.queryByTestId('preview-error')).not.toBeInTheDocument()
  })

  it('writes nothing to localStorage', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    render(<VoiceLabPage onBack={() => {}} />)
    await userEvent.type(screen.getByLabelText(/utterance/i), 'single')
    await userEvent.click(screen.getByRole('button', { name: /^parse$/i }))
    expect(setItem).not.toHaveBeenCalled()
    setItem.mockRestore()
  })

  it('calls onBack when back is pressed', async () => {
    const onBack = vi.fn()
    render(<VoiceLabPage onBack={onBack} />)
    await userEvent.click(screen.getByRole('button', { name: /back/i }))
    expect(onBack).toHaveBeenCalledTimes(1)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- VoiceLabPage`
Expected: FAIL — `Failed to resolve import "../pages/VoiceLabPage"`

- [ ] **Step 3: Write the page**

```jsx
// src/pages/VoiceLabPage.jsx
import { useState } from 'react'
import { parseUtterance } from '../voice/parsePlay'
import PlayPreviewCard from '../components/PlayPreviewCard'

// Sandbox for developing and testing the voice grammar.
// Deliberately isolated: holds mock game state in React state only and never
// reads or writes localStorage, so it can never disturb a real game.
const MOCK_ORDER = ['Emily', 'Beth', 'Sarah', 'Kim']
const MOCK_POSITIONS = { Emily: 'LF', Beth: '2B', Sarah: 'SS', Kim: '1B' }
const BASE_LABELS = ['1st', '2nd', '3rd']

export default function VoiceLabPage({ onBack }) {
  const [text, setText] = useState('')
  const [bases, setBases] = useState([false, false, false])
  const [outs, setOuts] = useState(0)
  const [batterType, setBatterType] = useState('BBH')
  const [result, setResult] = useState(null)

  const context = {
    battingOrder: MOCK_ORDER,
    playerPositions: MOCK_POSITIONS,
    bases, outs,
    isOurBatting: true,
    batterType,
  }

  function toggleBase(i) {
    setBases(b => b.map((v, j) => (j === i ? !v : v)))
  }

  return (
    <div className="max-w-lg mx-auto p-4 pb-24 space-y-4">
      <div className="flex items-center gap-2">
        <button onClick={onBack} className="btn btn-ghost btn-sm">← Back</button>
        <h1 className="font-black text-lg">Voice Lab</h1>
      </div>

      <p className="text-xs text-gray-500">
        Sandbox for the dictation grammar. Nothing here touches a real game.
      </p>

      <div className="card p-3 space-y-2">
        <p className="text-xs font-bold uppercase tracking-wide text-gray-500">Mock state</p>
        <div className="flex gap-1">
          {BASE_LABELS.map((label, i) => (
            <button key={label} onClick={() => toggleBase(i)}
              aria-label={`toggle ${label}`}
              className={`btn btn-sm flex-1 ${bases[i] ? 'btn-primary' : 'btn-ghost'}`}>
              {label}
            </button>
          ))}
        </div>
        <div className="flex gap-1 items-center">
          <span className="text-xs text-gray-500">outs</span>
          {[0, 1, 2].map(n => (
            <button key={n} onClick={() => setOuts(n)}
              className={`btn btn-sm ${outs === n ? 'btn-primary' : 'btn-ghost'}`}>{n}</button>
          ))}
          <span className="text-xs text-gray-500 ml-2">batter</span>
          {['BBH', 'SBH'].map(t => (
            <button key={t} onClick={() => setBatterType(t)}
              className={`btn btn-sm ${batterType === t ? 'btn-primary' : 'btn-ghost'}`}>{t}</button>
          ))}
        </div>
      </div>

      <div className="card p-3 space-y-2">
        <label htmlFor="utterance" className="text-xs font-bold uppercase tracking-wide text-gray-500">
          Utterance
        </label>
        <textarea
          id="utterance" value={text} onChange={e => setText(e.target.value)}
          rows={2} placeholder="single into right field, second scored"
          className="w-full border rounded-lg p-2 text-sm"
        />
        <button onClick={() => setResult(parseUtterance(text, context))}
          className="btn btn-primary btn-md w-full">Parse</button>
      </div>

      {result && (
        <PlayPreviewCard
          result={result}
          onConfirm={() => setResult(null)}
          onReject={() => setResult(null)}
        />
      )}

      {result && (
        <details className="card p-3">
          <summary className="text-xs font-bold uppercase tracking-wide text-gray-500 cursor-pointer">
            Raw result
          </summary>
          <pre className="text-[10px] overflow-x-auto mt-2">{JSON.stringify(result, null, 2)}</pre>
        </details>
      )}
    </div>
  )
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- VoiceLabPage`
Expected: PASS, 5 tests

- [ ] **Step 5: Wire it into navigation**

In `src/App.jsx`, extend the page enum on line 15:

```js
const P = { HOME: 'home', ADMIN: 'admin', SETUP: 'setup', TRACKER: 'tracker', SCORESHEET: 'scoresheet', SUMMARY: 'summary', SEASON: 'season', VOICELAB: 'voicelab' }
```

Add the import alongside the other page imports at the top:

```js
import VoiceLabPage from './pages/VoiceLabPage'
```

Add a branch to the page-switch block, following the same pattern as the
existing `P.SEASON` branch:

```jsx
{page === P.VOICELAB && <VoiceLabPage onBack={() => setPage(P.ADMIN)} />}
```

`AdminPage` currently takes only `onBack` (`src/pages/AdminPage.jsx:419`), so add a
second prop rather than assuming an `onNav` exists. Change the signature:

```jsx
export default function AdminPage({ onBack, onOpenVoiceLab }) {
```

Add the entry button near the end of the page's settings list, following the
existing `card` button pattern used on `HomePage`:

```jsx
<button onClick={onOpenVoiceLab} className="card w-full text-left flex items-center gap-3 hover:bg-gray-50 transition-colors">
  <span className="text-2xl">🎤</span>
  <div>
    <p className="font-bold">Voice Lab</p>
    <p className="text-xs text-gray-500">Sandbox for testing play dictation · touches no game data</p>
  </div>
</button>
```

Then pass it from `src/App.jsx:326`:

```jsx
{page === P.ADMIN && <AdminPage onBack={() => setPage(P.HOME)} onOpenVoiceLab={() => setPage(P.VOICELAB)} />}
```

- [ ] **Step 6: Verify the whole suite and the build**

Run: `npm test`
Expected: PASS, all suites including the pre-existing ones

Run: `npm run build`
Expected: build completes with no errors

- [ ] **Step 7: Commit**

```bash
git add src/pages/VoiceLabPage.jsx src/tests/VoiceLabPage.test.jsx src/App.jsx src/pages/AdminPage.jsx
git commit -m "feat(voice): add Voice Lab sandbox page and Admin entry point"
```

---

## Done criteria

- `npm test` passes, including the pre-existing suites.
- `npm run build` succeeds.
- `src/pages/TrackerPage.jsx` is unmodified — verify with `git diff main --stat src/pages/TrackerPage.jsx` (expect empty output).
- Voice Lab is reachable from Admin, parses typed utterances, and writes nothing to localStorage.

## Deferred to later plans

Phase 3 (microphone adapter and word-error-rate measurement), Phase 4 (wiring into `TrackerPage` behind a per-game toggle), and Phase 5 (fine-tuned local model) are each out of scope here and get their own plans, per the spec.
