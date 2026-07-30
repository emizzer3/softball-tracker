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
