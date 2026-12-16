-- IKSU Brännboll: authentication profiles and append-only administration audit log.
-- Apply in Supabase SQL Editor only after reviewing the project and its policies.
-- In Supabase Auth, enable Confirm email and set the Site URL plus allowed
-- redirect URL to the deployed app URL before using signup or password recovery.
-- After the first trusted admin has signed up and verified their email, promote
-- that account once from the SQL Editor (never from browser code), for example:
-- update public.user_profiles p
-- set role = 'super_admin', approval_status = 'approved'
-- from auth.users u
-- where p.id = u.id and u.email = 'trusted-admin@example.se';

create table if not exists public.user_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  started_year smallint check (started_year is null or started_year between 1900 and 2100),
  batting_style text check (batting_style is null or batting_style in ('Forehand', 'Backhand', 'Båda')),
  role text not null default 'member'
    check (role in ('member', 'team_admin', 'cup_admin', 'super_admin')),
  approval_status text not null default 'pending'
    check (approval_status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.admin_audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  old_data jsonb,
  new_data jsonb,
  created_at timestamptz not null default now()
);

alter table public.user_profiles enable row level security;
grant select on public.user_profiles to authenticated;

-- Use a SECURITY DEFINER helper so RLS policies can check roles without
-- recursively querying user_profiles through its own policies.
create or replace function public.has_admin_role()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_profiles p
    where p.id = (select auth.uid())
      and p.approval_status = 'approved'
      and p.role in ('cup_admin', 'super_admin')
  );
$$;

revoke all on function public.has_admin_role() from public;
grant execute on function public.has_admin_role() to authenticated;

create or replace function public.is_approved_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.user_profiles p
    where p.id = (select auth.uid()) and p.approval_status = 'approved'
  );
$$;
revoke all on function public.is_approved_member() from public;
grant execute on function public.is_approved_member() to authenticated;

create policy "Members can read profiles"
  on public.user_profiles for select to authenticated
  using (
    id = (select auth.uid())
    or public.has_admin_role()
    or (public.is_approved_member() and approval_status = 'approved')
  );

create policy "Users can update their own basic profile"
  on public.user_profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- Only a super administrator can change role assignments. Ordinary profile
-- updates cannot elevate a user's role.
revoke update on public.user_profiles from anon, authenticated;
grant update (full_name, started_year, batting_style) on public.user_profiles to authenticated;

create or replace function public.set_user_role(target_user_id uuid, new_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  previous_role text;
begin
  if not exists (
    select 1 from public.user_profiles
    where id = (select auth.uid()) and role = 'super_admin'
      and approval_status = 'approved'
  ) then
    raise exception 'Only a super admin can assign roles';
  end if;
  if new_role not in ('member', 'team_admin', 'cup_admin', 'super_admin') then
    raise exception 'Invalid role';
  end if;
  select role into previous_role from public.user_profiles where id = target_user_id;
  if previous_role is null then raise exception 'User profile not found'; end if;
  update public.user_profiles set role = new_role, updated_at = now()
  where id = target_user_id;
  insert into public.admin_audit_log
    (actor_id, action, entity_type, entity_id, old_data, new_data)
  values
    ((select auth.uid()), 'role_changed', 'user_profile', target_user_id,
      jsonb_build_object('role', previous_role),
      jsonb_build_object('role', new_role));
end;
$$;
revoke all on function public.set_user_role(uuid, text) from public;
grant execute on function public.set_user_role(uuid, text) to authenticated;

create or replace function public.admin_set_user_approval(target_user_id uuid, new_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  previous_status text;
begin
  if not public.has_admin_role() then raise exception 'Admin role required'; end if;
  if new_status not in ('approved', 'rejected', 'pending') then
    raise exception 'Invalid approval status';
  end if;
  select approval_status into previous_status
  from public.user_profiles where id = target_user_id;
  if previous_status is null then raise exception 'User profile not found'; end if;
  update public.user_profiles set approval_status = new_status, updated_at = now()
  where id = target_user_id;
  insert into public.admin_audit_log
    (actor_id, action, entity_type, entity_id, old_data, new_data)
  values
    ((select auth.uid()), 'approval_status_changed', 'user_profile', target_user_id,
      jsonb_build_object('approval_status', previous_status),
      jsonb_build_object('approval_status', new_status));
end;
$$;
revoke all on function public.admin_set_user_approval(uuid, text) from public;
grant execute on function public.admin_set_user_approval(uuid, text) to authenticated;

create or replace function public.create_user_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.user_profiles (id, full_name, started_year, batting_style)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    nullif(new.raw_user_meta_data ->> 'started_year', '')::smallint,
    nullif(new.raw_user_meta_data ->> 'batting_style', '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.create_user_profile();

create table if not exists public.cups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  year integer not null,
  status text not null default 'draft'
    check (status in ('draft', 'registration_open', 'in_progress', 'complete', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.cup_matches (
  id uuid primary key default gen_random_uuid(),
  cup_id uuid not null references public.cups(id) on delete cascade,
  phase text not null check (phase in ('group', 'playoff')),
  group_name text,
  home_team_id uuid references public.teams(id) on delete set null,
  away_team_id uuid references public.teams(id) on delete set null,
  home_score integer check (home_score is null or home_score >= 0),
  away_score integer check (away_score is null or away_score >= 0),
  result_status text not null default 'pending'
    check (result_status in ('pending', 'reported', 'confirmed', 'disputed')),
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Persist player-submitted scores separately so an admin correction can be
-- compared with the submitted value and audited with an optional reason.
create table if not exists public.match_result_reports (
  id uuid primary key default gen_random_uuid(),
  match_label text not null,
  home_team text not null,
  away_team text not null,
  home_score integer not null check (home_score >= 0),
  away_score integer not null check (away_score >= 0),
  result_status text not null default 'reported'
    check (result_status in ('reported', 'adjusted')),
  reported_by uuid not null references auth.users(id) on delete restrict,
  adjusted_by uuid references auth.users(id) on delete set null,
  adjustment_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.cups enable row level security;
alter table public.teams enable row level security;
alter table public.cup_matches enable row level security;
alter table public.match_result_reports enable row level security;

create policy "Authenticated users can view cups"
  on public.cups for select to authenticated using (public.is_approved_member());
create policy "Admins can manage cups"
  on public.cups for all to authenticated
  using (public.has_admin_role()) with check (public.has_admin_role());
grant select, insert, update, delete on public.cups to authenticated;

create policy "Authenticated users can view teams"
  on public.teams for select to authenticated using (public.is_approved_member());
create policy "Admins can manage teams"
  on public.teams for all to authenticated
  using (public.has_admin_role()) with check (public.has_admin_role());
grant select, insert, update, delete on public.teams to authenticated;

create policy "Authenticated users can view matches"
  on public.cup_matches for select to authenticated using (public.is_approved_member());
create policy "Admins can create or delete matches"
  on public.cup_matches for insert to authenticated
  with check (public.has_admin_role());
create policy "Admins can delete matches"
  on public.cup_matches for delete to authenticated
  using (public.has_admin_role());
grant select, insert, delete on public.cup_matches to authenticated;

create policy "Players submit their own match reports"
  on public.match_result_reports for insert to authenticated
  with check (public.is_approved_member() and reported_by = (select auth.uid()));
create policy "Admins and reporters can view result reports"
  on public.match_result_reports for select to authenticated
  using (public.has_admin_role() or reported_by = (select auth.uid()));
grant select, insert on public.match_result_reports to authenticated;

create or replace function public.admin_adjust_match_result(
  target_report_id uuid,
  corrected_home_score integer,
  corrected_away_score integer,
  reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.has_admin_role() then raise exception 'Admin role required'; end if;
  if corrected_home_score < 0 or corrected_away_score < 0 then
    raise exception 'Scores must be zero or greater';
  end if;
  update public.match_result_reports
  set home_score = corrected_home_score,
      away_score = corrected_away_score,
      result_status = 'adjusted',
      adjusted_by = (select auth.uid()),
      adjustment_reason = nullif(trim(reason), ''),
      updated_at = now()
  where id = target_report_id;
  if not found then raise exception 'Result report not found'; end if;
end;
$$;
revoke all on function public.admin_adjust_match_result(uuid, integer, integer, text) from public;
grant execute on function public.admin_adjust_match_result(uuid, integer, integer, text) to authenticated;

create or replace function public.submit_match_result(
  target_match_id uuid,
  reported_home_score integer,
  reported_away_score integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required';
  end if;
  if not public.is_approved_member() then raise exception 'Approved account required'; end if;
  if reported_home_score < 0 or reported_away_score < 0 then
    raise exception 'Scores must be zero or greater';
  end if;
  update public.cup_matches
  set home_score = reported_home_score,
      away_score = reported_away_score,
      result_status = 'reported',
      updated_by = (select auth.uid()),
      updated_at = now()
  where id = target_match_id and result_status = 'pending';
  if not found then raise exception 'Match not found or already reported'; end if;
end;
$$;

create or replace function public.admin_update_match(
  target_match_id uuid,
  new_cup_id uuid,
  new_phase text,
  new_group_name text,
  new_home_team_id uuid,
  new_away_team_id uuid,
  new_home_score integer,
  new_away_score integer,
  new_result_status text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.has_admin_role() then raise exception 'Admin role required'; end if;
  if new_home_score < 0 or new_away_score < 0 then
    raise exception 'Scores must be zero or greater';
  end if;
  update public.cup_matches
  set cup_id = new_cup_id, phase = new_phase, group_name = new_group_name,
      home_team_id = new_home_team_id, away_team_id = new_away_team_id,
      home_score = new_home_score, away_score = new_away_score,
      result_status = new_result_status, updated_by = (select auth.uid()),
      updated_at = now()
  where id = target_match_id;
  if not found then raise exception 'Match not found'; end if;
end;
$$;

revoke all on function public.submit_match_result(uuid, integer, integer) from public;
revoke all on function public.admin_update_match(uuid, uuid, text, text, uuid, uuid, integer, integer, text) from public;
grant execute on function public.submit_match_result(uuid, integer, integer) to authenticated;
grant execute on function public.admin_update_match(uuid, uuid, text, text, uuid, uuid, integer, integer, text) to authenticated;

alter table public.admin_audit_log enable row level security;
grant select on public.admin_audit_log to authenticated;

create policy "Admins can read audit log"
  on public.admin_audit_log for select to authenticated
  using (public.has_admin_role());

create or replace function public.admin_list_pending_users()
returns table (
  user_id uuid,
  email text,
  full_name text,
  started_year smallint,
  batting_style text,
  approval_status text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, u.email, p.full_name, p.started_year, p.batting_style,
         p.approval_status, p.created_at
  from public.user_profiles p
  join auth.users u on u.id = p.id
  where p.approval_status = 'pending'
    and public.has_admin_role()
  order by p.created_at asc;
$$;
revoke all on function public.admin_list_pending_users() from public;
grant execute on function public.admin_list_pending_users() to authenticated;

-- No client INSERT, UPDATE, or DELETE policy is provided. Audit rows are
-- written by this database trigger and are immutable to application clients.
create or replace function public.audit_admin_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  before_row jsonb;
  after_row jsonb;
  row_id uuid;
  audit_action text;
begin
  if tg_op = 'INSERT' then
    after_row := to_jsonb(new);
    row_id := (after_row ->> 'id')::uuid;
    audit_action := case when tg_table_name = 'match_result_reports'
      then 'result_reported' else 'created' end;
  elsif tg_op = 'UPDATE' then
    before_row := to_jsonb(old);
    after_row := to_jsonb(new);
    row_id := (after_row ->> 'id')::uuid;
    if tg_table_name in ('cup_matches', 'match_result_reports')
       and ((before_row ->> 'home_score') is distinct from (after_row ->> 'home_score')
         or (before_row ->> 'away_score') is distinct from (after_row ->> 'away_score')) then
      audit_action := case when public.has_admin_role()
        then 'result_adjusted' else 'result_reported' end;
    else
      audit_action := 'updated';
    end if;
  else
    before_row := to_jsonb(old);
    row_id := (before_row ->> 'id')::uuid;
    audit_action := 'deleted';
  end if;

  insert into public.admin_audit_log
    (actor_id, action, entity_type, entity_id, old_data, new_data)
  values
    (auth.uid(), audit_action, tg_table_name, row_id, before_row, after_row);

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger if exists audit_cups on public.cups;
create trigger audit_cups
  after insert or update or delete on public.cups
  for each row execute function public.audit_admin_change();

drop trigger if exists audit_teams on public.teams;
create trigger audit_teams
  after insert or update or delete on public.teams
  for each row execute function public.audit_admin_change();

drop trigger if exists audit_cup_matches on public.cup_matches;
create trigger audit_cup_matches
  after insert or update or delete on public.cup_matches
  for each row execute function public.audit_admin_change();

drop trigger if exists audit_match_result_reports on public.match_result_reports;
create trigger audit_match_result_reports
  after insert or update or delete on public.match_result_reports
  for each row execute function public.audit_admin_change();

create index if not exists admin_audit_log_created_at_idx
  on public.admin_audit_log (created_at desc);
create index if not exists admin_audit_log_entity_idx
  on public.admin_audit_log (entity_type, entity_id, created_at desc);
