-- Apply after my-team.sql and team-logos.sql. Read access stays as configured.
begin;
create or replace function public.is_team_appearance_owner(target_team_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select public.is_approved_member() and exists (
    select 1 from public.teams t
    where t.id=target_team_id and t.team_admin_user_id=auth.uid()
  );
$$;
revoke all on function public.is_team_appearance_owner(uuid) from public,anon;
grant execute on function public.is_team_appearance_owner(uuid) to authenticated;

drop policy if exists style_owner_insert on public.team_appearance;
create policy style_owner_insert on public.team_appearance as restrictive for insert to authenticated
  with check (public.is_team_appearance_owner(team_id));
drop policy if exists style_owner_update on public.team_appearance;
create policy style_owner_update on public.team_appearance as restrictive for update to authenticated
  using (public.is_team_appearance_owner(team_id)) with check (public.is_team_appearance_owner(team_id));
drop policy if exists style_owner_delete on public.team_appearance;
create policy style_owner_delete on public.team_appearance as restrictive for delete to authenticated
  using (public.is_team_appearance_owner(team_id));

drop policy if exists logo_owner_insert on public.team_logos;
create policy logo_owner_insert on public.team_logos as restrictive for insert to authenticated
  with check (public.is_team_appearance_owner(team_id));
drop policy if exists logo_owner_update on public.team_logos;
create policy logo_owner_update on public.team_logos as restrictive for update to authenticated
  using (public.is_team_appearance_owner(team_id)) with check (public.is_team_appearance_owner(team_id));
drop policy if exists logo_owner_delete on public.team_logos;
create policy logo_owner_delete on public.team_logos as restrictive for delete to authenticated
  using (public.is_team_appearance_owner(team_id));
commit;
