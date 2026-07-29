// src/voice/generate.js
// Walks the vocabulary space and emits deterministic (utterance, play) pairs.
// Used now as a property-based test oracle for parsePlay; the same output is
// the bulk training-data pipeline if a local model is ever fine-tuned.
//
// Scope is deliberately limited to outcome codes (OUTCOME_SYNONYMS) crossed
// with hit zones (ZONE_SYNONYMS): every generated pair's `expected` is just
// `{ code, hitZone }`, matching what parsePlay guarantees for outcome-kind
// results regardless of fielder resolution. Tier 3 actions and modifiers
// (doublePlay, run counts, chains) are out of scope here — they don't fit
// this two-field expectation and are exercised directly by
// voice.parsePlay.test.js instead.
//
// Every zone synonym is walked, not just one representative per zone, so a
// bug tied to a specific phrasing ("left fielder" vs "left") shows up here
// rather than being averaged away.
//
// READ THIS BEFORE TRUSTING A GREEN RUN. A passing round-trip proves only
// that everything already IN the tables parses back to what produced it. It
// cannot tell you the vocabulary is complete, because the generator only ever
// emits phrases the tables already contain. Known gaps that this oracle is
// structurally blind to, and will stay green in spite of: OUTCOME_SYNONYMS has
// no bare "hit", so "hit into right field" fails to parse; and rbiFix swallows
// whatever follows it. Missing synonyms are found by the corpus and the
// sandbox, from real utterances — never here.

import { OUTCOME_SYNONYMS, ZONE_SYNONYMS } from './vocabulary'

// Outcomes that can sensibly carry a hit location. Hits/walks/strikeouts
// resolve no fielder (see FIELDER_CREDIT_CODES in parsePlay.js) but hits
// still carry a hitZone for the spray chart, so they belong here too.
const BALL_IN_PLAY = ['1B', '2B', '3B', 'HR', 'F', 'G', 'E', 'FC', 'SAC']

export function generatePairs() {
  const pairs = []

  for (const [code, phrases] of Object.entries(OUTCOME_SYNONYMS)) {
    for (const phrase of phrases) {
      pairs.push({ utterance: phrase, expected: { code, hitZone: null } })

      if (!BALL_IN_PLAY.includes(code)) continue

      for (const [zone, zonePhrases] of Object.entries(ZONE_SYNONYMS)) {
        for (const zonePhrase of zonePhrases) {
          pairs.push({
            utterance: `${phrase} to ${zonePhrase}`,
            expected: { code, hitZone: zone },
          })
        }
      }
    }
  }

  return pairs
}
