# Beta cloud data

The hosted beta uses the separate staging project. Production remains paused.
Do not reuse production credentials in the beta build.

- Build with VITE_WEB_BETA=true, VITE_TEAM_AUTH=true and the staging public
  client URL and publishable key. These variables belong in the build environment.
- Verified accounts can create a beta team. The private beta team registry tags
  its team-scoped records through the team ID. Existing synthetic staging teams
  and production records retain their original classification.
- Team saves use the existing authenticated offline queue and row-level policies.
  A beta owner can export an existing local backup before joining, then restore a
  matching backup into an empty beta team. A restore requires an explicit action.
- Usage counts are opt-in and aggregated by UTC day. Completed practice
  summaries can be explicitly shared, queued offline and retried with the same
  receipt. Practice does not enter the team’s game collection. The private
  reporting tables do not store email, team ID, player names or device IDs.
- Configure the beta URLs in Auth, set up external verification email delivery,
  then test a non-project email account and a physical device before inviting teams.
