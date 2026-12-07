// src/voice/reduceResult.js
// Reduces a parseUtterance() result down to the shape the corpus fixture's
// `expected` field is written in.
//
// THIS IS THE SINGLE SOURCE OF THAT REDUCTION. It previously existed as three
// independently hand-typed copies — the corpus suite's runEntry(), the Voice
// Lab's entry builder, and the Lab's own test oracle. Three copies of one
// reduction means a change to any of them silently makes the sandbox emit
// corpus entries that fail the instant they are pasted, which looks like a
// broken fixture rather than a broken tool. One copy, imported everywhere.
//
// Lives in src/voice/ rather than src/tests/ because shipped app code (the
// Voice Lab page) imports it; a test file cannot be imported from src/.

// Ordered projections of everything a corpus entry asserts. Fields a fixture
// omits default to "nothing of that kind is expected" ([]) at the comparison
// site, not here — this always returns every key.
export function reduceResult(result) {
  const okEvents = result.events.filter(e => e.ok)
  const failedEvents = result.events.filter(e => !e.ok)
  const outcomes = okEvents.filter(e => e.kind === 'outcome')

  return {
    codes: outcomes.map(e => e.play.code),
    hitZones: outcomes.map(e => e.play.hitZone),
    counts: okEvents.filter(e => e.kind === 'count').map(e => e.count),
    actions: okEvents.filter(e => e.kind === 'action').map(e => e.action),
    failures: failedEvents.map(e => e.reason),
    unmatched: okEvents.flatMap(e => e.unmatched),

    // Run accounting for OUTCOME events. Without these the corpus cannot see
    // an outcome's runner-scoring regression at all: codes/zones/counts stay
    // identical while the number of runs recorded changes underneath. That is
    // the area that consumed two of this feature's human rulings and produced
    // most of its defects.
    //
    // Deliberately scoped to outcomes, so note the hole: an ACTION event's
    // play.runnersScored — which is exactly what rbiFix carries — is still
    // invisible here. Widen this when rbiFix stops discarding its argument.
    runnersScored: outcomes.map(e => e.play.runnersScored),
    sacRuns: outcomes.map(e => e.play.sacRuns),
  }
}
