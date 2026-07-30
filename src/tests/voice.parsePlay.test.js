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

  it('records zone but no putout for a base hit even when fielder position is empty', () => {
    const r = parsePlay('single into right field', ctx)
    expect(r.ok).toBe(true)
    expect(r.play.code).toBe('1B')
    expect(r.play.hitZone).toBe('RF')
    expect(r.play.putout).toBeNull()
  })
})

describe('parsePlay — modifiers and chains', () => {
  it('flags a double play', () => {
    expect(parsePlay('fielders choice turned two', ctx).play.doublePlay).toBe(true)
  })

  it('flags a triple play', () => {
    const r = parsePlay('triple play', ctx)
    expect(r.play.triplePlay).toBe(true)
    expect(r.play.code).not.toBe('3B')
  })

  // The literal phrase "double play", which the test above never utters — it
  // reaches the flag through the 'turned two' synonym instead. That gap is
  // exactly how this survived: "double play" resolved on the shorter "double"
  // synonym and scored a DOUBLE, crediting the batter with a hit and losing
  // two outs, while a green test named "flags a double play" sat beside it.
  describe('the literal phrase "double play"', () => {
    it('never scores as a double', () => {
      const r = parsePlay('double play', ctx)
      expect(r.play.code).not.toBe('2B')
      expect(r.play.doublePlay).toBe(true)
    })

    it('falls through to FC when nothing else in the clause resolves', () => {
      const r = parsePlay('double play', ctx)
      expect(r.play.code).toBe('FC')
      expect(r.unmatched).toEqual([])
    })

    it('leaves a real outcome word in charge when one is present', () => {
      const r = parsePlay('ground out double play', ctx)
      expect(r.play.code).toBe('G')
      expect(r.play.doublePlay).toBe(true)
    })

    it('still resolves a chain alongside the flag', () => {
      const r = parsePlay('ground out double play 6 4 3', ctx)
      expect(r.play.code).toBe('G')
      expect(r.play.doublePlay).toBe(true)
      expect(r.play.assist).toBe('Sarah')
      expect(r.play.putout).toBe('Beth')
    })

    // A batter who hit into a double play is out, not on first. Bare "hit" is
    // a generic verb, and stripping "double play" removes the longer phrase
    // that would otherwise have outranked it.
    it('does not credit a hit to a batter who hit into one', () => {
      const r = parsePlay('hit into a double play', ctx)
      expect(r.play.code).toBe('FC')
      expect(r.play.doublePlay).toBe(true)
    })

    it('reads "grounded into a double play" as a groundout', () => {
      const r = parsePlay('grounded into a double play', ctx)
      expect(r.play.code).toBe('G')
      expect(r.play.doublePlay).toBe(true)
      expect(r.unmatched).toEqual([])
    })

    // The guard must not cost us real doubles.
    it.each(['double', 'doubled', 'two bagger', 'double to left center'])(
      'still scores %j as a double',
      utterance => {
        const r = parsePlay(utterance, ctx)
        expect(r.play.code).toBe('2B')
        expect(r.play.doublePlay).toBe(false)
      },
    )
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
    const onSecondAndThird = { ...ctx, bases: [false, true, true] }
    expect(parsePlay('sac fly two tagged up', onSecondAndThird).play.sacRuns).toBe(2)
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

  it('does not credit a fielder chain on a code outside FIELDER_CREDIT_CODES', () => {
    for (const phrase of ['single short to first', 'walk short to first', 'home run short to first']) {
      const r = parsePlay(phrase, ctx)
      expect(r.play.assist).toBeNull()
      expect(r.play.putout).toBeNull()
      expect(r.play.assist2).toBeNull()
      expect(r.play.putout2).toBeNull()
    }
  })

  it('still assigns a two-link chain for a ground out (credit code)', () => {
    const r = parsePlay('ground out short to first', ctx)
    expect(r.play.assist).toBe('Sarah')
    expect(r.play.putout).toBe('Kim')
  })

  it('still assigns a full three-link chain for a fielders choice (credit code)', () => {
    const r = parsePlay('fielders choice 6 4 3', ctx)
    expect(r.play.assist).toBe('Sarah')
    expect(r.play.putout).toBe('Beth')
    expect(r.play.assist2).toBe('Beth')
    expect(r.play.putout2).toBe('Kim')
  })
})

describe('parsePlay — run count precision and triple play fallthrough', () => {
  it('prefers the number nearest the keyword over a leftover chain digit', () => {
    // 6-4-3 forces the runner from first at second and retires the batter at
    // first, so the run has to come from a runner the chain never touches.
    const firstAndThird = { ...ctx, bases: [true, false, true] }
    const r = parsePlay('fielders choice 6 4 3 one run scored', firstAndThird)
    expect(r.play.runnersScored).toBe(1)
  })

  it('finds the number even with a word between it and the keyword', () => {
    const secondAndThird = { ...ctx, bases: [false, true, true] }
    const r = parsePlay('single two runners scored', secondAndThird)
    expect(r.play.runnersScored).toBe(2)
  })

  it('reads a singular sac fly runner count', () => {
    const onThird = { ...ctx, bases: [false, false, true] }
    expect(parsePlay('sac fly one tagged up', onThird).play.sacRuns).toBe(1)
  })

  it('leaves runnersScored null for a bare chain with no run keyword', () => {
    const r = parsePlay('fielders choice 6 4 3', ctx)
    expect(r.play.runnersScored).toBeNull()
  })

  it('parses a bare triple play with no elaboration', () => {
    const r = parsePlay('triple play', ctx)
    expect(r.ok).toBe(true)
    expect(r.play.code).toBe('FC')
    expect(r.play.triplePlay).toBe(true)
  })

  it('parses a triple play with a numeric chain and assigns the full chain', () => {
    const r = parsePlay('triple play 6 4 3', ctx)
    expect(r.ok).toBe(true)
    expect(r.play.code).toBe('FC')
    expect(r.play.triplePlay).toBe(true)
    expect(r.play.assist).toBe('Sarah')
    expect(r.play.putout).toBe('Beth')
    expect(r.play.assist2).toBe('Beth')
    expect(r.play.putout2).toBe('Kim')
  })

  it('parses a triple play elaborated with "unassisted"', () => {
    const r = parsePlay('triple play unassisted', ctx)
    expect(r.ok).toBe(true)
    expect(r.play.code).toBe('FC')
    expect(r.play.triplePlay).toBe(true)
  })
})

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

  it('accepts a grand slam scoring four with the bases loaded', () => {
    const loaded = { ...ctx, bases: [true, true, true] }
    const r = parsePlay('home run four runs scored', loaded)
    expect(r.ok).toBe(true)
    expect(r.play.runnersScored).toBe(4)
  })

  it('accepts a bases-loaded walk forcing in a run', () => {
    const loaded = { ...ctx, bases: [true, true, true] }
    expect(parsePlay('walk one run scored', loaded).ok).toBe(true)
  })
})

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

  it('does not read "caught stealing" as a flyout', () => {
    const r = parsePlay('caught stealing', ctx)
    expect(r.play.code).not.toBe('F')
    expect(r.play.code).toBeNull()
  })

  it('reports high confidence for a resolved digit-form runner-out chain', () => {
    const r = parsePlay('picked off 6 3', ctx)
    expect(r.play.assist).toBe('Sarah')
    expect(r.play.putout).toBe('Kim')
    expect(r.unmatched).toEqual([])
    expect(r.confidence).toBe('high')
  })

  it('reports high confidence for a resolved word-form runner-out chain', () => {
    const r = parsePlay('picked off short to first', ctx)
    expect(r.play.assist).toBe('Sarah')
    expect(r.play.putout).toBe('Kim')
    expect(r.unmatched).toEqual([])
    expect(r.confidence).toBe('high')
  })
})

// The hit location is the FIRST fielder named, not whichever zone phrase
// happens to be longest. Every utterance here contains TWO zone words — the
// case no single-zone test and no generated pair can reach, and the case a
// scorer speaking fielding names hits constantly.
describe('parsePlay — hit zone in multi-fielder utterances', () => {
  const full = {
    ...ctx,
    battingOrder: ['Ann', 'Bev', 'Cal', 'Dee', 'Eve', 'Fay', 'Gia'],
    playerPositions: { Ann: 'P', Bev: 'C', Cal: '1B', Dee: '2B', Eve: '3B', Fay: 'SS', Gia: 'LF' },
  }

  const cases = [
    ['ground out short to first',          'SS'],
    ['ground out shortstop to first base', 'SS'],
    ['ground out third to first',          '3B'],
    ['fly ball to left caught by second',  'LF'],
    ['error short to first',               'SS'],
  ]

  for (const [utterance, zone] of cases) {
    it(`locates "${utterance}" at ${zone}, the first fielder named`, () => {
      expect(parsePlay(utterance, full).play.hitZone).toBe(zone)
    })
  }

  it('still resolves a single-zone utterance unchanged', () => {
    expect(parsePlay('single into right field', ctx).play.hitZone).toBe('RF')
  })

  it('hands out a copy of the centroid, never the shared table object', () => {
    const a = parsePlay('single into right field', ctx).play.hitLocation
    const b = parsePlay('single into right field', ctx).play.hitLocation
    expect(a).toEqual(b)
    expect(a).not.toBe(b)
  })
})
