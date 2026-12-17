begin;

-- One registry per environment. Existing staging fixtures remain unlabelled.
create table team_security.beta_teams (
  team_id uuid primary key references public.teams(id) on delete cascade,
  environment text not null default 'beta' check (environment = 'beta'),
  enrolled_at timestamptz not null default now()
);

create table team_security.beta_daily_usage (
  utc_day date not null,
  event_kind text not null check (event_kind in ('scorer_opened','game_saved','practice_saved')),
  total bigint not null default 0 check (total >= 0),
  environment text not null default 'beta' check (environment = 'beta'),
  primary key (utc_day, event_kind)
);

create table team_security.beta_practice_results (
  submission uuid primary key,
  utc_day date not null,
  home_runs integer not null check (home_runs between 0 and 999),
  away_runs integer not null check (away_runs between 0 and 999),
  innings integer not null check (innings between 1 and 99),
  plate_appearances integer not null check (plate_appearances between 0 and 1500),
  environment text not null default 'beta' check (environment = 'beta'),
  record_kind text not null default 'practice' check (record_kind = 'practice')
);

create table team_security.beta_receipts (
  submission uuid primary key,
  utc_day date not null
);

alter table team_security.beta_teams enable row level security;
alter table team_security.beta_daily_usage enable row level security;
alter table team_security.beta_practice_results enable row level security;
alter table team_security.beta_receipts enable row level security;
revoke all on team_security.beta_teams, team_security.beta_daily_usage,
  team_security.beta_practice_results, team_security.beta_receipts from public, anon, authenticated;

-- The invoker wrapper is exposed to the API. The restricted writer lives in
-- the existing internal schema. It authorizes the caller before storing data.
create function team_security.record_beta_activity(
  target_team uuid, submission uuid, event_kind text,
  home_runs integer, away_runs integer, innings integer, plate_appearances integer
) returns void language plpgsql security definer set search_path = '' as $$
declare
  received_on date := (now() at time zone 'UTC')::date;
begin
  if not exists (select 1 from team_security.beta_teams t where t.team_id = target_team)
    or not team_security.has_role(target_team, array['owner','manager','scorer']) then
    raise exception 'Beta team access required' using errcode = '42501';
  end if;

  if submission is null or event_kind is null
    or event_kind not in ('scorer_opened','game_saved','practice_saved') then
    raise exception 'Invalid beta event' using errcode = '22023';
  end if;
  if event_kind = 'practice_saved' then
    if home_runs is null or away_runs is null or innings is null or plate_appearances is null
      or home_runs not between 0 and 999 or away_runs not between 0 and 999
      or innings not between 1 and 99 or plate_appearances not between 0 and 1500 then
      raise exception 'Invalid practice summary' using errcode = '22023';
    end if;
  elsif home_runs is not null or away_runs is not null or innings is not null or plate_appearances is not null then
    raise exception 'Unexpected beta event fields' using errcode = '22023';
  end if;

  insert into team_security.beta_receipts values (submission, received_on) on conflict do nothing;
  if not found then return; end if;

  insert into team_security.beta_daily_usage values (received_on, event_kind, 1)
  on conflict on constraint beta_daily_usage_pkey do update set total = team_security.beta_daily_usage.total + 1;

  if event_kind = 'practice_saved' then
    insert into team_security.beta_practice_results
      (submission, utc_day, home_runs, away_runs, innings, plate_appearances)
      values (submission, received_on, home_runs, away_runs, innings, plate_appearances);
  end if;
end;
$$;

revoke all on function team_security.record_beta_activity(uuid, uuid, text, integer, integer, integer, integer)
  from public, anon, authenticated;
grant execute on function team_security.record_beta_activity(uuid, uuid, text, integer, integer, integer, integer)
  to authenticated;

create function public.record_beta_activity(
  target_team uuid, submission uuid, event_kind text,
  home_runs integer default null, away_runs integer default null,
  innings integer default null, plate_appearances integer default null
) returns void language sql security invoker set search_path = '' as $$
  select team_security.record_beta_activity(target_team, submission, event_kind,
    home_runs, away_runs, innings, plate_appearances)
$$;

revoke all on function public.record_beta_activity(uuid, uuid, text, integer, integer, integer, integer)
  from public, anon, authenticated;
grant execute on function public.record_beta_activity(uuid, uuid, text, integer, integer, integer, integer)
  to authenticated;

commit;
