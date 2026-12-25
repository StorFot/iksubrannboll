-- Run after cup-flow and cup-scoring migrations. Earlier reports remain available for review.
begin;
create or replace function public.generate_playoff_bracket_internal(target_cup_id uuid)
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
revoke all on function public.generate_playoff_bracket_internal(uuid) from public, anon, authenticated;

create or replace function public.admin_generate_playoff_bracket(target_cup_id uuid)
returns integer language plpgsql security definer set search_path = ''
as $$
begin
  if not public.has_admin_role() then raise exception 'Admin role required'; end if;
  return public.generate_playoff_bracket_internal(target_cup_id);
end;
$$;

create or replace function public.submit_match_result(
  target_match_id uuid, reported_home_score integer, reported_away_score integer
)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  match_row public.cup_matches%rowtype;
  selected_cup uuid;
  cup_status text;
  winner_team uuid;
  home_name text;
  away_name text;
begin
  if (select auth.uid()) is null or not public.is_approved_member() then
    raise exception 'An approved account is required';
  end if;
  if reported_home_score is null or reported_away_score is null or reported_home_score < 0 or reported_away_score < 0 then raise exception 'Scores must be zero or greater'; end if;
  if reported_home_score = reported_away_score then raise exception 'A match result must have a winner; tied scores are not allowed'; end if;
  -- Serialize result submissions for this cup before locking individual matches.
  select cup_id into selected_cup from public.cup_matches where id = target_match_id;
  select status into cup_status from public.cups where id = selected_cup for update;
  if not found or cup_status in ('complete','cancelled') then
    raise exception 'Cupen är avslutad, inställd eller saknas.';
  end if;
  select * into match_row from public.cup_matches where id = target_match_id for update;
  if not found or match_row.result_status <> 'pending' then raise exception 'Match not found or already reported'; end if;
  select name into home_name from public.teams where id = match_row.home_team_id;
  select name into away_name from public.teams where id = match_row.away_team_id;
  if home_name is null or away_name is null then raise exception 'Both teams must be assigned before reporting'; end if;
  insert into public.match_result_reports(match_id, cup_id, match_label, home_team, away_team,
      home_score, away_score, reported_by, decision_status)
    values(target_match_id, match_row.cup_id,
      coalesce(match_row.round_name, match_row.group_name, 'Match') || coalesce(' · ' || to_char(match_row.scheduled_at at time zone 'Europe/Stockholm', 'YYYY-MM-DD HH24:MI'), ''),
      home_name, away_name, reported_home_score, reported_away_score, (select auth.uid()), 'accepted');
  update public.cup_matches set result_status = 'confirmed',
    home_score = reported_home_score, away_score = reported_away_score,
    updated_by = (select auth.uid()), updated_at = now()
    where id = target_match_id;
  if match_row.phase = 'playoff' and match_row.playoff_round is not null then
    winner_team := case when reported_home_score > reported_away_score
      then match_row.home_team_id else match_row.away_team_id end;
    update public.cup_matches set
      home_team_id = case when match_row.bracket_position % 2 = 1 then winner_team else home_team_id end,
      away_team_id = case when match_row.bracket_position % 2 = 0 then winner_team else away_team_id end,
      updated_by = (select auth.uid()), updated_at = now()
    where cup_id = selected_cup and phase = 'playoff'
      and playoff_round = match_row.playoff_round + 1
      and bracket_position = (match_row.bracket_position + 1) / 2
      and result_status = 'pending';
  elsif match_row.phase = 'group' and not exists (
    select 1 from public.cup_matches where cup_id = selected_cup
      and (phase = 'playoff' or (phase = 'group' and result_status <> 'confirmed'))
  ) and (select count(*) from public.get_cup_standings(selected_cup) s
      left join public.cup_group_advancement a on a.cup_id = selected_cup and a.group_name = s.group_name
      where s.group_position <= coalesce(a.teams_qualifying,2)) >= 2 then
    perform public.generate_playoff_bracket_internal(selected_cup);
  end if;
end;
$$;
revoke all on function public.submit_match_result(uuid, integer, integer) from public;
grant execute on function public.submit_match_result(uuid, integer, integer) to authenticated;

commit;
