# Viewer Mode: Season Stats Parity — Design

**Date:** 2026-07-15

## Goal

Teammates using the read-only Viewer page (`?view=SHORT_ID`, no PIN) should be able to see everything a manager sees in the in-app Season Stats page — including the player card gallery — instead of the older, narrower 3-tab view Viewer mode was left with. Bring Viewer mode to full tab parity with `SeasonStatsPage`, and fix the underlying data-layer assumptions that currently make that impossible (some stat functions hardcode `localStorage` reads, which would show the viewer's own empty local data instead of the fetched team data).

## Current state

- `SeasonStatsPage.jsx` (in-app, PIN-holder only) has 5 tabs: Batting, Team, Players, Cards, Trends. Cards renders a gallery of `PlayerCardModal`/`CardFront` cards, and Team includes BBH/SBH group stats + RISP/LOB/GIDP situational stats.
- `ViewerPage.jsx` (read-only, reachable via shared URL, driven by `loadViewerData(shortId)` which fetches `sft_games`/`sft_roster`/`sft_schedule`/`sft_active_game` from Supabase without writing to local storage) has only 3 tabs: Batting, Trends (runs-per-game + spray charts combined), Insights (streaks/outs — equivalent to `SeasonStatsPage`'s Players tab). It has no Cards tab and no Team tab.
- Both pages duplicate a large amount of code: `SprayDiamond`, `Sparkline`, the season-record banner, and most of the Trends/Players tab bodies are copy-pasted between the two files.
- Two `storage.js` functions cannot work correctly against Viewer mode's fetched data as written today:
  - `computePlayerCard(playerName, gamesInput)` accepts an optional games override but always calls `getRoster()` internally for the player's BBH/SBH `type`.
  - `computeGroupStats()` takes no arguments at all — always reads `getRoster()` and calls `computeSeasonStats()` (which defaults to `getGames()`) internally.
  - `PlayerCardModal` calls `computePlayerCard(name)` with no override, so it always resolves against the local browser's storage, not fetched remote data.

## Architecture

Extract the tab bodies and shared widgets out of `SeasonStatsPage.jsx` into `src/components/season-stats/`, each taking `games`/`roster` (and any already-computed `stats`) as props instead of reading `localStorage` directly. Both `SeasonStatsPage` and `ViewerPage` become thin wrappers around the same components:

- `SeasonStatsPage` feeds them `getGames()` / `getRoster()`.
- `ViewerPage` feeds them `data.sft_games` / `data.sft_roster` (already present in `loadViewerData`'s result via `SYNC_KEYS`, just not currently used by `ViewerPage`).

This is the piece that guarantees the two views can't silently drift apart again next time a stats feature is added — a new tab or stat gets written once and both pages pick it up.

```
src/components/season-stats/
  SprayDiamond.jsx        — extracted, unchanged behavior (dots, label, highlightBatter, onDotTap, selectedIdx props)
  Sparkline.jsx            — extracted, unchanged behavior
  SeasonRecordBanner.jsx   — extracted small W/L/D banner (currently duplicated verbatim in both pages)
  StatGuideSheet.jsx       — extracted (gives Viewer mode the "Guide" button for free)
  PlayerDetailModal.jsx    — extracted, takes a `games` prop, calls computePlayerGameLog(name, games)
  BattingTab.jsx           — main batting table + BBH/SBH group table + fielding + pitch-patience sub-tables
  TeamTab.jsx              — runs-per-game bar chart, hits-by-type bar chart, RISP/LOB/GIDP situational stats
  PlayersTab.jsx           — streaks (hot/cold), season trajectory, outs breakdown
  CardsTab.jsx             — player card gallery grid, opens PlayerCardModal on tap
  TrendsTab.jsx            — season spray chart (with batter filter) + per-game spray chart grid
```

Each tab owns its own transient UI state internally (e.g. `tappedBar` in `TeamTab`, `sprayFilter`/`selectedDot` in `TrendsTab`) rather than lifting it to the parent page — only one tab is visible at a time, so this keeps both page wrappers trivial and avoids threading unrelated state through props.

## Data layer changes (`src/storage.js`)

- `computePlayerCard(playerName, gamesInput, rosterInput)` — add the 3rd optional param; falls back to `getRoster()` when omitted, preserving existing `SeasonStatsPage` call sites unchanged.
- `computeGroupStats(gamesInput, rosterInput)` — add both optional params, following the same fallback pattern already used by `computeSeasonStats`, `computeRunsPerGame`, `computeSituationalStats`, and `computePlayerGameLog`. Internally calls `computeSeasonStats(gamesInput)` instead of the no-arg `computeSeasonStats()`.

## `PlayerCardModal` changes

Add optional `games`/`roster` props, threaded into `computePlayerCard(name, games, roster)`:
- `SeasonStatsPage` renders `<PlayerCardModal name={viewCardPlayer} onClose={...} />` — omitted, unchanged behavior (falls back to local storage).
- `ViewerPage` renders `<PlayerCardModal name={viewCardPlayer} games={data.sft_games} roster={data.sft_roster} onClose={...} />`.

Download (PNG capture via `html-to-image`) and Print keep working unmodified — they only read the DOM the modal already rendered, not storage.

## `ViewerPage` changes

Rebuilt on the shared tab components, keeping the viewer-specific chrome that has no equivalent in `SeasonStatsPage`: header + "Viewer mode" badge, active-game-in-progress card, upcoming fixtures list, and the Refresh button. Tab set, order, and labels become identical to `SeasonStatsPage`: Batting, Team, Players, Cards, Trends (replacing the old Batting/Trends/Insights layout — "Insights" is renamed/repositioned to match "Players").

## Out of scope

- The "Game History" list (past games with date/opponent/score/result) that appears at the bottom of `SeasonStatsPage` is **not** added to Viewer mode in this round.
- Drilling into an individual game's Scoresheet or Summary page from Viewer mode is **not** part of this change.

## Testing

- `computePlayerCard` and `computeGroupStats`: new unit tests covering the explicit-override arguments (games/roster passed in vs. omitted/falling back to local storage).
- Each extracted `season-stats` component gets its own render test in isolation (given `games`/`roster` props, does it show the right numbers).
- `ViewerPage`: existing tests in `ViewerPage.test.jsx` don't assert old tab labels/copy, so they keep passing unchanged. New tests added for the Cards tab and Team tab rendering from `sft_games`/`sft_roster` fetched data — confirming they do **not** depend on the browser's own `localStorage` (a regression here would silently show blank/wrong cards to teammates).
- `SeasonStatsPage`: existing tests should keep passing since its observable behavior doesn't change, only its internal composition.
