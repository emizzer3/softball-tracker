// src/voice/parsePlay.js
// Pure grammar parser: one spoken clause -> one structured play.
// No React, no storage, no network, no clock, no randomness.

import {
  normalize, OUTCOME_SYNONYMS, COUNT_SYNONYMS,
  ZONE_SYNONYMS, ZONE_CENTROIDS,
} from './vocabulary'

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

  // Zones only make sense for ball-in-play outcomes, never for counts.
  if (kind === 'outcome') {
    const zoneHit = consume(rest, ZONE_INDEX)
    if (zoneHit) {
      play.hitZone = zoneHit.key
      play.hitLocation = ZONE_CENTROIDS[zoneHit.key] ?? null
      rest = zoneHit.rest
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
