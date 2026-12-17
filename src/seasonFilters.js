export function seasonYear(game) {
  return typeof game.date === 'string' ? (/^(\d{4})-\d{2}-\d{2}(?:$|T)/.exec(game.date)?.[1] ?? '') : ''
}

export function filterSeasonGames(games, year, gameType) {
  return games.filter(game => (!year || seasonYear(game) === year) &&
    (!gameType || game.gameType === gameType))
}
