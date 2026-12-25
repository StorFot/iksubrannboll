-- Apply after admin-rosters.sql. Teams with tournament history must be archived.
begin;
create or replace function public.admin_delete_team(target_team uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  team_name text;
begin
  if not public.has_admin_role() then raise exception 'Arrangörsbehörighet krävs.'; end if;
  select name into team_name from public.teams where id=target_team for update;
  if not found then raise exception 'Laget finns inte längre.'; end if;
  if exists (select 1 from public.cup_matches m where target_team in (m.home_team_id,m.away_team_id))
    or exists (select 1 from public.cup_registrations r where r.team_id=target_team
      or (r.team_id is null and lower(trim(r.requested_team_name))=lower(trim(team_name))))
    or exists (select 1 from public.match_result_reports r where
      lower(trim(team_name)) in (lower(trim(r.home_team)),lower(trim(r.away_team))))
  then
    raise exception 'Laget har cupanmälningar eller matchhistorik. Använd Arkivera lag för att bevara historiken.';
  end if;
  delete from public.teams where id=target_team;
end;
$$;
revoke all on function public.admin_delete_team(uuid) from public,anon;
grant execute on function public.admin_delete_team(uuid) to authenticated;
commit;
