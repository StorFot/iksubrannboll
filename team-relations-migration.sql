-- Persist team profiles, player membership and team applications.
-- Apply after supabase-migration.sql and cup-flow-migration.sql.
-- Existing rows are preserved; known team administrators are backfilled as members.

alter table public.teams
  add column if not exists team_admin_user_id uuid references auth.users(id) on delete set null,
  add column if not exists short_description text,
  add column if not exists founded_year smallint,
  add column if not exists home_town text;

create table if not exists public.team_memberships (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  user_id uuid not null references public.user_profiles(id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'left')),
  requested_by uuid not null references auth.users(id) on delete restrict,
  requested_at timestamptz not null default now(),
  decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz,
  review_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists team_memberships_one_active_team_per_user
  on public.team_memberships(user_id) where status = 'approved';
create unique index if not exists team_memberships_one_pending_request_per_user
  on public.team_memberships(user_id) where status = 'pending';
create index if not exists team_memberships_team_status_idx
  on public.team_memberships(team_id, status, created_at);

create table if not exists public.team_applications (
  id uuid primary key default gen_random_uuid(),
  proposed_name text not null check (length(trim(proposed_name)) between 2 and 80),
  short_description text,
  founded_year smallint,
  home_town text,
  requested_by uuid not null references auth.users(id) on delete restrict,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  team_id uuid references public.teams(id) on delete set null,
  decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz,
  review_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists team_applications_one_pending_per_requester
  on public.team_applications(requested_by) where status = 'pending';

alter table public.team_memberships enable row level security;
alter table public.team_applications enable row level security;
grant select on public.team_memberships, public.team_applications to authenticated;
revoke insert, update, delete on public.team_memberships, public.team_applications from anon, authenticated;
revoke insert, update, delete on public.teams from anon, authenticated;
grant select on public.teams to authenticated;

create or replace function public.can_manage_team(target_team_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select public.has_admin_role() or exists (
    select 1 from public.teams t
    where t.id = target_team_id and t.team_admin_user_id = (select auth.uid())
      and public.is_approved_member()
  );
$$;
revoke all on function public.can_manage_team(uuid) from public;
grant execute on function public.can_manage_team(uuid) to authenticated;

drop policy if exists "Approved members can view team memberships" on public.team_memberships;
create policy "Approved members can view team memberships"
  on public.team_memberships for select to authenticated
  using (
    user_id = (select auth.uid())
    or (status = 'approved' and public.is_approved_member())
    or public.can_manage_team(team_id)
  );
drop policy if exists "Applicants and admins can view team applications" on public.team_applications;
create policy "Applicants and admins can view team applications"
  on public.team_applications for select to authenticated
  using (requested_by = (select auth.uid()) or public.has_admin_role());

-- Create a current membership for known, verified team administrators only.
with known_admins as (
  select distinct on (t.team_admin_user_id) t.id as team_id,
    t.team_admin_user_id as user_id
  from public.teams t
  join public.user_profiles p on p.id = t.team_admin_user_id and p.approval_status = 'approved'
  where t.team_admin_user_id is not null
  order by t.team_admin_user_id, t.created_at, t.id
)
insert into public.team_memberships(team_id, user_id, status, requested_by, decided_at)
select k.team_id, k.user_id, 'approved', k.user_id, now()
from known_admins k
where not exists (
  select 1 from public.team_memberships m
  where m.user_id = k.user_id and m.status = 'approved'
);

create or replace function public.request_team_membership(target_team_id uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare new_id uuid;
begin
  if (select auth.uid()) is null or not public.is_approved_member() then
    raise exception 'An approved account is required';
  end if;
  if not exists (select 1 from public.teams where id = target_team_id) then
    raise exception 'Team not found';
  end if;
  if exists (select 1 from public.team_memberships where user_id = (select auth.uid())
      and team_id = target_team_id and status = 'approved') then
    raise exception 'You are already a member of this team';
  end if;
  if exists (select 1 from public.team_memberships where user_id = (select auth.uid())
      and status = 'pending') then
    raise exception 'A team application is already waiting for approval';
  end if;
  insert into public.team_memberships(team_id, user_id, requested_by)
    values(target_team_id, (select auth.uid()), (select auth.uid()))
    returning id into new_id;
  return new_id;
end;
$$;
revoke all on function public.request_team_membership(uuid) from public;
grant execute on function public.request_team_membership(uuid) to authenticated;

create or replace function public.admin_review_team_membership(
  target_membership_id uuid, decision text, review_note text default null
)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  membership_row public.team_memberships%rowtype;
  team_size integer;
begin
  select * into membership_row from public.team_memberships
    where id = target_membership_id for update;
  if not found or membership_row.status <> 'pending' then
    raise exception 'Pending team membership request not found';
  end if;
  if not public.can_manage_team(membership_row.team_id) then
    raise exception 'Team administrator permission required';
  end if;
  if decision not in ('approved', 'rejected') then raise exception 'Invalid decision'; end if;
  if decision = 'approved' then
    perform pg_advisory_xact_lock(hashtextextended(membership_row.team_id::text, 0));
    select count(*) into team_size from public.team_memberships
      where team_id = membership_row.team_id and status = 'approved'
        and user_id <> membership_row.user_id;
    if team_size >= 13 then raise exception 'A team can have at most 13 players'; end if;
    update public.teams set team_admin_user_id = null, updated_at = now()
      where team_admin_user_id = membership_row.user_id and id <> membership_row.team_id;
    update public.team_memberships set status = 'left', updated_at = now()
      where user_id = membership_row.user_id and status = 'approved';
  end if;
  update public.team_memberships set status = decision, decided_by = (select auth.uid()),
    decided_at = now(), review_note = nullif(trim(review_note), ''), updated_at = now()
    where id = target_membership_id;
end;
$$;
revoke all on function public.admin_review_team_membership(uuid, text, text) from public;
grant execute on function public.admin_review_team_membership(uuid, text, text) to authenticated;

create or replace function public.admin_update_team_profile(
  target_team_id uuid, new_name text, new_short_description text,
  new_founded_year smallint, new_home_town text
)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.can_manage_team(target_team_id) then raise exception 'Team administrator permission required'; end if;
  if length(trim(coalesce(new_name, ''))) not between 2 and 80 then raise exception 'Team name must contain 2 to 80 characters'; end if;
  if new_founded_year is not null and (new_founded_year < 1900 or new_founded_year > extract(year from now())::integer) then
    raise exception 'Invalid team founding year';
  end if;
  if length(coalesce(new_short_description, '')) > 500 then raise exception 'Description must be at most 500 characters'; end if;
  if exists(select 1 from public.teams where id <> target_team_id and lower(trim(name)) = lower(trim(new_name))) then
    raise exception 'A team with this name already exists';
  end if;
  update public.teams set name = trim(new_name),
    short_description = nullif(trim(coalesce(new_short_description, '')), ''),
    founded_year = new_founded_year,
    home_town = nullif(trim(coalesce(new_home_town, '')), ''), updated_at = now()
    where id = target_team_id;
  if not found then raise exception 'Team not found'; end if;
end;
$$;
revoke all on function public.admin_update_team_profile(uuid, text, text, smallint, text) from public;
grant execute on function public.admin_update_team_profile(uuid, text, text, smallint, text) to authenticated;

create or replace function public.admin_assign_team_admin(target_team_id uuid, target_user_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.has_admin_role() then raise exception 'Cup administrator permission required'; end if;
  if not exists (select 1 from public.team_memberships where team_id = target_team_id
      and user_id = target_user_id and status = 'approved') then
    raise exception 'The new administrator must be an approved team member';
  end if;
  update public.teams set team_admin_user_id = target_user_id, updated_at = now()
    where id = target_team_id;
  if not found then raise exception 'Team not found'; end if;
end;
$$;
revoke all on function public.admin_assign_team_admin(uuid, uuid) from public;
grant execute on function public.admin_assign_team_admin(uuid, uuid) to authenticated;

create or replace function public.submit_team_application(
  proposed_name text, short_description text, founded_year smallint, home_town text
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare new_id uuid;
begin
  if (select auth.uid()) is null or not public.is_approved_member() then raise exception 'An approved account is required'; end if;
  if length(trim(coalesce(proposed_name, ''))) not between 2 and 80 then raise exception 'Team name must contain 2 to 80 characters'; end if;
  if length(coalesce(short_description, '')) > 500 then raise exception 'Description must be at most 500 characters'; end if;
  if founded_year is not null and (founded_year < 1900 or founded_year > extract(year from now())::integer) then raise exception 'Invalid team founding year'; end if;
  if exists(select 1 from public.teams where lower(trim(name))=lower(trim(proposed_name))) then raise exception 'A team with this name already exists'; end if;
  insert into public.team_applications(proposed_name, short_description, founded_year, home_town, requested_by)
    values(trim(proposed_name), nullif(trim(coalesce(short_description,'')),''), founded_year,
      nullif(trim(coalesce(home_town,'')),''), (select auth.uid())) returning id into new_id;
  return new_id;
exception when unique_violation then raise exception 'A team application is already waiting for review';
end;
$$;
revoke all on function public.submit_team_application(text, text, smallint, text) from public;
grant execute on function public.submit_team_application(text, text, smallint, text) to authenticated;

create or replace function public.admin_review_team_application(
  target_application_id uuid, decision text, review_note text default null
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  application_row public.team_applications%rowtype;
  created_team_id uuid;
begin
  if not public.has_admin_role() then raise exception 'Cup administrator permission required'; end if;
  select * into application_row from public.team_applications
    where id = target_application_id for update;
  if not found or application_row.status <> 'pending' then raise exception 'Pending team application not found'; end if;
  if decision not in ('approved', 'rejected') then raise exception 'Invalid decision'; end if;
  if decision = 'approved' then
    if not exists(select 1 from public.user_profiles where id = application_row.requested_by and approval_status = 'approved') then
      raise exception 'The applicant account is no longer approved';
    end if;
    perform pg_advisory_xact_lock(hashtext(lower(trim(application_row.proposed_name))));
    if exists(select 1 from public.teams where lower(trim(name))=lower(trim(application_row.proposed_name))) then
      raise exception 'A team with this name already exists';
    end if;
    insert into public.teams(name, short_description, founded_year, home_town, team_admin_user_id)
      values(application_row.proposed_name, application_row.short_description,
        application_row.founded_year, application_row.home_town, application_row.requested_by)
      returning id into created_team_id;
    update public.teams set team_admin_user_id = null, updated_at = now()
      where team_admin_user_id = application_row.requested_by and id <> created_team_id;
    update public.team_memberships set status = 'left', updated_at = now()
      where user_id = application_row.requested_by and status = 'approved';
    update public.team_memberships set status = 'rejected', decided_by = (select auth.uid()),
      decided_at = now(), review_note = 'Replaced by approved team application', updated_at = now()
      where user_id = application_row.requested_by and status = 'pending';
    insert into public.team_memberships(team_id, user_id, status, requested_by, decided_by, decided_at)
      values(created_team_id, application_row.requested_by, 'approved', application_row.requested_by, (select auth.uid()), now());
  end if;
  update public.team_applications set status = decision, team_id = created_team_id,
    decided_by = (select auth.uid()), decided_at = now(), review_note = nullif(trim(review_note), ''), updated_at = now()
    where id = target_application_id;
  return created_team_id;
end;
$$;
revoke all on function public.admin_review_team_application(uuid, text, text) from public;
grant execute on function public.admin_review_team_application(uuid, text, text) to authenticated;

create or replace function public.admin_list_pending_team_applications()
returns table (
  application_id uuid, proposed_name text, short_description text,
  founded_year smallint, home_town text, applicant_name text,
  applicant_email text, created_at timestamptz
)
language sql stable security definer set search_path = ''
as $$
  select a.id, a.proposed_name, a.short_description, a.founded_year,
    a.home_town, p.full_name, u.email, a.created_at
  from public.team_applications a
  join public.user_profiles p on p.id = a.requested_by
  join auth.users u on u.id = a.requested_by
  where a.status = 'pending' and public.has_admin_role()
  order by a.created_at;
$$;
revoke all on function public.admin_list_pending_team_applications() from public;
grant execute on function public.admin_list_pending_team_applications() to authenticated;

drop trigger if exists audit_team_memberships on public.team_memberships;
create trigger audit_team_memberships after insert or update or delete
  on public.team_memberships for each row execute function public.audit_admin_change();
drop trigger if exists audit_team_applications on public.team_applications;
create trigger audit_team_applications after insert or update or delete
  on public.team_applications for each row execute function public.audit_admin_change();
