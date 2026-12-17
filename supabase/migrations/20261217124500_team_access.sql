begin;

-- Permissive policies combine with OR. Refuse to layer over unknown grants.
do $$
begin
  if exists (select 1 from pg_catalog.pg_policies
             where schemaname = 'public' and tablename in ('teams', 'team_data')) then
    raise exception 'Review existing team access policies before applying this migration';
  end if;
end
$$;

create schema if not exists team_security;
revoke all on schema team_security from public, anon, authenticated;
grant usage on schema team_security to authenticated;

create table public.team_memberships (
  team_id uuid not null references public.teams(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete restrict,
  role text not null check (role in ('owner', 'manager', 'scorer', 'viewer')),
  primary key (team_id, user_id)
);
create function team_security.require_verified_account()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from auth.users where id = new.user_id and email_confirmed_at is not null) then
    raise exception 'A verified account is required' using errcode = '22023';
  end if;
  return new;
end
$$;
revoke all on function team_security.require_verified_account() from public, anon, authenticated;
create trigger require_verified_account before insert or update on public.team_memberships
for each row execute function team_security.require_verified_account();

create index on public.team_memberships (user_id, team_id);
alter table public.team_memberships enable row level security;

revoke all on public.teams, public.team_data, public.team_memberships
  from public, anon, authenticated;
revoke select (pin_hash) on public.teams from public, anon, authenticated;
grant select (id, name, division, short_id, created_at) on public.teams to authenticated;
grant select on public.team_memberships to authenticated;
grant select, insert, update, delete on public.team_data to authenticated;

create function team_security.has_role(target_team uuid, allowed_roles text[])
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.team_memberships m
    where m.team_id = target_team and m.user_id = (select auth.uid())
      and m.role = any(allowed_roles)
  )
$$;
revoke all on function team_security.has_role(uuid, text[]) from public, anon, authenticated;
grant execute on function team_security.has_role(uuid, text[]) to authenticated;

alter table public.teams enable row level security;
alter table public.team_data enable row level security;

create policy team_membership_list on public.team_memberships
for select to authenticated using (
  user_id = (select auth.uid()) or
  team_security.has_role(team_id, array['owner'])
);

create policy team_read on public.teams for select to authenticated using (
  team_security.has_role(id, array['owner', 'manager', 'scorer', 'viewer'])
);

create policy team_data_read on public.team_data for select to authenticated using (
  team_security.has_role(team_id, array['owner', 'manager', 'scorer', 'viewer'])
  and key in ('roster', 'games', 'division', 'teams', 'tournaments', 'schedule')
);

create function team_security.can_write(target_team uuid, data_key text)
returns boolean
language sql stable security invoker set search_path = ''
as $$
  select case
    when data_key = 'games' then
      team_security.has_role(target_team, array['owner', 'manager', 'scorer'])
    when data_key in ('roster', 'division', 'teams', 'tournaments', 'schedule') then
      team_security.has_role(target_team, array['owner', 'manager'])
    else false
  end
$$;
revoke all on function team_security.can_write(uuid, text) from public, anon, authenticated;
grant execute on function team_security.can_write(uuid, text) to authenticated;

create policy team_data_insert on public.team_data for insert to authenticated
with check (team_security.can_write(team_id, key));
create policy team_data_update on public.team_data for update to authenticated
using (team_security.can_write(team_id, key))
with check (team_security.can_write(team_id, key));
create function team_security.keep_team_data_identity()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if (new.id, new.team_id, new.key) is distinct from (old.id, old.team_id, old.key) then
    raise exception 'Team data identity cannot change' using errcode = '22023';
  end if;
  return new;
end
$$;

create trigger keep_team_data_identity before update on public.team_data
for each row execute function team_security.keep_team_data_identity();

create policy team_data_delete on public.team_data for delete to authenticated
using (team_security.can_write(team_id, key));

-- Owners can add an existing account, change its role, or revoke membership.
-- Bootstrap verified team owners separately using a privileged database role.
create function public.set_team_member(target_team uuid, target_user uuid, new_role text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not team_security.has_role(target_team, array['owner']) then
    raise exception 'Team owner required' using errcode = '42501';
  end if;
  if new_role is not null and new_role not in ('manager', 'scorer', 'viewer') then
    raise exception 'Unsupported team role' using errcode = '22023';
  end if;
  if exists (select 1 from public.team_memberships
             where team_id = target_team and user_id = target_user and role = 'owner') then
    raise exception 'Owner changes require a database administrator' using errcode = '42501';
  end if;
  if new_role is null then
    delete from public.team_memberships
    where team_id = target_team and user_id = target_user and role <> 'owner';
  else
    insert into public.team_memberships (team_id, user_id, role)
    values (target_team, target_user, new_role)
    on conflict (team_id, user_id) do update set role = excluded.role
    where team_memberships.role <> 'owner';
  end if;
end
$$;

revoke all on function public.set_team_member(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.set_team_member(uuid, uuid, text) to authenticated;

commit;
