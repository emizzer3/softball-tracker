import { getSeasonRecord } from '../storage'

import { filterSeasonGames, seasonYear } from '../seasonFilters'

export default function SeasonFilters({ games, year, gameType, onChange }) {
  const years = [...new Set(games.map(seasonYear).filter(Boolean))].sort().reverse()
  const types = [...new Set(games.map(game => game.gameType)
    .filter(type => typeof type === 'string' && type.trim()))].sort()
  const previous = year ? years.find(candidate => candidate < year) : null

  return (
    <section className="card mb-3" aria-label="Season filters">
      <div className="grid grid-cols-2 gap-3">
        <label className="block text-sm font-semibold">
          Season
          <select className="input mt-1" value={year} onChange={event => onChange(event.target.value, gameType)}>
            <option value="">All years</option>
            {years.map(value => <option key={value}>{value}</option>)}
          </select>
        </label>
        <label className="block text-sm font-semibold">
          Game type
          <select className="input mt-1" value={gameType} onChange={event => onChange(year, event.target.value)}>
            <option value="">All game types</option>
            {types.map(value => <option key={value}>{value}</option>)}
          </select>
        </label>
      </div>
      {previous && (
        <dl aria-label="Season record comparison" className="grid grid-cols-2 gap-3 text-sm mt-3 border-t border-slate-200 pt-3">
          {[year, previous].map(value => {
            const record = getSeasonRecord(filterSeasonGames(games, value, gameType))
            return (
              <div key={value}>
                <dt className="font-semibold">{value}</dt>
                <dd>{record.W} W · {record.L} L · {record.D} D</dd>
              </div>
            )
          })}
        </dl>
      )}
    </section>
  )
}
