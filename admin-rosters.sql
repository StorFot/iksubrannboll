-- Apply after admin-controls-migration.sql and team-relations-migration.sql.
begin;
alter table public.teams add column if not exists archived_at timestamptz;

-- Keep historical references readable, but block new entries for archived teams.
create or replace function public.check_active_team()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare archived timestamptz;
begin
  if new.status not in ('pending','approved') then return new; end if;
  if new.team_id is not null then
    select t.archived_at into archived from public.teams t where t.id = new.team_id for share;
  elsif tg_table_name = 'cup_registrations' then
    select t.archived_at into archived from public.teams t
      where lower(trim(t.name)) = lower(trim(new.requested_team_name)) for share;
  end if;
  if archived is not null then raise exception 'Laget är arkiverat.'; end if;
  return new;
end;
$$;
revoke all on function public.check_active_team() from public;
drop trigger if exists active_roster_team on public.team_memberships;
create trigger active_roster_team before insert or update of team_id,status on public.team_memberships
  for each row execute function public.check_active_team();
drop trigger if exists active_cup_team on public.cup_registrations;
create trigger active_cup_team before insert or update of team_id,status,requested_team_name on public.cup_registrations
  for each row execute function public.check_active_team();

create or replace function public.admin_rosters()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.has_admin_role() then raise exception 'Arrangörsbehörighet krävs.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id',t.id,'name',t.name,'archived',t.archived_at is not null,
    'players',coalesce((select jsonb_agg(jsonb_build_object(
      'id',m.id,'name',p.full_name,'admin',m.user_id=t.team_admin_user_id)
      order by p.full_name,m.id) from public.team_memberships m
      join public.user_profiles p on p.id=m.user_id
      where m.team_id=t.id and m.status='approved'),'[]'::jsonb),
    'pending',(select count(*) from public.team_memberships m where m.team_id=t.id and m.status='pending'),
    'entries',(select count(*) from public.cup_registrations r join public.cups c on c.id=r.cup_id
      where c.status not in ('complete','cancelled') and r.status in ('pending','approved')
        and (r.team_id=t.id or (r.team_id is null and lower(trim(r.requested_team_name))=lower(trim(t.name)))))
  ) order by t.name,t.id) from public.teams t),'[]'::jsonb);
end;
$$;

create or replace function public.admin_change_roster(target_team uuid, operation text, membership_id uuid default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  club public.teams%rowtype;
  player uuid;
begin
  if not public.has_admin_role() then raise exception 'Arrangörsbehörighet krävs.'; end if;
  select * into club from public.teams where id=target_team for update;
  if not found then raise exception 'Laget finns inte längre.'; end if;
  if operation='restore' and club.archived_at is not null then
    update public.teams set archived_at=null,updated_at=now() where id=target_team;
  elsif operation='remove' and club.archived_at is null then
    update public.team_memberships set status='left',updated_at=now(), decided_at=now(),
      decided_by=auth.uid(),review_note='Borttagen av arrangör'
      where id=membership_id and team_id=target_team and status='approved' returning user_id into player;
    if not found then raise exception 'Spelaren tillhör inte längre laget.'; end if;
    update public.teams set team_admin_user_id=null,updated_at=now()
      where id=target_team and team_admin_user_id=player;
  elsif operation='archive' and club.archived_at is null then
    update public.teams set archived_at=now(),team_admin_user_id=null,updated_at=now() where id=target_team;
    update public.team_memberships set status=case when status='pending' then 'rejected' else 'left' end,
      decided_by=auth.uid(),decided_at=now(),updated_at=now(),review_note='Laget arkiverat'
      where team_id=target_team and status in ('pending','approved');
    update public.cup_registrations r set status=case when r.status='pending' then 'rejected' else 'withdrawn' end,
      withdrawal_reason='Laget arkiverat',decided_by=auth.uid(),decided_at=now(),updated_at=now()
      from public.cups c where r.cup_id=c.id and c.status not in ('complete','cancelled')
      and r.status in ('pending','approved') and (r.team_id=target_team or
        (r.team_id is null and lower(trim(r.requested_team_name))=lower(trim(club.name))));
  else
    raise exception 'Åtgärden är inte tillgänglig. Uppdatera listan.';
  end if;
end;
$$;
revoke all on function public.admin_rosters(), public.admin_change_roster(uuid,text,uuid) from public,anon;
grant execute on function public.admin_rosters(), public.admin_change_roster(uuid,text,uuid) to authenticated;
commit;
