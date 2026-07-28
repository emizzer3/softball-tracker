# Voice Play Dictation — Design

**Date:** 2026-07-28

## Goal

Let the person scoring a game speak plays instead of tapping them. Saying
`"single into right field, second scored"` should produce the same game state as the
current 4–6 tap sequence (outcome → hit location → putout fielder → assist → confirm),
gated behind a one-tap confirmation card.

The feature is built and validated in an isolated sandbox page that writes nothing to
storage, and is only wired into `TrackerPage` once it has earned trust.

## Current state

- `TrackerPage.jsx` (1054 lines) owns all live scoring. `finishOutcome()` (line 147) is the
  single funnel through which at-bats reach game state. It handles 11 outcome codes,
  FC lead-runner force-outs, ground-ball double plays, sac-fly runner counts, and the
  co-ed BBH/SBH walk rule (BBH walks to 2B, SBH to 1B).
- 23 action functions exist on the page. Voice plausibly reaches ~12 of them:
  `applyOutcome`, `confirmHitLocation`, `confirmSacRuns`, `completePutout`, `addCount`,
  `addError`, `recordBattingRunnerOut`, `recordFieldingRunnerOut`, `updateLastAtBatRbi`,
  `toggleBase`, `undo`, `redo`.
- `PutoutModal` collects `putoutPlayer`/`assistPlayer` plus a second
  `putoutPlayer2`/`assistPlayer2` pair for double and triple plays. It takes a
  `hideFielders` prop, used when the opposing team is fielding — opponents are not on our
  roster and receive no PO/A credit.
- `hitLocation` is stored as `{x, y}` SVG viewBox coordinates produced by tapping
  `SoftballField` (line 15), **not** as a zone label. Coordinates feed the spray charts and
  the existing spray-zone player-card insight.
- Supabase is already wired up via `src/sync.js`, so a server-side step is architecturally
  available. It is deliberately not used in Phases 1–2.
- Test setup is vitest + @testing-library/react + jsdom. `npm test` runs `vitest run`.

### Constraints discovered during design

- **Cell signal at the fields is spotty and unreliable.** Any design that requires a network
  round trip per play is fragile. This is the single strongest constraint.
- Neither realistic speech-to-text path works offline. iOS Safari's `webkitSpeechRecognition`
  ships audio to Apple's servers and is documented-flaky in standalone PWA mode, which is
  exactly how this app is installed.
- The league uses 11 fielding positions (P, C, 1B, 2B, 3B, SS, LF, LC, RC, RF, EF), which does
  not fit standard 1–9 scorekeeping numbers.

## Key architectural decision

"Voice scoring" is two independent problems with very different risk profiles:

| Layer | Job | Network | Risk owner |
|---|---|---|---|
| Speech → text | `"single to right field"` | Always | Platform, outside our control |
| Text → play | `{ code: '1B', hitLocation: {x,y}, ... }` | **None** | Ours, fully testable |

The domain vocabulary is closed and tiny — 11 outcomes, 11 positions, ~12 roster names, a
handful of modifiers. A **deterministic grammar parser** over that vocabulary is preferred to
an LLM: it runs offline, has no per-play cost or latency, and is *deterministic* — the same
sentence always yields the same play, and every case is unit-testable. A grammar that is 90%
right in predictable, learnable ways is more useful here than an LLM that is 96% right in
unpredictable ones.

This split also partially defeats the spotty-signal constraint: **the parser runs offline.**
Only transcription needs a connection.

Consequently the speech layer choice (Web Speech API vs. Supabase edge function + Whisper vs.
a hybrid) is **deliberately deferred to Phase 3**, to be decided by measured word-error rate on
the real roster in real field noise rather than by guess.

## Architecture

```
src/voice/
  vocabulary.js              synonym tables, zone centroids, position numbers (data only)
  parsePlay.js               PURE: (transcript, context) → ParseResult
  speech.js                  mic adapter — Phase 3 only, thin and swappable
src/pages/VoiceLabPage.jsx   sandbox; writes nothing to storage
src/components/PlayPreviewCard.jsx
src/tests/voice.parsePlay.test.js
src/tests/fixtures/voice-corpus.json
```

### The core contract

`parsePlay` is a pure function: no React, no storage, no network, no clock, no randomness.

```js
parsePlay("single into right field, second scored", context)
// →
{
  ok: true,
  confidence: 'high',                 // 'high' | 'low'
  play: {
    code: '1B',                       // one of the 11 OUTCOMES codes
    hitLocation: { x: 196, y: 96 },   // zone centroid, tap-adjustable in the card
    hitZone: 'RF',                    // retained for display + explainability
    putout: null,                     // resolved roster name or null
    assist: null,
    putout2: null,                    // second pair, for DP/TP
    assist2: null,
    doublePlay: false,
    triplePlay: false,
    sacRuns: 0,
    runnersScored: 1,                 // explicit runner advancement stated in speech;
                                      // null when unstated, in which case finishOutcome's
                                      // own base-advancement math decides. Distinct from
                                      // sacRuns, which only applies to code 'SAC'.
  },
  unmatched: [],                      // unclassified words; any entry forces confidence 'low'
  transcript: "single into right field, second scored",
}
```

Failure shape:

```js
{ ok: false, reason: 'impossible_state', detail: '...', transcript: '...' }
```

Reasons: `no_outcome`, `unknown_player`, `ambiguous_fielder`, `impossible_state`
(e.g. a runner scored with empty bases).

### Context

```js
context = { battingOrder, playerPositions, bases, outs, isOurBatting, batterType }
```

Context is what lets the parser resolve `"shortstop"` to an actual player name via
`playerPositions`, reject `"runner scored"` when the bases are empty, and apply the BBH/SBH
walk rule correctly.

### Hit location

Voice yields a zone name; the app stores a point. Each named zone maps to a **centroid**
derived from the existing exports in `softballFieldConstants` — no new magic numbers. The
`PlayPreviewCard` renders that centroid as a dot on a mini `SoftballField`, tappable to nudge.
Voice supplies ~80% precision for free; a thumb supplies the rest when it matters. Spray
charts and the spray-zone insight keep working unchanged.

## The grammar

An utterance is `[COUNT]* [OUTCOME] [LOCATION]? [FIELDER]? [RUNNER-EVENT]*`. Parsing is
order-tolerant: the parser scans for known tokens rather than requiring a fixed sequence.

### Tier 1 — Count events → `addCount()`

`ball`, `strike`, `foul`. Single words, effectively unambiguous.

### Tier 2 — At-bat outcomes → `finishOutcome()`

| Code | Spoken forms |
|---|---|
| `1B` | single, singled, base hit, got a hit |
| `2B` | double, doubled, two bagger |
| `3B` | triple, tripled |
| `HR` | home run, homer, homered, dinger, bomb, out of the park, grand slam |
| `BB` | walk, walked, ball four, free pass |
| `K` | strikeout, struck out, strike three, punched out |
| `F` | flyout, fly out, flied out, popped up, pop out, caught |
| `G` | groundout, grounded out, grounder, thrown out at first |
| `E` | error, on error, booted, dropped it, safe on error |
| `FC` | fielder's choice, force out, forced at second |
| `SAC` | sac fly, sacrifice fly, tagged up and scored |

Modifiers:

| Modifier | Spoken | Maps to |
|---|---|---|
| Double play | "turned two", "double play", "two for one" | `completePutout(..., doublePlay=true)` |
| Triple play | "triple play" | `completePutout(..., triplePlay=true)` |
| Sac runners | "two tagged up", "one scored on the sac" | `confirmSacRuns(n)` |
| Putout / assist | "to Beth", "caught by short" | `completePutout(fielder, assister)` |
| RBI override | "two runs scored", "cleared the bases" | at-bat `rbi` |

### Tier 3 — Baserunning & corrections

`recordBattingRunnerOut()` ("caught stealing", "picked off"),
`recordFieldingRunnerOut(f, a)` ("we got their runner, Sarah to Beth"),
`undo()` ("scratch that", "undo"),
`updateLastAtBatRbi()` ("make that two RBI").

### Position numbers

The league's 11 positions do not fit standard 1–9 numbering. Resolution: **numbers for the
infield only, outfield spoken by name.**

```
1 P    2 C    3 1B    4 2B    5 3B    6 SS
LF / LC / RC / RF / EF  →  "left", "left center", "right center", "right", "extra"
```

The numerals `7` through `11` are **not** used and must not be accepted as position tokens —
mapping them would collide with the four-outfielder alignment. A spoken numeral above 6 is
treated as a count or RBI quantity, not a fielder.

This matters because scorekeeping already has a natural spoken grammar — the number chain.
`"six four three"` is a real utterance and maps exactly onto the `PutoutModal` field pairs: in
an N-link chain each link is `assist → putout`, and the last fielder records the out. Digits
also survive speech recognition far better than roster names do, making the number chain the
most robust input path available. The infield positions are also the ones most often involved
in putouts.

### Ambiguity rules

1. **Possessive "their" suppresses fielder credit.** `"caught by their shortstop"` records the
   outcome but credits no PO/A, matching the existing `hideFielders` behaviour. Getting this
   wrong would silently corrupt fielding stats.
2. **Position vs. base.** `"second"` is a fielder after a fielding verb (`"caught by second"`),
   a base inside a runner clause (`"runner on second"`).
3. **Name vs. position.** Roster first-name match wins, *except* where the word is also a
   position term, in which case the position wins. Roster-specific overrides handle genuine
   collisions.
4. **Unmatched tokens force `confidence: 'low'`**, which always surfaces the preview card.

### Explicitly out of scope for v1

Compound multi-clause utterances such as
`"strike, ball, hit into right field, caught by their shortstop, then runner had error leading to their out"`
are **not** supported initially. That is four events in one breath; supporting it is where a
grammar turns brittle. Short one-play utterances are more accurate, easier to correct, and
faster to say. The sandbox corpus will show empirically whether this is needed.

## Trust model

Nothing auto-commits in v1. Every parse renders a `PlayPreviewCard`; the user taps ✓ or ✗.

```
heard: "single into right field, second scored"
┌────────────────────────────┐
│ Emily — SINGLE             │
│ location: RF               │
│ RBI: 1                     │
│ runner 2B → home           │
├────────────────────────────┤
│   [ ✗ redo ]    [ ✓ ok ]   │
└────────────────────────────┘
```

One tap replaces five. Confidence-based auto-apply is a possible future refinement once the
corpus shows a real accuracy rate, but is not part of this design.

## The sandbox

`VoiceLabPage`, reachable from Admin. **It writes nothing to storage** and never touches
`sft_active_game`. That isolation is the point.

```
┌─ Voice Lab ──────────────────────────┐
│ Mock state:  bases [x][ ][x]  outs 1 │
│              batter: Emily (BBH)     │
│ ┌──────────────────────────────────┐ │
│ │ fielders choice, turned two,     │ │  ← typed input, no mic
│ │ six four three                _  │ │
│ └──────────────────────────────────┘ │
│  parsed → FC · DP                    │
│    PO 2B (Beth)  A SS (Sarah)        │
│    PO 1B (Kim)   A 2B (Beth)         │
│    unmatched: []      confidence hi  │
│  [ save to corpus ]  [ run all 47/52 ]│
└──────────────────────────────────────┘
```

The mock-state controls are load-bearing: they are how `"runner scored"` gets tested against
empty bases, and how BBH vs. SBH walk advancement gets verified.

### The corpus is the real deliverable

Any phrase typed into the lab can be saved with its expected parse into
`src/tests/fixtures/voice-corpus.json`. That fixture **is** the vitest suite. The grammar
therefore gets driven by phrasing the team actually uses rather than by guessed synonyms. The
in-app "run all" button renders the same fixtures the test runner consumes.

## Testing

- **Unit:** `parsePlay` against the corpus fixture. No mocking required — the function is pure.
- **Component:** `PlayPreviewCard` rendering, including the mini-field dot and the low-confidence
  state, via @testing-library/react.
- **Regression:** the BBH/SBH walk rule, FC lead-runner force-out, and DP chain assignment each
  get explicit fixtures, since those are the rules most expensive to get wrong.
- No tests are added to `TrackerPage` until Phase 4.

## Phasing

Each phase is independently safe to merge. **The first implementation plan covers Phases 1 and 2
only** — the grammar, the lab, the corpus, and the preview card. Phases 3 and 4 get their own
plans, written after Phase 3's accuracy measurement exists to inform them.

| Phase | Ships | Touches TrackerPage |
|---|---|---|
| 1 | `vocabulary.js`, `parsePlay.js`, VoiceLab with typed input, corpus tests | No |
| 2 | `PlayPreviewCard` + mini-field dot, still lab-only | No |
| 3 | Mic adapter, lab-only. **Measure real word-error rate on the roster** | No |
| 4 | Wire into tracker behind a per-game toggle, default off | Yes |

Phase 3 is the decision point for the speech layer, made with data instead of a guess. It is
also an honest stopping point: if speech recognition mangles roster names badly enough in field
noise, Phases 1–2 still leave a working **typed quick-entry** mode, which is meaningfully faster
than the current five taps.

## Risks

- **Speech recognition accuracy on roster names in field noise is unknown.** Mitigated by
  deferring the choice to Phase 3, by the number-chain input path, and by the typed fallback.
- **Spotty signal makes any cloud round trip unreliable.** Mitigated by keeping the parser fully
  offline; only transcription needs a connection.
- **iOS Safari speech recognition is flaky in standalone PWA mode**, the app's actual install
  target. This is the specific thing Phase 3 must measure before Phase 4 is committed to.
- **Grammar brittleness on compound utterances.** Mitigated by scoping v1 to one play per
  utterance and letting the corpus prove what else is needed.
