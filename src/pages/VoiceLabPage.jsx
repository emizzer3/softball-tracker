import { useState } from 'react'
import { parseUtterance } from '../voice/parsePlay'
import PlayPreviewCard from '../components/PlayPreviewCard'

// Sandbox for developing and testing the voice grammar.
// Deliberately isolated: holds mock game state in React state only and never
// reads or writes localStorage, so it can never disturb a real game.
const MOCK_ORDER = ['Emily', 'Beth', 'Sarah', 'Kim']
const MOCK_POSITIONS = { Emily: 'LF', Beth: '2B', Sarah: 'SS', Kim: '1B' }
const BASE_LABELS = ['1st', '2nd', '3rd']

export default function VoiceLabPage({ onBack }) {
  const [text, setText] = useState('')
  const [bases, setBases] = useState([false, false, false])
  const [outs, setOuts] = useState(0)
  const [batterType, setBatterType] = useState('BBH')
  const [result, setResult] = useState(null)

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
        <button onClick={() => setResult(parseUtterance(text, context))}
          className="btn btn-primary btn-md w-full">Parse</button>
      </div>

      {result && (
        <PlayPreviewCard
          result={result}
          onConfirm={() => setResult(null)}
          onReject={() => setResult(null)}
        />
      )}

      {result && (
        <details className="card p-3">
          <summary className="text-xs font-bold uppercase tracking-wide text-gray-500 cursor-pointer">
            Raw result (copy for corpus fixture)
          </summary>
          <pre className="text-[10px] overflow-x-auto mt-2">{JSON.stringify(result, null, 2)}</pre>
        </details>
      )}
    </div>
  )
}
