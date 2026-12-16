-- Persisted cup organizer controls. Run after cup-flow-migration.sql.
-- Idempotent and data-preserving.

alter table public.cup_registrations
  add column if not exists withdrawal_reason text;

-- Group changes rebuild only an entirely unplayed group schedule, so matches
-- remain consistent with the new group assignments. Times and fields reset.
create or replace function public.admin_set_registration_group(
  target_registration_id uuid, assigned_group text
)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  registration_row public.cup_registrations%rowtype;
  schedule_exists boolean;
begin
  if not public.has_admin_role() then raise exception 'Admin role required'; end if;
  if length(trim(coalesce(assigned_group, ''))) = 0 then raise exception 'Group is required'; end if;
  select * into registration_row from public.cup_registrations
    where id = target_registration_id for update;
  if not found or registration_row.status <> 'approved' then
    raise exception 'Approved registration not found';
  end if;
  if exists (select 1 from public.cup_matches where cup_id = registration_row.cup_id
      and phase = 'group' and result_status <> 'pending') then
    raise exception 'Group assignments are locked after any group result has been reported';
  end if;
  select exists (select 1 from public.cup_matches where cup_id = registration_row.cup_id
      and phase = 'group') into schedule_exists;
  update public.cup_registrations set group_name = trim(assigned_group), updated_at = now()
    where id = target_registration_id;
  if schedule_exists then
    delete from public.cup_matches where cup_id = registration_row.cup_id and phase = 'group';
    insert into public.cup_matches(cup_id, phase, group_name, home_team_id, away_team_id)
      select registration_row.cup_id, 'group', a.group_name, a.team_id, b.team_id
      from public.cup_registrations a
      join public.cup_registrations b on b.cup_id = a.cup_id
        and b.group_name = a.group_name and b.team_id > a.team_id
      where a.cup_id = registration_row.cup_id and a.status = 'approved' and b.status = 'approved'
      order by a.group_name, a.team_id, b.team_id;
  end if;
end;
$$;
revoke all on function public.admin_set_registration_group(uuid, text) from public;
grant execute on function public.admin_set_registration_group(uuid, text) to authenticated;

create or replace function public.admin_withdraw_cup_registration(
  target_registration_id uuid, reason text
)
returns void language plpgsql security definer set search_path = ''
as $$
declare registration_row public.cup_registrations%rowtype;
begin
  if not public.has_admin_role() then raise exception 'Admin role required'; end if;
  if length(trim(coalesce(reason, ''))) < 3 then raise exception 'A withdrawal reason is required'; end if;
  select * into registration_row from public.cup_registrations
    where id = target_registration_id for update;
  if not found or registration_row.status <> 'approved' then
    raise exception 'Approved registration not found';
  end if;
  update public.cup_registrations set status = 'withdrawn', withdrawal_reason = trim(reason),
    decided_by = (select auth.uid()), decided_at = now(), updated_at = now()
    where id = target_registration_id;
end;
$$;
revoke all on function public.admin_withdraw_cup_registration(uuid, text) from public;
grant execute on function public.admin_withdraw_cup_registration(uuid, text) to authenticated;

-- Replace an approved or withdrawn team with a pending registration while
-- keeping every unplayed fixture, time, and field in place.
create or replace function public.admin_replace_cup_team(
  outgoing_registration_id uuid, incoming_registration_id uuid, reason text
)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  outgoing public.cup_registrations%rowtype;
  incoming public.cup_registrations%rowtype;
  replacement_team_id uuid;
begin
  if not public.has_admin_role() then raise exception 'Admin role required'; end if;
  if length(trim(coalesce(reason, ''))) < 3 then raise exception 'A replacement reason is required'; end if;
  select * into outgoing from public.cup_registrations
    where id = outgoing_registration_id for update;
  select * into incoming from public.cup_registrations
    where id = incoming_registration_id for update;
  if outgoing.id is null or incoming.id is null or outgoing.cup_id <> incoming.cup_id then
    raise exception 'Both registrations must belong to the same cup';
  end if;
  if outgoing.status not in ('approved', 'withdrawn') then
    raise exception 'Choose an approved or withdrawn team to replace';
  end if;
  if incoming.status <> 'pending' then raise exception 'Replacement must be a waiting registration'; end if;
  if exists (select 1 from public.cup_matches where cup_id = outgoing.cup_id
      and result_status <> 'pending'
      and (home_team_id = outgoing.team_id or away_team_id = outgoing.team_id)) then
    raise exception 'A team with reported results cannot be replaced';
  end if;

  replacement_team_id := incoming.team_id;
  if replacement_team_id is null then
    select id into replacement_team_id from public.teams
      where lower(trim(name)) = lower(trim(incoming.requested_team_name)) limit 1;
    if replacement_team_id is null then
      insert into public.teams(name, team_admin_user_id)
        values(incoming.requested_team_name, incoming.registered_by)
        returning id into replacement_team_id;
    end if;
  end if;

  update public.cup_registrations set status = 'withdrawn',
    withdrawal_reason = trim(reason), decided_by = (select auth.uid()),
    decided_at = now(), updated_at = now()
    where id = outgoing.id;
  update public.cup_registrations set status = 'approved', team_id = replacement_team_id,
    group_name = outgoing.group_name, withdrawal_reason = null,
    decided_by = (select auth.uid()), decided_at = now(), updated_at = now()
    where id = incoming.id;
  if outgoing.team_id is not null then
    update public.cup_matches set
      home_team_id = case when home_team_id = outgoing.team_id then replacement_team_id else home_team_id end,
      away_team_id = case when away_team_id = outgoing.team_id then replacement_team_id else away_team_id end,
      updated_by = (select auth.uid()), updated_at = now()
      where cup_id = outgoing.cup_id and result_status = 'pending'
        and (home_team_id = outgoing.team_id or away_team_id = outgoing.team_id);
  end if;
end;
$$;
revoke all on function public.admin_replace_cup_team(uuid, uuid, text) from public;
grant execute on function public.admin_replace_cup_team(uuid, uuid, text) to authenticated;

-- Edit participants, match time, and field as one audited operation.
create or replace function public.admin_update_cup_match(
  target_match_id uuid, new_home_team_id uuid, new_away_team_id uuid,
  new_scheduled_at timestamptz, new_field_name text
)
returns void language plpgsql security definer set search_path = ''
as $$
declare match_row public.cup_matches%rowtype;
begin
  if not public.has_admin_role() then raise exception 'Admin role required'; end if;
  select * into match_row from public.cup_matches where id = target_match_id for update;
  if not found or match_row.result_status <> 'pending' then
    raise exception 'Only pending matches can be edited';
  end if;
  if match_row.phase <> 'group' then raise exception 'Use playoff placement controls for playoff matches'; end if;
  if new_home_team_id is not null and new_home_team_id = new_away_team_id then
    raise exception 'A team cannot play itself';
  end if;
  if new_home_team_id is not null and not exists (
    select 1 from public.cup_registrations where cup_id = match_row.cup_id
      and team_id = new_home_team_id and status = 'approved' and group_name = match_row.group_name
  ) then raise exception 'Home team must be approved in this group'; end if;
  if new_away_team_id is not null and not exists (
    select 1 from public.cup_registrations where cup_id = match_row.cup_id
      and team_id = new_away_team_id and status = 'approved' and group_name = match_row.group_name
  ) then raise exception 'Away team must be approved in this group'; end if;
  update public.cup_matches set home_team_id = new_home_team_id,
    away_team_id = new_away_team_id, scheduled_at = new_scheduled_at,
    field_name = nullif(trim(new_field_name), ''), updated_by = (select auth.uid()), updated_at = now()
    where id = target_match_id;
end;
$$;
revoke all on function public.admin_update_cup_match(uuid, uuid, uuid, timestamptz, text) from public;
grant execute on function public.admin_update_cup_match(uuid, uuid, uuid, timestamptz, text) to authenticated;

-- Swap two playoff slots with drag and drop. Slots can be empty, but both
-- bracket rows must still be pending and in the same round.
create or replace function public.admin_swap_playoff_slots(
  match_a_id uuid, side_a text, match_b_id uuid, side_b text
)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  match_a public.cup_matches%rowtype;
  match_b public.cup_matches%rowtype;
  team_a uuid;
  team_b uuid;
begin
  if not public.has_admin_role() then raise exception 'Admin role required'; end if;
  if coalesce(side_a, '') not in ('home', 'away') or coalesce(side_b, '') not in ('home', 'away') or match_a_id = match_b_id then
    raise exception 'Choose two different playoff slots';
  end if;
  select * into match_a from public.cup_matches where id = match_a_id for update;
  select * into match_b from public.cup_matches where id = match_b_id for update;
  if match_a.id is null or match_b.id is null or match_a.cup_id <> match_b.cup_id
     or match_a.phase <> 'playoff' or match_b.phase <> 'playoff'
     or match_a.playoff_round <> match_b.playoff_round then
    raise exception 'Playoff slots must be in the same cup and round';
  end if;
  if match_a.result_status <> 'pending' or match_b.result_status <> 'pending' then
    raise exception 'Started playoff matches cannot be rearranged';
  end if;
  team_a := case when side_a = 'home' then match_a.home_team_id else match_a.away_team_id end;
  team_b := case when side_b = 'home' then match_b.home_team_id else match_b.away_team_id end;
  update public.cup_matches set
    home_team_id = case when side_a = 'home' then team_b else home_team_id end,
    away_team_id = case when side_a = 'away' then team_b else away_team_id end,
    updated_by = (select auth.uid()), updated_at = now()
    where id = match_a_id;
  update public.cup_matches set
    home_team_id = case when side_b = 'home' then team_a else home_team_id end,
    away_team_id = case when side_b = 'away' then team_a else away_team_id end,
    updated_by = (select auth.uid()), updated_at = now()
    where id = match_b_id;
end;
$$;
revoke all on function public.admin_swap_playoff_slots(uuid, text, uuid, text) from public;
grant execute on function public.admin_swap_playoff_slots(uuid, text, uuid, text) to authenticated;
