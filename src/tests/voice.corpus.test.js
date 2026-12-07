// src/tests/voice.corpus.test.js
//
// The corpus IS the test suite: each fixture entry is a real (or
// user-plausible) utterance, and this file is the oracle that runs every
// entry through parseUtterance and checks the result.
//
// generatePairs() (Task 10) is structurally blind to a missing synonym: it
// can only ever emit phrasings built from the vocabulary tables, so it can
// never notice that a real phrase like bare "hit" isn't in them. The corpus
// is the only mechanism that can discover the grammar is incomplete, which
// means it must be able to hold entries the parser currently gets WRONG
// without turning the suite red.
//
// Each entry carries a `status`:
//   - 'verified' (default when omitted): the parser is expected to produce
//     the correct structured result. `expected` is the correct answer.
//   - 'gap': a real utterance that the parser currently mishandles. Fixing
//     the vocabulary/grammar to make it pass is explicitly NOT this task's
//     job (see the entry's `note`) -- the entry instead pins down TODAY'S
//     actual (wrong) output. If the grammar later changes, this assertion
//     will fail, forcing a human to consciously update the fixture (and
//     flip status to 'verified') rather than the gap silently vanishing or
//     silently continuing to be wrong.
//
// This keeps known-failing entries visible and countable rather than
// skipped: they run every time, they show up as named tests, and the
// "known-failing entries are counted" test below fails loudly if one is
// added or removed without updating the count.
import { describe, it, expect } from 'vitest'
import corpus from './fixtures/voice-corpus.json'
import { reduceResult } from '../voice/reduceResult'
import { parseUtterance } from '../voice/parsePlay'

const BASE_CONTEXT = {
  battingOrder: ['Emily', 'Beth', 'Sarah', 'Kim'],
  playerPositions: { Sarah: 'SS', Beth: '2B', Kim: '1B', Emily: 'LF' },
  bases: [false, false, false],
  outs: 0,
  isOurBatting: true,
  batterType: 'BBH',
}

// Was 2. The bare-"hit" gap closed once "hit" entered OUTCOME_SYNONYMS and the
// merge rule stopped preferring the later clause's zone; its entry is now
// verified. This count is asserted, not observed, precisely so that closing a
// gap requires editing this line.
const KNOWN_FAILING_COUNT = 1

// Run one corpus entry through parseUtterance and reduce the result down to
// the shape `expected` is written in. The reduction itself lives in
// src/voice/reduceResult.js — the single source shared with the Voice Lab, so
// entries the sandbox emits cannot drift from what this asserts. See that file
// for the exact fields. Fields the fixture omits default to "nothing of that
// kind is expected" ([]) at the comparison site below.
function runEntry(entry) {
  const context = { ...BASE_CONTEXT, ...(entry.context || {}) }
  return reduceResult(parseUtterance(entry.utterance, context))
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

  it('every entry has a valid status and expected block', () => {
    for (const entry of corpus) {
      expect(['verified', 'gap']).toContain(entry.status ?? 'verified')
      expect(entry.expected).toBeTruthy()
    }
  })

  it('every gap entry explains itself with a note', () => {
    for (const entry of corpus.filter(e => e.status === 'gap')) {
      expect(typeof entry.note).toBe('string')
      expect(entry.note.trim().length).toBeGreaterThan(0)
    }
  })

  // This is the "known-failing entries are countable" guarantee: the count
  // is asserted, not merely observable, so adding or fixing a gap entry
  // requires a deliberate edit here rather than a silent drift.
  it(`tracks exactly ${KNOWN_FAILING_COUNT} known-failing (status: gap) entries`, () => {
    const gaps = corpus.filter(e => e.status === 'gap')
    expect(gaps.length).toBe(KNOWN_FAILING_COUNT)
  })

  for (const entry of corpus) {
    const label = entry.status === 'gap'
      ? `parses (KNOWN GAP): ${entry.utterance}`
      : `parses: ${entry.utterance}`

    it(label, () => {
      const actual = runEntry(entry)
      expect(actual.codes).toEqual(entry.expected.codes)
      expect(actual.counts).toEqual(entry.expected.counts)
      expect(actual.hitZones).toEqual(entry.expected.hitZones)
      expect(actual.actions).toEqual(entry.expected.actions ?? [])
      expect(actual.failures).toEqual(entry.expected.failures ?? [])
      expect(actual.unmatched).toEqual(entry.expected.unmatched ?? [])
      // Run accounting. Without these the corpus watches codes/zones/counts
      // stay identical while the number of runs recorded changes underneath.
      expect(actual.runnersScored).toEqual(entry.expected.runnersScored ?? [])
      expect(actual.sacRuns).toEqual(entry.expected.sacRuns ?? [])
    })
  }
})
