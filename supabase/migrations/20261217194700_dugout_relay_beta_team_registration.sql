begin;

alter table team_security.beta_teams
  add column created_by uuid unique references auth.users(id) on delete set null;

create function team_security.create_beta_team(team_name text, league_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  account_id uuid := auth.uid();
  new_id uuid;
begin
  if account_id is null or not exists (
    select 1 from auth.users u where u.id = account_id and u.email_confirmed_at is not null
  ) then
    raise exception 'Verify your email before creating a beta team' using errcode = '42501';
  end if;
  if coalesce(length(btrim(team_name)), 0) not between 1 and 80
    or coalesce(length(btrim(league_name)), 0) not between 1 and 80 then
    raise exception 'Enter a team and league name of 1 to 80 characters' using errcode = '22023';
  end if;

  -- Serialise retries by this account before inserting the team and membership.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(account_id::text, 3));
  select team_id into new_id from team_security.beta_teams where created_by = account_id;
  if new_id is not null then return new_id; end if;

  new_id := gen_random_uuid();
  insert into public.teams(id, name, division, pin_hash, short_id)
    values (new_id, btrim(team_name), btrim(league_name), 'beta-auth-only',
      'BETA-' || upper(substr(new_id::text, 1, 8)));
  insert into public.team_memberships(team_id, user_id, role)
    values (new_id, account_id, 'owner');
  insert into team_security.beta_teams(team_id, created_by) values (new_id, account_id);
  return new_id;
end;
$$;
revoke all on function team_security.create_beta_team(text, text) from public, anon, authenticated;
grant execute on function team_security.create_beta_team(text, text) to authenticated;

create function public.create_beta_team(team_name text, league_name text)
returns uuid language sql security invoker set search_path = '' as $$
  select team_security.create_beta_team(team_name, league_name)
$$;
revoke all on function public.create_beta_team(text, text) from public, anon, authenticated;
grant execute on function public.create_beta_team(text, text) to authenticated;

commit;
