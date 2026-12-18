import { runNote } from '../runs'
import { computeGameStats } from '../storage'
import FieldSurface from '../components/FieldSurface'
import { Printer, Home, Share2 } from 'lucide-react'
import { useState } from 'react'

const POSITIONS = ['P','C','1B','2B','3B','SS','LF','LC','RC','RF','EF']

// ── Spray chart ───────────────────────────────────────────────────────────────
const SPRAY_COLORS = {
  '1B': '#22c55e', '2B': '#16a34a', '3B': '#15803d', 'HR': '#052e16',
  'F':  '#ef4444', 'G':  '#dc2626', 'SAC': '#f97316',
  'E':  '#f59e0b', 'FC': '#d97706',
}

function SprayChart({ atBats, highlightBatter }) {
  const dots = atBats.filter(ab => ab.hitLocation)
  return (
    <svg viewBox="0 0 280 260" className="w-full">
        <FieldSurface />
        {dots.map(ab => {
        const dimmed = highlightBatter && ab.batter !== highlightBatter
        return (
          <g key={ab.id} opacity={dimmed ? 0.2 : 0.85}>
            <circle cx={ab.hitLocation.x} cy={ab.hitLocation.y} r={8} fill={SPRAY_COLORS[ab.outcome] || '#6b7280'} stroke="white" strokeWidth={1.5} />
          </g>
        )
      })}
    </svg>
  )
}

// Outcome codes → how many bases the batter reached (for diamond fill)
const BASES_REACHED = { '1B': 1, '2B': 2, '3B': 3, 'HR': 4, 'HBP': 1, 'E': 1, 'FC': 1 }


// Colours for outcome labels on the scoresheet
const CODE_COLOR = {
  '1B': '#16a34a', '2B': '#16a34a', '3B': '#16a34a', 'HR': '#15803d',
  'BB': '#2563eb', 'HBP': '#2563eb',
  'K': '#dc2626', 'F': '#dc2626', 'G': '#dc2626',
  'E': '#d97706', 'FC': '#d97706', 'SAC': '#6b7280',
}

// Small SVG diamond showing which bases were reached
function DiamondCell({ outcome, rbi, walkBase }) {
  const knownWalk = walkBase === 1 || walkBase === 2
  const bases = outcome === 'BB' ? (knownWalk ? walkBase : 1) : BASES_REACHED[outcome] || 0
  const walkLabel = outcome === 'BB'
    ? (knownWalk ? `Walk awarded ${walkBase === 2 ? 'second' : 'first'} base` : 'Walk, awarded base unknown')
    : undefined
  const s = 36
  const cx = s / 2, cy = s / 2, r = s * 0.38
  const pts = {
    home:  [cx, cy + r],
    first: [cx + r, cy],
    second:[cx, cy - r],
    third: [cx - r, cy],
  }
  const segments = [
    [pts.home,  pts.first,  bases >= 1],
    [pts.first, pts.second, bases >= 2],
    [pts.second,pts.third,  bases >= 3],
    [pts.third, pts.home,   bases >= 4],
  ]

  return (
    <div className="flex flex-col items-center">
      <svg width={s} height={s} viewBox={`0 0 ${s} ${s}`} role={walkLabel ? "img" : undefined} aria-label={walkLabel}>
        {segments.map(([from, to, filled], i) => (
          <line key={i}
            x1={from[0]} y1={from[1]} x2={to[0]} y2={to[1]}
            stroke={filled ? '#f59e0b' : '#cbd5e1'}
            strokeWidth={filled ? 2.5 : 1.5}
          />
        ))}
        {/* Home plate dot */}
        <circle cx={pts.home[0]} cy={pts.home[1]} r={3} fill="#64748b" />
        {/* Outcome code */}
        <text x={cx} y={cy + 4} textAnchor="middle"
          fontSize={bases === 0 ? 9 : 7}
          fontWeight="700"
          fill={CODE_COLOR[outcome] || '#374151'}>
          {outcome === 'BB' && !knownWalk ? 'BB?' : outcome}
        </text>
        {/* RBI dot */}
        {rbi > 0 && <circle cx={pts.second[0]} cy={pts.second[1]} r={4} fill="#f59e0b" />}
      </svg>
      {rbi > 0 && <span className="text-xs font-bold text-amber-600" style={{ lineHeight: 1 }}>{rbi}</span>}
    </div>
  )
}

function EmptyCell() {
  const s = 36, cx = s / 2, cy = s / 2, r = s * 0.38
  const pts = {
    home:  [cx, cy + r],
    first: [cx + r, cy],
    second:[cx, cy - r],
    third: [cx - r, cy],
  }
  return (
    <svg width={s} height={s} viewBox={`0 0 ${s} ${s}`}>
      <polygon points={`${pts.home[0]},${pts.home[1]} ${pts.first[0]},${pts.first[1]} ${pts.second[0]},${pts.second[1]} ${pts.third[0]},${pts.third[1]}`}
        fill="none" stroke="#e2e8f0" strokeWidth={1} />
    </svg>
  )
}

function formatShareText(game, batters) {
  const { home, away, homeScore, awayScore, date, gameType } = game
  const lines = [
    `${away} @ ${home}`,
    [date, gameType].filter(Boolean).join(' · '),
    `Final: ${awayScore ?? 0}–${homeScore ?? 0}`,
    '',
    'Batting:',
  ]
  for (const { name, AB, H, HR, RBI, AVG, R } of batters) {
    const extras = []
    if (R > 0) extras.push(`${R} R`)
    if (HR > 0) extras.push(`${HR} HR`)
    if (RBI > 0) extras.push(`${RBI} RBI`)
    lines.push(`  ${name}: ${H}/${AB}${extras.length ? ` (${extras.join(', ')})` : ''} · ${AVG === '-' ? '.000' : AVG}`)
  }
  const note = runNote([game])
  if (note) lines.push('Runs · ' + note + '.')
  return lines.join('\n')
}

export default function ScoresheetPage({ game, onHome, onSummary }) {
  const [activeBatter, setActiveBatter] = useState(null)
  const { innings, home, away, homeScore, awayScore, inningScores = [], date, gameType, tournamentName } = game
  const note = runNote([game])
  const { playerStats, totalAB, totalHits, totalBB, teamAVG, fieldingStats, hasFieldingData } = computeGameStats(game)
  const atBats = (game.atBats ?? []).filter(ab => !ab.isOpponent)
  const battingOrder = [...new Set([...(game.battingOrder ?? []), ...playerStats.map(player => player.name)])]
  const batting = new Map(playerStats.map(player => [player.name, player]))
  const [shareFeedback, setShareFeedback] = useState('')
  const [manualShare, setManualShare] = useState(false)
  const shareText = formatShareText(game, battingOrder.map(name => batting.get(name)))

  async function handleShare() {
    setShareFeedback('')
    setManualShare(false)
    if (navigator.share) {
      try {
        await navigator.share({ title: `${away} @ ${home}`, text: shareText })
        return
      } catch (error) {
        if (error?.name === 'AbortError') return
      }
    }
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable')
      await navigator.clipboard.writeText(shareText)
      setShareFeedback('Copied!')
    } catch {
      setManualShare(true)
    }
  }

  const lastRecordedInning = Math.max(1, ...(game.atBats ?? []).map(ab => ab.inning || 0),
    ...(game.playLog ?? []).map(play => play.inning || 0),
    inningScores.reduce((latest, runs, i) => runs?.home || runs?.away ? i + 1 : latest, 0))
  const inningCount = Math.max(lastRecordedInning, game.lastInning ?? (game.timed || innings === 99 ? 0 : innings ?? 0))
  const inningNums = Array.from({ length: inningCount }, (_, i) => i + 1)
  const topScores = inningNums.map(i => inningScores[i - 1]?.away ?? 0)
  const botScores = inningNums.map(i => inningScores[i - 1]?.home ?? 0)
  const totalRBI = playerStats.reduce((total, player) => total + player.RBI, 0)
  const totalK = playerStats.reduce((total, player) => total + player.K, 0)
  const ourRuns = (game.weAreHome ?? game.setup?.weAreHome) !== false ? homeScore : awayScore

  return (
    <div className="scoresheet p-2 pb-24 max-w-full overflow-x-auto">
      {/* Header */}
      <div className="flex items-center gap-2 mb-3 no-print">
        <button onClick={onHome} className="btn btn-ghost btn-sm"><Home size={14} /> Home</button>
        <h1 className="text-lg font-bold flex-1">Scoresheet</h1>
        {onSummary && (
          <button onClick={onSummary} className="btn btn-ghost btn-sm gap-1">📋 Summary</button>
        )}
        <button onClick={handleShare} className="btn btn-ghost btn-sm gap-1 relative">
          <Share2 size={14} /> Share
        </button>
        <button onClick={() => window.print()} className="btn btn-primary btn-sm gap-1">
          <Printer size={14} /> Print
        </button>
      </div>

      {shareFeedback && <p className="no-print text-sm mb-2" role="status">{shareFeedback}</p>}
      {manualShare && (
        <label className="no-print block mb-3 text-sm">
          Copy game report
          <textarea className="input w-full" rows={6} readOnly value={shareText}
            onFocus={event => event.currentTarget.select()} />
        </label>
      )}

      {/* Game info */}
      <div className="mb-3 text-sm">
        <p className="font-bold text-base">{away} @ {home}</p>
        <p className="text-gray-500">
          {date} · {gameType}{tournamentName ? ` · ${tournamentName}` : ''} · Final: {awayScore ?? 0}–{homeScore ?? 0}
        </p>
      </div>

      {/* Scoreboard by inning */}
      <div className="card mb-4 p-2 overflow-x-auto">
        <table className="w-full text-xs text-center border-collapse">
          <thead>
            <tr>
              <th className="text-left px-2 py-1 font-semibold text-gray-600 w-24">Team</th>
              {inningNums.map(i => <th key={i} className="px-2 py-1 font-semibold">{i}</th>)}
              <th className="px-2 py-1 font-bold border-l border-gray-300">R</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-t border-gray-200">
              <td className="text-left px-2 py-1 font-semibold text-gray-700">{away}</td>
              {topScores.map((s, i) => <td key={i} className="px-2 py-1">{s || '0'}</td>)}
              <td className="px-2 py-1 font-bold border-l border-gray-300">{awayScore}</td>
            </tr>
            <tr className="border-t border-gray-200">
              <td className="text-left px-2 py-1 font-semibold text-gray-700">{home}</td>
              {botScores.map((s, i) => <td key={i} className="px-2 py-1">{s || '0'}</td>)}
              <td className="px-2 py-1 font-bold border-l border-gray-300">{homeScore}</td>
            </tr>
          </tbody>
        </table>
      </div>

      {note && <p className="text-xs mb-2">Runs · {note}.</p>}
      {/* Main scoresheet grid */}
      <div className="card p-2 overflow-x-auto mb-4">
        <table className="text-xs border-collapse" style={{ minWidth: '100%' }}>
          <thead>
            <tr className="border-b border-gray-300">
              <th className="text-left px-2 py-1 font-semibold text-gray-600 sticky left-0 bg-white z-10 min-w-20">#  Batter</th>
              {inningNums.map(i => <th key={i} className="px-1 py-1 font-semibold text-center min-w-10">{i}</th>)}
              <th className="px-1 py-1 font-semibold border-l border-gray-300">AB</th>
              <th className="px-1 py-1 font-semibold">H</th>
              <th className="px-1 py-1 font-semibold">R</th>
              <th className="px-1 py-1 font-semibold">RBI</th>
              <th className="px-1 py-1 font-semibold">BB</th>
              <th className="px-1 py-1 font-semibold">K</th>
              <th className="px-1 py-1 font-semibold">AVG</th>
            </tr>
          </thead>
          <tbody>
            {battingOrder.map((batter, bi) => {
              const t = batting.get(batter)
              const playerType = game.roster?.find(p => p.name === batter)?.type
              return (
                <tr key={batter} className="border-b border-gray-100 hover:bg-gray-50">
                  <td className="px-2 py-1 sticky left-0 bg-white z-10">
                    <span className="text-gray-400 mr-1">{bi + 1}.</span>
                    <span className="font-semibold">{batter}</span>
                    {playerType && <span className={`ml-1 ${playerType === 'BBH' ? 'badge-bbh' : 'badge-sbh'}`}>{playerType}</span>}
                  </td>
                  {inningNums.map(inning => {
                    const abs = atBats.filter(ab => ab.batter === batter && ab.inning === inning)
                    return (
                      <td key={inning} className="px-0.5 py-1 text-center align-middle">
                        {abs.length > 0
                          ? abs.map(ab => <DiamondCell key={ab.id} outcome={ab.outcome} walkBase={ab.walkBase} rbi={ab.rbi || 0} />)
                          : <EmptyCell />
                        }
                      </td>
                    )
                  })}
                  <td className="px-1 py-1 text-center border-l border-gray-300 font-medium">{t.AB}</td>
                  <td className="px-1 py-1 text-center font-medium">{t.H}</td>
                  <td className="px-1 py-1 text-center">{t.R}</td>
                  <td className="px-1 py-1 text-center">{t.RBI}</td>
                  <td className="px-1 py-1 text-center">{t.BB}</td>
                  <td className="px-1 py-1 text-center">{t.K}</td>
                  <td className="px-1 py-1 text-center font-mono text-xs">{t.AVG}</td>
                </tr>
              )
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-gray-400 bg-gray-50 font-bold text-xs">
              <td className="px-2 py-1 sticky left-0 bg-gray-50">TOTALS</td>
              {inningNums.map(i => <td key={i} className="px-1 py-1 text-center text-gray-400">—</td>)}
              {[totalAB, totalHits, ourRuns ?? 0, totalRBI, totalBB, totalK, teamAVG].map((value, i) => (
                <td key={i} className="px-1 py-1 text-center">{value}</td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Spray chart */}
      {atBats.some(ab => ab.hitLocation) && (() => {
        const battersWithLocs = [...new Set(atBats.filter(ab => ab.hitLocation).map(ab => ab.batter))]
        return (
          <div className="card p-3 mb-4 no-print">
            <h2 className="font-bold text-sm mb-1">📍 Spray Chart</h2>
            <p className="text-xs text-gray-400 mb-2">Tap a player to highlight their hits</p>
            {/* Player filter chips */}
            <div className="flex flex-wrap gap-1 mb-3">
              <button
                onClick={() => setActiveBatter(null)}
                className={`btn btn-sm text-xs py-0.5 ${!activeBatter ? 'btn-primary' : 'btn-ghost'}`}
              >All</button>
              {battersWithLocs.map(name => (
                <button key={name}
                  onClick={() => setActiveBatter(prev => prev === name ? null : name)}
                  className={`btn btn-sm text-xs py-0.5 ${activeBatter === name ? 'btn-primary' : 'btn-ghost'}`}
                >{name.split(' ')[0]}</button>
              ))}
            </div>
            <div className="rounded-xl overflow-hidden border border-gray-200 bg-green-900/10">
              <SprayChart atBats={atBats} highlightBatter={activeBatter} />
            </div>
            {/* Legend */}
            <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2">
              {[['#22c55e','1B'],['#16a34a','2B/3B'],['#052e16','HR'],['#ef4444','Out'],['#f59e0b','E/FC']].map(([c,l]) => (
                <span key={l} className="flex items-center gap-1 text-xs text-gray-500">
                  <span className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: c }} />
                  {l}
                </span>
              ))}
            </div>
          </div>
        )
      })()}

      {/* Fielding card */}
      {(Object.keys(game.fieldingLineup ?? {}).length > 0 || hasFieldingData) && (
          <div className="card p-3 mb-3">
            <h2 className="font-bold text-sm mb-3">Fielding</h2>
            <div className="grid grid-cols-2 gap-4">

              {/* Starting lineup */}
              <div>
                <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">Starting Lineup</p>
                <table className="text-xs w-full">
                  <tbody>
                    {POSITIONS.map(pos => {
                      const player = game.fieldingLineup?.[pos]
                      if (!player) return null
                      return (
                        <tr key={pos} className="border-b border-gray-100">
                          <td className="py-0.5 font-bold text-gray-500 w-8">{pos}</td>
                          <td className="py-0.5">{player}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              {/* PO / A / E per player */}
              <div>
                <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">PO · A · E</p>
                {hasFieldingData ? (
                  <table className="text-xs w-full">
                    <thead>
                      <tr className="text-gray-400">
                        <th className="text-left font-medium pb-1">Player</th>
                        <th className="font-medium pb-1 text-center">PO</th>
                        <th className="font-medium pb-1 text-center">A</th>
                        <th className="font-medium pb-1 text-center text-red-400">E</th>
                      </tr>
                    </thead>
                    <tbody>
                      {fieldingStats.filter(({ PO, A, E }) => PO + A + E > 0).map(({ name, PO, A, E, pos }) => (
                          <tr key={name} className="border-b border-gray-100">
                            <td className="py-0.5">
                              {name}
                              {pos && <span className="ml-1 text-gray-400 text-xs">{pos}</span>}
                            </td>
                            <td className="py-0.5 text-center font-medium">{PO || '–'}</td>
                            <td className="py-0.5 text-center">{A || '–'}</td>
                            <td className="py-0.5 text-center text-red-600">{E || '–'}</td>
                          </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <p className="text-xs text-gray-400 italic">No putouts recorded</p>
                )}
              </div>
            </div>
          </div>
      )}

      {/* Legend */}
      <div className="card p-3 mb-3 no-print">
        <p className="text-xs font-semibold text-gray-500 mb-2">Legend</p>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600">
          {[['1B','Single'],['2B','Double'],['3B','Triple'],['HR','Home Run'],['BB','Walk'],['HBP','Hit By Pitch'],['K','Strikeout'],['F','Flyout'],['G','Groundout'],['E','Error'],['FC',"Fielder's Choice"],['SAC','Sacrifice']].map(([c,l]) => (
            <span key={c}><b style={{ color: CODE_COLOR[c] }}>{c}</b> {l}</span>
          ))}
        </div>
        <p className="text-xs text-gray-500 mt-2">🟡 Dot on diamond = RBI scored that play</p>
      </div>
    </div>
  )
}
