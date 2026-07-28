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
