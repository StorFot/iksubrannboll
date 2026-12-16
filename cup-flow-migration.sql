-- Cup registrations, generated schedules, match reports, standings and playoffs.
-- Apply once after supabase-migration.sql. All operations are safe to re-run.

alter table public.cups
  add column if not exists max_teams integer not null default 25
    check (max_teams between 1 and 25);
create unique index if not exists cups_name_year_unique
  on public.cups (lower(name), year);

alter table public.teams
  add column if not exists team_admin_user_id uuid references auth.users(id) on delete set null;

alter table public.cup_matches
  add column if not exists scheduled_at timestamptz,
  add column if not exists field_name text,
  add column if not exists round_name text,
  add column if not exists playoff_round integer,
  add column if not exists bracket_position integer;
create unique index if not exists cup_matches_bracket_position_unique
  on public.cup_matches(cup_id, playoff_round, bracket_position)
  where phase = 'playoff' and playoff_round is not null and bracket_position is not null;

create table if not exists public.cup_registrations (
  id uuid primary key default gen_random_uuid(),
  cup_id uuid not null references public.cups(id) on delete cascade,
  team_id uuid references public.teams(id) on delete set null,
  requested_team_name text not null check (length(trim(requested_team_name)) between 2 and 80),
  registered_by uuid not null references auth.users(id) on delete restrict,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  group_name text,
  decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists cup_registrations_active_name_unique
  on public.cup_registrations(cup_id, lower(trim(requested_team_name)))
  where status in ('pending', 'approved');
create unique index if not exists cup_registrations_active_team_unique
  on public.cup_registrations(cup_id, team_id)
  where team_id is not null and status in ('pending', 'approved');
create index if not exists cup_registrations_cup_status_idx
  on public.cup_registrations(cup_id, status, created_at);

create table if not exists public.cup_group_advancement (
  cup_id uuid not null references public.cups(id) on delete cascade,
  group_name text not null,
  teams_qualifying integer not null check (teams_qualifying between 1 and 25),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (cup_id, group_name)
);

alter table public.match_result_reports
  add column if not exists match_id uuid references public.cup_matches(id) on delete cascade,
  add column if not exists cup_id uuid references public.cups(id) on delete cascade,
  add column if not exists decision_status text not null default 'pending'
    check (decision_status in ('pending', 'accepted', 'adjusted', 'rejected'));
create index if not exists match_result_reports_match_idx
  on public.match_result_reports(match_id, created_at desc);
create unique index if not exists match_result_reports_one_pending_per_match
  on public.match_result_reports(match_id) where decision_status = 'pending';

alter table public.cup_registrations enable row level security;
alter table public.cup_group_advancement enable row level security;
drop policy if exists "Approved members can view cup registrations" on public.cup_registrations;
create policy "Approved members can view cup registrations"
  on public.cup_registrations for select to authenticated
  using (public.is_approved_member());
grant select on public.cup_registrations to authenticated;
revoke insert, update, delete on public.cup_registrations from anon, authenticated;

drop policy if exists "Approved members can view playoff settings" on public.cup_group_advancement;
create policy "Approved members can view playoff settings"
  on public.cup_group_advancement for select to authenticated
  using (public.is_approved_member());
grant select on public.cup_group_advancement to authenticated;
revoke insert, update, delete on public.cup_group_advancement from anon, authenticated;

drop policy if exists "Admins can create or delete matches" on public.cup_matches;
drop policy if exists "Admins can delete matches" on public.cup_matches;
revoke insert, update, delete on public.cup_matches from anon, authenticated;
grant select on public.cup_matches to authenticated;

drop policy if exists "Players submit their own match reports" on public.match_result_reports;
drop policy if exists "Admins and reporters can view result reports" on public.match_result_reports;
create policy "Admins and reporters can view result reports"
  on public.match_result_reports for select to authenticated
  using (public.has_admin_role() or reported_by = (select auth.uid()));
grant select on public.match_result_reports to authenticated;
revoke insert, update, delete on public.match_result_reports from anon, authenticated;

create or replace function public.submit_cup_registration(target_cup_id uuid, requested_name text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  cup_row public.cups%rowtype;
  new_registration_id uuid;
  active_count integer;
  clean_name text := trim(requested_name);
begin
  if (select auth.uid()) is null or not public.is_approved_member() then
    raise exception 'An approved account is required';
  end if;
  if length(clean_name) < 2 or length(clean_name) > 80 then
    raise exception 'Team name must contain 2 to 80 characters';
  end if;
  select * into cup_row from public.cups where id = target_cup_id for update;
  if not found then raise exception 'Cup not found'; end if;
  if cup_row.status <> 'registration_open' then raise exception 'Registration is closed'; end if;
  select count(*) into active_count from public.cup_registrations
    where cup_id = target_cup_id and status in ('pending', 'approved');
  if active_count >= cup_row.max_teams then raise exception 'This cup has reached its team limit'; end if;
  insert into public.cup_registrations(cup_id, requested_team_name, registered_by)
    values(target_cup_id, clean_name, (select auth.uid()))
    returning id into new_registration_id;
  return new_registration_id;
exception when unique_violation then
  raise exception 'This team already has an active registration for this cup';
end;
$$;
revoke all on function public.submit_cup_registration(uuid, text) from public;
grant execute on function public.submit_cup_registration(uuid, text) to authenticated;

create or replace function public.admin_review_cup_registration(
  target_registration_id uuid, decision text, assigned_group text
)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  registration_row public.cup_registrations%rowtype;
  cup_row public.cups%rowtype;
  found_team_id uuid;
  active_count integer;
begin
  if not public.has_admin_role() then raise exception 'Admin role required'; end if;
  if decision not in ('approved', 'rejected') then raise exception 'Invalid decision'; end if;
  select * into registration_row from public.cup_registrations
    where id = target_registration_id for update;
  if not found then raise exception 'Registration not found'; end if;
  select * into cup_row from public.cups where id = registration_row.cup_id for update;
  if decision = 'approved' then
    if length(trim(coalesce(assigned_group, ''))) = 0 then
      raise exception 'Assign a group before approving the team';
    end if;
    select count(*) into active_count from public.cup_registrations
      where cup_id = registration_row.cup_id and status = 'approved'
        and id <> target_registration_id;
    if active_count >= cup_row.max_teams then raise exception 'The cup has reached its team limit'; end if;
    found_team_id := registration_row.team_id;
    if found_team_id is null then
      select id into found_team_id from public.teams
        where lower(trim(name)) = lower(trim(registration_row.requested_team_name)) limit 1;
      if found_team_id is null then
        insert into public.teams(name, team_admin_user_id)
          values(registration_row.requested_team_name, registration_row.registered_by)
          returning id into found_team_id;
      end if;
    end if;
  end if;
  update public.cup_registrations
    set status = decision,
        team_id = case when decision = 'approved' then found_team_id else team_id end,
        group_name = case when decision = 'approved' then trim(assigned_group) else group_name end,
        decided_by = (select auth.uid()), decided_at = now(), updated_at = now()
    where id = target_registration_id;
end;
$$;
revoke all on function public.admin_review_cup_registration(uuid, text, text) from public;
grant execute on function public.admin_review_cup_registration(uuid, text, text) to authenticated;

create or replace function public.admin_set_registration_group(target_registration_id uuid, assigned_group text)
returns void language plpgsql security definer set search_path = ''
as $$
declare registration_row public.cup_registrations%rowtype;
begin
  if not public.has_admin_role() then raise exception 'Admin role required'; end if;
  if length(trim(coalesce(assigned_group, ''))) = 0 then raise exception 'Group is required'; end if;
  select * into registration_row from public.cup_registrations where id = target_registration_id for update;
  if not found or registration_row.status <> 'approved' then raise exception 'Approved registration not found'; end if;
  if exists (select 1 from public.cup_matches where cup_id = registration_row.cup_id
      and result_status <> 'pending' and (home_team_id = registration_row.team_id or away_team_id = registration_row.team_id)) then
    raise exception 'Cannot change a group after a match result has been reported';
  end if;
  update public.cup_registrations set group_name = trim(assigned_group), updated_at = now()
    where id = target_registration_id;
end;
$$;
revoke all on function public.admin_set_registration_group(uuid, text) from public;
grant execute on function public.admin_set_registration_group(uuid, text) to authenticated;

create or replace function public.admin_generate_group_schedule(target_cup_id uuid)
returns integer language plpgsql security definer set search_path = ''
as $$
declare generated_count integer;
begin
  if not public.has_admin_role() then raise exception 'Admin role required'; end if;
  perform 1 from public.cups where id = target_cup_id for update;
  if not found then raise exception 'Cup not found'; end if;
  if exists (select 1 from public.cup_matches where cup_id = target_cup_id
      and phase = 'group' and result_status <> 'pending') then
    raise exception 'Group results already exist; the schedule cannot be regenerated';
  end if;
  if exists (select 1 from public.cup_registrations where cup_id = target_cup_id
      and status = 'approved' and group_name is null) then
    raise exception 'Assign every approved team to a group first';
  end if;
  delete from public.cup_matches where cup_id = target_cup_id and phase = 'group';
  insert into public.cup_matches(cup_id, phase, group_name, home_team_id, away_team_id)
  select target_cup_id, 'group', a.group_name, a.team_id, b.team_id
    from public.cup_registrations a
    join public.cup_registrations b on b.cup_id = a.cup_id
      and b.group_name = a.group_name and b.team_id > a.team_id
    where a.cup_id = target_cup_id and a.status = 'approved' and b.status = 'approved'
    order by a.group_name, a.team_id, b.team_id;
  get diagnostics generated_count = row_count;
  return generated_count;
end;
$$;
revoke all on function public.admin_generate_group_schedule(uuid) from public;
grant execute on function public.admin_generate_group_schedule(uuid) to authenticated;

create or replace function public.admin_set_match_schedule(
  target_match_id uuid, new_scheduled_at timestamptz, new_field_name text
)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.has_admin_role() then raise exception 'Admin role required'; end if;
  update public.cup_matches set scheduled_at = new_scheduled_at,
    field_name = nullif(trim(new_field_name), ''), updated_by = (select auth.uid()), updated_at = now()
    where id = target_match_id and result_status = 'pending';
  if not found then raise exception 'Pending match not found'; end if;
end;
$$;
revoke all on function public.admin_set_match_schedule(uuid, timestamptz, text) from public;
grant execute on function public.admin_set_match_schedule(uuid, timestamptz, text) to authenticated;

create or replace function public.get_cup_standings(target_cup_id uuid)
returns table (
  group_name text, team_id uuid, team_name text, played bigint,
  wins bigint, draws bigint, losses bigint, points_for bigint, points_against bigint,
  points bigint, group_position bigint
)
language sql stable set search_path = ''
as $$
  with appearances as (
    select m.group_name, m.home_team_id as team_id, m.home_score as scored,
      m.away_score as conceded, m.id as match_id
    from public.cup_matches m where m.cup_id = target_cup_id and m.phase = 'group' and m.result_status = 'confirmed'
    union all
    select m.group_name, m.away_team_id, m.away_score, m.home_score, m.id
    from public.cup_matches m where m.cup_id = target_cup_id and m.phase = 'group' and m.result_status = 'confirmed'
  ), totals as (
    select r.group_name, r.team_id, t.name as team_name,
      count(a.match_id)::bigint as played,
      count(*) filter (where a.scored > a.conceded)::bigint as wins,
      count(*) filter (where a.scored = a.conceded)::bigint as draws,
      count(*) filter (where a.scored < a.conceded)::bigint as losses,
      coalesce(sum(a.scored), 0)::bigint as points_for,
      coalesce(sum(a.conceded), 0)::bigint as points_against,
      count(*) filter (where a.scored > a.conceded)::bigint as points
    from public.cup_registrations r
    join public.teams t on t.id = r.team_id
    left join appearances a on a.team_id = r.team_id and a.group_name = r.group_name
    where r.cup_id = target_cup_id and r.status = 'approved'
    group by r.group_name, r.team_id, t.name
  )
  select x.group_name, x.team_id, x.team_name, x.played, x.wins, x.draws,
    x.losses, x.points_for, x.points_against, x.points,
    row_number() over (partition by x.group_name order by x.points desc,
      (x.points_for - x.points_against) desc, x.points_for desc, x.team_name)::bigint
  from totals x order by x.group_name, x.points desc,
    (x.points_for - x.points_against) desc, x.points_for desc, x.team_name;
$$;
revoke all on function public.get_cup_standings(uuid) from public;
grant execute on function public.get_cup_standings(uuid) to authenticated;

create or replace function public.admin_set_group_qualifiers(target_cup_id uuid, target_group_name text, qualifying_count integer)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.has_admin_role() then raise exception 'Admin role required'; end if;
  if qualifying_count < 1 or qualifying_count > 25 then raise exception 'Invalid qualifying team count'; end if;
  if not exists (select 1 from public.cup_registrations where cup_id = target_cup_id
      and group_name = target_group_name and status = 'approved') then raise exception 'Group not found'; end if;
  insert into public.cup_group_advancement(cup_id, group_name, teams_qualifying, updated_by, updated_at)
    values(target_cup_id, target_group_name, qualifying_count, (select auth.uid()), now())
    on conflict (cup_id, group_name) do update set teams_qualifying = excluded.teams_qualifying,
      updated_by = excluded.updated_by, updated_at = excluded.updated_at;
end;
$$;
revoke all on function public.admin_set_group_qualifiers(uuid, text, integer) from public;
grant execute on function public.admin_set_group_qualifiers(uuid, text, integer) to authenticated;

create or replace function public.admin_generate_playoff_bracket(target_cup_id uuid)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  seeds uuid[];
  team_count integer;
  bracket_size integer := 2;
  total_rounds integer := 1;
  round_no integer;
  position_no integer;
  home_seed uuid;
  away_seed uuid;
  round_label text;
  generated_count integer := 0;
  seed_order integer[] := array[1, 2];
  previous_order integer[];
  slot_teams uuid[];
  slot_index integer;
begin
  if not public.has_admin_role() then raise exception 'Admin role required'; end if;
  perform 1 from public.cups where id = target_cup_id for update;
  if not found then raise exception 'Cup not found'; end if;
  select array_agg(q.team_id order by q.group_position, q.points desc,
      (q.points_for - q.points_against) desc, q.points_for desc, q.group_name)
    into seeds
    from (
      select s.*, coalesce(a.teams_qualifying, 2) as qualify_count
      from public.get_cup_standings(target_cup_id) s
      left join public.cup_group_advancement a on a.cup_id = target_cup_id and a.group_name = s.group_name
    ) q
    where q.group_position <= q.qualify_count;
  team_count := coalesce(cardinality(seeds), 0);
  if team_count < 2 then raise exception 'At least two qualified teams are required'; end if;
  if exists (select 1 from public.cup_matches where cup_id = target_cup_id and phase = 'group'
      and result_status <> 'confirmed') then
    raise exception 'Confirm all group match results before generating playoffs';
  end if;
  if not exists (select 1 from public.cup_matches where cup_id = target_cup_id and phase = 'group') then
    raise exception 'Generate the group schedule before generating playoffs';
  end if;
  if exists (select 1 from public.cup_matches where cup_id = target_cup_id and phase = 'playoff'
      and result_status <> 'pending') then raise exception 'Playoff results exist; bracket cannot be regenerated'; end if;
  delete from public.cup_matches where cup_id = target_cup_id and phase = 'playoff';
  while bracket_size < team_count loop bracket_size := bracket_size * 2; total_rounds := total_rounds + 1; end loop;
  while cardinality(seed_order) < bracket_size loop
    previous_order := seed_order;
    seed_order := array[]::integer[];
    foreach slot_index in array previous_order loop
      seed_order := array_append(seed_order, slot_index);
      seed_order := array_append(seed_order, cardinality(previous_order) * 2 + 1 - slot_index);
    end loop;
  end loop;
  slot_teams := array_fill(null::uuid, array[bracket_size]);
  for slot_index in 1..bracket_size loop
    if seed_order[slot_index] <= team_count then slot_teams[slot_index] := seeds[seed_order[slot_index]]; end if;
  end loop;
  for round_no in 1..total_rounds loop
    if round_no = 1 then
      for position_no in 1..(bracket_size / 2) loop
        home_seed := slot_teams[position_no * 2 - 1];
        away_seed := slot_teams[position_no * 2];
        if home_seed is not null and away_seed is not null then
          round_label := case when team_count = bracket_size then
            case when bracket_size = 2 then 'Final' when bracket_size = 4 then 'Semifinal'
              when bracket_size = 8 then 'Kvartsfinal' when bracket_size = 16 then 'Åttondelsfinal'
              else 'Slutspel, runda 1' end
            else 'Play-in' end;
          insert into public.cup_matches(cup_id, phase, round_name, playoff_round, bracket_position, home_team_id, away_team_id)
            values(target_cup_id, 'playoff', round_label, 1, position_no, home_seed, away_seed);
          generated_count := generated_count + 1;
        elsif home_seed is not null or away_seed is not null then
          insert into public.cup_matches(cup_id, phase, round_name, playoff_round, bracket_position)
            values(target_cup_id, 'playoff', 'Slutspel, runda 2', 2, ceil(position_no::numeric / 2)::integer)
            on conflict (cup_id, playoff_round, bracket_position)
              where phase = 'playoff' and playoff_round is not null and bracket_position is not null do nothing;
          update public.cup_matches set
            home_team_id = case when position_no % 2 = 1 then coalesce(home_seed, away_seed) else home_team_id end,
            away_team_id = case when position_no % 2 = 0 then coalesce(home_seed, away_seed) else away_team_id end
            where cup_id = target_cup_id and phase = 'playoff' and playoff_round = 2
              and bracket_position = ceil(position_no::numeric / 2)::integer;
        end if;
      end loop;
    else
      for position_no in 1..(bracket_size / power(2, round_no)::integer) loop
        round_label := case
          when position_no = 1 and bracket_size / power(2, round_no)::integer = 1 then 'Final'
          when bracket_size / power(2, round_no)::integer = 2 then 'Semifinal'
          when bracket_size / power(2, round_no)::integer = 4 then 'Kvartsfinal'
          when bracket_size / power(2, round_no)::integer = 8 then 'Åttondelsfinal'
          else 'Slutspel, runda ' || round_no end;
        insert into public.cup_matches(cup_id, phase, round_name, playoff_round, bracket_position)
          values(target_cup_id, 'playoff', round_label, round_no, position_no)
          on conflict (cup_id, playoff_round, bracket_position)
            where phase = 'playoff' and playoff_round is not null and bracket_position is not null
          do update set round_name = excluded.round_name;
        generated_count := generated_count + 1;
      end loop;
    end if;
  end loop;
  return generated_count;
end;
$$;
revoke all on function public.admin_generate_playoff_bracket(uuid) from public;
grant execute on function public.admin_generate_playoff_bracket(uuid) to authenticated;

create or replace function public.submit_match_result(
  target_match_id uuid, reported_home_score integer, reported_away_score integer
)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  match_row public.cup_matches%rowtype;
  home_name text;
  away_name text;
begin
  if (select auth.uid()) is null or not public.is_approved_member() then
    raise exception 'An approved account is required';
  end if;
  if reported_home_score < 0 or reported_away_score < 0 then raise exception 'Scores must be zero or greater'; end if;
  if reported_home_score = reported_away_score then raise exception 'A match result must have a winner; tied scores are not allowed'; end if;
  select * into match_row from public.cup_matches where id = target_match_id for update;
  if not found or match_row.result_status <> 'pending' then raise exception 'Match not found or already reported'; end if;
  select name into home_name from public.teams where id = match_row.home_team_id;
  select name into away_name from public.teams where id = match_row.away_team_id;
  if home_name is null or away_name is null then raise exception 'Both teams must be assigned before reporting'; end if;
  insert into public.match_result_reports(match_id, cup_id, match_label, home_team, away_team,
      home_score, away_score, reported_by)
    values(target_match_id, match_row.cup_id,
      coalesce(match_row.round_name, match_row.group_name, 'Match') || coalesce(' · ' || to_char(match_row.scheduled_at at time zone 'Europe/Stockholm', 'YYYY-MM-DD HH24:MI'), ''),
      home_name, away_name, reported_home_score, reported_away_score, (select auth.uid()));
  update public.cup_matches set result_status = 'reported', updated_by = (select auth.uid()), updated_at = now()
    where id = target_match_id;
end;
$$;
revoke all on function public.submit_match_result(uuid, integer, integer) from public;
grant execute on function public.submit_match_result(uuid, integer, integer) to authenticated;

create or replace function public.admin_resolve_match_report(
  target_report_id uuid, decision text, corrected_home_score integer default null,
  corrected_away_score integer default null, reason text default null
)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  report_row public.match_result_reports%rowtype;
  final_home integer;
  final_away integer;
  winner_team uuid;
  match_row public.cup_matches%rowtype;
  next_match_id uuid;
  next_position integer;
begin
  if not public.has_admin_role() then raise exception 'Admin role required'; end if;
  if decision not in ('accepted', 'adjusted', 'rejected') then raise exception 'Invalid decision'; end if;
  select * into report_row from public.match_result_reports where id = target_report_id for update;
  if not found or report_row.match_id is null then raise exception 'Match-linked result report not found'; end if;
  if decision in ('adjusted', 'rejected') and length(trim(coalesce(reason, ''))) = 0 then
    raise exception 'A reason is required';
  end if;
  if decision = 'adjusted' then
    if corrected_home_score is null or corrected_away_score is null
       or corrected_home_score < 0 or corrected_away_score < 0 then
      raise exception 'Corrected scores must be zero or greater';
    end if;
    final_home := corrected_home_score; final_away := corrected_away_score;
  else
    final_home := report_row.home_score; final_away := report_row.away_score;
  end if;
  if decision <> 'rejected' and final_home = final_away then
    raise exception 'A match result must have a winner; tied scores are not allowed';
  end if;
  select * into match_row from public.cup_matches where id = report_row.match_id for update;
  if decision = 'rejected' then
    update public.match_result_reports set decision_status = 'rejected',
      adjustment_reason = trim(reason), adjusted_by = (select auth.uid()), updated_at = now()
      where id = target_report_id;
    update public.cup_matches set result_status = 'pending', home_score = null, away_score = null,
      updated_by = (select auth.uid()), updated_at = now() where id = report_row.match_id;
    return;
  end if;
  update public.match_result_reports set decision_status = decision,
    result_status = case when decision = 'adjusted' then 'adjusted' else 'reported' end,
    home_score = final_home, away_score = final_away,
    adjusted_by = case when decision = 'adjusted' then (select auth.uid()) else adjusted_by end,
    adjustment_reason = case when decision = 'adjusted' then trim(reason) else adjustment_reason end,
    updated_at = now() where id = target_report_id;
  update public.cup_matches set result_status = 'confirmed', home_score = final_home,
    away_score = final_away, updated_by = (select auth.uid()), updated_at = now()
    where id = report_row.match_id;
  if match_row.phase = 'playoff' and match_row.playoff_round is not null then
    winner_team := case when final_home > final_away then match_row.home_team_id
      when final_away > final_home then match_row.away_team_id else null end;
    if winner_team is null then raise exception 'A tied playoff match must be resolved before confirmation'; end if;
    select id into next_match_id from public.cup_matches where cup_id = match_row.cup_id
      and phase = 'playoff' and playoff_round = match_row.playoff_round + 1
      and bracket_position = ceil(match_row.bracket_position::numeric / 2)::integer
      and result_status = 'pending' for update;
    if found then
      if exists (select 1 from public.cup_matches where id = next_match_id and result_status <> 'pending') then
        raise exception 'The following playoff match has already started';
      end if;
      update public.cup_matches set
        home_team_id = case when match_row.bracket_position % 2 = 1 then winner_team else home_team_id end,
        away_team_id = case when match_row.bracket_position % 2 = 0 then winner_team else away_team_id end,
        updated_by = (select auth.uid()), updated_at = now()
        where id = next_match_id;
    end if;
  end if;
end;
$$;
revoke all on function public.admin_resolve_match_report(uuid, text, integer, integer, text) from public;
grant execute on function public.admin_resolve_match_report(uuid, text, integer, integer, text) to authenticated;

-- Retire legacy RPCs that could otherwise update a report without updating its match.
create or replace function public.admin_adjust_match_result(
  target_report_id uuid, corrected_home_score integer, corrected_away_score integer, reason text
)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform public.admin_resolve_match_report(target_report_id, 'adjusted',
    corrected_home_score, corrected_away_score, reason);
end;
$$;
revoke all on function public.admin_update_match(uuid, uuid, text, text, uuid, uuid, integer, integer, text) from public;
revoke all on function public.admin_update_match(uuid, uuid, text, text, uuid, uuid, integer, integer, text) from authenticated;

drop trigger if exists audit_cup_registrations on public.cup_registrations;
create trigger audit_cup_registrations
  after insert or update or delete on public.cup_registrations
  for each row execute function public.audit_admin_change();
drop trigger if exists audit_cup_group_advancement on public.cup_group_advancement;
create trigger audit_cup_group_advancement
  after insert or update or delete on public.cup_group_advancement
  for each row execute function public.audit_admin_change();

