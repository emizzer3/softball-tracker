// src/voice/parsePlay.js
// Pure grammar parser: one spoken clause -> one structured play.
// No React, no storage, no network, no clock, no randomness.

import {
  normalize, OUTCOME_SYNONYMS, COUNT_SYNONYMS,
  ZONE_SYNONYMS, ZONE_CENTROIDS, POSITION_NUMBERS, MODIFIER_SYNONYMS,
} from './vocabulary'

// Codes where a fielder is part of the play. `play.putout` means "fielder
// involved", not strictly "recorded the out" — E is here because an error
// names the fielder who made it, even though the batter reaches base.
// Hits and walks never resolve a fielder: they keep hitZone/hitLocation for
// the spray chart and leave putout null.
const FIELDER_CREDIT_CODES = new Set(['F', 'G', 'FC', 'SAC', 'E'])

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
const ZONE_INDEX = phraseIndex(ZONE_SYNONYMS)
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
  return NUMBER_WORDS[m[1]] ?? Number(m[1])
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

export function parsePlay(transcript, context) {
  const text = normalize(transcript)
  if (!text) {
    return { ok: false, reason: 'no_outcome', detail: 'empty utterance', transcript }
  }

  const play = emptyPlay()
  let rest = text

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

  // "their" suppresses fielder credit: opponents are not on our roster and
  // must never receive PO/A. "our" is explicit-ours and is simply consumed.
  const isTheirs = /\btheir\b/.test(rest)
  rest = rest.replace(/\b(their|our|its)\b/g, ' ').replace(/\s+/g, ' ').trim()

  if (kind === 'outcome') {
    const wantsFielder = FIELDER_CREDIT_CODES.has(play.code)
    // Snapshot before zone/name resolution consumes tokens, so a chain like
    // "short to first" or "6 4 3" is still fully visible even after the
    // single-fielder logic below has already eaten one of its tokens.
    const preChainRest = rest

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
    // Read from the pre-zone snapshot, not `rest`: the zone/name block above
    // may have already consumed one chain token (e.g. a bare numeral) for its
    // own single-fielder guess, which would otherwise starve the chain.
    const chain = readChain(preChainRest, context)
    if (!isTheirs && chain.length >= 2) {
      // A chain is still fielder credit, same as the zone/bare-name paths
      // above: hits/walks/strikeouts must not receive assist/putout from it.
      // The phrase is still consumed from `rest` below regardless, so a
      // non-credit chain doesn't leak its tokens into `unmatched`.
      if (wantsFielder) {
        play.assist = chain[0]
        play.putout = chain[1]
        if (chain.length >= 3) {
          play.assist2 = chain[1]
          play.putout2 = chain[2]
        }
      }
      for (const name of chain) {
        const first = normalize(name.split(' ')[0])
        rest = rest.replace(new RegExp(`\\b${first}\\b`), ' ')
      }
      rest = rest.replace(/\b[1-6]\b/g, ' ').replace(/\s+/g, ' ').trim()
    }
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
