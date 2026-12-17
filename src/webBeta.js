import { FIELD_H, FIELD_W } from './components/softballFieldConstants'
import { createActiveGame, score } from './scoring'

// Fictional practice data for the standalone web beta.
const practiceRoster = [
  { id: 'practice-1', name: 'Tom Bennett', type: 'BBH', active: true },
  { id: 'practice-2', name: 'Millie Harris', type: 'SBH', active: true },
  { id: 'practice-3', name: 'Oliver White', type: 'BBH', active: true },
  { id: 'practice-4', name: 'Beth Davies', type: 'SBH', active: true },
  { id: 'practice-5', name: 'George Wilson', type: 'BBH', active: true },
  { id: 'practice-6', name: 'Charlotte Evans', type: 'SBH', active: true },
  { id: 'practice-7', name: 'Harry Clarke', type: 'BBH', active: true },
  { id: 'practice-8', name: 'Amelia Hughes', type: 'SBH', active: true },
  { id: 'practice-9', name: 'Jack Morgan', type: 'BBH', active: true },
  { id: 'practice-10', name: 'Sophie Taylor', type: 'SBH', active: true },
]
const practiceBattingOrder = practiceRoster.map(player => player.name)

const practice = {
  "team": {
    "name": "Wildcats",
    "setupComplete": true,
    "teamId": "local",
    "division": "Practice"
  },
  "roster": practiceRoster,
  "division": "Practice",
  "games": [],
  "active_game": {
    "setup": {
      "id": "practice",
      "practice": true,
      "date": "2026-12-17",
      "gameType": "Friendly",
      "innings": 7,
      "home": "Falcons",
      "away": "Wildcats",
      "weAreHome": false,
      "roster": practiceRoster,
      "battingOrder": practiceBattingOrder,
      "fieldingLineup": {},
      "playerPositions": {}
    },
    "battingOrder": practiceBattingOrder,
    "gameState": {
      "inning": 2,
      "half": "top",
      "outs": 1,
      "balls": 0,
      "strikes": 0,
      "bases": [
        false,
        false,
        true
      ],
      "runners": [
        null,
        null,
        "Millie Harris"
      ],
      "batterIndex": 3,
      "homeScore": 0,
      "awayScore": 2,
      "atBats": [],
      "playLog": [],
      "fieldingLog": {},
      "done": false,
      "inningScores": [
        {
          "home": 0,
          "away": 2
        },
        {
          "home": 0,
          "away": 0
        },
        {
          "home": 0,
          "away": 0
        },
        {
          "home": 0,
          "away": 0
        },
        {
          "home": 0,
          "away": 0
        },
        {
          "home": 0,
          "away": 0
        },
        {
          "home": 0,
          "away": 0
        }
      ]
    },
    "history": [],
    "redoStack": []
  }
}

export function seedWebBetaPractice() {
  if (import.meta.env.VITE_WEB_BETA !== 'true' ||
      !new URLSearchParams(location.search).has('practice')) return
  const hasExistingData = Object.keys(localStorage).some(key =>
    key.startsWith('sft_') && key !== 'sft_storage_version')
  if (hasExistingData) return
  for (const [key, value] of Object.entries(practice)) {
    localStorage.setItem('sft_' + key, JSON.stringify(value))
  }
}


export function newBetaPractice() {
  const game = structuredClone(practice.active_game)
  game.setup.id = 'beta-practice-' + crypto.randomUUID()
  game.setup.betaSubmission = crypto.randomUUID()
  game.setup.date = new Date().toISOString().slice(0, 10)
  return game
}

export const webBetaEnabled = import.meta.env.VITE_WEB_BETA === 'true'

const sampleHalfInnings = {
  rally: ['1B', '1B', 'HR', 'F', 'G', 'K'],
  double: ['1B', '2B', 'F', '1B', 'G', 'K'],
  walk: ['BB', 'F', '2B', 'G', 'K'],
  triple: ['3B', '1B', 'G', 'F', 'K'],
  quiet: ['F', '1B', 'G', 'K'],
  clean: ['G', 'F', 'K'],
}
const samplePositions = ['P', 'C', '1B', '2B', '3B', 'SS', 'LF', 'LC', 'RC', 'RF']
const sampleFieldingLineup = Object.fromEntries(samplePositions.map((position, index) =>
  [position, practiceBattingOrder[index]]))

function sampleGame(id, date, opponent, awayHalves, homeHalves) {
  const setup = {
    id, date, gameType: 'Friendly', home: opponent, away: practice.team.name,
    weAreHome: false, innings: awayHalves.length, roster: practiceRoster,
    battingOrder: practiceBattingOrder, fieldingLineup: sampleFieldingLineup,
    playerPositions: Object.fromEntries(samplePositions.map((position, index) =>
      [practiceBattingOrder[index], position])),
  }
  let game = createActiveGame(setup)
  for (let inning = 0; inning < setup.innings; inning++) {
    for (const [home, half] of [[false, awayHalves[inning]], [true, homeHalves[inning]]]) {
      for (const code of sampleHalfInnings[half]) {
        if (game.gameState.done) break
        const play = game.gameState.atBats.length
        const depth = { '1B': 0.5, '2B': 0.35, '3B': 0.24, HR: 0.1 }[code]
        const hitLocation = !home && depth ? {
          x: Math.round(FIELD_W * (0.28 + (play % 7) * 0.07)),
          y: Math.round(FIELD_H * depth),
        } : null
        const fielder = { G: '1B', F: ['LF', 'LC', 'RC', 'RF'][inning % 4], K: 'C' }[code]
        const extraPlayLog = home && fielder ? [{
          type: 'putout', inning: inning + 1, half: 'bottom',
          fielder: sampleFieldingLineup[fielder],
          ...(code === 'G' && { assister: sampleFieldingLineup.SS }),
        }] : []
        game = score(game, {
          type: 'outcome', id: play + 1, code, hitLocation, extraPlayLog,
          opponentType: 'BBH',
        })
      }
    }
  }

  const { atBats, playLog, fieldingLog, inningScores, homeScore, awayScore } = game.gameState
  return {
    ...setup, atBats, playLog, fieldingLog, inningScores, homeScore, awayScore,
    result: awayScore > homeScore ? 'W' : awayScore < homeScore ? 'L' : 'D',
  }
}

export const sampleSeason = webBetaEnabled ? {
  teamName: 'Wildcats sample stats',
  sft_roster: practiceRoster,
  sft_games: [
    sampleGame('sample-1', '2026-05-07', 'Falcons',
      ['rally', 'quiet', 'double', 'clean', 'walk', 'triple', 'quiet'],
      ['clean', 'triple', 'quiet', 'double', 'quiet', 'double', 'clean']),
    sampleGame('sample-2', '2026-05-14', 'Badgers',
      ['quiet', 'walk', 'double', 'quiet', 'rally', 'clean', 'double'],
      ['rally', 'quiet', 'double', 'triple', 'quiet', 'rally', 'double']),
    sampleGame('sample-3', '2026-05-21', 'Kestrels',
      ['double', 'rally', 'clean', 'triple', 'quiet', 'double', 'walk'],
      ['walk', 'double', 'rally', 'quiet', 'clean', 'quiet', 'double']),
  ],
} : null
