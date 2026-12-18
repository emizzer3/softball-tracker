import relayLogo from '../assets/dugout-relay.png'
import { ArrowRight, CalendarDays, ChevronRight, Plus, UsersRound } from 'lucide-react'
import { getActiveGame, getSchedule, getAllSetupDrafts, getTeamConfig, getGames, getSeasonRecord, getDivision, getRoster } from '../storage'
import './clubhouse.css'

function Softball() {
  // Stitches follow two circular seams on the ball.
  return <svg viewBox="-100 -100 200 200" aria-hidden="true" className="club-ball">
    <defs>
      <radialGradient id="leather" cx=".3" cy=".22" r=".82">
        <stop stopColor="#fff98a"/><stop offset=".6" stopColor="#f5e548"/><stop offset="1" stopColor="#e2b82b"/>
      </radialGradient>
      <clipPath id="cover"><circle r="98"/></clipPath>
    </defs>
    <circle r="98" fill="url(#leather)"/>
    <g clipPath="url(#cover)" transform="rotate(-32)" stroke="#ae3126" fill="none">
      {[0,180].map(angle => <g key={angle} transform={'rotate('+angle+') translate(132 0)'}>
        <circle r="99" strokeWidth="2"/>
        {Array.from({length:23}, (_,i) => <path key={i} d="M-107 -3 L-99 2 L-91 -3" strokeLinecap="round" strokeWidth="3.3" transform={'rotate('+((i-11)*5.5)+')'}/>)}
      </g>)}
    </g>
  </svg>
}

function dateLabel(date) {
  if (!date) return ''
  return new Date(date.slice(0,10)+'T12:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'})
}

export default function Clubhouse({ gamesOnly, onStart, onFixture, onStats, onTeam, onGame, onGames }) {
  const team = getTeamConfig()
  const active = getActiveGame()
  const drafts = getAllSetupDrafts()
  const today = new Date().toLocaleDateString('sv-SE')
  const games = getGames().reverse().sort((a,b) => (b.date || '').localeCompare(a.date || ''))
  const completedFixtures = new Set(games.map(game => game.fixtureId).filter(id => id != null).map(String))
  const schedule = getSchedule().filter(g => g.date >= today && !completedFixtures.has(String(g.id)))
    .sort((a,b) => a.date.localeCompare(b.date))
  const record = getSeasonRecord()
  const players = getRoster().filter(p => p.active).length
  const state = active?.gameState
  return <main className="club">
    <header><span><img src={relayLogo} width="28" height="28" className="rounded-md" alt="" />Dugout Relay</span>
      <button onClick={onTeam} aria-label="Team and roster"><UsersRound size={19}/>{players} {players === 1 ? 'player' : 'players'}</button>
    </header>
    <section className="club-lead">
      <Softball/>
      <p>{gamesOnly ? team?.name : getDivision() || team?.division || 'Mixed slow-pitch'}</p>
      <h1>{gamesOnly ? 'Games' : team?.name || 'My team'}</h1>
      {active && <div className="club-live">
        <strong>{active.setup?.away} {state?.awayScore ?? 0} · {active.setup?.home} {state?.homeScore ?? 0}</strong>
        {state && <p>{state.done ? 'Ready to save' : (state.half === 'top' ? 'Top' : 'Bottom')+' of inning '+state.inning}</p>}
      </div>}
      <button onClick={onStart}>{active ? 'Resume Game' : drafts.default ? 'Continue setup' : 'New Game'}{active || drafts.default ? <ArrowRight size={20}/> : <Plus size={20}/>}</button>
    </section>
    {!gamesOnly && <button className="club-record" onClick={onStats}>
      <span>Season stats <ChevronRight size={17}/></span>
      {Object.entries({Wins:record.W,Losses:record.L,Draws:record.D}).map(([label,n])=><span key={label}><b>{n}</b>{label}</span>)}
    </button>}
    <section>
      <div className="club-title"><h2>Upcoming</h2>{!gamesOnly && <button onClick={onGames}>All games <ChevronRight size={16}/></button>}</div>
      {schedule.length === 0 && <button className="club-row" onClick={onTeam}><CalendarDays/><span>Schedule a game<small>Add a fixture in team settings</small></span><ChevronRight/></button>}
      {schedule.slice(0,gamesOnly ? schedule.length : 3).map(g =>
        <button className="club-row" key={g.id} onClick={()=>onFixture(g)}>
          <time dateTime={g.date}>{dateLabel(g.date).split(' ')[0]}<small>{dateLabel(g.date).split(' ')[1]}</small></time>
          <span>vs {g.opponent}<small>{[g.location,g.time,g.pitch && 'Pitch '+g.pitch,g.gameType].filter(Boolean).join(' · ')}</small></span>
          {drafts['fixture-'+g.id] && <em>Draft</em>}<ChevronRight/>
        </button>)}
    </section>
    <section>
      <div className="club-title"><h2>{gamesOnly ? 'Results' : 'Recent results'}</h2></div>
      {!games.length && <p className="club-empty">Your first saved game will appear here.</p>}
      {games.slice(0,gamesOnly ? games.length : 3).map(g=>{
        const home = g.weAreHome !== false
        return <button key={g.id} className="club-row" onClick={()=>onGame(g)}>
          <em data-result={g.result}>{g.result || '–'}</em>
          <span>vs {home ? g.away : g.home}<small>{dateLabel(g.date)} · {home ? 'Home' : 'Away'}</small></span>
          <b>{home ? g.homeScore : g.awayScore} – {home ? g.awayScore : g.homeScore}</b><ChevronRight/>
        </button>
      })}
    </section>
  </main>
}
