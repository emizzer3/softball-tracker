// Fictional practice data for the standalone web beta.
const practice = {
  "team": {
    "name": "Wildcats",
    "setupComplete": true,
    "teamId": "local",
    "division": "Practice"
  },
  "roster": [
    {
      "id": "practice-1",
      "name": "Tom Bennett",
      "type": "BBH",
      "active": true
    },
    {
      "id": "practice-2",
      "name": "Millie Harris",
      "type": "SBH",
      "active": true
    },
    {
      "id": "practice-3",
      "name": "Oliver White",
      "type": "BBH",
      "active": true
    },
    {
      "id": "practice-4",
      "name": "Beth Davies",
      "type": "SBH",
      "active": true
    }
  ],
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
      "roster": [
        {
          "id": "practice-1",
          "name": "Tom Bennett",
          "type": "BBH",
          "active": true
        },
        {
          "id": "practice-2",
          "name": "Millie Harris",
          "type": "SBH",
          "active": true
        },
        {
          "id": "practice-3",
          "name": "Oliver White",
          "type": "BBH",
          "active": true
        },
        {
          "id": "practice-4",
          "name": "Beth Davies",
          "type": "SBH",
          "active": true
        }
      ],
      "battingOrder": [
        "Tom Bennett",
        "Millie Harris",
        "Oliver White",
        "Beth Davies"
      ],
      "fieldingLineup": {},
      "playerPositions": {}
    },
    "battingOrder": [
      "Tom Bennett",
      "Millie Harris",
      "Oliver White",
      "Beth Davies"
    ],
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
