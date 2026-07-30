// src/voice/parsePlay.js — parseUtterance: compose clauses into an ordered
// event list. Segmentation, not comprehension: splitClauses breaks a
// compound utterance into fragments, and each fragment is handed to the
// existing grammar (parsePlay by default) unmodified.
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

  // The brief's original fixture for this test was 'hit into right field,
  // caught by their shortstop' — the user's own spoken example. It was
  // substituted at the time because bare "hit" was not an outcome synonym, so
  // the first clause failed with no_outcome and never reached kind: 'outcome',
  // leaving the merge rule nothing to fire against. Both causes are now fixed
  // ("hit" is in OUTCOME_SYNONYMS; the merge rule keeps the earlier zone), and
  // the original fixture is restored as its own test below. This substitute
  // stays: it covers the complementary case where the refining clause has no
  // zone of its own and must inherit one.
  it('lets a later outcome refine the one immediately before it', () => {
    const r = parseUtterance('single to left field, caught', ctx)
    const outcomes = r.events.filter(e => e.kind === 'outcome')
    expect(outcomes).toHaveLength(1)
    expect(outcomes[0].play.code).toBe('F')
    expect(outcomes[0].play.hitZone).toBe('LF')
    expect(outcomes[0].play.putout).toBeNull()
  })

  // The example this whole feature was specified from, restored from the
  // original brief. It exercises counts, a hit zone, a code override across
  // clauses, and "their" suppressing fielder credit in one sentence.
  it('parses the original spoken example end to end', () => {
    const r = parseUtterance('strike, ball, hit into right field, caught by their shortstop', ctx)
    const outcomes = r.events.filter(e => e.kind === 'outcome')

    expect(r.events.filter(e => e.kind === 'count').map(e => e.count)).toEqual(['strike', 'ball'])
    expect(outcomes).toHaveLength(1)
    // Caught, so the flyout code overrides the single...
    expect(outcomes[0].play.code).toBe('F')
    // ...but the ball was hit to right field, not to the shortstop who caught it.
    expect(outcomes[0].play.hitZone).toBe('RF')
    // "their" shortstop is not on our roster and gets no putout.
    expect(outcomes[0].play.putout).toBeNull()
    expect(r.events.every(e => e.ok)).toBe(true)
  })

  // The merge rule's zone precedence, pinned. Under the original later-wins
  // rule every assertion in this block returned the SECOND zone; each one
  // fails if that rule is restored.
  describe('zone precedence across the clause boundary', () => {
    // The defect that motivated the rule: a comma is the only difference
    // between these two, and it used to be the only thing deciding where the
    // ball was recorded. In Phase 3 the recognizer inserts those commas, so
    // this pair must agree or nothing above it can trust a hit location.
    it('records the same hit zone with and without the comma', () => {
      const withComma = parseUtterance('fly ball to left, caught by second', ctx)
      const without = parseUtterance('fly ball to left caught by second', ctx)
      const zone = r => r.events.filter(e => e.kind === 'outcome')[0].play.hitZone

      expect(zone(withComma)).toBe('LF')
      expect(zone(without)).toBe('LF')
      expect(zone(withComma)).toBe(zone(without))
    })

    it('keeps the first zone when the refining clause names a fielder', () => {
      const r = parseUtterance('single to left, caught by second', ctx)
      const outcomes = r.events.filter(e => e.kind === 'outcome')
      expect(outcomes).toHaveLength(1)
      expect(outcomes[0].play.code).toBe('F')
      expect(outcomes[0].play.hitZone).toBe('LF')
      // The later clause still owns fielder credit — only the LOCATION is
      // inherited from the earlier clause.
      expect(outcomes[0].play.putout).toBe('Beth')
    })

    it('carries hitLocation with hitZone, not independently of it', () => {
      const r = parseUtterance('double to left center, caught by second', ctx)
      const play = r.events.filter(e => e.kind === 'outcome')[0].play
      expect(play.hitZone).toBe('LC')
      expect(play.hitLocation).toEqual({ x: 113, y: 113 })
    })

    // Earliest-wins must not mean "earliest event wins even when it has no
    // zone" — a refining clause is still the only source of location when the
    // first clause never named one.
    it('still fills in from the later clause when the first has no zone', () => {
      const r = parseUtterance('single, ground out to shortstop', ctx)
      const play = r.events.filter(e => e.kind === 'outcome')[0].play
      expect(play.code).toBe('G')
      expect(play.hitZone).toBe('SS')
    })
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

  it('accepts a swappable resolver in place of parsePlay', () => {
    const stubResolver = (clause) => ({
      ok: true,
      kind: 'outcome',
      action: null,
      confidence: 'high',
      count: null,
      play: { code: clause === 'x' ? '1B' : '2B', hitLocation: null, hitZone: null, putout: null },
      unmatched: [],
      transcript: clause,
    })
    const r = parseUtterance('x, y', ctx, stubResolver)
    // Both clauses are outcomes back to back, so the merge rule folds the
    // second into the first — this is exercising the seam, not comprehension,
    // so a single merged event with the later code is the correct result.
    expect(r.events).toHaveLength(1)
    expect(r.events[0].play.code).toBe('2B')
  })
})
