-- Apply after team-relations-migration.sql. Joining and creating teams stay available.
begin;
create or replace function public.require_player_team()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if public.has_admin_role() then return new; end if;
  if not public.is_approved_member() or not exists (
    select 1 from public.team_memberships m
    where m.user_id = auth.uid() and m.status = 'approved'
  ) then
    raise exception 'Du behöver en godkänd lagplats. Välj ett lag under Min profil.';
  end if;
  return new;
end;
$$;
revoke all on function public.require_player_team() from public;
drop trigger if exists require_team_for_cup on public.cup_registrations;
create trigger require_team_for_cup before insert on public.cup_registrations
  for each row execute function public.require_player_team();
drop trigger if exists require_team_for_report on public.match_result_reports;
create trigger require_team_for_report before insert on public.match_result_reports
  for each row execute function public.require_player_team();
commit;
