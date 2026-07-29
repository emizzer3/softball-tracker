import { useState } from 'react'
import { parseUtterance } from '../voice/parsePlay'
import PlayPreviewCard from '../components/PlayPreviewCard'

// Sandbox for developing and testing the voice grammar.
// Deliberately isolated: holds mock game state in React state only and never
// reads or writes localStorage, so it can never disturb a real game.
const MOCK_ORDER = ['Emily', 'Beth', 'Sarah', 'Kim']
const MOCK_POSITIONS = { Emily: 'LF', Beth: '2B', Sarah: 'SS', Kim: '1B' }
const BASE_LABELS = ['1st', '2nd', '3rd']

// Mirrors BASE_CONTEXT in src/tests/voice.corpus.test.js:33-40. Kept in sync
// by hand (the test file can't be imported into shipped app code — it pulls
// in vitest globals and the whole corpus fixture). If that fixture's
// defaults ever change, update this too, or the "only emit fields that
// differ from the default" logic below will emit noise or omit real
// overrides.
const CORPUS_BASE_CONTEXT = {
  battingOrder: MOCK_ORDER,
  playerPositions: { Sarah: 'SS', Beth: '2B', Kim: '1B', Emily: 'LF' },
  bases: [false, false, false],
  outs: 0,
  isOurBatting: true,
  batterType: 'BBH',
}

// Mirrors runEntry()'s reduction in src/tests/voice.corpus.test.js:49-63 —
// this is what turns a raw parseUtterance() result into the `expected` shape
// corpus fixture entries are actually written in. Kept in sync by hand; if
// runEntry() changes its reduction, update this too.
export function reduceToExpected(result) {
  const okEvents = result.events.filter(e => e.ok)
  const failedEvents = result.events.filter(e => !e.ok)
  return {
    codes: okEvents.filter(e => e.kind === 'outcome').map(e => e.play.code),
    hitZones: okEvents.filter(e => e.kind === 'outcome').map(e => e.play.hitZone),
    counts: okEvents.filter(e => e.kind === 'count').map(e => e.count),
    actions: okEvents.filter(e => e.kind === 'action').map(e => e.action),
    failures: failedEvents.map(e => e.reason),
    unmatched: okEvents.flatMap(e => e.unmatched),
  }
}

// runEntry() spreads entry.context over its own BASE_CONTEXT, so a field
// that already matches the default doesn't need to travel with the entry —
// only emit what actually differs, which is also what makes non-default
// setups (toggled bases, outs, batter type) legible instead of silently lost.
function contextOverrides(context) {
  const overrides = {}
  for (const key of Object.keys(CORPUS_BASE_CONTEXT)) {
    if (JSON.stringify(context[key]) !== JSON.stringify(CORPUS_BASE_CONTEXT[key])) {
      overrides[key] = context[key]
    }
  }
  return overrides
}

// Builds a complete, paste-ready src/tests/fixtures/voice-corpus.json entry
// from one parse: verbatim utterance, the context overrides actually in
// effect, a status/note the user reviews and edits, and `expected` reduced
// exactly like runEntry() would. This — not the raw parseUtterance() dump —
// is what should get copied into the fixture.
export function buildCorpusEntry(transcript, context, result) {
  const failed = result.events.some(e => !e.ok)
  return {
    utterance: transcript,
    context: contextOverrides(context),
    status: failed ? 'gap' : 'verified',
    expected: reduceToExpected(result),
    note: failed
      ? 'TODO: describe why the parser gets this wrong (or fix the gap and flip to verified)'
      : '',
  }
}

export default function VoiceLabPage({ onBack }) {
  const [text, setText] = useState('')
  const [bases, setBases] = useState([false, false, false])
  const [outs, setOuts] = useState(0)
  const [batterType, setBatterType] = useState('BBH')
  const [result, setResult] = useState(null)
  // Snapshot of the context actually used to produce `result` — not the live
  // `context` below, which can drift the moment the user toggles a base
  // after parsing. The corpus entry must reflect what was actually parsed.
  const [parsedContext, setParsedContext] = useState(null)

  const context = {
    battingOrder: MOCK_ORDER,
    playerPositions: MOCK_POSITIONS,
    bases, outs,
    isOurBatting: true,
    batterType,
  }

  function toggleBase(i) {
    setBases(b => b.map((v, j) => (j === i ? !v : v)))
  }

  function handleParse() {
    setParsedContext(context)
    setResult(parseUtterance(text, context))
  }

  return (
    <div className="max-w-lg mx-auto p-4 pb-24 space-y-4">
      <div className="flex items-center gap-2">
        <button onClick={onBack} className="btn btn-ghost btn-sm">← Back</button>
        <h1 className="font-black text-lg">Voice Lab</h1>
      </div>

      <p className="text-xs text-gray-500">
        Sandbox for the dictation grammar. Nothing here touches a real game.
      </p>

      <div className="card p-3 space-y-2">
        <p className="text-xs font-bold uppercase tracking-wide text-gray-500">Mock state</p>
        <div className="flex gap-1">
          {BASE_LABELS.map((label, i) => (
            <button key={label} onClick={() => toggleBase(i)}
              aria-label={`toggle ${label}`}
              className={`btn btn-sm flex-1 ${bases[i] ? 'btn-primary' : 'btn-ghost'}`}>
              {label}
            </button>
          ))}
        </div>
        <div className="flex gap-1 items-center">
          <span className="text-xs text-gray-500">outs</span>
          {[0, 1, 2].map(n => (
            <button key={n} onClick={() => setOuts(n)}
              className={`btn btn-sm ${outs === n ? 'btn-primary' : 'btn-ghost'}`}>{n}</button>
          ))}
          <span className="text-xs text-gray-500 ml-2">batter</span>
          {['BBH', 'SBH'].map(t => (
            <button key={t} onClick={() => setBatterType(t)}
              className={`btn btn-sm ${batterType === t ? 'btn-primary' : 'btn-ghost'}`}>{t}</button>
          ))}
        </div>
      </div>

      <div className="card p-3 space-y-2">
        <label htmlFor="utterance" className="text-xs font-bold uppercase tracking-wide text-gray-500">
          Utterance
        </label>
        <textarea
          id="utterance" value={text} onChange={e => setText(e.target.value)}
          rows={2} placeholder="single into right field, second scored"
          className="w-full border rounded-lg p-2 text-sm"
        />
        <button onClick={handleParse}
          className="btn btn-primary btn-md w-full">Parse</button>
      </div>

      {result && (
        <PlayPreviewCard
          result={result}
          onConfirm={() => setResult(null)}
          onReject={() => setResult(null)}
        />
      )}

      {result && parsedContext && (
        <details className="card p-3">
          <summary className="text-xs font-bold uppercase tracking-wide text-gray-500 cursor-pointer">
            Corpus entry (paste-ready — copy into voice-corpus.json)
          </summary>
          <pre className="text-[10px] overflow-x-auto mt-2">
            {JSON.stringify(buildCorpusEntry(result.transcript, parsedContext, result), null, 2)}
          </pre>
        </details>
      )}

      {result && (
        <details className="card p-3">
          <summary className="text-xs font-bold uppercase tracking-wide text-gray-500 cursor-pointer">
            Raw parseUtterance() output (debug only — not the corpus shape)
          </summary>
          <pre className="text-[10px] overflow-x-auto mt-2">{JSON.stringify(result, null, 2)}</pre>
        </details>
      )}
    </div>
  )
}
