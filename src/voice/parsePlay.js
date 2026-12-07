// src/voice/parsePlay.js
// Pure grammar parser: one spoken clause -> one structured play.
// No React, no storage, no network, no clock, no randomness.

import {
  normalize, OUTCOME_SYNONYMS, COUNT_SYNONYMS,
  ZONE_SYNONYMS, ZONE_CENTROIDS, POSITION_NUMBERS, MODIFIER_SYNONYMS,
  ACTION_SYNONYMS,
} from './vocabulary'
import { splitClauses } from './splitClauses'

// Codes where a fielder is part of the play. `play.putout` means "fielder
// involved", not strictly "recorded the out" — E is here because an error
// names the fielder who made it, even though the batter reaches base.
// Hits and walks never resolve a fielder: they keep hitZone/hitLocation for
// the spray chart and leave putout null.
const FIELDER_CREDIT_CODES = new Set(['F', 'G', 'FC', 'SAC', 'E'])

// Codes that credit the batter with a hit. Used to catch the one combination
// the grammar can produce but the game cannot: a hit alongside a double or
// triple play flag.
const HIT_CODES = new Set(['1B', '2B', '3B', 'HR'])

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
const ACTION_INDEX = phraseIndex(ACTION_SYNONYMS)

const NUMBER_WORDS = {
  one: 1, two: 2, three: 3, four: 4, five: 5,
  1: 1, 2: 2, 3: 3, 4: 4, 5: 5,
}

// Pull an explicit run count out of the clause and strip the tokens that
// state it. Uses the number CLOSEST TO (immediately before) the run
// keyword — not simply the first number in the clause — because a chain
// digit spoken earlier (e.g. the "6" in "6 4 3 one run scored") is not the
// quantity and must not outrank the actual count word. A word may sit
// between the number and the keyword ("two runners scored"), so this is a
// nearest-preceding-number search, not an adjacency check.
// Returns { value: null, rest: text } when no run keyword is present, even
// if the clause has digits — a bare fielder chain has no run count.
function extractRunCount(text) {
  if (/\bcleared the bases\b/.test(text)) {
    return { value: 3, rest: text.replace(/\bcleared the bases\b/, ' ').replace(/\s+/g, ' ').trim() }
  }

  const keyword = text.match(/\b(?:runs?|scored|tagged up)\b/)
  if (!keyword) return { value: null, rest: text }

  const before = text.slice(0, keyword.index)
  const numbers = [...before.matchAll(/\b(one|two|three|four|five|\d)\b/g)]
  if (numbers.length === 0) return { value: null, rest: text }

  const last = numbers[numbers.length - 1]
  const value = NUMBER_WORDS[last[1]] ?? Number(last[1])
  const rest = (text.slice(0, last.index) + ' ' + text.slice(last.index + last[0].length))
    .replace(/\b(runs?|scored|tagged up)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  return { value, rest }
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
//
// Matching is longest-phrase-first (see phraseIndex), NOT leftmost — "ball
// four" must beat "ball" wherever each sits in the clause. That is right for
// every index where at most one phrase can appear, but wrong when a clause
// legitimately contains two: see consumeLeftmost.
function consume(text, index) {
  for (const [phrase, key] of index) {
    const re = new RegExp(`\\b${phrase}\\b`)
    if (re.test(text)) {
      return { key, rest: text.replace(re, ' ').replace(/\s+/g, ' ').trim() }
    }
  }
  return null
}

// Like consume, but picks the phrase appearing EARLIEST in the text, breaking
// ties by longest. Needed for zones, the one index where a single clause
// routinely names two: in "ground out short to first" the ball went to SHORT
// and first is only where the throw ended. Plain consume() would return
// whichever phrase is longer in the table, ignoring word order, and record the
// hit at the wrong place on the field.
function consumeLeftmost(text, index) {
  let best = null
  for (const [phrase, key] of index) {
    const re = new RegExp(`\\b${phrase}\\b`)
    const m = re.exec(text)
    if (!m) continue
    if (!best || m.index < best.at || (m.index === best.at && phrase.length > best.phrase.length)) {
      best = { key, phrase, at: m.index, re }
    }
  }
  if (!best) return null
  return {
    key: best.key,
    rest: text.replace(best.re, ' ').replace(/\s+/g, ' ').trim(),
  }
}

// Words that carry no meaning for the grammar and should not count as unmatched.
const FILLER = new Set([
  'a', 'an', 'the', 'to', 'at', 'by', 'into', 'in', 'on', 'it', 'was', 'is',
  'he', 'she', 'they', 'we', 'us', 'got', 'for', 'of', 'with', 'up', 'out',
  'rbi', 'that', 'make', 'runner', 'stealing', 'base',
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

  // Digits only, deliberately — POSITION_NUMBERS maps numerals ("6"), never
  // word forms ("six"). Word forms would make "three" ambiguous between a
  // 3B fielder and the quantity 3 in a run count: the same collision class
  // that extractRunCount's nearest-number-before-keyword search resolves.
  if (POSITION_NUMBERS[t]) {
    const name = playerAtPosition(POSITION_NUMBERS[t], context)
    if (name) return name
  }

  const order = context?.battingOrder || []
  const byFirstName = order.find(n => normalize(n.split(' ')[0]) === t)
  return byFirstName || null
}

// "their" on the raw (pre-strip) text — used by the Tier 3 action branch,
// which must decide fielder credit before the shared their/our/its strip
// below has run. Distinct from the `isTheirs` local used by the outcome
// pipeline, which reads the already-partially-consumed `rest`.
function isTheirsIn(text) {
  return /\btheir\b/.test(text)
}

export function parsePlay(transcript, context) {
  const text = normalize(transcript)
  if (!text) {
    return { ok: false, reason: 'no_outcome', detail: 'empty utterance', transcript, action: null }
  }

  const play = emptyPlay()
  let rest = text

  // "double play" / "triple play" must not be swallowed by the "double" and
  // "triple" outcome synonyms, which are shorter and share their opening word.
  // Strip the phrase and record the flag, then fall through: the rest of the
  // clause (a chain, "unassisted", nothing at all) still needs the normal
  // pipeline below to run. If nothing else in the clause resolves to an
  // outcome or count, a bare double/triple play defaults to FC (see the
  // fallback below).
  //
  // Both are handled here rather than by MODIFIER_INDEX because that index is
  // only consulted AFTER an outcome has been claimed — far too late, since the
  // damage is the outcome match itself. Untreated, "double play" scored as a
  // DOUBLE: a hit credited to the batter, and two outs lost. "turned two" and
  // "two for one" need no such rescue and stay in MODIFIER_SYNONYMS, because
  // they share no prefix with any outcome word.
  const PLAY_FLAGS = [['triple play', 'triplePlay'], ['double play', 'doublePlay']]
  for (const [phrase, flag] of PLAY_FLAGS) {
    const re = new RegExp(`\\b${phrase}\\b`)
    if (re.test(rest)) {
      play[flag] = true
      rest = rest.replace(re, ' ').replace(/\s+/g, ' ').trim()
    }
  }

  let kind = null
  let count = null
  let action = null

  // Tier 3 actions are tried first, before outcomes or counts: "caught
  // stealing" must not be read as a flyout via the "caught" synonym for F.
  const actionHit = consume(rest, ACTION_INDEX)
  if (actionHit) {
    action = actionHit.key
    rest = actionHit.rest
    kind = 'action'

    if (action === 'rbiFix') {
      // extractRunCount needs a runs/scored/tagged-up keyword to anchor its
      // nearest-preceding-number search; "rbi" alone isn't one, so append a
      // synthetic "runs" token to give it that anchor. Only adopt the
      // stripped rest when a count was actually found — otherwise leave
      // `rest` untouched rather than leaking the synthetic word into it.
      const { value: runs, rest: afterRuns } = extractRunCount(`${rest} runs`)
      if (runs !== null) {
        play.runnersScored = runs
        rest = afterRuns
      }
    }

    // Fielder credit on a runner-out action is gated solely by "their" on
    // the original text, not by FIELDER_CREDIT_CODES/wantsFielder below:
    // actions carry no play.code, so that outcome-only gate never applies
    // here. This is a parallel, action-specific credit gate, not a fourth
    // variant of the outcome credit gate.
    if (action === 'runnerOut' && !isTheirsIn(text)) {
      const chain = readChain(rest, context)
      if (chain.length >= 2) { play.assist = chain[0]; play.putout = chain[1] }
      else if (chain.length === 1) { play.putout = chain[0] }

      // Strip every token that resolved to a fielder, so a fully-resolved
      // chain reports confidence: 'high' and unmatched: [] rather than
      // leaking its own tokens as noise — this action branch has no later
      // pipeline step to do it, unlike the outcome-kind chain path below.
      // Filtered by the ORIGINAL token (not the resolved player's name,
      // as the outcome path's stripping does): that covers bare infield
      // digits ("6 3") the same way the outcome path's `\b[1-6]\b` strip
      // does, but also closes a gap the outcome path still has — a zone
      // word like "short" never matches its resolved first name ("sarah")
      // in `rest`, so word-form chains leak there. Filtering by the
      // original token sidesteps that name/word mismatch entirely.
      if (chain.length >= 1) {
        rest = rest.split(' ')
          .filter(token => !resolveFielder(token, context))
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim()
      }
    }
  }

  // Outcomes are tried before counts so "ball four" resolves to BB, not a
  // ball. Both are skipped once an action has already claimed `kind`, so
  // leftover words from an action phrase (e.g. a fielder chain) can never
  // be reinterpreted as an outcome or count.
  const outcomeHit = kind ? null : consume(rest, OUTCOME_INDEX)
  if (outcomeHit) {
    play.code = outcomeHit.key
    rest = outcomeHit.rest
    kind = 'outcome'
  } else if (!kind) {
    const countHit = consume(rest, COUNT_INDEX)
    if (countHit) {
      count = countHit.key
      rest = countHit.rest
      kind = 'count'
    }
  }

  // A double or triple play with nothing else recognizable in the clause (no
  // outcome word — "double play" alone, "triple play unassisted") defaults to
  // FC. Same ruling for both: the flag carries what actually happened, and FC
  // is the code the app already uses for a batter retired on a fielder's play.
  if (!kind && (play.triplePlay || play.doublePlay)) {
    kind = 'outcome'
    play.code = 'FC'
  }

  // A batter who hit into a double play did not get a hit. Stripping the flag
  // phrase above is what makes this check necessary: it removes the longer
  // phrase that would otherwise outrank a hit synonym, so "hit into a double
  // play" resolves on bare "hit" and lands on 1B. Downgrading to FC keeps the
  // flag (which records what happened) while refusing to credit a hit.
  //
  // Only the flags set by the strip above can reach this point; "turned two"
  // and "two for one" are matched later, in the modifier block, and share no
  // prefix with an outcome word — they never had the collision this repairs.
  if (kind === 'outcome' && HIT_CODES.has(play.code) && (play.triplePlay || play.doublePlay)) {
    play.code = 'FC'
  }

  if (!kind) {
    return { ok: false, reason: 'no_outcome', detail: `no outcome or count in "${text}"`, transcript, action }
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

    // Leftmost, not longest: the hit location is the FIRST fielder named.
    const zoneHit = consumeLeftmost(rest, ZONE_INDEX)
    if (zoneHit) {
      play.hitZone = zoneHit.key
      // Copy, never the shared ZONE_CENTROIDS object — every parse of a zone
      // would otherwise hand out the same instance, so one in-place write
      // corrupts the table for every later parse in the process.
      play.hitLocation = ZONE_CENTROIDS[zoneHit.key] ? { ...ZONE_CENTROIDS[zoneHit.key] } : null
      rest = zoneHit.rest

      if (wantsFielder && !isTheirs) {
        const name = playerAtPosition(zoneHit.key, context)
        if (!name) {
          return {
            ok: false, reason: 'unknown_player',
            detail: `nobody is playing ${zoneHit.key}`, transcript, action,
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

    const { value: runs, rest: afterRuns } = extractRunCount(rest)
    rest = afterRuns
    if (runs !== null) {
      if (play.code === 'SAC') play.sacRuns = runs
      else play.runnersScored = runs
    }

    // A chain overrides the single-fielder assignment from the zone block.
    // Read from the pre-zone snapshot, not `rest`: the zone/name block above
    // may have already consumed one chain token (e.g. a bare numeral) for its
    // own single-fielder guess, which would otherwise starve the chain.
    const chain = readChain(preChainRest, context)
    if (!isTheirs && chain.length >= 2) {
      // A chain is still fielder credit, same as the zone/bare-name paths
      // above: hits/walks/strikeouts must not receive assist/putout from it.
      //
      // KNOWN GAP, verified rather than assumed: the strip below matches the
      // RESOLVED NAME, which never equals the spoken word in a word-form
      // chain. "walk short to first" correctly assigns no credit, but the
      // zone block above has already eaten "short" (as hitZone SS), so what
      // actually leaks is the SECOND chain word: unmatched ['first'], low
      // confidence. Digit chains strip cleanly via the \b[1-6]\b sweep below;
      // word chains do not. The action tier (readChain's caller above) already
      // solves this by filtering on the original token — unify on THAT
      // technique, not this one, when the credit paths are consolidated.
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

  // A home run scores the batter, so it can produce a run with empty bases.
  // Every other code needs actual runners to bring home. This validation is
  // outcome-only: a Tier 3 action's runnersScored (e.g. rbiFix correcting a
  // past at-bat, "make that two rbi") is not a live baserunning claim against
  // the current bases and must not be checked against context.bases here.
  if (kind === 'outcome') {
    const runnersOn = (context?.bases || []).filter(Boolean).length
    const claimedRuns = play.code === 'SAC' ? play.sacRuns : (play.runnersScored ?? 0)
    if (claimedRuns > 0 && play.code !== 'HR') {
      if (runnersOn === 0) {
        return {
          ok: false, reason: 'impossible_state',
          detail: `${claimedRuns} runner(s) scored but the bases are empty`, transcript, action,
        }
      }
      if (claimedRuns > runnersOn) {
        return {
          ok: false, reason: 'impossible_state',
          detail: `${claimedRuns} runner(s) scored but only ${runnersOn} on base`, transcript, action,
        }
      }
    }
  }

  const unmatched = rest.split(' ').filter(w => w && !FILLER.has(w))

  return {
    ok: true,
    kind,
    action,
    confidence: unmatched.length === 0 ? 'high' : 'low',
    count,
    play,
    unmatched,
    transcript,
  }
}

// Compose splitClauses + a resolver (parsePlay by default) into an ordered
// event list for a possibly-compound utterance. This is segmentation, not
// comprehension: the utterance is cut into fragments and each fragment is
// handed to the existing grammar unmodified. There is no NLU layer here and
// there must not be one.
//
// `resolver` is the swappable-parser seam: a future phase can substitute a
// model-backed resolver here without rewriting this composition layer. It
// defaults to parsePlay and needs no other implementation now.
//
// A clause that fails to parse is retained as a failed event rather than
// discarding the whole utterance — the caller sees exactly which fragment
// failed (and why, via `reason`) alongside the fragments that succeeded.
//
// Merge rule: when an outcome event directly follows another successful
// outcome event, the later `code` wins and the EARLIER hitZone / hitLocation
// wins (the later event's zone fills in only where the earlier left it null).
// This reaches back exactly one event — a count, action, or failed clause in
// between breaks the chain, so refinement never skips over intervening events
// to reach an earlier outcome.
//
// Earliest-zone-wins is consumeLeftmost's rule lifted across the clause
// boundary, and for the same reason: the first zone spoken is where the ball
// WENT, while a zone named later in the sentence is usually the fielder who
// handled it. "fly ball to left, caught by second" was hit to left field; the
// second baseman is who caught it, not where it landed.
//
// Keeping the two consistent is not cosmetic. splitClauses cuts on commas, so
// under later-wins the same sentence parsed to two different hit locations
// depending only on whether a comma happened to fall between the two zone
// words — and in Phase 3 those commas come from the speech recognizer, not
// from the speaker. A rule that reads punctuation the speaker never uttered
// cannot be depended on by anything above it.
export function parseUtterance(transcript, context, resolver = parsePlay) {
  const clauses = splitClauses(transcript)
  const events = []

  for (const clause of clauses) {
    const result = resolver(clause, context)
    const prev = events[events.length - 1]

    if (result.ok && result.kind === 'outcome' && prev?.ok && prev.kind === 'outcome') {
      events[events.length - 1] = {
        ...result,
        play: {
          ...result.play,
          hitZone: prev.play.hitZone ?? result.play.hitZone,
          hitLocation: prev.play.hitLocation ?? result.play.hitLocation,
        },
      }
      continue
    }

    events.push(result)
  }

  return { ok: events.some(e => e.ok), events, transcript }
}
