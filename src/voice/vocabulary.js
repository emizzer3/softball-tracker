// src/voice/vocabulary.js
// Spoken-language vocabulary for play dictation. Data only — no parsing logic.
// Every synonym below is stored pre-normalized (see normalize()).

// Lowercase, strip punctuation, collapse whitespace. Apostrophes are removed
// rather than replaced so "fielder's" → "fielders".
export function normalize(text) {
  return String(text)
    .toLowerCase()
    .replace(/['']/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// Longer phrases must be matched before shorter ones by consumers —
// "ground out" before "out", "home run" before "run".
//
// Bare "hit" carries no hit-by-pitch ambiguity in this league: there is no
// rule awarding first base on a hit batter, so nobody says the phrase and the
// app has no code for it. (LastPlayCard and ScoresheetPage contain dormant
// 'HBP' branches; nothing produces that code and nothing here should start.)
// If that rule ever changes, "hit by pitch" must be added as a LONGER phrase
// than "hit" so the index claims it first — do not remove bare "hit" instead.
export const OUTCOME_SYNONYMS = {
  '1B':  ['single', 'singled', 'base hit', 'got a hit', 'hit'],
  '2B':  ['double', 'doubled', 'two bagger'],
  '3B':  ['triple', 'tripled'],
  'HR':  ['home run', 'homer', 'homered', 'dinger', 'bomb', 'out of the park', 'grand slam'],
  'BB':  ['walk', 'walked', 'ball four', 'free pass'],
  'K':   ['strikeout', 'struck out', 'strike three', 'punched out'],
  'F':   ['flyout', 'fly out', 'flied out', 'popped up', 'pop out', 'caught', 'fly ball'],
  // 'grounded' (not just 'grounded out') so "grounded into a double play"
  // still resolves to a groundout once the flag phrase has been stripped.
  'G':   ['groundout', 'ground out', 'grounded out', 'grounded', 'grounder', 'thrown out at first'],
  'E':   ['error', 'on error', 'booted', 'dropped it', 'safe on error'],
  'FC':  ['fielders choice', 'force out', 'forced out', 'forced at second'],
  'SAC': ['sac fly', 'sacrifice fly', 'tagged up and scored'],
}

export const COUNT_SYNONYMS = {
  ball:   ['ball'],
  strike: ['strike'],
  foul:   ['foul', 'foul ball'],
}

export const MODIFIER_SYNONYMS = {
  doublePlay: ['double play', 'turned two', 'two for one'],
  triplePlay: ['triple play'],
}

// Infield only. Numerals 7+ are quantities, never fielders — the four-outfielder
// alignment plus EF has no agreed numbering.
export const POSITION_NUMBERS = {
  '1': 'P', '2': 'C', '3': '1B', '4': '2B', '5': '3B', '6': 'SS',
}

export const ZONE_SYNONYMS = {
  P:    ['pitcher', 'the mound', 'back to the pitcher'],
  C:    ['catcher'],
  '1B': ['first', 'first base', 'first baseman'],
  '2B': ['second', 'second base', 'second baseman'],
  '3B': ['third', 'third base', 'third baseman'],
  SS:   ['short', 'shortstop'],
  LF:   ['left', 'left field', 'left fielder'],
  LC:   ['left center', 'left centre', 'left center field'],
  RC:   ['right center', 'right centre', 'right center field'],
  RF:   ['right', 'right field', 'right fielder'],
  EF:   ['extra', 'extra fielder', 'rover', 'short fielder'],
}

// Tier 3: actions that are not at-bat outcomes. Phase 1 parses these only;
// wiring them to TrackerPage happens in Phase 4.
export const ACTION_SYNONYMS = {
  runnerOut:  ['caught stealing', 'picked off', 'thrown out stealing', 'runner out'],
  stolenBase: ['stolen base', 'stole second', 'stole third', 'swiped a bag'],
  undo:       ['scratch that', 'undo', 'take that back', 'ignore that'],
  rbiFix:     ['make that', 'correct that to'],
}

// Representative {x,y} points in the SoftballField viewBox (280x260, home at 140,250).
// Outfield points sit at radius ~140 from home, one per quarter of the 90-degree wedge.
export const ZONE_CENTROIDS = {
  P:    { x: 140, y: 198 },
  C:    { x: 140, y: 254 },
  '1B': { x: 205, y: 178 },
  '2B': { x: 178, y: 158 },
  '3B': { x:  75, y: 178 },
  SS:   { x: 102, y: 158 },
  LF:   { x:  62, y: 134 },
  LC:   { x: 113, y: 113 },
  RC:   { x: 167, y: 113 },
  RF:   { x: 218, y: 134 },
  EF:   { x: 140, y: 140 },
}
