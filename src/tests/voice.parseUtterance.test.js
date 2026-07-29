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

  // NOTE: the brief's original fixture for this test was
  // 'hit into right field, caught by their shortstop'. Under the grammar as
  // it stands on disk, bare "hit" is not an outcome synonym (only "base hit"
  // / "got a hit" are — see OUTCOME_SYNONYMS in vocabulary.js), so that first
  // clause fails with no_outcome and never reaches kind: 'outcome'. The merge
  // rule only fires when the immediately-preceding event is itself a
  // successful outcome, so the brief's fixture cannot exercise refinement
  // as written — it was authored before later layers narrowed "hit" out of
  // the outcome vocabulary. Replaced with a fixture built from vocabulary
  // that actually exists today, exercising the same rule: an outcome with a
  // zone (a hit landing somewhere) followed by a bare fielding-outcome
  // clause with no zone of its own inherits the earlier location.
  it('lets a later outcome refine the one immediately before it', () => {
    const r = parseUtterance('single to left field, caught', ctx)
    const outcomes = r.events.filter(e => e.kind === 'outcome')
    expect(outcomes).toHaveLength(1)
    expect(outcomes[0].play.code).toBe('F')
    expect(outcomes[0].play.hitZone).toBe('LF')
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
