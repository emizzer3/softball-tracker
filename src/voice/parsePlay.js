// src/voice/parsePlay.js
// Pure grammar parser: one spoken clause -> one structured play.
// No React, no storage, no network, no clock, no randomness.

import {
  normalize, OUTCOME_SYNONYMS, COUNT_SYNONYMS,
  ZONE_SYNONYMS, ZONE_CENTROIDS, POSITION_NUMBERS,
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
