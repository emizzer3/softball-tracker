# Scorer Invite Link — Design

**Goal:** Let a new scorer join an existing cloud team by tapping a link, instead of inventing a team during onboarding and then hand-typing a Team ID.

**Context:** A new scorer was handed the app URL and got lost. Today a fresh install hits `OnboardingPage` first, which demands a team name, division, and admin PIN — all meaningless for someone *joining* a team. They then reach `CloudConnectPage`, where "Create a new team" is the primary button and "Load existing team" is a quieter form underneath. The scorer typed the team name in lowercase and created a duplicate team in Supabase instead of joining.

This design removes both traps: an invite link that skips onboarding entirely, and a `CloudConnectPage` where joining is a peer of creating rather than an afterthought.

## Invite link

The existing "☁️ Your Team ID" card in `AdminPage.jsx` (currently the Team ID display, a copy-ID button, and "🔗 Copy viewer link") gains a third button: **🔗 Copy invite link**, producing `${origin}${pathname}?join=${shortId}`.

The two link buttons get labels that distinguish who they're for, since they grant different things:

- **Viewer link** (`?view=`) — read-only, for parents and players.
- **Invite link** (`?join=`) — for a co-scorer who will enter data. Still requires the PIN, communicated separately.

The link carries the Team ID only. The PIN is never in the URL, so a forwarded message doesn't grant access.

## Join route

`App.jsx` reads a `?join=` param alongside the existing `?view=` viewer mode. `?view=` takes precedence if both are somehow present.

Behaviour by device state:

| Device state | Behaviour |
|---|---|
| No team configured (fresh install — the expected case) | Skip `OnboardingPage`; render `CloudConnectPage` in join mode with the Team ID pre-filled |
| Team already configured | Show a confirmation first: joining replaces the data on this device. On confirm, proceed to join mode as above; on cancel, fall through to the normal app with the existing team untouched |
| Game in progress (`getActiveGame()`) | Refuse; tell them to finish the game first |

The confirmation and the active-game block are required because `pullAllData` (`sync.js`) overwrites synced localStorage keys unconditionally — a tapped link must never silently wipe a device, least of all mid-game.

## Team name confirmation

New export in `sync.js`:

```js
lookupTeamByShortId(shortId) // → { teamId, shortId, name, division }
```

A PIN-less `teams` select by `short_id`, relying on the same anonymous read `loadViewerData` already uses. It does not touch localStorage and does not return `pin_hash`.

The join screen calls it immediately on arrival via a link, and on blur of the Team ID field when entered manually, so it can show *"Joining **The Renegades** · Bristol Division 2"* before the scorer types anything. Two benefits: they can confirm it's the right team, and a mistyped or dead ID fails immediately with "Team not found" rather than after a pointless PIN attempt.

## CloudConnectPage restructure

Three states, replacing today's two (`null` and `'create'`):

**`chooser`** — two equal-weight options:

- *Join an existing team* — "Have an invite link or Team ID?"
- *Create a new team* — "Only if you're setting up a brand-new team."

Neither is styled as the default action. "Continue without cloud sync" stays as the quiet escape at the bottom, unchanged.

**`join`** — Team ID field, the team-name confirmation banner, PIN field, submit. The Team ID is pre-filled and read-only when arrived at via a link; editable when the scorer chose "Join" manually from the chooser.

**`create`** — unchanged from today.

### Two writes on successful join

Both follow from skipping onboarding, and apply to *both* join paths (link and manual) so there is a single code path:

1. **Name and division come from the cloud team.** Today `handleLoad` spreads the local config and keeps whatever name the user typed during onboarding. On the link path there is no typed name at all, so the values from `loadTeamByShortId` are the only ones available. `sft_team` is written with the cloud `name`, `division`, the `teamId`, the `shortId`, and `setupComplete: true`.

2. **The verified PIN is stored locally** via `setPin(pin)`. Without this, `getPin()` falls back to its `'1234'` default (`storage.js`), so the joiner's Admin gate would reject the real team PIN and accept a guessable one. The scorer has just proved they know the PIN by matching `pin_hash`, so storing it locally is sound. `sft_pin` is deliberately excluded from `SYNC_KEYS` (`sync.js`), so this is a local-only write and does not touch the authoritative `teams.pin_hash`.

## Error handling

| Condition | Message |
|---|---|
| Unknown or mistyped Team ID (at lookup) | "Team not found — check the link." |
| Wrong PIN | Existing "Wrong PIN." from `loadTeamByShortId`; Team ID preserved |
| Offline, or Supabase not configured | "You need to be online to join a team." |
| Join link tapped with a game in progress | Refused, with an instruction to finish the game first |

Joining is inherently online — there is no offline fallback to design.

## Testing

Extending `src/tests/CloudConnectPage.test.jsx`, mocking Supabase via `_setClientForTesting` as the existing suites do:

- Chooser renders both options; "Create a new team" is not the privileged/default action.
- `?join=RNG-4821` renders join mode with the Team ID pre-filled, and `OnboardingPage` is not rendered.
- Lookup failure shows "Team not found" and never prompts for a PIN.
- Successful join writes cloud `name`, `division`, `teamId`, `shortId`, `setupComplete`, and the local PIN.
- Wrong PIN keeps the scorer on the join screen with the Team ID intact.
- A device with existing data gets the replace-data confirmation before any pull.
- A device with an active game is blocked outright.

`OnboardingPage.test.jsx` and `AdminPage.viewerlink.test.jsx` cover adjacent behaviour and must keep passing; the invite-link button is asserted in the Admin suite.

## Out of scope

- **Case-insensitive duplicate-team check in `createTeam`.** The bug that let "the renegades" create a second Renegades team is still live. Deliberately deferred: with joining promoted to a peer of creating, the accidental-create path is much less likely to be taken.
- Single-use or expiring join codes.
- Removing the stray duplicate team already in Supabase.
