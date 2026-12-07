// Segments a compound utterance into single-play fragments.
// Pure. Does not normalize — downstream parsing needs to do that itself.

// Word delimiters are matched with word boundaries so "grand slam" and
// "sandy" survive intact. Longest phrases first.
const WORD_DELIMITERS = ['after that', 'and then', 'then', 'and']

const WORD_PATTERN = new RegExp(`\\b(?:${WORD_DELIMITERS.join('|')})\\b`, 'gi')

export function splitClauses(transcript) {
  if (!transcript) return []
  return String(transcript)
    .split(/[,;]/)
    .flatMap(part => part.split(WORD_PATTERN))
    .map(s => s.trim())
    .filter(Boolean)
}
