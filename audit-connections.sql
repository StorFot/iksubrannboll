-- Apply after the existing team, cup, and direct-result migrations.
begin;
alter table public.cups add column if not exists contact_email text check (length(contact_email) <= 254 and contact_email ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$');

-- Keep the organizer-only name flow for test teams. Real players register by team ID.
create or replace function public.submit_team_cup_registration(target_cup_id uuid, target_team_id uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare cup public.cups%rowtype; team public.teams%rowtype; registration uuid;
begin
  if not public.is_approved_member() then raise exception 'Godkänt konto krävs.'; end if;
  select * into cup from public.cups where id=target_cup_id for update;
  if not found or cup.status <> 'registration_open' then raise exception 'Anmälan har stängt.'; end if;
  select * into team from public.teams where id=target_team_id for share;
  if not found or team.archived_at is not null or not public.can_manage_team(target_team_id) then
    raise exception 'Du kan bara anmäla lag du administrerar.';
  end if;
  if (select count(*) from public.cup_registrations where cup_id=cup.id and status in ('pending','approved')) >= cup.max_teams then
    raise exception 'Cupen är fulltecknad.';
  end if;
  insert into public.cup_registrations(cup_id,team_id,requested_team_name,registered_by)
    values(cup.id,team.id,team.name,auth.uid()) returning id into registration;
  return registration;
exception when unique_violation then raise exception 'Laget är redan anmält till cupen.';
end;
$$;
revoke all on function public.submit_team_cup_registration(uuid,uuid) from public,anon;
grant execute on function public.submit_team_cup_registration(uuid,uuid) to authenticated;

create or replace function public.guard_cup_registration_team()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if not public.has_admin_role() and (new.team_id is null or not public.can_manage_team(new.team_id)) then
    raise exception 'Du kan bara anmäla lag du administrerar.';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_cup_registration_team() from public;
drop trigger if exists guard_cup_registration_team on public.cup_registrations;
create trigger guard_cup_registration_team before insert on public.cup_registrations
  for each row execute function public.guard_cup_registration_team();

create or replace function public.guard_match_reporter()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if public.has_admin_role() then return new; end if;
  if not public.is_approved_member() or not exists (
    select 1 from public.cup_matches m join public.team_memberships t
      on t.team_id in (m.home_team_id,m.away_team_id)
    where m.id=new.match_id and t.user_id=auth.uid() and t.status='approved'
  ) then raise exception 'Bara spelare i de två lagen eller arrangören kan rapportera matchen.'; end if;
  return new;
end;
$$;
revoke all on function public.guard_match_reporter() from public;
drop trigger if exists guard_match_reporter on public.match_result_reports;
create trigger guard_match_reporter before insert on public.match_result_reports
  for each row execute function public.guard_match_reporter();

create or replace function public.is_super_organizer()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.user_profiles p
    where p.id=auth.uid() and p.role='super_admin' and p.approval_status='approved')
$$;
revoke all on function public.is_super_organizer() from public,anon;

create or replace function public.organizer_accounts()
returns table(id uuid, full_name text, email text, role text, approval_status text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_super_organizer() then raise exception 'Huvudadministratörsbehörighet krävs.'; end if;
  return query select p.id,p.full_name,u.email::text,p.role,p.approval_status
    from public.user_profiles p join auth.users u on u.id=p.id order by p.full_name,u.email;
end;
$$;
revoke all on function public.organizer_accounts() from public,anon;
grant execute on function public.organizer_accounts() to authenticated;

create table if not exists public.organizer_invitations (
  email text primary key,
  role text not null check (role in ('member','team_admin','cup_admin','super_admin')),
  invited_by uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null
);
alter table public.organizer_invitations enable row level security;
revoke all on public.organizer_invitations from public,anon,authenticated;

create or replace function public.prepare_organizer_invitation(invitee_email text, invitee_role text)
returns void language plpgsql security definer set search_path = ''
as $$
declare normalized text := lower(trim(invitee_email));
begin
  if not public.is_super_organizer() then raise exception 'Huvudadministratörsbehörighet krävs.'; end if;
  if normalized is null or normalized !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or length(normalized)>254 then
    raise exception 'Ange en giltig e-postadress.';
  end if;
  if exists (select 1 from auth.users u where lower(u.email)=normalized) then
    raise exception 'Kontot finns redan. Ändra rollen i användarlistan.';
  end if;
  insert into public.organizer_invitations(email,role,invited_by,expires_at)
    values(normalized,invitee_role,auth.uid(),now()+interval '7 days')
    on conflict(email) do update set role=excluded.role,invited_by=excluded.invited_by,expires_at=excluded.expires_at;
end;
$$;
revoke all on function public.prepare_organizer_invitation(text,text) from public,anon;
grant execute on function public.prepare_organizer_invitation(text,text) to authenticated;

create or replace function public.accept_organizer_invitation()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare invitation public.organizer_invitations%rowtype;
begin
  if new.email_confirmed_at is null then return new; end if;
  delete from public.organizer_invitations i
    where i.email=lower(new.email) and i.expires_at>now() and exists (
      select 1 from public.user_profiles p where p.id=i.invited_by
        and p.role='super_admin' and p.approval_status='approved')
    returning * into invitation;
  if found then
    update public.user_profiles set role=invitation.role,approval_status='approved',updated_at=now() where id=new.id;
    insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,new_data)
      values(invitation.invited_by,'invitation_accepted','user_profile',new.id,jsonb_build_object('role',invitation.role));
  end if;
  return new;
end;
$$;
revoke all on function public.accept_organizer_invitation() from public;
drop trigger if exists zz_accept_organizer_invitation on auth.users;
create trigger zz_accept_organizer_invitation after update of email_confirmed_at on auth.users
  for each row when (old.email_confirmed_at is null and new.email_confirmed_at is not null)
  execute function public.accept_organizer_invitation();

create table if not exists public.profile_photos (
  user_id uuid primary key references public.user_profiles(id) on delete cascade,
  photo text not null check (octet_length(photo)<=400000 and photo ~ '^data:image/jpeg;base64,/9j/[A-Za-z0-9+/]+=*$')
);
alter table public.profile_photos enable row level security;
grant select,insert,update on public.profile_photos to authenticated;
drop policy if exists view_profile_photo on public.profile_photos;
create policy view_profile_photo on public.profile_photos for select to authenticated using (public.is_approved_member());
drop policy if exists create_profile_photo on public.profile_photos;
create policy create_profile_photo on public.profile_photos for insert to authenticated
  with check (public.is_approved_member() and user_id=auth.uid());
drop policy if exists update_profile_photo on public.profile_photos;
create policy update_profile_photo on public.profile_photos for update to authenticated
  using (public.is_approved_member() and user_id=auth.uid())
  with check (public.is_approved_member() and user_id=auth.uid());

create table if not exists public.news_posts (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 1 and 120),
  category text not null check (category in ('Nyhet','Praktisk information')),
  body text not null check (length(trim(body)) between 1 and 5000),
  attachments jsonb not null default '[]'::jsonb check (
    jsonb_typeof(attachments)='array' and octet_length(attachments::text)<=4200000
    and not jsonb_path_exists(attachments, '$[*] ? (@.name.type() != "string" || @.data.type() != "string" || !(@.data like_regex "^data:(image/(png|jpeg|webp|gif)|application/pdf);base64,[A-Za-z0-9+/]+=*$"))')
  ),
  author_id uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.news_posts enable row level security;
grant select,insert on public.news_posts to authenticated;
drop policy if exists read_news on public.news_posts;
create policy read_news on public.news_posts for select to authenticated using (public.is_approved_member());
drop policy if exists publish_news on public.news_posts;
create policy publish_news on public.news_posts for insert to authenticated
  with check (public.has_admin_role() and author_id=auth.uid());
commit;
