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
