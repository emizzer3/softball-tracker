import './season.css'
import { useState } from 'react'
import { CalendarDays, RefreshCw } from 'lucide-react'
import SeasonStatsPage from './SeasonStatsPage'
import ScoresheetPage from './ScoresheetPage'
import SummaryPage from './SummaryPage'

export default function ViewerPage({ data, onRefresh, sample = false }) {
  const { teamName, sft_schedule = [], sft_active_game: activeGame } = data
  const [gameId, setGameId] = useState(null)
  const [summary, setSummary] = useState(false)
  const game = gameId === null ? null : data.sft_games?.find(saved => saved.id === gameId)
  const closeGame = () => { setGameId(null); setSummary(false) }
  const today = new Date().toISOString().split('T')[0]
  const upcoming = sft_schedule.filter(game => game.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date)).slice(0, 3)

  return (
    <div className="season-view max-w-lg mx-auto p-4 pb-16">
      {/* Header */}
      <div className="text-center py-6">
        <h1 className="text-2xl font-black tracking-tight text-gray-800">{teamName}</h1>
        <span className="inline-block mt-1 text-xs bg-blue-100 text-blue-700 font-semibold px-2 py-0.5 rounded-full">
          {sample ? 'Anonymised match records' : 'Viewer mode'}
        </span>
        {sample && <p className="text-sm text-gray-600 mt-2">
          Missing pitch counts and some fielding plays are simulated for this demo.
        </p>}
        {sample && <div className="flex flex-wrap justify-center gap-2 mt-3">
          <a href="./" className="btn btn-ghost btn-md">Back to beta</a>
          <a href="?practice" className="btn btn-outline btn-md">Try a practice inning</a>
        </div>}
      </div>

      <div className="space-y-3">
        {/* Active game */}
        {activeGame && (
          <div className="card border-2 border-amber-400 bg-amber-50 p-4">
            <p className="text-xs font-semibold text-amber-600 uppercase tracking-wide mb-2 flex items-center gap-1">
              Game in progress
            </p>
            <p className="text-center text-sm font-semibold text-gray-700 mb-2">
              {activeGame.setup?.away} @ {activeGame.setup?.home}
            </p>
            <div className="flex items-center justify-center gap-6">
              <div className="text-center">
                <p className="text-xs text-gray-500 font-semibold">{activeGame.setup?.away}</p>
                <p className="text-4xl font-black text-gray-800">{activeGame.awayScore ?? 0}</p>
              </div>
              <div className="text-xl text-gray-300 font-light">–</div>
              <div className="text-center">
                <p className="text-xs text-gray-500 font-semibold">{activeGame.setup?.home}</p>
                <p className="text-4xl font-black text-gray-800">{activeGame.homeScore ?? 0}</p>
              </div>
            </div>
            <p className="text-center text-xs text-amber-700 mt-2">
              Inning {activeGame.inning} · {activeGame.half === 'top' ? 'Top' : 'Bottom'}
            </p>
          </div>
        )}

        {/* Upcoming fixtures */}
        {upcoming.length > 0 && (
          <div className="card p-3">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2 flex items-center gap-1">
              <CalendarDays size={12} /> Upcoming
            </p>
            <ul className="space-y-2">
              {upcoming.map(g => (
                <li key={g.id} className="flex items-center gap-2">
                  <div className="text-center bg-blue-50 rounded px-2 py-1 min-w-10 shrink-0">
                    <p className="text-xs font-bold text-blue-700">
                      {new Date(g.date + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
                    </p>
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold truncate">vs <span>{g.opponent}</span></p>
                    <p className="text-xs text-gray-500">
                      {g.location === 'Home' ? 'Home' : g.location === 'Away' ? 'Away' : ''}
                      {g.time ? ' · ' + g.time : ''}
                    </p>
                  </div>
                  <span className="text-xs bg-gray-100 text-gray-600 px-2 py-0.5 rounded shrink-0">
                    {g.gameType || 'Game'}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div hidden={Boolean(game)}>
          <SeasonStatsPage viewerData={data} onViewGame={game => setGameId(game.id)} />
        </div>
        {game && (summary
          ? <SummaryPage game={game} onHome={closeGame} />
          : <ScoresheetPage game={game} onHome={closeGame} onSummary={() => setSummary(true)} />)}

        {/* Refresh */}
        {onRefresh && <button
          onClick={onRefresh}
          className="btn btn-ghost btn-md w-full gap-2 border border-gray-200"
        >
          <RefreshCw size={16} /> Refresh
        </button>}

        <p className="text-center text-xs text-gray-600 pt-2">Read-only view</p>
      </div>
    </div>
  )
}
