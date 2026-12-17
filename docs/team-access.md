# Team access rollout

The migration requires verified Supabase Auth accounts and a membership for each team a person can access. Legacy team codes and PINs cannot grant access. Existing teams and game records stay in place.

| Role | Read team data | Save games | Edit roster and settings | Manage members |
| --- | --- | --- | --- | --- |
| Owner | Yes | Yes | Yes | Yes |
| Manager | Yes | Yes | Yes | |
| Scorer | Yes | Yes | | |
| Viewer | Yes | | | |

Games currently sync as a single collection. A scorer can replace that collection, including removing games. Restricting edits to an individual game requires a different storage model.

1. Back up the database and test the migration on a staging restore. The migration expects the legacy schema and stops if either existing table already has policies.
2. Verify account ownership and record the authorised user IDs for each existing team. Seed these owners using a privileged migration. Resolve unmapped teams before releasing cloud access.
3. Connect the app to Supabase Auth and replace PIN-based joins and public viewer links with authenticated membership. Use the owner-only `set_team_member` function to manage members. A null role revokes a membership. Owners must exist in Auth before assignment and a database administrator must handle owner transfers.
4. Rehearse online scoring, an offline save followed by reconnection, member revocation, and all four roles on staging. Check that switching accounts clears or partitions the previous user's cloud cache while preserving unsynced games for their owner.
5. Coordinate enabling cloud sync with deploying the policies and updated clients. Existing versions use anonymous access and will lose cloud access under these policies. Treat a staged rollout or extended pause as the recovery option while access is being repaired.

The isolated Postgres rehearsal uses fake accounts and fixtures. It verifies policies and grants. The separate Free-plan staging project also passed real password sign-in with synthetic accounts, verified owner assignment, member updates, viewer and outsider restrictions, and revocation. A scorer finished a game with database requests blocked, simulated a storage reload, reconnected and synced one completed game. Device testing remains open.

## Test and deploy the authenticated app

Set `VITE_TEAM_AUTH=true`, `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` for the intended environment. Use that environment's public client key. The app uses password sign-in and email verification. Configure the Auth site URL and redirect allowlist before inviting people. The app keeps the previous account's cloud records and pending changes on the device and requires a separate browser profile for a different scorer. Signed-in viewers fetch team data without replacing the scoring device's saved games.

For each production team, have the operator confirm that a verified Auth account belongs to the intended owner, then assign the matching team and account UUIDs in a privileged session:

```sql
insert into public.team_memberships (team_id, user_id, role)
values ('<confirmed team UUID>', '<verified Auth account UUID>', 'owner');
```

The database rejects unverified accounts. The owner adds other verified accounts from the Team screen. Legacy team PINs cannot be used to claim ownership. Production remains paused until the owner mappings are confirmed and the rollout is approved.
