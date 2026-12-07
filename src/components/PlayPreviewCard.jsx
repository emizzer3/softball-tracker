import { SoftballField } from './SoftballField'

// Human labels for the Tier 3 action keys (see src/voice/vocabulary.js
// ACTION_SYNONYMS). These actions aren't wired to TrackerPage until Phase 4,
// but the preview card still has to render them legibly rather than showing
// a blank/null outcome code.
const ACTION_LABELS = {
  runnerOut: 'Runner Out',
  stolenBase: 'Stolen Base',
  undo: 'Undo Last',
  rbiFix: 'RBI Correction',
}

// Codes where an out is actually recorded on the play. 'E' is deliberately
// excluded: play.putout on an error names the fielder who made the error,
// not someone who recorded an out — the batter reaches base safely. See the
// FIELDER_CREDIT_CODES comment in src/voice/parsePlay.js.
const OUT_CODES = new Set(['K', 'F', 'G', 'FC', 'SAC'])

function readableReason(reason) {
  switch (reason) {
    case 'no_outcome': return 'no play recognized'
    case 'unknown_player': return 'unknown player'
    case 'ambiguous_fielder': return 'ambiguous fielder'
    case 'impossible_state': return 'impossible game state'
    default: return reason
  }
}

// One parsed event, rendered for confirmation. Never mutates `e` — this is a
// read-only preview, not an editor (no tap-to-refine here).
function EventRow({ e }) {
  if (e.kind === 'count') {
    return (
      <div data-testid="preview-event" className="flex items-center gap-2 text-sm bg-gray-50 rounded px-2 py-1">
        <span className="font-bold uppercase">{e.count}</span>
      </div>
    )
  }

  if (e.kind === 'action') {
    const { play } = e
    return (
      <div data-testid="preview-event" className="flex items-center gap-2 text-sm bg-gray-50 rounded px-2 py-1 flex-wrap">
        <span className="font-black">{ACTION_LABELS[e.action] || e.action}</span>
        {play.putout && <span className="text-xs text-gray-600">fielder {play.putout}</span>}
        {play.assist && <span className="text-xs text-gray-600">assist {play.assist}</span>}
        {play.runnersScored != null && (
          <span className="text-xs text-gray-600">{play.runnersScored} run(s)</span>
        )}
        {e.confidence === 'low' && e.unmatched?.length > 0 && (
          <span className="text-xs text-amber-600 italic">didn&rsquo;t understand: &ldquo;{e.unmatched.join(' ')}&rdquo;</span>
        )}
      </div>
    )
  }

  // kind === 'outcome'
  const { play } = e
  const isError = play.code === 'E'
  return (
    <div data-testid="preview-event" className="flex items-center gap-2 text-sm bg-gray-50 rounded px-2 py-1 flex-wrap">
      <span className="font-black">{play.code}</span>
      {play.hitZone && (
        <span className="text-xs bg-blue-100 text-blue-700 font-semibold px-1.5 py-0.5 rounded">
          {play.hitZone}
        </span>
      )}
      {/* play.putout/putout2 mean "fielder involved", not "recorded the out" —
          an error (isError) still names a fielder even though the batter is
          safe, so it gets a neutral label instead of the out-implying "PO"
          tag. Same reasoning applies to assist/assist2: a chain can name an
          assist on an error play too, and "A" would just as wrongly imply an
          out was recorded there. */}
      {play.putout && (
        <span className="text-xs text-gray-600">{isError ? `error: ${play.putout}` : `PO ${play.putout}`}</span>
      )}
      {play.assist && (
        <span className="text-xs text-gray-600">{isError ? `assist: ${play.assist}` : `A ${play.assist}`}</span>
      )}
      {play.putout2 && (
        <span className="text-xs text-gray-600">{isError ? `error: ${play.putout2}` : `PO ${play.putout2}`}</span>
      )}
      {play.assist2 && (
        <span className="text-xs text-gray-600">{isError ? `assist: ${play.assist2}` : `A ${play.assist2}`}</span>
      )}
      {play.doublePlay && <span className="text-xs font-bold text-red-600">DP</span>}
      {play.triplePlay && <span className="text-xs font-bold text-red-600">TP</span>}
      {play.code === 'SAC' && play.sacRuns > 0 && (
        <span className="text-xs text-gray-600">{play.sacRuns} run(s)</span>
      )}
      {play.code !== 'SAC' && play.runnersScored > 0 && (
        <span className="text-xs text-gray-600">{play.runnersScored} run(s)</span>
      )}
      {e.confidence === 'low' && e.unmatched?.length > 0 && (
        <span className="text-xs text-amber-600 italic">didn&rsquo;t understand: &ldquo;{e.unmatched.join(' ')}&rdquo;</span>
      )}
    </div>
  )
}

// Renders a parseUtterance result for one-tap confirmation. This is the
// trust gate for voice dictation: nothing here writes to a game, to
// localStorage, or touches sft_active_game — it only renders what it's
// given and calls back via onConfirm/onReject.
export default function PlayPreviewCard({ result, onConfirm, onReject }) {
  const events = result?.events || []
  const good = events.filter(e => e.ok)
  const bad = events.filter(e => !e.ok)
  const lowConfidence = good.some(e => e.confidence === 'low')

  // Reuse the spray-chart renderer to show where the ball went. Read-only —
  // no onLocationSelect is passed, so SoftballField never fires a click
  // handler here and play.hitLocation is never touched.
  const dots = good
    .filter(e => e.kind === 'outcome' && e.play.hitLocation)
    .map((e, i) => ({ id: i, outcome: e.play.code, hitLocation: e.play.hitLocation }))

  return (
    <div className="card p-4 space-y-3">
      <p className="text-xs text-gray-500">
        heard: <span className="italic">&ldquo;{result?.transcript}&rdquo;</span>
      </p>

      <div className="space-y-1">
        {good.map((e, i) => <EventRow key={i} e={e} />)}

        {bad.map((e, i) => (
          <div key={i} data-testid="preview-error"
               className="text-xs text-red-600 bg-red-50 rounded px-2 py-1">
            couldn&rsquo;t parse &ldquo;{e.transcript}&rdquo; — {readableReason(e.reason)}
            {e.detail && <span className="text-red-400"> ({e.detail})</span>}
          </div>
        ))}
      </div>

      {dots.length > 0 && <SoftballField atBats={dots} size={200} />}

      <div className="flex items-center justify-between">
        <span data-testid="confidence-flag"
              className={`text-xs font-semibold ${lowConfidence ? 'text-amber-600' : 'text-green-600'}`}>
          {lowConfidence ? 'low confidence' : 'high confidence'}
        </span>
      </div>

      <div className="flex gap-2">
        <button onClick={onReject} className="btn btn-ghost btn-md flex-1">✗ Redo</button>
        <button onClick={() => onConfirm(good)} className="btn btn-primary btn-md flex-1">✓ Confirm</button>
      </div>
    </div>
  )
}
