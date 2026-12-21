-- Run after team-relations-migration.sql. Only team IDs and names are public.
begin;
alter table public.teams add column if not exists archived_at timestamptz;
create or replace function public.signup_teams()
returns table (id uuid, name text)
language sql stable security definer set search_path = ''
as $$
  select t.id,t.name from public.teams t
  join public.user_profiles p on p.id=t.team_admin_user_id
  where t.archived_at is null and p.approval_status='approved'
    and (select count(*) from public.team_memberships m
      where m.team_id=t.id and m.status='approved') < 13
  order by t.name,t.id;
$$;
revoke all on function public.signup_teams() from public;
grant execute on function public.signup_teams() to anon,authenticated;

-- Store the original choice once. Later profile metadata edits cannot create requests.
create table if not exists public.signup_team_choices (
  user_id uuid primary key references auth.users(id) on delete cascade,
  choice text not null check (choice in ('join','create')),
  value text not null
);
alter table public.signup_team_choices enable row level security;
revoke all on public.signup_team_choices from public,anon,authenticated;

create or replace function public.capture_signup_team()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  mode text := new.raw_user_meta_data->>'signup_team_mode';
  selection text := trim(new.raw_user_meta_data->>'signup_team_value');
begin
  if (mode='create' and length(selection) between 2 and 80)
    or (mode='join' and length(selection)=36) then
    insert into public.signup_team_choices(user_id,choice,value)
      values(new.id,mode,selection);
  end if;
  return new;
end;
$$;
revoke all on function public.capture_signup_team() from public;
drop trigger if exists capture_signup_team on auth.users;
create trigger capture_signup_team after insert on auth.users
  for each row execute function public.capture_signup_team();

-- Whichever check finishes last forwards the choice once, in the same transaction.
create or replace function public.forward_signup_team()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  request public.signup_team_choices%rowtype;
  selected_id uuid;
begin
  select * into request from public.signup_team_choices where user_id=new.id for update;
  if not found then return new; end if;
  if not exists (select 1 from public.user_profiles p join auth.users u on u.id=p.id
      where p.id=new.id and p.approval_status='approved' and u.email_confirmed_at is not null)
    then return new; end if;
  delete from public.signup_team_choices where user_id=new.id;
  if request.choice='join' then
    select t.id into selected_id from public.teams t
      where t.id::text=request.value and t.archived_at is null for share;
    if exists (select 1 from public.signup_teams() s where s.id=selected_id)
       and not exists (select 1 from public.team_memberships m where m.user_id=new.id
         and m.status in ('pending','approved')) then
      insert into public.team_memberships(team_id,user_id,requested_by)
        values(selected_id,new.id,new.id) on conflict do nothing;
    end if;
  elsif not exists(select 1 from public.teams t where lower(trim(t.name))=lower(request.value)) then
    insert into public.team_applications(proposed_name,requested_by)
      values(request.value,new.id) on conflict do nothing;
  end if;
  return new;
end;
$$;
revoke all on function public.forward_signup_team() from public;
drop trigger if exists forward_signup_after_confirmation on auth.users;
create trigger forward_signup_after_confirmation after update of email_confirmed_at on auth.users
  for each row when (new.email_confirmed_at is not null)
  execute function public.forward_signup_team();
drop trigger if exists forward_signup_after_approval on public.user_profiles;
create trigger forward_signup_after_approval after update of approval_status on public.user_profiles
  for each row when (new.approval_status='approved')
  execute function public.forward_signup_team();
commit;
