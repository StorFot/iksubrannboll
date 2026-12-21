begin;
create unique index if not exists team_applications_pending_requester_name
  on public.team_applications(requested_by, lower(trim(proposed_name))) where status = 'pending';
drop index if exists public.team_applications_one_pending_per_requester;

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
exception when unique_violation then raise exception 'Du har redan en väntande ansökan för det här lagnamnet.';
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
