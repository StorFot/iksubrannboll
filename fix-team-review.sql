begin;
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
    decided_at = now(), review_note = nullif(trim(admin_review_team_membership.review_note), ''), updated_at = now()
    where id = target_membership_id;
end;
$$;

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
    -- A creator can manage several teams but only play for one.
    insert into public.team_memberships(team_id, user_id, status, requested_by, decided_by, decided_at)
      values(created_team_id, application_row.requested_by, 'approved', application_row.requested_by, (select auth.uid()), now())
      on conflict (user_id) where status = 'approved' do nothing;
  end if;
  update public.team_applications set status = decision, team_id = created_team_id,
    decided_by = (select auth.uid()), decided_at = now(), review_note = nullif(trim(admin_review_team_application.review_note), ''), updated_at = now()
    where id = target_application_id;
  return created_team_id;
end;
$$;

commit;
