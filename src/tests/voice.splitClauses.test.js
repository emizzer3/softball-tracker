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
