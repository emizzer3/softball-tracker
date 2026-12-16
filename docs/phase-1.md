# Phase 1 handover • 16 December 2026

Baseline commit `9c681fa` passed 185 tests across 29 main files. The viewer worktree contributed another 150 tests to the original default run. Preserve the worktrees and branches. Run `npm test`, `npm run lint` and `npm run build` against the development branch with the CI Node 24 runtime before release. Obtain separate owner approval before committing or pushing. A push to main deploys production.

## Statistical baseline

These definitions describe `computeSeasonStats` in `src/storage.js`. Preserve the baseline for comparison until the team agrees on scoring changes.

| Measure | Current calculation |
| --- | --- |
| Scope | Supplied games or all saved games. Batting excludes opponent appearances. Players are grouped by name. |
| G and W/L/D | Unique game IDs with a batting appearance. Each recorded result counts once per participating batter per game. |
| AB and H | AB excludes BB, HBP and SAC. H sums singles, doubles, triples and home runs. |
| AVG, OBP, SLG | H / AB, (H + BB) / (AB + BB), and total bases / AB respectively. Zero denominators display .000. |
| K% and BB% | K / AB and BB / (AB + BB), expressed as percentages. |
| R and RBI | One run per homer plus named run events. RBI sums saved batting credits. |
| PO, A and E | Putout and runner-out events credit the fielder and optional assister. Error events credit the fielder. Per-game rates use batting G. |
| Pitch estimates | Final balls + final strikes + 1 where both counts exist. Deep counts require four or more estimated pitches. |

Confirm fielding-only appearances, HBP and sacrifice treatment, home-run double counting, pitch estimates and player names shared across seasons before changing totals. Check the same sample games in the scoresheet, player card, season dashboard and viewer.

## Open audit and recovery gates

- [ ] Compare an owner-approved, anonymised historical export with a restored copy in isolated storage. Reconcile roster IDs, team identity, fixtures, game IDs, scores, batting logs and season totals. Preserve the original unchanged. Version 1 exports omit active games, drafts and the sync queue.
- [ ] Document how browser saves will transfer into native installations. Prove rollback before enabling migration. Never silently merge ambiguous player names.
- [ ] Obtain a documented review of deployed Supabase membership, data isolation and viewer permissions, plus a dependency advisory review. Keep credentials and private records out of evidence.
- [ ] Resolve startup pulls overwriting pending changes, retries after failed writes, team-specific queue ownership, active game persistence and deletion propagation before relying on cloud recovery.

## Phone and store checklist

Record build, device, OS, installation method, observed results and outstanding defects for each pass. Browser simulation alone cannot establish physical phone readiness.

- [ ] On iPhone Safari, installed iPhone PWA and Android Chrome, load once, wait for installation, switch to airplane mode and relaunch. Play a full game offline. Force-close after a substitution, restart, undo and redo. Verify score, outs, bases, batting order including wraparound, fielders and history.
- [ ] Exercise small screens, enlarged text, outdoor visibility, one-handed operation, fast innings and low storage. Check that an update during play leaves scoring uninterrupted.
- [ ] Reconnect after closing offline. Verify exactly one completed game, no resurrected deletions and matching season totals across devices. Repeat on native builds.
- [ ] Confirm Apple and Google developer enrolment, account-specific testing requirements, signing ownership, application identifiers and beta testers. Schedule TestFlight and Play closed testing with review time ahead of the 16 March 2027 launch target.
- [ ] Prepare privacy disclosures, support and account deletion routes, review access, store artwork and screenshots. Verify data recovery on an upgrade and agree on a staged rollout and rollback plan.

## Isolated browser check

On a fresh 375 × 667 Chromium touch viewport, the original production build returned a blank offline page after one online visit. With the revised worker, wait for service worker readiness, disconnect, reload, resume a synthetic local game, tap +Ball, reload and resume. The saved count was one and the tracker fit the viewport. This checks browser persistence only. Cloud reconciliation and physical device testing remain open.
